import {
  bitcoinHeights, checkBitcoinProof, fileHashes, type Files, fromBase64, hexToBytes, type Level, type Package,
  type Receipt, refreshProofs, stamp, toBase64,
} from "@hashdrop/core";
import * as db from "./db.ts";
import { createStore, useStore } from "./store.ts";

/** What this device remembers about a drop. Everything but `receipt` is only for display. */
export type Saved = {
  root: string;
  receipt: Receipt;
  title: string;
  savedAt: number;
  /** The block we last confirmed it in, so lists don't need the network. No chain means Bitcoin. */
  confirmed?: { time: number; height: number; chainId?: number };
  /** When it was last saved outside this browser. */
  backedUpAt?: number;
  /** Someone else's drop, kept for reference. */
  kept?: boolean;
};

export const drops = createStore<ReadonlyMap<string, Saved> | null>(null);
/** Roots with a request to the timestamp servers under way, and why the last one failed. */
export const stamping = createStore<ReadonlyMap<string, "busy" | string>>(new Map());
export const useDrops = () => useStore(drops);
export const useDrop = (root: string) => useStore(drops)?.get(root);
export const useStamping = (root: string) => useStore(stamping).get(root);
export const storageError = createStore<string | null>(null);

export const titleOf = (r: Receipt, fallback = "Untitled") =>
  (r.tree && "name" in r.tree && r.tree.name) || r.prediction?.text || fallback;

export async function loadDrops() {
  try {
    const list = await db.all<Saved>("drops");
    drops.set(new Map(list.sort((a, b) => b.savedAt - a.savedAt).map((d) => [d.root, d])));
  } catch {
    drops.set(new Map());
    storageError.set("This browser won't let HashDrop save anything here, for example because the window is private. Your drops will be gone when you close the page.");
  }
}

const update = (d: Saved) =>
  drops.set((m) => {
    const next = new Map(m);
    next.set(d.root, d);
    return m?.has(d.root) ? next : new Map([[d.root, d], ...(m ?? [])]);
  });

async function change(root: string, f: (d: Saved) => Saved) {
  const d = drops.get()?.get(root);
  if (!d) return;
  const next = f(d);
  if (next === d) return;
  update(next);
  await db.put("drops", next).catch(() => {});
}

const memory = new Map<string, Blob>();

export async function saveDrop(receipt: Receipt, files: Iterable<[string, Blob]>, extra: Partial<Saved> = {}) {
  const d: Saved = { root: receipt.root, receipt, title: titleOf(receipt), savedAt: Date.now(), ...extra };
  const list = [...files];
  for (const [h, b] of list) memory.set(h, b);
  update(d);
  try {
    await db.putDrop(d, list);
  } catch (e) {
    storageError.set(
      (e as Error)?.name === "QuotaExceededError"
        ? "There isn't enough space in this browser to keep these documents. Save a backup now, before you close the page."
        : "This browser won't let HashDrop save. Save a backup now, before you close the page.",
    );
  }
}

export const fileBlob = async (hash: string) => memory.get(hash) ?? (await db.get<Blob>("files", hash).catch(() => undefined));

export async function loadPackage(d: Saved): Promise<Package> {
  const files: Files = new Map();
  if (d.receipt.tree)
    for (const h of fileHashes(d.receipt.tree)) {
      const b = await fileBlob(h);
      if (b) files.set(h, new Uint8Array(await b.arrayBuffer()));
    }
  return { receipt: d.receipt, files };
}

export async function removeDrop(root: string) {
  const d = drops.get()?.get(root);
  if (!d) return;
  drops.set((m) => new Map([...(m ?? [])].filter(([r]) => r !== root)));
  await db.del("drops", root).catch(() => {});
  return async () => {
    update(d);
    drops.set((m) => new Map([...(m ?? [])].sort(([, a], [, b]) => b.savedAt - a.savedAt)));
    await db.put("drops", d).catch(() => {});
  };
}

/** Documents nothing points to any more. Runs at start, so "Undo" always has its files. */
export async function sweepFiles() {
  const used = new Set([...(drops.get()?.values() ?? [])].flatMap((d) => (d.receipt.tree ? fileHashes(d.receipt.tree) : [])));
  for (const k of await db.keys("files").catch(() => [])) if (!used.has(k)) await db.del("files", k).catch(() => {});
}

export const markBackedUp = (roots: string[]) => Promise.all(roots.map((r) => change(r, (d) => ({ ...d, backedUpAt: Date.now() }))));
export const addProof = (root: string, proof: Receipt["proofs"][number], confirmed?: Saved["confirmed"]) =>
  change(root, (d) => ({ ...d, receipt: { ...d.receipt, proofs: [...d.receipt.proofs, proof] }, ...(confirmed && { confirmed }) }));

// ---------------------------------------------------------------- time proofs

export type ProofState =
  | { s: "none" }
  | { s: "waiting" }
  | { s: "ready" }                     // the Bitcoin proof is in the receipt, not yet checked here
  | { s: "confirmed"; time: Date; height: number };

const states = new WeakMap<Receipt, ProofState>();
export function proofState(d: Pick<Saved, "receipt" | "confirmed">): ProofState {
  if (d.confirmed) return { s: "confirmed", time: new Date(d.confirmed.time), height: d.confirmed.height };
  let s = states.get(d.receipt);
  if (!s) {
    const btc = d.receipt.proofs.find((p) => p.type === "bitcoin");
    try {
      s = !btc ? { s: "none" } : bitcoinHeights(fromBase64(btc.ots)).length ? { s: "ready" } : { s: "waiting" };
    } catch {
      s = { s: "none" };
    }
    states.set(d.receipt, s);
  }
  return s;
}

const setStamping = (root: string, v?: string) =>
  stamping.set((m) => {
    const next = new Map(m);
    if (v === undefined) next.delete(root);
    else next.set(root, v);
    return next;
  });

/** Take a drop one step further: get a timestamp, or finish and check the one it has. */
export async function advance(root: string) {
  if (stamping.get().get(root) === "busy") return;
  const d = drops.get()?.get(root);
  if (!d || d.confirmed || (d.kept && !d.receipt.proofs.length)) return;
  setStamping(root, "busy");
  try {
    const btc = d.receipt.proofs.find((p) => p.type === "bitcoin");
    if (!btc) {
      // A prediction lives on Ethereum; there's nothing to send to Bitcoin.
      if (d.receipt.prediction) return setStamping(root);
      const ots = toBase64(await stamp(hexToBytes(root)));
      await addProof(root, { type: "bitcoin", ots });
    } else {
      const receipt = await refreshProofs(d.receipt);
      if (receipt !== d.receipt) await change(root, (x) => ({ ...x, receipt }));
      const now = receipt.proofs.find((p) => p.type === "bitcoin")!;
      const r = await checkBitcoinProof(receipt, now.ots);
      if (r.status === "confirmed") await change(root, (x) => ({ ...x, confirmed: { time: r.time.getTime(), height: r.height } }));
      else if (r.status === "failed") return setStamping(root, r.reason);
    }
    setStamping(root);
  } catch (e) {
    setStamping(root, (e as Error).message);
  }
}

/** Bring every drop up to date, a few at a time. */
export async function advanceAll() {
  const todo = [...(drops.get()?.values() ?? [])].filter((d) => !d.confirmed).map((d) => d.root);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let r; (r = todo.shift()); ) await advance(r); }));
}

export const LEVELS: Record<Level, { name: string; what: string }> = {
  private: { name: "Private", what: "Only you can read it. Share it later, all or part, if you want to." },
  timed: { name: "Timed", what: "Locked until a date you pick. After that, anyone with the link can read it." },
  public: { name: "Public", what: "Anyone with the link can read it now." },
};
