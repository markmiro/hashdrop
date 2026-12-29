/** `pnpm release`: build, pack and sign a release. It publishes nothing. See docs/releasing.md. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { type Manifest, readManifest } from "@hashdrop/core";
import { deployments } from "@hashdrop/contracts";
import { cidOf, freshCopy, type Key, makeRelease, notesFor, publicKeyOf, reasonsNotTo } from "./make.ts";
import { DEV_KEY_PATH, KEY_PATH, REPO } from "./paths.ts";

const dev = process.argv.includes("--dev");
const at = (...p: string[]) => join(REPO, ...p);
const json = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined);
const save = (path: string, x: unknown) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(x, null, 2)}\n`); };
const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();
const stop = (lines: string[]): never => { console.error(`Not released:\n${lines.map((l) => `  - ${l}`).join("\n")}`); process.exit(1); };

const { version } = json(at("package.json"));
const publisher = json(at("releases/publisher.json"));
const saved = json(dev ? DEV_KEY_PATH : KEY_PATH) as Key | undefined;
const key = saved && { privateKey: saved.privateKey, publicKey: publicKeyOf(saved.privateKey) };
const notes = notesFor(existsSync(at("CHANGELOG.md")) ? readFileSync(at("CHANGELOG.md"), "utf8") : "", version);
const last = json(at("releases/latest.json"));
const latest: Manifest | undefined = last && JSON.parse(last.manifest);

const no = reasonsNotTo({ dev, version, notes, key, latest, trusted: publisher.key, developmentKey: publisher.developmentKey, dirty: !!git("status", "--porcelain"), tagged: !!git("tag", "-l", `v${version}`) });
if (no.length) stop(no);

const out = at("release", dev ? `${version}-dev` : version);
const temp = mkdtempSync(join(tmpdir(), "hashdrop-release-"));
try {
  if (!dev) console.log("Making a fresh copy of the commit");
  const r = makeRelease({
    repo: REPO,
    // A real release is built here and in a clean copy, so nothing that only exists on this computer can slip in.
    sources: [REPO, dev ? REPO : freshCopy(REPO, join(temp, "copy"))],
    version, notes, out, previous: latest?.cid, privateKey: key!.privateKey,
    date: new Date().toISOString().slice(0, 10),
    log: console.log,
  });
  // A test release stays inside release/, so nothing committed claims it happened.
  const latestPath = dev ? join(out, "latest.json") : at("releases/latest.json");
  save(latestPath, r.signed);
  save(dev ? join(out, "site.json") : at("apps/site/src/data/release.json"), r.site);
  readManifest(json(latestPath), key!.publicKey);

  const here = relative(process.cwd(), out) || ".";
  console.log(`\nVersion ${version}, signed${dev ? " with the DEVELOPMENT key. For testing only" : ""}\n  Address  ${r.cid}\n  Files    ${here}/`);
  for (const f of r.site.files) console.log(`           ${f.name}  ${f.sha256}`);
  if (dev) console.log(`\nTo look at it, with your own IPFS node running:\n  ipfs dag import ${here}/hashdrop-${version}.car\n  open http://${r.cid}.ipfs.localhost:8080/`);
  else {
    const notice = cidOf(latestPath);
    const { chainId } = publisher.ethereum;
    const releases = deployments[chainId]?.releases;
    console.log(`
Nothing is published yet. Do these in order. docs/releasing.md explains each one.

1. Put the app on IPFS, on a node that stays on or with a pinning service, and open it once to check.
     ipfs dag import ${here}/hashdrop-${version}.car

2. Commit the notice, then tag it and add the files to GitHub.
     git add releases/latest.json apps/site/src/data/release.json && git commit -m "Release ${version}"
     git tag v${version} && git push origin v${version}
     gh release create v${version} ${r.site.files.map((f) => `${here}/${f.name}`).join(" ")}

3. Tell the copies already out there. Pushing releases/latest.json to main is what GitHub readers see. Then:
     ipfs add --cid-version=1 releases/latest.json        # gives ${notice}
     ipfs name publish --key=hashdrop /ipfs/${notice}${publisher.ipns ? "" : "\n     (No IPNS name is set in releases/publisher.json, so the app doesn't look there yet.)"}
     ${releases ? `cast send ${releases} "announce(bytes)" 0x$(xxd -p releases/latest.json | tr -d '\\n') --rpc-url <a server for chain ${chainId}> --interactive` : `(Releases.sol isn't deployed on chain ${chainId}, so there is nothing to announce there yet.)`}`);
  }
} catch (e) {
  stop([(e as Error).message]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
