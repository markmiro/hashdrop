/** Files and folders from a picker, a drag, or a paste. */
export type Picked = { t: "file"; file: File } | { t: "folder"; name: string; children: Picked[] };

const IGNORED = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

async function readEntry(entry: FileSystemEntry): Promise<Picked | undefined> {
  if (IGNORED.has(entry.name)) return;
  if (entry.isFile) return { t: "file", file: await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)) };
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: Picked[] = [];
  // Browsers hand back at most 100 at a time.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) break;
    for (const e of batch) {
      const p = await readEntry(e);
      if (p) children.push(p);
    }
  }
  return { t: "folder", name: entry.name, children: sortPicked(children) };
}

const nameOf = (p: Picked) => (p.t === "file" ? p.file.name : p.name);
const sortPicked = (list: Picked[]) => list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }));

export async function fromTransfer(data: DataTransfer): Promise<Picked[]> {
  // Entries must be taken before the first await; the list is emptied after the event.
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e) => !!e);
  if (!entries.length) return [...data.files].map((file) => ({ t: "file", file }));
  return (await Promise.all(entries.map(readEntry))).filter((p) => !!p);
}

/** `<input webkitdirectory>` gives a flat list with paths. */
export function fromFolderInput(files: Iterable<File>): Picked[] {
  const top: Picked[] = [];
  for (const file of files) {
    if (IGNORED.has(file.name)) continue;
    const dirs = file.webkitRelativePath.split("/").slice(0, -1);
    let list = top;
    for (const name of dirs) {
      let dir = list.find((p) => p.t === "folder" && p.name === name) as Extract<Picked, { t: "folder" }> | undefined;
      if (!dir) list.push((dir = { t: "folder", name, children: [] }));
      list = dir.children;
    }
    list.push({ t: "file", file });
  }
  const sort = (l: Picked[]) => { for (const p of sortPicked(l)) if (p.t === "folder") sort(p.children); };
  sort(top);
  return top;
}

export function saveFile(data: Uint8Array | Blob | string, name: string, type = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
