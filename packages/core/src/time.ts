const GENESIS = 1692803367;
const PERIOD = 3;

/** First drand quicknet round at or after a time. */
export const roundAfter = (when: Date) => Math.max(1, Math.ceil((when.getTime() / 1000 - GENESIS) / PERIOD) + 1);
export const roundOpensAt = (round: number) => new Date((GENESIS + (round - 1) * PERIOD) * 1000);
