/** `pnpm release:key`: make the key that signs releases. It stays on this computer. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { bytesToHex, randomBytes } from "@hashdrop/core";
import { publicKeyOf } from "./make.ts";
import { KEY_PATH } from "./paths.ts";

const privateKey = bytesToHex(randomBytes(32));
const publicKey = publicKeyOf(privateKey);
mkdirSync(dirname(KEY_PATH), { recursive: true, mode: 0o700 });
try {
  // "wx": never replace a key. Every copy of the app out there trusts the old one.
  writeFileSync(KEY_PATH, `${JSON.stringify({ publicKey, privateKey }, null, 2)}\n`, { mode: 0o600, flag: "wx" });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  console.error(`There is already a key at ${KEY_PATH}. It was left alone.`);
  process.exit(1);
}
console.log(`Saved to ${KEY_PATH}

Public key: ${publicKey}

1. Put that in releases/publisher.json as "key", and commit it.
2. Keep a copy of the file somewhere safe and offline. If it's lost, nobody can sign another update for the copies
   already out there. If it's stolen, someone else can.`);
