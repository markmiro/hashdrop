import { predictionRoot } from "@hashdrop/core";
import { network } from "hardhat";
import { type Address, type Hex, encodeFunctionData, parseEther, toHex } from "viem";
import { hashDropAbi } from "../src/index.ts";

export const BOND = parseEther("0.002");
export const HOUR = 3600;
export const DAY = 24 * HOUR;
export const SALT = toHex(7, { size: 32 });
export const { viem, networkHelpers } = await network.create();
export const { time } = networkHelpers;
export const check = viem.assertions;

export async function deploy() {
  const drop = await viem.deployContract("HashDrop", [BOND]);
  const [ann, ben, cat, dee] = (await viem.getWalletClients()) as [Wallet, Wallet, Wallet, Wallet];
  return { drop, ann, ben, cat, dee, client: await viem.getPublicClient() };
}
type Wallet = Awaited<ReturnType<typeof viem.getWalletClients>>[number];
type HashDrop = Awaited<ReturnType<typeof deploy>>["drop"];

/** The root of a prediction, computed by packages/core. */
export const rootFor = (author: Address, text: string, salt: Hex = SALT): Hex =>
  `0x${predictionRoot({ author: author.slice(2), salt: salt.slice(2), text })}`;

/** Makes a prediction from `wallet` that can be opened a day later. */
export async function predict(drop: HashDrop, wallet: Wallet, text: string, sealed: Hex = "0x1234", value = BOND) {
  const author = wallet.account.address;
  const root = rootFor(author, text);
  const opensAt = BigInt((await time.latest()) + DAY);
  const tx = await drop.write.predict([root, opensAt, sealed], { account: wallet.account, value });
  return { id: await drop.read.idOf([author, root]), root, opensAt, tx };
}

/** A contract that uses HashDrop, and can misbehave when it is paid. */
export async function actorFor(drop: HashDrop) {
  const actor = await viem.deployContract("Actor");
  const run = (data: Hex, value = 0n) => actor.write.run([drop.address, data], { value });
  return { actor, run };
}

export const Mode = { Accept: 0, Reject: 1, BurnGas: 2, ReturnBomb: 3 } as const;
export const call = ((args: object) => encodeFunctionData({ abi: hashDropAbi, ...args } as never)) as unknown as (args: {
  functionName: string;
  args?: readonly unknown[];
}) => Hex;
