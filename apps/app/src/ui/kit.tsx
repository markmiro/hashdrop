import { markPaths } from "@hashdrop/brand";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { IconAlertTriangle, IconCheck, IconCopy, IconX } from "@tabler/icons-react";
import { type ComponentProps, memo, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createStore, useStore } from "../lib/store.ts";

/** Menus and dialogs go inside the themed page, not beside it: Huet can only color one tree. */
export const layer = document.getElementById("root");
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------------------------------------------------------------- buttons

const KIND = {
  main: "huet-bg-95 hover:huet-bg-80 huet-bg/text-100 font-medium",
  plain: "huet-bg-5 hover:huet-bg-10 huet-text-100 border huet-border-20",
  quiet: "huet-text-70 hover:huet-bg-10 hover:huet-text-100",
  danger: "huet-text-100 hover:huet-bg-red-10",
};
const SIZE = { sm: "h-8 px-2.5 text-[13px] gap-1.5 rounded-md", md: "h-10 px-4 text-[15px] gap-2 rounded-lg", lg: "h-12 px-5 text-base gap-2 rounded-lg" };

type Look = { kind?: keyof typeof KIND; size?: keyof typeof SIZE; icon?: ReactNode; busy?: boolean };
const look = ({ kind = "plain", size = "md" }: Look, className?: string) =>
  cx("press inline-flex shrink-0 items-center justify-center whitespace-nowrap select-none disabled:opacity-50", KIND[kind], SIZE[size], className);

export function Button({ kind, size, icon, busy, className, children, onClick, ...rest }: Look & ComponentProps<"button">) {
  return (
    <button type="button" className={look({ kind, size }, className)} aria-busy={busy || undefined} onClick={busy ? undefined : onClick} {...rest}>
      {busy ? <Spinner /> : icon}
      {children && <span className="trim-label">{children}</span>}
    </button>
  );
}
export function LinkButton({ kind, size, icon, className, children, ...rest }: Look & ComponentProps<"a">) {
  return (
    <a className={look({ kind, size }, className)} {...rest}>
      {icon}
      <span className="trim-label">{children}</span>
    </a>
  );
}

/** An icon alone always says what it does, to everyone. */
export function IconButton({ label, children, className, ...rest }: { label: string } & ComponentProps<"button">) {
  return (
    <Tip label={label}>
      <button type="button" aria-label={label} className={cx("press grid size-9 shrink-0 place-items-center rounded-md huet-text-70 hover:huet-bg-10 hover:huet-text-100", className)} {...rest}>
        {children}
      </button>
    </Tip>
  );
}

export function Tip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal container={layer}>
        <BaseTooltip.Positioner sideOffset={6} className="z-50">
          <BaseTooltip.Popup className="pop rounded-md huet-bg-95 px-2 py-1 text-xs">{label}</BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

export const Spinner = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={cx("size-4 animate-spin [animation-duration:700ms] motion-reduce:[animation-duration:2s]", className)} aria-hidden>
    {Array.from({ length: 8 }, (_, i) => (
      <line key={i} x1="12" y1="3" x2="12" y2="7.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity={0.15 + i * 0.12} transform={`rotate(${i * 45} 12 12)`} />
    ))}
  </svg>
);

// ---------------------------------------------------------------- the drop mark

export const Mark = memo(({ root, className }: { root: string; className?: string }) => (
  <svg viewBox="0 0 100 100" className={cx("shrink-0", className)} role="img" aria-label={`Drop mark for ${root.slice(0, 8)}`} dangerouslySetInnerHTML={{ __html: markPaths(root) }} />
));

// ---------------------------------------------------------------- copying

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Not every page is allowed the clipboard, for example one opened over plain http.
    const t = Object.assign(document.createElement("textarea"), { value: text });
    t.style.cssText = "position:fixed;opacity:0";
    document.body.append(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
}
/** Changes its icon in place, so nothing around it moves. */
export function useCopied(): [boolean, (text: string) => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [on, (text) => { void copy(text); setOn(true); clearTimeout(timer.current); timer.current = setTimeout(() => setOn(false), 1500); }];
}
export function CopyButton({ text, children, ...rest }: { text: string } & Omit<ComponentProps<typeof Button>, "onClick" | "icon">) {
  const [copied, run] = useCopied();
  return <Button icon={copied ? <IconCheck size={16} /> : <IconCopy size={16} />} onClick={() => run(text)} {...rest}>{children}<span className="sr-only" aria-live="polite">{copied && " Copied"}</span></Button>;
}

/** The full fingerprint, in groups of 8 so two can be compared by eye. */
export function Fingerprint({ root }: { root: string }) {
  const [copied, run] = useCopied();
  return (
    <button type="button" onClick={() => run(root)} className="press group flex w-full items-center gap-3 rounded-lg huet-bg-5 px-3 py-2.5 text-left hover:huet-bg-10">
      <span className="sr-only">Copy the fingerprint</span>
      <span className="grid grow grid-cols-[repeat(auto-fill,minmax(8ch,1fr))] gap-x-3 font-mono text-[13px] leading-5 huet-text-80">
        {root.match(/.{1,8}/g)!.map((g, i) => <span key={i}>{g}</span>)}
      </span>
      {copied ? <IconCheck size={16} className="shrink-0" /> : <IconCopy size={16} className="shrink-0 huet-text-60 group-hover:huet-text-100" />}
    </button>
  );
}

// ---------------------------------------------------------------- fields

export const inputClass = "w-full rounded-lg border huet-bg-0 huet-border-30 px-3 h-10 text-base placeholder:huet-text-50 focus-visible:outline-offset-0 aria-invalid:huet-border-red-100";

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | undefined; children: (p: { id: string; "aria-describedby": string | undefined; "aria-invalid": boolean | undefined }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children({ id, "aria-describedby": note ? `${id}-n` : undefined, "aria-invalid": !!error || undefined })}
      {note && <p id={`${id}-n`} className={cx("text-sm", !error && "huet-text-60")}>{error ? <Bad>{error}</Bad> : note}</p>}
    </div>
  );
}

/** Something wrong, in a sentence. The icon carries the color: red words are too faint to read easily. */
export const Bad = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-start gap-1.5"><IconAlertTriangle size="1.15em" className="mt-[0.18em] shrink-0 huet-text-red-100" aria-hidden /><span className="min-w-0">{children}</span></span>
);

/** One of a few, all visible, each saying what it means. */
export function Choices<T extends string>({ label, value, onChange, options, className }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; title: string; text: string; icon?: ReactNode }[]; className?: string }) {
  const name = useId();
  return (
    <fieldset className={className}>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid gap-2">
        {options.map((o) => (
          <label key={o.value} className="flex gap-3 rounded-lg border huet-border-20 p-3.5 hover:huet-bg-5 has-checked:huet-bg-5 has-checked:huet-border-100 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-huet-blue">
            <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.icon && <span className="mt-px huet-text-70">{o.icon}</span>}
            <span className="grid min-w-0 grow gap-0.5 [overflow-wrap:anywhere]">
              <span className="text-[15px] leading-5 font-medium">{o.title}</span>
              <span className="text-sm huet-text-70">{o.text}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A few options that switch what's below. */
export function Segments<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[] }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full gap-0.5 rounded-lg border huet-border-20 p-0.5">
      {options.map((o) => (
        <label key={o.value} title={o.title} className="grid h-8 grow place-items-center rounded-md px-3 text-sm whitespace-nowrap huet-text-70 hover:huet-text-100 has-checked:huet-bg-10 has-checked:font-medium has-checked:huet-text-100 has-focus-visible:outline-2 has-focus-visible:outline-huet-blue">
          <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} aria-label={o.title} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- messages

const TONE = { info: "huet-bg-5", good: "huet-bg-green-10", warn: "huet-bg-yellow-10", bad: "huet-bg-red-10" };
export function Notice({ tone = "info", icon, title, children, action }: { tone?: keyof typeof TONE; icon?: ReactNode; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg px-4 py-3", TONE[tone])}>
      <div className="flex min-w-0 grow basis-60 gap-3">
        {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
        <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
          {title && <p className="text-[15px] font-medium">{title}</p>}
          {children && <div className="huet-text-80">{children}</div>}
        </div>
      </div>
      {action}
    </div>
  );
}

type Toast = { id: number; text: string; action?: { label: string; run: () => void }; tone?: "bad" };
const toasts = createStore<Toast[]>([]);
let nextToast = 1;
export function toast(text: string, opts: Omit<Toast, "id" | "text"> = {}) {
  const t = { id: nextToast++, text, ...opts };
  toasts.set((l) => [...l.slice(-2), t]);
  setTimeout(() => toasts.set((l) => l.filter((x) => x !== t)), opts.action || opts.tone ? 8000 : 3500);
}
export function Toasts() {
  const list = useStore(toasts);
  const close = (t: Toast) => toasts.set((l) => l.filter((x) => x !== t));
  return (
    <div role="status" className="no-print pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 grid justify-items-center gap-2">
      {list.map((t) => (
        <div key={t.id} className="enter pointer-events-auto flex min-h-11 max-w-md items-center gap-2 rounded-lg huet-bg-95 py-1.5 pr-1.5 pl-4 text-sm shadow-lg">
          <span className="[overflow-wrap:anywhere]">{t.text}</span>
          {t.action && <button type="button" className="press h-8 rounded-md px-2.5 font-medium underline-offset-2 hover:underline" onClick={() => { t.action!.run(); close(t); }}>{t.action.label}</button>}
          <button type="button" aria-label="Dismiss" className="press grid size-8 shrink-0 place-items-center rounded-md hover:huet-bg-80" onClick={() => close(t)}><IconX size={15} /></button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- dialogs

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <BaseDialog.Portal container={layer}>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 huet-scrim/50 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <BaseDialog.Popup className={cx("fixed inset-x-0 bottom-0 z-40 max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-2xl border huet-bg-0 huet-border-10 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl transition-[opacity,translate,scale] duration-200 ease-out data-ending-style:translate-y-4 data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:translate-y-4 data-starting-style:opacity-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-6 sm:data-ending-style:-translate-y-1/2 sm:data-ending-style:scale-[0.98] sm:data-starting-style:-translate-y-1/2 sm:data-starting-style:scale-[0.98]", wide ? "sm:max-w-2xl" : "sm:max-w-md")}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <BaseDialog.Title className="min-w-0 pt-1 text-lg font-semibold [overflow-wrap:anywhere]">{title}</BaseDialog.Title>
            <BaseDialog.Close className="press -mr-1.5 grid size-9 shrink-0 place-items-center rounded-md huet-text-70 hover:huet-bg-10 hover:huet-text-100" aria-label="Close"><IconX size={18} /></BaseDialog.Close>
          </div>
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{children}</h1>
      {aside}
    </div>
  );
}
