import { createPrediction, MAX_SEALED, type Receipt, sealedSize } from "@hashdrop/core";
import { IconLock } from "@tabler/icons-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  account, buy, everythingBy, formatEther, getOne, GRACE, idOf, isAddress, latest, minBond, mint, type OnChain, type Opened, openOnChain, owedTo,
  parseEther, readPrediction, recordRoot, sealProblem, sendPrediction, setPrice, withdraw,
} from "../lib/chain.ts";
import { addProof, removeDrop, saveDrop } from "../lib/drops.ts";
import { formatDay, formatRelative, formatTime, plural } from "../lib/format.ts";
import { network, networks } from "../lib/network.ts";
import { go, href } from "../lib/router.ts";
import { createStore, useStore } from "../lib/store.ts";
import { Bad, Button, CopyButton, cx, Dialog, Field, Fingerprint, inputClass, Mark, Notice, PageTitle, Segments, Spinner, toast } from "../ui/kit.tsx";
import { inAMonth, OpensAt } from "../ui/opens.tsx";
import { AccountButton, ConnectDialog, shortAddress } from "../ui/wallet.tsx";

const eth = (wei: bigint) => `${formatEther(wei)} ETH`;
const seconds = () => Date.now() / 1000;
/** Goes up after every transaction, so lists read the chain again. */
const changes = createStore(0);

const NotLive = () => (
  <div className="mx-auto max-w-2xl">
    <PageTitle>Predictions</PageTitle>
    <Notice title="Not available yet">Predictions need the HashDrop contract, and it isn't on a public network yet. Until then you can make a timed drop: it's locked until a date too, but it isn't numbered and has no deposit.</Notice>
  </div>
);

/** Runs a transaction: one at a time, with a message when it fails. */
function useSend() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (name: string, f: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(name);
    try {
      await f();
      changes.set((n) => n + 1);
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, { tone: "bad" });
    } finally {
      setBusy(null);
    }
  };
  return [busy, run] as const;
}

// ---------------------------------------------------------------- making one

const draftText = createStore("");
const draftDate = createStore(inAMonth());

function Compose() {
  const text = useStore(draftText);
  const opensAt = useStore(draftDate);
  const me = useStore(account);
  const [bond, setBond] = useState<bigint>();
  const [connecting, setConnecting] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, run] = useSend();
  useEffect(() => void minBond().then(setBond, () => {}), []);

  const size = sealedSize(text.trim());
  const left = Math.floor((MAX_SEALED - size) / 2);
  const when = new Date(opensAt).getTime();
  const wrong = {
    text: !text.trim() ? "Write what you think will happen." : size > MAX_SEALED ? "This is too long. Shorten it a little." : undefined,
    date: !opensAt || when < Date.now() + 65 * 60_000 ? "Choose a time at least an hour from now." : when > Date.now() + 5 * 365 * 86400_000 ? "Choose a time within 5 years." : undefined,
  };

  const submit = () => {
    setTried(true);
    if (wrong.text || wrong.date) return;
    if (!me) return setConnecting(true);
    void run("predict", async () => {
      const p = await createPrediction(me.address, text.trim(), new Date(opensAt));
      const deposit = bond ?? (await minBond());
      const receipt: Receipt = { hashdrop: 1, root: p.root, level: "timed", createdAt: new Date().toISOString(), prediction: p.prediction, proofs: [] };
      // Saved before it's sent: without the salt, not even the author could open it early or if the lock network failed.
      await saveDrop(receipt, []);
      try {
        const { proof, time } = await sendPrediction(p, deposit);
        await addProof(p.root, proof, { time, height: proof.block, chainId: proof.chainId });
        draftText.set("");
        setTried(false);
        go(`p/${proof.chainId}/${proof.id}`);
      } catch (e) {
        await removeDrop(p.root);
        throw e;
      }
    });
  };

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }}>
      <Field label="What will happen?" error={tried ? wrong.text : undefined} hint={left < 200 && left >= 0 ? `About ${left} characters left` : "Be specific enough that a stranger could say whether it came true."}>
        {(p) => <textarea {...p} rows={3} value={text} onChange={(e) => draftText.set(e.target.value)} placeholder="It will rain in Lisbon on at least ten days in March" className={cx(inputClass, "h-auto min-h-24 resize-none py-2.5 leading-6 [field-sizing:content]")} />}
      </Field>
      <OpensAt value={opensAt} onChange={(v) => draftDate.set(v)} error={tried ? wrong.date : undefined} />
      <div className="grid gap-2.5">
        <Button type="submit" kind="main" size="lg" busy={busy === "predict"} className="w-full">{busy ? "Confirm in your wallet" : "Make the prediction"}</Button>
        <p className="text-sm huet-text-60">Deposit: <span className="tabular-nums">{bond === undefined ? "…" : eth(bond)}</span>. You get it back when the prediction opens, right or wrong. It's lost if nobody can open it within 30 days of its date. The network fee isn't returned.</p>
      </div>
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </form>
  );
}

// ---------------------------------------------------------------- lists

/** Reading a prediction takes real work, so a long list does one at a time. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(f: () => Promise<T>) => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };

export type Shown =
  | { s: "sealed" } | { s: "junk"; why: string } | { s: "reading" } | { s: "offline"; why: string }
  | { s: "open"; opened: Extract<Opened, { text: string }> };
export function usePrediction(d: OnChain): Shown {
  const due = d.opensAt <= seconds();
  const [state, set] = useState<Shown>(due ? { s: "reading" } : { s: "sealed" });
  useEffect(() => {
    let live = true;
    const show = (v: Shown) => live && set(v);
    if (d.opensAt > seconds()) void sealProblem(d).then((why) => why && show({ s: "junk", why }), () => {});
    else void inTurn(() => readPrediction(d)).then((o) => show("junk" in o ? { s: "junk", why: o.junk } : { s: "open", opened: o }), (e: Error) => show({ s: "offline", why: e.message }));
    return () => { live = false; };
  }, [d.id, d.openedAt, due]);
  return state;
}

export function PredictionText({ d, shown, big }: { d: OnChain; shown: Shown; big?: boolean }) {
  if (shown.s === "open") return <p dir="auto" className={cx("whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:isolate]", big ? "text-xl leading-8" : "text-[17px] leading-7")}>{shown.opened.text}</p>;
  if (shown.s === "junk") return <p><Bad>{d.opensAt > seconds() ? "Nobody but the author can open this" : "Can't be opened"}. {shown.why}.</Bad></p>;
  if (shown.s === "reading") return <p className="flex items-center gap-2 huet-text-60"><Spinner />Opening</p>;
  if (shown.s === "offline") return <p className="huet-text-70">{shown.why}</p>;
  return <p className="flex items-center gap-2 huet-text-70"><IconLock size={18} stroke={1.7} />Locked until {formatDay(d.opensAt * 1000)}</p>;
}

/** What the record says, in one line. */
export function statusOf(d: OnChain, shown: Shown): { text: string; bad?: boolean } {
  const now = seconds();
  if (d.opensAt > now) return { text: `Opens ${formatRelative(d.opensAt * 1000)}` };
  if (d.openedAt) return d.openedAt > d.opensAt + GRACE ? { text: "Opened too late, deposit lost", bad: true } : { text: `Opened ${formatDay(d.openedAt * 1000)}` };
  if (now > d.opensAt + GRACE) return { text: "Never opened by its author, deposit lost", bad: true };
  return shown.s === "junk" ? { text: "Due, and can't be opened", bad: true } : { text: `Due ${formatRelative(d.opensAt * 1000)}, deposit still held` };
}

type CardProps = { d: OnChain; total?: number; noAuthor?: boolean };
const PredictionCard = (p: CardProps) => <PredictionRow {...p} shown={usePrediction(p.d)} />;
export function PredictionRow({ d, shown, total, noAuthor }: CardProps & { shown: Shown }) {
  const status = statusOf(d, shown);
  return (
    <li className="relative flex gap-4 rounded-xl border huet-border-20 p-4 hover:huet-bg-5 sm:p-5">
      <Mark root={d.root} className="mt-0.5 size-9 sm:size-10" />
      <div className="grid min-w-0 grow gap-2">
        <PredictionText d={d} shown={shown} />
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm huet-text-60">
          <a className="font-medium huet-text-80 after:absolute after:inset-0" href={href(`p/${network!.chainId}/${d.id}`)}>Prediction {d.number}{total !== undefined && ` of ${total}`}</a>
          {!noAuthor && <a className="relative -my-1.5 py-1.5 font-mono text-[13px] hover:underline" href={href(`record/${d.author}`)}>{shortAddress(d.author)}</a>}
          <span>Made {formatDay(d.at * 1000)}</span>
          {status.bad ? <Bad>{status.text}</Bad> : <span>{status.text}</span>}
          {d.price > 0n && <span className="huet-text-80">For sale, {eth(d.price)}</span>}
        </p>
      </div>
    </li>
  );
}

function useList(load: () => Promise<{ list: OnChain[]; next: number }>) {
  const [state, set] = useState<{ list?: OnChain[]; next?: number; error?: string }>({});
  const version = useStore(changes);
  const refresh = useCallback(() => void load().then(set, (e: Error) => set({ error: e.message.split("\n")[0]! })), [load]);
  useEffect(refresh, [refresh, version]);
  return [state, set, refresh] as const;
}
const Failed = ({ retry }: { retry: () => void }) => <Notice tone="warn" title={`Couldn't reach ${network!.name}`} action={<Button size="sm" onClick={retry}>Try again</Button>}>Check your connection, or choose another server in Settings.</Notice>;
const Loading = () => <div className="grid min-h-40 place-items-center huet-text-60"><Spinner className="size-5" /></div>;

export function Predict() {
  if (!network) return <NotLive />;
  return <Live />;
}
function Live() {
  const [show, setShow] = useState<"all" | "sale">("all");
  const [more, setMore] = useState(false);
  const [{ list, next, error }, set, refresh] = useList(useCallback(() => latest(), []));
  const rows = list?.filter((d) => d.number > 0 && (show === "all" || d.price > 0n));
  return (
    <>
      <PageTitle aside={<AccountButton />}>Predictions</PageTitle>
      <div className="grid items-start gap-x-10 gap-y-10 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="grid gap-5 lg:sticky lg:top-6">
          <Compose />
        </div>
        <section className="grid gap-3">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Latest</h2>
            <Segments label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "All" }, { value: "sale", label: "For sale" }]} />
          </div>
          {error ? <Failed retry={refresh} /> : !rows ? <Loading /> : (
            <>
              <ul className="grid gap-3">{rows.map((d) => <PredictionCard key={d.id} d={d} />)}</ul>
              {!rows.length && !next && <p className="py-10 text-center huet-text-60">{show === "sale" ? "Nothing is for sale." : "No predictions yet. Yours would be the first."}</p>}
              {!!next && <Button busy={more} className="justify-self-center" onClick={async () => { setMore(true); try { const p = await latest(next); set({ list: [...list!, ...p.list], next: p.next }); } catch (e) { toast((e as Error).message.split("\n")[0]!, { tone: "bad" }); } setMore(false); }}>Show older</Button>}
            </>
          )}
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- one account's record

export function RecordPage({ address }: { address: string }) {
  if (!network) return <NotLive />;
  if (!isAddress(address, { strict: false })) return <Notice tone="bad" title="That isn't an account address" />;
  return <Account address={address} />;
}
export function Tally({ all }: { all: OnChain[] }) {
  const now = seconds();
  const n = (f: (d: OnChain) => boolean) => all.filter(f).length;
  return (
    <>
      <dl className="grid grid-cols-3 overflow-hidden rounded-xl border huet-border-20 text-center">
        {([["Opened", n((d) => !!d.openedAt)], ["Still locked", n((d) => !d.openedAt && d.opensAt > now)], ["Due, not opened", n((d) => !d.openedAt && d.opensAt <= now)]] as const).map(([k, v]) => (
          <div key={k} className="grid content-start gap-0.5 px-2 py-3.5"><dd className={cx("text-2xl font-semibold tabular-nums", k.startsWith("Due") && v > 0 && "huet-text-red-100")}>{v.toLocaleString()}</dd><dt className="text-sm huet-text-70">{k}</dt></div>
        ))}
      </dl>
      <Notice>
        {all.length === 1 ? "This is the only prediction this account has made." : `These are all ${all.length.toLocaleString()} predictions this account has made, hits and misses.`} It can't leave any out, but the same person may have other accounts. {all.length < 6 && `Someone with ${2 ** all.length} accounts can always have one that got ${all.length === 1 ? "a yes-or-no question" : `${all.length} yes-or-no questions`} right, so a record this short says little.`}
      </Notice>
    </>
  );
}
function Account({ address }: { address: `0x${string}` }) {
  const me = useStore(account);
  const version = useStore(changes);
  const [{ list, error }, , refresh] = useList(useCallback(async () => ({ list: await everythingBy(address), next: 0 }), [address]));
  const [owed, setOwed] = useState(0n);
  const [busy, run] = useSend();
  const mine = me?.address.toLowerCase() === address.toLowerCase();
  useEffect(() => { if (mine) void owedTo(address).then(setOwed, () => {}); }, [mine, address, version]);
  const all = list?.filter((d) => d.number > 0);
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div>
        <PageTitle aside={<CopyButton size="sm" text={address}>Copy address</CopyButton>}>{mine ? "Your prediction record" : "Prediction record"}</PageTitle>
        <p className="-mt-3 font-mono text-sm break-all huet-text-70">{address}</p>
      </div>
      {error ? <Failed retry={refresh} /> : !all ? <Loading /> : !all.length ? <p className="py-10 text-center huet-text-60">This account hasn't made any predictions.</p> : (
        <>
          <Tally all={all} />
          {owed > 0n && <Notice tone="good" title={`${eth(owed)} is waiting for you`} action={<Button size="sm" busy={busy === "withdraw"} onClick={() => void run("withdraw", withdraw, "Collected")}>Collect</Button>}>A payment to this account didn't go through, so the contract kept it for you.</Notice>}
          <ul className="grid gap-3">{all.map((d) => <PredictionCard key={d.id} d={d} total={all.length} noAuthor />)}</ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- one prediction

export function PredictionPage({ chainId, id }: { chainId: string; id: string }) {
  if (!networks.some((n) => n.chainId === Number(chainId)) || network?.chainId !== Number(chainId))
    return <Notice title="This copy of HashDrop doesn't know that network">The link points to a prediction on another network. A newer version may be able to open it.</Notice>;
  if (!/^0x[0-9a-f]{64}$/.test(id)) return <Notice tone="bad" title="This link is damaged or was cut short" />;
  return <Single id={id as `0x${string}`} />;
}
function Single({ id }: { id: `0x${string}` }) {
  const version = useStore(changes);
  const [state, set] = useState<{ d?: OnChain | undefined; total?: number; error?: boolean; none?: boolean }>({});
  const load = useCallback(async () => {
    try {
      const d = await getOne(id);
      if (!d) return set({ none: true });
      const total = d.number ? (await everythingBy(d.author)).filter((x) => x.number).length : 0;
      set({ d, total });
    } catch {
      set({ error: true });
    }
  }, [id]);
  useEffect(() => void load(), [load, version]);
  if (state.error) return <Failed retry={() => void load()} />;
  if (state.none) return <Notice title="There's no such record on this network" />;
  if (!state.d) return <Loading />;
  return <Opening d={state.d} total={state.total!} />;
}
const Opening = (p: { d: OnChain; total: number }) => <SingleBody {...p} shown={usePrediction(p.d)} />;
export function SingleBody({ d, total, shown }: { d: OnChain; total: number; shown: Shown }) {
  const status = statusOf(d, shown);
  const me = useStore(account);
  const [busy, run] = useSend();
  const [connecting, setConnecting] = useState(false);
  const due = d.opensAt <= seconds() && !d.openedAt;
  const facts: [string, ReactNode][] = [
    ["Made", formatTime(d.at * 1000)],
    ["Opens", formatTime(d.opensAt * 1000)],
    ["Status", status.bad ? <Bad>{status.text}</Bad> : <span>{status.text}</span>],
    ["Deposit", `${eth(d.bond)}, ${d.openedAt && d.openedAt <= d.opensAt + GRACE ? "returned" : seconds() > d.opensAt + GRACE ? "lost" : "held until it opens"}`],
    ["Author", <a className="font-mono text-sm break-all underline underline-offset-2" href={href(`record/${d.author}`)}>{d.author}</a>],
  ];
  return (
    <article className="mx-auto grid max-w-3xl gap-6">
      <header className="flex items-center gap-4">
        <Mark root={d.root} className="size-14 sm:size-16" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Prediction {d.number} of {total}</h1>
          <p className="huet-text-70">by <a className="font-mono text-sm underline underline-offset-2" href={href(`record/${d.author}`)}>{shortAddress(d.author)}</a>. {total > 1 ? `See the other ${total === 2 ? "one" : total - 1} before you judge it.` : "It's the only one this account has made."}</p>
        </div>
      </header>
      <div className="rounded-xl border huet-border-20 p-5 sm:p-6"><PredictionText d={d} shown={shown} big /></div>
      {due && shown.s === "open" && (
        <Notice title={seconds() > d.opensAt + GRACE ? "The deposit is already lost" : `The author's ${eth(d.bond)} deposit is still held`} action={
          <Button size="sm" busy={busy === "open"} onClick={() => me ? void run("open", () => openOnChain(d, shown.opened), "Opened on the chain") : setConnecting(true)}>Open it on the chain</Button>
        }>{seconds() > d.opensAt + GRACE ? "Opening it on the chain still puts the text on the record." : "Opening it on the chain puts the text on the record and returns the deposit to the author. Anyone can do it, for the network fee."}</Notice>
      )}
      <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-[8rem_minmax(0,1fr)]">
        {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-sm leading-6 huet-text-60">{k}</dt><dd className="-mt-2 sm:mt-0">{v}</dd></div>)}
      </dl>
      <Certificate d={d} />
      <section className="grid gap-2"><h2 className="text-sm font-medium">Fingerprint</h2><Fingerprint root={d.root} /></section>
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </article>
  );
}

// ---------------------------------------------------------------- certificates

/** Mint, sell and buy. Shown for anything recorded on the chain. */
export function Certificate({ d }: { d: OnChain }) {
  const me = useStore(account);
  const [busy, run] = useSend();
  const [pricing, setPricing] = useState(false);
  const [buying, setBuying] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const is = (a?: string) => !!a && a.toLowerCase() === me?.address.toLowerCase();
  const mine = is(d.owner);
  if (!d.owner && !is(d.author)) return null;

  return (
    <section className="grid gap-3 rounded-xl border huet-border-20 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 grow basis-60">
          <h2 className="font-medium">Certificate</h2>
          <p className="text-sm huet-text-70">
            {!d.owner ? "Turn this record into an NFT that you can keep, give away or sell. You stay the author either way."
              : <>Owned by {mine ? "you" : <span className="font-mono text-[13px]">{shortAddress(d.owner)}</span>}{d.price > 0n ? `, for sale at ${eth(d.price)}` : ""}.</>}
          </p>
        </div>
        <div className="flex gap-2">
          {!d.owner && <Button size="sm" busy={busy === "mint"} onClick={() => void run("mint", () => mint(d.id), "Certificate made")}>Make a certificate</Button>}
          {mine && d.price > 0n && <Button size="sm" kind="quiet" busy={busy === "unlist"} onClick={() => void run("unlist", () => setPrice(d.id, 0n), "Not for sale any more")}>Stop selling</Button>}
          {mine && <Button size="sm" onClick={() => setPricing(true)}>{d.price > 0n ? "Change price" : "Sell"}</Button>}
          {d.owner && !mine && d.price > 0n && <Button size="sm" kind="main" onClick={() => (me ? setBuying(true) : setConnecting(true))}>Buy</Button>}
        </div>
      </div>
      <Dialog open={pricing} onClose={() => setPricing(false)} title="Sell this certificate">
        <PriceForm d={d} busy={busy === "list"} onSubmit={(wei) => void run("list", () => setPrice(d.id, wei), "Listed for sale").then(() => setPricing(false))} />
      </Dialog>
      <Dialog open={buying} onClose={() => setBuying(false)} title={`Buy for ${eth(d.price)}`}>
        <div className="grid gap-4 text-[15px]">
          <p>You get the certificate. You don't become the author, you don't get rights to the contents, and if the contents are private you don't get to read them.</p>
          <p>All of the price goes to the seller. A sale can't be undone, and it may never be worth anything to anyone else.</p>
          <Button kind="main" busy={busy === "buy"} onClick={() => void run("buy", () => buy(d.id, d.price), "It's yours").then(() => setBuying(false))}>Buy for {eth(d.price)}</Button>
        </div>
      </Dialog>
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </section>
  );
}
function PriceForm({ d, busy, onSubmit }: { d: OnChain; busy: boolean; onSubmit: (wei: bigint) => void }) {
  const [value, setValue] = useState(d.price > 0n ? formatEther(d.price) : "");
  const [error, setError] = useState("");
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const clean = value.trim().replace(",", ".");
      if (!/^\d*\.?\d{1,18}$/.test(clean) || parseEther(clean) === 0n) return setError("Enter a price, such as 0.05.");
      onSubmit(parseEther(clean));
    }}>
      <Field label="Price in ETH" error={error} hint="No commission. Anyone can buy it at this price until you stop selling.">
        {(p) => <input {...p} autoFocus inputMode="decimal" autoComplete="off" className={inputClass} value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} placeholder="0.05" />}
      </Field>
      <p className="text-sm huet-text-70">This sells the certificate, not the contents or your authorship. If the drop is private and you want the buyer to read it, send them a link yourself.</p>
      <Button type="submit" kind="main" busy={busy}>Put it up for sale</Button>
    </form>
  );
}

/** For an ordinary drop on this device: put its fingerprint on the chain, then the certificate section appears. */
export function DropCertificate({ root, id: known }: { root: string; id?: string | undefined }) {
  const me = useStore(account);
  const version = useStore(changes);
  const [d, set] = useState<OnChain | null>();
  const [busy, run] = useSend();
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const id = known ?? (me ? await idOf(me.address, root) : undefined);
      const found = id ? await getOne(id as `0x${string}`) : undefined;
      if (live) set(found ?? null);
    })().catch(() => {});
    return () => { live = false; };
  }, [root, known, me, version]);
  if (d) return <Certificate d={d} />;
  return (
    <section className="grid gap-3 rounded-xl border huet-border-20 p-4">
      <div>
        <h2 className="font-medium">Certificate</h2>
        <p className="mt-1 text-sm huet-text-70">Record this fingerprint on {network!.name} too, and you can turn it into an NFT to keep or sell. It links the drop to your wallet's address, in public.</p>
      </div>
      <Button busy={busy === "record"} onClick={() => me ? void run("record", async () => { const { proof } = await recordRoot(root); await addProof(root, proof); }, "Recorded") : setConnecting(true)}>{me ? "Record it" : "Connect a wallet"}</Button>
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </section>
  );
}
