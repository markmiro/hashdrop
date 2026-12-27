import { ed25519 } from "@noble/curves/ed25519.js";
import { hexToBytes, utf8ToBytes } from "./bytes.ts";

export type ReleaseFile = { name: string; size: number; sha256: string };
export type Manifest = { version: string; date: string; cid: string; notes: string[]; files: ReleaseFile[]; previous?: string };
export type SignedManifest = { manifest: string; signature: string };

/** So a signature made for a release can't be passed off as anything else. */
const CONTEXT = "hashdrop release\n";
export const releaseMessage = (manifest: string) => utf8ToBytes(CONTEXT + manifest);

/** The manifest, if the signature is the publisher's. Throws otherwise. */
export function readManifest(x: unknown, publisherKey: string): Manifest {
  const s = x as SignedManifest;
  if (typeof s?.manifest !== "string" || typeof s.signature !== "string") throw new Error("Not a release notice");
  if (!ed25519.verify(hexToBytes(s.signature), releaseMessage(s.manifest), hexToBytes(publisherKey))) throw new Error("The signature is wrong");
  const m = JSON.parse(s.manifest) as Manifest;
  if (!/^\d+\.\d+\.\d+$/.test(m.version) || !/^[a-z0-9]{46,}$/i.test(m.cid) || Number.isNaN(Date.parse(m.date)) || !Array.isArray(m.notes) || !Array.isArray(m.files))
    throw new Error("The release notice is malformed");
  return m;
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! - y![i]!;
  return 0;
}

export type Source = { name: string; load: () => Promise<unknown> };
export type SourceResult = { name: string; manifest?: Manifest; signed?: SignedManifest; error?: string };

/** Ask every source, trust none of them, keep the newest notice that is really signed. */
export async function findRelease(sources: Source[], publisherKey: string): Promise<{ latest?: Manifest; sources: SourceResult[] }> {
  const results = await Promise.all(
    sources.map(async ({ name, load }): Promise<SourceResult> => {
      try {
        const signed = (await load()) as SignedManifest;
        return { name, manifest: readManifest(signed, publisherKey), signed };
      } catch (e) {
        return { name, error: (e as Error).message };
      }
    }),
  );
  const latest = results.flatMap((r) => r.manifest ?? []).sort((a, b) => compareVersions(b.version, a.version))[0];
  return { ...(latest && { latest }), sources: results };
}
