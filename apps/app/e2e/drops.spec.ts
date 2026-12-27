/** What people do with drops, start to finish. Offline: the timestamp servers are unreachable here. */
import { expect, type Page, test } from "./base.ts";

test.beforeEach(async ({ context }) => {
  await context.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});
const file = (name: string, text: string, mimeType = "text/plain") => ({ name, mimeType, buffer: Buffer.from(text) });
const clipboard = (p: Page) => p.evaluate(() => navigator.clipboard.readText());

async function write(page: Page, text: string, level?: "Timed" | "Public") {
  await page.goto("#/");
  await page.getByLabel("Text", { exact: true }).fill(text);
  if (level) await page.getByRole("radio", { name: level }).check({ force: true });
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page).toHaveURL(/#\/drop\/[0-9a-f]{64}$/);
}
async function copyLink(page: Page, what: "Fingerprint" | "Everything" | "Locked") {
  await page.getByRole("radio", { name: what }).check({ force: true });
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  return clipboard(page);
}

test("write a note, reload, and it's still there", async ({ page }) => {
  await write(page, "The reading was 14.2 at ten past nine.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The reading was 14.2 at ten past nine.");
  await page.reload();
  await expect(page.getByLabel("Note.txt").locator("pre")).toHaveText("The reading was 14.2 at ten past nine.");
  await expect(page.getByText("Only this browser has it")).toBeVisible();
});

test("an empty drop says what's missing and puts the cursor there", async ({ page }) => {
  await page.goto("#/");
  await page.getByRole("button", { name: /Make the drop/ }).click();
  await expect(page.getByRole("alert")).toHaveText("Write something or add a file first.");
  await expect(page.getByLabel("Text", { exact: true })).toBeFocused();
});

test("share only the fingerprint: nothing of the text is in the link", async ({ page, browser }) => {
  await write(page, "The vote was 7 to 2.");
  const link = await copyLink(page, "Fingerprint");
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Private drop");
  expect(await other.locator("main").innerText()).not.toContain("vote");
});

test("share everything, and someone else can read and keep it", async ({ page, browser }) => {
  await write(page, "The vote was 7 to 2.");
  const link = await copyLink(page, "Everything");
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other.locator("pre")).toHaveText("The vote was 7 to 2.");
  await expect(other.getByText("The documents match the fingerprint.")).toBeVisible();
  await other.getByRole("button", { name: "Keep" }).click();
  await other.goto(link.replace(/#.*/, "#/drops"));
  await expect(other.getByText(/Someone else's/)).toBeVisible();
});

test("a changed link never passes as the real thing", async ({ page, browser }) => {
  await write(page, "The vote was 7 to 2, and nobody abstained.");
  const link = await copyLink(page, "Everything");
  const start = link.indexOf("#/d/") + 4;
  const other = await (await browser.newContext()).newPage();
  for (let k = 1; k < 24; k++) {
    const at = start + Math.floor(((link.length - start) * k) / 24);
    await other.goto("about:blank");
    await other.goto(`${link.slice(0, at)}${link[at] === "A" ? "B" : "A"}${link.slice(at + 1)}`);
    await other.locator("main h1, main p").first().waitFor();
    await other.waitForTimeout(60);
    const seen = await other.locator("main").innerText();
    // Either it says something is wrong, or the text is untouched because the change hit packing, not contents.
    expect(/doesn't match|can't be opened|not included, or damaged/.test(seen) || seen.includes("The vote was 7 to 2, and nobody abstained."), `character ${at}: ${seen}`).toBe(true);
  }
});

test("folders: show one document and hide the rest", async ({ page, browser }, info) => {
  await page.goto("#/");
  await page.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles([file("a.txt", "shown"), file("salary.txt", "secret")]);
  await page.getByRole("button", { name: /Make the drop/ }).click();
  await page.getByRole("radio", { name: "Choose" }).check({ force: true });
  await page.getByRole("checkbox", { name: /a\.txt/ }).check();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as a file" }).click()]);
  const path = info.outputPath("shared.zip");
  await download.saveAs(path);
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url().replace(/#.*/, "#/check"));
  await other.locator("input[type=file]").setInputFiles(path);
  await expect(other.locator("pre")).toHaveText("shown");
  await expect(other.getByText("Not shown")).toBeVisible();
  expect(await other.locator("main").innerText()).not.toMatch(/salary|secret/);
});

test("back up, lose everything, restore", async ({ page, browser }, info) => {
  await write(page, "Keep me.");
  await write(page, "Me too.");
  await page.goto("#/drops");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Back up all/ }).click()]);
  const path = info.outputPath("backup.zip");
  await download.saveAs(path);
  const fresh = await (await browser.newContext()).newPage();
  await fresh.goto(page.url().replace(/#.*/, "#/check"));
  await fresh.locator("input[type=file]").setInputFiles(path);
  await expect(fresh).toHaveURL(/#\/drops$/);
  await expect(fresh.getByRole("link", { name: /Keep me|Me too/ })).toHaveCount(2);
});

test("find a document in your drops, and notice a changed one", async ({ page }) => {
  await write(page, "Exactly this.");
  await page.goto("#/check");
  await page.locator("input[type=file]").setInputFiles([file("renamed.txt", "Exactly this."), file("changed.txt", "Exactly this!")]);
  await expect(page.getByText("Exactly the same as")).toBeVisible();
  await expect(page.getByText("Not in any drop on this device")).toBeVisible();
});

test("a timed drop stays locked for whoever gets the link", async ({ page, browser }) => {
  await write(page, "My bid is 40.", "Timed");
  const link = await copyLink(page, "Locked");
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other.getByText(/^Opens .* Keep this link/)).toBeVisible();
  expect(await other.locator("main").innerText()).not.toContain("bid");
});

test("a new version carries the old one's fingerprint", async ({ page }) => {
  await write(page, "First draft");
  const first = page.url();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Make a new version" }).click();
  await page.getByLabel(/^Text of/).fill("Second draft");
  await page.getByRole("button", { name: /Make the drop/ }).click();
  await expect(page.getByRole("link", { name: /Previous version/ })).toBeVisible();
  await page.goto(first);
  await expect(page.getByText(/came after this drop/)).toBeVisible();
});

test("menus and dialogs are solid and close with Escape", async ({ page }) => {
  await write(page, "Solid");
  for (const look of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: look });
    await page.getByRole("button", { name: "More", exact: true }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
  await page.goto("#/");
  await page.getByRole("button", { name: "Add a drop" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Add a drop" })).toBeFocused();
});

test("remove and undo", async ({ page }) => {
  await write(page, "Oops");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove from this device" }).click();
  await expect(page.getByText("No drops yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: /Oops/ })).toBeVisible();
});

test("the file on disk works with no server", async ({ page }) => {
  test.skip(!process.env.SINGLE_FILE, "Set SINGLE_FILE to the built HTML file");
  await page.goto(`file://${process.env.SINGLE_FILE}`);
  await page.getByLabel("Text", { exact: true }).fill("From a file");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.reload();
  await expect(page.locator("pre")).toHaveText("From a file");
});
