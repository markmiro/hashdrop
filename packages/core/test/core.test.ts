import { ed25519 } from "@noble/curves/ed25519.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { zipSync } from "fflate";
import { describe, expect, test, vi } from "vitest";
import { createDrop, createPrediction, sealedSize, shareable, openTimed, predictionRoot, openPrediction } from "../src/drop.ts";
import { checkContents, findDocument } from "../src/check.ts";
import { bytesToHex, fromBase64, hexToBytes, randomBytes, sha256, toBase64, utf8ToBytes } from "../src/bytes.ts";
import { bitcoinHeights, checkBitcoin, parseOts, stamp, upgrade, writeOts } from "../src/ots.ts";
import { packLink, packZip, unpackLink, unpackZip, type Files } from "../src/pack.ts";
import { parseReceipt } from "../src/receipt.ts";
import { compareVersions, findRelease, readManifest, releaseMessage } from "../src/release.ts";
import { lockedUntil, roundAfter, roundOpensAt } from "../src/time.ts";
import { buildTree, type Entry, nodeHash, redact, rootOf } from "../src/tree.ts";

const live = process.env.LIVE ? test : test.skip;
const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));

const files: Files = new Map();
const file = (name: string, text: string): Entry => {
  const bytes = utf8ToBytes(text);
  const hash = bytesToHex(sha256(bytes));
  files.set(hash, bytes);
  return { t: "file", name, type: "text/plain", size: bytes.length, hash };
};
const entries: Entry[] = [
  file("findings.txt", "The bug is in the parser."),
  { t: "folder", name: "Appendix", children: [file("a.txt", "Steps"), { t: "folder", name: "Raw", children: [file("log.txt", "0x41414141")] }] },
  { t: "drop", name: "Earlier draft", root: "ab".repeat(32) },
];

describe("fingerprints", () => {
  test("a fixed example, so other implementations can check themselves", () => {
    const tree = buildTree("00".repeat(32), { t: "folder", name: "Example", children: [file("yes.txt", "Yes")] });
    expect(rootOf(tree)).toMatchInlineSnapshot(`"594ddb367e0ca9aa055551b877931b4cff1e1e9f15f32ed0c5f256a2fc4764a5"`);
  });
  test("depend on every field and on order", () => {
    const root = (e: Entry[], title = "T") => rootOf(buildTree("11".repeat(32), { t: "folder", name: title, children: e }));
    const base = root(entries);
    expect(root(entries, "U")).not.toBe(base);
    expect(root([...entries].reverse())).not.toBe(base);
    expect(root([file("findings2.txt", "The bug is in the parser."), ...entries.slice(1)])).not.toBe(base);
  });
  test("moving a byte from one field to the next changes the hash", () => {
    const n = (name: string, type: string) => rootOf({ t: "file", salt: "00".repeat(32), name, type, size: 1, hash: "00".repeat(32) });
    expect(n("ab", "c")).not.toBe(n("a", "bc"));
  });
  test("the same document in two drops looks unrelated", async () => {
    const a = await createDrop({ title: "T", level: "private", entries, files });
    const b = await createDrop({ title: "T", level: "private", entries, files });
    expect(a.root).not.toBe(b.root);
  });
  test("refuses absurd nesting instead of crashing", () => {
    let e: Entry = file("x", "x");
    for (let i = 0; i < 100; i++) e = { t: "folder", name: "d", children: [e] };
    expect(() => buildTree("00".repeat(32), e)).toThrow("nested too deeply");
  });
});

describe("showing part of a drop", () => {
  test("one nested document checks out and the rest stays unnamed", async () => {
    const receipt = await createDrop({ title: "Report", level: "private", entries, files });
    const some = shareable({ receipt, files }, { what: "some", paths: new Set(["1/1/0"]) });
    expect(checkContents(some.receipt, some.files)).toEqual({ status: "match", hidden: 3, missing: [] });
    const json = JSON.stringify(some.receipt) + [...some.files.values()].map((b) => new TextDecoder().decode(b));
    expect(json).toContain("log.txt");
    for (const leak of ["findings.txt", "a.txt", "Earlier draft", receipt.secret!]) expect(json).not.toContain(leak);
  });
  test("showing nothing hides everything; showing the root shows all", () => {
    const tree = buildTree("22".repeat(32), { t: "folder", name: "T", children: entries });
    expect(redact(tree, new Set())).toEqual({ t: "hidden", hash: rootOf(tree) });
    expect(redact(tree, new Set([""]))).toEqual(tree);
  });
  test("proof only says nothing about the contents, and no share carries the secret", async () => {
    const receipt = await createDrop({ title: "Report", level: "private", entries, files });
    const proof = shareable({ receipt, files }, { what: "proof" });
    expect(Object.keys(proof.receipt).sort()).toEqual(["createdAt", "hashdrop", "level", "proofs", "root"]);
    expect(shareable({ receipt, files }, { what: "all" }).receipt.secret).toBeUndefined();
  });
});

describe("drop files and links", () => {
  test("survive a round trip", async () => {
    const receipt = await createDrop({ title: "Report / 2026: \"draft\"", level: "public", entries, files });
    const all = shareable({ receipt, files }, { what: "all" });
    for (const back of [unpackZip(packZip(all)), unpackLink(packLink(all))]) {
      expect(back.receipt).toEqual(all.receipt);
      expect(checkContents(back.receipt, back.files)).toEqual({ status: "match", hidden: 0, missing: [] });
    }
  });
  test("an edited document, or an edited list, is caught", async () => {
    const receipt = await createDrop({ title: "T", level: "public", entries: [file("a.txt", "one")], files });
    const pkg = shareable({ receipt, files }, { what: "all" });
    const edited: Files = new Map([[bytesToHex(sha256(utf8ToBytes("two"))), utf8ToBytes("two")]]);
    expect(checkContents(pkg.receipt, edited)).toMatchObject({ missing: ["0"] });
    const renamed = structuredClone(pkg.receipt);
    (renamed.tree as any).children[0].name = "b.txt";
    expect(checkContents(renamed, pkg.files)).toEqual({ status: "mismatch" });
  });
  test("two files with the same name both survive in the zip", async () => {
    const e = [file("a.txt", "1"), file("A.txt", "2"), file("../../a.txt", "3")];
    const receipt = await createDrop({ title: "..", level: "public", entries: e, files });
    const back = unpackZip(packZip({ receipt, files }));
    expect(checkContents(back.receipt, back.files)).toMatchObject({ missing: [] });
  });
  test("the separate Python checker agrees", async () => {
    const receipt = await createDrop({ title: "Report", level: "private", entries, files });
    const check = (pkg: Parameters<typeof packZip>[0]) => {
      const path = `${mkdtempSync(`${tmpdir()}/hashdrop-`)}/x.zip`;
      writeFileSync(path, packZip(pkg));
      return execFileSync("python3", [new URL("../../../tools/check-drop.py", import.meta.url).pathname, path], { encoding: "utf8" });
    };
    expect(check(shareable({ receipt, files }, { what: "all" }))).toContain(`${receipt.root}\nThe documents match`);
    expect(check(shareable({ receipt, files }, { what: "some", paths: new Set(["1/0"]) }))).toContain(`${receipt.root}\nThe documents match`);
    const renamed = structuredClone(receipt);
    (renamed.tree as any).name = "Other";
    expect(() => check({ receipt: renamed, files })).toThrow();
  });
  test("junk gives a readable error", () => {
    expect(() => unpackLink("%%%")).toThrow("damaged");
    expect(() => unpackLink("aGVsbG8")).toThrow("isn't a HashDrop drop");
    expect(() => unpackZip(zipSync({ "x.txt": utf8ToBytes("x") }))).toThrow("isn't a HashDrop drop");
    expect(() => parseReceipt({ hashdrop: 2 })).toThrow("newer version");
    expect(() => parseReceipt({ hashdrop: 1, root: "x", level: "public", createdAt: "2026-01-01", proofs: [] })).toThrow("fingerprint");
  });
  test("finds which document a file is", async () => {
    const receipt = await createDrop({ title: "T", level: "private", entries, files });
    expect(findDocument(receipt, bytesToHex(sha256(utf8ToBytes("Steps"))))).toMatchObject([{ path: "1/0" }]);
  });
});

describe("Bitcoin timestamps", () => {
  test("reads and rewrites the standard client's files byte for byte", () => {
    for (const n of ["hello-world.txt", "incomplete.txt", "two-calendars.txt"]) {
      const ots = fixture(`${n}.ots`);
      expect(bytesToHex(parseOts(ots).msg)).toBe(bytesToHex(sha256(fixture(n))));
      expect(bytesToHex(writeOts(parseOts(ots)))).toBe(bytesToHex(ots));
    }
    expect(bitcoinHeights(fixture("hello-world.txt.ots"))).toEqual([358391]);
  });
  test("rejects a proof for another drop, a cut one, and one that lies about the block", async () => {
    const ots = fixture("hello-world.txt.ots");
    const root = sha256(fixture("hello-world.txt"));
    expect(await checkBitcoin(ots, sha256(root))).toMatchObject({ status: "failed" });
    expect(await checkBitcoin(ots.subarray(0, 200), root)).toMatchObject({ status: "failed" });
    vi.stubGlobal("fetch", async (u: string) => new Response(u.includes("block-height") ? "00".repeat(32) : JSON.stringify({ merkle_root: "11".repeat(32), timestamp: 1 })));
    expect(await checkBitcoin(ots, root)).toMatchObject({ status: "failed" });
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    expect(await checkBitcoin(ots, root)).toEqual({ status: "unreachable" });
    vi.unstubAllGlobals();
  });
  test("random junk never hangs or crashes the reader", () => {
    const ots = fixture("two-calendars.txt.ots");
    for (let i = 0; i < 2000; i++) {
      const bad = ots.slice();
      bad[65 + (i % (bad.length - 65))] = i % 256;
      try { parseOts(bad); } catch (e) { expect((e as Error).message).toBeTruthy(); }
    }
  });
  live("confirms a real 2015 timestamp against two explorers", async () => {
    const r = await checkBitcoin(fixture("hello-world.txt.ots"), sha256(fixture("hello-world.txt")));
    expect(r).toMatchObject({ status: "confirmed", height: 358391 });
    expect(r.status === "confirmed" && r.time.toISOString().slice(0, 10)).toBe("2015-05-28");
  });
  live("finishes a real pending proof", async () => {
    const done = await upgrade(fixture("incomplete.txt.ots"));
    expect(bitcoinHeights(done)).toHaveLength(1);
    expect(await checkBitcoin(done, sha256(fixture("incomplete.txt")))).toMatchObject({ status: "confirmed" });
  });
  live("stamps something new", async () => {
    const root = randomBytes(32);
    const ots = await stamp(root);
    expect(await checkBitcoin(ots, root)).toEqual({ status: "waiting" });
  });
});

describe("time locks", () => {
  test("rounds and times agree", () => {
    const when = new Date("2027-03-01T09:00:00Z");
    const r = roundAfter(when);
    expect(roundOpensAt(r).getTime()).toBeGreaterThanOrEqual(when.getTime());
    expect(roundOpensAt(r - 1).getTime()).toBeLessThan(when.getTime());
  });
  test("a future drop can't be opened early", async () => {
    const receipt = await createDrop({ title: "T", level: "timed", entries, files, opensAt: new Date(Date.now() + 86_400_000) });
    const sealed = shareable({ receipt, files }, { what: "proof" }).receipt;
    expect(sealed.tree).toBeUndefined();
    await expect(openTimed(sealed)).rejects.toThrow("too early");
  });
  live("a past one opens, with everything inside", async () => {
    const receipt = await createDrop({ title: "T", level: "timed", entries, files, opensAt: new Date(Date.now() - 60_000) });
    const opened = await openTimed(shareable({ receipt, files }, { what: "proof" }).receipt);
    expect(checkContents(opened.receipt, opened.files)).toEqual({ status: "match", hidden: 0, missing: [] });
  });
  live("predictions open, but not under someone else's name", async () => {
    const [me, thief] = ["0x" + "a1".repeat(20), "0x" + "b2".repeat(20)];
    const p = await createPrediction(me, "Rain on Tuesday 🌧", new Date(Date.now() - 60_000));
    expect((await openPrediction(me, p.root, p.sealed)).text).toBe("Rain on Tuesday 🌧");
    await expect(openPrediction(thief, p.root, p.sealed)).rejects.toThrow("doesn't match");
  });
  test("the size estimate is exact, quotes and emoji included", async () => {
    for (const text of ["", "Rain", '"\n\\\u0001', "👨‍👩‍👧‍👦".repeat(9)])
      expect((await createPrediction("0x" + "11".repeat(20), text, new Date(Date.now() + 1e7))).sealed.length).toBe(sealedSize(text));
    await expect(createPrediction("0x" + "11".repeat(20), '"'.repeat(1100), new Date())).rejects.toThrow("too long");
  });
  test("lengths that land on a full base64 line still decode", async () => {
    const { lock } = await import("../src/lock.ts");
    for (let n = 0; n < 48; n++) expect(lockedUntil(await lock(1000, new Uint8Array(n))).round).toBe(1000);
  }, 60_000);
});

describe("releases", () => {
  const key = randomBytes(32);
  const pub = bytesToHex(ed25519.getPublicKey(key));
  const signed = (version: string, k = key) => {
    const manifest = JSON.stringify({ version, date: "2026-12-27", cid: "b" + "a".repeat(58), notes: [], files: [] });
    return { manifest, signature: bytesToHex(ed25519.sign(releaseMessage(manifest), k)) };
  };
  test("picks the newest signed notice and ignores forgeries and silence", async () => {
    const r = await findRelease(
      [
        { name: "a", load: async () => signed("1.9.0") },
        { name: "b", load: async () => signed("1.10.0") },
        { name: "forged", load: async () => signed("9.0.0", randomBytes(32)) },
        { name: "down", load: async () => { throw new Error("offline"); } },
      ],
      pub,
    );
    expect(r.latest?.version).toBe("1.10.0");
    expect(r.sources.map((s) => s.error)).toEqual([undefined, undefined, "The signature is wrong", "offline"]);
  });
  test("one changed character breaks the signature", () => {
    const s = signed("1.0.0");
    expect(() => readManifest({ ...s, manifest: s.manifest.replace("1.0.0", "1.0.1") }, pub)).toThrow("signature");
  });
  test("1.10 is newer than 1.9", () => expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0));
});

test("prediction root matches the contract's example", () => {
  const root = predictionRoot({ author: "11".repeat(20), salt: "22".repeat(32), text: "Rain on Tuesday" });
  expect(root).toMatchInlineSnapshot(`"60cf5ad92246290575963aa2bcacd9fe6852a9b6c7c87a160963d25b37fec60c"`);
});
test("base64 handles big input", () => expect(fromBase64(toBase64(new Uint8Array(200_000).fill(255))).length).toBe(200_000));
