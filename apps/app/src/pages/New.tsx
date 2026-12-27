import { createDrop, MAX_CARRIED } from "@hashdrop/core";
import { Menu } from "@base-ui/react/menu";
import { IconCalendarTime, IconDots, IconFilePlus, IconFolder, IconFolderPlus, IconLink, IconLock, IconNotes, IconWorld } from "@tabler/icons-react";
import { type ComponentProps, type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { add, autoTitle, countFiles, type Draft, draft, dropItem, emptyDraft, folder, fromPicked, hasContent, hashItems, type Item, note, totalSize, updateItem } from "../lib/draft.ts";
import { advance, drops, LEVELS, saveDrop, useDrops } from "../lib/drops.ts";
import { fromFolderInput, fromTransfer } from "../lib/files.ts";
import { formatShort, formatSize, plural } from "../lib/format.ts";
import { go } from "../lib/router.ts";
import { useStore } from "../lib/store.ts";
import { DocIcon } from "../ui/docs.tsx";
import { Button, Choices, cx, Dialog, Field, IconButton, inputClass, Mark, Notice, toast } from "../ui/kit.tsx";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** `datetime-local` wants local time without a zone. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const inFuture = (f: (d: Date) => void) => { const d = new Date(); d.setHours(9, 0, 0, 0); f(d); return localInput(d); };
const PRESETS: [string, () => string][] = [
  ["1 week", () => inFuture((d) => d.setDate(d.getDate() + 7))],
  ["1 month", () => inFuture((d) => d.setMonth(d.getMonth() + 1))],
  ["1 year", () => inFuture((d) => d.setFullYear(d.getFullYear() + 1))],
  ["5 years", () => inFuture((d) => d.setFullYear(d.getFullYear() + 5))],
];

type Errors = { items?: string; opensAt?: string };
function problems(d: Draft): Errors {
  const e: Errors = {};
  if (!hasContent(d)) e.items = "Write something or add a file first.";
  else if (d.level !== "private" && totalSize(d.items) > MAX_CARRIED) e.items = `${LEVELS[d.level].name} drops can hold up to ${formatSize(MAX_CARRIED)}, because the documents travel with them. This is ${formatSize(totalSize(d.items))}. A private drop has no limit.`;
  if (d.level === "timed") {
    if (!d.opensAt) e.opensAt = "Choose when it opens.";
    else if (new Date(d.opensAt).getTime() < Date.now() + 60_000) e.opensAt = "Choose a time in the future.";
  }
  return e;
}

export function New({ after }: { after?: string | undefined }) {
  const d = useStore(draft);
  const [errors, setErrors] = useState<Errors>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const [embedding, setEmbedding] = useState<{ into?: number } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const set = (p: Partial<Draft>) => draft.set((x) => ({ ...x, ...p }));
  const tried = Object.keys(errors).length > 0;
  const shown = tried ? problems(d) : {};

  // A new version starts with a link to the drop it follows.
  useEffect(() => {
    const prev = after && drops.get()?.get(after);
    if (!prev || draft.get().items.some((i) => i.t === "drop" && i.root === after)) return;
    draft.set({ ...emptyDraft(), title: prev.title, level: prev.receipt.level, items: [note(), dropItem("Previous version", prev.root)] });
  }, [after]);

  // Files can be dropped anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const files = (e: globalThis.DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: globalThis.DragEvent) => { if (files(e)) { depth++; setOver(true); } };
    const leave = (e: globalThis.DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const move = (e: globalThis.DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = async (e: globalThis.DragEvent) => {
      depth = 0;
      setOver(false);
      if (!files(e) || e.defaultPrevented) return;
      e.preventDefault();
      add((await fromTransfer(e.dataTransfer!)).map(fromPicked));
    };
    const paste = (e: ClipboardEvent) => {
      if (!e.clipboardData?.files.length) return;
      e.preventDefault();
      add([...e.clipboardData.files].map((file) => fromPicked({ t: "file", file })));
    };
    const close = (e: BeforeUnloadEvent) => { if (hasContent(draft.get())) e.preventDefault(); };
    const on = [["dragenter", enter], ["dragleave", leave], ["dragover", move], ["drop", drop], ["paste", paste], ["beforeunload", close]] as [string, EventListener][];
    for (const [n, f] of on) addEventListener(n, f);
    return () => { for (const [n, f] of on) removeEventListener(n, f); };
  }, []);

  const submit = async () => {
    if (progress !== null) return;
    const e = problems(d);
    setErrors(e);
    if (e.items || e.opensAt) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(e.items ? "[data-first]" : "[type=datetime-local]")?.focus());
      return;
    }
    setProgress(0);
    try {
      const { entries, files } = await hashItems(d.items, setProgress);
      // Only a timed drop needs the bytes here: they go inside the lock.
      const bytes = new Map<string, Uint8Array>();
      if (d.level === "timed") for (const [h, b] of files) bytes.set(h, new Uint8Array(await b.arrayBuffer()));
      const receipt = await createDrop({ title: d.title.trim() || autoTitle(d.items) || "Untitled", level: d.level, entries, files: bytes, ...(d.level === "timed" && { opensAt: new Date(d.opensAt) }) });
      const saving = saveDrop(receipt, files);
      draft.set(emptyDraft());
      go(`drop/${receipt.root}`);
      void advance(receipt.root);
      await saving;
    } catch (err) {
      toast((err as Error).message, { tone: "bad" });
    }
    setProgress(null);
  };

  const single = d.items.length === 1 && d.items[0]!.t === "note" ? d.items[0]! : undefined;
  const n = countFiles(d.items);

  return (
    <form
      ref={formRef}
      className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px]"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); } }}
    >
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Prove you had something today</h1>
        <p className="mb-2 max-w-prose huet-text-70">HashDrop takes a fingerprint of your documents and records it in the Bitcoin blockchain. Later you can show them, and anyone can check they haven't changed since.</p>

        <div className={cx("overflow-hidden rounded-xl border transition-colors duration-150", over ? "huet-border-blue-100" : shown.items ? "huet-border-red-100" : "huet-border-30")}>
          <input
            aria-label="Title"
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={autoTitle(d.items) || "Title"}
            className="w-full bg-transparent px-4 pt-3.5 pb-1 text-lg font-medium outline-none placeholder:huet-text-50"
          />
          {single ? (
            <textarea
              data-first
              autoFocus={matchMedia("(pointer: fine)").matches}
              aria-label="Text"
              value={single.t === "note" ? single.text : ""}
              onChange={(e) => updateItem(single.id, (i) => ({ ...i, text: e.target.value }) as Item)}
              placeholder={over ? "Drop to add" : "Write something, or drop files and folders here"}
              className="block min-h-56 w-full resize-none bg-transparent px-4 py-2 text-base leading-6 outline-none [field-sizing:content] placeholder:huet-text-50"
            />
          ) : (
            <ul className="px-2 py-1.5">
              {d.items.map((i, k) => <ItemRow key={i.id} item={i} depth={0} first={k === 0} onEmbed={(into) => setEmbedding({ into })} />)}
              {!d.items.length && <li className="grid min-h-32 place-items-center text-sm huet-text-60" tabIndex={-1} data-first>Nothing here yet</li>}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-1 border-t huet-border-20 p-1.5">
            <AddButtons onEmbed={() => setEmbedding({})} withNote={!single} />
            {n > 0 && <span className="ml-auto px-2 text-sm huet-text-60 tabular-nums">{plural(n, "document")}, {formatSize(totalSize(d.items))}</span>}
          </div>
        </div>
        {shown.items && <p role="alert" className="text-sm huet-text-red-100">{shown.items}</p>}
      </div>

      <div className="grid gap-6 lg:sticky lg:top-6">
        <div className="grid gap-3">
          <Choices
            label="Who can read it?"
            value={d.level}
            onChange={(level) => set({ level, ...(level === "timed" && !d.opensAt && { opensAt: PRESETS[1]![1]() }) })}
            options={[
              { value: "private", title: LEVELS.private.name, text: LEVELS.private.what, icon: <IconLock size={20} stroke={1.6} /> },
              { value: "timed", title: LEVELS.timed.name, text: LEVELS.timed.what, icon: <IconCalendarTime size={20} stroke={1.6} /> },
              { value: "public", title: LEVELS.public.name, text: LEVELS.public.what, icon: <IconWorld size={20} stroke={1.6} /> },
            ]}
          />
          {d.level === "timed" && (
            <div className="enter grid gap-2">
              <Field label="Opens" error={shown.opensAt} hint="Nobody can open it before, and you can't stop it after.">
                {(p) => <input {...p} type="datetime-local" className={inputClass} value={d.opensAt} min={localInput(new Date())} onChange={(e) => set({ opensAt: e.target.value })} />}
              </Field>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map(([label, make]) => <Button key={label} size="sm" onClick={() => set({ opensAt: make() })}>{label}</Button>)}
              </div>
            </div>
          )}
        </div>
        <div className="grid gap-2.5">
          <Button type="submit" kind="main" size="lg" busy={progress !== null} className="w-full">
            {progress !== null && progress > 0 && progress < 1 ? `Reading your documents, ${Math.round(progress * 100)}%` : "Make the drop"}
          </Button>
          <p className="text-center text-sm huet-text-60">
            Free. Your documents stay on this device until you share them.<span className="hidden [@media(pointer:fine)]:inline"> {isMac ? "⌘↵" : "Ctrl+Enter"}</span>
          </p>
        </div>
      </div>
      <EmbedDialog open={!!embedding} onClose={() => setEmbedding(null)} into={embedding?.into} />
    </form>
  );
}

function FilePick({ folder: dir, onPick, children }: { folder?: boolean; onPick: (items: Item[]) => void; children: (open: () => void) => ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref} type="file" multiple hidden {...(dir && ({ webkitdirectory: "" } as object))}
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = "";
          onPick((dir ? fromFolderInput(list) : list.map((file) => ({ t: "file" as const, file }))).map(fromPicked));
        }}
      />
      {children(() => ref.current?.click())}
    </>
  );
}

function AddButtons({ onEmbed, withNote }: { onEmbed: () => void; withNote: boolean }) {
  const has = !!useDrops()?.size;
  return (
    <>
      <FilePick onPick={(i) => add(i)}>{(open) => <Button kind="quiet" size="sm" icon={<IconFilePlus size={17} stroke={1.6} />} onClick={open}>Add files</Button>}</FilePick>
      {"webkitdirectory" in HTMLInputElement.prototype && (
        <FilePick folder onPick={(i) => add(i)}>{(open) => <Button kind="quiet" size="sm" icon={<IconFolderPlus size={17} stroke={1.6} />} onClick={open}>Add a folder</Button>}</FilePick>
      )}
      {withNote && <Button kind="quiet" size="sm" icon={<IconNotes size={17} stroke={1.6} />} onClick={() => add([note()])}>Write a note</Button>}
      {has && <Button kind="quiet" size="sm" icon={<IconLink size={17} stroke={1.6} />} onClick={onEmbed}>Add a drop</Button>}
    </>
  );
}

function ItemRow({ item, depth, first, onEmbed }: { item: Item; depth: number; first?: boolean; onEmbed: (into: number) => void }) {
  const [renaming, setRenaming] = useState(false);
  const [open, setOpen] = useState(true);
  const [over, setOver] = useState(false);
  const isFolder = item.t === "folder";

  const remove = () => {
    const before = draft.get();
    updateItem(item.id, () => undefined);
    toast(`Removed “${item.name}”`, { action: { label: "Undo", run: () => draft.set((d) => ({ ...d, items: before.items })) } });
  };
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim()) updateItem(item.id, (i) => ({ ...i, name: name.trim() }));
  };
  const dropInto = isFolder && {
    onDragEnter: () => setOver(true),
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDragLeave: () => setOver(false),
    onDrop: async (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      add((await fromTransfer(e.dataTransfer)).map(fromPicked), item.id);
      setOpen(true);
    },
  };

  return (
    <li>
      <div className={cx("group flex min-h-10 items-center gap-2 rounded-md pr-1 text-[15px] hover:huet-bg-5", over && "outline-2 outline-huet-blue")} style={{ paddingInlineStart: 8 + depth * 20 }} {...(dropInto || {})}>
        {item.t === "folder" ? <IconFolder size={18} stroke={1.6} className="pointer-events-none shrink-0 huet-text-60" />
          : item.t === "drop" ? <Mark root={item.root} className="size-[18px]" />
          : <DocIcon type={item.t === "note" ? "text/plain" : item.file.type} name={item.name} />}
        {renaming ? (
          <input autoFocus aria-label="Name" defaultValue={item.name} className="min-w-0 grow rounded bg-transparent text-base outline-2 outline-offset-2 outline-huet-blue"
            onFocus={(e) => e.target.setSelectionRange(0, item.name.lastIndexOf(".") > 0 && !isFolder ? item.name.lastIndexOf(".") : item.name.length)}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); rename(e.currentTarget.value); } if (e.key === "Escape") setRenaming(false); }} />
        ) : (
          <button type="button" data-first={first || undefined} className="min-w-0 grow truncate py-2 text-left" title={item.name} onClick={() => (isFolder || item.t === "note" ? setOpen(!open) : setRenaming(true))} aria-expanded={isFolder || item.t === "note" ? open : undefined}>{item.name}</button>
        )}
        <span className="shrink-0 text-xs huet-text-60 tabular-nums">{item.t === "file" ? formatSize(item.file.size) : item.t === "folder" ? plural(item.children.length, "item") : item.t === "drop" ? "Another drop" : ""}</span>
        <FilePick onPick={(l) => { add(l, item.id); setOpen(true); }}>
          {(pick) => (
            <Menu.Root>
              <Menu.Trigger render={<button type="button" aria-label={`More for ${item.name}`} className="press grid size-9 shrink-0 place-items-center rounded-md huet-text-60 hover:huet-bg-10 hover:huet-text-100 data-popup-open:huet-bg-10" />}><IconDots size={17} /></Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={4} className="z-40">
                  <Menu.Popup className="pop min-w-44 rounded-lg border huet-bg-0 huet-border-20 p-1 shadow-lg outline-none">
                    <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>
                    {isFolder && <>
                      <MenuItem onClick={pick}>Add files here</MenuItem>
                      <MenuItem onClick={() => { add([note()], item.id); setOpen(true); }}>Write a note here</MenuItem>
                      <MenuItem onClick={() => { add([folder()], item.id); setOpen(true); }}>New folder here</MenuItem>
                      <MenuItem onClick={() => onEmbed(item.id)}>Add a drop here</MenuItem>
                    </>}
                    <MenuItem className="huet-text-red-100" onClick={remove}>Remove</MenuItem>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          )}
        </FilePick>
      </div>
      {item.t === "note" && open && (
        <textarea aria-label={`Text of ${item.name}`} value={item.text} placeholder="Write something" onChange={(e) => updateItem(item.id, (i) => ({ ...i, text: e.target.value }) as Item)}
          className="mb-2 block min-h-20 w-full resize-none bg-transparent py-1 pr-3 text-base leading-6 outline-none [field-sizing:content] placeholder:huet-text-50" style={{ paddingInlineStart: 34 + depth * 20 }} />
      )}
      {item.t === "folder" && open && (
        <ul>
          {item.children.map((c) => <ItemRow key={c.id} item={c} depth={depth + 1} onEmbed={onEmbed} />)}
          {!item.children.length && <li className="flex min-h-9 items-center text-sm huet-text-60" style={{ paddingInlineStart: 34 + depth * 20 }}>Empty folder</li>}
        </ul>
      )}
    </li>
  );
}
export const MenuItem = ({ className, ...p }: ComponentProps<typeof Menu.Item>) => (
  <Menu.Item className={cx("flex h-9 cursor-default items-center gap-2 rounded-md px-2.5 text-sm outline-none select-none data-highlighted:huet-bg-10", className as string)} {...p} />
);

function EmbedDialog({ open, onClose, into }: { open: boolean; onClose: () => void; into?: number | undefined }) {
  const list = [...(useDrops()?.values() ?? [])];
  return (
    <Dialog open={open} onClose={onClose} title="Add a drop">
      <p className="mb-3 text-sm huet-text-70">The new drop will hold the other one's fingerprint. This proves it came first, without copying what's in it.</p>
      <ul className="-mx-2 max-h-80 overflow-y-auto">
        {list.map((d) => (
          <li key={d.root}>
            <button type="button" className="press flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:huet-bg-5" onClick={() => { add([dropItem(d.title, d.root)], into); onClose(); }}>
              <Mark root={d.root} className="size-8" />
              <span className="min-w-0 grow truncate">{d.title}</span>
              <span className="shrink-0 text-sm huet-text-60">{formatShort(d.savedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!list.length && <Notice>You have no drops yet.</Notice>}
    </Dialog>
  );
}
