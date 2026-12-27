import { IconDeviceFloppy, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { proofState, type Saved, useDrops, useStamping } from "../lib/drops.ts";
import { formatDay, formatShort, plural } from "../lib/format.ts";
import { href } from "../lib/router.ts";
import { backUp } from "../lib/share.ts";
import { Button, cx, inputClass, LinkButton, Mark, PageTitle } from "../ui/kit.tsx";

export function Drops() {
  const all = useDrops();
  const [q, setQ] = useState("");
  if (!all) return null;
  const list = [...all.values()];
  const own = list.filter((d) => !d.kept);
  const unsaved = own.filter((d) => !d.backedUpAt).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = list.filter((d) => words.every((w) => `${d.title} ${d.root} ${d.receipt.level} ${names(d)}`.toLowerCase().includes(w)));

  if (!list.length)
    return (
      <div className="grid min-h-72 place-content-center justify-items-center gap-4 text-center">
        <div>
          <h1 className="text-xl font-semibold">No drops yet</h1>
          <p className="mt-1 huet-text-70">What you drop is kept in this browser and listed here.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <LinkButton kind="main" href={href("")}>Make one</LinkButton>
          <LinkButton href={href("check")}>Open a backup</LinkButton>
        </div>
      </div>
    );
  return (
    <>
      <PageTitle aside={own.length > 0 && <Button size="sm" icon={<IconDeviceFloppy size={16} />} onClick={() => void backUp(own)}>{unsaved && unsaved < own.length ? `Back up all, ${unsaved} new` : "Back up all"}</Button>}>Your drops</PageTitle>
      {list.length > 7 && (
        <label className="relative mb-3 block">
          <IconSearch size={17} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 huet-text-60" />
          <input type="search" aria-label="Search your drops" placeholder="Search titles and documents" value={q} onChange={(e) => setQ(e.target.value)} className={cx(inputClass, "pl-9")} />
        </label>
      )}
      <ul className="-mx-3 grid">{found.map((d) => <DropRow key={d.root} d={d} />)}</ul>
      {!found.length && <p className="py-10 text-center huet-text-60">Nothing matches “{q}”.</p>}
    </>
  );
}

const names = (d: Saved) => {
  const out: string[] = [];
  const visit = (n: NonNullable<Saved["receipt"]["tree"]>) => { if (n.t === "folder") n.children.forEach(visit); if (n.t !== "hidden") out.push(n.name); };
  if (d.receipt.tree) visit(d.receipt.tree);
  return out.join(" ");
};
const count = (d: Saved) => {
  const visit = (n: NonNullable<Saved["receipt"]["tree"]>): number => (n.t === "folder" ? n.children.reduce((s, c) => s + visit(c), 0) : 1);
  return d.receipt.tree ? visit(d.receipt.tree) : 0;
};

export function DropRow({ d }: { d: Saved }) {
  const p = proofState(d);
  const stamping = useStamping(d.root);
  const n = count(d);
  const status = p.s === "confirmed" ? `Proven, ${formatDay(p.time)}` : p.s === "waiting" ? "Waiting for Bitcoin" : p.s === "ready" ? "Not checked yet" : stamping === "busy" ? "Recording" : "Not recorded yet";
  const kind = d.receipt.prediction ? "Prediction" : d.receipt.level[0]!.toUpperCase() + d.receipt.level.slice(1);
  return (
    <li>
      <a href={href(d.kept ? `kept/${d.root}` : `drop/${d.root}`)} className="flex items-center gap-4 rounded-lg px-3 py-2.5 hover:huet-bg-5">
        <Mark root={d.root} className="size-10" />
        <span className="min-w-0 grow">
          <span className="block truncate font-medium">{d.title}</span>
          <span className="block truncate text-sm huet-text-70">{[d.kept ? "Someone else's" : kind, n > 1 && plural(n, "document"), status].filter(Boolean).join(", ")}</span>
        </span>
        <span className="hidden shrink-0 text-sm huet-text-60 tabular-nums sm:block">{formatShort(d.savedAt)}</span>
      </a>
    </li>
  );
}
