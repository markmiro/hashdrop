import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { bytesToHex, compareVersions, hexToBytes, type Manifest, releaseMessage, sha256, type SignedManifest } from "@hashdrop/core";
import { ed25519 } from "@noble/curves/ed25519.js";
import { zipSync } from "fflate";
import * as kubo from "kubo";

export type Key = { publicKey: string; privateKey: string };
export const publicKeyOf = (privateKey: string) => bytesToHex(ed25519.getPublicKey(hexToBytes(privateKey)));
export const sign = (manifest: string, privateKey: string): SignedManifest => ({
  manifest,
  signature: bytesToHex(ed25519.sign(releaseMessage(manifest), hexToBytes(privateKey))),
});

/** The bullets under `## <version>` in CHANGELOG.md. */
export function notesFor(changelog: string, version: string): string[] {
  const section = changelog.split(/^## /m).find((s) => s.split(/\s/, 1)[0] === version);
  return section?.match(/^- .+$/gm)?.map((l) => l.slice(2).trim()) ?? [];
}

type State = { dev: boolean; version: string; notes: string[]; dirty: boolean; key?: Key | undefined; trusted: string; developmentKey: string; latest?: Manifest | undefined; tagged: boolean };

/** Every reason not to release, so they can be fixed in one go. */
export function reasonsNotTo({ dev, version, notes, dirty, key, trusted, developmentKey, latest, tagged }: State): string[] {
  const no: string[] = [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) no.push(`"${version}" in package.json isn't a version like 1.2.3.`);
  if (dev) return no;
  if (!key) no.push("There is no release key on this computer. Make one with: pnpm release:key");
  else if (key.publicKey === developmentKey) no.push("That is the development key. Its private half is public, so anyone could sign with it. Use --dev for a test release.");
  else if (key.publicKey !== trusted) no.push("Your key isn't the one the app trusts. Put its public half in releases/publisher.json as \"key\", and commit that.");
  if (trusted === developmentKey) no.push("releases/publisher.json still trusts the development key.");
  if (dirty) no.push("There are uncommitted changes, so nobody could build the same thing from a commit.");
  if (latest && compareVersions(version, latest.version) <= 0) no.push(`Version ${latest.version} is already released. Raise the version in package.json.`);
  else if (tagged) no.push(`There is already a git tag v${version}.`);
  if (!notes.length) no.push(`CHANGELOG.md says nothing under "## ${version}". People decide from these notes, so write what changed.`);
  return no;
}

const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) => execFileSync(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });

/** Nothing from this computer's environment may end up in the build. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VITE_|HASHDROP_|TEST_PAGES$|SINGLE$|NODE_ENV$)/.test(k)));

/** The app folder: the multi-file app, and the one-file app next to it. */
export function build(repo: string, version: string, out: string) {
  const app = join(repo, "apps/app");
  const env = { ...cleanEnv(), HASHDROP_VERSION: version };
  const single = `${out}-single`;
  run("pnpm", ["exec", "vite", "build", "--outDir", out, "--emptyOutDir"], app, env);
  run("pnpm", ["exec", "vite", "build", "--outDir", single, "--emptyOutDir"], app, { ...env, SINGLE: "1" });
  cpSync(join(single, "index.html"), join(out, htmlName(version)));
  rmSync(single, { recursive: true });
  return out;
}
export const htmlName = (version: string) => `hashdrop-${version}.html`;

/** The commit as someone else would get it: no ignored files, and dependencies from the lockfile. */
export function freshCopy(repo: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  const tar = `${dir}.tar`;
  run("git", ["archive", "-o", tar, "HEAD"], repo);
  run("tar", ["-xf", tar, "-C", dir], repo);
  rmSync(tar);
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline", "--ignore-scripts", "--filter", "@hashdrop/app..."], dir);
  return dir;
}

/** Work with a throwaway IPFS node that never goes online. */
export function withIpfs<T>(use: (ipfs: (...args: string[]) => Buffer) => T): T {
  const IPFS_PATH = mkdtempSync(join(tmpdir(), "hashdrop-ipfs-"));
  const ipfs = (...args: string[]) => execFileSync(kubo.path(), ["--offline", ...args], { env: { ...process.env, IPFS_PATH }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  try {
    ipfs("init", "--empty-repo");
    return use(ipfs);
  } finally {
    rmSync(IPFS_PATH, { recursive: true, force: true });
  }
}
/** `ipfs add --cid-version=1 -r`, with its defaults written out so a newer ipfs can't change the answer. */
export const ADD = ["add", "--cid-version=1", "--raw-leaves", "--chunker=size-262144", "-r", "-Q"];
export const cidOf = (path: string) => withIpfs((ipfs) => ipfs(...ADD, path).toString().trim());

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])).sort();

function zip(dir: string, top: string) {
  const files = Object.fromEntries(walk(dir).map((f) => [`${top}/${relative(dir, f)}`, new Uint8Array(readFileSync(f))]));
  // A fixed date, so the same files always make the same zip.
  return zipSync(files, { level: 9, mtime: new Date(2020, 0, 1) });
}

export type SiteRelease = { version: string; date: string; cid: string; files: { name: string; size: number; sha256: string; what: string }[] };

/** Build twice, pack, hash and sign into `out`. `sources` are the two folders to build from. */
export function makeRelease(o: { repo: string; sources: [string, string]; version: string; date: string; notes: string[]; previous?: string | undefined; privateKey: string; out: string; log?: (s: string) => void }) {
  const log = o.log ?? (() => {});
  rmSync(o.out, { recursive: true, force: true });
  mkdirSync(o.out, { recursive: true });
  const app = join(o.out, "app");
  const again = join(o.out, "again");
  log("Building it twice");
  build(o.sources[0], o.version, again);
  build(o.sources[1], o.version, app);
  const name = `hashdrop-${o.version}`;
  const car = join(o.out, `${name}.car`);
  const [cid, other] = withIpfs((ipfs) => {
    const first = ipfs(...ADD, app).toString().trim();
    writeFileSync(car, ipfs("dag", "export", "--progress=false", first));
    return [first, ipfs(...ADD, "--only-hash", again).toString().trim()];
  });
  if (cid !== other) throw new Error(`Two builds of the same source came out different:\n  ${cid}\n  ${other}\nCompare ${again} with ${app}. An ignored .env file, or packages that don't match pnpm-lock.yaml, can cause this.`);
  rmSync(again, { recursive: true });
  log(`Both builds have the address ${cid}`);

  cpSync(join(app, htmlName(o.version)), join(o.out, htmlName(o.version)));
  writeFileSync(join(o.out, `${name}.zip`), zip(app, name));
  run("git", ["archive", "--format=tar.gz", `--prefix=${name}-source/`, "-o", join(o.out, `${name}-source.tar.gz`), "HEAD"], o.repo);

  const files = [
    [htmlName(o.version), "The whole app in one file. Open it from your disk; it needs no server."],
    [`${name}.zip`, "The app as a folder, to put on a web server."],
    [`${name}.car`, "The same folder as an IPFS archive, to import into a node."],
    [`${name}-source.tar.gz`, "The source code it was built from."],
  ].map(([n, what]) => {
    const bytes = new Uint8Array(readFileSync(join(o.out, n!)));
    return { name: n!, size: bytes.length, sha256: bytesToHex(sha256(bytes)), what: what! };
  });
  const manifest: Manifest = { version: o.version, date: o.date, cid, notes: o.notes, files: files.map(({ what, ...f }) => f), ...(o.previous && { previous: o.previous }) };
  const signed = sign(JSON.stringify(manifest), o.privateKey);
  const site: SiteRelease = { version: o.version, date: o.date, cid, files };
  return { cid, app, manifest, signed, site };
}
