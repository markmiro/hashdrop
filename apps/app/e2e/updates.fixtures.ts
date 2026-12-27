import { readFileSync } from "node:fs";
import type { BrowserContext, Page } from "@playwright/test";
import { bytesToHex, createDrop, type Receipt, sha256, type SignedManifest } from "@hashdrop/core";
import { expect, test as base } from "./base.ts";
import publisher from "../../../releases/publisher.json" with { type: "json" };

type Version = { cid: string; signed: SignedManifest; html: string };
export const about = () => JSON.parse(readFileSync(process.env.HASHDROP_E2E!, "utf8")) as { port: number; v1: Version; v2: Version };
export const addressOf = (cid: string) => `http://${cid}.ipfs.localhost:${about().port}/`;

type World = { github: SignedManifest | "down"; asked: string[] };
/** The local IPFS node works, GitHub says what the test wants, and nothing else exists. */
export const test = base.extend<{ world: World }>({
  // WebKit can't save documents in a private window, which is what a test normally gets.
  context: async ({ context, playwright, browserName }, use, info) => {
    if (browserName !== "webkit") return use(context);
    const saved = await playwright.webkit.launchPersistentContext(info.outputPath("profile"));
    await use(saved);
    await saved.close();
  },
  world: [async ({ context }, use) => {
    const world: World = { github: about().v2.signed, asked: [] };
    await offline(context, world);
    await use(world);
  }, { auto: true }],
});
export { expect };

export async function offline(context: BrowserContext, world: World) {
  await context.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (/(^|\.)localhost$|^127\.0\.0\.1$/.test(url.hostname)) return route.fallback();
    world.asked.push(url.href);
    if (url.href === publisher.github && world.github !== "down") return route.fulfill({ json: world.github, headers: { "access-control-allow-origin": "*" } });
    return route.abort();
  });
}

export async function writeDrop(page: Page, title: string, text: string) {
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Text", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Make the drop" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  // The page shows a drop a moment before it's on disk.
  await expect.poll(async () => (await library(page)).titles).toContain(title);
}

/** Put drops straight into a page's storage, with documents made up inside the page so they can be big. */
export async function fillLibrary(page: Page, count: number, size: number) {
  const list: { receipt: Receipt; hash: string; byte: number }[] = [];
  for (let i = 0; i < count; i++) {
    const hash = bytesToHex(sha256(new Uint8Array(size).fill(i % 256)));
    const receipt = await createDrop({ title: `Document ${i}`, level: "private", entries: [{ t: "file", name: `${i}.bin`, type: "application/octet-stream", size, hash }], files: new Map() });
    list.push({ receipt, hash, byte: i % 256 });
  }
  await page.evaluate(async ({ list, size }) => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("hashdrop", 1); r.onsuccess = () => ok(r.result); r.onerror = no; });
    for (const [i, { receipt, hash, byte }] of list.entries()) {
      const tx = db.transaction(["drops", "files"], "readwrite");
      tx.objectStore("files").put(new Blob([new Uint8Array(size).fill(byte)]), hash);
      // Marked as proven, which the new copy must not take on trust.
      tx.objectStore("drops").put({ root: receipt.root, receipt, title: `Document ${i}`, savedAt: 1_700_000_000_000 + i, confirmed: { time: 1_600_000_000_000, height: 1 } });
      await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = no; });
    }
    db.close();
  }, { list, size });
  await page.reload();
}

export const library = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("hashdrop", 1); r.onsuccess = () => ok(r.result); r.onerror = no; });
    const all = (name: string) => new Promise<any[]>((ok, no) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => ok(r.result); r.onerror = no; });
    const drops = await all("drops");
    const files = await all("files");
    db.close();
    return { titles: drops.map((d) => d.title as string).sort(), confirmed: drops.filter((d) => d.confirmed).length, files: files.length, bytes: files.reduce((n: number, f: Blob) => n + f.size, 0) as number };
  });
