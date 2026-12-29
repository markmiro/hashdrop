import { cpSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { about, expect, library, offline, test, writeDrop } from "./updates.fixtures.ts";

/** The one-file app opened from disk, closing the browser in between. What each browser does here is up to the browser. */
test("from a file on disk, a drop is still there after a reload and after quitting the browser @every", async ({ playwright, browserName }, info) => {
  const { v1, v2 } = about();
  const start = async () => {
    const context = await playwright[browserName].launchPersistentContext(info.outputPath("profile"));
    await offline(context, { github: v2.signed, asked: [] });
    return { context, page: await context.newPage() };
  };
  mkdirSync(info.outputPath("elsewhere"), { recursive: true });
  const [file, other, newer] = [info.outputPath("hashdrop.html"), info.outputPath("elsewhere/hashdrop.html"), info.outputPath("hashdrop-1.1.0.html")];
  cpSync(v1.html, file);
  cpSync(v1.html, other);
  cpSync(v2.html, newer);
  const url = pathToFileURL(file).href;

  let { context, page } = await start();
  await page.goto(url);
  await writeDrop(page, "Lease", "Signed on Tuesday");
  await page.reload();
  await expect(page.getByText("Signed on Tuesday")).toBeVisible();
  await expect(page.getByText("Nothing is being saved")).toBeHidden();
  await context.close();

  ({ context, page } = await start());
  await page.goto(`${url}#/drops`);
  await expect(page.getByRole("link", { name: /Lease/ })).toBeVisible();

  // Files on disk share one storage: the new version finds the drops, and so could any other page opened from disk.
  // The Updates page and docs/releasing.md say so. If a browser changes this, change them too.
  const sees = async (path: string) => {
    await page.goto(`${pathToFileURL(path).href}#/check`);
    await expect(page.getByRole("heading", { name: "Check a drop" })).toBeVisible();
    await page.waitForTimeout(300);
    return (await library(page)).titles.length > 0;
  };
  expect(await sees(newer)).toBe(true);
  expect(await sees(other)).toBe(true);

  await page.goto(`${url}#/updates`);
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByRole("heading", { name: "Version 1.1.0" })).toBeVisible();
  await expect(page.getByText("The new file normally finds your drops by itself")).toBeVisible();
  await context.close();
});
