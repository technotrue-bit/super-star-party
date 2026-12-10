# W1 Kits on a Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared polish kits (flags, feel, camera director, input, acting, audio mix) once, and prove them on one board turn plus Cake Dash.

**Architecture:**
- The kits live in `packages/shared/src/kit/`, where rule E5 already holds them to `three`, `@ssp/contract` and the package itself.
- The board and the minigames call the kits. The kits never call back into `src/`.
- Each kit reads one gates object that the app fills from a flags registry. Every kit can therefore be switched off for A/B captures.
- The audio mix extends `src/audio/`, as the spec says.

**Tech Stack:** TypeScript strict, Three.js 0.182, Vitest, Playwright probes on `npm run dev` (port 5177, `CHROMIUM_PATH=/opt/pw-browsers/chromium`).

**Spec:** `docs/superpowers/specs/2026-12-09-mario-party-polish-design.md`: §6, §7, §8.1 to §8.5, the flags part of §8.7, and the W1 row of §12.

## Global Constraints

- Nothing merges without Joey's "Merge." Work is pushed only to `claude/great-ramanujan-4cjd8h`.
- Feel, acting, camera, audio and particles never read or advance `rng.ts` or `ctx.rng`. A seed still plays the same match. The 15/15 parity goldens (`npx vitest run tools/parity`) stay byte-identical.
- Camera lock: a minigame camera never moves from input and never shakes. `tools/probe-camera-lock.mjs` stays the gate.
- Polish may add at most **0.5 s to a turn**, outside the 5 s star celebration.
- Kit files import only `three`, `@ssp/contract` and other kit or shared files (E5). `npm run check:boundaries` passes.
- Every recipe has at least two channels, and sound plus picture are always two of them. Rumble is an extra and is never the only channel.
- Reduced motion sets shake to 0 and impact frames off. Effects Off cuts particles to a minimum.
- No allocations per frame in hot paths, and nothing heavier than what it replaces.
- New storage keys only (`ssp.flag.<name>`, `ssp.bindings.v1`). Existing keys keep their meaning.
- Extend `celebrateStar`; don't replace it. The Grand Prize Balloon and the existing boards stay as they are.
- Use `sspLog`, never a bare `console.log`, in `src/` (E6). No new npm dependencies.
- Numbers (spec §13.8): buffer 120 ms, debounce 250 ms, stick 0.15 / 0.95 / 1.6, voices 3 per name and 16 total, pitch ±60 cents, volume ±1.5 dB, pan ±0.6, hit-stop at most one per 250 ms, merge window 50 ms.

## Scope decisions (argued from the spec)

1. **Shake comes after the output spring.** §8.3 lists trauma 4th and the output spring 5th. A 0.22 s critically damped spring filters an 18 Hz shake to almost nothing, so the shake would never be seen. This plan applies the output spring, then the trauma offset. The spring still smooths swoops and punches.
2. **What W1 leaves to later waves**, because the slice doesn't contain it:
   - **W3 (Mall #8, Immersion #9):** the Mall's floor-aware shots and dithered fade, foot plant on stairs and escalators, looping emitters, occlusion and ambience beds.
   - **W2:** remapping UI, menu focus and comfort sliders. W1 ships the stored bindings and the gates those settings will drive.
   - **W5 (gated):** local echo. Offline, a press applies on the next step, so echo has nothing to hide.
   - **W4 (each game's port pass):** the tick-stamped `MgInput` stream. A game emits it only once its pass moves it to a fixed step. W1 ships the kit functions the stream will carry, and wires up dial and aim curves the same way.
   - **W4 (Cake Dash pass):** apex hang on Cake Dash's *sim* jump arc. It decides collisions and would change the parity golden. W1 changes only cosmetic arcs.
3. **One extra flag, `audioMix`,** switches pitch and volume variation and panning. Without it the A/B capture can't turn them off. The flags the spec names are all present.
4. **Critic gate.** The exit gate asks for a critic PASS on QUALITY_BAR §2. This session can't start critic agents unless the user asks, so Task 9 does a written self-review against §2 from the A/B captures and says so plainly.

## Review Focus

1. **A huge frame gap** (a phone tab comes back after 5 s) must not leave the board frozen in hit-stop or shaking. `feelStep(5)` ends the hit-stop and trauma at 0. *Test: Task 2.*
2. **Leaving a screen mid-moment** (board → minigame during a hit-stop or shake) must not start the next screen paused or shaking. `setFeelMode()` clears both. *Test: Task 2.*
3. **Autoplay turned on during a hit-stop** clears it at once, so CI pacing is unchanged. *Test: Task 2.*
4. **A gamepad unplugged while a button is held** releases that action, the same way a window blur ends a hold. *Test: Task 7.*
5. **Storage that throws** (private mode) leaves flags and bindings on their defaults with no error. *Test: Tasks 1 and 7.*

---

### Task 1: Flags registry and kit gates

**Files:**
- Create: `src/config/flags.ts`, `src/config/flags.test.ts`, `packages/shared/src/kit/gates.ts`, `packages/shared/src/kit/gates.test.ts`
- Modify:
  - `packages/shared/package.json`: add the export `"./kit/*": "./src/kit/*.ts"`.
  - `src/config/settings.ts`: `livelyEnabled()` reads the registry.
  - `src/render/postFx.ts`: `resolveEffectsQuality()` reads the registry for the URL value.
  - `src/screens/boardScreenPlaceholder.ts`: the intro check reads `flagRaw("intro")`.
  - `src/core/debug.ts`: add `__SSP__.flags()`.
  - `src/main.ts`: call `applyKitGates()` at boot.

**Interfaces:**
- Produces:
  - `type BoolFlag = "lively"|"feel"|"shake"|"hitstop"|"haptics"|"gamepad"|"aimAssist"|"reverb"|"voiceLimit"|"audioMix"`
  - `type FlagName = BoolFlag | "fx" | "intro"`
  - `flagOn(name: BoolFlag, env?: FlagEnv): boolean`
  - `flagRaw(name: FlagName, env?: FlagEnv): string | null`
  - `allFlags(env?: FlagEnv): Record<FlagName, string | boolean | null>`
  - `applyKitGates(): void`
  - `interface FlagEnv { search: string; storage: Pick<Storage, "getItem"> | null }`
- Produces (kit):
  - `interface KitGates { feel: boolean; shake: number; hitstop: boolean; haptics: boolean; impactFrames: boolean; flashes: "on" | "reduced"; particles: "full" | "min"; reducedMotion: boolean; autoplay: boolean; gamepad: boolean; aimAssist: boolean }`
  - `kitGates(): Readonly<KitGates>`
  - `setKitGates(p: Partial<KitGates>): void`
  - `resetKitGates(): void`. Every boolean defaults to on, `shake` to 1, `flashes` to "on", `particles` to "full", and `reducedMotion` and `autoplay` to off.

**Resolution rule:**
- For a flag, the URL `?<name>=0|1` wins, then localStorage `ssp.flag.<name>` set to `"0"` or `"1"`, then the default.
- Every bool flag defaults to on. `lively` keeps its old `?lively=0` meaning.
- `fx` reads the URL `?fx=` and then the existing `ssp.effectsQuality` key.
- `intro` is URL only and returns `"1"`, `"0"` or null.
- An unknown value counts as absent. Storage that throws counts as no storage.

`applyKitGates()` maps the flags onto the gates:
- `shake: flagOn("shake") && !reducedMotion ? 1 : 0`;
- `impactFrames: !reducedMotion`;
- `particles: effects === "off" ? "min" : "full"`;
- each remaining gate to its own flag.

- [ ] **Step 1: Write the failing tests.** `flags.test.ts`:
  - `"url beats storage beats default"`: `flagOn("feel", {search:"?feel=0", storage:{getItem:()=>"1"}})` is false; `{search:"", storage:{getItem:()=>"0"}}` is false; `{search:"", storage:null}` is true.
  - `"lively keeps ?lively=0"`.
  - `"fx falls back to ssp.effectsQuality"`: storage returns `"off"` for that key, so the result is `"off"`; `?fx=high` wins.
  - `"intro is tri-state"`: `"1"`, `"0"`, null.
  - `"bad values are ignored"`: `?feel=maybe` gives the default.
  - `"throwing storage is no storage"`: a getItem that throws gives the defaults and doesn't throw.

  `gates.test.ts`:
  - `"defaults are all on"`;
  - `"setKitGates merges and resetKitGates restores"`.
- [ ] **Step 2: Run** `npx vitest run src/config/flags.test.ts packages/shared/src/kit/gates.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** both modules. Re-point `livelyEnabled()`, the `?fx` read and the `intro` read to the registry. Add `flags(): allFlags()` to the debug API. Call `applyKitGates()` in `main.ts` after settings load.
- [ ] **Step 4: Run** the two test files, then `npm run -s typecheck && npm run -s check:boundaries`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(flags): one flags registry and kit gates`.

### Task 2: Feel kit (moments, hit-stop, trauma, haptics, easing)

**Files:**
- Create in `packages/shared/src/kit/feel/`: `ease.ts`, `moments.ts`, `feel.ts`, `haptics.ts`, and the tests `feel.test.ts` and `moments.test.ts`.
- Modify: `src/core/debug.ts` adds `__SSP__.moments()`, which returns `recentMoments()`.

**Interfaces:**
- Consumes: `kitGates()` (Task 1).
- Produces (`ease.ts`): `ease = { linear, outCubic, inOutQuad, outBack, outElastic, smoothstep }`, each `(t: number) => number`.
- Produces (`moments.ts`):
  - `type ParticlePreset = "sparkle"|"confetti"|"coins"|"puff"|"spark"|"dust"|"crumbs"|"splash"`
  - `interface SfxSpec { name: string; volume?: number; pitch?: number }`
  - `interface Recipe { sfx?: SfxSpec | readonly SfxSpec[]; haptic?: { ms: number; strength: number }; hitstop?: number; trauma?: number; flash?: { color: string; ms: number }; impactFrame?: boolean; particles?: { preset: ParticlePreset; count: number }; react?: string; music?: "duck" | "lift" }`
  - `MOMENTS`, `type MomentName = keyof typeof MOMENTS`
  - `channelsOf(r: Recipe): string[]`
  - `PICTURE_CHANNELS = ["flash","impactFrame","particles","react","trauma","hitstop"]`
  - `IMPACT_FRAME_BEATS = ["star.get","mg.win"]`
- Produces (`feel.ts`):
  - `interface MomentOpts { at?: THREE.Vector3; seat?: number; strength?: number; screenX?: number; pitch?: number }`
  - `interface FeelSink { sfx(name: string, o: { volume: number; pitch: number; pan: number }): void; haptic(ms: number, strength: number): void; music(cmd: "duck" | "lift"): void; flash(color: string, ms: number, strength: number): void; impactFrame(): void; particles(preset: ParticlePreset, count: number, opts: MomentOpts): void; react(event: string, seat: number | undefined): void; squash?(seat: number | undefined, amount: number): void }`
  - `setFeelSink(s: FeelSink | null): void`
  - `setFeelMode(m: "board" | "minigame"): void`, which also clears hit-stop and trauma
  - `moment(name: MomentName, opts?: MomentOpts): void`
  - `addTrauma(amount: number): void`
  - `feelStep(dtSec: number): number`, which returns the presentation dt
  - `shakeOffset(out: THREE.Vector3): THREE.Vector3`, giving x, y in world units with roll in `out.z` radians
  - `trauma(): number`
  - `recentMoments(): readonly { name: string; t: number; channels: string[] }[]`, holding the last 64
  - `resetFeel(): void`
  - `FEEL = { mergeMs: 50, hitstopGapMs: 250, hitstopMaxMs: 120, dilation: 0.18, traumaDecay: 1.6, shakeMax: 0.35, shakeRoll: 0.025, shakeHz: 18 }`
- Produces (`haptics.ts`): `deviceHaptic(ms: number, strength: number): void`, which uses `navigator.vibrate` and `gamepad.vibrationActuator.playEffect("dual-rumble")` where they exist, and otherwise does nothing.

**Rules for `moment()`:**
- `kitGates().feel === false` makes it a no-op that is still logged with `channels: []`.
- Sound goes to the sink. A recipe's `pitch` plus `opts.pitch` adds up. `pan = screenX === undefined ? 0 : clamp((screenX - 0.5) * 2, -1, 1) * 0.6`.
- **Merge:** the same name again within `mergeMs` is dropped. A different name within `mergeMs` plays its sound, but trauma takes the max instead of adding, and its hit-stop doesn't re-arm.
- **Hit-stop:**
  - It arms only if `kitGates().hitstop && !kitGates().autoplay` and at least `hitstopGapMs` have passed since the last one. It is capped at `hitstopMaxMs`.
  - In board mode, `feelStep` returns 0 while it lasts.
  - In minigame mode, `feelStep` returns `dt * dilation`.
  - In both modes the hit-stop's own clock runs on real dt. Any overflow carries back into the returned dt, so a 5 s frame returns 5 s minus the remaining hit-stop.
- **Trauma:**
  - Trauma is added times `strength`, capped at 1, and decays linearly by `traumaDecay` per second.
  - `shakeOffset` = trauma² × `kitGates().shake` × `shakeMax`, with smooth value noise from a private mulberry32 seed (`0x5ee0f00d`) sampled at `shakeHz`. It is 0 in minigame mode.
  - In minigame mode, a recipe's trauma goes to `sink.squash(seat, trauma × strength)` and also flashes white for 80 ms.
- **Flash:** `flashes === "reduced"` halves the strength.
- **Impact frame:** sent only if `impactFrames` is on.
- **Particles:** `particles === "min"` sends `min(count, 2)`.
- **Haptic:** sent only if the `haptics` gate is on.
- **Autoplay:** setting `autoplay: true` while a hit-stop runs ends it on the next `feelStep`.

**Slice recipes (starting values, tuned by A/B in Task 9):**
- `dice.hit` {sfx dice.roll, hitstop 60, trauma .25, particles sparkle 8, haptic 20/.5}
- `dice.land` {sfx dice.land, trauma .35, particles sparkle 10, haptic 30/.6}
- `hop` {sfx hop vol .7, particles dust 2}
- `hop.float` {sfx hop vol .3 pitch +5.2, particles dust 1}
- `hop.pip` {sfx whoosh vol .28 pitch +3.9, particles dust 1}
- `land.blue` {sfx land.blue, particles coins 8, react "land.blue"}
- `land.red` {sfx land.red, particles puff 8, trauma .2, react "land.red"}
- `land.green` {sfx land.green, particles spark 8}
- `coin.gain` {sfx coin.gain, particles sparkle 6, react "coin.gain"}
- `coin.tick` {sfx coin.gain vol .7, particles sparkle 3}
- `coin.lose` {sfx coin.lose vol .9, particles puff 6, trauma .2, react "coin.lose"}
- `star.get` {sfx star.get, impactFrame, hitstop 100, trauma .5, flash #ffd84a 120, particles confetti 40, haptic 60/1, react "star.get"}
- `mg.jump` {sfx jump pitch +0.8, particles dust 3}
- `mg.land` {sfx land pitch -1.8, particles dust 3}
- `mg.perfect` {sfx coin.gain vol .6 pitch +5.8, particles sparkle 5, hitstop 50, haptic 15/.4}
- `mg.bump` {sfx [pop pitch -5, crowd.aah vol .6], particles crumbs 6, trauma .4, hitstop 60, haptic 40/.8}
- `mg.slip` {sfx [whoosh vol .8 pitch -6.2, pop vol .5 pitch -12], particles splash 7, trauma .3}
- `mg.win` {sfx whistle, impactFrame, hitstop 80, particles confetti 30}

- [ ] **Step 1: Write the failing tests.**

  `moments.test.ts`:
  - `"every recipe has sound and picture"`: for each recipe, `channelsOf` includes `"sfx"` and at least one of `PICTURE_CHANNELS`. The set is non-empty.
  - `"impact frames only on the biggest beats"`.
  - `"every sfx name exists"`: each SfxSpec name is in a literal list copied from `src/audio/sfx/sounds.ts` `SFX` keys. The kit can't import `src/`, so the test lists the names.

  `feel.test.ts` (fake sink, real gates):
  - `"plays sound and picture together"`.
  - `"same name within 50 ms merges"`.
  - `"one hit-stop per 250 ms"`.
  - `"board hit-stop returns 0 dt, minigame returns dt*0.18"`.
  - `"5 s frame ends hit-stop and trauma"`: `feelStep(5)` returns 5 minus the remaining hit-stop (±1e-9), and `trauma()` is 0.
  - `"setFeelMode clears hit-stop and trauma"`.
  - `"autoplay on ends a running hit-stop"`.
  - `"reduced motion: no shake, no impact frame"`.
  - `"minigame trauma becomes squash and a flash, never shake"`: `shakeOffset` is the zero vector.
  - `"effects off caps particles at 2"`.
  - `"feel off is silent but logged"`.
  - `"pan follows screenX"`: screenX 1 gives a pan of 0.6.
  - `"shake magnitude ≤ trauma² × shakeMax"`.
  - `"never calls Math.random"`: spy on `Math.random` during 200 moments and expect 0 calls.
- [ ] **Step 2: Run** `npx vitest run packages/shared/src/kit/feel`. Expected: FAIL.
- [ ] **Step 3: Implement** `ease.ts`, `moments.ts`, `feel.ts` and `haptics.ts` to the rules above. Pre-allocate the noise and log ring; `shakeOffset` writes into `out`.
- [ ] **Step 4: Run** the folder, then typecheck and boundaries. Expected: PASS.
- [ ] **Step 5: Commit** `feat(kit/feel): moments table, hit-stop, trauma, haptics`.

### Task 3: Camera director

**Files:**
- Create: `packages/shared/src/kit/camera/director.ts`, `packages/shared/src/kit/camera/director.test.ts`
- Modify: `src/screens/boardScreenPlaceholder.ts`
  - Move `smoothDampV`, `settleFor` and the `CAM_*` constants out to the director.
  - Replace the settle choice, the two springs, the lead, the swoop call and the output spring (lines ~1330–1420) with the director.
  - `holdCamera` and `releaseCamera` request and release the `ceremonyHold` shot.
  - `aimCamera` requests and releases `aim`.
  - `shakeScreen(amp, dur)` becomes `addTrauma(clamp(amp / 12, 0, 0.7))`, and the CSS canvas animation is deleted.

**Interfaces:**
- Consumes: `shakeOffset`, `trauma` (Task 2); `kitGates()` (Task 1).
- Produces:
  - `type ShotName = "overview"|"followWalker"|"dicePunch"|"ceremonyHold"|"reveal"|"aim"`
  - `CAM = { settle: .36, settleSoft: .75, settleMove: .26, settleHold: .4, outputSmooth: .22, leadTime: .48, leadAvg: .3, leadMax: 4, leadJump: 2.5, watchdogGrace: 2 }`
  - `smoothDampV(cur, target, vel, smoothTime, dt): void`
  - `settleFor(base: number, distance: number): number`
  - `interface Director { lead(token: THREE.Vector3 | null, id: number, dt: number, ahead?: THREE.Vector3 | null): THREE.Vector3; update(dt: number, shot: ShotName, idealPos: THREE.Vector3, idealLook: THREE.Vector3, swoop?: (dt: number, pos: THREE.Vector3, look: THREE.Vector3) => void): { pos: THREE.Vector3; look: THREE.Vector3 }; request(owner: string, shot: "ceremonyHold" | "aim" | "reveal", beatSec: number): void; release(owner: string): void; active(): { owner: string; shot: ShotName } | null; reset(pos: THREE.Vector3, look: THREE.Vector3): void }`
  - `createDirector(opts: { onExpire(owner: string): void }): Director`

**Layer order inside `update()`:**
1. Damping: two critically damped springs. The settle is `settleMove` while `shot === "followWalker"`; `settleHold` while `ceremonyHold` is active; `settleSoft` while `aim` is active or for 1.2 s after; otherwise `settle`. Every settle except the walk's goes through `settleFor(base, distance)`.
2. `swoop(dt, pos, look)`, skipped while `ceremonyHold` is active.
3. The output spring.
4. `shakeOffset` is added in camera space: x right, y up, roll about the view axis.

The returned pose objects belong to the director; callers copy them. A request that is not released within `beatSec + watchdogGrace` is cleared, and `onExpire(owner)` is called once.

`lead()` keeps today's velocity lead and also leans toward `ahead`, the midpoint of the walker's next two spaces, by 0.25 of the gap. The sum is capped at `leadMax`. The turn loop exposes `readonly walkAhead: readonly number[]`, the space indices of the next two hops (empty when not walking). The board turns them into a world point.

Under reduced motion, the board passes swoops at half their length to `lively/shots.ts`, if that file doesn't already shorten them.

The board passes a `beatSec` of 9 for `holdCamera` (the star ceremony is ~7.4 s) and 6 for `aimCamera`. `onExpire("hold")` runs the board's own release code.

- [ ] **Step 1: Write the failing tests** in `director.test.ts`:
  - `"springs settle without overshoot"`: a step target, no component passes it, and the pose is within 1e-3 after 3 s.
  - `"walk uses settleMove, hold uses settleHold"`: compare 1-frame progress ratios against fresh springs built with those constants.
  - `"no trauma → pose equals output spring exactly"`.
  - `"trauma offsets after the output spring"`: after `addTrauma(1)`, the pose differs from the no-trauma pose by > 0 and ≤ `shakeMax` on the same frame.
  - `"minigame mode or reduced motion never shakes"`.
  - `"watchdog releases a forgotten shot once"`: `request("hold","ceremonyHold",1)`; after 3.01 s `active()` is null and `onExpire` was called once.
  - `"released shot never expires"`.
  - `"lead caps at leadMax and resets on a jump"`.
  - `"lead leans toward the next two spaces"`: with a still token and `ahead` 4 units away, the lead is 1 unit toward it.
- [ ] **Step 2: Run** `npx vitest run packages/shared/src/kit/camera`. Expected: FAIL.
- [ ] **Step 3: Implement** the director and swap it into the board screen. The ideal-pose code (`followPose`, overview drift, minigame pan, the hold and aim targets) stays in the board and passes a `ShotName`.
- [ ] **Step 4: Run** the camera tests and the full suite, then run `node tools/probe-camera-lock.mjs`, `node tools/probe-fork-walk.mjs` and `node tools/probe-opening.mjs` against `npm run dev`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(kit/camera): board camera director with named shots and trauma layer`.

### Task 4: The board turn on the feel kit

**Files:**
- Create: `src/board/feelSink.ts`, `src/board/feelSink.test.ts`, `src/game/turnBudget.test.ts`, `tools/probe-feel.mjs`
- Modify:
  - `src/screens/boardScreenPlaceholder.ts`: installs the sink and the board mode on enter and clears them on exit. `update()` takes `const pdt = feelStep(dt)` and passes `pdt` to the board, characters, turn loop, die, star travels and director, while the trauma clock runs on real time. It also calls `setKitGates({ autoplay: isAutoplay() })` once a frame.
  - `src/game/turnLoop.ts` swaps these direct calls for moments:
    - `dice.roll` becomes `moment("dice.hit")`;
    - `dice.land` becomes `moment("dice.land")`;
    - the three hop sounds become `hop`, `hop.float` and `hop.pip`;
    - the coin block's hit becomes `coin.tick` with `pitch: 12*log2(1 + min(shown,20)*0.03)`;
    - the blue and red space coin changes become `coin.gain` and `coin.lose`;
    - the star ceremony's first `star.get` becomes `moment("star.get")` inside `celebrateStar`'s t=0.05 step. The function is extended, not replaced.
  - `src/board/lively/landFx.ts`: the landing sound becomes `moment("land.<type>", { at, screenX })`. Its disk squash and ring stay. It exports `burstAt(pos, kind, count)` for the sink.

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `createBoardFeelSink(deps: { audio: typeof audio; seatPos(seat: number | undefined): THREE.Vector3; flash(color: string, ms: number, strength: number): void; sparkle(pos: THREE.Vector3, count: number, color: string): void; confetti(pos: THREE.Vector3, count: number): void; burst(pos: THREE.Vector3, kind: "coin" | "puff" | "spark", count: number): void; impactFrame(): void; react(event: string, seat: number | undefined): void }): FeelSink`
  - Preset map:
    - sparkle and spark → `sparkle`, gold;
    - confetti → `confetti`;
    - coins, puff and dust → `burst`, with `"coin"`, `"puff"` and `"puff"` scaled to 0.5.
  - A moment with no `at` uses `seatPos(seat)`, which is the walker when `seat` is undefined.
  - `react` is a no-op until Task 5.
  - `impactFrame()` is a 2-frame ink-silhouette flash: the flash overlay is set to `palette.ink` at 0.85 opacity for 33 ms.

- [ ] **Step 1: Write the failing tests.**

  `feelSink.test.ts` (fake deps):
  - `"each preset reaches its emitter"`;
  - `"sfx carries pan and pitch to audio.sfx.play"`.

  `turnBudget.test.ts`:
  - `"a blue-space turn spends ≤ 250 ms of hit-stop"`: sum `MOMENTS[n].hitstop ?? 0` over `["dice.hit","dice.land", ...Array(10).fill("hop"), "land.blue","coin.gain"]`. The 0.5 s budget also has to cover acting.
  - `"star.get hit-stop sits inside the 5 s celebration"`: `MOMENTS["star.get"].hitstop` < 5000. This is a guard, not a budget.

  `tools/probe-feel.mjs`, on seed 7 with `?autoplay=1`:
  - play 2 rounds;
  - read `__SSP__.moments()`;
  - assert the coin gain/lose moments are non-empty;
  - assert every `coin.gain`, `coin.lose`, `dice.land` and `land.*` entry has `sfx` plus a picture channel;
  - assert `__SSP__.rngTurnLog()` equals the same run with `?feel=0`.
- [ ] **Step 2: Run** the two unit files. Expected: FAIL.
- [ ] **Step 3: Implement** the sink, the wiring and the swaps above. Remove each direct `audio.sfx.play` that a moment now covers, so no sound plays twice.
- [ ] **Step 4: Run** the full suite, `node tools/probe-feel.mjs`, and `node tools/probe-opening.mjs`. Expected: PASS. The rng log is identical with feel on and off.
- [ ] **Step 5: Commit** `feat(board): the turn's big moments go through the feel kit`.

### Task 5: Acting kit

**Files:**
- Create in `packages/shared/src/kit/acting/`: `arc.ts`, `heft.ts`, `reactions.ts`, `acting.test.ts`
- Modify:
  - `packages/shared/src/characters/anims.ts`: new beats; the walk and jump poses use `hopArc`; squash and land scale by heft.
  - `packages/shared/src/characters/characterFactory.ts`: `CharacterAnims` gains the new methods.
  - `src/board/feelSink.ts`: `react` runs `reactionsFor`.
  - `src/game/turnLoop.ts`: `diceLand` calls the walker's `anim.anticipate()`, during the existing result beat so no time is added.

**Interfaces:**
- Produces:
  - `hopArc(p: number): number`, with `HOP_APEX = 0.55`. For p < apex it is `1-(1-p/apex)²`; after the apex it is `1-((p-apex)/(1-apex))²`. Outside [0, 1] it is 0.
  - `interface Heft { squash: number; land: number; react: number }`
  - `HEFT: Record<string, Heft>`, keyed by each `roster` hero key, plus `heftOf(key: string): Heft`, which defaults to {1, 1, 1}. Tusk is {1.35, 1.3, 0.8}. Wisp and Jack are {0.6, 0.55, 1.2}.
  - `type ReactBeat = "cheer"|"laugh"|"shock"|"sad"|"sulkBig"|"look"`
  - `reactionsFor(event: string, s: { actor: number; stars: readonly number[]; coins: readonly number[]; key: (seat: number) => string }): { seat: number; beat: ReactBeat; size: number }[]`
  - `CharacterAnims` adds `anticipate()`, `land()`, `shock()`, `laugh()`, `sulkBig()`, `lookAt(target: THREE.Vector3 | null)` and `current(): AnimName`. `AnimName` adds `"anticipate"|"land"|"shock"|"laugh"|"sulkBig"`.

**Reaction rules:**
- The leader is the most stars, then the most coins; a tie means no leader. Last place is the reverse.
- `star.get`: the actor cheers. If the actor is now the leader, every other seat is `sad`; otherwise they `look`.
- `coin.lose`: the actor is `sad`. If the actor was the leader, last place does `cheer`.
- `land.red`: the actor does `shock`.
- `land.blue` and `coin.gain`: the actor cheers at size 0.6.
- `size` is the base size times `heftOf(key).react`.

The sink applies a beat only to seats other than the current walker whose `current()` is `"idle"`. The turn loop still owns the walker.

**Beat lengths:** anticipate 0.12 s, land 0.3 s with an elastic overshoot of 0.12 × `land`, shock 0.6, laugh 1.2, sulkBig 1.4. Each beat then returns to idle.

`lookAt` turns the head yaw toward the target, relative to facing, clamped to ±0.9 rad, with damping at rate 8/s. `null` releases it.

A gameplay call (`walk`, `jump`) always replaces a cosmetic beat at once.

- [ ] **Step 1: Write the failing tests** in `acting.test.ts`:
  - `"hopArc hangs at the apex and falls faster"`: hopArc(0)=0, hopArc(1)=0, hopArc(.55)=1, and hopArc(.55+.2) < hopArc(.55-.2).
  - `"every roster hero has heft"`, using the shared roster.
  - `"tusk lands heavier than wisp"`.
  - `"buyer cheers, rivals groan when the buyer leads"`.
  - `"last place cheers when the leader loses coins"`.
  - `"ties have no leader"`.

  Add to `packages/shared/src/characters/anims.test.ts`, or create it:
  - `"jump() cuts a land() beat at once"`;
  - `"each new beat returns to idle"`.
- [ ] **Step 2: Run** `npx vitest run packages/shared/src/kit/acting packages/shared/src/characters`. Expected: FAIL.
- [ ] **Step 3: Implement**, using the anim controller's own `animRng` (never the match generator).
- [ ] **Step 4: Run** the full suite, `node tools/probe-hero-preview.mjs` and `node tools/probe-feel.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(kit/acting): apex hang, heft, new beats and a reactions table`.

### Task 6: Audio mix

**Files:**
- Create: `src/audio/mix.ts`, `src/audio/mix.test.ts`, `src/audio/reverb.ts`, `src/audio/reverb.test.ts`
- Modify:
  - `src/audio/audioEngine.ts`: `playSfx` admits voices through the pool, steals, varies, pans and sends to reverb. Add `audio.reverb(theme)`.
  - `src/audio/sfx/sounds.ts`: `SfxPlayOpts` gains `pan?: number`.
  - `src/screens/boardScreenPlaceholder.ts`: calls `audio.reverb(themeOf(board))` on enter.
  - `src/game/turnLoop.ts`: the star-chase lift.

**Interfaces:**
- Produces (`mix.ts`):
  - `MIX = { perName: 3, total: 16, cents: 60, db: 1.5, panMax: 0.6 }`
  - `type Priority = 0 | 1 | 2`
  - `sfxPriority(name: string): Priority`. It returns 2 for `ui.*`, `fanfare.*`, `star.get`, `minigame.*` and `whistle`; 0 for `hop`, `land` and `coin.gain`; and 1 otherwise.
  - `interface VoiceRef { name: string; prio: Priority; start: number; until: number }`
  - `admit(voices: readonly VoiceRef[], name: string, prio: Priority, now: number): { ok: boolean; steal: VoiceRef | null }`
  - `vary(rand: () => number): { cents: number; db: number }`
  - `chaseLift(stepsToStar: number, roll: number): boolean`
- Produces (`reverb.ts`):
  - `type ReverbTheme = "fair" | "ship" | "atrium" | "dry"`
  - `REVERB: Record<ReverbTheme, { seconds: number; decay: number; wet: number }>`, set to fair {0.9, 3.2, 0.10}, ship {1.6, 2.6, 0.14}, atrium {2.4, 2.0, 0.18} and dry {0, 0, 0}
  - `themeOf(board: { theme: string }): ReverbTheme`: carnival → fair, cruise → ship, mall → atrium, else fair
  - `impulseSamples(theme: ReverbTheme, sampleRate: number, rand: () => number): [Float32Array, Float32Array]`
  - `sendFor(name: string): number`: 0 for `ui.*`, 0.2 for crowd-routed sounds, 1 otherwise, scaled by the theme's wet level

**`admit` rules:**
- Voices whose `until` is earlier than `now` don't count.
- At `perName` for this name: steal the oldest same-name voice whose prio is below 2 and at most the new prio. If there is none, refuse.
- At `total`: steal the oldest voice with the lowest prio, if that prio is below 2 and at most the new prio. Otherwise refuse.

**Engine wiring:**
- The `voiceLimit` flag gates `admit`. The `audioMix` flag gates `vary` and pan. The `reverb` flag gates the send.
- Variation uses a private mulberry32 (`0xa0d10`).
- A per-voice `StereoPannerNode` is made only when pan ≠ 0.
- One shared `ConvolverNode` and wet gain sit after the sfx and crowd buses.

**Star chase:** after `diceLand`, `audio.music.lift(true)` if `chaseLift(stepsToStar(...), raw)`. The existing final-turns lift state is restored when the walk ends.

- [ ] **Step 1: Write the failing tests.**

  `mix.test.ts`:
  - `"4th copy of a name steals the oldest"`;
  - `"17th voice steals the oldest low-priority voice"`;
  - `"ceremony and ui are never stolen"`: when full of prio-2 voices, a new prio-1 voice is refused;
  - `"vary stays within ±60 cents and ±1.5 dB over 1000 draws and uses both signs"`;
  - `"chaseLift when the roll reaches the star"`.

  `reverb.test.ts`:
  - `"impulse length is seconds × rate"`;
  - `"impulse decays"`: RMS of the last 10% < 0.2 × RMS of the first 10%;
  - `"ui sends nothing"`;
  - `"dry theme is silent"`.
- [ ] **Step 2: Run** the two files. Expected: FAIL.
- [ ] **Step 3: Implement** and wire. `audioEngine.test.ts` must stay green.
- [ ] **Step 4: Run** the full suite and `node tools/probe-music.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(audio): voice limits, variation, pan, reverb per theme, star-chase lift`.

### Task 7: Input kit (no online transport)

**Files:**
- Create in `packages/shared/src/kit/input/`: `buffer.ts`, `stick.ts`, `assist.ts`, `debounce.ts`, `bindings.ts`, `gamepad.ts`, `input.test.ts`
- Modify:
  - `src/minigames/framework.ts`: `stickGround` shapes through `shapeStick`.
  - `src/ui/button.ts`: clicks go through `createDebounce(250)`.
  - `src/screens/minigameScreen.ts`: extract `routeKeyDown(key, repeat, at)` and `routeKeyUp(key, at)` from the listeners, and poll the gamepad once a frame in play.
  - `src/screens/boardScreenPlaceholder.ts`: gamepad `confirm` clicks the ROLL button while it is visible and enabled.

**Interfaces:**
- Produces:
  - `createInputBuffer(): { press(action: string, tMs: number): void; consume(action: string, tMs: number, windowMs?: number): boolean; clear(): void }`, with a default window of 120.
  - `grace(changedAtMs: number, nowMs: number, windowMs = 80): boolean`
  - `shapeStick(x: number, y: number, o?: { inner?: number; outer?: number; exponent?: number }): { x: number; y: number; mag: number }`, with defaults 0.15 / 0.95 / 1.6.
  - `assist(aim: { x: number; z: number }, from: { x: number; z: number }, targets: readonly { x: number; z: number }[], o: { coneDeg: number; strength: number }): { x: number; z: number }`. It uses only `@ssp/contract` dmath.
  - `createDebounce(ms = 250): (nowMs: number) => boolean`
  - `type PadAction = "confirm"|"back"|"up"|"down"|"left"|"right"|"hold"`
  - `DEFAULT_BINDINGS: { keyboard: Record<PadAction, string[]>; gamepad: Record<PadAction, number[]> }`, with gamepad A 0 confirm, B 1 back, D-pad 12–15, and triggers 6 and 7 for hold.
  - `loadBindings(storage: Pick<Storage, "getItem"> | null)` and `saveBindings(b, storage)`, both using key `ssp.bindings.v1`.
  - `createGamepadPoller(read: () => readonly (Gamepad | null)[], bindings = DEFAULT_BINDINGS): { poll(): { pressed: PadAction[]; released: PadAction[]; stick: { x: number; y: number; mag: number } } }`
  - `type PadKind = "touch" | "keys" | "pad"`
  - `SENSITIVITY = { dial: { touch: 1, keys: 1, pad: 1.4 }, aim: { touch: 1, keys: 1, pad: 1.6 } }`, the response exponents per pad kind
  - `curve(v: number, exponent: number): number`, sign-preserving `sign(v)·|v|^exponent` clamped to [-1, 1]

**Routing:**
- confirm → `"Enter"`;
- D-pad → arrow keys;
- hold → `" "` down and up;
- the left stick → `ctx.input.stick` when the game reads a stick, otherwise to arrows through `steerAction` past 0.5.

The `gamepad` gate turns polling off.

- [ ] **Step 1: Write the failing tests** in `input.test.ts`:
  - `"buffered press is consumed once inside the window"`;
  - `"press older than the window is dropped"`;
  - `"grace accepts a press 70 ms late, refuses 90 ms"`;
  - `"stick: inside 0.15 is zero, ≥0.95 is full, 0.5 maps to ((0.5-.15)/.8)^1.6"`;
  - `"assist pulls toward a target inside the cone by strength, ignores one outside"`;
  - `"assist.ts uses no Math trig"`: read the source and assert no `Math.(sin|cos|atan2?|pow|hypot)`;
  - `"debounce drops a second press within 250 ms"`;
  - `"bindings round-trip; throwing storage gives defaults"`;
  - `"poller reports edges once"`;
  - `"curve keeps sign and ends, softens the middle for pad aim"`: `curve(-1,1.6)` is -1, `curve(0.5,1.6)` < 0.5, and `curve(0.5,1)` is 0.5;
  - `"unplugged pad releases held actions"`: with a pad holding A, then `read()` returns `[null]`, `released` contains `"confirm"`.

  `src/minigames/framework.test.ts` (create it, or add to the existing file): `"stickGround keeps null inside the dead zone and full speed at the rim"`.
- [ ] **Step 2: Run** `npx vitest run packages/shared/src/kit/input`. Expected: FAIL.
- [ ] **Step 3: Implement** and wire.
- [ ] **Step 4: Run** the full suite and parity (`npx vitest run tools/parity`, 15/15), then `node tools/probe-controls-keys.mjs`, `node tools/probe-controls-touch.mjs` and `node tools/probe-contact-control.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(kit/input): buffer, grace, stick shaping, assist, debounce, bindings, gamepad`.

### Task 8: Cake Dash on the kits

**Files:**
- Modify: `src/minigames/cake_dash/index.ts`
- Create: `tools/parity/cakeDashFeel.test.ts`

**Interfaces:**
- Consumes:
  - `createInputBuffer` (Task 7);
  - `moment`, `setFeelMode`, `setFeelSink` and `feelStep` (Task 2);
  - `anim.land()` and `anim.anticipate()` (Task 5).

**Changes:**
- Each runner holds a kit buffer.
- `pressJump` calls `buf.press("jump", raceT*1000)`.
- The landing and grounded checks call `buf.consume("jump", raceT*1000, 150)`. 150 is Cake Dash's old window, kept so the sim and the goldens stay the same.
- On setup the game sets minigame mode and a sink. The sink sends:
  - sound → `ctx.playSfx`, with pitch converted to `rate = 2^(pitch/12)`;
  - particles → `burstAt` with the matching colours;
  - squash → a cosmetic 0.2 s scale pulse on the runner's holder;
  - flash → nothing, since minigames have no overlay.

  Then `moment()` replaces the `playSfx` calls for jump, land, perfect, bump, slip and win.
- `S.t`, `updateBursts`, the character anim updates and the win beat take `feelStep(dt)`. The fixed sim step keeps the raw `dt`.
- A landing plays `anim.land()` instead of `squash`.
- Teardown runs `setFeelSink(null)` and `setFeelMode("board")`.

- [ ] **Step 1: Write the failing test.** `cakeDashFeel.test.ts` runs Cake Dash through the parity harness on seed 7:
  - `recentMoments()` contains `mg.jump` and `mg.land`;
  - every `mg.*` entry has `sfx` and a picture channel;
  - the set is non-empty;
  - the run's hash equals its golden.
- [ ] **Step 2: Run** `npx vitest run tools/parity/cakeDashFeel.test.ts`. Expected: FAIL (no moments).
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** `npx vitest run tools/parity` (16 files pass and the 15 goldens are unchanged), the full suite, and `node tools/probe-camera-lock.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(cake_dash): moments, kit buffer and acting, sim unchanged`.

### Task 9: Exit gate — A/B captures, turn time, perf, juice review

**Files:**
- Create: `tools/probe-w1-slice.mjs` (outputs go to the git-ignored `tools/out/w1/`), `docs/superpowers/reviews/2026-12-09-w1-juice-review.md`
- Modify: `docs/superpowers/specs/2026-12-09-mario-party-polish-design.md`. The status line becomes "approved 2026-12-09"; add a W1 note under §12 with the measured numbers.

**`probe-w1-slice.mjs`** takes `--base <url>` (default `http://127.0.0.1:5177`) and does four things:
1. **A/B:** seed 7, flags all on vs `?feel=0&shake=0&hitstop=0&audioMix=0&reverb=0&voiceLimit=0`. It takes screenshots at dice land, the blue-space coin gain, the star ceremony at t=0.3 s, and a Cake Dash jump (`?minigame=cake_dash`). The files are `tools/out/w1/<beat>-on.png` and `-off.png`.
2. **Turn time:** a 4-CPU match via `__SSP__.startMatch` with no autoplay, at speed 1. The mean announce-to-announce time of turns 2–4 comes from `__SSP__.phaseLog()`, flags on vs off. It asserts `on − off ≤ 0.5 s`.
3. **Perf:** `__SSP__.perf()` on the idle overview after 3 s settle, flags on vs off, and the same probe against a W0 baseline. The baseline is a worktree at `3ba5ad2` served on port 5178. It asserts draw calls ≤ the baseline + 2 and triangles ≤ the baseline × 1.02. Headless fps is reported, not gated.
4. **Summary:** it prints JSON to stdout and `tools/out/w1/summary.json`.

- [ ] **Step 1: Write the probe and run it.** Expected: all asserts PASS. If one fails, tune the recipe values in `moments.ts`. That is the only place a value changes.
- [ ] **Step 2: Juice self-review.** Open each on/off pair, write one line per QUALITY_BAR §2 bullet (dice, coins, star, movement, hit-stop and shake, nothing waits silently), and give a verdict per beat. Record that it is a self-review, not a fresh critic.
- [ ] **Step 3: Update the spec** status line and the §12 W1 note.
- [ ] **Step 4: Run** `npm run -s typecheck && npm run -s check:boundaries && npx vitest run && npm run -s build`. Expected: PASS.
- [ ] **Step 5: Commit** `docs: W1 exit gate results and juice review`, then push.
