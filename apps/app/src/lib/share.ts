import { dropFileName, MAX_LINK, packBackup, type Package, packLink, packZip, type Share, shareable, store } from "@hashdrop/core";
import { loadPackage, markBackedUp, type Saved } from "./drops.ts";
import { saveFile } from "./files.ts";
import { linkBase, storageSetting } from "./settings.ts";

/** Drops bigger than this can't fit a link, so don't spend time finding out. */
const LINK_TRY = 200_000;

export type Prepared = { pkg: Package; link?: string; size: number };

export async function prepare(d: Saved, share: Share): Promise<Prepared> {
  const pkg = shareable(await loadPackage(d), share);
  const size = [...pkg.files.values()].reduce((n, f) => n + f.length, 0) + (pkg.receipt.lock?.body.length ?? 0);
  if (size > LINK_TRY || !linkBase()) return { pkg, size };
  const link = `${linkBase()}#/d/${packLink(pkg)}`;
  return link.length <= MAX_LINK ? { pkg, link, size } : { pkg, size };
}

const asFile = (d: Saved, pkg: Package) => new Blob([packZip(pkg) as BlobPart], { type: "application/zip" });
export const saveShared = (d: Saved, p: Prepared) => saveFile(asFile(d, p.pkg), dropFileName(p.pkg.receipt.tree || p.pkg.receipt.prediction ? d.title : "drop", d.root));

export async function putOnIpfs(d: Saved, p: Prepared) {
  const to = storageSetting.get();
  if (!to) throw new Error("Choose where to store files in Settings first.");
  const cid = await store(asFile(d, p.pkg), dropFileName("drop", d.root), to);
  return { cid, link: linkBase() ? `${linkBase()}#/ipfs/${cid}` : undefined };
}

export async function backUp(list: Saved[]) {
  const packed = await Promise.all(list.map(async (d) => ({ title: d.title, pkg: await loadPackage(d) })));
  if (packed.length === 1) saveFile(asFile(list[0]!, packed[0]!.pkg), dropFileName(list[0]!.title, list[0]!.root));
  else saveFile(new Blob([packBackup(packed) as BlobPart], { type: "application/zip" }), `hashdrop-backup-${new Date().toISOString().slice(0, 10)}.zip`);
  await markBackedUp(list.map((d) => d.root));
}
