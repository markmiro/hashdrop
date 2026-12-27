/** Where this copy of the app was opened from, and so whether it can change and who else can read its storage. */
export type Place =
  | { kind: "file" }
  | { kind: "ipfs"; cid: string; gateway: string }    // <cid>.ipfs.<gateway>: fixed contents, storage of its own
  | { kind: "ipns"; gateway: string }                 // <name>.ipns.<gateway>: the name can point somewhere else tomorrow
  | { kind: "shared"; cid?: string; gateway: string } // <gateway>/ipfs/<cid>/: every site there shares one storage
  | { kind: "web"; host: string };

export function placeOf(url: string): Place {
  const u = new URL(url);
  if (u.protocol === "file:") return { kind: "file" };
  const path = /^\/(ipfs|ipns)\/([^/]+)/.exec(u.pathname);
  if (path) return { kind: "shared", gateway: u.host, ...(path[1] === "ipfs" && { cid: path[2]! }) };
  const sub = /^([a-z0-9-]+)\.(ipfs|ipns)\.(.+)$/.exec(u.host);
  if (sub?.[2] === "ipfs") return { kind: "ipfs", cid: sub[1]!, gateway: sub[3]! };
  if (sub) return { kind: "ipns", gateway: sub[3]! };
  return { kind: "web", host: u.host };
}

/** Used when this copy didn't come from a gateway that gives each site its own address. */
export const DEFAULT_GATEWAY = "inbrowser.link";
const LOOPBACK = /^(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?$/;

/** Gateway hosts are only http on this computer. */
const scheme = (host: string) => (/(^|\.)localhost(:\d+)?$/.test(host) || LOOPBACK.test(host) ? "http:" : "https:");

/** The address of a version, through the gateway already in use if it can give it an address of its own. */
export function addressOf(cid: string, from: Place): string {
  const gateway =
    from.kind === "ipfs" || from.kind === "ipns" ? from.gateway
    : from.kind === "shared" && LOOPBACK.test(from.gateway) ? `localhost${/:\d+$/.exec(from.gateway)?.[0] ?? ""}`
    : DEFAULT_GATEWAY;
  return `${scheme(gateway)}//${cid}.ipfs.${gateway}/`;
}

/** Gateways to fetch from, the one in use first. */
export const gatewaysFor = (from: Place, others: string[]) =>
  "gateway" in from ? [...new Set([`${scheme(from.gateway)}//${from.gateway}/ipfs/`, ...others])] : others;

export const here = () => placeOf(location.href);
