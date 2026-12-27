import { Tooltip } from "@base-ui/react/tooltip";
import { logoPaths } from "@hashdrop/brand";
import { IconSettings } from "@tabler/icons-react";
import type { Package } from "@hashdrop/core";
import { Component, lazy, type ReactNode, Suspense, useEffect, useState } from "react";
import { loadPackage, storageError, useDrop, useDrops } from "./lib/drops.ts";
import { network } from "./lib/network.ts";
import { href, useRoute } from "./lib/router.ts";
import { useStore } from "./lib/store.ts";
import { Check } from "./pages/Check.tsx";
import { DropPage } from "./pages/Drop.tsx";
import { Drops } from "./pages/Drops.tsx";
import { New } from "./pages/New.tsx";
import { Reader, View } from "./pages/View.tsx";
import { SharedPlace, UpdateDot, UpdateNotice } from "./ui/update.tsx";
import { cx, LinkButton, Notice, Tip, Toasts } from "./ui/kit.tsx";

const Settings = lazy(() => import("./pages/Settings.tsx").then((m) => ({ default: m.Settings })));
const Updates = lazy(() => import("./pages/Updates.tsx").then((m) => ({ default: m.Updates })));
const Move = lazy(() => import("./pages/Move.tsx").then((m) => ({ default: m.Move })));
const Paper = lazy(() => import("./pages/Paper.tsx").then((m) => ({ default: m.Paper })));
const predict = () => import("./pages/Predict.tsx");
const Predict = lazy(() => predict().then((m) => ({ default: m.Predict })));
const RecordPage = lazy(() => predict().then((m) => ({ default: m.RecordPage })));
const PredictionPage = lazy(() => predict().then((m) => ({ default: m.PredictionPage })));
const Tests = __TEST_PAGES__ ? lazy(() => import("./test/index.tsx").then((m) => ({ default: m.Tests }))) : null;
const Bare = __TEST_PAGES__ ? lazy(() => import("./test/cases.tsx").then((m) => ({ default: m.Bare }))) : null;

/** Fetch the other pages once this one is idle, so opening them doesn't wait. */
export const warmUp = () => (window.requestIdleCallback ?? setTimeout)(() => { if (network) void predict(); void import("./pages/Settings.tsx"); });

const NAV: [to: string, label: string, short: string][] = [["", "New drop", "New"], ...(network ? [["predict", "Predict", "Predict"] as [string, string, string]] : []), ["drops", "Your drops", "Drops"], ["check", "Check", "Check"]];

/** Someone else's drop that you kept. */
function Kept({ root }: { root: string }) {
  const all = useDrops();
  const d = useDrop(root);
  const [pkg, set] = useState<Package>();
  useEffect(() => { if (d && !pkg) void loadPackage(d).then(set); }, [d, pkg]);
  if (pkg) return <Reader pkg={pkg} />;
  return all && !d ? <Notice title="This drop isn't on this device" /> : null;
}

function page(route: string): ReactNode {
  const [first = "", second = "", third = ""] = route.split("/");
  switch (first) {
    case "": return <New />;
    case "new": return <New after={second === "after" ? third : undefined} />;
    case "drops": return <Drops />;
    case "drop": return <DropPage key={second} root={second} />;
    case "kept": return <Kept key={second} root={second} />;
    case "paper": return <Paper root={second} />;
    case "check": return <Check />;
    case "d": return <View key={route} from="link" value={route.slice(2)} />;
    case "ipfs": return <View key={route} from="ipfs" value={second} />;
    case "view": return <View from="file" value="" />;
    case "predict": return <Predict />;
    case "record": return <RecordPage key={second} address={second} />;
    case "p": return <PredictionPage key={route} chainId={second} id={third} />;
    case "settings": return <Settings />;
    case "updates": return <Updates />;
    case "move": return <Move code={second} from={third} />;
    case "test": if (Tests) return <Tests name={second} state={decodeURIComponent(third)} />; break;
    case "bare": if (Bare) return <Bare name={second} state={decodeURIComponent(third)} />;
  }
  return <div className="grid min-h-72 place-content-center justify-items-center gap-4"><h1 className="text-xl font-semibold">There's nothing here</h1><LinkButton href={href("")}>Make a drop</LinkButton></div>;
}

export function App() {
  const route = useRoute();
  const top = route.split("/")[0]!;
  const problem = useStore(storageError);
  const here = top === "new" ? "" : top === "drop" || top === "kept" || top === "paper" ? "drops" : top === "d" || top === "ipfs" || top === "view" ? "check" : top === "p" || top === "record" ? "predict" : top === "updates" || top === "move" ? "settings" : top;
  useEffect(() => { scrollTo(0, 0); }, [route]);
  if (top === "test" || top === "bare") return <Tooltip.Provider delay={400}><Suspense>{page(route)}</Suspense><Toasts /></Tooltip.Provider>;

  return (
    <Tooltip.Provider delay={400}>
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="sr-only z-50 rounded-md huet-bg-95 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 sm:px-6">
        <header className="no-print flex h-16 items-center gap-1 sm:gap-2">
          <a href={href("")} aria-label="HashDrop" className="press flex items-center gap-2 rounded-md font-semibold tracking-tight">
            <svg viewBox="0 0 100 100" className="size-7 huet-text-blue-100" aria-hidden dangerouslySetInnerHTML={{ __html: logoPaths }} />
            <span className="hidden sm:inline">HashDrop</span>
          </a>
          <UpdateNotice />
          <nav aria-label="Main" className="ml-auto flex items-center gap-0.5">
            {NAV.map(([to, label, short]) => (
              <a key={to} href={href(to)} aria-current={here === to ? "page" : undefined} className={cx("press grid h-9 place-items-center rounded-md px-2.5 text-[15px] whitespace-nowrap sm:px-3", here === to ? "font-medium huet-bg-10" : "huet-text-70 hover:huet-text-100")}><span className="hidden sm:inline">{label}</span><span className="sm:hidden">{short}</span></a>
            ))}
            <Tip label="Settings"><a href={href("settings")} aria-label="Settings" aria-current={here === "settings" ? "page" : undefined} className={cx("press relative grid size-9 place-items-center rounded-md", here === "settings" ? "huet-bg-10" : "huet-text-70 hover:huet-text-100")}><IconSettings size={19} stroke={1.7} /><UpdateDot /></a></Tip>
          </nav>
        </header>
        <main id="main" tabIndex={-1} className="grow pt-4 pb-24 outline-none sm:pt-8">
          {problem && <div className="mb-6"><Notice tone="warn" title="Nothing is being saved">{problem}</Notice></div>}
          <SharedPlace />
          <Boundary key={route}><Suspense>{page(route)}</Suspense></Boundary>
        </main>
      </div>
      <Toasts />
    </Tooltip.Provider>
  );
}

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError = (error: Error) => ({ error });
  override render() {
    return this.state.error ? <Notice tone="bad" title="This page stopped working">{this.state.error.message}. Your drops are safe. Go to another page, or reload.</Notice> : this.props.children;
  }
}
