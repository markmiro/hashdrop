/** Time locks: encrypt now, readable by anyone after a date. Kept apart because it's the heaviest part. */
import { Buffer, timelockDecrypt, timelockEncrypt, type HttpChainClient } from "tlock-js";
import { fromBase64, toBase64 } from "./bytes.ts";
import { roundOpensAt } from "./time.ts";

/** drand quicknet. Built in, so locking works offline and can't be pointed at another network. */
const INFO = {
  public_key: "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a",
  period: 3,
  genesis_time: 1692803367,
  hash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  groupHash: "f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e",
  schemeID: "bls-unchained-g1-rfc9380",
  metadata: { beaconID: "quicknet" },
};
const HOSTS = ["https://api.drand.sh", "https://drand.cloudflare.com"];

/** Any host will do: the library checks the signature against the key above. */
const client = {
  options: { disableBeaconVerification: false, noCache: false },
  chain: () => ({ baseUrl: HOSTS[0], info: async () => INFO }),
  latest: async () => { throw new Error("unused"); },
  get: (round: number) =>
    Promise.any(
      HOSTS.map(async (h) => {
        const res = await fetch(`${h}/${INFO.hash}/public/${round}`, { signal: AbortSignal.timeout(15_000), referrerPolicy: "no-referrer", credentials: "omit" });
        if (!res.ok) throw new Error(`${h} answered ${res.status}`);
        return res.json();
      }),
    ).catch(() => { throw new Error("Couldn't reach the time-lock network. Check your connection and try again."); }),
} as unknown as HttpChainClient;

const HEAD = "-----BEGIN AGE ENCRYPTED FILE-----";
const TAIL = "-----END AGE ENCRYPTED FILE-----";

/** Binary age file, locked to a drand round. */
export async function lock(round: number, data: Uint8Array): Promise<Uint8Array> {
  const armored = await timelockEncrypt(round, Buffer.from(data), client);
  return fromBase64(armored.replace(HEAD, "").replace(TAIL, "").replace(/\s/g, ""));
}

export async function unlock(locked: Uint8Array): Promise<Uint8Array> {
  const lines = toBase64(locked).match(/.{1,64}/g) ?? [];
  // The format wants a short last line, so a full one is followed by an empty one.
  const armored = `${HEAD}\n${lines.join("\n")}\n${lines.at(-1)?.length === 64 ? "\n" : ""}${TAIL}\n`;
  return new Uint8Array(await timelockDecrypt(armored, client));
}

/** The round a locked file really waits for, which may not be what its receipt says. */
export function lockedUntil(locked: Uint8Array): { round: number; opensAt: Date } {
  const m = /^age-encryption\.org\/v1\n-> tlock (\d+) ([0-9a-f]{64})\n/.exec(new TextDecoder("latin1").decode(locked.subarray(0, 256)));
  if (!m || m[2] !== INFO.hash) throw new Error("This isn't locked with a network HashDrop knows");
  const round = Number(m[1]);
  return { round, opensAt: roundOpensAt(round) };
}
