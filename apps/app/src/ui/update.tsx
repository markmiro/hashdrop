import { isCid } from "@hashdrop/core";
import { moveTo } from "../lib/handoff.ts";
import { useDrops } from "../lib/drops.ts";
import { addressOf, here, type Place } from "../lib/place.ts";
import { go, href } from "../lib/router.ts";
import { useUpdates } from "../lib/updates.ts";
import { Button, LinkButton, Notice } from "./kit.tsx";

/** Sits in space the header already has, so nothing moves when it appears. */
export function UpdateNotice() {
  const { newer, skipped, silentSince } = useUpdates();
  const text = newer && !skipped ? `Version ${newer.version} is out` : silentSince ? "Can't check for updates" : "";
  return text ? <a href={href("updates")} className="press ml-3 hidden h-9 place-items-center rounded-md px-2.5 text-sm whitespace-nowrap huet-text-blue-100 underline-offset-4 hover:underline md:grid">{text}</a> : null;
}
/** The same thing on a phone, where there's no room for words. */
export function UpdateDot() {
  const { newer, skipped, silentSince } = useUpdates();
  if (!(newer && !skipped) && !silentSince) return null;
  return <><span className="absolute top-1 right-1 size-2 rounded-full huet-bg-blue-100 md:hidden" /><span className="sr-only md:hidden">{newer && !skipped ? `Version ${newer.version} is out` : "Can't check for updates"}</span></>;
}

/** On `gateway/ipfs/<cid>/` every site is one origin to the browser. */
export function SharedPlace({ place = here() }: { place?: Place }) {
  const all = useDrops();
  if (place.kind !== "shared") return null;
  const address = place.cid && isCid(place.cid) && place.cid.startsWith("b") ? addressOf(place.cid, place) : undefined;
  return (
    <div className="no-print mb-6">
      <Notice tone="warn" title="Other sites can read what you keep here"
        action={address && (all?.size
          ? <Button size="sm" onClick={() => { moveTo(address); go("updates"); }}>Move to an address of its own</Button>
          : <LinkButton size="sm" href={address}>Open at an address of its own</LinkButton>)}>
        Everything opened through {place.gateway} shares one storage in your browser, so any other page there could read or change your drops.
      </Notice>
    </div>
  );
}
