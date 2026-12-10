# W0 Green Main Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `main` green again by re-applying the five merged PRs that `f568058` overwrote, and keep every new feature from `f568058`.

**Architecture:** `f568058` was built on the Nov 28 snapshot `c0c75d1` and pushed on top of `d705a60`. Every file it touched therefore reverted the changes of #65, #66, #68, #69 and #70: 183 files fully and 14 partly. A three-way tree merge fixes this: base `c0c75d1`, ours = this branch, theirs `d705a60`. The merge re-applies those PRs and keeps the v1.0 work. Five small fixes then cover new-file imports and one change the rename hid.

**Tech Stack:** git 2.43 (`merge-tree --write-tree --merge-base`), npm workspaces, TypeScript, Vitest, Playwright probes.

**Spec:** `docs/superpowers/specs/2026-12-09-mario-party-polish-design.md` (§3.1, §12 W0, decision D4)

## Global Constraints

- Every other part of `f568058` stays. Where `src/` and `packages/shared` both hold a moved file, the `src/` copy's content wins and lives at the package path (spec §12 W0).
- Nothing merges without Joey saying "Merge". This work goes to branch `claude/great-ramanujan-4cjd8h` only.
- No gameplay change beyond what the five PRs and `f568058` already contain. Parity goldens must replay unchanged (15/15).

## Review Focus

1. **A feature change the merge drops silently.** Rename handling can lose an edit, as it did for `roster.ts`. Expected: the rename-edit audit in Task 1 lists exactly one file, and Task 2 carries that edit.
2. **The blank-hero bug (#58) coming back** with the boot phase. Expected: `probe-hero-preview` passes on a phone layout.
3. **New `f568058` files importing paths that #66 moved.** Expected: the typecheck shows zero errors after Task 2.
4. **A bare `console.log` re-entering `src/`** (#68's E6 rule). Expected: `check:boundaries` passes.
5. **A lockfile out of step with the restored workspaces.** Expected: `npm ci` succeeds from a clean `node_modules`.

---

### Task 1: Re-apply #65, #66, #68, #69 and #70 with a three-way merge

**Files:** repo-wide (one commit). Key files to look at: `package.json`, `package-lock.json`, `.github/workflows/check.yml`, `src/screens/screenManager.ts`, `src/main.ts`, `tools/check-boundaries.mjs`, `tools/lib/browser.mjs`, and `src/characters/*` (removed again).

**Interfaces:**
- Produces: `screens.phase: "booting" | "ready" | "playing"`; `@ssp/contract`, `@ssp/shared/*` and `@ssp/mg-runtime` resolvable as workspaces; npm scripts `typecheck` (5 projects), `check:boundaries` and `test:parity`.

- [ ] **Step 1: Confirm the base claim.** Run `git diff --quiet c0c75d1 f568058 -- src/main.ts src/screens/screenManager.ts package.json .github/workflows/check.yml && echo SAME`. Expected: `SAME`.
- [ ] **Step 2: Audit renames.** For every path that `git diff --name-status -M c0c75d1 d705a60` marks `R` or `D`, list the ones whose blob differs between `f568058` and `c0c75d1`. Expected: exactly `src/characters/roster.ts`. Any other path needs the same carry-over as Task 2 Step 3.
- [ ] **Step 3: Merge.** `T=$(git merge-tree --write-tree --merge-base=c0c75d1 HEAD d705a60)`. Expected: exit 0, one line (no conflicts).
- [ ] **Step 4: Commit the tree on the branch.** `git read-tree -u --reset $T`, then `git commit` with the message "Re-apply #65 #66 #68 #69 #70 that f568058 overwrote".
- [ ] **Step 5: Spot-check.**
  - `grep -n BootPhase src/screens/screenManager.ts` returns a match.
  - `grep -n '"workspaces"' package.json` returns a match.
  - `grep -n "Engine-split boundaries" .github/workflows/check.yml` returns a match.
  - `test -f tools/lib/browser.mjs` succeeds.
  - `test ! -e src/characters` succeeds.
  - `test -f src/game/wanderingBalloon.ts && test -f src/board/mall/mallScene.ts` succeeds.

### Task 2: Fix what the merge can't know

**Files:**
- Modify: `src/board/boardHub.ts:12`, `src/board/mall/mallScene.ts:20`, `src/minigames/tic_tac_toe/index.ts:21` (`palette` → `@ssp/shared/palette`)
- Modify: `src/game/diceOverhaul.test.ts:2` (`../characters/roster` → `@ssp/shared/characters/roster`)
- Modify: `packages/shared/src/characters/roster.ts` (carry `f568058`'s fair-dice edit: export `FAIR_DIE: readonly number[] = [1, 2, 3, 4, 5, 6]`, every hero's `dice` is `[1, 2, 3, 4, 5, 6]`; keep `import { palette } from '../palette'`)
- Test: `src/game/diceOverhaul.test.ts` (exists; it already asserts `c.dice` equals `FAIR_DIE` for every hero)

**Interfaces:**
- Consumes: the workspaces from Task 1.
- Produces: `FAIR_DIE` exported from `@ssp/shared/characters/roster`.

- [ ] **Step 1: See it fail.** `npm ci && npx tsc --noEmit`. Expected: 4 × TS2307 errors in the four files above.
- [ ] **Step 2: Re-point the four imports.**
- [ ] **Step 3: Carry the roster edit.** Take the non-import lines of `git show f568058:src/characters/roster.ts`, keep the package's import line, and write the result to the package path.
- [ ] **Step 4: Verify.** `npm run typecheck`. Expected: exit 0. Then `npx vitest run src/game/diceOverhaul.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** the 5 files: "Point f568058's new files at @ssp/shared and keep its fair dice".

### Task 3: Prove `main` is green and correct the spec

**Files:**
- Modify: `docs/superpowers/specs/2026-12-09-mario-party-polish-design.md` §3.1 (two PRs → five; state the cause)

- [ ] **Step 1: Run the static checks.**
  - `npm run check:boundaries`. Expected: `PASS: enforced rules hold`.
  - `npx vitest run`. Expected: 38 files and 502 tests pass, including 15/15 parity goldens and `startup-order`.
  - `npm run build`. Expected: exit 0.
- [ ] **Step 2: Run the browser probes.** Start `npm run dev -- --host 127.0.0.1`, then run `CHROMIUM_PATH=/opt/pw-browsers/chromium node tools/<probe>.mjs` for `probe-hero-preview`, `probe-screen-lock` and `probe-camera-lock`. Expected: every line PASS, exit 0.
- [ ] **Step 3: Correct the spec.** In §3.1, state that `f568058` was built on `c0c75d1` and overwrote #65, #66, #68, #69 and #70, and that W0 re-applied them.
- [ ] **Step 4: Commit and push** with `git push -u origin claude/great-ramanujan-4cjd8h`.
