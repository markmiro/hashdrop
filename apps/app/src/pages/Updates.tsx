import type { Manifest } from "@hashdrop/core";
import { IconCheck, IconDownload, IconExternalLink } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { useDrops } from "../lib/drops.ts";
import { saveFile } from "../lib/files.ts";
import { formatDay, formatRelative, formatSize, plural } from "../lib/format.ts";
import { moveTo, type Sending, sending } from "../lib/handoff.ts";
import { addressOf, here, type Place } from "../lib/place.ts";
import { backUp } from "../lib/share.ts";
import { useStore } from "../lib/store.ts";
import { type Answer, check, checking, fetchHtml, htmlFile, isDevelopment, placeNames, updates, useUpdates, VERSION } from "../lib/updates.ts";
import { Button, CopyButton, LinkButton, Notice, PageTitle, Segments, Spinner, toast } from "../ui/kit.tsx";
import { Section } from "./Settings.tsx";

export function Updates() {
  const { state, notice, newer, skipped, silentSince } = useUpdates();
  const count = useDrops()?.size ?? 0;
  const move = useStore(sending);
  const place = here();
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Updates</PageTitle>
      <div className="grid gap-3 not-empty:mb-9">
        {isDevelopment && <Notice tone="warn" title="This is a development build">It trusts a key that anyone can sign with. Don't open a new version it tells you about unless you made that version yourself.</Notice>}
        {silentSince && <Silent since={silentSince} />}
        {move && !newer && <Progress move={move} />}
      </div>
      <div>
      {newer
        ? <NewVersion m={newer} place={place} move={move} skipped={skipped} count={count} />
        : <Section title="New version"><p>{state.checkedAt ? "None. You have the newest version this copy knows of." : "Not checked yet."}</p></Section>}
      <Section title="This copy"><ThisCopy place={place} notice={notice} /></Section>
      <Checking answers={state.answers} checkedAt={state.checkedAt} auto={state.auto} />
      </div>
    </div>
  );
}

export const Silent = ({ since }: { since: number }) => <Notice tone="warn" title={`No word from anywhere since ${formatDay(since)}`}>The places this copy looks may be down, blocked or moved, so there could be a new version it can't see.</Notice>;

export function NewVersion({ m, place, move, skipped, count }: { m: Manifest; place: Place; move: Sending | null; skipped: boolean; count: number }) {
  const [busy, setBusy] = useState(false);
  const address = addressOf(m.cid, place);
  const file = htmlFile(m);
  const fromDisk = place.kind === "file";

  const download = async () => {
    setBusy(true);
    try {
      const { name, bytes } = await fetchHtml(m);
      saveFile(bytes, name, "text/html");
      toast("Saved. It's exactly the file in the signed notice.");
    } catch (e) {
      toast((e as Error).message, { tone: "bad" });
    }
    setBusy(false);
  };
  const open = <IconExternalLink size={17} />;
  // A day, not a moment: midnight in Greenwich is still yesterday in New York.
  const day = formatDay(m.date.length === 10 ? `${m.date}T12:00` : m.date);
  return (
    <Section title={`Version ${m.version}`} text={skipped ? `${day}. You skipped it.` : day}>
      <ul className="grid list-disc gap-1.5 pl-5">{m.notes.map((n, i) => <li key={i} className="[overflow-wrap:anywhere]">{n}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        {count && !fromDisk
          ? <Button kind="main" icon={open} onClick={() => moveTo(address)}>Open version {m.version}</Button>
          : <LinkButton kind={fromDisk ? "plain" : "main"} className={fromDisk ? "order-1" : ""} icon={open} href={address} target="_blank" rel="noopener">Open version {m.version}</LinkButton>}
        {file && <Button kind={fromDisk ? "main" : "plain"} busy={busy} icon={<IconDownload size={17} />} onClick={() => void download()}>Download HTML, {formatSize(file.size)}</Button>}
        <Button kind="quiet" className="order-2" aria-label={skipped ? "Stop skipping this version" : "Skip this version"} onClick={() => updates.set(({ skipped: _, ...s }) => (skipped ? s : { ...s, skipped: m.version }))}>{skipped ? "Stop skipping" : "Skip"}</Button>
      </div>
      <div className="w-full">
        {move ? <Progress move={move} />
          : <p className="text-sm huet-text-70">{fromDisk
            ? <>The new file normally finds {count ? "your drops" : "what you keep here"} by itself. {count > 0 && "Save a backup from Your drops first, in case it doesn't."}</>
            : <>Opens in a new tab{count > 0 && ` and offers to copy your ${plural(count, "drop")}`}. This copy stays as it is.</>}</p>}
      </div>
      <div className="grid w-full gap-1.5 text-sm">
        <p className="flex gap-2">{!isDevelopment && <IconCheck size={18} className="shrink-0 huet-text-green-100" />}{isDevelopment ? "Signed with the development key, which proves nothing." : "The signature is right: this notice comes from HashDrop's publisher."}</p>
        <div className="flex items-center gap-2 huet-text-70"><code className="font-mono text-xs [overflow-wrap:anywhere]">{m.cid}</code><CopyButton size="sm" kind="quiet" text={m.cid} aria-label="Copy the IPFS address" /></div>
      </div>
    </Section>
  );
}

export function Progress({ move }: { move: Sending }) {
  const host = new URL(move.address).host;
  const drops = plural(move.total, "drop");
  switch (move.s) {
    case "opening": return <Notice icon={<Spinner />} title="Waiting for the other tab" />;
    case "asking": return <Notice title="Say yes in the other tab">It asks before it copies anything.</Notice>;
    case "sending": return <Notice icon={<Spinner />} title={`Copying ${move.at.toLocaleString()} of ${drops}`}>Keep this tab open.</Notice>;
    case "done": return <Notice tone="good" title="Copying finished">The other tab says what arrived. Your drops are still here too.</Notice>;
    case "refused": return <Notice title="Nothing was copied">You said no in the other tab.</Notice>;
    case "blocked": return <ByHand address={move.address} count={move.total} why="Your browser blocked the new tab." />;
    case "cut": return <ByHand address={move.address} count={move.total} why={move.at ? `The other tab stopped after ${move.at} of ${drops}.` : `Couldn't reach ${host.length > 40 ? "the other tab" : host}. Some gateways and browsers keep tabs apart.`} />;
  }
}

/** The way that always works. */
function ByHand({ address, count, why }: { address: string; count: number; why: string }) {
  const all = useDrops();
  const own = [...(all?.values() ?? [])].filter((d) => !d.kept);
  const kept = (all?.size ?? 0) - own.length;
  return (
    <div className="grid w-full gap-3 rounded-lg huet-bg-5 px-4 py-3.5 text-sm">
      <div><p className="text-[15px] font-medium">{why}</p><p className="huet-text-80">To take your {plural(count, "drop")} along by hand:</p></div>
      <ol className="grid gap-3">
        <Step n={1}><Button size="sm" onClick={() => void backUp(own)}>Save a backup</Button></Step>
        <Step n={2}><LinkButton size="sm" href={address} target="_blank" rel="noopener">Open the new version</LinkButton></Step>
        <Step n={3}>There, go to Check and choose the backup.</Step>
      </ol>
      {kept > 0 && <p className="huet-text-70">A backup holds your own drops. {plural(kept, "drop")} you kept from other people {kept === 1 ? "isn't" : "aren't"} in it.</p>}
    </div>
  );
}

const Step = ({ n, children }: { n: number; children: ReactNode }) => <li className="flex min-h-8 items-center gap-3"><span className="w-3 shrink-0 tabular-nums huet-text-60">{n}</span><span>{children}</span></li>;

export function ThisCopy({ place, notice }: { place: Place; notice: Manifest | undefined }) {
  const same = notice?.version === VERSION && place.kind === "ipfs" ? notice.cid === place.cid : undefined;
  return (
    <div className="grid gap-1">
      <p>Version {VERSION}</p>
      <div className="grid gap-2 text-sm huet-text-70">
        {place.kind === "file" && <p>Opened from a file on this device. It only changes if you replace the file. Other web pages you open from your disk may be able to read what's kept here.</p>}
        {place.kind === "ipfs" && <p>Opened from IPFS. This address always means exactly these files, as long as {place.gateway} sends the right ones.</p>}
        {place.kind === "ipns" && <p>Opened through an IPFS name, which can point to other files tomorrow. A copy opened by its own IPFS address, the long one starting with b, never changes.</p>}
        {place.kind === "shared" && <p>Opened through {place.gateway}.</p>}
        {place.kind === "web" && <p>Opened from {place.host}. Whoever runs that address can change the app without asking you. A copy from IPFS or from a file can't change like that.</p>}
        {same === true && <p>The address matches the signed notice for this version.</p>}
      </div>
      {same === false && <div className="mt-2"><Notice tone="warn" title={`This isn't the released ${VERSION}`}>Its address differs from the one in the signed notice. That's normal only if you built it yourself.</Notice></div>}
    </div>
  );
}

export function Checking({ answers = {}, checkedAt, auto }: { answers: Record<string, Answer> | undefined; checkedAt: number | undefined; auto: boolean }) {
  const busy = useStore(checking);
  return (
    <Section title="Checking" text="Asks public places for a signed notice. They see your IP address, and nothing about your drops.">
      <Segments label="When to check" value={auto ? "auto" : "ask"} onChange={(v) => updates.set((s) => ({ ...s, auto: v === "auto" }))} options={[
        { value: "auto", label: "When the app opens" }, { value: "ask", label: "Only when I ask" },
      ]} />
      <dl className="grid w-full max-w-md grid-cols-[auto_1fr] gap-x-8 gap-y-1.5 text-[15px]">
        {placeNames().map(({ name, on }) => (
          <div key={name} className="contents">
            <dt>{name}</dt>
            <dd className="huet-text-70">{!on ? "Not set up" : !answers[name] ? "Not asked yet" : answers[name].version ? `Version ${answers[name].version}` : answers[name].error}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button busy={busy} onClick={() => void check()}>Check now</Button>
        <p className="text-sm huet-text-70" aria-live="polite">{checkedAt ? `Last checked ${formatRelative(checkedAt)}` : "Never checked"}</p>
      </div>
    </Section>
  );
}
