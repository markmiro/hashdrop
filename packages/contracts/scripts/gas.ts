// Prints the gas table in the README. `pnpm gas [gwei per gas] [dollars per ETH]`
import { createPrediction } from "@hashdrop/core";
import { network } from "hardhat";
import { type Hex, parseEther, stringToHex, toHex } from "viem";

const gwei = Number(process.argv[2] ?? 0.006);
const dollars = Number(process.argv[3] ?? 1577);
const DAY = 24 * 3600;

const { viem, networkHelpers } = await network.create();
const client = await viem.getPublicClient();
const [ann, ben] = await viem.getWalletClients();
const bond = parseEther("0.002");
const drop = await viem.deployContract("HashDrop", [bond]);
const releases = await viem.deployContract("Releases");
const table: Record<string, { gas: number; $: string }> = {};
const measure = async (name: string, tx: Promise<Hex>) => {
  const { gasUsed } = await client.getTransactionReceipt({ hash: await tx });
  table[name] = { gas: Number(gasUsed), $: (Number(gasUsed) * gwei * 1e-9 * dollars).toFixed(4) };
};

// An account's first use costs more (its counters start at zero), so the second is measured.
const root = (n: number) => toHex(n, { size: 32 });
await drop.write.record([root(1)]);
await measure("record", drop.write.record([root(2)]));

const opensAt = new Date(((await networkHelpers.time.latest()) + DAY) * 1000);
const make = async (text: string) => {
  const p = await createPrediction(ann!.account.address, text, opensAt);
  const args = [`0x${p.root}`, BigInt(p.opensAt.getTime() / 1000), toHex(p.sealed)] as const;
  return { args, salt: `0x${p.prediction.salt}` as Hex, id: await drop.read.idOf([ann!.account.address, args[0]]), text };
};
const [first, short, long] = [await make("first"), await make("It will rain in Lisbon on Friday."), await make("🎯".repeat(280))];
await drop.write.predict(first.args, { value: bond });
await measure("predict, 33 bytes of text", drop.write.predict(short.args, { value: bond }));
await measure("predict, 1,120 bytes of text", drop.write.predict(long.args, { value: bond }));
await networkHelpers.time.increase(2 * DAY);
await drop.write.open([first.id, first.salt, first.text]);
await measure("open, 33 bytes of text", drop.write.open([short.id, short.salt, short.text], { account: ben!.account }));
await measure("open, 1,120 bytes of text", drop.write.open([long.id, long.salt, long.text], { account: ben!.account }));

const token = BigInt(short.id);
await measure("mint", drop.write.mint([short.id]));
await measure("list", drop.write.list([token, 1n]));
await measure("buy", drop.write.buy([token], { value: 1n, account: ben!.account }));
await releases.write.announce([stringToHex("x".repeat(1500))]);
await measure("announce, 1,500 bytes", releases.write.announce([stringToHex("y".repeat(1500))]));

console.log(`At ${gwei} gwei and $${dollars} per ETH:`);
console.table(table);
