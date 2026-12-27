import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeRelease } from "@hashdrop/release";
import * as kubo from "kubo";

const REPO = join(import.meta.dirname, "../../..");
const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });

export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "hashdrop-e2e-"));
  const env = { ...process.env, IPFS_PATH: join(dir, "ipfs") };
  const ipfs = (...args: string[]) => execFileSync(kubo.path(), args, { env, stdio: ["ignore", "pipe", "pipe"] });
  const { privateKey } = JSON.parse(readFileSync(join(REPO, "scripts/release/test/DEVELOPMENT-KEY.json"), "utf8"));
  const release = (version: string, notes: string[], previous?: string) =>
    makeRelease({ repo: REPO, sources: [REPO, REPO], version, notes, previous, date: "2026-12-27", privateKey, out: join(dir, version) });

  const v1 = release("1.0.0", ["First version."]);
  const v2 = release("1.1.0", ["Search looks inside documents.", "Fixed: a drop with an empty folder couldn't be printed."], v1.cid);

  ipfs("init", "--empty-repo");
  const [gateway, api] = [await freePort(), await freePort()];
  ipfs("config", "Addresses.Gateway", `/ip4/127.0.0.1/tcp/${gateway}`);
  ipfs("config", "Addresses.API", `/ip4/127.0.0.1/tcp/${api}`);
  ipfs("config", "--json", "Addresses.Swarm", "[]");
  for (const v of ["1.0.0", "1.1.0"]) ipfs("dag", "import", join(dir, v, `hashdrop-${v}.car`));

  const node: ChildProcess = spawn(kubo.path(), ["daemon", "--offline"], { env, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    node.stdout!.on("data", (d) => String(d).includes("Daemon is ready") && resolve());
    node.stderr!.on("data", (d) => process.env.DEBUG && console.error(String(d)));
    node.on("exit", (c) => reject(new Error(`The IPFS node stopped (${c})`)));
  });
  const site = (v: typeof v1) => ({ cid: v.cid, signed: v.signed, html: join(dir, v.manifest.version, v.manifest.files[0]!.name) });
  writeFileSync(join(dir, "about.json"), JSON.stringify({ port: gateway, v1: site(v1), v2: site(v2) }));
  process.env.HASHDROP_E2E = join(dir, "about.json");
  return () => {
    node.removeAllListeners("exit");
    node.kill();
    rmSync(dir, { recursive: true, force: true });
  };
}
