import { hmac } from "@noble/hashes/hmac.js";
import { bytesToHex, concatBytes, hexToBytes, sha256, utf8ToBytes } from "./bytes.ts";

export type Hex = string;

export type FileNode = { t: "file"; salt: Hex; name: string; type: string; size: number; hash: Hex };
export type FolderNode = { t: "folder"; salt: Hex; name: string; children: Node[] };
export type DropNode = { t: "drop"; salt: Hex; name: string; root: Hex };
export type HiddenNode = { t: "hidden"; hash: Hex };
export type Node = FileNode | FolderNode | DropNode | HiddenNode;

/** What goes into a drop, before salts. */
export type Entry =
  | { t: "file"; name: string; type: string; size: number; hash: Hex }
  | { t: "folder"; name: string; children: Entry[] }
  | { t: "drop"; name: string; root: Hex };

/** Deeper than anyone needs, shallow enough that a hostile file can't overflow the stack. */
export const MAX_DEPTH = 64;

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};

/** H(tag, …parts) from docs/SPEC.md. */
export function hashParts(tag: string, ...parts: Uint8Array[]): Uint8Array {
  return sha256(concatBytes(utf8ToBytes(`hashdrop/1/${tag}`), new Uint8Array(1), ...parts.flatMap((p) => [u32(p.length), p])));
}

const bytes32 = (hex: string) => {
  const b = hexToBytes(hex);
  if (b.length !== 32) throw new Error("Expected 32 bytes");
  return b;
};

export function nodeHash(node: Node, depth = 0): Uint8Array {
  if (depth > MAX_DEPTH) throw new Error("Folders are nested too deeply");
  if (node.t === "hidden") return bytes32(node.hash);
  const salt = bytes32(node.salt);
  const name = utf8ToBytes(node.name);
  if (node.t === "file") return hashParts("file", salt, name, utf8ToBytes(node.type), u64(node.size), bytes32(node.hash));
  if (node.t === "drop") return hashParts("drop", salt, name, bytes32(node.root));
  return hashParts("folder", salt, name, ...node.children.map((c) => nodeHash(c, depth + 1)));
}
export const rootOf = (node: Node): Hex => bytesToHex(nodeHash(node));

export const saltFor = (secret: Hex, path: string): Hex => bytesToHex(hmac(sha256, bytes32(secret), utf8ToBytes(path)));

export const childPath = (path: string, i: number) => (path ? `${path}/${i}` : `${i}`);

export function buildTree(secret: Hex, entry: Entry, path = "", depth = 0): Node {
  if (depth > MAX_DEPTH) throw new Error("Folders are nested too deeply");
  const salt = saltFor(secret, path);
  if (entry.t === "file") return { t: "file", salt, name: entry.name, type: entry.type, size: entry.size, hash: entry.hash };
  if (entry.t === "drop") return { t: "drop", salt, name: entry.name, root: entry.root };
  return { t: "folder", salt, name: entry.name, children: entry.children.map((c, i) => buildTree(secret, c, childPath(path, i), depth + 1)) };
}

/**
 * Keep only the documents at `show`, and the folders above them. Everything else
 * becomes a bare hash, so the root is unchanged. Showing a folder shows all of it.
 */
export function redact(node: Node, show: ReadonlySet<string>, path = ""): Node {
  if (show.has(path)) return node;
  if (node.t === "folder") {
    const children = node.children.map((c, i) => redact(c, show, childPath(path, i)));
    if (children.some((c) => c.t !== "hidden")) return { ...node, children };
  }
  return { t: "hidden", hash: rootOf(node) };
}

export type Visit = { node: Node; path: string; depth: number };
export function* walk(node: Node, path = "", depth = 0): Generator<Visit> {
  yield { node, path, depth };
  if (node.t === "folder") for (const [i, c] of node.children.entries()) yield* walk(c, childPath(path, i), depth + 1);
}

/** Check that untrusted JSON is a tree, copying only the fields we know. */
export function parseNode(x: unknown, depth = 0): Node {
  if (depth > MAX_DEPTH) throw new Error("Folders are nested too deeply");
  const o = x as Record<string, unknown>;
  const str = (k: string) => {
    if (typeof o[k] !== "string") throw new Error(`Bad ${k} in the document list`);
    return o[k];
  };
  const hex = (k: string) => {
    const s = str(k);
    if (!/^[0-9a-f]{64}$/.test(s)) throw new Error(`Bad ${k} in the document list`);
    return s;
  };
  if (!o || typeof o !== "object") throw new Error("Bad document list");
  switch (o.t) {
    case "hidden":
      return { t: "hidden", hash: hex("hash") };
    case "drop":
      return { t: "drop", salt: hex("salt"), name: str("name"), root: hex("root") };
    case "file":
      if (!Number.isSafeInteger(o.size) || (o.size as number) < 0) throw new Error("Bad size in the document list");
      return { t: "file", salt: hex("salt"), name: str("name"), type: str("type"), size: o.size as number, hash: hex("hash") };
    case "folder":
      if (!Array.isArray(o.children)) throw new Error("Bad folder in the document list");
      return { t: "folder", salt: hex("salt"), name: str("name"), children: o.children.map((c) => parseNode(c, depth + 1)) };
    default:
      throw new Error("Unknown kind of document");
  }
}
