import type { EthereumProof, Receipt } from "@hashdrop/core";
import type { When } from "../ui/verdict.tsx";
export async function checkEthereumProof(_receipt: Receipt, _p: EthereumProof): Promise<When> {
  return { s: "unreachable" };
}
