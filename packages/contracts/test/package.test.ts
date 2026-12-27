import assert from "node:assert/strict";
import { test } from "node:test";
import { createPrediction } from "@hashdrop/core";
import { artifacts } from "hardhat";
import { hashDropAbi, releasesAbi } from "../src/index.ts";

test("the exported ABIs match the contracts (run `pnpm build` if not)", async () => {
  assert.deepEqual(hashDropAbi, (await artifacts.readArtifact("HashDrop")).abi);
  assert.deepEqual(releasesAbi, (await artifacts.readArtifact("Releases")).abi);
});

test("280 four-byte emoji, time-locked, fit in the 2,048 bytes the contract takes", async () => {
  const { sealed } = await createPrediction(`0x${"11".repeat(20)}`, "🎯".repeat(280), new Date("2027-06-01"));
  assert.ok(sealed.length <= 2048, `${sealed.length} bytes`);
});
