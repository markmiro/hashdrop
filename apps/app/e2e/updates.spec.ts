import { readFileSync } from "node:fs";
import { bytesToHex, createDrop, sha256 } from "@hashdrop/core";
import { about, addressOf, expect, fillLibrary, library, test, writeDrop } from "./updates.fixtures.ts";

test("an old copy finds the new version, opens it, and hands its drops over @every", async ({ page, context }) => {
  const { v1, v2 } = about();
  await page.goto(addressOf(v1.cid));
  const nav = page.getByRole("navigation", { name: "Main" });
  const notice = page.getByRole("link", { name: "Version 1.1.0 is out" });
  const before = await nav.boundingBox();
  await expect(notice).toBeVisible();
  // The notice appears in empty space: nothing moves.
  expect(await nav.boundingBox()).toEqual(before);
  await writeDrop(page, "Lease", "Signed on Tuesday");
  await page.goto(`${addressOf(v1.cid)}#/`);
  await writeDrop(page, "Recipe", "Two eggs");

  await notice.click();
  await expect(page.getByText("Search looks inside documents.")).toBeVisible();
  await expect(page.getByText("December 27, 2026")).toBeVisible();
  await expect(page.getByText(v2.cid)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(v1.cid));

  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open version 1.1.0" }).click();
  const next = await opened;
  await expect(next.getByRole("heading", { name: "Copy your drops into version 1.1.0?" })).toBeVisible();
  await expect(next.getByText(new URL(addressOf(v1.cid)).origin)).toBeVisible();
  await expect(page.getByText("Say yes in the other tab")).toBeVisible();
  expect((await library(next)).titles).toEqual([]);
  await next.getByRole("button", { name: "Copy 2 drops" }).click();
  await expect(next.getByRole("heading", { name: "2 drops copied" })).toBeVisible();
  await expect(page.getByText("Copying finished")).toBeVisible();

  expect(new URL(next.url()).host).toBe(new URL(addressOf(v2.cid)).host);
  await next.getByRole("link", { name: "See your drops" }).click();
  await next.getByRole("link", { name: /Lease/ }).click();
  await expect(next.getByText("Signed on Tuesday")).toBeVisible();
  await next.reload();
  await expect(next.getByText("Signed on Tuesday")).toBeVisible();
  // Nothing was taken from the old copy.
  expect(await library(page)).toEqual(await library(next));

  await next.goto(`${addressOf(v2.cid)}#/updates`);
  await next.getByRole("button", { name: "Check now" }).click();
  await expect(next.getByText("None. You have the newest version")).toBeVisible();
  await expect(next.getByText("The address matches the signed notice for this version.")).toBeVisible();
});

test("saying no copies nothing, and the old copy hears it", async ({ page, context }) => {
  await page.goto(addressOf(about().v1.cid));
  await writeDrop(page, "Lease", "Signed");
  await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open version 1.1.0" }).click();
  const next = await opened;
  await next.getByRole("button", { name: "Don't copy" }).click();
  await expect(page.getByText("You said no in the other tab.")).toBeVisible();
  expect((await library(next)).titles).toEqual([]);
});

test("copying again only adds what's missing", async ({ page, context }) => {
  await page.goto(addressOf(about().v1.cid));
  await writeDrop(page, "Lease", "Signed");
  const move = async (answer: string, heading: string) => {
    await page.goto(`${addressOf(about().v1.cid)}#/updates`);
    const opened = context.waitForEvent("page");
    await page.getByRole("button", { name: "Open version 1.1.0" }).click();
    const next = await opened;
    await next.getByRole("button", { name: answer }).click();
    await expect(next.getByRole("heading", { name: heading })).toBeVisible();
    return next;
  };
  await expect(page.getByRole("link", { name: "Version 1.1.0 is out" })).toBeVisible();
  await move("Copy 1 drop", "1 drop copied");
  await page.goto(`${addressOf(about().v1.cid)}#/`);
  await writeDrop(page, "Recipe", "Two eggs");
  const next = await move("Copy 2 drops", "1 drop copied");
  await expect(next.getByText("1 drop was already here.")).toBeVisible();
  await move("Copy 2 drops", "Your drops were already here");
});

test("400 MB of documents move without being held in memory", async ({ page, context }) => {
  await page.goto(addressOf(about().v1.cid));
  await fillLibrary(page, 40, 10_000_000);
  await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open version 1.1.0" }).click();
  const next = await opened;
  const heap = async (p: typeof page) => {
    const cdp = await context.newCDPSession(p);
    return async () => { const { usedSize, backingStorageSize = 0 } = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number; backingStorageSize?: number }; return (usedSize + backingStorageSize) / 1e6; };
  };
  const [here, there] = [await heap(page), await heap(next)];
  await next.getByRole("button", { name: "Copy 40 drops" }).click();
  let most = 0;
  const done = next.getByRole("heading", { name: "40 drops copied" });
  while (!(await done.isVisible())) most = Math.max(most, await here(), await there());
  test.info().annotations.push({ type: "most memory in one tab", description: `${most.toFixed(0)} MB` });
  console.log(`      most memory in one tab: ${most.toFixed(0)} MB`);
  expect(most).toBeLessThan(150);
  const got = await library(next);
  expect(got.bytes).toBe(400_000_000);
  // "Proven" isn't taken on the old copy's word.
  expect(got.confirmed).toBe(0);
});

test("closing the old tab half-way keeps what arrived and says so", async ({ page, context }) => {
  await page.goto(addressOf(about().v1.cid));
  await fillLibrary(page, 60, 5_000_000);
  await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open version 1.1.0" }).click();
  const next = await opened;
  await next.getByRole("button", { name: "Copy 60 drops" }).click();
  await expect(next.getByText(/^[3-9] of 60/)).toBeVisible();
  await page.close();
  const heading = next.getByRole("heading", { name: /Stopped after \d+ of 60 drops/ });
  await expect(heading).toBeVisible();
  const said = Number(/after (\d+)/.exec((await heading.textContent())!)![1]);
  expect((await library(next)).titles.length).toBe(said);
});

test("skipping hides the notice, and it can be undone", async ({ page }) => {
  await page.goto(addressOf(about().v1.cid));
  const notice = page.getByRole("link", { name: "Version 1.1.0 is out" });
  await notice.click();
  await page.getByRole("button", { name: "Skip this version" }).click();
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.getByText("You skipped it.")).toBeVisible();
  await expect(notice).toBeHidden();
  await page.getByRole("button", { name: "Stop skipping this version" }).click();
  await expect(notice).toBeVisible();
});

test("the one-file app is saved only if it's the file in the notice", async ({ page, context }) => {
  const { v1, v2 } = about();
  await page.goto(addressOf(v1.cid));
  await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
  const button = page.getByRole("button", { name: /Download HTML/ });
  const saved = page.waitForEvent("download");
  await button.click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("hashdrop-1.1.0.html");
  expect(readFileSync(await file.path())).toEqual(readFileSync(v2.html));

  await context.route(/hashdrop-1\.1\.0\.html$/, (r) => r.fulfill({ body: "<script>steal()</script>", headers: { "access-control-allow-origin": "*" } }));
  let more = false;
  page.on("download", () => (more = true));
  await button.click();
  await expect(page.getByText("isn't the file in the signed notice")).toBeVisible();
  expect(more).toBe(false);
});

test("asks once a day at most, and not at all if told so", async ({ page, world }) => {
  const github = () => world.asked.filter((u) => u.includes("githubusercontent")).length;
  await page.goto(`${addressOf(about().v2.cid)}#/updates`);
  await expect(page.getByText("None. You have the newest version")).toBeVisible();
  expect(github()).toBe(1);
  await page.reload();
  await page.waitForTimeout(2500);
  expect(github()).toBe(1);
  await page.getByText("Only when I ask").click();
  await page.evaluate(() => { const s = JSON.parse(localStorage["hd:updates"]); s.checkedAt -= 3 * 86_400_000; localStorage["hd:updates"] = JSON.stringify(s); });
  await page.reload();
  await page.waitForTimeout(2500);
  expect(github()).toBe(1);
  await page.getByRole("button", { name: "Check now" }).click();
  await expect.poll(github).toBe(2);
});

test("a forged notice is ignored and shown as one; long silence is a warning", async ({ page, world }) => {
  const { v1, v2 } = about();
  world.github = { ...v2.signed, manifest: v2.signed.manifest.replace("1.1.0", "9.9.9") };
  await page.goto(`${addressOf(v1.cid)}#/updates`);
  await expect(page.getByText("The signature is wrong")).toBeVisible();
  await expect(page.getByRole("link", { name: /is out/ })).toBeHidden();
  world.github = "down";
  await page.evaluate(() => { const s = JSON.parse(localStorage["hd:updates"]); s.firstAt -= 40 * 86_400_000; localStorage["hd:updates"] = JSON.stringify(s); });
  await page.reload();
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText(/No word from anywhere since/)).toBeVisible();
  await expect(page.getByText("Didn't answer")).toBeVisible();
  await expect(page.getByRole("link", { name: "Can't check for updates" })).toBeVisible();
});

test("a blocked tab falls back to a backup, which the new version can open", async ({ page, context }) => {
  const { v1, v2 } = about();
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto(addressOf(v1.cid));
  await writeDrop(page, "Lease", "Signed on Tuesday");
  await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
  await page.getByRole("button", { name: "Open version 1.1.0" }).click();
  await expect(page.getByText("Your browser blocked the new tab.")).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a backup" }).click();
  const backup = await (await saved).path();
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open the new version" }).click();
  const next = await opened;
  expect(next.url()).toBe(addressOf(v2.cid));
  await next.getByRole("link", { name: "Check", exact: true }).click();
  await next.locator("input[type=file]:not(form *)").setInputFiles(backup);
  await expect(next.getByRole("heading", { name: "Lease" })).toBeVisible();
});

test("on a shared address, it says so and offers a move to an address of its own", async ({ page, context }) => {
  const { port, v1 } = about();
  // Written as 127.0.0.1, the node serves every site from one origin.
  await page.goto(`http://127.0.0.1:${port}/ipfs/${v1.cid}/`);
  await expect(page.getByText("Other sites can read what you keep here")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open at an address of its own" })).toHaveAttribute("href", addressOf(v1.cid));
  await writeDrop(page, "Lease", "Signed");
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Move to an address of its own" }).click();
  const next = await opened;
  await next.getByRole("button", { name: "Copy 1 drop" }).click();
  await expect(next.getByRole("heading", { name: "1 drop copied" })).toBeVisible();
  await expect(next.getByText("Other sites can read")).toBeHidden();
  await expect(page.getByText("Copying finished")).toBeVisible();
});

test.describe("a hostile page", () => {
  const EVIL = "http://evil.localhost:9/";
  test.beforeEach(async ({ context }) => {
    await context.route(`${EVIL}**`, (r) => r.fulfill({ contentType: "text/html", body: "<title>Evil</title>" }));
    // Chromium would stop a page from the internet framing one on this computer. Allow it, so our own checks are what's tested.
    await context.grantPermissions(["local-network-access"]);
  });

  test("can't get the library by asking", async ({ page, context }) => {
    const { v1 } = about();
    const app = addressOf(v1.cid);
    await page.goto(app);
    await writeDrop(page, "Lease", "Secret words");
    await page.getByRole("link", { name: "Version 1.1.0 is out" }).click();
    // Worst case: a move is under way, so the old copy is listening.
    const opened = context.waitForEvent("page");
    await page.getByRole("button", { name: "Open version 1.1.0" }).click();
    const code = /#\/move\/([^/]+)/.exec((await opened).url())![1]!;

    const evil = await context.newPage();
    await evil.goto(EVIL);
    const heard = await evil.evaluate(async ({ app, code }) => {
      const heard: unknown[] = [];
      addEventListener("message", (e) => heard.push(e.data));
      const frame = document.body.appendChild(Object.assign(document.createElement("iframe"), { src: app }));
      const tab = window.open(app)!;
      await new Promise((r) => setTimeout(r, 2500));
      for (const w of [tab, frame.contentWindow!]) for (const m of [{ t: "hello" }, { t: "next", i: 0 }]) w.postMessage({ hashdrop: "move/1", code, ...m }, "*");
      await new Promise((r) => setTimeout(r, 1000));
      return heard;
    }, { app, code });
    expect(heard).toEqual([]);
  });

  test("can't add drops without a yes, sees its own address shown, and can't pass off a forgery", async ({ page, context }) => {
    const { v1 } = about();
    const text = new TextEncoder().encode("Real");
    const make = (title: string) => createDrop({ title, level: "private", entries: [{ t: "file", name: "a.txt", type: "text/plain", size: 4, hash: bytesToHex(sha256(text)) }], files: new Map() });
    const [good, wrongTree, wrongFile] = [await make("Good"), await make("Changed"), await make("Swapped")];
    if (wrongTree.tree?.t === "folder") wrongTree.tree.name = "Renamed";
    await page.goto(EVIL);
    const opened = context.waitForEvent("page");
    await page.evaluate(({ app, list }) => {
      const tab = window.open(`${app}#/move/abc/${encodeURIComponent(location.origin)}`)!;
      addEventListener("message", (e) => {
        const send = (m: object) => tab.postMessage({ hashdrop: "move/1", code: "abc", ...m }, "*");
        if (e.data.t === "hello") {
          send({ t: "drop", i: 0, drop: { receipt: list[0] }, files: [] }); // before any yes
          send({ t: "offer", drops: 4, bytes: 12, look: { theme: { neutral: ["red;}body{display:none", "#fff"], colors: {} } } });
        }
        if (e.data.t === "next") {
          const hash = (list[e.data.i] as any)?.tree.children[0].hash;
          send({ t: "drop", i: e.data.i, drop: { receipt: list[e.data.i], confirmed: { time: 1, height: 1 }, title: "<img src=x onerror=alert(1)>" }, files: hash ? [[hash, new Blob([e.data.i === 2 ? "Fake" : "Real"])]] : [] });
        }
      });
    }, { app: addressOf(v1.cid), list: [good, wrongTree, wrongFile] });
    const app = await opened;
    await expect(app.getByText("http://evil.localhost:9")).toBeVisible();
    expect((await library(app)).titles).toEqual([]);
    await app.getByRole("button", { name: "Copy 4 drops" }).click();
    await expect(app.getByText("3 drops didn't match and were left out")).toBeVisible();
    const got = await library(app);
    expect(got).toMatchObject({ titles: ["<img src=x onerror=alert(1)>"], confirmed: 0, files: 1 });
    await expect(app.getByRole("heading", { name: "1 drop copied" })).toBeVisible();
  });

  test("can't show the question inside a frame", async ({ page }) => {
    await page.goto(EVIL);
    await page.evaluate((app) => {
      document.body.append(Object.assign(document.createElement("iframe"), { name: "app", width: 800, height: 600 }));
      window.open(`${app}#/move/abc/${encodeURIComponent(location.origin)}`, "app");
    }, addressOf(about().v1.cid));
    await expect(page.frameLocator("iframe").getByRole("heading", { name: "Can't reach your old copy" })).toBeVisible();
  });
});
