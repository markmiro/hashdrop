/** Opens every state on the test pages, on a phone and a desktop, light and dark, and looks for what's broken. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const SHOTS = process.env.SHOTS;
/** The states are read from the page itself, so a new one is covered as soon as it's added. */
const GROUPS = ["controls", "marks", "new", "tree", "preview", "verdict", "drop", "drops", "check", "reader", "predictions", "paper", "settings", "updates"];

for (const group of GROUPS)
  for (const [size, width] of [["phone", 360], ["desktop", 1280]] as const)
    for (const look of ["light", "dark"] as const)
      test(`${group}, ${size}, ${look}`, async ({ page }) => {
              await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme: look, reducedMotion: "reduce" });
        await page.goto(`#/test/${group}`);
        const here = await page.locator("nav a[aria-current=page]").getAttribute("href");
        test.skip(here !== `#/test/${group}`, "Not built yet");
        const states = await page.locator("select option").allTextContents();
        const found: string[] = [];
        let now = "";
        page.on("pageerror", (e) => found.push(`${now}: threw ${e.message}`));
        page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text()) && found.push(`${now}: ${m.text().slice(0, 200)}`));
        for (now of states) {
          await page.goto("about:blank");
          await page.goto(`#/bare/${group}/${encodeURIComponent(now)}`);
          await page.locator("main[data-ready]").waitFor();
          await page.waitForTimeout(250);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${group}-${now.replace(/\W+/g, "_")}-${size}-${look}.png` });
          found.push(...(await page.evaluate(broken)).map((s) => `${now}: ${s}`));
          await page.evaluate(axe);
          const a11y = await page.evaluate(async () => {
            const run = (window as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; nodes: { target: string[]; html: string; failureSummary: string }[] }[] }> } }).axe.run;
            const r = await run({ rules: { region: { enabled: false }, "page-has-heading-one": { enabled: false }, "heading-order": { enabled: false }, "landmark-one-main": { enabled: false } }, resultTypes: ["violations"] });
            return r.violations.map((v) => `${v.id} ×${v.nodes.length}: ${v.nodes[0]!.html.slice(0, 160)} ${v.id === "color-contrast" ? v.nodes[0]!.failureSummary.match(/contrast of [\d.]+[^)]*\)/)?.[0] : ""}`);
          });
          found.push(...a11y.map((s) => `${now}: ${s}`));
        }
        expect([...new Set(found)]).toEqual([]);
      });

/** Runs in the page. Things that stick out, get cut off without a sign, or read as a mistake. */
function broken(): string[] {
  const out: string[] = [];
  const say = (e: Element) => `<${e.tagName.toLowerCase()}> “${(e.textContent ?? "").trim().slice(0, 50)}”`;
  const doc = document.scrollingElement!;
  if (doc.scrollWidth > innerWidth) out.push(`the page scrolls sideways, ${doc.scrollWidth} in ${innerWidth}`);
  for (const e of document.querySelectorAll<HTMLElement>("main *")) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest(".sr-only, [hidden], svg")) continue;
    const s = getComputedStyle(e);
    if (r.right > innerWidth + 1 && !scrolls(e)) out.push(`sticks out on the right: ${say(e)}`);
    if (e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && s.overflowX === "hidden" && s.textOverflow !== "ellipsis") out.push(`text is cut off: ${say(e)}`);
    if (/^(BUTTON|A|SELECT)$/.test(e.tagName) && !e.closest("[data-huet-configurator]") && s.display !== "inline" && getComputedStyle(e, "::after").position !== "absolute" && r.height < 28 && matchMedia("(max-width: 500px)").matches) out.push(`hard to tap, ${Math.round(r.height)}px: ${say(e)}`);
  }
  if (/\b(NaN|undefined|Infinity|Invalid Date|\[object)\b/.test(document.querySelector("main")!.innerText)) out.push("shows a programming word");
  function scrolls(e: Element) { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) return true; return false; }
  return out;
}

// An element that fades its colors starts from the wrong one, because Huet sets them after the element appears.
for (const look of ["light", "dark"] as const)
  test(`No color fades in while a page loads, ${look}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: look });
    await page.addInitScript(() => {
      const w = window as unknown as { faded: string[] };
      w.faded = [];
      addEventListener("transitionrun", (e) => /color/.test(e.propertyName) && w.faded.push(`${e.propertyName} on ${(e.target as Element).outerHTML.slice(0, 120)}`), true);
    });
    const found: string[] = [];
    for (const route of ["", "predict", "drops", "check", "settings", "updates"])
      for (const visit of ["first", "again"]) {
        await page.goto("about:blank");
        await page.goto(`#/${route}`);
        await page.locator("main h1, main h2").first().waitFor();
        await page.waitForTimeout(300);
        found.push(...(await page.evaluate(() => (window as unknown as { faded: string[] }).faded)).map((s) => `#/${route}, ${visit} visit: ${s}`));
      }
    expect(found).toEqual([]);
  });
