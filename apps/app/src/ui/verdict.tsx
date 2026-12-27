import type { Contents } from "@hashdrop/core";
import { IconAlertTriangle, IconCircleCheck, IconClock, IconLock } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { formatDay, formatTime, plural } from "../lib/format.ts";
import { cx, Spinner } from "./kit.tsx";

/** What we know about when a drop was recorded, whichever chain says so. */
export type When =
  | { s: "checking" }
  | { s: "recording" }
  | { s: "confirmed"; time: Date }
  | { s: "waiting" }
  | { s: "none" }
  | { s: "unreachable" }
  | { s: "failed"; reason: string };

type Tone = "good" | "wait" | "bad";
type Said = { tone: Tone; icon: ReactNode; title: string; text: string };

export function say(contents: Contents, when: When, o: { own?: boolean; prediction?: boolean; lockedUntil?: Date | undefined } = {}): Said {
  const good = <IconCircleCheck />, clock = <IconClock />, bad = <IconAlertTriangle />;
  const what = o.prediction ? "This prediction" : "These documents";
  if (contents.status === "mismatch") return { tone: "bad", icon: bad, title: "This doesn't match", text: "What's shown here isn't what was recorded. Something was changed after the fingerprint was made." };
  if (when.s === "failed") return { tone: "bad", icon: bad, title: "The date can't be trusted", text: `${when.reason}.` };

  const sealed = contents.status === "sealed";
  const gone = contents.status === "match" && !o.own ? contents.missing.length : 0;
  const missing = gone ? ` ${gone === 1 ? "One document is" : `${plural(gone, "document")} are`} listed but not included, or damaged on the way. Ask the sender for the file.` : "";
  if (when.s === "confirmed") {
    const day = formatDay(when.time);
    if (sealed)
      return {
        tone: "good", icon: <IconLock />,
        title: o.lockedUntil ? `Locked until ${formatDay(o.lockedUntil)}` : `Recorded by ${day}`,
        text: o.lockedUntil ? `Recorded by ${day}. Nobody can read it before it opens at ${formatTime(o.lockedUntil)}.` : "The author hasn't shown what's inside. When they do, you can check it against this fingerprint.",
      };
    return { tone: "good", icon: good, title: `${what} existed by ${day}`, text: `${o.prediction ? "It matches" : "They match"} the fingerprint recorded ${formatTime(when.time)}, so nothing has changed since.${missing}` };
  }
  const match = sealed ? "" : `${o.prediction ? "The text matches" : "The documents match"} the fingerprint.${missing} `;
  if (when.s === "waiting")
    return {
      tone: "wait", icon: clock, title: "Waiting for Bitcoin",
      text: o.own ? "The fingerprint is sent. Bitcoin usually confirms it within a few hours, and then the date is proven. You can close this page." : `${match}The date isn't proven yet. Bitcoin usually confirms it within a few hours, so check again later.`,
    };
  if (when.s === "recording") return { tone: "wait", icon: <Spinner className="size-5" />, title: "Recording the fingerprint", text: "Sending it to the timestamp servers. Your documents stay here." };
  if (when.s === "checking") return { tone: "wait", icon: <Spinner className="size-5" />, title: "Checking the date", text: match || "Looking up the record." };
  if (when.s === "unreachable") return { tone: "wait", icon: clock, title: "Couldn't check the date", text: `${match}The date needs a connection to check. Try again when you're online.` };
  return { tone: "wait", icon: clock, title: o.own ? "Not recorded yet" : "No proven date", text: o.own ? "The fingerprint hasn't reached the timestamp servers yet." : `${match}Nothing here proves when this was made.` };
}

const TONES = { good: "huet-bg-green-10", wait: "huet-bg-5", bad: "huet-bg-red-10" };
const ICONS = { good: "huet-bg/text-green-100", wait: "huet-bg/text-70", bad: "huet-bg/text-red-100" };
export function Verdict({ said, action }: { said: Said; action?: ReactNode }) {
  return (
    <section aria-live="polite" className={cx("flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl p-4 sm:p-5", TONES[said.tone])}>
      <div className="flex min-w-0 grow basis-72 gap-3.5">
        <span className={cx("grid size-6 shrink-0 place-items-center", ICONS[said.tone])}>{said.icon}</span>
        <div className="min-w-0">
          <h2 className="text-lg leading-6 font-semibold">{said.title}</h2>
          <p className="mt-1 max-w-prose text-[15px] huet-text-80 [overflow-wrap:anywhere]">{said.text}</p>
        </div>
      </div>
      {action}
    </section>
  );
}
