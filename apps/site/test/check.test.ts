import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build, document, type Node, root, rootOf, tree } from "../src/lib/example.ts";

const script = new URL("../public/check.py", import.meta.url).pathname;
function run(receipt: object, files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "hashdrop-"));
  mkdirSync(join(dir, "files"));
  writeFileSync(join(dir, "receipt.json"), JSON.stringify(receipt));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "files", name), text);
  const { status, stdout } = spawnSync("python3", [script, dir], { encoding: "utf8" });
  return { status, stdout };
}

test("check.py from the docs accepts a good drop", () => {
  const { status, stdout } = run({ root, tree }, { [document.name]: document.text });
  assert.equal(status, 0);
  assert.match(stdout, /They match\./);
});
test("and one with hidden, nested and non-ASCII parts", () => {
  const all = build({ name: "Déménagement 📦", children: [{ name: "a.txt", text: "a" }, { name: "Lease", root }, { name: "b", children: [{ name: "c.txt", text: "é" }] }] });
  assert(all.t === "folder");
  const shown: Node = { ...all, children: [{ t: "hidden", hash: rootOf(all.children[0]!) }, ...all.children.slice(1)] };
  const { status, stdout } = run({ root: rootOf(all), tree: shown }, { "c.txt": "é" });
  assert.equal(status, 0, stdout);
  assert.match(stdout, /\(hidden\)/);
});
test("it catches a changed document", () => {
  const { status, stdout } = run({ root, tree }, { [document.name]: document.text.replace("4", "5") });
  assert.equal(status, 1);
  assert.match(stdout, /MISSING OR CHANGED/);
});
test("and a changed receipt", () => {
  const { status, stdout } = run({ root, tree: { ...tree, name: "Another title" } }, { [document.name]: document.text });
  assert.equal(status, 1);
  assert.match(stdout, /DON'T MATCH/);
});
