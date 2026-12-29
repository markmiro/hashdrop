import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Manifest, readManifest } from "@hashdrop/core";
import { expect, test } from "vitest";
import publisher from "../../../releases/publisher.json" with { type: "json" };
import { notesFor, publicKeyOf, reasonsNotTo, sign } from "../make.ts";
import devKey from "./DEVELOPMENT-KEY.json" with { type: "json" };

const key = { privateKey: "11".repeat(32), publicKey: publicKeyOf("11".repeat(32)) };
const ready = { dev: false, version: "1.1.0", notes: ["New"], dirty: false, key, trusted: key.publicKey, developmentKey: devKey.publicKey, tagged: false };
const latest = (version: string) => ({ version }) as Manifest;

test("a real release needs everything in order", () => {
  expect(reasonsNotTo(ready)).toEqual([]);
  expect(reasonsNotTo({ ...ready, latest: latest("1.0.9") })).toEqual([]);
  const refuses = (change: Partial<typeof ready> & { latest?: Manifest }, why: string) => expect(reasonsNotTo({ ...ready, ...change }).join("\n")).toContain(why);
  refuses({ key: undefined as never }, "no release key");
  refuses({ key: devKey }, "development key");
  refuses({ trusted: devKey.publicKey }, "still trusts the development key");
  refuses({ trusted: "ab".repeat(32) }, "isn't the one the app trusts");
  refuses({ dirty: true }, "uncommitted changes");
  refuses({ latest: latest("1.1.0") }, "already released");
  refuses({ latest: latest("1.10.0") }, "already released");
  refuses({ tagged: true }, "git tag");
  refuses({ notes: [] }, "CHANGELOG.md");
  refuses({ version: "1.1" }, "isn't a version");
});
test("a test release only needs a version", () => expect(reasonsNotTo({ ...ready, dev: true, dirty: true, key: devKey, notes: [] })).toEqual([]));

test("notes come from the version's own section", () => {
  const log = "# Changes\n\n## 1.10.0\n\n- Ten\n\n## 1.1.0\n\nWords\n\n- One\n- Two\n\n## 1.0.0\n- Old\n";
  expect(notesFor(log, "1.1.0")).toEqual(["One", "Two"]);
  expect(notesFor(log, "1.0")).toEqual([]);
});

test("the app accepts what the script signs", () => {
  const manifest = JSON.stringify({ version: "1.1.0", date: "2026-12-27", cid: `b${"a".repeat(58)}`, notes: ["New"], files: [] });
  expect(readManifest(sign(manifest, key.privateKey), key.publicKey).version).toBe("1.1.0");
  expect(() => readManifest(sign(manifest, devKey.privateKey), key.publicKey)).toThrow("signature");
});

test("the development key in the app is the one in this folder", () => {
  expect(publisher.developmentKey).toBe(devKey.publicKey);
  expect(publicKeyOf(devKey.privateKey)).toBe(devKey.publicKey);
});

test("a new key is private to this user, and never replaced", () => {
  const HOME = mkdtempSync(join(tmpdir(), "hashdrop-home-"));
  const script = join(import.meta.dirname, "../key.ts");
  const said = execFileSync("node", [script], { env: { ...process.env, HOME }, encoding: "utf8" });
  const file = join(HOME, ".config/hashdrop/release-key.json");
  const made = readFileSync(file, "utf8");
  const { publicKey, privateKey } = JSON.parse(made);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(said).toContain(publicKey);
  expect(said).not.toContain(privateKey);
  expect(spawnSync("node", [script], { env: { ...process.env, HOME } }).status).toBe(1);
  expect(readFileSync(file, "utf8")).toBe(made);
});
