# Camera Port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring main's board camera behaviours (ground-height tracking, crane arcs, FOV breathing, the star peek zoom) onto W1's camera director, so the board camera regains them without a second director.

**Architecture:** W1's director (`packages/shared/src/kit/camera/director.ts`) gains three presentation-only layers: a smoothed ground height the board frames the walker on, a parabolic crane lift added after the damping layer (never fed back into the springs), and an FOV spring with a target per shot. The board screen passes the ground height, tells the director which hold kind is running, and applies the director's FOV. Main's `src/board/cameraDirector.ts` stays for the graphics lab.

**Tech Stack:** Three.js, TypeScript strict, Vitest, Playwright probes.

**Spec:** `docs/superpowers/specs/2026-12-09-mario-party-polish-design.md` §8 (camera director); the PR #71 ledger rulings that list these behaviours as "off the board until ported".

## Global Constraints

- Presentation only: no rng draws, no match state; the board goldens must not change.
- No per-frame allocations in the director.
- Reduced motion: no crane lift and no mid-flight FOV breath; FOV still glides.
- Minigames keep the camera lock (the director is board-only).
- Path look-ahead is already in W1 (`lead()` with the next two spaces); not re-ported.

## Review Focus

1. A hold that starts while another is mid-crane: the lift must not jump. Pinned by "a second request mid-arc keeps the lift continuous".
2. A star peek on the star next to the player (tiny move): no big lift. Pinned by "a move under a unit does not crane".
3. Turn handoff during a crane: the lift still ends at zero. Pinned by "the lift ends at zero".
4. Ceremony FOV used to cut (holdCamera set `cam.fov`); now it must glide. Pinned by "no frame changes FOV by more than 1°".
5. Intro end and map close snap the camera: FOV must snap with them. Pinned by "reset snaps FOV".

---

### Task 1: FOV per shot

**Files:** Modify `packages/shared/src/kit/camera/director.ts`; Test `packages/shared/src/kit/camera/director.test.ts`.

**Interfaces — Produces:** `CAM.fov: Record<ShotName, number>` (overview 44.5, follow 44.5, followWalker 46, dicePunch 42.4, ceremonyHold 40.5, reveal 39.5, aim 43); `CAM.fovSettle = 0.42`; `DirectorPose.fov: number`; `request(owner, shot, beatSec, fov?: number)` (a request's fov overrides the table); `reset(pos, look, fov = 44.5)`.

- [ ] Tests: "FOV settles to the shot's", "a request's FOV overrides the shot's", "no frame changes FOV by more than 1°", "reset snaps FOV". Run, watch fail.
- [ ] Implement the FOV spring (critically damped scalar). Run, pass. Commit.

### Task 2: Ground height

**Interfaces — Produces:** `ground(y: number, id: number, dt: number): number`; `CAM.groundSettle = 0.36`.

- [ ] Tests: "ground glides to a new height without overshoot", "a new player snaps the ground". Fail, implement, pass, commit.

### Task 3: Crane arcs

**Interfaces — Produces:** `CAM.crane = { reveal: { k: 0.21, min: 2.2, max: 9.5, back: 4.8 }, ceremonyHold: { k: 0.09, min: 0.8, max: 4.2, back: 1.6 }, minMove: 1, breath: 2.6, breathSmall: 0.8 }`.
Lift = sin(π·u)·arcLift on `res.pos.y` after layer 2, u = max(u, 1 − dist/D0, t/dur) from the follow spring's distance to the ideal and the arc's time (dur = 0.6 + D0·0.015 s, clamped 0.8–1.4; a moving target alone would stall it); release cranes back with lift min(back, D0·k). `DirectorPose.lift` reports it.

- [ ] Tests: "a reveal across the board lifts mid-flight", "the lift ends at zero", "a moving target still ends the lift", "the pose reports the crane lift while it runs", "the lift never feeds the springs", "a move under a unit does not crane", "release cranes back lower", "a second request mid-arc keeps the lift continuous", "reduced motion: no lift". Fail, implement, pass, commit.

### Task 4: Board wiring

**Files:** Modify `src/screens/boardScreenPlaceholder.ts`.

- [ ] Follow phases frame the walker at `director.ground(loop.activeGroundY, pid, dt)`.
- [ ] `holdCamera(pos, look, fov, kind)`: no FOV cut; request `"reveal"` for star-reveal, `"ceremonyHold"` otherwise, with the ceremony's fov. Star peek requests `"reveal"`. `_releaseHold` no longer cuts FOV.
- [ ] Apply `pose.fov`; resets pass the current FOV.
- [ ] Check: a board probe samples camera Y while walking (bob before/after) and FOV across a turn; vitest, tsc, boundaries, board goldens unchanged.
