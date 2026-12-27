const GENESIS = 1692803367;
const PERIOD = 3;

/** First drand quicknet round at or after a time. */
export const roundAfter = (when: Date) => Math.max(1, Math.ceil((when.getTime() / 1000 - GENESIS) / PERIOD) + 1);
export const roundOpensAt = (round: number) => new Date((GENESIS + (round - 1) * PERIOD) * 1000);

/** The drand network the locks use. */
export const QUICKNET = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";

/** When a locked file really opens, which may not be what its author claims. Throws if it isn't locked at all. */
export function lockedUntil(locked: Uint8Array): { round: number; opensAt: Date } {
  const m = /^age-encryption\.org\/v1\n-> tlock (\d+) ([0-9a-f]{64})\n/.exec(new TextDecoder("latin1").decode(locked.subarray(0, 256)));
  if (!m || m[2] !== QUICKNET) throw new Error("This isn't locked with a network HashDrop knows");
  const round = Number(m[1]);
  return { round, opensAt: roundOpensAt(round) };
}
