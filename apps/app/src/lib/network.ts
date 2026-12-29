import { deployments } from "@hashdrop/contracts";
import { createSetting, useStore } from "./store.ts";

/** What the app needs to know about a chain before loading the code that talks to it. */
export type Network = { chainId: number; name: string; rpcs: string[]; explorer?: string; hashDrop: `0x${string}`; releases?: `0x${string}` };

const KNOWN: Record<number, Omit<Network, "hashDrop" | "chainId">> = {
  8453: { name: "Base", rpcs: ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.drpc.org"], explorer: "https://basescan.org" },
  84532: { name: "Base Sepolia (test money)", rpcs: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"], explorer: "https://sepolia.basescan.org" },
  31337: { name: "Local test chain", rpcs: [import.meta.env.VITE_LOCAL_RPC ?? "http://127.0.0.1:8545"] },
};
export const LOCAL = 31337;

/** Your own address for a chain's server, instead of the public ones. */
export const rpcSetting = createSetting<Record<number, string>>("rpc", {});

const live = Object.entries(deployments)
  .map(([id, d]) => ({ chainId: Number(id), ...KNOWN[Number(id)]!, ...d }))
  .filter((n) => n.name && (n.chainId !== LOCAL || __TEST_PAGES__));

/** Every network a proof may point to. */
export const networks: Network[] = live;
/** The one predictions use: the public one if there is one. Undefined until the contract is deployed. */
export const network: Network | undefined = live.find((n) => n.chainId === 8453) ?? live.find((n) => n.chainId === 84532) ?? live[0];
export const useRpc = (id: number) => useStore(rpcSetting)[id];
