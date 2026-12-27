import type { Address } from "viem";

export { hashDropAbi, releasesAbi } from "./abi.ts";

/**
 * Where the contracts are, by chain id. Only the local test chain (`pnpm chain`) so far: they are not deployed to any
 * public network.
 */
export const deployments: Record<number, { hashDrop: Address; releases: Address }> = {
  31337: {
    hashDrop: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    releases: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  },
};
