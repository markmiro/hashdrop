/**
 * Copying drops from an old copy of the app to a new one, tab to tab. docs/releasing.md says what a hostile page could
 * try and why it doesn't work. In short:
 * - The old copy only talks to the tab it opened itself, after a press, at the exact address it opened.
 * - The new copy asks the person first, and shows the address the browser gives, not one from the message.
 * - What arrives is treated like a stranger's file: checked against its fingerprint, added, never replacing anything.
 */
import { checkContents, fileHashes, hashBlob, parseReceipt, randomBytes, type Receipt, toBase64Url, walk } from "@hashdrop/core";
import { checkTheme, type Theme } from "huet";
import * as db from "./db.ts";
import { advanceAll, drops, fileBlob, loadDrops, type Saved, titleOf } from "./drops.ts";
import { rpcSetting } from "./network.ts";
import { storageSetting } from "./settings.ts";
import { createStore, type Store } from "./store.ts";
import { type Mode, setMode, setTheme } from "./theme.ts";
import { updates } from "./updates.ts";

/** Later versions must keep understanding this one, or old copies can't move to them. */
const PROTOCOL = "move/1";
const HELLO_WAIT = 20_000;
const REPLY_WAIT = 15_000;

type Look = { theme?: unknown; mode?: string | undefined; auto?: boolean; left?: boolean };
type FromNew = { t: "hello" } | { t: "next"; i: number } | { t: "done" } | { t: "no" };
type FromOld = { t: "offer"; drops: number; bytes: number; look: Look } | { t: "drop"; i: number; drop: Partial<Saved>; files: [string, Blob][] };

const envelope = <T extends FromNew | FromOld>(code: string, m: T) => ({ hashdrop: PROTOCOL, code, ...m });
const open = <T,>(data: any, code: string): T | undefined => (data?.hashdrop === PROTOCOL && data.code === code ? (data as T) : undefined);

const localSetting = (key: string) => { try { return localStorage.getItem(`hd:${key}`); } catch { return null; } };
const sizeOf = (r: Receipt) => {
  const sizes = new Map(r.tree ? [...walk(r.tree)].flatMap(({ node }) => (node.t === "file" ? [[node.hash, node.size] as const] : [])) : []);
  return [...sizes.values()].reduce((a, b) => a + b, 0);
};

// ---------------------------------------------------------------- the old copy

export type Sending = {
  address: string;
  total: number;
  at: number;
  /** cut: the other tab was closed, or the browser separated the two. */
  s: "opening" | "blocked" | "asking" | "sending" | "done" | "refused" | "cut";
};
export const sending = createStore<Sending | null>(null);
let stopSending = () => {};

/** Must run inside a press, or the browser blocks the tab. */
export function moveTo(address: string) {
  stopSending();
  const to = new URL(address).origin;
  const code = toBase64Url(randomBytes(16));
  const list = [...(drops.get()?.values() ?? [])];
  const set = (s: Sending["s"], at = 0) => sending.set({ address, total: list.length, at, s });
  const tab = window.open(`${address}#/move/${code}/${encodeURIComponent(location.origin)}`);
  if (!tab) return set("blocked");
  set("opening");

  const send = (m: FromOld) => tab.postMessage(envelope(code, m), to);
  const listen = async (e: MessageEvent) => {
    if (e.source !== tab || e.origin !== to) return;
    const m = open<FromNew>(e.data, code);
    if (m?.t === "hello") {
      const theme = localSetting("theme");
      send({
        t: "offer", drops: list.length, bytes: list.reduce((n, d) => n + sizeOf(d.receipt), 0),
        look: { theme: theme && JSON.parse(theme), mode: localSetting("mode") ?? undefined, auto: updates.get().auto, left: !!storageSetting.get() || Object.values(rpcSetting.get()).some(Boolean) },
      });
      set("asking");
    } else if (m?.t === "next" && list[m.i]) {
      const { receipt, title, savedAt, backedUpAt, kept } = list[m.i]!;
      // Blobs travel as handles, so a big document isn't read into memory here.
      const files: [string, Blob][] = [];
      for (const h of receipt.tree ? fileHashes(receipt.tree) : []) { const b = await fileBlob(h); if (b) files.push([h, b]); }
      send({ t: "drop", i: m.i, files, drop: { receipt, title, savedAt, ...(backedUpAt && { backedUpAt }), ...(kept && { kept }) } });
      set("sending", m.i + 1);
    } else if (m?.t === "done" || m?.t === "no") {
      stopSending();
      set(m.t === "done" ? "done" : "refused", list.length);
    }
  };
  const started = Date.now();
  const timer = setInterval(() => {
    const now = sending.get()!;
    if (tab.closed) { stopSending(); set("cut", now.at); }
    // It may only be slow, so keep listening.
    else if (now.s === "opening" && Date.now() - started > HELLO_WAIT) set("cut");
  }, 1000);
  stopSending = () => { removeEventListener("message", listen); clearInterval(timer); };
  addEventListener("message", listen);
}

// ---------------------------------------------------------------- the new copy

export type Receiving =
  | { s: "waiting" }
  | { s: "lost" }                                                            // nobody to copy from
  | { s: "asking"; from: string; drops: number; bytes: number; colors: boolean }
  | { s: "copying"; at: number; total: number; quiet: boolean }              // quiet: the old tab stopped answering
  | { s: "done"; copied: number; had: number; bad: number; left: boolean }                 // left: some settings stayed behind
  | { s: "cut"; copied: number; total: number; why: "closed" | "full" | "unsaved" }  // stopped part-way
  | { s: "refused" };

export function receive(code: string, address: string) {
  let from = "";
  try { from = new URL(decodeURIComponent(address)).origin; } catch {}
  const state: Store<Receiving> = createStore<Receiving>({ s: "waiting" });
  const old = window.opener as Window | null;
  let offer: Extract<FromOld, { t: "offer" }> | undefined;
  let answer: ((m: Extract<FromOld, { t: "drop" }> | undefined) => void) | undefined;
  const send = (m: FromNew) => old?.postMessage(envelope(code, m), from);

  const listen = (e: MessageEvent) => {
    if (e.source !== old || e.origin !== from) return;
    const m = open<FromOld>(e.data, code);
    if (m?.t === "offer" && !offer && Number.isSafeInteger(m.drops) && m.drops >= 0 && Number.isSafeInteger(m.bytes) && m.bytes >= 0) {
      offer = m;
      state.set({ s: "asking", from: e.origin, drops: m.drops, bytes: m.bytes, colors: !!(m.look?.theme || m.look?.mode) });
    } else if (m?.t === "drop") answer?.(m);
  };
  const started = Date.now();
  const timer = setInterval(() => {
    const now = state.get();
    if (old!.closed || (now.s === "waiting" && Date.now() - started > HELLO_WAIT)) {
      if (now.s === "waiting" || now.s === "asking") { stop(); state.set({ s: "lost" }); }
      else answer?.(undefined);
    }
  }, 1000);
  function stop() {
    removeEventListener("message", listen);
    clearInterval(timer);
    answer?.(undefined);
  }

  const next = (i: number) =>
    new Promise<Extract<FromOld, { t: "drop" }> | undefined>((resolve) => {
      const quiet = setTimeout(() => state.set((s) => (s.s === "copying" ? { ...s, quiet: true } : s)), REPLY_WAIT);
      answer = (m) => {
        if (m && m.i !== i) return;
        clearTimeout(quiet);
        answer = undefined;
        resolve(m);
      };
      send({ t: "next", i });
    });

  async function accept() {
    const { drops: total, bytes, look } = offer!;
    let copied = 0, had = 0, bad = 0, room = bytes;
    await loadDrops();
    applyLook(look);
    for (let i = 0; i < total; i++) {
      state.set({ s: "copying", at: i, total, quiet: false });
      const m = await next(i);
      if (!m) return finish({ s: "cut", copied, total, why: "closed" });
      try {
        const got = await checked(m, room);
        room -= got.bytes;
        const mine = drops.get()?.get(got.drop.root);
        // Yours stays as it is, unless you only had someone's shared copy and this one is the original.
        if (mine && !(mine.kept && got.drop.receipt.secret && !got.drop.kept)) had++;
        else {
          try { await db.putDrop(got.drop, got.files); }
          catch (e) { return finish({ s: "cut", copied, total, why: (e as Error)?.name === "QuotaExceededError" ? "full" : "unsaved" }); }
          drops.set((all) => new Map([...(all ?? []), [got.drop.root, got.drop]]));
          copied++;
        }
      } catch { bad++; }
    }
    send({ t: "done" });
    finish({ s: "done", copied, had, bad, left: !!look?.left });
  }
  /** Whatever happened, the two tabs have nothing more to do with each other. */
  function finish(s: Receiving) {
    stop();
    state.set(s);
    window.opener = null;
    void loadDrops().then(advanceAll);
  }

  // In a frame, another page could be drawn over the question.
  if (!old || window.top !== window || !/^https?:/.test(from)) { clearInterval(timer); state.set({ s: "lost" }); }
  else {
    addEventListener("message", listen);
    send({ t: "hello" });
  }
  return { state, stop, accept, refuse: () => { send({ t: "no" }); finish({ s: "refused" }); } };
}

/** A drop from the other tab, if every document has the right hash and it all adds up. */
async function checked({ drop, files }: Extract<FromOld, { t: "drop" }>, room: number) {
  const receipt = parseReceipt(drop.receipt);
  const wanted = new Set(receipt.tree ? fileHashes(receipt.tree) : []);
  const good: [string, Blob][] = [];
  let bytes = 0;
  for (const [hash, blob] of files) {
    if (!wanted.delete(hash)) continue;
    if ((bytes += blob.size) > room) throw new Error("More than was offered");
    if ((await hashBlob(blob)) !== hash) throw new Error("A document doesn't match");
    good.push([hash, blob]);
  }
  if (checkContents(receipt, new Map()).status === "mismatch") throw new Error("Doesn't add up");
  const time = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const backedUpAt = time(drop.backedUpAt);
  // `confirmed` is left out on purpose: this copy looks at Bitcoin itself before saying "proven".
  const saved: Saved = {
    root: receipt.root, receipt, savedAt: time(drop.savedAt) ?? Date.parse(receipt.createdAt),
    title: typeof drop.title === "string" ? drop.title.slice(0, 500) : titleOf(receipt),
    ...(backedUpAt && { backedUpAt }), ...(drop.kept === true && { kept: true }),
  };
  return { drop: saved, files: good, bytes };
}

/** Colors, light or dark, and when to check for updates, where nothing was chosen here yet. */
function applyLook(look: Look | undefined) {
  try {
    if (look?.theme && !localSetting("theme")) { checkTheme(look.theme); setTheme(look.theme as Theme); }
  } catch {}
  if ((look?.mode === "light" || look?.mode === "dark") && !localSetting("mode")) setMode(look.mode as Mode);
  if (look?.auto === false) updates.set((s) => ({ ...s, auto: false }));
}
