import { type Hex, type Node, parseNode } from "./tree.ts";

export type Level = "private" | "timed" | "public";
export type BitcoinProof = { type: "bitcoin"; ots: string };
export type EthereumProof = { type: "ethereum"; chainId: number; contract: string; id: string; block: number; tx: string };
export type Proof = BitcoinProof | EthereumProof;
export type Lock = { round: number; opensAt: string; key: string; body: string };
export type Prediction = { author: Hex; salt: Hex; text: string };

export type Receipt = {
  hashdrop: 1;
  root: Hex;
  level: Level;
  createdAt: string;
  secret?: Hex;
  tree?: Node;
  prediction?: Prediction;
  lock?: Lock;
  proofs: Proof[];
};

/** Read a receipt that came from someone else. Copies only the fields we know. */
export function parseReceipt(x: unknown): Receipt {
  const o = x as Record<string, any>;
  const bad = (what: string): never => {
    throw new Error(`This drop has a bad ${what}`);
  };
  if (!o || typeof o !== "object" || !("hashdrop" in o)) throw new Error("This isn't a HashDrop drop");
  if (o.hashdrop !== 1) throw new Error("This drop was made by a newer version of HashDrop");
  const hex = (v: unknown, bytes: number, what: string): string =>
    typeof v === "string" && v.length === bytes * 2 && /^[0-9a-f]+$/.test(v) ? v : bad(what);
  const str = (v: unknown, what: string): string => (typeof v === "string" ? v : bad(what));
  const date = (v: unknown, what: string): string => (Number.isNaN(Date.parse(str(v, what))) ? bad(what) : (v as string));
  const int = (v: unknown, what: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : bad(what));
  if (!["private", "timed", "public"].includes(o.level)) bad("level");
  if (!Array.isArray(o.proofs) || o.proofs.length > 16) bad("list of proofs");
  const r: Receipt = {
    hashdrop: 1,
    root: hex(o.root, 32, "fingerprint"),
    level: o.level,
    createdAt: date(o.createdAt, "date"),
    proofs: o.proofs.map((p: any): Proof => {
      if (p?.type === "bitcoin") return { type: "bitcoin", ots: str(p.ots, "Bitcoin proof") };
      if (p?.type === "ethereum")
        return { type: "ethereum", chainId: int(p.chainId, "chain"), contract: str(p.contract, "contract"), id: str(p.id, "record"), block: int(p.block, "block"), tx: str(p.tx, "transaction") };
      return bad("proof");
    }),
  };
  if (o.secret !== undefined) r.secret = hex(o.secret, 32, "secret");
  if (o.tree !== undefined) r.tree = parseNode(o.tree);
  if (o.prediction !== undefined)
    r.prediction = { author: hex(o.prediction?.author, 20, "author"), salt: hex(o.prediction?.salt, 32, "salt"), text: str(o.prediction?.text, "prediction") };
  if (o.lock !== undefined)
    r.lock = { round: int(o.lock?.round, "time lock"), opensAt: date(o.lock?.opensAt, "opening date"), key: str(o.lock?.key, "time lock"), body: str(o.lock?.body, "time lock") };
  return r;
}
