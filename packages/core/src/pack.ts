import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { bytesToHex, fromBase64, fromBase64Url, sha256, toBase64Url } from "./bytes.ts";
import { parseReceipt, type Receipt } from "./receipt.ts";
import type { Hex, Node } from "./tree.ts";

/** Documents by their SHA-256. */
export type Files = Map<Hex, Uint8Array>;
export type Package = { receipt: Receipt; files: Files };

/** Links longer than this get cut off by some chat apps. */
export const MAX_LINK = 8000;
/** Unpacked size we're willing to read from someone else's file. */
const MAX_UNPACKED = 512 * 1024 * 1024;

const clean = (name: string) => name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, "_").replace(/^\.+/, "_").trim().slice(0, 120) || "untitled";

function* paths(node: Node, dir: string, taken: Set<string>): Generator<[path: string, hash: Hex]> {
  if (node.t !== "file" && node.t !== "folder") return;
  const dot = node.t === "file" ? node.name.lastIndexOf(".") : -1;
  const [base, ext] = dot > 0 ? [clean(node.name.slice(0, dot)), "." + clean(node.name.slice(dot + 1))] : [clean(node.name), ""];
  let path = `${dir}/${base}${ext}`;
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${dir}/${base} (${n})${ext}`;
  taken.add(path.toLowerCase());
  if (node.t === "file") yield [path, node.hash];
  else for (const c of node.children) yield* paths(c, path, taken);
}

/** An ordinary zip that opens without HashDrop. */
export function packZip({ receipt, files }: Package): Uint8Array {
  const zip: Zippable = { "receipt.json": strToU8(JSON.stringify(receipt)) };
  const btc = receipt.proofs.find((p) => p.type === "bitcoin");
  if (btc) zip["root.ots"] = fromBase64(btc.ots);
  if (receipt.tree)
    for (const [path, hash] of paths(receipt.tree, "files", new Set())) {
      const bytes = files.get(hash);
      if (bytes) zip[path] = bytes;
    }
  if (receipt.prediction) zip["files/prediction.txt"] = strToU8(receipt.prediction.text);
  // A fixed date, so the same drop always makes the same file.
  return zipSync(zip, { level: 9, mtime: new Date(2020, 0, 1) });
}

export function unpackZip(bytes: Uint8Array): Package {
  let total = 0;
  let zip;
  try {
    zip = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UNPACKED) throw new Error("This drop is too big to open here");
        return f.name === "receipt.json" || f.name.startsWith("files/");
      },
    });
  } catch (e) {
    throw new Error((e as Error).message.startsWith("This drop") ? (e as Error).message : "This isn't a HashDrop drop, or it's damaged");
  }
  if (!zip["receipt.json"]) throw new Error("This zip isn't a HashDrop drop");
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(zip["receipt.json"]));
  } catch {
    throw new Error("This drop is damaged");
  }
  const files: Files = new Map();
  // Names in the zip don't matter: a document is whatever has the right hash.
  for (const [name, data] of Object.entries(zip)) if (name.startsWith("files/") && !name.endsWith("/")) files.set(bytesToHex(sha256(data)), data);
  return { receipt: parseReceipt(json), files };
}

/** The part of a share link after `#/d/`. A link carries no `root.ots`: the proof is already in the receipt. */
export function packLink(pkg: Package): string {
  const zip: Zippable = { "receipt.json": strToU8(JSON.stringify(pkg.receipt)) };
  let n = 0;
  if (pkg.receipt.tree) for (const hash of new Set([...hashes(pkg.receipt.tree)])) if (pkg.files.has(hash)) zip[`files/${n++}`] = pkg.files.get(hash)!;
  return toBase64Url(zipSync(zip, { level: 9, mtime: new Date(2020, 0, 1) }));
}
export function unpackLink(text: string): Package {
  let bytes;
  try {
    bytes = fromBase64Url(text);
  } catch {
    throw new Error("This link is damaged or was cut short");
  }
  return unpackZip(bytes);
}

function* hashes(node: Node): Generator<Hex> {
  if (node.t === "file") yield node.hash;
  if (node.t === "folder") for (const c of node.children) yield* hashes(c);
}
export const fileHashes = (tree: Node): Hex[] => [...new Set(hashes(tree))];

export const dropFileName = (title: string, root: Hex) => `${clean(title).slice(0, 60)}-${root.slice(0, 8)}.hashdrop.zip`;

/** Several drop files in one. Owner's copies, secrets included. */
export const packBackup = (drops: { title: string; pkg: Package }[]) =>
  zipSync(Object.fromEntries(drops.map(({ title, pkg }) => [`drops/${dropFileName(title, pkg.receipt.root)}`, [packZip(pkg), { level: 0 as const }]])));

/** The drops in a file: one if it's a drop, all of them if it's a backup, none if it's something else. */
export function readDropFile(bytes: Uint8Array): Package[] {
  let names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => (names.push(f.name), false) });
  } catch {
    return [];
  }
  if (names.includes("receipt.json")) return [unpackZip(bytes)];
  if (!names.some((n) => n.endsWith(".hashdrop.zip"))) return [];
  return Object.values(unzipSync(bytes, { filter: (f) => f.name.endsWith(".hashdrop.zip") && f.originalSize <= MAX_UNPACKED })).map(unpackZip);
}
