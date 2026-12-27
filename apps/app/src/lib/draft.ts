import { bytesToHex, type Entry, hashBlob, sha256, utf8ToBytes } from "@hashdrop/core";
import type { Picked } from "./files.ts";
import { createStore } from "./store.ts";

/** What's being put together on the New drop page. Lives in memory only, until it becomes a drop. */
export type Item =
  | { id: number; t: "note"; name: string; text: string }
  | { id: number; t: "file"; name: string; file: File }
  | { id: number; t: "folder"; name: string; children: Item[] }
  | { id: number; t: "drop"; name: string; root: string };
export type Draft = { title: string; items: Item[]; level: "private" | "timed" | "public"; opensAt: string };

let nextId = 1;
export const note = (text = "", name = "Note.txt"): Item => ({ id: nextId++, t: "note", name, text });
export const folder = (name = "New folder", children: Item[] = []): Item => ({ id: nextId++, t: "folder", name, children });
export const dropItem = (name: string, root: string): Item => ({ id: nextId++, t: "drop", name, root });
export const fromPicked = (p: Picked): Item =>
  p.t === "file" ? { id: nextId++, t: "file", name: p.file.name, file: p.file } : folder(p.name, p.children.map(fromPicked));

export const emptyDraft = (): Draft => ({ title: "", items: [note()], level: "private", opensAt: "" });
export const draft = createStore<Draft>(emptyDraft());

export const isBlank = (i: Item) => i.t === "note" && !i.text.trim();
export const hasContent = (d: Draft) => d.items.some((i) => !isBlank(i));

export const mapItems = (items: Item[], id: number, f: (i: Item) => Item | undefined): Item[] =>
  items.flatMap((i) => {
    if (i.id === id) return f(i) ?? [];
    return i.t === "folder" ? { ...i, children: mapItems(i.children, id, f) } : i;
  });
export const findItem = (items: Item[], id: number): Item | undefined => {
  for (const i of items) {
    if (i.id === id) return i;
    const inside = i.t === "folder" && findItem(i.children, id);
    if (inside) return inside;
  }
};
/** Into a folder, or at the end of the top level. */
export const addItems = (items: Item[], added: Item[], into?: number): Item[] =>
  into === undefined ? [...items, ...added] : mapItems(items, into, (f) => (f.t === "folder" ? { ...f, children: [...f.children, ...added] } : f));

export const updateItem = (id: number, f: (i: Item) => Item | undefined) => draft.set((d) => ({ ...d, items: mapItems(d.items, id, f) }));
export function add(added: Item[], into?: number) {
  draft.set((d) => {
    // The empty note the page starts with gives way to the first real thing.
    const items = d.items.length === 1 && isBlank(d.items[0]!) && added.some((i) => i.t !== "note") && into === undefined ? [] : d.items;
    return { ...d, items: addItems(items, added, into) };
  });
}

export function autoTitle(items: Item[]): string {
  const first = items.find((i) => !isBlank(i));
  if (!first) return "";
  if (first.t !== "note") return items.filter((i) => !isBlank(i)).length > 1 || first.t !== "file" ? first.name : first.name.replace(/(.)\.[^.]+$/, "$1");
  const line = first.text.trim().split("\n")[0]!.trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

export const countFiles = (items: Item[]): number => items.reduce((n, i) => n + (i.t === "folder" ? countFiles(i.children) : isBlank(i) ? 0 : 1), 0);
export const totalSize = (items: Item[]): number =>
  items.reduce((n, i) => n + (i.t === "folder" ? totalSize(i.children) : i.t === "file" ? i.file.size : i.t === "note" ? utf8ToBytes(i.text).length : 0), 0);

/** Hash everything. Returns the list for the fingerprint, and the documents by hash. */
export async function hashItems(items: Item[], onProgress: (done: number) => void) {
  const total = totalSize(items) || 1;
  let done = 0;
  const files = new Map<string, Blob>();
  const visit = async (list: Item[]): Promise<Entry[]> => {
    const out: Entry[] = [];
    for (const i of list) {
      if (isBlank(i)) continue;
      if (i.t === "folder") out.push({ t: "folder", name: i.name, children: await visit(i.children) });
      else if (i.t === "drop") out.push({ t: "drop", name: i.name, root: i.root });
      else if (i.t === "note") {
        const bytes = utf8ToBytes(i.text);
        const hash = bytesToHex(sha256(bytes));
        files.set(hash, new Blob([bytes as BlobPart], { type: "text/plain" }));
        out.push({ t: "file", name: i.name, type: "text/plain", size: bytes.length, hash });
        done += bytes.length;
      } else {
        const start = done;
        let hash: string;
        try {
          hash = await hashBlob(i.file, (p) => onProgress((start + p * i.file.size) / total));
        } catch {
          throw new Error(`“${i.name}” can't be read any more. It may have been moved or changed. Remove it and add it again.`);
        }
        files.set(hash, i.file);
        out.push({ t: "file", name: i.name, type: i.file.type || "application/octet-stream", size: i.file.size, hash });
        done = start + i.file.size;
      }
      onProgress(done / total);
    }
    return out;
  };
  return { entries: await visit(items), files };
}
