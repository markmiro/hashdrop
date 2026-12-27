import {
  checkBitcoinProof, checkContents, fetchCid, type Package, openTimed, type Receipt, refreshProofs, unpackLink, unpackZip, walk,
} from "@hashdrop/core";
import { IconBookmark, IconBookmarkFilled, IconRefresh } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { titleOf, saveDrop, removeDrop, useDrop, useDrops } from "../lib/drops.ts";
import { formatRelative, formatTime } from "../lib/format.ts";
import { href } from "../lib/router.ts";
import { DocTree, Preview } from "../ui/docs.tsx";
import { Button, Fingerprint, Mark, Notice, Spinner } from "../ui/kit.tsx";
import { say, Verdict, type When } from "../ui/verdict.tsx";

/** A drop file opened from this device, on its way to `#/view`. */
let handed: Package | null = null;
export const handOver = (p: Package) => { handed = p; };

type Loaded = { pkg?: Package; error?: string };

/** Someone else's drop: from a link, from IPFS, or from a file. */
export function View({ from, value }: { from: "link" | "ipfs" | "file"; value: string }) {
  const [{ pkg, error }, set] = useState<Loaded>(() => {
    try {
      if (from === "link") return { pkg: unpackLink(value) };
      if (from === "file") return handed ? { pkg: handed } : { error: "Open the drop file again from the Check page. It isn't kept when the page reloads." };
    } catch (e) {
      return { error: (e as Error).message };
    }
    return {};
  });
  const load = useCallback(() => {
    if (from !== "ipfs") return;
    set({});
    fetchCid(value).then((b) => set({ pkg: unpackZip(b) })).catch((e: Error) => set({ error: e.message }));
  }, [from, value]);
  useEffect(load, [load]);

  if (error)
    return (
      <Notice tone="bad" title="This drop can't be opened" action={from === "ipfs" ? <Button size="sm" onClick={load}>Try again</Button> : undefined}>{error}</Notice>
    );
  if (!pkg) return <div className="flex min-h-40 items-center justify-center gap-3 huet-text-70"><Spinner className="size-5" />Looking for it on IPFS</div>;
  return <Reader pkg={pkg} />;
}

/** Check every proof there is; the earliest confirmed one is the one worth showing. */
export async function checkWhen(receipt: Receipt): Promise<When> {
  if (!receipt.proofs.length) return { s: "none" };
  const { checkEthereumProof } = receipt.proofs.some((p) => p.type === "ethereum") ? await import("../lib/chain.ts") : { checkEthereumProof: null };
  const all = await Promise.all(
    receipt.proofs.map(async (p): Promise<When> => {
      if (p.type === "ethereum") return checkEthereumProof!(receipt, p);
      const r = await checkBitcoinProof(receipt, p.ots);
      return r.status === "confirmed" ? { s: "confirmed", time: r.time } : r.status === "failed" ? { s: "failed", reason: r.reason } : { s: r.status };
    }),
  );
  const failed = all.find((w) => w.s === "failed");
  if (failed) return failed;
  const ok = all.flatMap((w) => (w.s === "confirmed" ? [w] : [])).sort((a, b) => a.time.getTime() - b.time.getTime())[0];
  return ok ?? all.find((w) => w.s === "unreachable") ?? all[0]!;
}

export function Reader({ pkg: given }: { pkg: Package }) {
  const [pkg, setPkg] = useState(given);
  const [when, setWhen] = useState<When>({ s: "checking" });
  const [opening, setOpening] = useState<"busy" | string | null>(null);
  const { receipt, files } = pkg;
  const saved = useDrop(receipt.root);
  const all = useDrops();
  const contents = useMemo(() => checkContents(receipt, files), [receipt, files]);
  const opensAt = receipt.lock && !receipt.tree ? new Date(receipt.lock.opensAt) : undefined;
  const due = !!opensAt && opensAt.getTime() <= Date.now();

  const check = useCallback(async () => {
    setWhen({ s: "checking" });
    try {
      const fresh = await refreshProofs(given.receipt);
      setPkg((p) => (fresh === given.receipt ? p : { ...p, receipt: { ...p.receipt, proofs: fresh.proofs } }));
      setWhen(await checkWhen(fresh));
    } catch (e) {
      setWhen({ s: "failed", reason: (e as Error).message });
    }
  }, [given]);
  useEffect(() => void check(), [check]);

  const open = useCallback(async () => {
    setOpening("busy");
    try {
      const p = await openTimed(given.receipt);
      setPkg((old) => ({ receipt: { ...p.receipt, proofs: old.receipt.proofs }, files: p.files }));
      setOpening(null);
    } catch (e) {
      setOpening((e as Error).message);
    }
  }, [given]);
  useEffect(() => { if (due) void open(); }, [due, open]);

  const docs = useMemo(() => (receipt.tree ? [...walk(receipt.tree)].filter((v) => v.node.t === "file") : []), [receipt.tree]);
  const [path, setPath] = useState<string>();
  const current = docs.find((d) => d.path === path) ?? docs[0];
  const node = current?.node.t === "file" ? current.node : undefined;
  const load = useCallback(async () => (node && files.has(node.hash) ? new Blob([files.get(node.hash)! as BlobPart]) : undefined), [node, files]);
  const mismatch = contents.status === "mismatch";
  const title = titleOf(receipt, receipt.lock ? "Timed drop" : "Private drop");
  const canRetry = when.s === "unreachable" || when.s === "waiting";

  return (
    <article className="grid gap-6">
      <header className="flex items-center gap-4">
        <Mark root={receipt.root} className="size-14 sm:size-16" />
        <div className="min-w-0 grow">
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
          {receipt.prediction && <p className="huet-text-70">Prediction by <a className="font-mono text-sm underline underline-offset-2" href={href(`record/0x${receipt.prediction.author}`)}>0x{receipt.prediction.author.slice(0, 8)}…</a></p>}
        </div>
        {!mismatch && (!saved || saved.kept) && (
          <Button size="sm" kind="quiet" icon={saved ? <IconBookmarkFilled size={16} /> : <IconBookmark size={16} />} aria-pressed={!!saved}
            onClick={() => saved ? void removeDrop(receipt.root) : void saveDrop(receipt, [...files].map(([h, b]) => [h, new Blob([b as BlobPart])]), { kept: true, title })}>
            {saved ? "Kept" : "Keep"}
          </Button>
        )}
      </header>

      <Verdict
        said={say(contents, when, { prediction: !!receipt.prediction, lockedUntil: opensAt })}
        action={canRetry && <Button size="sm" icon={<IconRefresh size={16} />} onClick={check}>Check again</Button>}
      />
      {saved && !saved.kept && <Notice action={<a className="inline-flex min-h-8 items-center text-sm font-medium underline underline-offset-2" href={href(`drop/${receipt.root}`)}>Open your copy</a>}>This is what others see. It's your drop.</Notice>}

      {opensAt && !due && <p className="huet-text-70">Opens {formatTime(opensAt)}, {formatRelative(opensAt)}. Keep this link: it already holds the locked copy.</p>}
      {opening === "busy" && <p className="flex items-center gap-2 huet-text-70"><Spinner />Opening the time lock</p>}
      {opening && opening !== "busy" && <Notice tone="warn" title="It should be open, but isn't" action={<Button size="sm" onClick={open}>Try again</Button>}>{opening}</Notice>}

      {receipt.prediction && !mismatch && <blockquote className="rounded-xl border huet-border-20 px-5 py-4 text-lg whitespace-pre-wrap [overflow-wrap:anywhere]">{receipt.prediction.text}</blockquote>}

      {receipt.tree?.t === "folder" && !mismatch && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
          <div>
            <DocTree node={receipt.tree} selected={current?.path} onSelect={setPath} dropLink={(r) => (all?.has(r) ? href(`drop/${r}`) : undefined)} />
            {contents.status === "match" && contents.hidden > 0 && <p className="mt-3 px-2 text-sm huet-text-60">The author chose not to show everything. What's hidden is still part of the fingerprint, so it can't be changed either.</p>}
          </div>
          {node ? <Preview key={current!.path} name={node.name} type={node.type} load={load} /> : <p className="text-sm huet-text-60">No documents are shown in this drop.</p>}
        </div>
      )}

      <section className="grid gap-2">
        <h2 className="text-sm font-medium">Fingerprint</h2>
        <Fingerprint root={receipt.root} />
        <p className="text-sm huet-text-60">HashDrop shows a drop existed by a date. It doesn't show who made it, that it's true, or that nobody had it earlier.</p>
      </section>
    </article>
  );
}
