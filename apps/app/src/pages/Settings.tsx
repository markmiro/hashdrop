import type { Storage } from "@hashdrop/core";
import { IconBrightnessHalf, IconMoon, IconSun } from "@tabler/icons-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { type Network, network, rpcSetting } from "../lib/network.ts";
import { storageSetting } from "../lib/settings.ts";
import { href } from "../lib/router.ts";
import { useStore } from "../lib/store.ts";
import { brandTheme, type Mode, resetTheme, setMode, setTheme, useIsDark, useMode, useTheme } from "../lib/theme.ts";
import { useUpdates, VERSION } from "../lib/updates.ts";
import { Button, Field, inputClass, LinkButton, PageTitle, Segments, toast } from "../ui/kit.tsx";

const ThemePicker = lazy(() => import("huet-react").then((m) => ({ default: m.EmbeddedThemeConfigurator })));

export function Section({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 py-7 first:pt-0 md:grid-cols-[220px_minmax(0,1fr)]">
      <div><h2 className="font-medium">{title}</h2>{text && <p className="mt-1 text-sm huet-text-70">{text}</p>}</div>
      <div className="grid content-start items-start justify-items-start gap-4">{children}</div>
    </section>
  );
}

export function Settings() {
  const mode = useMode();
  const theme = useTheme();
  const dark = useIsDark();
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Settings</PageTitle>
      <Section title="Look">
        <Segments<Mode> label="Light or dark" value={mode} onChange={setMode} options={[
          { value: "light", title: "Light", label: <IconSun size={17} /> },
          { value: "dark", title: "Dark", label: <IconMoon size={17} /> },
          { value: "system", title: "Same as this device", label: <IconBrightnessHalf size={17} /> },
        ]} />
        <div className="flex min-h-12 items-center gap-3">
          <Suspense><ThemePicker value={theme} onChange={setTheme} background={dark ? 0 : 1} mode="outlined" /></Suspense>
          {theme !== brandTheme && <Button size="sm" kind="quiet" onClick={resetTheme}>Back to the default colors</Button>}
        </div>
      </Section>
      <StorageSection />
      {network && <ServerSection n={network} />}
      <UpdatesSection />
    </div>
  );
}

function UpdatesSection() {
  const { newer } = useUpdates();
  return (
    <Section title="Updates" text={`This is version ${VERSION}. It stays the same until you choose another.`}>
      <LinkButton href={href("updates")}>{newer ? `See version ${newer.version}` : "Updates"}</LinkButton>
    </Section>
  );
}

function StorageSection() {
  const saved = useStore(storageSetting);
  const [kind, setKind] = useState<"none" | Storage["kind"]>(saved?.kind ?? "none");
  const [url, setUrl] = useState(saved?.kind === "node" ? saved.url : "http://127.0.0.1:5001");
  const [token, setToken] = useState(saved?.kind === "pinata" ? saved.token : "");
  const save = (s: Storage | null) => { storageSetting.set(s); toast(s ? "Saved on this device" : "IPFS is off"); };
  return (
    <Section title="IPFS" text="Optional. Gives you a link for drops too big to fit in one. Uses your own node or account, so nothing goes through us.">
      <Segments label="Where to store files" value={kind} onChange={(k) => { setKind(k); if (k === "none" && saved) save(null); }} options={[
        { value: "none", label: "Off" }, { value: "node", label: "My own node" }, { value: "pinata", label: "Pinata" },
      ]} />
      {kind === "node" && (
        <form className="grid w-full max-w-md gap-3" onSubmit={(e) => { e.preventDefault(); save({ kind: "node", url }); }}>
          <Field label="Node address" hint={<>Your node has to allow this page: <code className="font-mono text-[13px] [overflow-wrap:anywhere]">ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["{location.origin}"]'</code></>}>
            {(p) => <input {...p} type="url" required className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} />}
          </Field>
          <div><Button type="submit">Save</Button></div>
        </form>
      )}
      {kind === "pinata" && (
        <form className="grid w-full max-w-md gap-3" onSubmit={(e) => { e.preventDefault(); save({ kind: "pinata", token: token.trim() }); }}>
          <Field label="Pinata token (JWT)" hint="Kept in this browser only, and not encrypted. Make one that can only upload files.">
            {(p) => <input {...p} type="password" required autoComplete="off" className={inputClass} value={token} onChange={(e) => setToken(e.target.value)} />}
          </Field>
          <div><Button type="submit">Save</Button></div>
        </form>
      )}
    </Section>
  );
}

function ServerSection({ n }: { n: Network }) {
  const saved = useStore(rpcSetting)[n.chainId] ?? "";
  const [url, setUrl] = useState(saved);
  return (
    <Section title="Ethereum server" text={`Reads and sends predictions and certificates on ${n.name}. Leave it empty to use public ones, which can see your internet address and what you look up.`}>
      <form className="grid w-full max-w-md gap-3" onSubmit={(e) => {
        e.preventDefault();
        rpcSetting.set(({ [n.chainId]: _, ...rest }) => (url.trim() ? { ...rest, [n.chainId]: url.trim() } : rest));
        toast(url.trim() ? "Saved on this device" : "Using the public servers");
      }}>
        <Field label="Server address (RPC)">{(p) => <input {...p} type="url" className={inputClass} placeholder={n.rpcs[0]} value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
        <div><Button type="submit">Save</Button></div>
      </form>
    </Section>
  );
}
