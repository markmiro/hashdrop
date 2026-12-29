import { useEffect, useRef, useState } from "react";
import { cx, Segments } from "../ui/kit.tsx";
import { go, href } from "../lib/router.ts";
import { isDark } from "../lib/theme.ts";
import { CASES } from "./cases.tsx";

const WIDTHS = { phone: "375px", tablet: "768px", full: "100%" };

/** Every part of the interface in a frame of its own, so widths are real and nothing touches your drops. */
export function Tests({ name, state }: { name: string; state: string }) {
  const id = CASES[name] ? name : Object.keys(CASES)[0]!;
  const states = Object.keys(CASES[id]!.states);
  const now = states.includes(state) ? state : states[0]!;
  const [width, setWidth] = useState<keyof typeof WIDTHS>("full");
  const [look, setLook] = useState<"light" | "dark">(isDark.get() ? "dark" : "light");
  const [speed, setSpeed] = useState<"normal" | "slow">("normal");
  const [dir, setDir] = useState<"ltr" | "rtl">("ltr");
  const frame = useRef<HTMLIFrameElement>(null);
  const tell = () => frame.current?.contentWindow?.postMessage({ hd: true, dark: look === "dark", slow: speed === "slow", dir }, "*");
  useEffect(tell);
  useEffect(() => { addEventListener("message", tell); return () => removeEventListener("message", tell); });

  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[190px_minmax(0,1fr)] md:grid-rows-1">
      <nav aria-label="Test pages" className="flex gap-1 overflow-auto border-b huet-border-20 p-2 md:grid md:content-start md:border-r md:border-b-0 md:p-3">
        <a href={href("")} className="rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap huet-text-60 hover:huet-text-100">Back to HashDrop</a>
        {Object.entries(CASES).map(([k, c]) => <a key={k} href={href(`test/${k}`)} aria-current={k === id ? "page" : undefined} className={cx("rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap", k === id ? "huet-bg-10 font-medium" : "huet-text-80 hover:huet-bg-5")}>{c.title}</a>)}
      </nav>
      <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)]">
        <div className="flex flex-wrap items-center gap-2 border-b huet-border-20 p-2">
          <select aria-label="State" value={now} onChange={(e) => go(`test/${id}/${encodeURIComponent(e.target.value)}`)} className="mr-auto h-9 max-w-full rounded-lg border huet-bg-0 huet-border-20 px-2.5 text-base md:text-sm">{states.map((s) => <option key={s}>{s}</option>)}</select>
          <Segments label="Width" value={width} onChange={setWidth} options={[{ value: "phone", label: "Phone" }, { value: "tablet", label: "Tablet" }, { value: "full", label: "Full" }]} />
          <Segments label="Look" value={look} onChange={setLook} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          <Segments label="Speed" value={speed} onChange={setSpeed} options={[{ value: "normal", label: "Normal" }, { value: "slow", label: "Slow motion" }]} />
          <Segments label="Direction" value={dir} onChange={setDir} options={[{ value: "ltr", label: "LTR" }, { value: "rtl", label: "RTL" }]} />
        </div>
        <div className="min-h-0 overflow-auto huet-bg-10">
          <iframe key={`${id}/${now}`} ref={frame} title={`${CASES[id]!.title}: ${now}`} src={`${location.pathname}${location.search}#/bare/${id}/${encodeURIComponent(now)}`} className="mx-auto block h-full max-w-full resize-x overflow-auto" style={{ width: WIDTHS[width] }} />
        </div>
      </div>
    </div>
  );
}
