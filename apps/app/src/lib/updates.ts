import { bytesToHex, bytesToUtf8, compareVersions, findRelease, GATEWAYS, hexToBytes, type Manifest, readManifest, sha256, type SignedManifest, type Source } from "@hashdrop/core";
import committed from "../../../../releases/publisher.json" with { type: "json" };
import { type Network, networks, rpcSetting } from "./network.ts";
import { gatewaysFor, here } from "./place.ts";
import { createSetting, createStore, useStore } from "./store.ts";

export const VERSION = __APP_VERSION__;

export type Publisher = typeof committed;
export const publisher: Publisher = committed;
/** The development key's private half is public, so a notice signed with it proves nothing. */
export const isDevelopment = publisher.key === publisher.developmentKey;

const DAY = 86_400_000;
const SILENCE = 30 * DAY;
const WAIT = 15_000;

/** What one place said last time: a version, or why there wasn't one. */
export type Answer = { version?: string; error?: string };
type State = {
  auto: boolean;
  /** The newest notice seen so far, as signed. Kept, so a source going quiet can't take it back. */
  signed?: SignedManifest;
  skipped?: string;
  firstAt?: number;
  checkedAt?: number;
  heardAt?: number;
  answers?: Record<string, Answer>;
};
export const updates = createSetting<State>("updates", { auto: true });
export const checking = createStore(false);

// ---------------------------------------------------------------- asking

const NO_NOTICE = "No release there yet";
const QUIET = "Didn't answer";

async function getJson(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(WAIT), cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    throw new Error(QUIET);
  }
  if (res.status === 404) throw new Error(NO_NOTICE);
  if (!res.ok) throw new Error(QUIET);
  return res.json().catch(() => { throw new Error("Not a release notice"); });
}

/** `Releases.latest(account)`. Written out, because an Ethereum library is a lot to load for one read. */
async function fromChain(rpc: string, address: string, account: string): Promise<unknown> {
  const data = `0x4a4aac1a${account.slice(2).toLowerCase().padStart(64, "0")}`;
  let hex: string;
  try {
    const res = await fetch(rpc, {
      method: "POST", signal: AbortSignal.timeout(WAIT), credentials: "omit", referrerPolicy: "no-referrer", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: address, data }, "latest"] }),
    });
    hex = (await res.json()).result.slice(2);
  } catch {
    throw new Error(QUIET);
  }
  // Where the bytes start, how many there are, then the bytes.
  const length = Number(BigInt(`0x${hex.slice(64, 128) || 0}`));
  if (!length) throw new Error(NO_NOTICE);
  try {
    return JSON.parse(bytesToUtf8(hexToBytes(hex.slice(128, 128 + length * 2))));
  } catch {
    throw new Error("Not a release notice");
  }
}

type Chain = Pick<Network, "name" | "rpcs" | "releases">;
/** Every place a notice can be, by the name people see. No loaders: not set up. */
export function placesToAsk(p: Publisher, gateways: string[], chain?: Chain): { name: string; load: Source["load"][] }[] {
  const { publisher: account } = p.ethereum;
  // Gateways and Ethereum servers can be behind each other, so each is asked and the newest notice counts.
  return [
    { name: chain?.name ?? "Base", load: chain?.releases && account ? chain.rpcs.map((rpc) => () => fromChain(rpc, chain.releases!, account)) : [] },
    { name: "IPFS", load: p.ipns ? gateways.map((g) => () => getJson(`${g.replace(/\/ipfs\/$/, "/ipns/")}${p.ipns}`)) : [] },
    { name: "GitHub", load: p.github ? [() => getJson(p.github)] : [] },
  ];
}
function places() {
  const chain = networks.find((n) => n.chainId === publisher.ethereum.chainId);
  const own = chain && rpcSetting.get()[chain.chainId];
  return placesToAsk(publisher, gatewaysFor(here(), GATEWAYS), chain && { ...chain, ...(own && { rpcs: [own] }) });
}
export const placeNames = () => places().map(({ name, load }) => ({ name, on: load.length > 0 }));

export async function askAll(list: ReturnType<typeof placesToAsk>, key: string) {
  const { sources } = await findRelease(list.flatMap(({ name, load }) => load.map((l) => ({ name, load: l }))), key);
  const newest = sources.filter((s) => s.manifest).sort((a, b) => compareVersions(b.manifest!.version, a.manifest!.version));
  const answers: Record<string, Answer> = {};
  for (const { name } of list) {
    const said = sources.filter((s) => s.name === name);
    const best = newest.find((s) => s.name === name);
    // A wrong answer says more than silence.
    if (said.length) answers[name] = best ? { version: best.manifest!.version } : { error: (said.find((s) => s.error !== QUIET) ?? said[0]!).error! };
  }
  return { signed: newest[0]?.signed, answers };
}

export async function check() {
  if (checking.get()) return;
  checking.set(true);
  try {
    const { signed, answers } = await askAll(places(), publisher.key);
    const now = Date.now();
    updates.set((s) => {
      const old = noticeIn(s);
      const newer = signed && (!old || compareVersions(readManifest(signed, publisher.key).version, old.version) > 0);
      return { ...s, answers, firstAt: s.firstAt ?? now, checkedAt: now, ...(signed && { heardAt: now }), ...(newer && { signed }) };
    });
  } finally {
    checking.set(false);
  }
}

/** Once a day at most, and after the page has been drawn. */
export function checkAtStart() {
  const { auto, checkedAt = 0 } = updates.get();
  if (auto && Math.abs(Date.now() - checkedAt) > DAY) setTimeout(() => void check(), 1500);
}

// ---------------------------------------------------------------- what we know

/** Checked again every time it's read, because on a shared address another site could have written it. */
let read: { signed: SignedManifest; notice: Manifest | undefined } | undefined;
export function noticeIn({ signed }: State): Manifest | undefined {
  if (!signed) return;
  if (read?.signed !== signed) {
    let notice: Manifest | undefined;
    try { notice = readManifest(signed, publisher.key); } catch {}
    read = { signed, notice };
  }
  return read!.notice;
}

export function useUpdates() {
  const state = useStore(updates);
  const notice = noticeIn(state);
  const newer = notice && compareVersions(notice.version, VERSION) > 0 ? notice : undefined;
  const heard = state.heardAt ?? state.firstAt;
  return { state, notice, newer, skipped: !!newer && state.skipped === newer.version, silentSince: heard && state.checkedAt && state.checkedAt - heard > SILENCE ? heard : undefined };
}

// ---------------------------------------------------------------- the one-file app

export const htmlFile = (m: Manifest) => m.files.find((f) => f.name.endsWith(".html"));

/** The one-file app, from any gateway, if it's exactly the file in the signed notice. */
export async function fetchHtml(m: Manifest, gateways = gatewaysFor(here(), GATEWAYS)): Promise<{ name: string; bytes: Uint8Array }> {
  const file = htmlFile(m);
  if (!file) throw new Error("This version has no single file to download.");
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(60_000)]);
  let wrong = false;
  try {
    return await Promise.any(gateways.map(async (g) => {
      const res = await fetch(`${g}${m.cid}/${file.name}`, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!res.ok) throw new Error(String(res.status));
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === file.size && bytesToHex(sha256(bytes)) === file.sha256) return { name: file.name, bytes };
      wrong = true;
      throw new Error("Wrong file");
    }));
  } catch {
    throw new Error(wrong ? "What came back isn't the file in the signed notice, so it wasn't saved." : "No IPFS gateway answered with the file. Try again later.");
  } finally {
    stop.abort();
  }
}
