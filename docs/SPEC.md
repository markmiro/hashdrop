# HashDrop format and architecture

HashDrop proves that you had a document at a certain time, without showing it until you choose to.

This page is the contract between the parts of the repo. If code and this page disagree, one of them is a bug.

## Parts

| Path | What it is |
| --- | --- |
| `packages/core` | The format: hashing, sealing, timestamps, verifying. Plain TypeScript, no UI |
| `tools/check-drop.py` | A second, separate implementation of checking, in plain Python |
| `packages/contracts` | `HashDrop.sol` (predictions, certificates) and `Releases.sol` (update notices) |
| `packages/brand` | Logo, the drop mark, the Huet theme, shared by app and site |
| `scripts/release`, `releases` | Builds and signs a release; the public key and the latest signed notice |
| `apps/app` | The app. A static page: runs from IPFS, from any web server, or from one HTML file on disk |
| `apps/site` | The website: what it does, downloads, docs, terms |

There is no HashDrop server. The app talks directly to public networks. For timestamps, block headers and time locks it asks several independent servers, and one honest answer is enough. The Ethereum server and IPFS storage can be changed in Settings.

## Who can read a drop

Making a drop sends only the fingerprint out. Nothing else leaves the device until you share it.

| Level | What the link or file you share holds | Who can read it |
| --- | --- | --- |
| **Private** | A fingerprint | Only you, until you share it |
| **Timed** | A fingerprint and a locked copy | Nobody else until the date. Then anyone who has the drop |
| **Public** | A fingerprint and the contents | Anyone who has the drop |

A **prediction** is a timed drop of one short text, recorded on Ethereum, numbered, and backed by a deposit. See below.

## Fingerprints

Every hash is SHA-256 over length-prefixed parts, so no two inputs can be confused:

```
H(tag, p1, p2, …) = SHA256( utf8("hashdrop/1/" + tag) ‖ 0x00 ‖ u32be(len p1) ‖ p1 ‖ u32be(len p2) ‖ p2 … )
```

A drop is a tree. The root is always a folder, and its name is the drop's title.

| Node | Hash |
| --- | --- |
| File | `H("file", salt, name, type, u64be(size), SHA256(bytes))` |
| Folder | `H("folder", salt, name, child1, child2, …)` in the order shown |
| Another drop | `H("drop", salt, name, root of that drop)` |

`salt` is 32 bytes. Without it, a short document such as "Yes" could be found by hashing guesses. The owner keeps one 32-byte `secret`; the salt of the node at index path `p` (`""` for the root, `"0"`, `"0/2"`, …) is `HMAC-SHA256(secret, utf8(p))`.

**Showing one document out of many.** Replace every other node with `{ "t": "hidden", "hash": … }`. The root still comes out the same, so a reader can check the one document and sees that others exist, not what they are.

A worked example: secret of 32 zero bytes, title `Example`, one `text/plain` file `yes.txt` containing `Yes` →
`594ddb367e0ca9aa055551b877931b4cff1e1e9f15f32ed0c5f256a2fc4764a5`

## The receipt

```ts
type Receipt = {
  hashdrop: 1;
  root: Hex;                  // 64 lowercase hex characters, no 0x
  level: "private" | "timed" | "public";
  createdAt: string;          // what the author's clock said. Never shown as proof
  secret?: Hex;               // owner's copy only. Stripped from everything shared
  tree?: Node;                // absent while sealed
  prediction?: { author: Hex; salt: Hex; text: string };  // instead of tree
  lock?: { round: number; opensAt: string; key: string; body: string };
  proofs: Proof[];
};
type Node =
  | { t: "file"; salt: Hex; name: string; type: string; size: number; hash: Hex }
  | { t: "folder"; salt: Hex; name: string; children: Node[] }
  | { t: "drop"; salt: Hex; name: string; root: Hex }
  | { t: "hidden"; hash: Hex };
type Proof =
  | { type: "bitcoin"; ots: string }   // base64 of an OpenTimestamps proof whose digest is the root
  | { type: "ethereum"; chainId: number; contract: string; id: string; block: number; tx: string };
```

A drop file, `<title>-<first 8 of root>.hashdrop.zip`, is an ordinary zip: `receipt.json`, `root.ots` when there is a Bitcoin proof, and the documents under `files/`. It opens without HashDrop. `root.ots` checks with the standard `ots` client.

A share link is `<app>#/d/<base64url(deflate(package))>`. The part after `#` is never sent to a server. Drops too big for a link are shared as the drop file, or from IPFS as `<app>#/ipfs/<cid>`.

## Time proofs

**Bitcoin, through OpenTimestamps (default).** The root goes to several public calendar servers, which combine many hashes into one Bitcoin transaction. Free, no wallet, no account. Confirmed in a few hours. The proof is checked against the block header from two independent block explorers.

**Ethereum (Base).** `HashDrop.sol`. Confirmed in seconds, costs less than a cent at December 2026 prices, needs a wallet. Used by predictions and certificates.

## Time locks

The body is the drop file, encrypted with XChaCha20-Poly1305 under a random key (24-byte nonce first). That key is encrypted with [tlock](https://github.com/drand/tlock-js) to a future round of the drand quicknet. When the round is published, by a group of independent organisations, anyone can derive the key. HashDrop can't open it early and the author can't stop it opening.

## Contracts

```solidity
contract HashDrop is ERC721 {
  struct Drop { address author; uint64 at; uint32 number; uint64 opensAt; uint64 openedAt; uint128 bond; uint64 block_; bytes32 root; }
  // number > 0 means it is a prediction: the author's 1st, 2nd, 3rd …

  uint256 public immutable MIN_BOND;
  uint64  public constant GRACE = 30 days;

  function idOf(address author, bytes32 root) public pure returns (bytes32);  // keccak256(abi.encode(author, root))
  function record(bytes32 root) external returns (bytes32 id);
  function predict(bytes32 root, uint64 opensAt, bytes calldata sealed_) external payable returns (bytes32 id);
  function open(bytes32 id, bytes32 salt, string calldata text) external;      // anyone, once opensAt has passed

  function drops(bytes32 id) external view returns (Drop memory);
  function count() external view returns (uint256);
  function countOf(address author) external view returns (uint256);
  function page(uint256 start, uint256 n) external view returns (bytes32[] memory ids, Drop[] memory);            // all, by index
  function pageOf(address author, uint256 start, uint256 n) external view returns (bytes32[] memory, Drop[] memory);
  function stats(address author) external view returns (uint32 made, uint32 opened, uint128 bonded);

  function mint(bytes32 id) external;                       // author only. tokenId = uint256(id)
  function list(uint256 tokenId, uint256 price) external;   // price 0 removes the listing
  function buy(uint256 tokenId) external payable;           // exact price, all of it to the seller
  function priceOf(uint256 tokenId) external view returns (uint256);
  function owed(address) external view returns (uint256);   // money a push payment could not deliver
  function withdraw() external;

  event Recorded(bytes32 indexed id, address indexed author, bytes32 indexed root);
  event Predicted(bytes32 indexed id, address indexed author, bytes32 indexed root, uint32 number, uint64 opensAt, bytes sealed_);
  event Opened(bytes32 indexed id, address indexed author, bytes32 salt, string text, bool onTime);
  event Listed(uint256 indexed tokenId, uint256 price);
  event Sold(uint256 indexed tokenId, address from, address to, uint256 price);
}

contract Releases {   // anyone can announce; readers only look at the publisher they trust
  mapping(address => bytes) public latest;
  function announce(bytes calldata signedManifest) external;
  event Announced(address indexed publisher, bytes signedManifest);
}
```

- Ids include the author, so nobody can take a drop by copying its hash out of the mempool. The same root can be recorded by several people; the earliest is the interesting one.
- A prediction's root is `H("prediction", author (20 bytes), salt, utf8(text))`. The contract recomputes it in `open`. Because the author is inside, copying someone's sealed prediction gives you something that can never open.
- Example: author `0x1111…11`, salt `22…22`, text `Rain on Tuesday` → `60cf5ad92246290575963aa2bcacd9fe6852a9b6c7c87a160963d25b37fec60c`.
- `sealed_` is the time-locked `{ salt, text }`, at most 2,048 bytes, stored in the event. It is on chain so the author can't make a wrong prediction disappear by taking a file offline. `block_` lets a client fetch that one event from any RPC without scanning.
- `opensAt` must be 1 hour to 5 years away.
- Opened within `GRACE`: the deposit goes back to the **author**, whoever sent the transaction. Later: it still opens, but the deposit stays in the contract for good. Nobody can withdraw it.
- `stats.opened` includes late ones. `stats.bonded` counts deposits until a prediction is opened, so it includes those already lost by being more than `GRACE` late.
- The contract can't check what is inside `sealed_`. A client should read the locked round from it, warn if that is later than `opensAt`, and count due, unopened predictions as part of the record.
- Payments are sent with at most 50,000 gas. If one fails, the amount is added to `owed`.
- No owner, no fee, no upgrade, no pause.
- A certificate (the NFT) can be sold. Authorship can't: `author` never changes and the prediction record follows the author, so nobody can buy a track record. Any transfer removes the listing.
- `tokenURI` is fully on chain: JSON with an SVG drop mark, ink on a paper square so it shows on light and dark pages.

## Keeping predictions honest

The trick to beat: make many predictions, or use many accounts, then show off only the one that came true. Ideas we compared are in [sybil-resistance.md](sybil-resistance.md). What is built:

1. **Numbered.** "Prediction 3 of 41" is part of the record. You can't show one without showing how many there are.
2. **They open themselves.** The time lock and the on-chain copy mean anyone can open a prediction after its date. The author can't keep quiet about the misses.
3. **A deposit.** Each prediction ties up money until it opens, so running a thousand accounts means tying up a thousand deposits. What can't be opened loses its deposit.

This makes cheating slow, costly and visible. It does not prove one account is one person, and the app must say so where a record is shown.

## Updates

The app is a set of files with a fixed content address (CID). A given copy never changes.

A release is a manifest signed with the publisher's Ed25519 key, whose public half is built into the app:

```ts
type Manifest = { version: string; date: string; cid: string; notes: string[]; files: { name: string; size: number; sha256: Hex }[]; previous?: string };
type SignedManifest = { manifest: string /* exact JSON text that was signed */; signature: Hex };
```

The app looks for the newest valid manifest in several places (`Releases.sol`, IPNS, GitHub). Because the manifest is signed, none of them has to be trusted; the worst they can do is stay silent. If one is newer, the app says so and lists what changed. It never downloads or runs new code by itself. Choosing "Open" loads the new CID in a new tab and offers to copy your drops over, because a different CID is a different origin with its own empty storage. Every source holds the same text, `{ manifest, signature }` as JSON; the IPNS name points at that file, not at the app. `previous` is the CID of the release before. [releasing.md](releasing.md) covers making a release and how drops move.

## The drop mark

A picture of a root, so two can be told apart at a glance. Four rings of 16 segments; bit `i` of the first 8 bytes of the root (most significant bit first) turns on segment `i % 16` of ring `floor(i / 16)`, inner ring first, segment 0 at 12 o'clock, clockwise. View box `0 0 100 100`, ring radii 14, 23, 32, 41, stroke width 6, butt caps, each segment 22.5° with a 4° gap centred on its boundary. A centre dot of radius 5. It is a hint, not a check: verifying always compares the full hash.
