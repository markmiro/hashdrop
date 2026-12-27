import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sign } from "@hashdrop/release";
import * as kubo from "kubo";
import { encodeAbiParameters, stringToHex } from "viem";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import devKey from "../../../../scripts/release/test/DEVELOPMENT-KEY.json" with { type: "json" };
import { addressOf, gatewaysFor, placeOf } from "./place.ts";
import { askAll, placesToAsk, type Publisher } from "./updates.ts";

const cid = `b${"a".repeat(58)}`;
const notice = (version: string) => sign(JSON.stringify({ version, date: "2026-12-27", cid, notes: [], files: [] }), devKey.privateKey);
const account = "0x00000000000000000000000000000000000000aa";
const nothing: Publisher = { key: devKey.publicKey, developmentKey: devKey.publicKey, github: "", ipns: "", ethereum: { chainId: 8453, publisher: "" } };
const listen = (s: Server) => new Promise<string>((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

describe("where a copy was opened from", () => {
  test.each([
    ["file:///Users/a/hashdrop.html#/", { kind: "file" }, `https://${cid}.ipfs.inbrowser.link/`],
    [`https://${cid}.ipfs.dweb.link/#/`, { kind: "ipfs", cid, gateway: "dweb.link" }, `https://${cid}.ipfs.dweb.link/`],
    [`http://${cid}.ipfs.localhost:8080/`, { kind: "ipfs", cid, gateway: "localhost:8080" }, `http://${cid}.ipfs.localhost:8080/`],
    ["https://hashdrop-example.ipns.dweb.link/", { kind: "ipns", gateway: "dweb.link" }, `https://${cid}.ipfs.dweb.link/`],
    [`https://ipfs.io/ipfs/${cid}/index.html`, { kind: "shared", cid, gateway: "ipfs.io" }, `https://${cid}.ipfs.inbrowser.link/`],
    ["https://ipfs.io/ipns/example.com/", { kind: "shared", gateway: "ipfs.io" }, `https://${cid}.ipfs.inbrowser.link/`],
    [`http://127.0.0.1:8080/ipfs/${cid}/`, { kind: "shared", cid, gateway: "127.0.0.1:8080" }, `http://${cid}.ipfs.localhost:8080/`],
    ["https://example.com/hashdrop/", { kind: "web", host: "example.com" }, `https://${cid}.ipfs.inbrowser.link/`],
  ])("%s", (url, place, address) => {
    expect(placeOf(url)).toEqual(place);
    expect(addressOf(cid, placeOf(url))).toBe(address);
  });
  test("the gateway in use is asked first", () => {
    expect(gatewaysFor(placeOf(`http://${cid}.ipfs.localhost:8080/`), ["https://ipfs.io/ipfs/"])).toEqual(["http://localhost:8080/ipfs/", "https://ipfs.io/ipfs/"]);
    expect(gatewaysFor({ kind: "file" }, ["https://ipfs.io/ipfs/"])).toEqual(["https://ipfs.io/ipfs/"]);
  });
});

test("places that aren't set up are listed, not asked", async () => {
  const places = placesToAsk(nothing, ["https://nowhere.invalid/ipfs/"]);
  expect(places.map((p) => [p.name, p.load.length])).toEqual([["Base", 0], ["IPFS", 0], ["GitHub", 0]]);
  expect(await askAll(places, nothing.key)).toEqual({ signed: undefined, answers: {} });
});

describe("Releases.sol, GitHub and IPNS", () => {
  const dir = mkdtempSync(join(tmpdir(), "hashdrop-ipns-"));
  const env = { ...process.env, IPFS_PATH: dir };
  const ipfs = (...args: string[]) => execFileSync(kubo.path(), args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  let node: ChildProcess, chain: Server, web: Server, rpc: string, site: string, gateway = "", name = "";
  let onChain: string, onWeb: { status: number; body: string };

  beforeAll(async () => {
    chain = createServer(async (req, res) => {
      let body = "";
      for await (const c of req) body += c;
      const { id, params } = JSON.parse(body);
      // latest(address), with the publisher we asked for
      const right = params[0].data.endsWith(account.slice(2));
      res.setHeader("content-type", "application/json").end(JSON.stringify({ jsonrpc: "2.0", id, result: encodeAbiParameters([{ type: "bytes" }], [right && onChain ? stringToHex(onChain) : "0x"]) }));
    });
    web = createServer((_, res) => { res.statusCode = onWeb.status; res.end(onWeb.body); });
    [rpc, site] = await Promise.all([listen(chain), listen(web)]);
    ipfs("init", "--empty-repo");
    for (const [k, v] of [["Gateway", '"/ip4/127.0.0.1/tcp/0"'], ["API", '"/ip4/127.0.0.1/tcp/0"'], ["Swarm", "[]"]]) ipfs("config", "--json", `Addresses.${k}`, v!);
    writeFileSync(join(dir, "latest.json"), JSON.stringify(notice("1.2.0")));
    const file = ipfs("--offline", "add", "--cid-version=1", "-Q", join(dir, "latest.json"));
    name = /k51\w+/.exec(ipfs("--offline", "name", "publish", "--allow-offline", `/ipfs/${file}`))![0];
    node = spawn(kubo.path(), ["daemon", "--offline"], { env });
    await new Promise<void>((ok) => node.stdout!.on("data", (d) => { gateway = /Gateway server listening on \/ip4\/127\.0\.0\.1\/tcp\/(\d+)/.exec(d)?.[1] ?? gateway; if (String(d).includes("Daemon is ready")) ok(); }));
  }, 30_000);
  afterAll(async () => {
    chain.close(); web.close();
    // It writes to the folder until it has really stopped.
    await new Promise((ok) => { node.once("exit", ok); node.kill(); });
    rmSync(dir, { recursive: true, force: true });
  });

  const ask = () => askAll(placesToAsk({ ...nothing, github: site, ipns: name, ethereum: { chainId: 8453, publisher: account } }, ["http://127.0.0.1:9/ipfs/", `http://127.0.0.1:${gateway}/ipfs/`], { name: "Base", rpcs: ["http://127.0.0.1:9/", rpc], releases: account }), nothing.key);

  test("the newest signed notice wins, wherever it is", async () => {
    onChain = JSON.stringify(notice("1.1.0"));
    onWeb = { status: 200, body: JSON.stringify(notice("1.10.0")) };
    const { signed, answers } = await ask();
    expect(answers).toEqual({ Base: { version: "1.1.0" }, IPFS: { version: "1.2.0" }, GitHub: { version: "1.10.0" } });
    expect(JSON.parse(signed!.manifest).version).toBe("1.10.0");
  });
  test("says what was wrong with each", async () => {
    onChain = "";
    onWeb = { status: 404, body: "" };
    expect((await ask()).answers).toMatchObject({ Base: { error: "No release there yet" }, GitHub: { error: "No release there yet" }, IPFS: { version: "1.2.0" } });
    onChain = "{}";
    onWeb = { status: 200, body: "<html>" };
    expect((await ask()).answers).toMatchObject({ Base: { error: "Not a release notice" }, GitHub: { error: "Not a release notice" } });
    onWeb = { status: 500, body: "" };
    expect((await ask()).answers.GitHub).toEqual({ error: "Didn't answer" });
  });
});
