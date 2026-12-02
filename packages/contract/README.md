# @ssp/contract

The one versioned interface between the SSP board and the minigame runtime. Zero dependencies; runs in a page, an iframe, a worker or Node.

- `MG_CONTRACT_VERSION` (integer). Bump on any breaking change; both sides refuse a mismatch.
- `types.ts`: message shapes (`MgDown`: start, frame, view, abort; `MgUp`: ready, hb, input, sfx, music, hash, result, crash).
- `validate.ts`: validators. Every received message is checked; a failure is a `contract` crash, never applied.
- `crash.ts`: Joey's crash policy (replay once with an attempt-mixed seed; second crash = flat 3 coins each, no winner, once per round).
- `simHash.ts`: FNV-1a sim hash over tick, rng draws, scores, poses (1e-2).
- `dmath.ts`: deterministic math (+ - * / sqrt floor only). Use instead of `Math.sin` etc. in sim code.
- `rng.ts`: `mulberry32`, `roundSeed` (today's `minigameDie`), `countingRng`.

Tests: `npx vitest run packages/contract`. Typecheck: `npx tsc -p packages/contract`.
