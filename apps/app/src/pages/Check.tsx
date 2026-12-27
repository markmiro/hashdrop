import { checkContents, findDocument, hashBlob, isCid, type Package, readDropFile } from "@hashdrop/core";
import { IconCheck, IconFileSearch, IconX } from "@tabler/icons-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { drops, saveDrop } from "../lib/drops.ts";
import { fromTransfer, type Picked } from "../lib/files.ts";
import { plural } from "../lib/format.ts";
import { go, href } from "../lib/router.ts";
import { Button, cx, inputClass, Notice, PageTitle, Spinner, toast } from "../ui/kit.tsx";
import { handOver } from "./View.tsx";

type Found = { name: string; hits: { root: string; title: string; name: string }[] };
const flat = (l: Picked[]): File[] => l.flatMap((p) => (p.t === "file" ? p.file : flat(p.children)));
/** Bigger than any drop file made here, so don't try reading it as one. */
const MAX_DROP_FILE = 512 * 1024 * 1024;

export function Check() {
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [found, setFound] = useState<Found[]>([]);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const restore = async (pkgs: Package[]) => {
    let added = 0, bad = 0;
    for (const { receipt, files } of pkgs) {
      if (checkContents(receipt, files).status === "mismatch") { bad++; continue; }
      if (drops.get()?.has(receipt.root) && !drops.get()?.get(receipt.root)?.kept) continue;
      await saveDrop(receipt, [...files].map(([h, b]) => [h, new Blob([b as BlobPart])]), { savedAt: Date.parse(receipt.createdAt), backedUpAt: Date.now() });
      added++;
    }
    toast(added ? `Restored ${plural(added, "drop")}` : "You already have all of these", bad ? { tone: "bad" } : {});
    if (bad) toast(`${plural(bad, "drop")} in the backup didn't match and ${bad === 1 ? "was" : "were"} left out`, { tone: "bad" });
    go(pkgs.length === 1 ? `drop/${pkgs[0]!.receipt.root}` : "drops");
  };

  const take = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    setError("");
    setFound([]);
    try {
      if (files.length === 1 && files[0]!.size < MAX_DROP_FILE) {
        const pkgs = readDropFile(new Uint8Array(await files[0]!.arrayBuffer()));
        // Your own copies hold the secret; anything shared doesn't.
        if (pkgs.length && pkgs.every((p) => p.receipt.secret || p.receipt.prediction)) return await restore(pkgs);
        if (pkgs[0]) {
          handOver(pkgs[0]);
          return go("view");
        }
      }
      const mine = [...(drops.get()?.values() ?? [])];
      const out: Found[] = [];
      for (const f of files) {
        const hash = await hashBlob(f);
        out.push({ name: f.name, hits: mine.flatMap((d) => findDocument(d.receipt, hash).map((v) => ({ root: d.root, title: d.title, name: "name" in v.node ? v.node.name : "" }))) });
      }
      setFound(out);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = async (e: DragEvent) => { e.preventDefault(); setOver(false); void take(flat(await fromTransfer(e.dataTransfer!))); };
    addEventListener("dragover", over); addEventListener("dragleave", leave); addEventListener("drop", drop);
    return () => { removeEventListener("dragover", over); removeEventListener("dragleave", leave); removeEventListener("drop", drop); };
  });

  const openLink = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("link")).trim();
    const route = /#\/?((?:d|ipfs)\/.+)$/.exec(text)?.[1];
    const root = text.replace(/\s|^0x/g, "").toLowerCase();
    if (route) go(route);
    else if (isCid(text)) go(`ipfs/${text}`);
    else if (/^[0-9a-f]{64}$/.test(root) && drops.get()?.has(root)) go(`drop/${root}`);
    else setError(/^[0-9a-f]{64}$/.test(root) ? "That's a fingerprint. It isn't one of yours, and it can't be looked up by itself: ask for the link or the file." : "That isn't a HashDrop link.");
  };

  return (
    <div className="mx-auto grid max-w-2xl gap-5">
      <div>
        <PageTitle>Check a drop</PageTitle>
        <p className="-mt-3 huet-text-70">Open a drop someone sent you, restore a backup, or see whether a document is in one of your drops. Nothing is uploaded.</p>
      </div>
      <button type="button" onClick={() => input.current?.click()} className={cx("grid min-h-52 place-content-center justify-items-center gap-3 rounded-xl border border-dashed p-6 text-center hover:huet-bg-5", over ? "huet-border-blue-100 huet-bg-5" : "huet-border-40")}>
        {busy ? <Spinner className="size-7" /> : <IconFileSearch size={30} stroke={1.4} className="huet-text-60" />}
        <span><span className="block font-medium">Drop files here, or choose them</span><span className="text-sm huet-text-60">A drop file, a backup, or any document</span></span>
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void take(l); }} />
      <form onSubmit={openLink} className="flex gap-2">
        <input name="link" required aria-label="Link" placeholder="Or paste a link" className={inputClass} autoComplete="off" />
        <Button type="submit">Open</Button>
      </form>
      {error && <Notice tone="bad" title="Can't open that">{error}</Notice>}
      {found.length > 0 && (
        <ul className="grid gap-2" aria-live="polite">
          {found.map((f, i) => (
            <li key={i} className="flex gap-3 rounded-lg huet-bg-5 px-4 py-3">
              {f.hits.length ? <IconCheck size={20} className="mt-0.5 shrink-0 huet-text-green-100" /> : <IconX size={20} className="mt-0.5 shrink-0 huet-text-60" />}
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-medium">{f.name}</p>
                {f.hits.length ? f.hits.map((h, k) => <p key={k} className="text-sm huet-text-80">Exactly the same as “{h.name}” in <a className="underline underline-offset-2" href={href(`drop/${h.root}`)}>{h.title}</a></p>)
                  : <p className="text-sm huet-text-70">Not in any drop on this device. Even one changed character makes it a different document.</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
