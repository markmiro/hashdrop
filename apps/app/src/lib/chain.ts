/** Everything that talks to Ethereum. Loaded only when a page needs it. */
import { hashDropAbi } from "@hashdrop/contracts";
import { bytesToHex, type EthereumProof, hexToBytes, lockedUntil, openPrediction, type Prediction, type Receipt } from "@hashdrop/core";
import {
  type Address, BaseError, type Chain, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom, type EIP1193Provider, fallback, type Hex, http,
  type PublicClient, UserRejectedRequestError,
} from "viem";
import { base, baseSepolia, hardhat } from "viem/chains";
import type { When } from "../ui/verdict.tsx";
import { LOCAL, network, type Network, networks, rpcSetting } from "./network.ts";
import { createStore } from "./store.ts";

const CHAINS = { 8453: base, 84532: baseSepolia, 31337: hardhat } as Record<number, Chain>;
export const GRACE = 30 * 86400;

const clients = new Map<string, PublicClient>();
export function client(n: Network): PublicClient {
  const own = rpcSetting.get()[n.chainId];
  const key = `${n.chainId} ${own}`;
  let c = clients.get(key);
  if (!c) {
    const urls = own ? [own] : n.rpcs;
    c = createPublicClient({
      chain: CHAINS[n.chainId], batch: { multicall: n.chainId !== LOCAL },
      transport: fallback(urls.map((u) => http(u, { batch: true, timeout: 12_000, retryCount: 1 }))),
      pollingInterval: n.chainId === LOCAL ? 300 : 1500,
    }) as PublicClient;
    clients.set(key, c);
  }
  return c;
}
const net = () => {
  if (!network) throw new Error("The HashDrop contract isn't on a public network yet");
  return network;
};
const contract = (n: Network) => ({ address: n.hashDrop, abi: hashDropAbi }) as const;

// ---------------------------------------------------------------- reading

export type OnChain = {
  id: Hex; root: string; author: Address; at: number; block: number;
  /** 0 if this isn't a prediction. */
  number: number; opensAt: number; openedAt: number; bond: bigint;
  price: bigint; owner?: Address;
};
type Raw = { author: Address; at: bigint; number: number; opensAt: bigint; openedAt: bigint; bond: bigint; block_: bigint; root: Hex };

async function withSale(n: Network, ids: readonly Hex[], raw: readonly Raw[]): Promise<OnChain[]> {
  const c = client(n);
  return Promise.all(
    raw.map(async (r, i) => {
      const id = ids[i]!;
      const [price, owner] = await Promise.all([
        c.readContract({ ...contract(n), functionName: "priceOf", args: [BigInt(id)] }),
        c.readContract({ ...contract(n), functionName: "ownerOf", args: [BigInt(id)] }).catch(() => undefined),
      ]);
      return { id, root: r.root.slice(2), author: r.author, at: Number(r.at), block: Number(r.block_), number: r.number, opensAt: Number(r.opensAt), openedAt: Number(r.openedAt), bond: r.bond, price, ...(owner && { owner }) };
    }),
  );
}

export async function getOne(id: Hex, n = net()): Promise<OnChain | undefined> {
  const raw = await client(n).readContract({ ...contract(n), functionName: "drops", args: [id] });
  return Number(raw.at) ? (await withSale(n, [id], [raw]))[0] : undefined;
}

/** Newest first. `before` is where the last page ended. */
export async function latest(before?: number, author?: Address, size = 20): Promise<{ list: OnChain[]; next: number }> {
  const n = net();
  const c = client(n);
  const end = before ?? Number(author ? await c.readContract({ ...contract(n), functionName: "countOf", args: [author] }) : await c.readContract({ ...contract(n), functionName: "count" }));
  const start = Math.max(0, end - size);
  if (end <= 0) return { list: [], next: 0 };
  const args = [BigInt(start), BigInt(end - start)] as const;
  const [ids, raw] = author ? await c.readContract({ ...contract(n), functionName: "pageOf", args: [author, ...args] }) : await c.readContract({ ...contract(n), functionName: "page", args });
  return { list: (await withSale(n, ids, raw)).reverse(), next: start };
}
export async function everythingBy(author: Address) {
  const out: OnChain[] = [];
  let next: number | undefined;
  do {
    const page = await latest(next, author, 100);
    out.push(...page.list);
    next = page.next;
  } while (next);
  return out;
}

const texts = new Map<Hex, Promise<Opened>>();
export type Opened = { text: string; salt: string } | { junk: string };

/** The locked copy, from the block it was made in. */
async function sealedOf(d: OnChain): Promise<Uint8Array> {
  const n = net();
  const logs = await client(n).getContractEvents({ ...contract(n), eventName: "Predicted", args: { id: d.id }, fromBlock: BigInt(d.block), toBlock: BigInt(d.block) });
  const hex = logs[0]?.args.sealed_;
  if (!hex) throw new Error("The network didn't return the locked copy. Try again, or use another server in Settings.");
  return hexToBytes(hex.slice(2));
}

/** Why a sealed prediction won't open for anyone but its author. Known right away, long before the date. */
export async function sealProblem(d: OnChain): Promise<string | undefined> {
  const sealed = await sealedOf(d);
  try {
    const { opensAt } = lockedUntil(sealed);
    return opensAt.getTime() / 1000 > d.opensAt + 60 ? "It's locked for longer than its author says" : undefined;
  } catch {
    return "It wasn't sealed properly";
  }
}

/** Read a prediction whose date has passed. Needs no wallet, and works whether or not it was opened on chain. */
export const readPrediction = (d: OnChain): Promise<Opened> => {
  let p = texts.get(d.id);
  if (!p) {
    p = (async (): Promise<Opened> => {
      if (d.openedAt) {
        const found = await findOpened(d).catch(() => undefined);
        if (found) return found;
      }
      const sealed = await sealedOf(d);
      const problem = await sealProblem(d);
      if (problem) return { junk: problem };
      try {
        const { text, salt } = await openPrediction(d.author, d.root, sealed);
        return { text, salt };
      } catch (e) {
        const m = (e as Error).message;
        if (/reach the time-lock/.test(m)) throw e;
        return { junk: "What was sealed isn't what was recorded" };
      }
    })();
    texts.set(d.id, p);
    p.catch(() => texts.delete(d.id));
  }
  return p;
};

/** The contract keeps when it was opened, not in which block, and servers won't search far. So work the block out. */
async function findOpened(d: OnChain): Promise<Opened | undefined> {
  const n = net();
  const c = client(n);
  const head = await c.getBlock();
  let lo = { n: d.block, t: d.at }, hi = { n: Number(head.number), t: Number(head.timestamp) };
  for (let i = 0; i < 40; i++) {
    const guess = i % 3 === 2 || hi.t === lo.t ? Math.floor((lo.n + hi.n) / 2) : Math.round(lo.n + ((d.openedAt - lo.t) / (hi.t - lo.t)) * (hi.n - lo.n));
    const at = Math.min(hi.n, Math.max(lo.n, guess));
    const t = Number((await c.getBlock({ blockNumber: BigInt(at) })).timestamp);
    if (t === d.openedAt) {
      const logs = await c.getContractEvents({ ...contract(n), eventName: "Opened", args: { id: d.id }, fromBlock: BigInt(at), toBlock: BigInt(at) });
      const a = logs[0]?.args;
      return a?.text !== undefined && a.salt ? { text: a.text, salt: a.salt.slice(2) } : undefined;
    }
    if (t < d.openedAt) lo = { n: at + 1, t }; else hi = { n: at - 1, t };
    if (lo.n > hi.n) return;
  }
}

/** A drop's Ethereum proof. Only contracts built into this copy of the app count. */
export async function checkEthereumProof(receipt: Receipt, p: EthereumProof): Promise<When> {
  const n = networks.find((x) => x.chainId === p.chainId);
  if (!n || n.hashDrop.toLowerCase() !== p.contract.toLowerCase()) return { s: "failed", reason: "It points to a contract this copy of HashDrop doesn't know" };
  try {
    const d = await getOne(p.id as Hex, n);
    if (!d || d.root !== receipt.root) return { s: "failed", reason: "The contract has no record of this fingerprint" };
    return { s: "confirmed", time: new Date(d.at * 1000) };
  } catch {
    return { s: "unreachable" };
  }
}

export const minBond = async () => client(net()).readContract({ ...contract(net()), functionName: "MIN_BOND" });
export const owedTo = async (a: Address) => client(net()).readContract({ ...contract(net()), functionName: "owed", args: [a] });

// ---------------------------------------------------------------- wallets

type Wallet = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: EIP1193Provider };
export const wallets = createStore<Wallet[]>([]);
export const account = createStore<{ address: Address; via: string } | null>(null);
let provider: EIP1193Provider | "local" | undefined;

addEventListener("eip6963:announceProvider", (e) => {
  const w = (e as CustomEvent<Wallet>).detail;
  if (!w?.info || wallets.get().some((x) => x.info.rdns === w.info.rdns)) return;
  // Icons come from extensions: only pictures, never a link that could call out.
  wallets.set((l) => [...l, { ...w, info: { ...w.info, icon: w.info.icon.startsWith("data:image/") ? w.info.icon : "" } }]);
  if (remembered() === w.info.rdns) void connect(w, true).catch(() => {});
});
dispatchEvent(new Event("eip6963:requestProvider"));

const remembered = () => { try { return localStorage.getItem("hd:wallet"); } catch { return null; } };
const remember = (v: string | null) => { try { v ? localStorage.setItem("hd:wallet", v) : localStorage.removeItem("hd:wallet"); } catch {} };

export async function connect(w: Wallet, quiet = false) {
  const list = (await w.provider.request({ method: quiet ? "eth_accounts" : "eth_requestAccounts" })) as Address[];
  if (!list[0]) return;
  provider = w.provider;
  remember(w.info.rdns);
  account.set({ address: list[0], via: w.info.name });
  w.provider.on?.("accountsChanged", (a) => { if (provider === w.provider) account.set(a[0] ? { address: a[0], via: w.info.name } : null); });
}
/** Hardhat's own accounts, which its node signs for. Local test chain only. */
export async function connectLocal(i = 0) {
  if (network?.chainId !== LOCAL) return;
  const list = (await client(network).request({ method: "eth_accounts" } as never)) as Address[];
  provider = "local";
  remember(`local:${i}`);
  account.set({ address: list[i]!, via: `Test account ${i + 1}` });
}
if (remembered()?.startsWith("local:")) void connectLocal(Number(remembered()!.slice(6))).catch(() => {});
export function disconnect() {
  provider = undefined;
  remember(null);
  account.set(null);
}

/** Send a transaction and wait until it's in a block. */
async function send(call: { functionName: string; args: readonly unknown[]; value?: bigint }) {
  const n = net();
  const from = account.get()?.address;
  if (!provider || !from) throw new Error("Connect a wallet first.");
  const chain = CHAINS[n.chainId]!;
  const w = createWalletClient({ chain, account: from, transport: provider === "local" ? http(n.rpcs[0]) : custom(provider) });
  try {
    if (provider !== "local" && (await w.getChainId()) !== n.chainId)
      await w.switchChain({ id: n.chainId }).catch(async (e) => {
        if (e instanceof UserRejectedRequestError) throw e;
        await w.addChain({ chain });
        await w.switchChain({ id: n.chainId });
      });
    // Trying it first turns a doomed transaction into a readable message instead of a wasted fee.
    const { request } = await client(n).simulateContract({ ...contract(n), ...call, account: from } as never);
    const hash = await w.writeContract(request as never);
    const r = await client(n).waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The network rejected the transaction. Nothing was recorded.");
    return r;
  } catch (e) {
    throw new Error(explain(e));
  }
}

const REASONS: Record<string, string> = {
  AlreadyRecorded: "You've already recorded this.", DepositTooSmall: "The deposit is too small.", OpensAtOutOfRange: "Choose a date between 1 hour and 5 years from now.",
  SealedTooLong: "That's too long.", TooEarly: "It's too early to open this.", AlreadyOpened: "Someone has already opened this.", DoesNotMatch: "This doesn't match what was recorded.",
  NotAuthor: "Only the author can do this.", NotOwner: "Only the owner can do this.", NotForSale: "This isn't for sale any more.", WrongPrice: "The price just changed. Look again before you buy.",
  ERC721InvalidSender: "This already has a certificate.", NothingOwed: "There is nothing to collect.",
};
export function explain(e: unknown): string {
  if (!(e instanceof BaseError)) return (e as Error).message;
  if (e.walk((x) => x instanceof UserRejectedRequestError)) return "You cancelled it in your wallet.";
  const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  if (revert?.data?.errorName) return REASONS[revert.data.errorName] ?? `The contract refused: ${revert.data.errorName}.`;
  if (/insufficient funds|exceeds the balance/i.test(e.message)) return "This account doesn't have enough ETH.";
  if (/fetch|timeout|timed out|HTTP request/i.test(e.message)) return `Couldn't reach ${network?.name ?? "the network"}. Check your connection.`;
  return e.shortMessage;
}

const proofFrom = (id: Hex, r: { blockNumber: bigint; transactionHash: Hex }): EthereumProof => ({ type: "ethereum", chainId: net().chainId, contract: net().hashDrop, id, block: Number(r.blockNumber), tx: r.transactionHash });
export const idOf = (author: Address, root: string) => client(net()).readContract({ ...contract(net()), functionName: "idOf", args: [author, `0x${root}`] });

export async function sendPrediction(p: { prediction: Prediction; root: string; opensAt: Date; sealed: Uint8Array }, bond: bigint) {
  const r = await send({ functionName: "predict", args: [`0x${p.root}`, BigInt(p.opensAt.getTime() / 1000), `0x${bytesToHex(p.sealed)}`], value: bond });
  const id = await idOf(`0x${p.prediction.author}`, p.root);
  return { proof: proofFrom(id, r), time: Number((await client(net()).getBlock({ blockNumber: r.blockNumber })).timestamp) * 1000 };
}
export async function recordRoot(root: string) {
  const r = await send({ functionName: "record", args: [`0x${root}`] });
  return { proof: proofFrom(await idOf(account.get()!.address, root), r) };
}
export const openOnChain = (d: OnChain, o: { text: string; salt: string }) => send({ functionName: "open", args: [d.id, `0x${o.salt}`, o.text] });
export const mint = (id: Hex) => send({ functionName: "mint", args: [id] });
export const setPrice = (id: Hex, wei: bigint) => send({ functionName: "list", args: [BigInt(id), wei] });
export const buy = (id: Hex, wei: bigint) => send({ functionName: "buy", args: [BigInt(id)], value: wei });
export const withdraw = () => send({ functionName: "withdraw", args: [] });
export { formatEther, isAddress, parseEther } from "viem";
