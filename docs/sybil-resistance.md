# Keeping predictions honest

## The cheat

Predict "up" from one account and "down" from another. Wait. Delete or ignore the wrong one, and show the right one as proof of foresight. With ten accounts and three yes/no questions you will have a "perfect record" somewhere.

There are two versions:

- **One account, many predictions**, showing only the hits.
- **Many accounts** (a sybil attack), showing only the best account.

## Ideas

| # | Idea | Stops one account | Stops many accounts | Cost to honest people | Decentralized |
| --- | --- | --- | --- | --- | --- |
| 1 | **Numbered record**: every prediction shows its place, "3 of 41" | Yes | No | None | Yes |
| 2 | **Self-opening**: a time lock plus an on-chain copy, so misses come out too | Yes | Partly: the other accounts' misses are public, but nobody knows they're linked | None | Yes |
| 3 | **Deposit** returned when it opens | Partly | Makes it cost money, in proportion to the number of accounts and how long they wait | Money tied up, then returned | Yes |
| 4 | **Proof of personhood** (World ID, Human Passport): one record per human | – | Yes, as far as you trust the checker | Scans, ID checks, or a score run by a company | Partly |
| 5 | **Vouching**: friends or a known account link to your record | – | Partly; rings of fakes can vouch for each other | Needs people who already use it | Yes |
| 6 | **Burned fee per prediction** | Partly | Yes, in proportion | Costs honest people most, since they never get it back | Yes |
| 7 | **Puzzle** (proof of work) | – | Barely. A cheater's computer is no slower than yours | Hot phone, slow page | Yes |

## What we built: 1 + 2 + 3

Each covers a hole in the others. Numbering is useless if the misses stay sealed. Self-opening is useless if a new account is free. A deposit alone lets you show only your hits.

They also cost an honest person nothing in the end: the deposit comes back when the prediction opens, right or wrong.

**What faking a record takes.** To be sure of one account with *k* yes/no calls all right, you need about 2^k accounts and k deposits in each. At a deposit of 0.002 ETH:

| Perfect record of | Accounts needed | Deposits tied up |
| --- | --- | --- |
| 1 | 2 | 0.004 ETH |
| 3 | 8 | 0.048 ETH |
| 5 | 32 | 0.32 ETH |
| 10 | 1,024 | 20.48 ETH |

That is when all the calls are open at once. Made one after another, the losing accounts can stop early, so the most tied up at any moment is one deposit per account still in the running.

So a single right call proves very little, and the app says so. A long record is expensive to fake.

## What this does not do

- It doesn't prove that one account is one person. Someone rich and patient can still cheat, and gets the deposits back.
- It doesn't judge who was right. Readers do. A vague prediction is still vague.
- It doesn't stop someone selling the private key of an account with a good record.

## Left for later

Idea 4 as an option, not a requirement: an account could attach a personhood proof, and the record would show it next to the numbers. It is left out now because each provider is a company you'd have to trust, and because it isn't needed for the record to mean something.
