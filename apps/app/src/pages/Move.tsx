import { useEffect, useState } from "react";
import { formatSize, plural } from "../lib/format.ts";
import { receive, type Receiving } from "../lib/handoff.ts";
import { href } from "../lib/router.ts";
import { useStore } from "../lib/store.ts";
import { VERSION } from "../lib/updates.ts";
import { Button, LinkButton, Notice, PageTitle, Spinner } from "../ui/kit.tsx";

/** Opened by an older copy of the app that wants to hand its drops over. */
export function Move({ code, from }: { code: string; from: string }) {
  const [link] = useState(() => receive(code, from));
  const now = useStore(link.state);
  useEffect(() => link.stop, [link]);
  return <MoveBody now={now} accept={() => void link.accept()} refuse={link.refuse} />;
}

export function MoveBody({ now, accept, refuse }: { now: Receiving; accept: () => void; refuse: () => void }) {
  const seeDrops = <LinkButton kind="main" href={href("drops")}>See your drops</LinkButton>;

  if (now.s === "waiting") return <div className="mx-auto max-w-xl"><Notice icon={<Spinner />} title="Asking your old copy for its drops" /></div>;
  if (now.s === "lost")
    return (
      <div className="mx-auto grid max-w-xl gap-5">
        <PageTitle>Can't reach your old copy</PageTitle>
        <p className="-mt-6">Nothing was copied. The tab it was in may be closed, or this browser keeps the two apart. Go back to it, save a backup from Your drops, then open that file here.</p>
        <div><LinkButton kind="main" href={href("check")}>Open a backup</LinkButton></div>
      </div>
    );
  if (now.s === "asking")
    return (
      <div className="mx-auto grid max-w-xl gap-5">
        <PageTitle>Copy your drops into version {VERSION}?</PageTitle>
        <div className="-mt-6 grid gap-3">
          <p>{plural(now.drops, "drop")}, {formatSize(now.bytes)}{now.colors && ", and your colors"}, from:</p>
          <p className="rounded-lg huet-bg-5 px-3 py-2.5 font-mono text-[13px] [overflow-wrap:anywhere]">{now.from}</p>
          <p className="text-sm huet-text-70">Say yes only if you just pressed Open in your own copy of HashDrop at that address. Your old copy keeps everything, and drops already here stay as they are.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button kind="main" onClick={accept}>Copy {plural(now.drops, "drop")}</Button>
          <Button onClick={refuse}>Don't copy</Button>
        </div>
      </div>
    );
  if (now.s === "copying")
    return (
      <div className="mx-auto grid max-w-xl gap-4">
        <PageTitle>Copying your drops</PageTitle>
        <progress value={now.at} max={now.total} aria-label="Drops copied" className="-mt-2 h-2 w-full appearance-none overflow-hidden rounded-full huet-bg-10 [&::-moz-progress-bar]:bg-huet-blue [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-huet-blue" />
        <p className="tabular-nums huet-text-80">{(now.at + 1).toLocaleString()} of {now.total.toLocaleString()}. Keep both tabs open.</p>
        {now.quiet && <Notice tone="warn" title="Your old copy isn't answering">Some browsers pause tabs you aren't looking at. Switch to it for a moment, then come back.</Notice>}
      </div>
    );
  if (now.s === "cut")
    return (
      <div className="mx-auto grid max-w-xl gap-5">
        <PageTitle>Stopped after {now.copied.toLocaleString()} of {plural(now.total, "drop")}</PageTitle>
        <p className="-mt-6">{{
          closed: "The old copy was closed or stopped answering. Press Open there again to copy the rest.",
          full: "There isn't enough space in this browser for the rest.",
          unsaved: "This browser won't let HashDrop save here, for example because the window is private.",
        }[now.why]} What arrived is safe, and your old copy still has everything.</p>
        <div>{seeDrops}</div>
      </div>
    );
  if (now.s === "refused") return <div className="mx-auto grid max-w-xl gap-5"><PageTitle>Nothing was copied</PageTitle><div className="-mt-4"><LinkButton kind="main" href={href("")}>Make a drop</LinkButton></div></div>;
  const { copied, had, bad } = now;
  return (
    <div className="mx-auto grid max-w-xl gap-5">
      <PageTitle>{copied || !had ? `${plural(copied, "drop")} copied` : "Your drops were already here"}</PageTitle>
      <div className="-mt-6 grid gap-3">
        {copied > 0 && had > 0 && <p>{plural(had, "drop")} {had === 1 ? "was" : "were"} already here.</p>}
        <p>This version has its own address, so bookmark this page. Your old copy still has everything too.</p>
        {now.left && <p>Your IPFS storage and your own servers weren't copied, because they can hold passwords. Set them up again in <a className="underline underline-offset-2" href={href("settings")}>Settings</a>.</p>}
        {bad > 0 && <Notice tone="bad" title={`${plural(bad, "drop")} didn't match and ${bad === 1 ? "was" : "were"} left out`}>The documents didn't fit their fingerprints. Look in your old copy.</Notice>}
      </div>
      <div>{seeDrops}</div>
    </div>
  );
}
