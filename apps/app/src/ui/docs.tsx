import type { Node } from "@hashdrop/core";
import { childPath } from "@hashdrop/core";
import { IconChevronRight, IconDownload, IconEyeOff, IconFile, IconFileMusic, IconFileText, IconFileTypePdf, IconFolder, IconMovie, IconPhoto } from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { saveFile } from "../lib/files.ts";
import { formatSize, plural, shortHex } from "../lib/format.ts";
import { Button, cx, Mark, Spinner } from "./kit.tsx";

export function DocIcon({ type, name, size = 18 }: { type: string; name: string; size?: number }) {
  const p = { size, className: "shrink-0 huet-text-60", stroke: 1.6 };
  if (type.startsWith("image/")) return <IconPhoto {...p} />;
  if (type.startsWith("video/")) return <IconMovie {...p} />;
  if (type.startsWith("audio/")) return <IconFileMusic {...p} />;
  if (type === "application/pdf") return <IconFileTypePdf {...p} />;
  return isText(type, name) ? <IconFileText {...p} /> : <IconFile {...p} />;
}

const TEXT_NAME = /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|xml|html?|css|[cm]?[jt]sx?|py|rb|rs|go|java|kt|swift|c|h|cpp|hpp|cs|php|sh|zsh|sql|sol|tex|bib|log|ini|cfg|env|diff|patch|srt|vtt)$/i;
export const isText = (type: string, name: string) => type.startsWith("text/") || type === "application/json" || TEXT_NAME.test(name);

/** Deep folders stop moving right, so names keep their room. */
export const indent = (depth: number, start = 8) => `calc(${start}px + ${Math.min(depth, 9)} * var(--step))`;

const count = (n: Node): number => (n.t === "folder" ? n.children.reduce((s, c) => s + count(c), 0) : 1);

type TreeProps = {
  node: Node;
  selected?: string | undefined;
  onSelect?: (path: string) => void;
  /** Shows checkboxes: a folder's box stands for everything in it. */
  picked?: ReadonlySet<string>;
  onPick?: (paths: ReadonlySet<string>) => void;
  dropLink?: (root: string) => string | undefined;
};

/** The documents in a drop, folders and all. */
export function DocTree({ node, ...rest }: TreeProps) {
  if (node.t !== "folder") return null;
  return (
    <ul aria-label="Documents">
      {node.children.map((c, i) => <Row key={i} node={c} path={`${i}`} depth={0} open={count(node) <= 40} flat={!node.children.some((n) => n.t === "folder")} {...rest} />)}
    </ul>
  );
}

/** `flat`: no folders here, so no room is kept for their arrows. */
function Row({ node, path, depth, open: startOpen, flat, ...rest }: Omit<TreeProps, "node"> & { node: Node; path: string; depth: number; open: boolean; flat: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const { selected, onSelect, picked, onPick, dropLink } = rest;
  const isFolder = node.t === "folder";
  const pad = { paddingInlineStart: indent(depth) };
  const name = node.t === "hidden" ? "Not shown" : node.name || "Untitled";
  const under = picked && [...picked].some((p) => p === "" || path === p || path.startsWith(`${p}/`));
  const some = picked && !under && [...picked].some((p) => p.startsWith(`${path}/`));

  const toggle = () => {
    if (!onPick || !picked) return;
    const next = new Set([...picked].filter((p) => p !== path && !p.startsWith(`${path}/`)));
    if (!under) next.add(path);
    onPick(next);
  };

  const body = (
    <>
      {!picked && (isFolder ? <IconChevronRight size={16} className={cx("shrink-0 huet-text-60 transition-transform duration-150 ease-out", open && "rotate-90")} /> : !flat && <span className="w-4 shrink-0" />)}
      {node.t === "folder" ? <IconFolder size={18} stroke={1.6} className="shrink-0 huet-text-60" />
        : node.t === "drop" ? <Mark root={node.root} className="size-[18px]" />
        : node.t === "hidden" ? <IconEyeOff size={18} stroke={1.6} className="shrink-0 huet-text-50" />
        : <DocIcon type={node.type} name={node.name} />}
      <span className={cx("min-w-0 grow truncate", node.t === "hidden" && "huet-text-60")} title={name}>{name}</span>
      <span className={cx("shrink-0 text-xs tabular-nums", selected === path ? "huet-text-80" : "huet-text-60")}>
        {node.t === "file" ? formatSize(node.size) : node.t === "drop" ? "Another drop" : node.t === "folder" ? plural(count(node), "item") : ""}
      </span>
    </>
  );
  const row = "flex min-h-10 w-full items-center gap-2 rounded-md pr-2.5 text-left text-[15px]";
  const link = node.t === "drop" ? dropLink?.(node.root) : undefined;

  return (
    <li>
      {picked && node.t !== "hidden" ? (
        <div className="flex items-center hover:huet-bg-5 rounded-md">
          <label className={row} style={pad}>
            <input type="checkbox" checked={!!under} ref={(el) => { if (el) el.indeterminate = !!some; }} onChange={toggle} className="size-4 shrink-0 accent-huet-blue" />
            {body}
          </label>
          {isFolder && <button type="button" className="press grid size-9 shrink-0 place-items-center rounded-md huet-text-60" aria-label={open ? `Close ${name}` : `Open ${name}`} aria-expanded={open} onClick={() => setOpen(!open)}><IconChevronRight size={16} className={cx("transition-transform duration-150 ease-out", open && "rotate-90")} /></button>}
        </div>
      ) : isFolder ? (
        <button type="button" className={cx(row, "hover:huet-bg-5")} style={pad} aria-expanded={open} onClick={() => setOpen(!open)}>{body}</button>
      ) : link ? (
        <a href={link} className={cx(row, "hover:huet-bg-5")} style={pad}>{body}</a>
      ) : node.t === "file" && onSelect ? (
        <button type="button" className={cx(row, selected === path ? "huet-bg-10" : "hover:huet-bg-5")} style={pad} aria-current={selected === path || undefined} onClick={() => onSelect(path)}>{body}</button>
      ) : (
        <div className={row} style={pad} title={node.t === "drop" ? shortHex(node.root) : undefined}>{body}</div>
      )}
      {isFolder && open && (
        <ul>
          {node.children.map((c, i) => <Row key={i} node={c} path={childPath(path, i)} depth={depth + 1} open={startOpen} flat={false} {...rest} />)}
          {!node.children.length && <li className="flex min-h-9 items-center text-sm huet-text-60" style={{ paddingInlineStart: indent(depth + 1, 32) }}>Empty folder</li>}
        </ul>
      )}
    </li>
  );
}

const MAX_TEXT = 200_000;

/** Shows a document without ever running it: HTML and scripts are shown as text. */
export function Preview({ name, type, load }: { name: string; type: string; load: () => Promise<Blob | undefined> }) {
  const [state, set] = useState<{ blob?: Blob; url?: string; text?: string; cut?: boolean; gone?: boolean }>({});
  const text = isText(type, name) && type !== "image/svg+xml";

  useEffect(() => {
    let url: string | undefined;
    let live = true;
    set({});
    void load().then(async (blob) => {
      if (!live) return;
      if (!blob) return set({ gone: true });
      if (text) {
        const t = await blob.slice(0, MAX_TEXT).text();
        if (live) set({ blob, text: t, cut: blob.size > MAX_TEXT });
      } else {
        // The type comes from the drop's own list, never guessed, so a "photo" can't turn out to be a page.
        url = URL.createObjectURL(new Blob([blob], { type }));
        set({ blob, url });
      }
    });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [load, name, type, text]);

  let body: ReactNode;
  if (state.gone) body = <Empty>This document wasn't included, or it's damaged.</Empty>;
  else if (!state.blob) body = <Empty><Spinner className="size-5" /></Empty>;
  else if (state.text !== undefined)
    body = (
      <div className="px-4 py-3.5">
        <pre className={cx("[overflow-wrap:anywhere] whitespace-pre-wrap", type === "text/plain" ? "font-sans text-[15px] leading-6" : "font-mono text-[13px] leading-5")}>{state.text}</pre>
        {state.cut && <p className="mt-3 text-sm huet-text-60">Only the beginning is shown.</p>}
      </div>
    );
  else if (type.startsWith("image/")) body = <img src={state.url} alt={name} className="mx-auto max-h-[70dvh] max-w-full object-contain" />;
  else if (type.startsWith("video/")) body = <video src={state.url} controls className="max-h-[70dvh] w-full" />;
  else if (type.startsWith("audio/")) body = <div className="p-5"><audio src={state.url} controls className="w-full" /></div>;
  else if (type === "application/pdf") body = <iframe src={state.url} title={name} className="block h-[70dvh] w-full" />;
  else body = <Empty>No preview for this kind of file.</Empty>;

  return (
    <section aria-label={name} className="overflow-hidden rounded-lg border huet-border-20">
      <header className="flex items-center gap-2 border-b huet-border-20 py-1.5 pr-1.5 pl-4">
        <h3 className="min-w-0 grow truncate text-sm font-medium" title={name}>{name}</h3>
        <Button kind="quiet" size="sm" icon={<IconDownload size={16} />} disabled={!state.blob} onClick={() => saveFile(state.blob!, name)}>Save</Button>
      </header>
      {body}
    </section>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <div className="grid min-h-40 place-items-center p-6 text-sm huet-text-60">{children}</div>;
