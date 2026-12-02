# Engine split S2: shared kernel (`@ssp/shared`)

Plan: `engine-split-PLAN.md`, slice S2. Joey approved step 2 on 2026-12-02 (via Game Ideas).
**No gameplay change.** Do not merge without Joey's "Merge".

## What moved

A mechanical `git mv` (history kept) into the new npm workspace `packages/shared` (`@ssp/shared`):

| Was | Now | Import as |
|---|---|---|
| `src/config/palette.ts` | `packages/shared/src/palette.ts` | `@ssp/shared/palette` |
| `src/core/seat.ts` | `packages/shared/src/seat.ts` | `@ssp/shared/seat` |
| `src/ui/viewport.ts` | `packages/shared/src/viewport.ts` | `@ssp/shared/viewport` |
| `src/ui/screenLock.ts` | `packages/shared/src/screenLock.ts` | `@ssp/shared/screenLock` |
| `src/characters/{anims,cel,characterFactory,faces,models,portrait,roster}.ts` | `packages/shared/src/characters/*` | `@ssp/shared/characters/<name>` |

`screenLock` is not in the S2 row of the plan's slice table, but plan section 8.3 says the runtime gets it "via `@ssp/shared`", so it moved now with the viewport code.

167 import specifiers in 94 files under `src/` and `tools/` were rewritten by a codemod (relative path that resolved to a moved file -> package subpath). No other edits to those files.

## The only two non-mechanical edits

The shared kernel must not import the board (boundary rule E2), and `characters/anims.ts` imported two board modules:

1. `settings.hopDuration` (0.34 s, never mutated: `settings` is `as const`). It is now `HOP_DURATION` in `packages/shared/src/tuning.ts`, and `src/config/settings.ts` reads it back (`hopDuration: HOP_DURATION`), so there is still one value and the board's `settings.hopDuration` is unchanged.
2. `mulberry32` from `src/core/rng.ts`. It now comes from `@ssp/contract/rng`, which is the same algorithm line for line (S1 made it bit-identical). The board's `src/core/rng.ts` is untouched.

## Boundary check

New enforced rule **E5**: `packages/shared` imports only `three`, `@ssp/contract` and its own files. `npm run check:boundaries`: E1-E5 0 violations. Report counts unchanged (R1 34, R2 6, R3 431). S2 does not burn them down: the moved files were shared helpers, not board-only code.

## Proof of no behaviour change

- 15/15 parity goldens replay (`npx vitest run`, 32 files / 482 tests, same as main).
- Typecheck, including the new `tsc -p packages/shared` step.
- Production build, unminified, build id pinned, compared with `main` (`cb005c1`) chunk by chunk with hashes normalised: 60 of 61 JS/asset files identical; the main chunk differs only by (a) `hopDuration: 0.34` -> `const HOP_DURATION = 0.34; hopDuration: HOP_DURATION`, and (b) a second, identical copy of `mulberry32` (the contract's), which makes Rollup rename the board's copy `mulberry32$1`. +303 bytes unminified, +145 bytes minified.
