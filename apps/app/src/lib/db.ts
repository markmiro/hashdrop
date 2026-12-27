/** Two IndexedDB tables: `drops` by fingerprint, `files` by content hash. */
let opening: Promise<IDBDatabase> | undefined;

const open = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("hashdrop", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("drops", { keyPath: "root" });
      req.result.createObjectStore("files");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    opening = undefined;
    throw e;
  }));

const done = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

type Table = "drops" | "files";
const table = async (name: Table, mode: IDBTransactionMode) => (await open()).transaction(name, mode).objectStore(name);

export const all = async <T,>(name: Table) => done((await table(name, "readonly")).getAll() as IDBRequest<T[]>);
export const get = async <T,>(name: Table, key: string) => done((await table(name, "readonly")).get(key) as IDBRequest<T | undefined>);
export const keys = async (name: Table) => done((await table(name, "readonly")).getAllKeys() as IDBRequest<string[]>);
export const put = async (name: Table, value: unknown, key?: string) => void (await done((await table(name, "readwrite")).put(value, key)));
export const del = async (name: Table, key: string) => void (await done((await table(name, "readwrite")).delete(key)));

/** Save a drop and its documents together, or not at all. */
export async function putDrop(drop: unknown, files: Iterable<[string, Blob]>) {
  const tx = (await open()).transaction(["drops", "files"], "readwrite");
  for (const [hash, blob] of files) tx.objectStore("files").put(blob, hash);
  tx.objectStore("drops").put(drop);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
