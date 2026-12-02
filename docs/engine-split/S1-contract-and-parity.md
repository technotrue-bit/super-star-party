# Engine split S1: contract, parity recordings, runtime stub, boundary check

Plan: `engine-split-PLAN.md` (GameDev, 2026-12-02), slice S1. Joey approved S1 on 2026-12-02 10:31 AM ET.
**No gameplay change.** No game moved, nothing in `src/` edited. Do not merge without Joey's "Merge".

## What is in this slice

| Piece | Where | What it does |
|---|---|---|
| Contract | `packages/contract` (`@ssp/contract`, npm workspace, zero deps) | `MG_CONTRACT_VERSION = 1`; message types `MgStart`, `MgInput` / `MgStamped` (tick-stamped, seat-aware), `MgResult`, `MgCrash`, `hb` heartbeat, `sfx` / `music`, `hash`, `frame`, `view`, `abort`; validators for every message; crash policy; sim hash; `dmath`; `mulberry32` + `roundSeed` (bit-identical to today's `minigameDie`). |
| Parity goldens | `tools/parity/*`, `tools/golden/mg-<id>-seed7.json` | Today's 15 minigames run headless, recorded, and replayed by `npx vitest run tools/parity` (part of `npm test`). |
| Runtime stub | `packages/mg-runtime` (`@ssp/mg-runtime`) | Speaks the contract: `ready`, fixed-step loop (1/60 s, at most 5 steps a frame), heartbeat, offline input queue, online lockstep gate (`frame.toTick` + host input log), sim hash, `sfx` / `music`, exactly one validated `result`, crash reporting by phase, time-limit `forced` result. A stub game with failure modes. No real game or renderer wired in. |
| Boundary check | `tools/check-boundaries.mjs`, `npm run check:boundaries` | Enforces the rules today's code already meets; reports today's couplings (see below). |

## Crash policy (Joey, 12/2), as code

`packages/contract/src/crash.ts`:
- Attempt 1 crashes: replay once (`decideCrash` gives `replay`, attempt 2). The replay seed is `attemptSeed(seed, 2)`: the round seed mixed with the attempt number, so the layout is fresh and every peer derives the same one. Attempt 1 keeps today's seed unchanged.
- Attempt 2 crashes: `fallback`, a flat 3 coins for every seat (`crashFallback`). `ignoresCoinMultiplier`, `ignoresPackBonus` and `awardsMinigameWin: false` are policy constants; the board's payout code reads them in S4.
- Applied once per round: `createRoundLedger().claim(roundId)` returns true only the first time.
- Free play: second crash returns `menu`, no coins. Version mismatch returns `refresh`, not a replay.

## dmath

`packages/contract/src/dmath.ts`. `dsin`, `dcos`, `datan2` and `dhypot` are bit-for-bit the S0 versions that matched on Joey's iPhone 13 Pro Max, Linux WebKit and Chromium. The test reproduces hash `5197ebdc`. Also new: `dtan`, `datan`, `dexp`, `dlog`, `dpow`, `dcbrt`, built only from `+ - * /`, `sqrt` and `floor`.
Each function has 2,000 golden vectors (`fixtures/dmath-vectors.json`, compared as a float64 byte hash) and an error budget against native `Math`. The worst measured error is 6.6e-10 for sin and cos (budget 1e-6). The S0 polynomial can overshoot 1 by under 7e-10 (`dcos(0) = 1 + 6.6e-10`), so clamp before any acos-style use. The goldens pass on Node 20.19 (CI) and Node 24.

## Parity goldens: how they are made

`tools/parity/harness.ts` runs one game in Node with happy-dom and a no-op 2D canvas, with no renderer, board or minigame screen. It is fixed to:
- **Seed:** `roundSeed(7, 1, 0)` = `3597638076`. That's match seed 7, turn 1, first minigame of the turn. It is the seed the live screen hands `ctx.rng`.
- **Seats:** pip, bounce, glimmer and tusk. Seat 0 is `local`, and seats 1-3 are `cpu`. Autoplay is on (`src/core/debug` is mocked to `isAutoplay() = true`), so the game's own CPU code drives all four seats, exactly as the probes' autoplay does.
- **Clock:** fixed dt 1/60 per tick. Each tick makes the same calls as the screen's play phase: avatars `update`, TAP cooldown unless the game ticks it, `minigame.update(dt)`, then the time-limit net with today's `forcedRanking`.
- **Rapier:** loaded before setup for the 3 contact games, as the screen does.
- **Ambient calls:** `Math.random`, `performance.now` and `Date.now` get seeded or tick-driven stand-ins during the run. Each call is counted by caller file. Repo files are flagged in `notes` and compared by the test.
- **Test-only mocks:** `src/core/debug` and `src/main` are mocked because importing them boots the renderer. `src/minigames/index` is mocked to an empty list, because `framework.ts` eagerly imports every game, and under a fresh module graph that races the framework-to-game import cycle. That eager import is the coupling S3 removes. Games only call `registerMinigame` at load.

**Recorded every 30 ticks:**
- `sim`: the contract's generic sim hash, rolling. It covers tick, rng draws, HUD scores, and each avatar's x, y, z and yaw at 1e-2. **This is the port gate.**
- `scene`: a stricter hash of every Object3D's local transform and visibility at 1e-2. It covers arena state such as balloons, pipes and cards.

**Recorded once:** the result (finished, forced, end tick, ranking, coinWinners, scores, final hashes, rng draws), the announce, sfx and HUD-tag event log with its hash, and the ambient-call audit.

**Commands:**
- Record (review the diff!): `SSP_PARITY_RECORD=1 npx vitest run tools/parity`
- One game: `SSP_PARITY_ONLY=pipe_puzzle npx vitest run tools/parity`

**Proof that the goldens are today's behaviour:**
1. `tools/parity/browser-crosscheck.mjs` runs the REAL minigame screen in Chromium on the dev server. It uses seed 7, autoplay, `?fixedstep=1` and `__SSP__.advance`, which steps 1/60. **15 of 15 final rankings equal the headless goldens.**
2. The goldens replay identically across processes, on Node 20.19.0 and Node 24.
3. A 10 ms timing tweak in memory_match (`TARGET_T` 0.3 to 0.31) fails the test.

### Coverage per minigame

All 15 run headless to a natural finish. None needed the safety net, and no setup or update errors occurred. "Full" here means the CPU/autoplay path, end to end, with per-30-tick hashes.

| Game | Coverage | Ranking | coinWinners | End tick | Samples | rng draws | Rapier | Notes |
|---|---|---|---|---|---|---|---|---|
| balloon_pop | full | 3,1,0,2 | - | 1681 | 58 | 8845 | - | |
| bumper_balls | full | 1,3,2,0 | - | 1000 | 35 | 293 | yes | `src/ui/confetti.ts` makes 630 Math.random calls (DOM confetti, cosmetic) |
| cake_dash | full | 1,2,0,3 | - | 592 | 21 | 593 | - | |
| chalk_trails | full | 3,0,2,1 | - | 2844 | 96 | 1210 | - | |
| coin_cannon | full | 3,2,0,1 | - | 1176 | 41 | 233 | - | |
| coin_grab | full | 1,3,2,0 | - | 1801 | 62 | 1781 | yes | confetti, as bumper_balls |
| crank_coaster | full | 1,2,3,0 | - | 2549 | 86 | 808 | - | |
| drum_solo | full | 1,0,3,2 | - | 660 | 23 | 5093 | - | |
| memory_match | full | 2,3,0,1 | - | 1435 | 49 | 93 | - | |
| pie_flick | full | 3,1,2,0 | - | 3121 | 106 | 1196 | - | |
| pipe_puzzle | full | 0,3,2,1 | - | 1609 | 55 | 3055 | - | |
| push_of_war | full | 3,0,2,1 | 3 | 722 | 26 | 2 | yes | 1v3; only 2 rng draws, so the hashes carry most of the signal |
| quick_draw | full | 3,0,1,2 | 3 | 1032 | 36 | 47 | - | duel (free play only), run with 4 seats as the screen does |
| row_rumble | full | 2,3,0,1 | 2,3 | 2520 | 85 | 820 | - | 2v2 |
| slingshot_summit | full | 0,3,1,2 | - | 2838 | 96 | 907 | - | |

### Gaps (honest)

- **Human input is not in the goldens.** Every seat is CPU-driven under autoplay. The pad and keyboard paths stay covered by the existing CI probes (`probe-controls-keys`, `probe-controls-touch`, `probe-contact-control`). Each port PR (S5-S10) should add a scripted-human golden for its games, once seat-aware `inputFor(seat)` exists. Scripting inputs into today's handlers is game-specific.
- **Only seed 7 is recorded.** Other seeds are not.
- **The screen's other phases are not in the goldens:** VS splash, practice beat, countdown, results, payout and the podium. They are board-side today, and the existing probes cover them. During splash and countdown the screen also ticks avatar animations before play starts. That is cosmetic and is not replayed here.
- **No pixels are compared.** The canvas is a no-op and nothing renders. `scene` covers object transforms, not materials, textures or HUD DOM.
- **Two repo files call `Math.random` during a run:** `src/ui/confetti.ts`, in bumper_balls and coin_grab. It's a DOM confetti burst with no gameplay effect, but it breaks the "cosmetic uses fxRng" rule. It should move to fxRng when those games port (S10).
- **The harness defines a fixed 1/60 dt.** The live screen uses the frame dt unless `?fixedstep=1` is set, so live play at a variable frame rate is not bit-identical to the golden even today. The plan's fixed-step runtime (S3) is what makes it so.

## Boundary check

`npm run check:boundaries` (`tools/check-boundaries.mjs`):

**Enforced now** (exit 1 on any violation; 0 violations on today's code):
- E1: `packages/contract` has zero imports.
- E2: `packages/**` never imports `src/**`.
- E3: the board never imports `@ssp/mg-runtime`, `packages/engines` or `packages/minigames`.
- E4: no `Math.random`, `Date.now`, `performance.now` or non-exact `Math.*` in `packages/engines` and `packages/minigames`.

**Report only** (`--strict` would fail today):

| Rule | Count today | Detail |
|---|---|---|
| R1: board imports minigame code | 34 | Screens, core/debug, core/game, the turn loop, economy, net and the UI pickers import the framework, registry, packRules or pad keys. |
| R2: minigame code imports board-only code | 6 | control_lab imports the minigame screen; quick_draw imports 3 board scenery modules; registry imports `net/mode`; packRules imports `board/registry`. |
| R3: non-deterministic calls in `src/minigames` | 431 | Math.sin 233, cos 92, hypot 54, atan2 24, pow 11, exp 7, log 4, tan 2, atan 1, performance.now 3. Removed per game as it ports. |

Enforcing R1-R3 today would fail. They burn down in S2-S12, and S12 can switch to `--strict`.

## Bundle

No file in `src/`, `index.html`, `vite.config.ts` or `vercel.json` changed. The production build, with the build id pinned, is byte-identical to `origin/main`. See the PR body for the comparison.
