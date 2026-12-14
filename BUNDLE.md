# App bundle

Every build also packs the game into one zip that a TrueAIGaming app can download, keep on the phone and play
offline, the way a ROM app keeps its games. Apple's App Review guideline 4.7 and Google Play both allow an app to
offer HTML5 games this way. The live site is unchanged: the zip is a copy of the same built files.

## What a deploy serves

| Address | What it is |
| --- | --- |
| `/bundle/manifest.json` | The bundle's manifest, plus `file` (the zip's name), `zipSize` and `sha256` so the app can check its download. |
| `/bundle/<id>-<version>-<build>.zip` | The whole game. The same `manifest.json` sits at the zip's root, then every file of `dist/`. |

The manifest:

| Field | Meaning |
| --- | --- |
| `format` | Manifest layout version (1). |
| `id` | The game's id, the same as on TrueAIGaming.com (`games.json`). |
| `title` | Name to show. |
| `version`, `build` | `package.json` version and the short commit. An app treats a new `build` as an update. |
| `channel` | `production`, `preview` or `local`. An app should only offer `production` bundles to players. |
| `builtAt` | When it was built. |
| `entry` | The page to open, relative to the zip's root (`index.html`). |
| `orientation` | `landscape`, `portrait` or `any`. |
| `ageRating` | Age rating for the app's catalog (set in `bundle.config.json`). |
| `size`, `files` | Bytes on the phone once unpacked, and how many files. |
| `online` | Features that need the internet. Everything else plays offline. |
| `hosts` | Other sites the game's code talks to (for those online features or links). Not loaded at start. |
| `hostMessages` | Messages the game sends to, or expects from, the page that frames it (see below). |

## Making one

`npm run build` runs `scripts/make-bundle.mjs` last. It needs Node only, no packages. To pack an existing `dist/`
again: `node scripts/make-bundle.mjs`.

Before packing it checks the build. Anything `index.html` or a stylesheet loads from another site, or from the
server's root (`/x` in place of `./x`), would break once the game runs from a folder on the phone. If it finds one, it
names it and writes no bundle, and the website deploy still goes ahead. Add `--strict` to make that an error.

Web-only extras in `index.html` can be wrapped in `<!-- app-bundle:remove -->` and `<!-- /app-bundle:remove -->`.
They stay on the website and are left out of the zip.

## What the app has to do

- **Serve the unpacked folder** from one local address (a custom scheme or a local server) and open `entry`. All
  paths inside are relative, so any folder name works. Each game keeps its saves in its own `localStorage` keys, with
  a prefix of its own, so several games can share one address without clashing.
- **Saves stay on the phone.** An app's web view keeps `localStorage`, unlike a framed page in iPhone Safari.
- **Talking to the game.** On the website, the play page and the game trade `tag:` messages (`postMessage`). The game
  only accepts them from TrueAIGaming.com, so inside an app they are simply not answered and the game plays on its
  own. For account saves, online play or a Leave button that returns to the app's catalog, the app's own page will
  have to answer them, and the game will need to accept the app's address. `hostMessages` in the manifest lists them.
- **Purchases** inside a game have to use Apple's and Google's in-app purchase in the app.

## Super Star Party

- **Plays offline:** parties with CPU players in the empty seats, every board and minigame, music and saves.
- **Needs the internet:** playing with friends on other phones (the party relay).
- **Analytics:** the Google tag is wrapped in `app-bundle:remove`, and Vercel analytics only starts on the website
  (`onWebsite` in `src/analytics.ts`), so a bundle sends nothing.
- **Age rating** `4+` in `bundle.config.json` is a placeholder until it is chosen for the app.
