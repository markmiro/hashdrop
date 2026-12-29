# HashDrop contracts

Two contracts, described in [docs/SPEC.md](../../docs/SPEC.md):

- `HashDrop.sol` records fingerprints and predictions, opens predictions, and handles certificates (NFTs) and their sale.
- `Releases.sol` holds update notices.

**They are not deployed anywhere, and nobody outside this project has reviewed them.** Only the local test chain exists.

## Use

| Command | What it does |
| --- | --- |
| `pnpm build` | Compiles, and writes the ABIs to `src/abi.ts` |
| `pnpm test` | Runs the tests |
| `pnpm typecheck` | Compiles, then checks the types |
| `pnpm chain` | Starts a local chain on port 8545 with example drops |
| `pnpm gas` | Prints the cost table below |

```ts
import { deployments, hashDropAbi, releasesAbi } from "@hashdrop/contracts";
const { hashDrop } = deployments[31337];
```

`pnpm chain` always puts the contracts at the same addresses. Ids and dates change on every start, because the examples are dated back from now. They cover every state a prediction can be in: sealed, opening in 5 minutes, opened on time, opened late, due, due for so long that the deposit is lost, and sealed with junk so it can never be opened. The sealed ones use the real time-lock network, so opening one from the app works, but needs an internet connection. There is no example update notice, because that needs the publisher's key.

## Test vector

A prediction's root is `H("prediction", author, salt, text)`.

| | |
| --- | --- |
| author | `0x1111111111111111111111111111111111111111` |
| salt | `0x2222222222222222222222222222222222222222222222222222222222222222` |
| text | `Rain on Tuesday` |
| root | `0x60cf5ad92246290575963aa2bcacd9fe6852a9b6c7c87a160963d25b37fec60c` |

The tests make and open this one on the contract. They also compare the contract with `packages/core` on empty, long, emoji and odd text.

## How much text fits

The time lock adds 359 bytes, and the salt and JSON around the text add 85. That is 444 of the 2,048 bytes, leaving **1,604 bytes of text**. 280 four-byte emoji such as 🎯 take 1,120, so they fit (1,564 bytes sealed). Two things to know:

- Some emoji are much longer. 👨‍👩‍👧‍👦 is 25 bytes, and 280 of those don't fit.
- JSON writes quotes, backslashes and line breaks as two bytes, and other control characters as six. Check the length of the sealed bytes, not of the text.

## Cost

Measured with `pnpm gas`, at 0.006 gwei (Base's gas price on 27 December 2026) and $1,577 per ETH (the same day). For other prices: `pnpm gas <gwei> <dollars per ETH>`.

| Call | Gas | Dollars |
| --- | ---: | ---: |
| `record` | 149,089 | 0.0014 |
| `predict`, 33 bytes of text | 189,318 | 0.0018 |
| `predict`, 1,120 bytes of text | 215,557 | 0.0020 |
| `open`, 33 bytes of text | 54,189 | 0.0005 |
| `open`, 1,120 bytes of text | 80,842 | 0.0008 |
| `mint` | 73,074 | 0.0007 |
| `list` | 47,844 | 0.0005 |
| `buy` | 68,003 | 0.0006 |
| `announce`, 1,500 bytes, replacing an earlier one | 301,718 | 0.0029 |

- An account's first `record`, `predict` or `announce` costs more, because its storage starts empty.
- `predict` also takes the deposit, 0.002 ETH ($3.15), which comes back when it opens on time.
- Base adds a fee for posting data to Ethereum. That day it was at most $0.00002 for the largest of these. It rises when Ethereum is busy.

## Deploying

Not done yet. The key is read from Hardhat's encrypted keystore. Don't put it in a file or an environment variable; a variable with the same name would be used instead of the keystore.

```sh
pnpm hardhat keystore set HASHDROP_DEPLOYER_KEY     # asks for a password, then the key
pnpm run deploy --network baseSepolia               # or base. `pnpm deploy` is a different, built-in command
```

It deploys both contracts with a smallest deposit of 0.002 ETH, and prints the lines to add to `src/index.ts`. The contracts have no owner, so the deploying account has no power over them afterwards.

Before using Base with real money: have someone else review the contracts, try them on Base Sepolia, and publish the source on a block explorer. No command for that last step is set up here.

## Review

We attacked our own contract and wrote a test for each attack that could be tested. To check the tests themselves, we also broke the contract in 20 ways, one at a time (skipping a check, paying the wrong person, moving a limit by one second). The tests failed all 20 times. This is not a substitute for an outside review.

### Attacks that don't work

| Attack | Why not |
| --- | --- |
| Copy a root from a waiting transaction and record it first | The id includes the author, so both are kept |
| Copy someone's sealed prediction | The author is inside the hash, so the copy can never be opened, and its deposit is lost |
| Open early, twice, or with other text | Each is checked |
| Refuse the returned deposit, burn gas or send back a huge reply, so your miss can't be opened | Paying is capped at 50,000 gas and its reply is ignored. If it fails, the money waits in `owed` |
| Open with too little gas, so the author isn't paid | The money goes to `owed`, or the whole transaction fails |
| Call back into the contract while being paid | Everything is written down before any money moves |
| Raise the price just before someone buys | The payment must match the price exactly, so the purchase fails |
| Buy at an old price after the certificate changed hands | Any transfer removes the listing |
| Sell a good record | `author`, the numbers and the deposit don't move with the certificate |
| Make so many predictions that the number starts again | It takes 4,294,967,296, and then it fails instead of starting again |

### Risks we accept

**About records**

- **An author can seal junk, or lock it to a later date than they claim.** Then only they can open it, and they may do so only if they were right. The contract can't look inside. It costs them the deposit, and the prediction stays on their record as unopened. So the app must count due, unopened predictions as part of the record. The locked date can be read from the sealed bytes at any time (`lockedUntil` in `packages/core`), so the app can warn early. Junk under a correct date shows only when the date comes.
- **Someone can predict what has already happened.** Always show when a prediction was made.
- **Nobody is paid to open other people's predictions.** Anyone can, but they pay the gas.
- **Records are per chain and per contract.** The same account can have a different record on another chain. The app should use one, and say which.
- **Accounts can be sold**, and one person can have many. See [sybil-resistance.md](../../docs/sybil-resistance.md).
- **Plain records are nearly free**, so a list of everyone's drops can be flooded. Predictions need a deposit each, so a list of those is harder to flood.

**About money**

- **Deposits can be lost for reasons that aren't the author's fault.** If the time-lock network stops, only someone with the original text and salt can open the prediction. If nobody opens it within 30 days, the deposit is gone. Lost deposits, and ETH forced into the contract, stay there for good.
- **`bonded` can include lost deposits.** The contract isn't told when 30 days pass, so a deposit counts until the prediction is opened, even late.
- **A contract that can't receive ETH can't collect what it is owed.** `withdraw` pays only the account that calls it.
- **A sale can be staged.** Someone can buy from themselves with a second account, so a past price proves nothing.
- **Listings don't expire.** They stay at the same price in ETH until they are changed, sold or moved.

**About the chain**

- **Base decides the order and time of transactions.** Its operator is a company, which can delay a transaction and has some freedom over timestamps. That matters for seconds or minutes, not days.
- **There is no way to fix a bug.** No owner also means no pause and no upgrade. A fix is a new contract, with new records.
- **Opened text can contain anything**, including HTML and characters that reverse the reading order. The app must show it as plain text.
