import assert from "node:assert/strict";
import { test } from "node:test";
import { getAddress, stringToHex } from "viem";
import { check, viem } from "./helpers.ts";

test("each publisher has its own latest notice", async () => {
  const releases = await viem.deployContract("Releases");
  const [ann, ben] = await viem.getWalletClients();
  const long = stringToHex("x".repeat(1500));
  await check.emitWithArgs(releases.write.announce([long]), releases, "Announced", [getAddress(ann!.account.address), long]);
  await releases.write.announce(["0x02"], { account: ben!.account });
  assert.equal(await releases.read.latest([ann!.account.address]), long);
  await releases.write.announce(["0x03"]);
  assert.equal(await releases.read.latest([ann!.account.address]), "0x03");
  assert.equal(await releases.read.latest([ben!.account.address]), "0x02");
  assert.equal(await releases.read.latest([releases.address]), "0x");
});
