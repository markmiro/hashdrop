import { checkContents, type Share, walk } from "@hashdrop/core";
import { Menu } from "@base-ui/react/menu";
import { IconCalendarPlus, IconCheck, IconCloudUpload, IconDeviceFloppy, IconDots, IconDownload, IconLink, IconPrinter, IconRefresh, IconShare2, IconTrash, IconVersions } from "@tabler/icons-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { advance, fileBlob, LEVELS, proofState, removeDrop, type Saved, useDrop, useDrops, useStamping } from "../lib/drops.ts";
import { saveFile } from "../lib/files.ts";
import { formatRelative, formatSize, formatTime } from "../lib/format.ts";
import { network } from "../lib/network.ts";
import { go, href } from "../lib/router.ts";
import { storageSetting } from "../lib/settings.ts";
import { backUp, prepare, type Prepared, putOnIpfs, saveShared } from "../lib/share.ts";
import { useStore } from "../lib/store.ts";
import { DocTree, Preview } from "../ui/docs.tsx";
import { Button, Fingerprint, layer, Mark, Notice, Segments, Spinner, toast, useCopied } from "../ui/kit.tsx";
import { say, Verdict, type When } from "../ui/verdict.tsx";
import { MenuItem } from "../ui/menu.tsx";

const DropCertificate = lazy(() => import("./Predict.tsx").then((m) => ({ default: m.DropCertificate })));

export function DropPage({ root }: { root: string }) {
  const all = useDrops();
  const d = useDrop(root);
  if (!all) return null;
  if (!d) return <Notice title="This drop isn't on this device" action={<a className="inline-flex min-h-8 items-center text-sm font-medium underline underline-offset-2" href={href("check")}>Open a drop file</a>}>If you saved a backup, you can open it on the Check page.</Notice>;
  return <Own d={d} />;
}

/** The time proof of a drop on this device, in the reader's words. */
export function useWhen(d: Saved): When {
  const busy = useStamping(d.root);
  const p = proofState(d);
  if (p.s === "confirmed") return { s: "confirmed", time: p.time };
  if (p.s === "ready") return busy === "busy" ? { s: "checking" } : busy ? { s: "failed", reason: busy } : { s: "unreachable" };
  if (p.s === "none" && busy === "busy") return { s: "checking" };
  return { s: p.s };
}

function Own({ d }: { d: Saved }) {
  const { receipt } = d;
  const all = useDrops();
  const when = useWhen(d);
  const stamping = useStamping(d.root);
  useEffect(() => void advance(d.root), [d.root]);

  const docs = useMemo(() => (receipt.tree ? [...walk(receipt.tree)].filter((v) => v.node.t === "file") : []), [receipt.tree]);
  const hashes = useMemo(() => new Map(docs.flatMap((v) => (v.node.t === "file" ? [[v.node.hash, new Uint8Array()]] : []))), [docs]);
  const contents = useMemo(() => checkContents(receipt, hashes), [receipt, hashes]);
  const [path, setPath] = useState<string>();
  const current = docs.find((v) => v.path === path) ?? docs[0];
  const node = current?.node.t === "file" ? current.node : undefined;
  const load = useCallback(() => (node ? fileBlob(node.hash) : Promise.resolve(undefined)), [node]);
  const newer = useMemo(() => [...(all?.values() ?? [])].find((o) => o.receipt.tree && [...walk(o.receipt.tree)].some((v) => v.node.t === "drop" && v.node.root === d.root)), [all, d.root]);

  const remove = async () => {
    const undo = await removeDrop(d.root);
    go("drops");
    toast(`Removed “${d.title}” from this device`, undo && { action: { label: "Undo", run: () => void undo() } });
  };
  const opens = receipt.lock && new Date(receipt.lock.opensAt);
  const said = say(contents, when, { own: true, prediction: !!receipt.prediction });

  return (
    <article className="grid gap-6">
      <header className="flex items-center gap-4">
        <Mark root={d.root} className="size-14 sm:size-16" />
        <div className="min-w-0 grow">
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{d.title}</h1>
          <p className="huet-text-70">
            {receipt.prediction ? "Prediction" : LEVELS[receipt.level].name}
            {opens && (opens.getTime() > Date.now() ? `, opens ${formatTime(opens)}` : `, open since ${formatTime(opens)}`)}
          </p>
        </div>
        <Menu.Root>
          <Menu.Trigger render={<button type="button" aria-label="More" className="press grid size-10 shrink-0 place-items-center rounded-lg border huet-border-20 hover:huet-bg-10 data-popup-open:huet-bg-10" />}><IconDots size={18} /></Menu.Trigger>
          <Menu.Portal container={layer}>
            <Menu.Positioner align="end" sideOffset={6} className="z-40">
              <Menu.Popup className="pop min-w-56 rounded-lg border huet-bg-0 huet-border-20 p-1 shadow-lg outline-none">
                <MenuItem onClick={() => void backUp([d])}><IconDeviceFloppy size={17} stroke={1.6} />Save a backup</MenuItem>
                {!receipt.prediction && <MenuItem onClick={() => go(`new/after/${d.root}`)}><IconVersions size={17} stroke={1.6} />Make a new version</MenuItem>}
                <MenuItem onClick={() => go(`paper/${d.root}`)}><IconPrinter size={17} stroke={1.6} />Print a record</MenuItem>
                {opens && opens.getTime() > Date.now() && <MenuItem onClick={() => saveFile(calendar(d, opens), "hashdrop-opens.ics", "text/calendar")}><IconCalendarPlus size={17} stroke={1.6} />Add opening date to calendar</MenuItem>}
                <MenuItem className="data-highlighted:huet-bg-red-10" onClick={() => void remove()}><IconTrash size={17} stroke={1.6} />Remove from this device</MenuItem>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </header>

      <Verdict said={stamping && stamping !== "busy" && when.s !== "failed" ? { ...said, text: stamping } : said}
        action={(when.s === "waiting" || when.s === "none" || when.s === "unreachable") && (
          <Button size="sm" icon={<IconRefresh size={16} />} busy={stamping === "busy"} onClick={() => void advance(d.root)}>{when.s === "none" ? "Try again" : "Check now"}</Button>
        )} />

      {!d.backedUpAt && !d.kept && (
        <Notice tone="warn" title="Only this browser has it" action={<Button size="sm" icon={<IconDownload size={16} />} onClick={() => void backUp([d])}>Save a backup</Button>}>
          If its data is cleared, nobody can bring your documents back, and the fingerprint alone proves nothing.
        </Notice>
      )}
      {newer && <Notice action={<a className="inline-flex min-h-8 items-center text-sm font-medium underline underline-offset-2" href={href(`drop/${newer.root}`)}>Open it</a>}>“{newer.title}” came after this drop and includes its fingerprint.</Notice>}

      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-4">
          {receipt.prediction && <blockquote className="rounded-xl border huet-border-20 px-5 py-4 text-lg whitespace-pre-wrap [overflow-wrap:anywhere]">{receipt.prediction.text}</blockquote>}
          {receipt.tree && (docs.length > 1 || receipt.tree.t !== "folder" || receipt.tree.children.length > 1) && <DocTree node={receipt.tree} selected={current?.path} onSelect={setPath} dropLink={(r) => (all?.has(r) ? href(`drop/${r}`) : undefined)} />}
          {node && <Preview key={current!.path} name={node.name} type={node.type} load={load} />}
        </div>
        <div className="grid gap-6">
          <SharePanel d={d} many={docs.length > 1} />
          {network && !receipt.prediction && <Suspense><DropCertificate root={d.root} id={receipt.proofs.find((p) => p.type === "ethereum")?.id} /></Suspense>}
          <section className="grid gap-2">
            <h2 className="text-sm font-medium">Fingerprint</h2>
            <Fingerprint root={d.root} />
          </section>
        </div>
      </div>
    </article>
  );
}

type What = "proof" | "all" | "some";
function SharePanel({ d, many }: { d: Saved; many: boolean }) {
  const { receipt } = d;
  const sealed = receipt.level === "timed" && !!receipt.lock && new Date(receipt.lock.opensAt).getTime() > Date.now();
  const [what, setWhat] = useState<What>(receipt.level === "private" || sealed ? "proof" : "all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [ready, setReady] = useState<Prepared | null>(null);
  const [ipfs, setIpfs] = useState<{ busy?: boolean; link?: string | undefined; cid?: string }>({});
  const [copied, copyText] = useCopied();
  const storage = useStore(storageSetting);
  const nothing = what === "some" && !picked.size;

  useEffect(() => {
    let live = true;
    setReady(null);
    setIpfs({});
    if (nothing) return;
    const share: Share = what === "some" ? { what, paths: picked } : { what };
    void prepare(d, share).then((p) => live && setReady(p));
    return () => { live = false; };
  }, [d.receipt, what, picked]);

  const say = {
    proof: sealed ? "They get the locked copy. It opens for anyone who has it on the date." : "They see that something was recorded and when, not what it says.",
    all: "Anyone with it can read everything. You can't take it back.",
    some: "They see what you pick, and that the rest exists but not what it is.",
  }[what];
  const link = ipfs.link ?? ready?.link;

  const upload = async () => {
    if (!ready) return;
    setIpfs({ busy: true });
    try {
      setIpfs(await putOnIpfs(d, ready));
    } catch (e) {
      setIpfs({});
      toast((e as Error).message, { tone: "bad" });
    }
  };

  return (
    <section className="grid gap-3 rounded-xl border huet-border-20 p-4">
      <h2 className="font-medium">Share</h2>
      <Segments label="What to share" value={what} onChange={setWhat} options={[
        { value: "proof", label: sealed ? "Locked" : "Fingerprint" },
        { value: "all", label: sealed ? "Open now" : "Everything" },
        ...(many ? [{ value: "some" as const, label: "Choose" }] : []),
      ]} />
      <p className="min-h-10 text-sm huet-text-70">{say}</p>
      {what === "some" && receipt.tree && <div className="-mx-2 max-h-72 overflow-y-auto"><DocTree node={receipt.tree} picked={picked} onPick={setPicked} /></div>}
      <div className="grid gap-2">
        {(link || !ready) && (
          <Button kind="main" disabled={nothing} icon={copied ? <IconCheck size={17} /> : ready || nothing ? <IconLink size={17} /> : <Spinner />} onClick={() => link && copyText(link)}>{copied ? "Copied" : "Copy link"}</Button>
        )}
        {link && "share" in navigator && matchMedia("(pointer: coarse)").matches && <Button icon={<IconShare2 size={17} />} onClick={() => void navigator.share({ title: "A HashDrop drop", url: link }).catch(() => {})}>Send</Button>}
        <Button kind={ready && !link ? "main" : "plain"} disabled={!ready} icon={<IconDownload size={17} />} onClick={() => saveShared(d, ready!)}>Save as a file</Button>
        {storage && <Button disabled={!ready || !!ipfs.cid} busy={!!ipfs.busy} icon={ipfs.cid ? <IconCheck size={17} /> : <IconCloudUpload size={17} />} onClick={() => void upload()}>{ipfs.cid ? "On IPFS" : "Put it on IPFS"}</Button>}
      </div>
      {ready && !link && <p className="text-sm huet-text-60">Too big for a link ({formatSize(ready.size)}). Send the file{storage ? "" : <>, or <a className="underline underline-offset-2" href={href("settings")}>set up IPFS</a> to get a link</>}.</p>}
    </section>
  );
}

function calendar(d: Saved, at: Date) {
  const t = (x: Date) => x.toISOString().replace(/[-:]|\.\d+/g, "");
  const esc = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//HashDrop//EN", "BEGIN:VEVENT", `UID:${d.root}@hashdrop`, `DTSTAMP:${t(new Date())}`, `DTSTART:${t(at)}`, `SUMMARY:${esc(`HashDrop opens: ${d.title}`)}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}
export const lockText = (at: Date) => `${formatTime(at)}, ${formatRelative(at)}`;
