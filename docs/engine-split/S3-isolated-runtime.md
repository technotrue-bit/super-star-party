# S3: isolated minigame runtime (control_lab, behind `?mgIsolate=1`)

Status: draft. Stacked on S2 (`engine-split-s2-shared`). Offline only.

## What runs where

| Piece | Where | Notes |
| --- | --- | --- |
| MINI GAME TIME card, VS splash | board (unchanged) | Double as the loading screen. The iframe is preloaded when the card shows. |
| Board renderer | board | Paused during the round: `world.paused`, the canvas is shrunk to 1x1. The WebGL context is kept (S0 decision), not lost. Resumed with a refit when the result lands. |
| Host | `src/minigameHost/` | `flag.ts` (tiny, always in the boot chunk) and `host.ts` (lazy chunk, only fetched when an isolated round happens). |
| Runtime page | `mg/index.html` → `packages/mg-runtime/src/page/` | Own Vite build (`vite.mg.config.ts`), so the board's chunks are not re-split. |
| Countdown | iframe | 3-2-1-GO on ticks (`COUNTDOWN_TICKS = 168`, same 2.8 s as `settings.minigameCountdown`). |
| Results / payout | board | From the validated `MgResult`. |

## Flow

1. `turnLoop` picks the minigame. If `isolatedFor(id, online=false)`, the hidden iframe is mounted (`sandbox="allow-scripts allow-same-origin"`, same origin, `./mg/index.html?b=<build>&mg=<id>`).
2. The frame posts `ready{id:""}`. After the VS splash, the host posts `MgStart` (contract v1: roundId `turn:round`, `roundSeed`, seats, format, CPU skill, `timeLimitSec`).
3. The frame posts `ready{id}` once set up, then `sfx` and `music`. The board's audio engine plays them, so there is only one audio context.
4. The frame posts `result`. The host checks `isCurrent` and `validateResult`, tears down the iframe, resumes the board, then the minigame screen shows its normal results.

## Default path

There is no flag, no online play, or the game is not in `ISOLATED_MINIGAMES`. The code path is the same as before: no iframe and no host chunk download. The goldens (15/15) and the existing control_lab probes still pass.

## Known gaps (later steps)

- Crash: the board goes home with no payout. Replay-once and the 3-coin fallback are S4. There is no heartbeat watchdog yet.
- No practice beat, no held-through-GO keys and no TAP cooldown ring in the isolated path.
- Autoplay is not handed to the iframe.
- `control_lab` exists twice. The old copy in `src/minigames` serves the default path. S12 deletes it.

## Test

- `npx vitest run`: includes `packages/mg-runtime/test/legacy.test.ts` and `tools/mg-isolate.test.ts`.
- `SSP_URL=http://127.0.0.1:5270/ SSP_SHOTS=shots node tools/probe-mg-isolate.mjs` (add `SSP_VIEW=phone` for the phone layout). This is the Playwright smoke: preload, splash, board paused, a keyboard hold reaching the iframe, result, resume, and the default path creating no iframe.
