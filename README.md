# HashDrop

Prove you had a document on a date, without showing it until you choose to.

HashDrop works out a fingerprint of your documents and records it in the Bitcoin blockchain. Later you can show the documents, all or some of them, and anyone can check that they match and when they were recorded. There is no HashDrop server and no account.

![A drop in HashDrop, with its proof, its documents and what to share](docs/images/drop.png)

**Status:** the app and website work from source. Nothing is released yet, and the contract for predictions and certificates isn't on a public network.

## Run it

You need Node 22.18 or newer, and pnpm.

```sh
pnpm install
pnpm dev          # the app
pnpm dev:site     # the website and docs
pnpm chain        # a local Ethereum with example predictions, for Predict and certificates
```

With the app running, open `#/test` for every part of the interface in every state: empty, long, nested, broken, phone, dark, slow motion, right to left.

## Test it

```sh
pnpm typecheck
pnpm test                                # format, contracts, app
pnpm --filter @hashdrop/app e2e          # real browsers: the main flows, and every test page checked for faults
pnpm --filter @hashdrop/app e2e:updates  # two versions on an offline IPFS node, and moving between them
LIVE=1 pnpm --filter @hashdrop/core test # also uses the real Bitcoin timestamp and time lock networks
```

## What's where

| | |
| --- | --- |
| `packages/core` | The format: hashing, sealing, timestamps, checking |
| `packages/contracts` | Predictions, certificates and release notices, in Solidity |
| `packages/brand` | Logo, drop marks and colors |
| `apps/app` | The app: a static page for IPFS, any web server, or one HTML file on disk |
| `apps/site` | The website and docs |
| `scripts/release` | Builds and signs a release. It publishes nothing |
| `tools/check-drop.py` | Checks a drop without any of the above |

Read [docs/SPEC.md](docs/SPEC.md) for the format and [docs/sybil-resistance.md](docs/sybil-resistance.md) for how predictions resist people who make hundreds and show the one that came true. [docs/releasing.md](docs/releasing.md) covers releases and updates.

## License

[MIT](LICENSE)
