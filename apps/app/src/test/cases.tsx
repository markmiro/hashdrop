import { type Contents, redact, type Receipt, shareable } from "@hashdrop/core";
import { IconBell, IconDownload, IconFolder, IconLock } from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { add, draft, emptyDraft, folder, note } from "../lib/draft.ts";
import { drops, storageError, stamping } from "../lib/drops.ts";
import type { Receiving } from "../lib/handoff.ts";
import { VERSION } from "../lib/updates.ts";
import { Check } from "../pages/Check.tsx";
import { DropPage } from "../pages/Drop.tsx";
import { Drops } from "../pages/Drops.tsx";
import { New } from "../pages/New.tsx";
import { Paper } from "../pages/Paper.tsx";
import { PredictionRow, SingleBody, Tally } from "../pages/Predict.tsx";
import { MoveBody } from "../pages/Move.tsx";
import { Settings } from "../pages/Settings.tsx";
import { Checking, NewVersion, Progress, Silent, ThisCopy, Updates } from "../pages/Updates.tsx";
import { Reader } from "../pages/View.tsx";
import { DocTree, Preview } from "../ui/docs.tsx";
import { Button, Choices, CopyButton, Dialog, Field, Fingerprint, IconButton, inputClass, LinkButton, Mark, Notice, Segments, Spinner, Tip, toast } from "../ui/kit.tsx";
import { SharedPlace } from "../ui/update.tsx";
import { say, Verdict } from "../ui/verdict.tsx";
import { ARABIC, deep, dir, file, LONG, make, many, nested, ODD, other, packageOf, PREDICTIONS, proven, UNBROKEN, WORDS } from "./data.ts";

const CID = `bafybei${"a2".repeat(26)}`;
const news = { m: { version: "1.1.0", date: "2026-12-27", cid: CID, notes: ["Search looks inside documents.", "Fixed: a drop with an empty folder couldn't be printed."], files: [{ name: "hashdrop-1.1.0.html", size: 1_300_000, sha256: "" }] }, place: { kind: "ipfs", cid: CID, gateway: "example.com" } as const, move: null, skipped: false, count: 12 };

type Case = () => ReactNode | Promise<ReactNode>;
/** Every part of the interface, in every state it can be in. */
export const CASES: Record<string, { title: string; states: Record<string, Case> }> = {
  controls: { title: "Controls", states: {
    Buttons: () => <Controls />,
    Fields: () => <Fields />,
    Messages: () => <Messages />,
  } },
  marks: { title: "Drop marks", states: {
    "Sixty at three sizes": () => {
      const roots = Array.from({ length: 60 }, (_, i) => Array.from({ length: 8 }, (_, k) => ((Math.imul(i * 8 + k + 1, 2654435761) >>> 0).toString(16).padStart(8, "0"))).join(""));
      return <div className="grid gap-8">{["size-20", "size-10", "size-[18px]"].map((s) => <div key={s} className="flex flex-wrap gap-4">{roots.slice(0, s === "size-20" ? 24 : 60).map((r) => <Mark key={r} root={r} className={s} />)}</div>)}</div>;
    },
  } },
  new: { title: "New drop", states: {
    Empty: () => compose([]),
    "One note": () => compose([note("The reading was 14.2 at ten past nine.\n\nAnna was there.")]),
    "Folders": () => compose([folder("Readings", [folder("Raw", [note("…", "run-01.log"), note("…", "run-02.log")]), folder("Rejected"), note("day,value", "march.csv")]), note("Calibrated every morning.", "Notes.md")]),
    "Odd names": () => compose([note("x", LONG + ".txt"), note("x", UNBROKEN), note(ARABIC, ARABIC + ".txt"), folder("🪲".repeat(40), [note("", "Note.txt")])], LONG),
    "Twelve levels deep": () => compose([Array.from({ length: 12 }).reduce<ReturnType<typeof folder>>((c, _, i) => folder(`Level ${12 - i}`, [c]), note("Bottom", "Bottom.txt"))]),
    "Three hundred notes": () => compose(Array.from({ length: 300 }, (_, i) => note("", `Page ${i + 1}.txt`))),
    "Timed": () => compose([note("Opens later")], "", "timed"),
    "Too big to be public": () => { compose([], "", "public"); add([{ id: -1, t: "file", name: "film.mov", file: new File([new Uint8Array(26_500_000)], "film.mov", { type: "video/quicktime" }) }]); return <New />; },
  } },
  tree: { title: "Document list", states: {
    Nested: async () => <Tree r={await make("x", nested(), { keep: false })} />,
    Choosing: async () => <Tree r={await make("x", nested(), { keep: false })} pick />,
    "Partly hidden": async () => { const r = await make("x", nested(), { keep: false }); return <Tree r={{ ...r, tree: redact(r.tree!, new Set(["1/0", "2"])) }} />; },
    "Fourteen levels deep": async () => <Tree r={await make("x", deep(), { keep: false })} pick />,
    "Odd names": async () => <Tree r={await make("x", [...ODD, dir(LONG, dir(UNBROKEN, ...ODD)), dir("Empty"), other(LONG)], { keep: false })} />,
    "Five hundred documents": async () => <Tree r={await make("x", many(500), { keep: false })} pick />,
  } },
  preview: { title: "Document preview", states: {
    Text: () => <Shown name="Notes.md" type="text/markdown" text={"# Method\n\nCalibrated every morning.\n\n    indented code\n\n| a | b |\n|---|---|"} />,
    "Long text": () => <Shown name="log.txt" type="text/plain" text={`${LONG} ${UNBROKEN.repeat(8)}\n`.repeat(900)} />,
    "Right to left": () => <Shown name={ARABIC} type="text/plain" text={`${ARABIC}\n`.repeat(8)} />,
    "Empty": () => <Shown name="empty.txt" type="text/plain" text="" />,
    "A web page, shown as text": () => <Shown name="page.html" type="text/html" text={"<script>alert('ran')</script><h1>Not a heading</h1>"} />,
    "Tall picture": () => <Shown name="tall.svg" type="image/svg+xml" text={'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="3000"><rect width="300" height="3000" fill="teal"/></svg>'} />,
    "Broken picture": () => <Shown name="broken.jpg" type="image/jpeg" text="not a picture" />,
    "No preview": () => <Shown name="data.bin" type="application/octet-stream" text="x" />,
    "Not on this device": () => <Preview name="gone.txt" type="text/plain" load={async () => undefined} />,
    "Still loading": () => <Preview name="slow.txt" type="text/plain" load={() => new Promise(() => {})} />,
  } },
  verdict: { title: "Verdicts", states: { "All of them": () => <Verdicts /> } },
  drop: { title: "Your drop", states: {
    "Private, proven": () => own("Field notebook", nested(), { extra: proven }),
    "Just made": () => own("Field notebook", nested(), {}),
    "Couldn't reach the servers": async () => { const r = await make("Field notebook", [file("Note.txt")]); stamping.set(new Map([[r.root, "None of the timestamp servers answered. Your drop is saved, and this will be tried again."]])); return <DropPage root={r.root} />; },
    "One note": () => own("The reading was 14.2 at ten past nine.", [file("Note.txt")], { extra: proven }),
    "Timed": () => own("Sealed bid", [file("Bid.txt")], { level: "timed", extra: proven }),
    "Public": () => own("Open letter", [file("Letter.txt")], { level: "public", extra: proven }),
    "Too big for a link": () => own("Archive", [file("big.txt", Array.from({ length: 30000 }, (_, i) => Math.imul(i, 2654435761).toString(36)).join(" "))], { extra: proven }),
    "Odd names": () => own(LONG, [...ODD, dir(LONG, dir(UNBROKEN, ...ODD))], { extra: proven }),
    "Has a newer version": async () => { const r = await make("Contract", [file("Contract.txt")], { extra: proven }); await make("Contract, signed", [file("Signed.txt"), { t: "drop", name: "Previous version", root: r.root }], { extra: proven }); return <DropPage root={r.root} />; },
    "Not on this device": () => <DropPage root={"0".repeat(64)} />,
  } },
  drops: { title: "Your drops", states: {
    Empty: () => { drops.set(new Map()); return <Drops />; },
    Few: async () => { await library(); return <Drops />; },
    "Four hundred": async () => { const r = await make("x", many(3), { keep: false }); const base = Date.now(); drops.set(new Map(Array.from({ length: 400 }, (_, i) => { const root = (Math.imul(i + 1, 2654435761) >>> 0).toString(16).padStart(8, "0").repeat(8); return [root, { root, receipt: { ...r, root }, title: `Drop ${i + 1}`, savedAt: base - i * 86400_000, ...(i % 3 ? proven : {}) }]; }))); return <Drops />; },
    "Can't save here": async () => { await library(); storageError.set("This browser won't let HashDrop save anything here, for example because the window is private. Your drops will be gone when you close the page."); return <><div className="mb-6"><Notice tone="warn" title="Nothing is being saved">{storageError.get()}</Notice></div><Drops /></>; },
  } },
  check: { title: "Check", states: { Page: () => <Check /> } },
  reader: { title: "Someone else's drop", states: {
    "Everything": () => read(nested(), { what: "all" }),
    "Fingerprint only": () => read(nested(), { what: "proof" }),
    "Some of it": () => read(nested(), { what: "some", paths: new Set(["1/0", "2"]) }),
    "Locked": async () => <Reader pkg={shareable(packageOf(await make("Sealed bid", [file("Bid.txt")], { level: "timed", keep: false })), { what: "proof" })} />,
    "Changed after it was made": async () => { const r = await make("Contract", [file("Contract.txt")], { keep: false }); const t = structuredClone(r); (t.tree as { name: string }).name = "Contract, better terms"; return <Reader pkg={packageOf(t)} />; },
    "Odd names": () => read([...ODD, dir(LONG, dir(UNBROKEN, ...ODD))], { what: "all" }, LONG),
  } },
  predictions: { title: "Predictions", states: {
    "Every state": () => <div className="grid gap-5">{Object.entries(PREDICTIONS).map(([k, p]) => <section key={k}><h2 className="mb-1.5 text-sm huet-text-60">{k}</h2><ul><PredictionRow {...p} /></ul></section>)}</div>,
    "Record of nine": () => <div className="mx-auto grid max-w-3xl gap-6"><Tally all={Object.values(PREDICTIONS).slice(0, 9).map((p) => p.d)} /></div>,
    "Record of one": () => <div className="mx-auto grid max-w-3xl gap-6"><Tally all={[PREDICTIONS.Opened!.d]} /></div>,
    ...Object.fromEntries(Object.entries(PREDICTIONS).map(([k, p]) => [`Page: ${k.toLowerCase()}`, () => <SingleBody {...p} total={Math.max(p.d.number, 10)} />])),
  } },
  paper: { title: "Printed record", states: {
    "Proven": async () => <Paper root={(await make("Field notebook", nested(), { extra: proven })).root} />,
    "Waiting, forty documents": async () => <Paper root={(await make(LONG, many(40), {})).root} />,
  } },
  settings: { title: "Settings", states: { Page: () => <Settings /> } },
  updates: { title: "Updates", states: {
    "Up to date, development key": () => <Updates />,
    "All sources silent": () => <div className="grid gap-9"><Silent since={Date.now() - 40 * 86400_000} /><Checking auto checkedAt={Date.now()} answers={{ Base: { error: "Didn't answer" }, IPFS: { error: "Didn't answer" }, GitHub: { error: "Didn't answer" } }} /></div>,
    "Shared gateway, no drops": () => { drops.set(new Map()); return <SharedPlace place={{ kind: "shared", cid: CID, gateway: "ipfs.example.com" }} />; },
    "Shared gateway, with drops": async () => { await library(); return <SharedPlace place={{ kind: "shared", cid: CID, gateway: "ipfs.example.com" }} />; },
    "New version": () => <NewVersion {...news} />,
    "New version, skipped": () => <NewVersion {...news} skipped />,
    "New version, from a file": () => <NewVersion {...news} place={{ kind: "file" }} />,
    "New version, long notes": () => <NewVersion {...news} m={{ ...news.m, version: "10.20.300", notes: [LONG, UNBROKEN.repeat(3), ARABIC, ...Array.from({ length: 20 }, () => "Fixed: something small.")] }} />,
    "Moving, from the old tab": () => <div className="grid gap-4">{(["opening", "asking", "sending", "done", "refused", "blocked", "cut"] as const).map((s) => <Progress key={s} move={{ address: `https://${CID}.ipfs.example.com/`, total: 1200, at: 31, s }} />)}</div>,
    "This copy, every place": () => <div className="grid gap-8">{([{ kind: "file" }, { kind: "ipfs", cid: CID, gateway: "localhost:8080" }, { kind: "ipfs", cid: `b${"x".repeat(58)}`, gateway: "example.com" }, { kind: "ipns", gateway: "example.com" }, { kind: "shared", gateway: "example.com" }, { kind: "web", host: `${"long-".repeat(12)}name.example.com` }] as const).map((place, i) => <ThisCopy key={i} place={place} notice={{ ...news.m, version: VERSION }} />)}</div>,
    "Every answer": () => <Checking auto={false} checkedAt={Date.now() - 9e8} answers={{ Base: { version: "1.1.0" }, IPFS: { error: "Didn't answer" }, GitHub: { error: "The signature is wrong" } }} />,
    ...Object.fromEntries(Object.entries({
      waiting: { s: "waiting" }, asking: { s: "asking", from: `https://${CID}.ipfs.example.com`, drops: 1200, bytes: 4e9, colors: true }, "asking, one": { s: "asking", from: "https://example.com", drops: 1, bytes: 12, colors: false },
      copying: { s: "copying", at: 411, total: 1200, quiet: false }, "copying, stalled": { s: "copying", at: 411, total: 1200, quiet: true }, done: { s: "done", copied: 1200, had: 0, bad: 0, left: false }, "done, with everything to say": { s: "done", copied: 1190, had: 8, bad: 2, left: true },
      "nothing new": { s: "done", copied: 0, had: 12, bad: 0, left: false }, "old tab closed": { s: "cut", copied: 411, total: 1200, why: "closed" }, "no space": { s: "cut", copied: 411, total: 1200, why: "full" }, "private window": { s: "cut", copied: 0, total: 1200, why: "unsaved" }, refused: { s: "refused" }, lost: { s: "lost" },
    } satisfies Record<string, Receiving>).map(([k, now]) => [`Arriving: ${k}`, () => <MoveBody now={now} accept={() => {}} refuse={() => {}} />])),
  } },
};

export function Bare({ name, state }: { name: string; state: string }) {
  const [body, set] = useState<ReactNode>(null);
  const run = CASES[name]?.states[state];
  useEffect(() => {
    // Give the library time to load, so it doesn't replace what the test puts in it.
    const wait = async () => { while (!drops.get()) await new Promise((r) => setTimeout(r, 5)); set(await run?.()); };
    void wait();
  }, [run]);
  return <main className="mx-auto max-w-5xl px-4 pt-4 pb-24 sm:px-6 sm:pt-8" data-ready={body ? "" : undefined}>{body}</main>;
}

function compose(items: Parameters<typeof add>[0], title = "", level: "private" | "timed" | "public" = "private") {
  draft.set({ ...emptyDraft(), title, level, ...(items.length && { items }), opensAt: level === "timed" ? "2030-01-01T09:00" : "" });
  return <New />;
}
async function own(...a: Parameters<typeof make>) {
  return <DropPage root={(await make(...a)).root} />;
}
async function read(entries: Parameters<typeof make>[1], share: Parameters<typeof shareable>[1], title = "Field notebook") {
  const r = await make(title, entries, { keep: false });
  return <Reader pkg={shareable(packageOf(r), share)} />;
}
async function library() {
  await make("Open letter", [file("Letter.txt")], { level: "public", extra: { ...proven, savedAt: 4 } });
  await make("Sealed bid", [file("Bid.txt")], { level: "timed", extra: { savedAt: Date.now() - 9e8 } });
  await make(LONG, nested(), { extra: { ...proven, savedAt: Date.now() - 2e9 } });
  await make(ARABIC, many(2), { extra: { savedAt: Date.now() - 3e9 } });
  await make("Someone's dataset", many(12), { extra: { ...proven, kept: true, savedAt: Date.now() - 4e9 } });
  await make("Field notebook", nested(), { extra: { savedAt: Date.now() } });
}

function Tree({ r, pick }: { r: Receipt; pick?: boolean }) {
  const [sel, setSel] = useState<string>();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  return <div className="max-w-sm"><DocTree node={r.tree!} selected={sel} onSelect={setSel} {...(pick && { picked, onPick: setPicked })} dropLink={() => "#/drops"} /></div>;
}
function Shown({ name, type, text }: { name: string; type: string; text: string }) {
  const [load] = useState(() => async () => new Blob([text]));
  return <div className="max-w-2xl"><Preview name={name} type={type} load={load} /></div>;
}

const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="grid gap-2.5"><h2 className="text-sm huet-text-60">{title}</h2><div className="flex flex-wrap items-center gap-3">{children}</div></section>;
function Controls() {
  const [seg, setSeg] = useState("a");
  const [dialog, setDialog] = useState(0);
  const kinds = ["main", "plain", "quiet", "danger"] as const;
  return (
    <div className="grid gap-9">
      {(["lg", "md", "sm"] as const).map((size) => <Row key={size} title={{ lg: "Large", md: "Medium", sm: "Small" }[size]}>{kinds.map((kind) => <Button key={kind} kind={kind} size={size} icon={kind === "plain" ? <IconDownload size={17} /> : undefined}>{{ main: "Make the drop", plain: "Save a backup", quiet: "Keep", danger: "Remove" }[kind]}</Button>)}<LinkButton size={size} href="#/">Link</LinkButton></Row>)}
      <Row title="Busy and off">{kinds.map((k) => <Button key={k} kind={k} busy>Working</Button>)}<Button disabled>Can't press</Button></Row>
      <Row title="In place feedback"><CopyButton text="hello">Copy address</CopyButton><IconButton label="Folder"><IconFolder size={18} /></IconButton><Tip label="A tip that is longer than the button it belongs to"><Button>Hover</Button></Tip><Spinner /><Spinner className="size-7" /></Row>
      <Row title="Segments"><Segments label="x" value={seg} onChange={setSeg} options={[{ value: "a", label: "Fingerprint" }, { value: "b", label: "Everything" }, { value: "c", label: "Choose" }]} /></Row>
      <Row title="Dialogs and toasts">
        <Button onClick={() => setDialog(1)}>Short dialog</Button><Button onClick={() => setDialog(2)}>Long dialog</Button>
        <Button icon={<IconBell size={17} />} onClick={() => toast("Saved on this device")}>Toast</Button>
        <Button onClick={() => toast(`Removed “${LONG}”`, { action: { label: "Undo", run: () => {} } })}>Long toast with undo</Button>
        <Button onClick={() => { for (let i = 0; i < 12; i++) toast(`Toast ${i + 1}`); }}>Twelve at once</Button>
      </Row>
      <Row title="Fingerprint"><div className="w-full max-w-md"><Fingerprint root={"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"} /></div></Row>
      <Dialog open={dialog === 1} onClose={() => setDialog(0)} title="Sell this certificate"><p>Short.</p></Dialog>
      <Dialog open={dialog === 2} onClose={() => setDialog(0)} title={LONG}>{Array.from({ length: 30 }, (_, i) => <p key={i} className="mb-3">{LONG}</p>)}</Dialog>
    </div>
  );
}
function Fields() {
  const [v, setV] = useState("one");
  return (
    <div className="grid max-w-md gap-7">
      <Field label="Plain">{(p) => <input {...p} className={inputClass} placeholder="Placeholder" />}</Field>
      <Field label="With a hint" hint="Anyone can buy it at this price until you stop selling.">{(p) => <input {...p} className={inputClass} defaultValue="0.05" />}</Field>
      <Field label="With an error" error="Enter a price, such as 0.05." hint="Hidden while there's an error">{(p) => <input {...p} className={inputClass} defaultValue="abc" />}</Field>
      <Field label={LONG}>{(p) => <input {...p} className={inputClass} defaultValue={UNBROKEN} />}</Field>
      <Choices label="Who can read it?" value={v} onChange={setV} options={[{ value: "one", title: "Private", text: "Only you can read it.", icon: <IconLock size={20} stroke={1.6} /> }, { value: "two", title: LONG, text: UNBROKEN }]} />
    </div>
  );
}
function Messages() {
  return (
    <div className="grid max-w-2xl gap-4">
      {(["info", "good", "warn", "bad"] as const).map((t) => <Notice key={t} tone={t} title="Only this browser has it" action={<Button size="sm">Save a backup</Button>}>If its data is cleared, nobody can bring your documents back.</Notice>)}
      <Notice>Text only, no title.</Notice>
      <Notice title="Title only" />
      <Notice tone="warn" title={LONG} action={<Button size="sm">Try again</Button>}>{UNBROKEN.repeat(3)}</Notice>
      {Object.entries(WORDS).map(([k, w]) => <Notice key={k}>{w}</Notice>)}
    </div>
  );
}
function Verdicts() {
  const at = new Date(Date.now() - 40 * 86400_000), later = new Date(Date.now() + 40 * 86400_000);
  const match: Contents = { status: "match", hidden: 0, missing: [] }, sealed: Contents = { status: "sealed" }, wrong: Contents = { status: "mismatch" };
  const list = [
    say(match, { s: "confirmed", time: at }), say(match, { s: "confirmed", time: at }, { prediction: true }), say(sealed, { s: "confirmed", time: at }), say(sealed, { s: "confirmed", time: at }, { lockedUntil: later }),
    say(match, { s: "checking" }), say(match, { s: "recording" }, { own: true }), say({ status: "match", hidden: 0, missing: ["0", "1"] }, { s: "confirmed", time: at }), say(match, { s: "waiting" }), say(match, { s: "waiting" }, { own: true }), say(match, { s: "none" }), say(match, { s: "none" }, { own: true }), say(match, { s: "unreachable" }),
    say(match, { s: "failed", reason: "The Bitcoin block it points to doesn't hold this fingerprint" }), say(wrong, { s: "confirmed", time: at }),
  ];
  return <div className="grid max-w-3xl gap-3">{list.map((s, i) => <Verdict key={i} said={s} />)}</div>;
}
