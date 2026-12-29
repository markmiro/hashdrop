import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export { bytesToHex, concatBytes, hexToBytes, randomBytes, sha256, utf8ToBytes };
export const bytesToUtf8 = (b: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(b);

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const toBase64Url = (b: Uint8Array) => toBase64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromBase64Url = (s: string) => fromBase64(s.replace(/-/g, "+").replace(/_/g, "/"));

export const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

const CHUNK = 4 * 1024 * 1024;

/** SHA-256 of a file without holding all of it in memory, or blocking the page. */
export async function hashBlob(blob: Blob, onProgress?: (done: number) => void): Promise<string> {
  if (blob.size <= CHUNK) return bytesToHex(sha256(new Uint8Array(await blob.arrayBuffer())));
  const h = sha256.create();
  for (let at = 0; at < blob.size; at += CHUNK) {
    h.update(new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer()));
    onProgress?.(Math.min(at + CHUNK, blob.size) / blob.size);
  }
  return bytesToHex(h.digest());
}
