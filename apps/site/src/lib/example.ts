import { createHash, createHmac } from "node:crypto";

/** The fingerprint format from docs/SPEC.md, enough of it for the examples on this site. */
export type Node =
  | { t: "file"; salt: string; name: string; type: string; size: number; hash: string }
  | { t: "folder"; salt: string; name: string; children: Node[] }
  | { t: "drop"; salt: string; name: string; root: string }
  | { t: "hidden"; hash: string };
export type Entry = { name: string; text: string } | { name: string; children: Entry[] } | { name: string; root: string };

const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest();
const hex = (h: string) => Buffer.from(h, "hex");
const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};
function H(tag: string, ...parts: (Buffer | string)[]) {
  const framed = parts.flatMap((p) => {
    const bytes = Buffer.from(p as string);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return [length, bytes];
  });
  return sha256(Buffer.concat([Buffer.from(`hashdrop/1/${tag}\0`), ...framed]));
}

function nodeHash(n: Node): Buffer {
  if (n.t === "hidden") return hex(n.hash);
  if (n.t === "file") return H("file", hex(n.salt), n.name, n.type, u64(n.size), hex(n.hash));
  if (n.t === "drop") return H("drop", hex(n.salt), n.name, hex(n.root));
  return H("folder", hex(n.salt), n.name, ...n.children.map(nodeHash));
}
export const rootOf = (n: Node) => nodeHash(n).toString("hex");

/** Fixed, so the examples don't change between builds. A real drop gets a random one. */
const SECRET = sha256("hashdrop site example");

export function build(entry: Entry, path = ""): Node {
  const salt = createHmac("sha256", SECRET).update(path).digest("hex");
  const { name } = entry;
  if ("text" in entry) return { t: "file", salt, name, type: "text/plain", size: Buffer.byteLength(entry.text), hash: sha256(entry.text).toString("hex") };
  if ("root" in entry) return { t: "drop", salt, name, root: entry.root };
  return { t: "folder", salt, name, children: entry.children.map((c, i) => build(c, path ? `${path}/${i}` : `${i}`)) };
}

export const document = {
  name: "hinge.txt",
  text: "Folding hinge, third try.\n\nTwo plates, one pin. The pin sits 4 mm off centre, so the frame locks itself when you sit down.\n",
};
export const changed = { ...document, text: document.text.replace("4 mm", "5 mm") };

const drop = (doc: typeof document) => build({ name: "Folding hinge", children: [doc] });
export const tree = drop(document);
export const root = rootOf(tree);
export const changedRoot = rootOf(drop(changed));
