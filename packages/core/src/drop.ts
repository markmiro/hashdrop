import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { bytesToHex, concatBytes, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from "./bytes.ts";
import { type Files, fileHashes, type Package, packZip, unpackZip } from "./pack.ts";
import type { Level, Prediction, Receipt } from "./receipt.ts";
import { roundAfter, roundOpensAt } from "./time.ts";
import { buildTree, type Entry, type Hex, hashParts, type Node, redact, rootOf } from "./tree.ts";

/** Time-locked and public drops travel whole, so they're kept to a size that can. */
export const MAX_CARRIED = 25 * 1024 * 1024;

export type NewDrop = { title: string; level: Level; entries: Entry[]; files: Files; opensAt?: Date };

/** Fingerprint, and lock if timed. No network. Time proofs are added afterwards. */
export async function createDrop({ title, level, entries, files, opensAt }: NewDrop): Promise<Receipt> {
  const secret = bytesToHex(randomBytes(32));
  const tree = buildTree(secret, { t: "folder", name: title, children: entries });
  const receipt: Receipt = { hashdrop: 1, root: rootOf(tree), level, createdAt: new Date().toISOString(), secret, tree, proofs: [] };
  if (level !== "timed") return receipt;

  if (!opensAt) throw new Error("Choose when it opens");
  const round = roundAfter(opensAt);
  const { lock } = await import("./lock.ts");
  const key = randomBytes(32);
  const nonce = randomBytes(24);
  const { secret: _, ...open } = receipt;
  const body = xchacha20poly1305(key, nonce).encrypt(packZip({ receipt: open, files }));
  receipt.lock = {
    round,
    opensAt: roundOpensAt(round).toISOString(),
    key: toBase64(await lock(round, key)),
    body: toBase64(concatBytes(nonce, body)),
  };
  return receipt;
}

/** Open a timed drop once its date has passed. */
export async function openTimed(receipt: Receipt): Promise<Package> {
  if (!receipt.lock) throw new Error("This drop has no time lock");
  const { unlock } = await import("./lock.ts");
  const key = await unlock(fromBase64(receipt.lock.key));
  const body = fromBase64(receipt.lock.body);
  const inside = unpackZip(xchacha20poly1305(key, body.subarray(0, 24)).decrypt(body.subarray(24)));
  if (!inside.receipt.tree || rootOf(inside.receipt.tree) !== receipt.root)
    throw new Error("The time lock opened, but what's inside doesn't match the fingerprint");
  return { receipt: { ...receipt, tree: inside.receipt.tree }, files: inside.files };
}

export type Share =
  | { what: "proof" }                          // the fingerprint and when; nothing about the contents
  | { what: "all" }
  | { what: "some"; paths: ReadonlySet<string> };

/**
 * The version of a drop to give away. The secret never leaves: it would reveal
 * the salts of documents that are still hidden.
 */
export function shareable({ receipt, files }: Package, share: Share): Package {
  const { secret: _s, tree, prediction, lock, ...rest } = receipt;
  if (share.what === "proof") return { receipt: lock ? { ...rest, lock } : rest, files: new Map() };
  if (prediction) return { receipt: { ...rest, prediction }, files: new Map() };
  if (!tree) throw new Error("This drop hasn't been opened, so there is nothing to show");
  const shown: Node = share.what === "all" ? tree : redact(tree, share.paths);
  const keep = new Set(fileHashes(shown));
  return { receipt: { ...rest, tree: shown }, files: new Map([...files].filter(([h]) => keep.has(h))) };
}

// ---------------------------------------------------------------- predictions

/** What the contract takes, sealed. */
export const MAX_SEALED = 2048;
/** Size once sealed, without sealing it: the lock itself adds 359 bytes. */
export const sealedSize = (text: string) => 359 + utf8ToBytes(JSON.stringify({ salt: "0".repeat(64), text })).length;

export const predictionRoot = (p: Prediction): Hex =>
  bytesToHex(hashParts("prediction", hexToBytes(p.author), hexToBytes(p.salt), utf8ToBytes(p.text)));

export async function createPrediction(author: string, text: string, opensAt: Date) {
  if (sealedSize(text) > MAX_SEALED) throw new Error("This prediction is too long");
  const prediction: Prediction = { author: author.replace(/^0x/, "").toLowerCase(), salt: bytesToHex(randomBytes(32)), text };
  const round = roundAfter(opensAt);
  const { lock } = await import("./lock.ts");
  const sealed = await lock(round, utf8ToBytes(JSON.stringify({ salt: prediction.salt, text })));
  return { prediction, root: predictionRoot(prediction), opensAt: roundOpensAt(round), sealed };
}

/** Open the copy kept on chain, and check it's what the author committed to. */
export async function openPrediction(author: string, root: Hex, sealed: Uint8Array): Promise<Prediction> {
  const { unlock } = await import("./lock.ts");
  const inside = JSON.parse(new TextDecoder().decode(await unlock(sealed)));
  const p: Prediction = { author: author.replace(/^0x/, "").toLowerCase(), salt: String(inside?.salt), text: String(inside?.text) };
  if (!/^[0-9a-f]{64}$/.test(p.salt) || predictionRoot(p) !== root) throw new Error("What's inside doesn't match the fingerprint, so this prediction can't be opened");
  return p;
}
