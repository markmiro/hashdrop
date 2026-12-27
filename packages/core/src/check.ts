import { fromBase64, hexToBytes } from "./bytes.ts";
import { predictionRoot } from "./drop.ts";
import { type BitcoinResult, checkBitcoin, upgrade } from "./ots.ts";
import type { Files } from "./pack.ts";
import type { EthereumProof, Proof, Receipt } from "./receipt.ts";
import { type Hex, rootOf, walk } from "./tree.ts";
import { toBase64 } from "./bytes.ts";

export type Contents =
  | { status: "match"; hidden: number; missing: string[] }   // missing: listed, but the document itself wasn't included
  | { status: "sealed" }
  | { status: "mismatch" };

/** Does what's shown add up to the fingerprint? Needs no network. */
export function checkContents(receipt: Receipt, files: Files): Contents {
  if (receipt.prediction) return predictionRoot(receipt.prediction) === receipt.root ? { status: "match", hidden: 0, missing: [] } : { status: "mismatch" };
  if (!receipt.tree) return { status: "sealed" };
  if (rootOf(receipt.tree) !== receipt.root) return { status: "mismatch" };
  let hidden = 0;
  const missing: string[] = [];
  for (const { node, path } of walk(receipt.tree)) {
    if (node.t === "hidden") hidden++;
    if (node.t === "file" && !files.has(node.hash)) missing.push(path);
  }
  return { status: "match", hidden, missing };
}

/** Where a document sits in a drop, if it's in there. */
export const findDocument = (receipt: Receipt, hash: Hex) =>
  receipt.tree ? [...walk(receipt.tree)].filter(({ node }) => node.t === "file" && node.hash === hash) : [];

export type ProofResult = { proof: Proof; result: BitcoinResult | { status: "ethereum" } };

/** Fetch finished Bitcoin proofs. Returns the same receipt if nothing changed. */
export async function refreshProofs(receipt: Receipt): Promise<Receipt> {
  let changed = false;
  const proofs = await Promise.all(
    receipt.proofs.map(async (p) => {
      if (p.type !== "bitcoin") return p;
      const ots = toBase64(await upgrade(fromBase64(p.ots)));
      if (ots === p.ots) return p;
      changed = true;
      return { ...p, ots };
    }),
  );
  return changed ? { ...receipt, proofs } : receipt;
}

export const checkBitcoinProof = (receipt: Receipt, ots: string) => checkBitcoin(fromBase64(ots), hexToBytes(receipt.root));
export type { EthereumProof };
