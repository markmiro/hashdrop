/**
 * OpenTimestamps: free timestamps in the Bitcoin blockchain.
 *
 * Only what HashDrop needs: stamp a SHA-256 digest, read and write `.ots` files
 * the standard client accepts, fetch the finished proof, and check it against
 * block headers. The published JavaScript client is from 2022 and needs Node
 * modules that don't run in a browser.
 */
import { ripemd160, sha1 } from "@noble/hashes/legacy.js";
import { bytesToHex, concatBytes, equalBytes, hexToBytes, sha256, utf8ToBytes } from "./bytes.ts";

export type Attestation =
  | { kind: "pending"; uri: string }
  | { kind: "bitcoin"; height: number }
  | { kind: "unknown"; tag: string; payload: Uint8Array };
export type Timestamp = { msg: Uint8Array; attestations: Attestation[]; ops: [op: Uint8Array, next: Timestamp][] };

/** Calendars that answer browsers. Each is run by someone else, and one honest one is enough. */
export const CALENDARS = [
  "https://a.pool.opentimestamps.org",
  "https://b.pool.opentimestamps.org",
  "https://a.pool.eternitywall.com",
];
/** Where proofs may point us to. Anything else in a proof is ignored rather than contacted. */
const KNOWN_CALENDAR = /^https:\/\/[a-z0-9-]+(\.btc)?\.calendar\.(opentimestamps\.org|eternitywall\.com|catallaxy\.com)$/;

const MAGIC = hexToBytes("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294");
const PENDING = "83dfe30d2ef90c8e";
const BITCOIN = "0588960d73d71901";
const MAX_OPS = 4096;

class Reader {
  at = 0;
  steps = 0;
  data: Uint8Array;
  constructor(data: Uint8Array) {
    this.data = data;
  }
  take(n: number) {
    if (this.at + n > this.data.length) throw new Error("The timestamp proof is cut short");
    return this.data.subarray(this.at, (this.at += n));
  }
  byte = () => this.take(1)[0]!;
  varuint() {
    let value = 0;
    for (let shift = 0; shift < 49; shift += 7) {
      const b = this.byte();
      value += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return value;
    }
    throw new Error("Bad number in the timestamp proof");
  }
  varbytes(max: number) {
    const n = this.varuint();
    if (n > max) throw new Error("Bad length in the timestamp proof");
    return this.take(n);
  }
}
const varuint = (n: number) => {
  const out: number[] = [];
  do {
    const b = n % 128;
    n = Math.floor(n / 128);
    out.push(n ? b | 0x80 : b);
  } while (n);
  return Uint8Array.from(out);
};
const varbytes = (b: Uint8Array) => concatBytes(varuint(b.length), b);

function readOp(r: Reader, tag: number): Uint8Array {
  if (tag === 0xf0 || tag === 0xf1) return concatBytes(Uint8Array.of(tag), r.varbytes(4096));
  if (tag === 0x08 || tag === 0x02 || tag === 0x03) return Uint8Array.of(tag);
  throw new Error("The timestamp proof uses a step HashDrop doesn't know");
}
function applyOp(op: Uint8Array, msg: Uint8Array): Uint8Array {
  switch (op[0]) {
    case 0xf0: return concatBytes(msg, op.subarray(1));
    case 0xf1: return concatBytes(op.subarray(1), msg);
    case 0x08: return sha256(msg);
    case 0x02: return sha1(msg);
    default: return ripemd160(msg);
  }
}
const writeOp = (op: Uint8Array) => (op.length > 1 ? concatBytes(op.subarray(0, 1), varbytes(op.subarray(1))) : op);

function readTimestamp(r: Reader, msg: Uint8Array, depth = 0): Timestamp {
  if (depth > 256) throw new Error("The timestamp proof is too deep");
  const ts: Timestamp = { msg, attestations: [], ops: [] };
  const item = (tag: number) => {
    if (++r.steps > MAX_OPS) throw new Error("The timestamp proof is too long");
    if (tag !== 0) {
      const op = readOp(r, tag);
      ts.ops.push([op, readTimestamp(r, applyOp(op, msg), depth + 1)]);
      return;
    }
    const kind = bytesToHex(r.take(8));
    const payload = r.varbytes(8192);
    const p = new Reader(payload);
    if (kind === PENDING) ts.attestations.push({ kind: "pending", uri: new TextDecoder().decode(p.varbytes(1000)) });
    else if (kind === BITCOIN) ts.attestations.push({ kind: "bitcoin", height: p.varuint() });
    else ts.attestations.push({ kind: "unknown", tag: kind, payload });
  };
  let tag = r.byte();
  while (tag === 0xff) {
    item(r.byte());
    tag = r.byte();
  }
  item(tag);
  return ts;
}

function writeAttestation(a: Attestation): Uint8Array {
  const [tag, payload] =
    a.kind === "pending" ? [PENDING, varbytes(utf8ToBytes(a.uri))]
    : a.kind === "bitcoin" ? [BITCOIN, varuint(a.height)]
    : [a.tag, a.payload];
  return concatBytes(Uint8Array.of(0), hexToBytes(tag), varbytes(payload));
}
function writeTimestamp(ts: Timestamp): Uint8Array {
  const items = [...ts.attestations.map(writeAttestation), ...ts.ops.map(([op, next]) => concatBytes(writeOp(op), writeTimestamp(next)))];
  if (!items.length) throw new Error("Empty timestamp");
  return concatBytes(...items.flatMap((item, i) => (i < items.length - 1 ? [Uint8Array.of(0xff), item] : [item])));
}

export function parseOts(file: Uint8Array): Timestamp {
  const r = new Reader(file);
  if (!equalBytes(r.take(MAGIC.length), MAGIC)) throw new Error("Not an OpenTimestamps proof");
  if (r.varuint() !== 1) throw new Error("Unknown OpenTimestamps version");
  if (r.byte() !== 0x08) throw new Error("The timestamp isn't of a SHA-256 hash");
  const ts = readTimestamp(r, r.take(32));
  if (r.at !== file.length) throw new Error("Extra data after the timestamp proof");
  return ts;
}
export const writeOts = (ts: Timestamp) => concatBytes(MAGIC, varuint(1), Uint8Array.of(0x08), ts.msg, writeTimestamp(ts));

function merge(into: Timestamp, from: Timestamp) {
  for (const a of from.attestations)
    if (!into.attestations.some((b) => equalBytes(writeAttestation(a), writeAttestation(b)))) into.attestations.push(a);
  for (const [op, next] of from.ops) {
    const same = into.ops.find(([o]) => equalBytes(o, op));
    if (same) merge(same[1], next);
    else into.ops.push([op, next]);
  }
}

function* nodes(ts: Timestamp): Generator<Timestamp> {
  yield ts;
  for (const [, next] of ts.ops) yield* nodes(next);
}
/** Keep just the path that leads to `target`. */
function prune(ts: Timestamp, target: Timestamp, keep: Attestation): Timestamp | undefined {
  if (ts === target) return { msg: ts.msg, attestations: [keep], ops: [] };
  for (const [op, next] of ts.ops) {
    const kept = prune(next, target, keep);
    if (kept) return { msg: ts.msg, attestations: [], ops: [[op, kept]] };
  }
}

async function getBytes(url: string, init: RequestInit = {}, ms = 10_000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms), referrerPolicy: "no-referrer", credentials: "omit" });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Send a digest to the calendars. Works if at least one answers. */
export async function stamp(digest: Uint8Array, calendars = CALENDARS): Promise<Uint8Array> {
  const ts: Timestamp = { msg: digest, attestations: [], ops: [] };
  const answers = await Promise.allSettled(
    calendars.map(async (url) => {
      const body = await getBytes(`${url}/digest`, { method: "POST", body: digest.slice().buffer, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
      return readTimestamp(new Reader(body), digest);
    }),
  );
  for (const a of answers) if (a.status === "fulfilled") merge(ts, a.value);
  if (!ts.ops.length && !ts.attestations.length) throw new Error("None of the timestamp servers answered. Check your connection and try again.");
  return writeOts(ts);
}

/** Ask the calendars for the finished proof. Returns the same bytes if there is nothing new. */
export async function upgrade(file: Uint8Array): Promise<Uint8Array> {
  const ts = parseOts(file);
  const waiting = [...nodes(ts)].flatMap((n) => n.attestations.flatMap((a) => (a.kind === "pending" && KNOWN_CALENDAR.test(a.uri) ? [{ n, uri: a.uri }] : [])));
  if (!waiting.length || bitcoinHeights(file).length) return file;
  await Promise.allSettled(
    waiting.map(async ({ n, uri }) => merge(n, readTimestamp(new Reader(await getBytes(`${uri}/timestamp/${bytesToHex(n.msg)}`)), n.msg))),
  );
  const done = [...nodes(ts)].flatMap((n) => n.attestations.flatMap((a) => (a.kind === "bitcoin" ? [{ n, a }] : []))).sort((x, y) => x.a.height - y.a.height)[0];
  return done ? writeOts(prune(ts, done.n, done.a)!) : file;
}

export const bitcoinHeights = (file: Uint8Array) =>
  [...nodes(parseOts(file))].flatMap((n) => n.attestations.flatMap((a) => (a.kind === "bitcoin" ? [a.height] : [])));

export const EXPLORERS = ["https://blockstream.info/api", "https://mempool.space/api"];

export type BitcoinResult =
  | { status: "confirmed"; time: Date; height: number; checkedWith: string[] }
  | { status: "waiting" }
  | { status: "unreachable" }
  | { status: "failed"; reason: string };

/** Check a proof for `root` against block headers from independent explorers. */
export async function checkBitcoin(file: Uint8Array, root: Uint8Array, explorers = EXPLORERS): Promise<BitcoinResult> {
  let ts: Timestamp;
  try {
    ts = parseOts(file);
  } catch (e) {
    return { status: "failed", reason: (e as Error).message };
  }
  if (!equalBytes(ts.msg, root)) return { status: "failed", reason: "This timestamp belongs to a different drop" };
  const claims = [...nodes(ts)].flatMap((n) => n.attestations.flatMap((a) => (a.kind === "bitcoin" ? [{ height: a.height, msg: n.msg }] : [])));
  if (!claims.length) return { status: "waiting" };
  const { height, msg } = claims.sort((a, b) => a.height - b.height)[0]!;
  const merkle = bytesToHex(msg.slice().reverse());
  const answers = await Promise.allSettled(
    explorers.map(async (api) => {
      const hash = new TextDecoder().decode(await getBytes(`${api}/block-height/${height}`)).trim();
      if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Bad answer");
      const block = JSON.parse(new TextDecoder().decode(await getBytes(`${api}/block/${hash}`))) as { merkle_root: string; timestamp: number };
      return { host: new URL(api).host, ...block };
    }),
  );
  const ok = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  if (!ok.length) return { status: "unreachable" };
  if (ok.some((b) => b.merkle_root !== merkle)) return { status: "failed", reason: `The proof doesn't match Bitcoin block ${height}` };
  return { status: "confirmed", time: new Date(Math.max(...ok.map((b) => b.timestamp)) * 1000), height, checkedWith: ok.map((b) => b.host) };
}
