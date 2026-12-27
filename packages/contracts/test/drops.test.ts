import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Hex, encodeAbiParameters, getAddress, keccak256, toHex, zeroAddress } from "viem";
import { BOND, DAY, HOUR, Mode, SALT, actorFor, call, check, deploy, networkHelpers, predict, rootFor, time, viem } from "./helpers.ts";

const ROOT = toHex(1, { size: 32 });
const load = () => networkHelpers.loadFixture(deploy);

describe("recording", () => {
  test("stores who, when and which block", async () => {
    const { drop, ann, client } = await load();
    const tx = await drop.write.record([ROOT]);
    const author = getAddress(ann.account.address);
    const id = keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [author, ROOT]));
    await check.emitWithArgs(tx, drop, "Recorded", [id, author, ROOT]);
    const block = await client.getBlock();
    assert.deepEqual(await drop.read.drops([id]), {
      author, at: block.timestamp, number: 0, opensAt: 0n, openedAt: 0n, bond: 0n, block_: block.number, root: ROOT,
    });
    assert.equal(await drop.read.count(), 1n);
  });

  test("the same account can't record a root twice, or turn it into a prediction later", async () => {
    const { drop } = await load();
    await drop.write.record([ROOT]);
    await check.revertWithCustomError(drop.write.record([ROOT]), drop, "AlreadyRecorded");
    const opensAt = BigInt((await time.latest()) + DAY);
    await check.revertWithCustomError(drop.write.predict([ROOT, opensAt, "0x"], { value: BOND }), drop, "AlreadyRecorded");
  });

  test("copying a root out of the mempool doesn't take it: both are kept, under their own authors", async () => {
    const { drop, ann, ben } = await load();
    await drop.write.record([ROOT], { account: ben.account }); // the copycat lands first
    await drop.write.record([ROOT], { account: ann.account });
    for (const w of [ann, ben]) {
      const id = await drop.read.idOf([w.account.address, ROOT]);
      assert.equal((await drop.read.drops([id])).author, getAddress(w.account.address));
    }
  });

  test("an unknown id is empty", async () => {
    const { drop } = await load();
    assert.equal((await drop.read.drops([ROOT])).author, zeroAddress);
  });
});

describe("lists", () => {
  test("pages are oldest first and stop at the end", async () => {
    const { drop, ann, ben } = await load();
    const roots = [1, 2, 3, 4, 5].map((n) => toHex(n, { size: 32 }));
    for (const [i, r] of roots.entries()) await drop.write.record([r], { account: (i % 2 ? ben : ann).account });
    const rootsOf = (r: readonly [readonly Hex[], readonly { root: Hex }[]]) => r[1].map((d) => d.root);
    const max = 2n ** 256n - 1n;

    assert.deepEqual(rootsOf(await drop.read.page([0n, 2n])), roots.slice(0, 2));
    assert.deepEqual(rootsOf(await drop.read.page([3n, 100n])), roots.slice(3));
    assert.deepEqual(rootsOf(await drop.read.page([1n, max])), roots.slice(1)); // start + n would overflow
    for (const start of [5n, 6n, max]) assert.deepEqual(await drop.read.page([start, max]), [[], []]);
    assert.deepEqual(await drop.read.page([0n, 0n]), [[], []]);

    assert.equal(await drop.read.countOf([ben.account.address]), 2n);
    assert.deepEqual(rootsOf(await drop.read.pageOf([ben.account.address, 1n, 9n])), [roots[3]]);
    assert.deepEqual(await drop.read.pageOf([drop.address, 0n, 9n]), [[], []]);
    const [ids] = await drop.read.pageOf([ben.account.address, 0n, 1n]);
    assert.deepEqual(ids, [await drop.read.idOf([ben.account.address, roots[1]!])]);
  });
});

describe("predicting", () => {
  test("numbers each author's predictions and keeps the deposit", async () => {
    const { drop, ann, ben, client } = await load();
    const first = await predict(drop, ann, "one", "0xabcd");
    await check.emitWithArgs(first.tx, drop, "Predicted", [
      first.id, getAddress(ann.account.address), first.root, 1, first.opensAt, "0xabcd",
    ]);
    const second = await predict(drop, ann, "two", "0x", BOND * 3n);
    const other = await predict(drop, ben, "one");
    assert.equal((await drop.read.drops([second.id])).number, 2);
    assert.equal((await drop.read.drops([other.id])).number, 1);
    assert.deepEqual(await drop.read.stats([ann.account.address]), [2, 0, BOND * 4n]);
    assert.equal(await client.getBalance({ address: drop.address }), BOND * 5n);
  });

  test("a plain record doesn't use up a number", async () => {
    const { drop, ann } = await load();
    await drop.write.record([ROOT]);
    const { id } = await predict(drop, ann, "one");
    assert.equal((await drop.read.drops([id])).number, 1);
  });

  test("the deposit can't be less than the minimum", async () => {
    const { drop, ann } = await load();
    await check.revertWithCustomError(predict(drop, ann, "one", "0x", BOND - 1n), drop, "DepositTooSmall");
  });

  test("opensAt must be 1 hour to 5 years away", async () => {
    const { drop } = await load();
    const at = (await time.latest()) + 100;
    const tryAt = async (opensAt: bigint) => {
      await time.setNextBlockTimestamp(at);
      return drop.write.predict([ROOT, opensAt, "0x"], { value: BOND });
    };
    const [min, max] = [BigInt(at + HOUR), BigInt(at + 5 * 365 * DAY)];
    for (const bad of [0n, BigInt(at), min - 1n, max + 1n, 2n ** 64n - 1n]) {
      const snap = await networkHelpers.takeSnapshot();
      await check.revertWithCustomError(tryAt(bad), drop, "OpensAtOutOfRange");
      await snap.restore();
    }
    for (const good of [min, max]) {
      const snap = await networkHelpers.takeSnapshot();
      await check.emit(tryAt(good), drop, "Predicted");
      await snap.restore();
    }
  });

  test("sealed data can be 2,048 bytes and no more", async () => {
    const { drop, ann } = await load();
    await predict(drop, ann, "fits", `0x${"ff".repeat(2048)}`);
    await check.revertWithCustomError(predict(drop, ann, "too long", `0x${"ff".repeat(2049)}`), drop, "SealedTooLong");
  });

  test("a number can't wrap around to an earlier one", async () => {
    const { drop, ann } = await load();
    // Getting here for real takes 4,294,967,295 predictions and a deposit for each, so write it into storage.
    const slots = Array.from({ length: 16 }, (_, i) => i);
    const key = (slot: number) =>
      BigInt(keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [ann.account.address, BigInt(slot)])));
    let found = false;
    for (const slot of slots) {
      const snap = await networkHelpers.takeSnapshot();
      await networkHelpers.setStorageAt(drop.address, key(slot), 0xffffffffn);
      if ((await drop.read.stats([ann.account.address]))[0] === 0xffffffff) {
        found = true;
        await assert.rejects(predict(drop, ann, "one more"), /overflow/i);
      }
      await snap.restore();
    }
    assert.ok(found, "stats slot not found");
  });
});

describe("opening", () => {
  test("on time: anyone can open, and the deposit goes to the author", async () => {
    const { drop, ann, ben } = await load();
    const { id, opensAt } = await predict(drop, ann, "Rain on Friday 🌧️", "0x12", BOND * 2n);
    await time.setNextBlockTimestamp(opensAt); // the first second it is allowed
    const tx = await drop.write.open([id, SALT, "Rain on Friday 🌧️"], { account: ben.account });
    await check.emitWithArgs(tx, drop, "Opened", [id, getAddress(ann.account.address), SALT, "Rain on Friday 🌧️", true]);
    await check.balancesHaveChanged(tx, [
      { address: ann.account.address, amount: BOND * 2n },
      { address: ben.account.address, amount: 0n },
      { address: drop.address, amount: -BOND * 2n },
    ]);
    const d = await drop.read.drops([id]);
    assert.equal(d.openedAt, opensAt);
    assert.equal(d.bond, BOND * 2n);
    assert.deepEqual(await drop.read.stats([ann.account.address]), [1, 1, 0n]);
  });

  test("not a second early", async () => {
    const { drop, ann } = await load();
    const { id, opensAt } = await predict(drop, ann, "yes");
    await time.setNextBlockTimestamp(opensAt - 1n);
    await check.revertWithCustomError(drop.write.open([id, SALT, "yes"]), drop, "TooEarly");
  });

  test("the last second of the grace period still returns the deposit", async () => {
    const { drop, ann, ben } = await load();
    const { id, opensAt } = await predict(drop, ann, "yes");
    await time.setNextBlockTimestamp(opensAt + (await drop.read.GRACE()));
    const tx = await drop.write.open([id, SALT, "yes"], { account: ben.account });
    await check.balancesHaveChanged(tx, [{ address: ann.account.address, amount: BOND }]);
  });

  test("late: it opens, and the deposit stays in the contract where nobody can take it", async () => {
    const { drop, ann, client } = await load();
    const { id, opensAt } = await predict(drop, ann, "yes");
    await time.setNextBlockTimestamp(opensAt + (await drop.read.GRACE()) + 1n);
    const tx = await drop.write.open([id, SALT, "yes"]);
    await check.emitWithArgs(tx, drop, "Opened", [id, getAddress(ann.account.address), SALT, "yes", false]);
    assert.equal(await client.getBalance({ address: drop.address }), BOND);
    assert.equal(await drop.read.owed([ann.account.address]), 0n);
    await check.revertWithCustomError(drop.write.withdraw(), drop, "NothingOwed");
    assert.deepEqual(await drop.read.stats([ann.account.address]), [1, 1, 0n]);
  });

  test("only once", async () => {
    const { drop, ann } = await load();
    const { id } = await predict(drop, ann, "yes");
    await predict(drop, ann, "another, so there is money to steal");
    await time.increase(2 * DAY);
    await drop.write.open([id, SALT, "yes"]);
    await check.revertWithCustomError(drop.write.open([id, SALT, "yes"]), drop, "AlreadyOpened");
  });

  test("only with the exact salt and text", async () => {
    const { drop, ann } = await load();
    const { id } = await predict(drop, ann, "yes");
    await time.increase(2 * DAY);
    for (const [salt, text] of [[SALT, "no"], [SALT, "yes "], [SALT, ""], [ROOT, "yes"]] as const)
      await check.revertWithCustomError(drop.write.open([id, salt, text]), drop, "DoesNotMatch");
  });

  test("not something that isn't a prediction", async () => {
    const { drop, ann } = await load();
    await drop.write.record([ROOT]);
    const id = await drop.read.idOf([ann.account.address, ROOT]);
    await check.revertWithCustomError(drop.write.open([id, SALT, "yes"]), drop, "NotAPrediction");
    await check.revertWithCustomError(drop.write.open([ROOT, SALT, "yes"]), drop, "NotAPrediction");
  });

  test("a copied sealed prediction can never be opened", async () => {
    const { drop, ann, ben } = await load();
    const original = await predict(drop, ann, "yes", "0xabcd");
    await drop.write.predict([original.root, original.opensAt, "0xabcd"], { account: ben.account, value: BOND });
    const copy = await drop.read.idOf([ben.account.address, original.root]);
    await time.increase(2 * DAY);
    await check.revertWithCustomError(drop.write.open([copy, SALT, "yes"], { account: ben.account }), drop, "DoesNotMatch");
    await check.emit(drop.write.open([original.id, SALT, "yes"]), drop, "Opened");
  });

  test("the example in docs/SPEC.md opens", async () => {
    const { drop } = await load();
    const author = `0x${"11".repeat(20)}` as const;
    const salt = `0x${"22".repeat(32)}` as const;
    const root = "0x60cf5ad92246290575963aa2bcacd9fe6852a9b6c7c87a160963d25b37fec60c";
    await networkHelpers.impersonateAccount(author);
    await networkHelpers.setBalance(author, 10n ** 18n);
    await drop.write.predict([root, BigInt((await time.latest()) + DAY), "0x"], { account: author, value: BOND });
    await time.increase(2 * DAY);
    const id = await drop.read.idOf([author, root]);
    await check.emitWithArgs(drop.write.open([id, salt, "Rain on Tuesday"]), drop, "Opened", [id, author, salt, "Rain on Tuesday", true]);
  });

  test("the contract computes the same root as packages/core, for any text", async () => {
    const { drop, ann } = await load();
    const texts = ["", "a", "🎯".repeat(280), "x".repeat(5000), '"<script>\u0000\u202e'];
    const ids: Hex[] = [];
    for (const t of texts) ids.push((await predict(drop, ann, t)).id);
    await time.increase(2 * DAY);
    for (const [i, t] of texts.entries()) await check.emit(drop.write.open([ids[i]!, SALT, t]), drop, "Opened");
  });
});

describe("authors that are contracts", () => {
  async function due(setup: (a: Awaited<ReturnType<typeof actorFor>>) => Promise<unknown>) {
    const base = await load();
    const a = await actorFor(base.drop);
    const root = rootFor(a.actor.address, "yes");
    const opensAt = BigInt((await time.latest()) + DAY);
    await a.run(call({ functionName: "predict", args: [root, opensAt, "0x"] }), BOND);
    await time.increase(2 * DAY);
    await setup(a);
    return { ...base, ...a, id: await base.drop.read.idOf([a.actor.address, root]) };
  }

  for (const mode of ["Reject", "BurnGas", "ReturnBomb"] as const)
    test(`${mode}: it still opens, cheaply, and the money waits in owed`, async () => {
      const { drop, actor, run, id, client } = await due((a) => a.actor.write.setMode([Mode[mode]]));
      const tx = await drop.write.open([id, SALT, "yes"]);
      const { gasUsed } = await client.getTransactionReceipt({ hash: tx });
      assert.ok(gasUsed < 200_000n, `used ${gasUsed}`);
      assert.equal(await drop.read.owed([actor.address]), BOND);

      const withdraw = call({ functionName: "withdraw" });
      if (mode === "Reject") await assert.rejects(run(withdraw), /PaymentFailed/);
      assert.equal(await drop.read.owed([actor.address]), BOND); // a failed withdrawal loses nothing
      await actor.write.setMode([Mode.Accept]);
      await run(withdraw);
      assert.equal(await client.getBalance({ address: actor.address }), BOND);
      await assert.rejects(run(withdraw), /NothingOwed/);
    });

  test("an opener who sends too little gas can't lose the author's money", async () => {
    const { drop, actor, id, client } = await due(async () => {});
    let opened = 0;
    for (let gas = 60_000n; gas < 160_000n; gas += 4_000n) {
      const snap = await networkHelpers.takeSnapshot();
      const ok = await drop.write.open([id, SALT, "yes"], { gas }).then(() => true, () => false);
      const got = (await client.getBalance({ address: actor.address })) + (await drop.read.owed([actor.address]));
      assert.equal(got, ok ? BOND : 0n, `gas ${gas}`);
      if (ok) opened++;
      await snap.restore();
    }
    assert.ok(opened > 0);
  });

  test("re-entering open while being paid gets nothing extra", async () => {
    const { drop, actor, id, client } = await due(async () => {});
    const [, ben] = await viem.getWalletClients();
    await predict(drop, ben!, "money to steal");
    await actor.write.setCallback([drop.address, call({ functionName: "open", args: [id, SALT, "yes"] })]);
    await drop.write.open([id, SALT, "yes"], { gas: 1_000_000n });
    const paid = await client.getBalance({ address: actor.address });
    assert.equal(paid, BOND);
    assert.equal(await actor.read.callbacks(), 1n); // it did try
    assert.equal(await actor.read.callbackWorked(), false);
    assert.equal(await client.getBalance({ address: drop.address }), BOND);
  });
});

describe("money that wasn't meant to come", () => {
  test("plain transfers and unknown calls are refused", async () => {
    const { drop, ann } = await load();
    await assert.rejects(ann.sendTransaction({ to: drop.address, value: 1n }));
    await assert.rejects(ann.sendTransaction({ to: drop.address, value: 1n, data: "0x12345678" }));
  });

  test("functions that take no money refuse it", async () => {
    const { drop, ann } = await load();
    const calls = [
      call({ functionName: "record", args: [ROOT] }),
      call({ functionName: "open", args: [ROOT, SALT, ""] }),
      call({ functionName: "mint", args: [ROOT] }),
      call({ functionName: "list", args: [1n, 1n] }),
      call({ functionName: "withdraw" }),
    ];
    for (const data of calls) await assert.rejects(ann.sendTransaction({ to: drop.address, value: 1n, data }));
  });

  test("forced ETH is stuck, and changes nothing else", async () => {
    const { drop, ann, client } = await load();
    await viem.deployContract("Forcer", [drop.address], { value: 5n });
    const { id } = await predict(drop, ann, "yes");
    await time.increase(2 * DAY);
    await drop.write.open([id, SALT, "yes"]);
    assert.equal(await client.getBalance({ address: drop.address }), 5n);
  });
});
