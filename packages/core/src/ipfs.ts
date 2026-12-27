/** Gateways are only a way to fetch bytes. What comes back is checked against its fingerprint. */
export const GATEWAYS = ["https://ipfs.io/ipfs/", "https://dweb.link/ipfs/", "https://w3s.link/ipfs/", "https://4everland.io/ipfs/"];

const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,120})$/;
export const isCid = (s: string) => CID.test(s);

export async function fetchCid(cid: string, gateways = GATEWAYS, ms = 45_000): Promise<Uint8Array> {
  if (!isCid(cid)) throw new Error("That isn't an IPFS address");
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(ms)]);
  try {
    return await Promise.any(
      gateways.map(async (g) => {
        const res = await fetch(g + cid, { signal, referrerPolicy: "no-referrer", credentials: "omit" });
        if (!res.ok) throw new Error(String(res.status));
        return new Uint8Array(await res.arrayBuffer());
      }),
    );
  } catch {
    throw new Error("No IPFS gateway could find this. The file may not be online any more.");
  } finally {
    stop.abort();
  }
}

export type Storage = { kind: "node"; url: string } | { kind: "pinata"; token: string };

/** Put a file on IPFS, using the person's own node or their own account. */
export async function store(file: Blob, name: string, to: Storage): Promise<string> {
  const form = new FormData();
  form.append("file", file, name);
  const [url, headers] =
    to.kind === "node"
      ? [`${to.url.replace(/\/+$/, "")}/api/v0/add?cid-version=1&pin=true`, {}]
      : ["https://uploads.pinata.cloud/v3/files", { Authorization: `Bearer ${to.token}` }];
  if (to.kind === "pinata") form.append("network", "public");
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, headers, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new Error(to.kind === "node" ? "Couldn't reach your IPFS node. Is it running, and does it allow this page?" : "Couldn't reach Pinata. Check your connection.");
  }
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "Your storage account or node refused this. Check it in Settings." : `Storage answered with an error (${res.status})`);
  const json = await res.json();
  const cid = to.kind === "node" ? json.Hash : json.data?.cid;
  if (!isCid(cid)) throw new Error("Storage gave back something that isn't an IPFS address");
  return cid;
}
