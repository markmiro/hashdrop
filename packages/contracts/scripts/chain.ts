/**
 * A local chain for the app: starts a node on port 8545, deploys both contracts to the addresses in src/index.ts, and
 * fills it with example drops dated over the last year. The clock ends at the real time. Nothing is saved on exit.
 */
import { bytesToHex, createPrediction } from "@hashdrop/core";
import { artifacts, network } from "hardhat";
import { type Address, type Hex, createPublicClient, createTestClient, createWalletClient, http, parseEther, sha256, toHex } from "viem";
import { hardhat } from "viem/chains";
import { deployments, hashDropAbi, releasesAbi } from "../src/index.ts";

const PORT = 8545;
const HOUR = 3600;
const DAY = 24 * HOUR;
const BOND = parseEther("0.002");
const now = Math.floor(Date.now() / 1000);

const server = await network.createServer({ override: { initialDate: new Date((now - 365 * DAY) * 1000) } }, "127.0.0.1", PORT);
await server.listen();

const transport = http(`http://127.0.0.1:${PORT}`);
const client = createPublicClient({ chain: hardhat, transport, pollingInterval: 20 });
const node = createTestClient({ chain: hardhat, mode: "hardhat", transport });
const wallet = createWalletClient({ chain: hardhat, transport });
const [deployer, ann, ben, cat] = (await wallet.getAddresses()) as [Address, Address, Address, Address];

const done = async (tx: Promise<Hex>) => {
  const receipt = await client.waitForTransactionReceipt({ hash: await tx });
  if (receipt.status !== "success") throw new Error(`Transaction ${receipt.transactionHash} failed`);
  return receipt;
};
const deploy = async (name: "HashDrop" | "Releases", args: bigint[], expected: Address) => {
  const { bytecode } = await artifacts.readArtifact(name);
  const abi = name === "HashDrop" ? hashDropAbi : releasesAbi;
  const { contractAddress } = await done(wallet.deployContract({ abi, bytecode: bytecode as Hex, args, account: deployer } as never));
  if (contractAddress?.toLowerCase() !== expected.toLowerCase()) throw new Error(`${name} is at ${contractAddress}, not ${expected}`);
};
const { hashDrop, releases } = deployments[31337]!;
await deploy("HashDrop", [BOND], hashDrop);
await deploy("Releases", [], releases);

// ---------------------------------------------------------------- example drops

const drop = { address: hashDrop, abi: hashDropAbi } as const;
const idOf = (author: Address, root: Hex) => client.readContract({ ...drop, functionName: "idOf", args: [author, root] });

type Step = { at: number; run: () => Promise<unknown> };
const steps: Step[] = [];
const rows: Record<string, string>[] = [];
const names = new Map([[ann, "Account 1"], [ben, "Account 2"], [cat, "Account 3"]]);
const date = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");

type Example = { author: Address; text: string; made: number; opens: number; opened?: number; by?: Address; price?: string; junk?: true; state: string };

/** Times are seconds from now. */
async function prediction({ author, text, made, opens, opened, by = author, price, junk, state }: Example) {
  const p = await createPrediction(author, text, new Date((now + opens) * 1000));
  const root: Hex = `0x${p.root}`;
  const opensAt = p.opensAt.getTime() / 1000;
  const id = await idOf(author, root);
  const sealed: Hex = junk ? toHex("This is not a time-locked prediction") : `0x${bytesToHex(p.sealed)}`;
  steps.push({
    at: now + made,
    run: () => done(wallet.writeContract({ ...drop, functionName: "predict", args: [root, BigInt(opensAt), sealed], value: BOND, account: author })),
  });
  if (opened !== undefined)
    steps.push({
      at: now + opened,
      run: () => done(wallet.writeContract({ ...drop, functionName: "open", args: [id, `0x${p.prediction.salt}`, text], account: by })),
    });
  if (price)
    steps.push({
      at: now + (opened ?? made) + HOUR,
      run: async () => {
        await done(wallet.writeContract({ ...drop, functionName: "mint", args: [id], account: author }));
        await done(wallet.writeContract({ ...drop, functionName: "list", args: [BigInt(id), parseEther(price)], account: author }));
      },
    });
  rows.push({ author: names.get(author)!, opens: date(opensAt), state, text, id });
}

await prediction({ author: ann, text: "It will rain in Lisbon on at least ten of the next sixty days.", made: -300 * DAY, opens: -240 * DAY, opened: -239 * DAY, by: ben, state: "Opened on time, by account 2" });
await prediction({ author: ann, text: "The new tram line will open within three months.", made: -200 * DAY, opens: -120 * DAY, opened: -119 * DAY, state: "Opened on time" });
await prediction({ author: ann, text: "Our team will ship the redesign with fewer than five open bugs. 🐛", made: -150 * DAY, opens: -100 * DAY, opened: -60 * DAY, state: "Opened late" });
await prediction({ author: ann, text: "The museum will extend its opening hours.", made: -20 * DAY, opens: -2 * DAY, state: "Due, not opened. Anyone can open it" });
await prediction({ author: ann, text: "The city council will approve the bike lane on Rua Augusta.", made: -10 * DAY, opens: 200 * DAY, state: "Sealed" });
await prediction({ author: ben, text: "The old cinema will be sold to a hotel group.", made: -90 * DAY, opens: -45 * DAY, opened: -44 * DAY, price: "0.05", state: "Opened on time. Certificate for sale at 0.05 ETH" });
await prediction({ author: ben, text: "The river will stay below the flood mark this month.", made: -70 * DAY, opens: -35 * DAY, state: "Due over 30 days ago, not opened. Deposit lost" });
await prediction({ author: ben, text: "The bakery on the corner will sell out by noon tomorrow.", made: -DAY, opens: 5 * 60, state: "Sealed, opens 5 minutes after start" });
await prediction({ author: cat, text: "This text is only in this script.", made: -58 * DAY, opens: -50 * DAY, junk: true, state: "Due, but the author sealed junk, so it can't be opened" });

const plain = sha256(toHex("example"));
steps.push({ at: now - 30 * DAY, run: () => done(wallet.writeContract({ ...drop, functionName: "record", args: [plain], account: cat })) });
rows.push({ author: names.get(cat)!, opens: "", state: "Recorded, not a prediction", text: "", id: await idOf(cat, plain) });

for (const { at, run } of steps.sort((a, b) => a.at - b.at)) {
  await node.setNextBlockTimestamp({ timestamp: BigInt(at) });
  await run();
}
await node.setNextBlockTimestamp({ timestamp: BigInt(Math.floor(Date.now() / 1000)) });
await node.mine({ blocks: 1 });

console.log(`
Local chain on http://127.0.0.1:${PORT} (chain id ${await client.getChainId()}). Press Ctrl+C to stop; nothing is saved.

HashDrop  ${hashDrop}
Releases  ${releases}   (no notices yet)
`);
for (const [address, name] of names) console.log(`${name}  ${address}`);
console.log(`
These are Hardhat's usual test accounts. Their keys are public, so never send real money to them.
`);
for (const r of rows) console.log(`${r.author}  ${r.state}\n  ${r.text || "(fingerprint only)"}${r.opens ? `\n  opens ${r.opens} UTC` : ""}\n  ${r.id}\n`);
