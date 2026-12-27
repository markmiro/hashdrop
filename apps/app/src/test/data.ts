/** Made-up drops for the test pages. Real fingerprints, made-up proofs. */
import { bytesToHex, createDrop, type Entry, type Files, type Level, sha256, utf8ToBytes } from "@hashdrop/core";
import type { OnChain } from "../lib/chain.ts";
import type { Saved } from "../lib/drops.ts";
import { drops, saveDrop } from "../lib/drops.ts";
import type { Shown } from "../pages/Predict.tsx";

export const LONG = "Minutes of the extraordinary general meeting of the residents' association, second draft with corrections from the treasurer and the caretaker, 14 March";
export const UNBROKEN = "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft_final_FINAL_v2_use-this-one.docx";
export const ARABIC = "محضر الاجتماع السنوي لجمعية السكان";
export const WORDS = { normal: "Field notebook", long: LONG, unbroken: UNBROKEN, rtl: ARABIC, short: "x", emoji: "🪲🪲🪲 👩‍👩‍👧‍👦" };

const files: Files = new Map();
export const file = (name: string, text = `${name}\n\nThe reading at 09:10 was 14.2, at 09:40 it was 14.6.`, type = "text/plain"): Entry => {
  const b = utf8ToBytes(text);
  const hash = bytesToHex(sha256(b));
  files.set(hash, b);
  return { t: "file", name, type, size: b.length, hash };
};
export const dir = (name: string, ...children: Entry[]): Entry => ({ t: "folder", name, children });
export const other = (name: string): Entry => ({ t: "drop", name, root: bytesToHex(sha256(utf8ToBytes(name))) });

export const nested = () => [
  dir("Photos", file("spectrum.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200" fill="#234"/>${Array.from({ length: 30 }, (_, i) => `<rect x="${10 + i * 13}" y="${180 - ((i * 37) % 150)}" width="8" height="${(i * 37) % 150}" fill="hsl(${i * 11} 70% 60%)"/>`).join("")}</svg>`, "image/svg+xml"), file("sample 2.jpg", "not a photo", "image/jpeg")),
  dir("Readings", file("march.csv", "day,value\n1,14.2\n2,14.6", "text/csv"), dir("Raw", file("run-01.log"), file("run-02.log"), dir("Rejected")), other("February's drop")),
  file("Notes.md", "# Method\n\nCalibrated against the reference every morning.\n\n- Lamp: 12 V\n- Slit: 0.1 mm", "text/markdown"),
];
export const deep = (n = 14): Entry[] => [Array.from({ length: n }).reduce<Entry>((e, _, i) => dir(`Level ${n - i}`, e), file("At the bottom.txt"))];
export const many = (n: number) => Array.from({ length: n }, (_, i) => file(`Page ${i + 1}.txt`, `Page ${i + 1}`));
export const ODD = [file(LONG + ".pdf", "x", "application/pdf"), file(UNBROKEN), file(ARABIC + ".txt", ARABIC), file("empty.txt", ""), file("🪲.txt"), file("page.html", "<script>document.body.innerHTML = 'If you see this as a page, the preview is broken'</script><h1>Hello</h1>", "text/html"), file("backup.bin", "\0\x01\x02", "application/octet-stream"), file("  .hidden ", "x")];

export async function make(title: string, entries: Entry[], o: { level?: Level; days?: number; extra?: Partial<Saved>; keep?: boolean } = {}) {
  const level = o.level ?? "private";
  const receipt = await createDrop({ title, level, entries, files, ...(level === "timed" && { opensAt: new Date(Date.now() + (o.days ?? 30) * 86400_000) }) });
  const own = new Map([...files].map(([h, b]) => [h, new Blob([b as BlobPart])] as const));
  if (o.keep !== false) await saveDrop(receipt, own, o.extra);
  return receipt;
}
export const proven = { confirmed: { time: Date.now() - 40 * 86400_000, height: 928_114 }, backedUpAt: Date.now() };
export const packageOf = (receipt: Awaited<ReturnType<typeof make>>) => ({ receipt, files });

const now = Date.now() / 1000, DAY = 86400;
const id = (n: number) => `0x${bytesToHex(sha256(utf8ToBytes(`id ${n}`)))}` as const;
const who = `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` as const;
export function prediction(n: number, p: Partial<OnChain> = {}): OnChain {
  return { id: id(n), root: id(n + 1000).slice(2), author: who, at: now - 60 * DAY, block: 1000 + n, number: n, opensAt: now + 40 * DAY, openedAt: 0, bond: 2_000_000_000_000_000n, price: 0n, ...p };
}
const open = (text: string): Shown => ({ s: "open", opened: { text } as never });
export const PREDICTIONS: Record<string, { d: OnChain; shown: Shown }> = {
  "Locked": { d: prediction(9), shown: { s: "sealed" } },
  "Locked, but it's junk": { d: prediction(8), shown: { s: "junk", why: "It's locked to a different date than it says" } },
  "Due, opening": { d: prediction(7, { opensAt: now - DAY }), shown: { s: "reading" } },
  "Due, not opened on the chain": { d: prediction(6, { opensAt: now - 2 * DAY }), shown: open("The museum will extend its opening hours.") },
  "Due, no connection": { d: prediction(5, { opensAt: now - 2 * DAY }), shown: { s: "offline", why: "Couldn't reach the time lock network. Try again when you're online." } },
  "Due, can't be opened": { d: prediction(4, { opensAt: now - 35 * DAY }), shown: { s: "junk", why: "It wasn't sealed properly" } },
  "Opened": { d: prediction(3, { opensAt: now - 9 * DAY, openedAt: now - 8 * DAY }), shown: open("The new tram line will open within three months.") },
  "Opened too late": { d: prediction(2, { at: now - 90 * DAY, opensAt: now - 50 * DAY, openedAt: now - 8 * DAY }), shown: open("Our team will ship the redesign with fewer than five open bugs. 🪲") },
  "For sale, long text": { d: prediction(1, { opensAt: now - 9 * DAY, openedAt: now - 8 * DAY, owner: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", price: 50_000_000_000_000_000n }), shown: open(`${LONG}. ${UNBROKEN.repeat(2)}\n\nAnd a second paragraph, because nothing stops an author from writing one.`) },
  "Right to left": { d: prediction(10, { opensAt: now - 9 * DAY, openedAt: now - 8 * DAY }), shown: open("ستفتح محطة القطار الجديدة قبل نهاية شهر يونيو من العام المقبل.") },
  "Huge number": { d: prediction(1_284_377, { price: 123456789012345678901n, owner: who, opensAt: now - 9 * DAY, openedAt: now - 8 * DAY }), shown: open("No.") },
};
