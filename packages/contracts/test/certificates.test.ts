import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { markSegments, markSvg, segmentPath } from "@hashdrop/brand";
import sharp from "sharp";
import { type Hex, getAddress, sha256, toHex } from "viem";
import { BOND, DAY, Mode, SALT, actorFor, call, check, deploy, networkHelpers, predict, time } from "./helpers.ts";

const PRICE = 1000n;
const ROOT = sha256("0x01");

/** Ann has a certificate for sale. */
async function listed() {
  const base = await deploy();
  const { drop, ann } = base;
  await drop.write.record([ROOT]);
  const id = await drop.read.idOf([ann.account.address, ROOT]);
  const token = BigInt(id);
  await drop.write.mint([id]);
  await drop.write.list([token, PRICE]);
  return { ...base, id, token };
}
const load = () => networkHelpers.loadFixture(listed);

describe("minting", () => {
  test("only the author, only once, only what was recorded", async () => {
    const { drop, ann, ben, id, token } = await load();
    assert.equal(await drop.read.ownerOf([token]), getAddress(ann.account.address));
    await check.revertWithCustomError(drop.write.mint([id], { account: ben.account }), drop, "NotAuthor");
    await check.revertWithCustomError(drop.write.mint([toHex(9, { size: 32 })]), drop, "NotAuthor");
    await check.revertWithCustomError(drop.write.mint([id]), drop, "ERC721InvalidSender");
  });

  test("not again after selling it", async () => {
    const { drop, ben, id, token } = await load();
    await drop.write.buy([token], { account: ben.account, value: PRICE });
    await check.revertWithCustomError(drop.write.mint([id]), drop, "ERC721InvalidSender");
  });
});

describe("selling", () => {
  test("all of the price goes to the seller, and the listing ends", async () => {
    const { drop, ann, ben, token } = await load();
    const tx = await drop.write.buy([token], { account: ben.account, value: PRICE });
    await check.emitWithArgs(tx, drop, "Sold", [token, getAddress(ann.account.address), getAddress(ben.account.address), PRICE]);
    await check.balancesHaveChanged(tx, [
      { address: ann.account.address, amount: PRICE },
      { address: ben.account.address, amount: -PRICE },
      { address: drop.address, amount: 0n },
    ]);
    assert.equal(await drop.read.ownerOf([token]), getAddress(ben.account.address));
    assert.equal(await drop.read.priceOf([token]), 0n);
  });

  test("only the owner can list, not the author who sold it and not an approved account", async () => {
    const { drop, ann, ben, cat, token } = await load();
    await drop.write.approve([cat.account.address, token]);
    await check.revertWithCustomError(drop.write.list([token, 1n], { account: cat.account }), drop, "NotOwner");
    await drop.write.buy([token], { account: ben.account, value: PRICE });
    await check.revertWithCustomError(drop.write.list([token, 1n], { account: ann.account }), drop, "NotOwner");
    await check.revertWithCustomError(drop.write.list([123n, 1n]), drop, "NotOwner");
  });

  test("the price must be exact", async () => {
    const { drop, ben, token } = await load();
    for (const value of [0n, PRICE - 1n, PRICE + 1n])
      await check.revertWithCustomError(drop.write.buy([token], { account: ben.account, value }), drop, "WrongPrice");
  });

  test("not after delisting, buying, or being given away and back", async () => {
    const { drop, ann, ben, token } = await load();
    const buy = (value = PRICE) => drop.write.buy([token], { account: ben.account, value });
    await drop.write.list([token, 0n]);
    await check.revertWithCustomError(buy(), drop, "NotForSale");
    await check.revertWithCustomError(buy(0n), drop, "NotForSale"); // price 0 is "not for sale", not "free"
    await drop.write.list([token, PRICE]);
    const tx = await drop.write.transferFrom([ann.account.address, ben.account.address, token]);
    await check.emitWithArgs(tx, drop, "Listed", [token, 0n]);
    await drop.write.transferFrom([ben.account.address, ann.account.address, token], { account: ben.account });
    await check.revertWithCustomError(buy(), drop, "NotForSale");
    await drop.write.list([token, PRICE]);
    await buy();
    await check.revertWithCustomError(buy(), drop, "NotForSale");
  });

  test("a price raised in the same block, just ahead of the buyer, takes nothing from them", async () => {
    const { drop, ann, ben, token, client } = await load();
    const test = { request: (method: string, params: unknown[] = []) => client.request({ method, params } as never) };
    await test.request("evm_setAutomine", [false]);
    const raise = await drop.write.list([token, PRICE * 10n], { account: ann.account, maxPriorityFeePerGas: 10n ** 10n, gas: 100_000n });
    const buy = await drop.write.buy([token], { account: ben.account, value: PRICE, maxPriorityFeePerGas: 1n, gas: 300_000n });
    await networkHelpers.mine();
    await test.request("evm_setAutomine", [true]);
    const [a, b] = [await client.getTransactionReceipt({ hash: raise }), await client.getTransactionReceipt({ hash: buy })];
    assert.equal(a.blockNumber, b.blockNumber);
    assert.ok(a.transactionIndex < b.transactionIndex);
    assert.equal(b.status, "reverted");
    assert.equal(await drop.read.ownerOf([token]), getAddress(ann.account.address));
    assert.equal(await client.getBalance({ address: drop.address }), 0n);
  });
});

describe("what a sale doesn't move", () => {
  test("the author, the record and the deposit stay with whoever made the prediction", async () => {
    const { drop, ann, ben, cat } = await load();
    const { id } = await predict(drop, ann, "yes");
    const token = BigInt(id);
    const before = await drop.read.drops([id]);
    await drop.write.mint([id]);
    await drop.write.list([token, PRICE]);
    await drop.write.buy([token], { account: ben.account, value: PRICE });

    assert.deepEqual(await drop.read.drops([id]), before);
    assert.deepEqual(await drop.read.stats([ann.account.address]), [1, 0, BOND]);
    assert.deepEqual(await drop.read.stats([ben.account.address]), [0, 0, 0n]);
    assert.equal(await drop.read.countOf([ben.account.address]), 0n);

    await time.increase(2 * DAY);
    const tx = await drop.write.open([id, SALT, "yes"], { account: cat.account });
    await check.balancesHaveChanged(tx, [
      { address: ann.account.address, amount: BOND },
      { address: ben.account.address, amount: 0n },
    ]);
    assert.deepEqual(await drop.read.stats([ann.account.address]), [1, 1, 0n]);
    assert.equal((await drop.read.drops([id])).author, getAddress(ann.account.address));
  });
});

describe("sellers that are contracts", () => {
  async function sale() {
    const base = await listed();
    const a = await actorFor(base.drop);
    await a.run(call({ functionName: "record", args: [ROOT] }));
    const id = await base.drop.read.idOf([a.actor.address, ROOT]);
    await a.run(call({ functionName: "mint", args: [id] }));
    await a.run(call({ functionName: "list", args: [BigInt(id), PRICE] }));
    return { ...base, ...a, token: BigInt(id) };
  }

  test("one that refuses ETH can't block the sale", async () => {
    const { drop, ben, actor, token } = await networkHelpers.loadFixture(sale);
    await actor.write.setMode([Mode.Reject]);
    await drop.write.buy([token], { account: ben.account, value: PRICE });
    assert.equal(await drop.read.ownerOf([token]), getAddress(ben.account.address));
    assert.equal(await drop.read.owed([actor.address]), PRICE);
  });

  test("re-entering buy, list or withdraw while being paid gets nothing extra", async () => {
    const { drop, ann, ben, actor, token, client } = await networkHelpers.loadFixture(sale);
    await predict(drop, ann, "money to steal");
    const attacks: Hex[] = [
      call({ functionName: "buy", args: [token] }),
      call({ functionName: "list", args: [token, 1n] }),
      call({ functionName: "withdraw" }),
    ];
    for (const data of attacks) {
      const snap = await networkHelpers.takeSnapshot();
      await actor.write.setCallback([drop.address, data]);
      await drop.write.buy([token], { account: ben.account, value: PRICE, gas: 1_000_000n });
      const paid = await client.getBalance({ address: actor.address });
      assert.equal(paid, PRICE);
      assert.equal(await actor.read.callbacks(), 1n); // it did try
      assert.equal(await actor.read.callbackWorked(), false);
      assert.equal(await drop.read.ownerOf([token]), getAddress(ben.account.address));
      assert.equal(await drop.read.priceOf([token]), 0n);
      await snap.restore();
    }
  });

  test("re-entering withdraw gets paid once", async () => {
    const { drop, ann, ben, actor, run, token, client } = await networkHelpers.loadFixture(sale);
    await predict(drop, ann, "money to steal");
    await actor.write.setMode([Mode.Reject]);
    await drop.write.buy([token], { account: ben.account, value: PRICE });
    const withdraw = call({ functionName: "withdraw" });
    await actor.write.setCallback([drop.address, withdraw]);
    await run(withdraw);
    assert.equal(await actor.read.callbacks(), 1n); // it did try
    assert.equal(await actor.read.callbackWorked(), false);
    assert.equal(await client.getBalance({ address: actor.address }), PRICE);
    assert.equal(await client.getBalance({ address: drop.address }), BOND);
  });
});

describe("tokenURI", () => {
  const read = (uri: string) => {
    const json = JSON.parse(Buffer.from(uri.replace("data:application/json;base64,", ""), "base64").toString());
    return { ...json, svg: Buffer.from(json.image.replace("data:image/svg+xml;base64,", ""), "base64").toString() as string };
  };

  test("says what it is, without claiming the owner is the author", async () => {
    const { drop, ann, token } = await load();
    const d = await drop.read.drops([toHex(token, { size: 32 })]);
    const author = getAddress(ann.account.address);
    const { name, description, attributes } = read(await drop.read.tokenURI([token]));
    assert.equal(name, `Drop ${ROOT.slice(2, 10)}`);
    assert.equal(description, `Fingerprint ${ROOT}, recorded by ${author} in block ${d.block_}. Owning this certificate does not make you the author.`);
    assert.deepEqual(attributes, [
      { trait_type: "Author", value: author },
      { trait_type: "Recorded", display_type: "date", value: Number(d.at) },
    ]);
    await check.revertWithCustomError(drop.read.tokenURI([1n]), drop, "ERC721NonexistentToken");
  });

  test("a prediction also says its number and date", async () => {
    const { drop, ann } = await load();
    const { id, opensAt } = await predict(drop, ann, "yes");
    await drop.write.mint([id]);
    assert.deepEqual(read(await drop.read.tokenURI([BigInt(id)])).attributes.slice(2), [
      { trait_type: "Prediction number", value: "1" },
      { trait_type: "Opens", display_type: "date", value: Number(opensAt) },
    ]);
  });

  test("draws the same picture as markSvg", async () => {
    const { drop, ann } = await load();
    const pixels = (svg: string) => sharp(Buffer.from(svg), { density: 288 }).flatten({ background: "#fbfaf7" }).resize(400).raw().toBuffer();
    const roots = [ROOT, sha256("0x02"), toHex(0, { size: 32 }), toHex(2n ** 256n - 1n, { size: 32 }), `0x80${"00".repeat(31)}` as Hex];
    for (const root of roots) {
      const id = await drop.read.idOf([ann.account.address, root]);
      if (root !== ROOT) {
        await drop.write.record([root]);
        await drop.write.mint([id]);
      }
      const { svg } = read(await drop.read.tokenURI([BigInt(id)]));
      for (const [ring, segment] of markSegments(root))
        assert.ok(svg.includes(`<path d="${segmentPath([14, 23, 32, 41][ring]!)}" transform="rotate(${(segment * 22.5).toFixed(1)} 50 50)"/>`));
      const [a, b] = [await pixels(svg), await pixels(markSvg(root).replaceAll("currentColor", "#1b2329"))];
      assert.equal(a.length, b.length);
      const off = a.reduce((n, v, i) => n + (Math.abs(v - b[i]!) > 40 ? 1 : 0), 0);
      assert.ok(off / a.length < 0.001, `${off} of ${a.length} values differ for ${root}`);
    }
  });
});
