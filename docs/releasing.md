# Releasing, and how copies find out

Nothing has been released yet. The repo trusts a **development key** whose private half is in `scripts/release/test/`, so an app built today says "This is a development build" on its Updates page.

## Once: make the key

```sh
pnpm release:key
```

It writes `~/.config/hashdrop/release-key.json`, readable only by you, and prints the public half. Put that in `releases/publisher.json` as `key` (leave `developmentKey`) and commit.

Every copy of the app trusts the key it was built with, for good. If the key is lost, nobody can tell those copies about another version. If it's stolen, the thief can announce a bad one, though people still have to choose to open it. Keep a second copy offline.

The same file says where copies look for news. Blank means "not set up", and the app shows it that way.

| Field | What it is |
| --- | --- |
| `github` | Address of `releases/latest.json` |
| `ipns` | An IPNS name (`k51…`) that points at that file. Not at the app: an address whose app changes is what we're avoiding |
| `ethereum.publisher` | The account that calls `announce` on `Releases.sol`. The contract's own address comes from `packages/contracts/src/index.ts` |

## Each time

1. Raise `version` in the root `package.json`.
2. Write what changed in `CHANGELOG.md` under `## <version>`. People decide from these lines.
3. Commit, then run `pnpm release`.

It refuses if the key is missing, is the development key, or isn't the one the app trusts; if anything is uncommitted; if the version is out already; or if there are no notes.

It builds the app twice, once here and once from a clean copy of the commit with packages from the lockfile, and stops unless both come out with the same address. Then it fills `release/<version>/`, and writes `releases/latest.json` (the signed notice) and `apps/site/src/data/release.json` (for the website).

`pnpm release --dev` does the same with the development key, builds twice in place, skips the checks, and keeps everything inside `release/`.

**It publishes nothing.** It prints these steps with the values filled in:

1. **Put the app on IPFS.** `ipfs dag import` the `.car` file on a node that stays on, or upload it to a pinning service that accepts CAR files. Open it once at `https://<address>.ipfs.inbrowser.link/`. If nobody keeps it online, nobody can open it, so two places are better than one.
2. **Commit, tag, and add the files to a GitHub release.** The website links to them there.
3. **Tell the copies already out there**, only after step 1 works. Pushing `releases/latest.json` to `main` reaches the ones that ask GitHub. Update the IPNS name, and keep that node running, because names expire unless they're refreshed. Call `announce` on `Releases.sol`.

The three carry the same signed text. A copy uses the newest one it can verify, so one working place is enough.

## What the app knows about itself

Its version, because that's in the build. Not its own address: that is computed from the files, so it can't be inside them. The Updates page compares the address in the browser's bar with the signed notice for its version and says whether they match. That can catch a wrong link. It can't catch a gateway that sends altered files, because altered files can say anything. To rule that out, use your own IPFS node, or download the HTML file and check its SHA-256.

## What a copy can be fooled about

| Someone who controls | Can | Can't |
| --- | --- | --- |
| One of the places it asks | Keep quiet, or repeat an old notice | Fake one, or make the app forget a newer one it has seen |
| All of them | Hide a new version. After 30 days without any signed notice the app says so. An old one repeated looks like "nothing new" | Same |
| The gateway | Send altered files. True of any website | Change what your own node or a downloaded file shows |
| The publisher's key | Announce a bad version | Make a copy change by itself |

## No service worker

A service worker would let the app open offline from its IPFS address. It also decides which code runs on the next visit, and browsers update service workers on their own schedule. At a fixed IPFS address the files can't change, but the same build also gets served from ordinary web addresses, where a worker could bring in new code without asking. We couldn't show that never happens, so there isn't one. For offline use, download the one-file app.

Serving the app from an ordinary web address means whoever runs it can change it. The app says that on the Updates page.

## Moving drops to a new version

A new version has a new address, and a browser keeps storage apart by address, so it starts empty. "Open" opens it in a new tab and the two talk through `postMessage` (`apps/app/src/lib/handoff.ts`):

1. The old copy makes a random one-time code and opens `<new address>#/move/<code>/<old address>`. The part after `#` isn't sent to any server.
2. The new tab says hello to the tab that opened it. The old copy answers with how many drops there are and how big.
3. The new tab asks the person, showing the old copy's address.
4. On yes, it asks for one drop at a time. Documents are passed as handles, not read into memory. Moving 400 MB used under 100 MB in either tab, in Chromium.
5. Each drop is checked against its fingerprint and saved before the next. Nothing is deleted from the old copy, and drops already in the new one stay.

Colors, light or dark, and "only when I ask" come along where nothing was chosen yet. The IPFS storage and Ethereum server settings don't: they can hold passwords, and a hostile sender could use them to point the app at itself. Whether Bitcoin has confirmed a drop isn't copied either. The new copy checks that itself.

Later versions must keep understanding `move/1`, or old copies can't move to them.

### What a hostile page could try

| It could | Why it doesn't work |
| --- | --- |
| Open or frame the app and ask for the library | The old copy listens only during a move that someone started by pressing Open, and only to the tab it opened itself, at the exact address it opened, with the one-time code. It answers nobody else |
| Take over the new tab before the drops arrive | Every message names the address it's for. If the tab is somewhere else, the browser doesn't deliver it |
| Open the app and push drops in | Nothing is saved before a yes. The question shows the sender's address as the browser reports it, and says to agree only if you just pressed Open there |
| Hide that question under something else in a frame | Inside a frame the app refuses to receive |
| Get a yes, then send forgeries | Each document is hashed and each drop must add up to its fingerprint, or it's left out. "Proven" claims are ignored. Nothing it sends can replace or delete your own drops. It can add real drops of its own making, which you'd have to remove |
| Send more than it said | The count and total size in the question are the limits |

What this can't protect against: a gateway that serves an altered new version would receive the drops. That's why the new version opens through the gateway you already use, if it gives each site its own address. Otherwise it opens through `inbrowser.link`.

### When the tabs can't talk

A blocked tab, a tab closed too early, or a gateway that puts up its own check page: the app then shows the way by hand, which is to save a backup, open the new version, and open the backup there. A backup holds your own drops, not ones you kept from other people.

When we tried `dweb.link` on 27 December 2026 it showed a "Just a moment" page that cuts the link between tabs, so expect this there. `inbrowser.link` couldn't be reached from the computer this was built on, so moving through any public gateway is **untested**.

### Addresses that share storage

At `https://ipfs.io/ipfs/<address>/`, every site on that gateway is one site to the browser, and any of them can read the others' storage. The app detects `/ipfs/` and `/ipns/` paths, says so on every page, and for `/ipfs/` offers to move to `https://<address>.ipfs.<gateway>/`.

### From a file on disk

Tested with Playwright's builds of Chromium, Firefox and WebKit on a Mac. Safari itself wasn't tested, and it can differ from WebKit.

- Drops are still there after a reload and after quitting the browser, in all three.
- In all three, every page opened from disk shares one storage. So a newer HTML file finds your drops by itself, and any other HTML file you open from disk could read them too.
- In WebKit's private windows nothing can be saved. The app says so.

## Tests

```sh
pnpm --filter @hashdrop/release test    # the script's checks, keys and signatures
pnpm --filter @hashdrop/app test        # where a copy looks, with a real IPNS name on an offline node
pnpm --filter @hashdrop/app e2e:updates # two versions at real addresses on an offline IPFS node, in three browsers
```

The browser tests build two versions, serve them from [Kubo](https://github.com/ipfs/kubo) on this computer, and cut off every other network. They need `pnpm --filter @hashdrop/app exec playwright install` once.
