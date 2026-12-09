# Mario Party Polish — Design

Date: 2026-12-09. Status: **approved 2026-12-09** ("Approved, ultracode"; open questions answered, §14). Nothing in this doc is approval to merge. Nothing merges without Joey saying "Merge."

## 1. Intent

The player's words: the game "should feel like Mario Party polish." The look is **Mario Party 7 (GameCube)**: flat cel bands, ink outlines, raw candy colours. `refs/QUALITY_BAR.md` stays as it is.

The player gave a list of about 330 game-development concepts (game feel, fun, UI, netcode, performance, lighting, audio, production). That list is the toolbox, not a checklist to tick. One test decides every item: **would a player feel it as Mario Party polish?** Every item ends in one of the fates below, written down with a reason.

"Seamless" means two things:

1. **One home per idea.** Each concept lives in one shared kit, is tuned once, and every board, ceremony and minigame calls the kit. No game keeps a private copy. Today shake exists twice: a CSS shake of the canvas on the board, and a camera shake inside Coin Grab. Hit-stop exists in Coin Grab only. That is the pattern this plan ends.
2. **Polish rides along with the plan we already have.** The plan is the v1.0 update note (§3). Its 11 ideas get their polish from the kits as they are finished. There is no separate polish track beside them.

## 2. Decisions made in the conversation

| # | Question | Decision | Rejected |
|---|---|---|---|
| D1 | Which Mario Party look? | **A. MP7 (GameCube).** The quality bar is unchanged. | B. Superstars/Jamboree soft lighting (redo every look, phone cost). C. Hybrid soft world with cel characters. |
| D2 | Online minigames | **Shared inputs with a small delay (lockstep).** Every phone sends its inputs per tick, and every phone runs all four seats from the same inputs. | Leave it as is (a guest's real play does not count). Rollback (rewrite every game to save, rewind and replay). |
| D3 | How to build it | **Shared kits first, proven on one slice, then one pass per feature and per game.** | Go down the list item by item (one-offs). One perfect slice first, then copy it (one-offs creep back; online work opens every game twice). |
| D4 | `main` is red (§3.1) | **Fix `main` first (W0):** restore #69's boot guard and the engine-split wiring. | Polishing on top of a red `main`. Dropping the split. |
| D5 | Multiplayer hold | **The hold stands.** W5 (online minigames, emotes) stays gated until Joey lifts it. | — |
| D6 | Performance tooling while the mobile performance plan is parked | **Stays parked.** No new perf tooling and no dynamic resolution. Perf work happens only where the v1.0 note itself requires it (Mall, Immersion on the XS), using the existing `perf()` readings. | Building measurement and a resolution step-down now. |
| D7 | New features | **Yes to all:** a collection book between matches, photo mode, and online emotes (emotes wait for D5). | — |

The calls I made (listed for checking in §13): controller support, the fate of each item in the ledger, the kit layout, the wave order and the budgets.

## 3. Sources and current state

- **The player's list**, in the chat on 2026-12-09. It is reproduced as the ledger in §11.
- **The txt file:** `public/assets/aistudio/Paste_November_30__2026_-_7_20PM_71e58295`, "Super Star Party v1.0 — Update note" (GameDev handoff, Joey's go-ahead 2026-11-30). It has 11 ideas and a global do-not-override list.
- `PLAN.md`, `RULES_ALIGNMENT.md`, `refs/QUALITY_BAR.md`, `docs/engine-split/S1-contract-and-parity.md`, `docs/engine-split/S2-shared-kernel.md`, and `S3-isolated-runtime.md`, which is only on branch `engine-split-s3-isolate`. The split's own plan, `engine-split-PLAN.md`, is not in the repo.

### 3.1 Where `main` is today (`f568058`, read 2026-12-09)

- **First passes of all 11 v1.0 ideas landed** in one commit, `f568058` ("feat: add mall theme and track audio events", pushed to `main` on Dec 7):
  - the star ceremony at 5.0 s hold, pop at 5.75 s and reveal at 7.4 s;
  - `src/game/wanderingBalloon.ts`;
  - fair dice for every hero (`[1..6]`) and `triple_dice`;
  - `src/minigames/tic_tac_toe/`;
  - `src/board/boardHub.ts`;
  - lane changes;
  - `src/board/mall/mallScene.ts` and `src/game/mallRules.ts`;
  - instanced meadow grass with GPU wind and player-bend in `boardFoliage.ts`;
  - `src/game/partySave.ts`;
  - `remind(id)` in `src/ui/tips.ts`.

  This plan polishes them. It does not rebuild them.
- **`main` was red (fixed by W0 on 2026-12-09).** `f568058` was built on the Nov 28 snapshot `c0c75d1` and pushed on top of `d705a60`. Every file it touched went back to its pre-#65 state, which undid five merged PRs: 183 files fully and 14 partly. The two that broke the build:
  - **#69, the boot phase.** `src/screens/screenManager.ts` lost `phase === "booting"`. The 3 tests in `src/screens/startup-order.test.ts` fail. This is the guard that fixed the blank hero (#58).
  - **The engine split wiring (#65, #66).** `workspaces`, the `packages/*` typecheck, `check:boundaries` in CI, and `happy-dom` were removed, and `src/` went back to local copies of the moved files. `tools/parity` and `packages/mg-runtime` tests can't resolve `@ssp/*`.

  - **The rest:** the `sspLog` ban on bare `console.log` (#68), and the shared `tools/lib/browser.mjs` with the removal of the unused probe scripts (#70).

  Measured before W0: `npx tsc --noEmit` gave 5 errors, and `npx vitest run` gave 3 failed files and 466 passing tests. W0 re-applied all five PRs with a three-way merge (base `c0c75d1`). It then pointed four new files at `@ssp/shared` and carried the fair-dice roster edit to `packages/shared`. After W0: the typecheck, `check:boundaries` and the build pass, and 38 files and 502 tests pass, including 15/15 parity goldens.
- **Online:**
  - The board is lockstep: shared seed, relayed choices, and a snapshot hash at each sync point.
  - In minigames, every phone drives the other humans as CPUs (`automatedSeatIds`), and the host's copy decides the result. A guest's real play does not count.
  - The phone relay is not deployed ("do not deploy" in `party/README.md`).
- **The engine split** (`packages/contract`, `packages/mg-runtime`) already defines most of what D2 needs:
  - tick-stamped seat inputs (`MgStamped`), `inputDelayTicks`, and a host-sequenced input log (`MgFrame.toTick`);
  - a fixed 1/60 s step with at most 5 steps a frame;
  - periodic sim hashes, `takeover` for a dropped phone, and the crash policy;
  - `dmath`: sin, cos and the rest built from `+ - * / sqrt floor`, matched bit for bit on an iPhone 13 Pro Max, WebKit and Chromium.

  S1 measured 431 non-deterministic `Math.*` calls in `src/minigames`.
- **Already in the game:**
  - Board camera: critically damped follow, walk lead, ceremony focus, hold and aim, lively swoops, output spring (`boardScreenPlaceholder.ts`).
  - Minigame camera: `followCamera.ts` and `framing.ts`.
  - Audio: music, sfx and crowd buses, stinger ducking, a limiter, and a music director with intensity.
  - Animation: 6 states (`idle walk jump cheer sad squash`).
  - Input: touch pads, keyboard mapping, `STICK_DEADZONE = 0.15`. Cake Dash has a 0.15 s jump buffer and a fixed step.
  - Presentation: curtain, starburst and spin wipes; tips; the rules guide; Off/Low/High effects; reduced motion (12 places).
  - Measurement and tracking: GA4 (6 custom events); `perf()` reports fps, ms, average ms, draw calls and triangles; seed-7 goldens.
- **Not in the game:** controllers, haptics, remapping, a frame-time spread (p95/p99), audio panning, reverb or voice limits, and an accessibility page beyond effects and tips.

## 4. Goals

1. Every big moment answers with sound and picture together: dice, coin, star, hit, win and loss. Rumble is added where the device allows. All of it is tuned in one table.
2. Controls feel generous everywhere a game jumps, aims, times or steers. Inputs are never lost, and timing windows forgive near-misses.
3. Characters are never frozen. They anticipate, follow through, fidget, and react to every event with personality.
4. The board camera directs like MP7: it leads the walker, punches in on moments, reveals the next star, and never jerks.
5. The mix sounds broadcast-ready: varied sound effects, capped voices, music that ducks and lifts, and an echo that suits each board.
6. Polish costs no frame rate on **Joey's iPhone XS**. This is checked with the existing `perf()` readings and playtests. New perf tooling waits for the parked mobile performance plan (D6).
7. Online minigames count every human's real play (D2), when multiplayer is back on (D5).
8. Anyone can play: remappable keys and pads, controller menus, colour-blind support, motion comfort, and readable text.
9. Every fate in the §11 ledger is visible, with its reason.

## 5. Non-goals

- Photoreal or modern-Mario-Party rendering (D1). That means no PBR, GI, ray tracing, tone mapping, DOF, SSAO or SSR.
- Rollback netcode (D2).
- New boards, new minigames, or new rules beyond the v1.0 note. Polish never changes what a v1.0 idea does. It changes how it feels.
- Answering the v1.0 note's own open questions: mall 2x cadence, tic-tac-toe draws and teammate wins, and which mechanics get reminders.

## 6. Anti-goals (a failure even if it "works")

- **Slower turns.** MP7 pacing is 20–30 s a turn. Polish may add at most **0.5 s to a turn**, outside Joey's approved 5 s star celebration. Nothing waits silently.
- **A camera that moves because of input in a minigame.** The camera lock stays: no shake in minigames.
- **Presentation that touches gameplay randomness.** Feel, acting, camera, audio and particles never read or advance `rng.ts` or `ctx.rng`. A seed still plays the same match.
- **A frame drop on Joey's iPhone XS** caused by polish.
- **A private copy of a kit** inside a game or screen.
- **Comfort ignored:** shake, flashes or swoops that ignore reduced motion or the new comfort settings.
- **Feedback that relies on rumble.** iPhones can't buzz from a web page, so every moment must read with rumble off.

## 7. Constraints

From the v1.0 note's global do-not-override list:

- Nothing merges without Joey's "Merge."
- Must play well on Joey's iPhone XS.
- `rng.ts`: one seed, one match. Presentation uses its own seeds.
- Extend `celebrateStar`; don't replace it.
- The Grand Prize Balloon stays as it is.
- Existing boards stay as they are.
- Downtown PR #62 stays paused.
- Multiplayer stays on hold.
- Parked work stays parked: PWA, PR #35, and the **mobile performance / screen-fit plan**.

Also:

- **Platform:** WebGL2 through Three.js 0.182 in iOS Safari and Android Chrome. There is no ray tracing, mesh shaders, VRS, multi-draw-indirect or async compute. Safari has no Vibration API. Gamepad rumble works only where the browser exposes it (Chrome and Edge today). Nothing on the web drives adaptive triggers.
- **Camera lock** (`docs/superpowers/specs/2026-10-15-fifty-minigames-design.md`): a minigame camera never moves from input and never shakes. Coin Grab's camera shake (`coin_grab/game.ts:1004–1014`) breaks that rule today and is fixed in its pass.
- **Effects quality** Off/Low/High is visual only. Reduced motion is honoured.
- **CI** is the existing `check` workflow. Probes run against `npm run dev` on port 5177.

## 8. Architecture: the kits

Rules for every kit:

- **Boundary-clean.** A kit imports only `three`, the contract's `dmath`/`rng` and other kit code, never `src/board`, `src/game` or `src/screens`. That way minigames can use it both in the page and inside the split's iframe.
- **Presentation-only**, unless the kit says otherwise.
- **Off switch.** Every kit can be switched off through the flags registry (§8.7) for A/B captures.

### 8.1 Feel kit — "moments" (`kit/feel`)

One call, `moment(name, { at?, seat?, strength? })`, fires a named recipe. **All recipes live in one table** (`kit/feel/moments.ts`). A recipe can include:

- `sfx`: a name and its variants;
- `haptic`: duration in ms and strength 0–1;
- `hitstop`: ms;
- `trauma`: 0–1;
- `flash`: colour and ms;
- `impactFrame`: a 1–2 frame ink-silhouette flash, kept for the biggest beats;
- `particles`: a preset;
- `react`: who acts how (handed to §8.4);
- `music`: duck, stinger or lift.

Rules:

- **Layering:** every recipe has at least two channels, and sound plus picture are always two of them. Rumble is an extra and is never the only channel.
- **Hit-stop:**
  - On the board it pauses the presentation clock, turn-loop timers included. Board timing never feeds the rng.
  - In minigames it is **visual-only time dilation**: the sim never pauses, so timing stays fair and lockstep stays in step.
  - Autoplay turns it off, the same way autoplay shortens other beats today.
  - At most one hit-stop per 250 ms. Moments within 50 ms of each other merge.
- **Trauma shake:** shake is trauma squared, with linear decay and smooth noise from the cosmetic seed. It is applied as a camera layer (§8.3) on the board and in ceremonies only. It replaces the CSS canvas shake in `boardScreenPlaceholder.ts:903`. Inside a minigame (camera lock), trauma becomes squash on the object that was hit, plus a flash.
- **Haptics:** `navigator.vibrate` on Android and `gamepad.vibrationActuator` where it exists. Elsewhere, including iPhones, it does nothing.
- **Gates:** comfort settings scale or disable shake, flash, impact frames and haptics (§8.6). Reduced motion sets shake to 0 and impact frames off. Effects Off cuts particles to a minimum.
- **Output seam:** a `FeelSink` (sound, haptic, music). The board passes in the real audio engine. Inside the split's iframe the sink posts contract messages (`sfx`, `music`, plus a new `feel` message at W5).
- **Debug:** `__SSP__.moments()` logs recent moments, so probes can assert things like "every coin gain had sound and picture."

### 8.2 Input kit (`kit/input`)

- **Devices:** touch (today's `touchPad`), keyboard (today's `padKeys`), and **gamepad (new)**. The gamepad is polled once a frame with the standard mapping: A confirm, B back, D-pad or left stick to move, triggers for hold. It feeds the same `MinigameInput` calls, so CPU and human seats keep one code path.
- **Buffer:** `press(action, t)` and `consume(action, windowMs)`. The default window is 120 ms. Presses during hit-stop, a landing squash or a countdown's last frames are kept, not dropped. This generalises Cake Dash's `JUMP_BUFFER`.
- **Grace (coyote-style):** `grace(stateChangedAt, windowMs)`, for "a press just after the window closed still counts."
- **Stick shaping:** radial inner dead zone 0.15 (today's value), outer 0.95, and a response-curve exponent of 1.6. A game can override these. `stickGround()` moves onto this.
- **Dial and aim sensitivity curves**, per pad kind.
- **Aim assist:** `assist(aim, targets, { coneDeg, strength })`. It is **part of the sim** (dmath, deterministic), applies to human seats only, and each game opts in. Because it is computed from the input inside the sim, every peer agrees (D2).
- **Cancelling rule:** a gameplay input always beats a cosmetic animation. For example, a dash interrupts a landing squash.
- **Remapping:** keyboard and gamepad bindings, saved under `ssp.bindings.v1` (a new key; settings keys are never reused). The UI lives in §8.6.
- **Menu focus:** spatial D-pad and arrow navigation over DOM buttons, with a thick ink focus ring and a squish. It keeps the 48 px target rule.
- **Debounce:** UI buttons ignore a second press within 250 ms. The existing "one tap is one action" rule stays.
- **Local echo:** on a local press, the button squish and click play the **same frame**, even when the sim applies the press later (online delay). This is the "optimistic UI" and "perceived latency" answer.
- **Stream:** the kit outputs contract `MgInput` events stamped with a tick. Offline they apply on that tick. Online (W5) the transport carries them.

### 8.3 Camera director (`kit/camera`)

This extracts the board camera that is in `boardScreenPlaceholder.ts` today into one module with **named shots** and a fixed layer order:

1. **Base shot:** `overview`, `followWalker`, `dicePunch`, `ceremonyHold`, `reveal(target)`, `elevatorFollow` (mall), `aim` or `photo` (§9.1).
2. **Damping:** critically damped, with settle time set per shot (today's `CAM_SETTLE_*`).
3. **Lively swoops** (`lively/shots.ts`).
4. **Trauma shake** (§8.1).
5. **Output spring** (today's `CAM_OUTPUT_SMOOTH`).

Look-ahead while walking leans toward the next two spaces. Ceremonies request shots by name and must release them (a watchdog releases a shot that outlives its beat by 2 s). Reduced motion gives shorter swoops and no shake. **Mall:** shots are floor-aware, and anything between the camera and the focus gets a dithered fade.

Minigames keep `framing.ts` and `followCamera.ts`. The director wraps them and refuses shake there. `probe-camera-lock` stays the gate.

### 8.4 Character acting (`kit/acting`, extending `AnimController`)

- **New beats:**
  - `anticipate`: a crouch before a jump or hop;
  - `land`: a settle with overshoot, which is the follow-through;
  - reactions `shock`, `laugh` and `sulk-big`;
  - idle fidgets after about 4 s still, one set per hero;
  - `lookAt(target)`: head and eyes turn toward the die, the star or a rival.
- **Secondary motion:** spring on ears, antennae, tails and hats, through per-model hooks.
- **Squash and stretch:** one parameter set per hero, carrying weight and heft. Tusk lands heavy; floaters land soft.
- **Apex hang:** every hop and jump arc slows near the top and falls faster.
- **Foot plant:** a leg-height clamp on stairs, ramps and escalators (Cruise, Mall). Floaters are exempt.
- **Reactions table:** an event maps to who reacts and how. For example: the buyer cheers, the leader's rivals groan, and last place cheers when the leader loses coins. A per-hero personality scale sets the size of each reaction.
- Uses the cosmetic seed only.

### 8.5 Audio mix (extending `src/audio/audioEngine.ts`)

- **Voice limiting and priority:** at most 3 copies of one sfx name and 16 sfx voices in total. Low-priority voices are stolen first, and ceremony and UI sounds are never stolen.
- **Variation:** each play gets pitch jitter of ±60 cents, volume jitter of ±1.5 dB, and round-robin variants where they exist.
- **Panning:** sounds are placed by their screen x (a stereo pan of up to ±0.6). This is the phone-sized stand-in for spatial audio. HRTF is left out (§11).
- **Emitters:** looping board sounds (Ferris wheel, fountain, food court) fade with camera distance and stop beyond their range. This is audio LOD.
- **Reverb zones:** one shared convolver with a generated impulse per board theme: open fair, ship deck and halls, mall atrium. It is swapped on board change, and a send level is set per sound.
- **Occlusion:** a low-pass filter while the camera is inside a closed room or behind glass (mall).
- **Ambience beds** per board, on the crowd bus.
- **Adaptive music:** the existing director adds a lift (key or tempo) in the last 5 turns and on a star chase. Stinger ducking stays.

### 8.6 Comfort and access (`src/ui`, in the pause menu and Title settings)

- **Settings:**
  - screen shake 0, 50 or 100%;
  - flashes on or reduced;
  - camera motion full or reduced;
  - rumble on or off;
  - text size 100, 115 or 130%;
  - **colour-blind help**, off by default so existing boards look the same unless a player turns it on: a shape on each player colour (chips, markers, tiles), and glyphs on red and blue spaces;
  - **captions** for sound-only cues (for example "[Grumpus laughs]");
  - **remapping** (§8.2).

  Each is saved under its own new key.
- **Controller navigation** reaches every menu (§8.2).
- **An audit checklist** runs on every screen during its pass:
  - visual hierarchy;
  - recognition over recall (an icon plus a label);
  - Hick's law (no more than 3–4 primary choices);
  - Fitts's law (targets of 48 px or more, the primary action nearest the thumb);
  - consistent placement;
  - text legible at arm's length (at least 14 CSS px);
  - safe areas.
- **Localization is not built** (§11). Text that new kit UI adds goes through one string table, so translating later is cheap.

### 8.7 Production: flags, measurement and safety nets

- **Flags:** a registry in `src/config/flags.ts` folds in `?fx`, `?lively` and `?intro` and adds `feel`, `shake`, `hitstop`, `haptics`, `gamepad`, `aimAssist`, `reverb` and `voiceLimit`. Each can be set by URL or localStorage. Each one is a kill switch.
- **Perf (D6: the mobile performance plan stays parked):**
  - No new perf tooling: no percentile timings, no on-screen meter, no CI perf gate, no shader warm-up pass, no dynamic resolution. These are listed as PARKED in §11, ready for when that plan comes back.
  - Kit code follows two coding rules: no allocations per frame in hot paths, and nothing heavier than what it replaces.
  - Checks use what exists: `perf()` (fps, ms, draw calls, triangles) on the slice and on each v1.0 idea, compared with `main`, plus playtests on Joey's XS.
  - The only optimisation work is inside the v1.0 ideas whose note requires the XS: the Mall (#8) and the Immersion update (#9).
- **Telemetry (GA4, no personal data):**
  - turn time;
  - each minigame's result, human vs CPU place;
  - roll faces by seat type (to check the "AI rolls too high" feeling);
  - landing counts per board space (the heatmap);
  - reminders shown;
  - comfort settings in use;
  - errors: `window.onerror` and `unhandledrejection` sent as GA4 `exception`. This is crash reporting with no new service.
- **Safety nets:**
  - **Invariants** (dev asserts): coins ≥ 0, stars ≥ 0, a ranking is a permutation of the four seats, payout happens once per `roundId`.
  - **Fuzzing:** a nightly sweep of 200 seeds × every board under autoplay checks invariants and that nothing softlocks. Seeded input fuzzing runs on minigames.
  - **Property tests:** save, load and continue gives the same result as an uninterrupted run. Every seat's faces are uniform. Payouts sum correctly. These use seeded loops, with no new dependency.
  - **"Vacuously true" guard:** every "for all" probe also asserts its set is not empty.
  - **Visual regression:** nightly screenshot goldens of about 12 beats at a fixed seed and fixed step, with a pixel tolerance.
  - **Bisecting:** `tools/bisect-seed.mjs` for `git bisect run`.
  - **A/B captures:** the same seeded beat with a flag on and off, side by side, for critics.
  - **Blind review:** critics follow `QUALITY_BAR.md`, comparing blind.

## 9. The v1.0 ideas, polished

The first passes are on `main` (§3.1). Each idea gets **one polish pass** that uses the kits. The pass never changes the idea's rules or its do-not-override list.

| v1.0 idea | Polish it gets (kit) | Watch-outs from the note |
|---|---|---|
| 1. Star celebration | `ceremonyHold` then `reveal(newStar)` shots, damped, with look-ahead (camera). Moment `star_get`: 80 ms hit-stop, impact frame, trauma 0.35, fanfare stinger with duck, a 120 ms rumble, confetti (feel). Anticipation crouch, a jump with follow-through, rivals react (acting). A key lift (audio). | Keep Joey's 5 s lock. Every exit path releases the camera (the director's watchdog). The reveal reuses the already-chosen spot and draws no rng. |
| 2. Wandering minigame balloon | Telegraph the next drift (a puff plus a whoosh pan). A shape and colour distinct from the Grand Prize Balloon (colour-blind safe). An off-screen marker. A panned sound. Moment `balloon_swap` for the final-turns flip (tiles turn blue in a cascade). Moment `instant_minigame` ("!" and a record scratch). | Presentation only. Contact checks stay in the rules. |
| 3. AI rolls too high | Perceived fairness: each face reads clearly and the total counts up. Telemetry on faces by seat type. A property test that faces are uniform over 10k seeds. | No dice rule change. That belongs to the overhaul. |
| 4. Dice overhaul (3–6 dice) | **All dice thrown at once**, landing 60–90 ms apart, so more dice do not mean more time. Each landing gets a tick sound with rising pitch, a squash and a light rumble. The total counts up with rising sound. A 6 sparkles. The dice punch scales with the number of dice. | Pacing budget: 3 dice must not take longer than today's single die. `__forcedDice` still works one face at a time. |
| 5. 2v2 tic-tac-toe | Done as a minigame pass (§10). Big cells (Fitts), a grid cursor for controllers, X and O shapes plus team colours, a clear "whose turn" tell, a `win_line` moment, and a "thinking" tell for CPUs. | Its open questions (draws, teammate win) stay with Joey. |
| 6. Opening hub | A landmark for each board's hub. Moment `coins_dealt`, a coin shower with layered feedback. A hub shot that opens on the hub. | Presentation only. Coins are dealt once. |
| 7. Board path | Breadcrumbs: faint arrows at forks toward the star, sized so they don't nag. Decals. Texture density, mipmaps and anisotropic filtering so trails don't shimmer. Leaf litter and wind on the Fairground trail. Space disks get a bevel and rim band, and a bob on landing. | Lane bake cost. Downtown follows #62. |
| 8. Bubble Gum Mall | **Performance:** visibility cells per floor and room (the stand-in for occlusion culling), LOD and HLOD for rooms, impostors for far shelves, instanced products, a draw-call and triangle budget, shader warm-up. **Loading masking:** escalator and elevator rides. **Wayfinding:** a floor indicator, a compass and floor map, waypoints to the star and the wanderer, one landmark per wing. Ambient shoppers (instanced, with LOD). Atrium reverb, food-court bed, a muzak music variant, occlusion low-pass in rooms. Glass draw order, painted shine streaks, dithered fade on occluders. Moment `sale_offer`. | The XS budget (Downtown sits near 120k triangles). Mall rules stay mall-only. |
| 9. Immersion update | Wind at three frequencies (trunk, branch, leaf). A back-light tint for foliage translucency (High only). Grass density falloff with distance and small-object culling. Biome scatter rules per board. Grounding rings under props. Alpha-to-coverage on leaves when MSAA is on. | Uses the cosmetic seed. No carnival plants on the Cruise or in the Mall. XS budget. |
| 10. Party resume | **Atomic** saves (write a temp key, verify, swap). Versioned saves with a clear refusal on mismatch. Invariants checked on load. Property test: save at any beat, load, continue gives the uninterrupted result. A placeholder card while the snapshot image decodes. Autosave on quit runs once only. | No gameplay draws in the snapshot. Never overwrite a slot without asking. |
| 11. Tutorial reminders | Contextual prompts at the moment of the mistake. Delivered in the world by the Fizzy Barker (diegetic). The thing to tap is highlighted (teach by doing). Telemetry on what triggers them, to tune the rate limits. | The list of mechanics is Joey's call (still open). Never shown for CPUs or under autoplay. |

### 9.1 New features (D7, approved 2026-12-09)

These are new features, not polish, so each one gets the details it still needs before its plan.

- **Collection book (meta loop, collections).**
  - What it is: a between-match collection, the way MP7's Duty-Free Shop works. Playing earns something that fills a book kept on this device.
  - Open before its plan: what is collected, how it is earned, and where the book opens from. It gets **its own short design at W3b**. This doc does not invent its contents (the v1.0 note's "don't invent" rule).
  - Fixed now:
    - It is saved under its own new storage key, never a settings key or `ssp.partySaves.v1`.
    - Earning never changes a match's rules, coins or rng.
    - It uses the feel kit for unlock moments.
- **Photo mode** (W2).
  - From the pause menu on the board: hide the HUD, then orbit and zoom the camera within the board's bounds using the camera director's `photo` shot.
  - Save a PNG through a canvas readback (the same approach as the Party resume snapshot). The match stays frozen while it is open.
  - Presentation only: no rng draws, and the camera is restored exactly on exit.
  - Not in minigames, where the camera lock applies.
- **Emotes** (W5, gated on D5).
  - In online rooms, a small wheel of reactions shown over your hero on the other phones. They are sent as a new relay message.
  - Presentation only. They are never needed to play.
  - Built when multiplayer comes off hold.

## 10. Minigame pass (one per game)

There are 16 games: balloon_pop, bumper_balls, cake_dash, chalk_trails, coin_cannon, coin_grab, crank_coaster, drum_solo, memory_match, pie_flick, pipe_puzzle, push_of_war, quick_draw, row_rumble, slingshot_summit and tic_tac_toe. `control_lab` stays a test rig.

Each pass opens the game once and does all of this:

1. **Fixed 60 Hz sim step with render interpolation.** This also closes S1's gap, where live play at a variable frame rate is not bit-identical.
2. **dmath** in sim code. The Rapier games (bumper_balls, coin_grab, push_of_war) move to `@dimforge/rapier3d-deterministic-compat@0.21.0`, the same version as today.
3. **Seat-aware inputs:** every seat reads the input kit's stream. A human and a CPU go through the same calls.
4. **Feel:** the game's events get rows in the moments table: score, hit, miss, last 5 seconds, win and loss. Coin Grab's own shake and hit-stop move into the kit, and its camera shake becomes object squash (camera lock).
5. **Controls:**
   - buffer and grace windows;
   - stick curves;
   - aim assist for aim games: Slingshot Summit, Pie Flick, Coin Cannon, and a larger tap radius in Balloon Pop;
   - a ledge teeter of about 150 ms before a ring-out in Bumper Balls;
   - acceleration and friction curves, and momentum carried through bumps, in the contact games;
   - apex hang in Cake Dash.

   Variable jump height, fast fall, air control and corner correction are used only where the game's own design calls for them. They are decided in that game's pass, never forced.
6. **Telegraphing:** every hazard and timing cue gives at least 300 ms of warning, in picture and sound. The last 5 s get a ticking countdown.
7. **Acting:** every character reacts to their own score or hit, and idles during waits.
8. **Access:** player markers carry shapes. Flashes respect the comfort settings.
9. **Perf:** no allocations per frame in `update`. `perf()` fps and draw calls are no worse than before the pass.
10. **Tests:**
    - the parity golden is re-recorded on purpose, with the diff reviewed in the PR;
    - the game's probe passes;
    - a seeded scripted-human golden is added;
    - before/after A/B captures are attached for the critic.

Because W0 restores the engine split (D4), each game's pass is two PRs. First comes the port: parity-proven, no gameplay change, following the split's S5–S10 slices. Then comes the polish, with the goldens re-recorded. The split's iframe path stays offline until D5 lifts. The game ends up online-ready anyway (items 1–3).

## 11. The ledger: every item on the list

Fates:

- **HAVE:** already in the game. It is kept and moved into its kit.
- **IN:** build it.
- **STAND-IN:** a cheap version that fits MP7 and the XS.
- **OUT:** left out on purpose, with the reason given.
- **GATED:** planned, but waits for multiplayer to come off hold (D5).
- **PARKED:** planned, but waits for the mobile performance plan to come back (D6).
- **YES:** a new feature, approved in chat on 2026-12-09 (D7).
- **RULE:** a design principle, applied in every pass and review, not a build item.

### Game feel

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Coyote time | IN | input `grace()` | Late-press grace in timing games and at ring edges. No game has platform ledges. |
| Jump buffering | HAVE→IN | input buffer | Cake Dash's 0.15 s buffer becomes the kit default for every jump. |
| Input buffering | IN | input buffer | Presses during hit-stop, recovery or the last countdown frames are kept. |
| Hitstop | HAVE→IN | feel | Coin Grab only today. Board: pauses the clock. Minigames: visual-only. |
| Impact frame | IN | feel | Biggest beats only: star get, KO, minigame win. |
| Screen shake / trauma | HAVE→IN | feel + camera | Trauma model. Board and ceremonies only (camera lock). Comfort setting. |
| Camera lead / look-ahead | HAVE | camera | The board walk lead becomes the `followWalker` shot. |
| Camera damping / smoothing | HAVE | camera | Critically damped springs, unchanged, moved into the director. |
| Acceleration curves | IN | input + contact games | Per-game curves in the contact games. Board hops use the easing library. |
| Deceleration / friction curves | IN | contact games | As above. |
| Air control | OUT | — | No game in the roster has steerable jumps. Revisit if one is added. |
| Variable jump height | IN (per game) | Cake Dash pass | Decided in the game's pass. Not forced onto every jump. |
| Apex hang / gravity modulation | IN | acting | Every hop and jump arc, on the board and in minigames. |
| Fast fall | OUT | — | No game needs it. Revisit per game. |
| Corner correction | OUT | — | No game has ceilings or corners to clip. |
| Ledge forgiveness | STAND-IN | Bumper Balls | A teeter of about 150 ms before a ring-out. Readable and forgiving. |
| Step-up / step offset | IN | acting | Hop arcs adapt to height (Cruise stairs, Mall escalators and steps). |
| Slope handling | IN | acting | Body tilt and foot plant on ramps (Starlight Rise, decks). |
| Animation cancelling | IN | input rule | A gameplay input always beats a cosmetic animation. |
| Animation principles (anticipation, follow-through, overshoot) | IN | acting | `anticipate`, `land` with overshoot, secondary springs. |
| Squash and stretch | HAVE→IN | acting | One parameter set per hero. |
| Easing curves | HAVE→IN | `kit/feel/ease.ts` | One easing library. Today's copies in about 45 files get swapped in as each pass touches them. |
| Root motion | OUT | — | Movement is procedural tweens. No authored clips carry root motion. |
| Motion matching | OUT | — | Needs a large motion-capture database, and doesn't fit toy characters. |
| IK / foot planting | STAND-IN | acting | A leg-height clamp, not full IK. |
| Procedural animation | HAVE | acting | Hop arcs and floaters, extended. |
| Ragdoll / active ragdoll | STAND-IN | acting | A procedural "KO tumble" (spin, squash, bounce) in contact games. |
| Juice | IN | feel | The whole feel kit. |
| Feedback layering | IN | feel rule | At least two channels per moment, always sound plus picture. |
| Haptics / rumble | IN | feel | Android and gamepads only. iPhones can't. Comfort toggle. |
| Adaptive triggers | OUT | — | No web API. |
| Aim assist / magnetism | IN | input `assist()` | In the sim, human seats only, aim games only. |
| Input dead zones / response curves | HAVE→IN | input | Radial 0.15, outer 0.95, curve 1.6. |
| Turn rate / sensitivity curves | IN | input | Dial and aim curves. |
| Readability / telegraphing | IN | minigame pass, wanderer | 300 ms or more of warning in picture and sound. |
| Weight / heft | IN | acting | Squash, landing shake and timing scaled per hero. |
| Momentum preservation | IN | contact games, board hops | Velocity carries through bumps. Hops chain without stopping. |

### Fun and motivation

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Core loop | HAVE | — | Roll, move, space, minigame. Pacing budget §6. |
| Meta loop | YES | §9.1 collection book | A collection between matches, the way MP7's Duty-Free Shop works. |
| Flow | RULE | reviews | No dead air. Difficulty set by the CPU level. |
| Emergence | RULE | — | Items × spaces × balloons already interact. Keep them composable. |
| Systemic design | RULE | — | Kits are the systemic layer for polish. |
| Affordance | RULE | audits | Tappable things look tappable (squishy, inked). |
| Signifiers | IN | v1.0 #2, #7, mall | Wanderer shape, fork arrows, sale tags, space glyphs. |
| Discoverability / secrets | STAND-IN | lively board | Tappable scenery reactions while waiting. Hidden Blocks already exist. |
| Variable reward | HAVE | — | Hidden Blocks, ? spaces, minigame payouts. |
| Intrinsic vs extrinsic motivation | RULE | — | Play is the reward. Coins and stars are the score. |
| Mastery curve | HAVE | — | PERFECT bands, CPU levels. Each minigame pass keeps a skill ceiling. |
| Difficulty curve / pacing | HAVE | — | CPU levels. The turn budget in §6. |
| Rubber-banding (difficulty) | HAVE | — | Barker pity, Grumpus. Minigame CPUs stay fixed, so results stay fair and seeded. |
| Risk vs reward | HAVE | — | Star bundles, Dueling Glove, the wanderer. |
| Meaningful choice | HAVE | — | Forks, items, shops. Each fork shows enough information to choose. |
| Player agency | HAVE | — | — |
| Player expression | STAND-IN | acting | Per-hero personality in reactions. |
| Sandbox / toybox | STAND-IN | lively board | The tappable scenery above. |
| Environmental storytelling | IN | v1.0 #6, #8, #9 | Hubs, mall rooms, props placed with intent. |
| Ambient life | HAVE→IN | crowd, mall | Mall shoppers added. |
| Points of interest density | RULE | board passes | Something to look at in every frame. |
| Weenies / landmarks | HAVE→IN | v1.0 #6, #8 | Ferris wheel, ship funnel. One per mall wing. |
| Golden path | IN | v1.0 #7 | Trails lead the eye along the main loop. |
| Breadcrumbing | IN | v1.0 #7 | Faint fork arrows toward the star. |
| Onboarding / FTUE | HAVE | — | How to Play, the opening tour, practice beats, tips. |
| Teach by doing | HAVE→IN | v1.0 #11 | Practice beat, plus reminders that highlight the thing to tap. |
| Diegetic UI | IN | v1.0 #11 | The Barker delivers reminders. Dice and signs live in the world. |
| Social presence | IN / GATED | acting; §9.1, W5 | Locally, CPU reactions to rivals. Online, emotes (YES, waits for D5). |
| Collections / completionism | HAVE / YES | §9.1 collection book | Stamps exist. The collection book adds the between-match set. |
| Daily rhythm / day-night | HAVE | lively night | Day and night within a match. No real-world clock (MP7 has none). |
| Photo mode | YES | §9.1 photo mode | Pause, hide the HUD, orbit within limits, save a PNG. |
| Replayability | HAVE | — | Boards, packs, seeds, CPU levels. |

### Responsiveness

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Perceived latency | IN | input local echo | Feedback on the same frame for every local press. |
| Optimistic UI | IN | input local echo | Online board choices also show at once and are confirmed by the relay. |
| Graceful degradation | HAVE | — | Effects tiers, Rapier load failure, silent audio failure. |
| Progressive enhancement | HAVE→IN | — | High tier extras. Gamepad when one is present. |
| Skeleton screens / placeholders | IN | minigame menu, resume slots | Card placeholders while clips and snapshots load. |
| Instant feedback | IN | feel | Every UI press has sound (the quality bar already says so). |
| Debounce / throttle | IN | input | A 250 ms UI guard. Resize is throttled. |
| Prefetching | IN | roulette | Fetch the dealt minigame's chunk while the roulette spins. |
| Loading masking | HAVE→IN | wipes, VS splash, mall rides | Escalator and elevator rides hide floor loads. |

### Interface

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Progressive disclosure | HAVE | tips | — |
| Information scent | RULE | audit | Buttons say where they go. |
| Visual hierarchy | RULE | audit | — |
| Gestalt principles | RULE | audit | Group player chips, items and prices. |
| Fitts's law | HAVE→RULE | audit | 48 px targets. Primary action nearest the thumb. |
| Hick's law | RULE | audit | No more than 3–4 primary choices per screen. |
| Recognition over recall | RULE | audit | An icon plus a label, always. |
| Consistency / standards | RULE | kits | One button style, one confirm and back mapping. |
| Mental model | RULE | rules guide | Spaces explain themselves on landing. |
| Wayfinding | IN | v1.0 #8 | Floor indicator, landmarks. |
| Minimap / compass | IN | v1.0 #8 | Mall only (two floors). Other boards fit on screen. |
| Waypoints / markers | IN | camera/UI | Off-screen arrows to the star balloon and the wanderer. |
| Contextual prompts | HAVE→IN | v1.0 #11 | — |
| Focus states / controller navigation | IN | input | — |
| Readable text at distance | RULE | audit | At least 14 CSS px. Text size setting. |
| Safe area / overscan | HAVE | — | Safe-area padding exists. |
| Accessibility (remapping, subtitles, colour-blind modes, motion comfort) | IN | §8.6 | — |
| Localization | OUT (prepared) | string table | No second language is planned. New UI text goes through one table. |

### Responsiveness and multiplayer

D2 is lockstep with input delay. Items that only make sense for prediction or server-authoritative models are left out for that reason.

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Client-side prediction | OUT | — | Lockstep with delay. Local echo gives the instant feel. |
| Server reconciliation | OUT | — | Nothing to reconcile. Hashes catch any drift. |
| Rubber-banding (network) | OUT | — | No corrections exist in lockstep. |
| Entity interpolation | STAND-IN | minigame pass | Render interpolation between fixed sim ticks, online and offline. |
| Extrapolation / dead reckoning | OUT | — | Lockstep. |
| Lag compensation / rewind | OUT | — | Lockstep. |
| Rollback netcode | OUT | — | Decided (D2). |
| Authoritative server | OUT | — | The host's input log is the authority. The server only relays ("do not deploy" in `party/README.md`). |
| Tick rate | GATED | W5 | Sim at 60 Hz. Input batches at 30 Hz. |
| Snapshot compression / delta encoding | STAND-IN | W5 | Only inputs are sent: stick values quantised to int8, sent only when changed. |
| Interest management / relevancy | OUT | — | Four players, one arena. |
| Jitter buffer | GATED | W5 | Adaptive input delay of 4–10 ticks, from measured round-trip time and jitter. Starts at 6. |
| Clock synchronization | GATED | W5 | The host's tick clock. Peers estimate their offset by ping-pong. |
| Input-to-photon latency | IN / PARKED | input local echo | The local echo shows on the same frame (IN). Measuring it is perf tooling (PARKED, D6). |
| Bandwidth budget | GATED | W5 | At most 8 KB/s up per phone. |
| Cheat resistance | STAND-IN | W5 | Contract validators plus hash compare. A friends game needs no anti-cheat. |
| Systems correctness | RULE | §8.7 | The items below. |
| Liveness | IN | camera watchdog, W5 heartbeat | Every wait has a timeout and a fallback, including ceremony camera releases now. |
| Deadlock freedom | IN | — | No two-sided waits. The host decides. Watchdogs. |
| Livelock | IN | fuzz | CPU AI must make progress. The nightly fuzz checks this. |
| Starvation | IN | audio priority, input log | Key sounds are never stolen. The input log orders by tick, then seat. |
| Race conditions | IN | W0, saves | The boot phase (#69 regression), a goto during a wipe, a save during a transition. |
| Linearizability | RULE | saves, settings | One writer, read-your-writes. |
| Serializability | IN | W5 | One host-sequenced input log. Board choices already work this way. |
| Eventual consistency | OUT | — | Lockstep needs exact agreement. Only analytics is "eventual". |
| Idempotency | IN | payouts, saves, messages | Once per `roundId`. Autosave runs once. A resent message is ignored by its sequence number. |
| Atomicity | IN | saves, purchases | Temp key then swap. Coins and the item change together. |
| Determinism | HAVE | — | Seeded `rng.ts` and `ctx.rng`. Presentation uses `fxRng`. |
| Fixed timestep | IN | minigame pass | Every minigame sim at 1/60 s. The board stays variable-dt (presentation). |
| Floating-point determinism | IN | minigame pass | `dmath` in sim code. Rapier's deterministic build. |
| Large-world coordinates / origin rebasing | OUT | — | Boards are under about 200 units, so float precision is fine. |
| Invariants | IN | §8.7 | — |
| Vacuously true | IN (test rule) | §8.7 | Every "for all" check asserts its set is not empty. |
| Fuzzing | IN | §8.7 | — |
| Property-based testing | IN | §8.7 | — |
| Golden / snapshot tests | HAVE→IN | — | Plus scripted-human and visual goldens. |
| Regression gates | HAVE→IN | CI | Visual goldens run nightly. A perf trend gate is PARKED (D6). |

### Performance

| Item | Fate | Where | Why / how |
|---|---|---|---|
| Frame budget | PARKED | — | 16.7 ms on the XS. Checked with the existing `perf()` meanwhile. |
| Frame pacing | PARKED | — | Track hitches, not just averages. |
| Percentile frame times (p99 / 1% lows) | PARKED | — | A 600-frame ring buffer in `perf()`, when the plan returns. |
| Hitches / stutter | PARKED | — | Shader warm-up behind wipes, when the plan returns. Inside the Mall it is IN (#8). |
| CPU-bound vs GPU-bound | PARKED | — | GPU timer queries where they exist (not in iOS Safari). Otherwise compare with and without the draw. |
| Bandwidth-bound / fill-rate-bound | IN (Mall, Immersion) / PARKED | v1.0 #8, #9 | Overdraw kept down in the Mall and the grass. Elsewhere, parked. |
| Draw calls | HAVE→IN | v1.0 #8, #9 | Budgets for the Mall and the Immersion update, read from `perf()`. Downtown already notes 38 at rest. |
| State changes | RULE | mall, immersion | Shared materials, sorted by material. |
| Instancing / batching | HAVE→IN | foliage, mall | Products and shoppers instanced. |
| GPU-driven rendering | OUT | — | WebGL2 lacks it. |
| Indirect draws | OUT | — | WebGL2 has no multi-draw-indirect. |
| LOD | IN | mall, immersion | — |
| HLOD | IN | mall | One merged proxy per room when far away. |
| Impostors | IN | mall, far trees | Billboards. |
| Culling (frustum, occlusion, distance, small-object) | HAVE→IN | mall cells, grass | Frustum culling exists. Visibility cells stand in for occlusion. |
| Hierarchical Z-buffer (HZB) | OUT | — | Visibility cells are cheaper at this scale on WebGL2. |
| Streaming | HAVE | — | Lazy chunks per screen, board and minigame. |
| Asset compression (texture, mesh) | STAND-IN | — | Textures are generated on canvas at runtime. Only GLB assets get compressed. |
| Shader precompilation / pipeline cache | IN (Mall) / PARKED | v1.0 #8 | `renderer.compile` behind the Mall's load. Game-wide, parked. |
| Shader permutations | RULE | — | Keep cel material variants few. |
| Register pressure / occupancy | OUT | — | Not controllable from WebGL. Shaders stay simple. |
| Async compute | OUT | — | Not in WebGL2. |
| Time slicing / amortization | IN (Mall, Immersion) / PARKED | v1.0 #8, #9 | Spread the Mall and foliage builds across frames behind the wipe. |
| Job system / multithreading | OUT (for now) | — | The frame is render-bound. Revisit if profiling shows CPU-bound sims. |
| Data-oriented design / cache locality | RULE | hot loops | Typed arrays in grass and particles. |
| Memory pools / allocation-free frames | RULE | kits | A coding rule for kit code. |
| Dynamic resolution / upscaling | PARKED | — | A DPR step-down, when the plan returns. No upscaler. |
| Variable rate shading (VRS) | OUT | — | Not in WebGL2. |
| Profiling / GPU timers | PARKED | — | — |
| Overdraw | IN (Mall, Immersion) / PARKED | v1.0 #8, #9 | Glass, grass. Elsewhere, parked. |
| Thermal throttling | PARKED | — | Frame-time creep triggers the DPR step, when the plan returns. |

### Light

| Item | Fate | Why / how |
|---|---|---|
| PBR | OUT | MP7 cel look (D1; the quality bar bans photoreal PBR). |
| Linear colour space | HAVE | Three.js colour management. Textures tagged sRGB. Kept correct. |
| HDR rendering | OUT | No tone map (cel colours stay raw). |
| GI, multi-bounce GI | STAND-IN (HAVE) | The hemisphere light already gives sky and ground colour. Nothing more. |
| Path tracing | OUT | Not real-time on WebGL2 or the XS. Wrong look. |
| Ray tracing (hardware ray queries) | OUT | Not in WebGL2. |
| BVH / BLAS / TLAS | OUT (for rendering) | three-mesh-bvh stays for picking and contact only. |
| Radiance / irradiance cache | OUT | No GI. |
| DDGI | OUT | No GI. |
| Surfels | OUT | No GI. |
| Voxel GI | OUT | No GI. |
| SSGI | OUT | No GI. |
| ReSTIR (DI / GI) | OUT | Not in WebGL2. Wrong look. |
| Importance sampling | OUT | Nothing stochastic to sample. |
| Next-event estimation | OUT | Nothing stochastic to sample. |
| Russian roulette | OUT | Nothing stochastic to sample. |
| Light probes / reflection probes | OUT | No PBR. |
| Image-based lighting (IBL) | OUT | No PBR. |
| Area lights | OUT | Cel bands come from one key light. |
| Photometric lights / IES profiles | OUT | Cel bands come from one key light. |
| Light clustering / tiled lighting | OUT | Very few real lights. Mall shop lights are emissive, not lights. |
| Emissive surfaces | IN | Signs, mall neon, stars and coins (with High bloom). |
| Caustics | STAND-IN | A scrolling caustic texture on the Cruise pool. |
| Physically based sun and sky intensity | STAND-IN | A painted gradient sky with time-of-day palettes (lively night). |

### Shadows and darkness

| Item | Fate | Why / how |
|---|---|---|
| Shadow maps | HAVE | — |
| Cascaded shadow maps | STAND-IN | One shadow frustum fitted to the view. Boards are small. |
| Virtual shadow maps | OUT | Not in WebGL2. |
| Ray-traced shadows | OUT | Not in WebGL2. |
| PCF | HAVE | — |
| PCSS soft shadows | OUT | Cost, and cel shadows are crisp. |
| Contact shadows | STAND-IN | Round blob shadows under characters and props (MP7 used these). |
| Shadow bias / acne / peter-panning | IN | Tuned per board. Shadow camera snapped to texels to stop shimmer. |
| Ambient occlusion (SSAO / GTAO / RTAO) | OUT | Banned by the quality bar. Ink outlines and cel bands carry form. |
| Specular occlusion | OUT | No specular. |
| Bent normals | OUT | No specular. |
| Capsule shadows (characters) | STAND-IN | The blob shadows above. |

### Materials and surfaces

| Item | Fate | Why / how |
|---|---|---|
| BRDF, GGX / microfacet, multi-scatter | OUT | Cel shading. |
| Clear coat, sheen, anisotropy | OUT | Cel shading. |
| Fresnel | STAND-IN | A thin cel rim band that keeps silhouettes readable on dark backgrounds. |
| Subsurface scattering, translucency / transmission | OUT (foliage stand-in) | Foliage gets the back-light tint (v1.0 #9). |
| Thin-film interference | STAND-IN | A painted rainbow gradient on bubbles (mall, bubble props). |
| Roughness / metalness workflow | OUT | Cel shading. |
| Normal mapping | OUT | Flat cel surfaces. |
| Parallax occlusion mapping | OUT | Wrong look, and costly. |
| Displacement / tessellation | OUT | Wrong look, and not in WebGL2. |
| Detail maps | OUT | Clean toy surfaces. |
| Triplanar mapping | OUT | Only if a cliff needs it. |
| Texture bombing / anti-tiling | OUT | MP7's grass checkerboard is meant to tile. |
| Decals | IN | Space marks, trail details, sale tags. |
| Weathering / wear masks | OUT | Clean toy look. |
| Wetness / puddles | OUT | No rain boards. |
| Snow / dust accumulation | OUT | Same as above. |
| Texel density | IN | One px-per-unit rule for canvas textures (like `laneTexelsPerUnit`). |
| Virtual texturing | OUT | Not needed at this scale. |
| Scanned / photogrammetry materials | OUT | Wrong look. |
| Material layering / blending | HAVE | Lane feather, grass and sand blends. |

### Reflections

| Item | Fate | Why / how |
|---|---|---|
| Screen-space reflections (SSR) | OUT | Banned by the quality bar. |
| Ray-traced reflections | OUT | Not in WebGL2. |
| Planar reflections | OUT | Doubles the scene cost on the XS. Wrong look. |
| Reflection probes / box projection | OUT | No PBR. |
| Glossy reflections | OUT | No PBR. |
| Hybrid reflections | OUT | No PBR. |
| (Stand-in for glass and mall floors) | STAND-IN | Painted shine streaks in textures. |

### Sky, air and water

| Item | Fate | Why / how |
|---|---|---|
| Physically based sky / atmospheric scattering | STAND-IN | The painted gradient sky. |
| Aerial perspective | STAND-IN | Distance fog tinted to the sky colour (fog exists). |
| Volumetric fog / froxels | OUT | Cost on the XS. Wrong look. |
| God rays / light shafts | STAND-IN (High) | Additive light-shaft cards: mall skylight, ship. |
| Volumetric clouds | STAND-IN | Billboard cartoon clouds. |
| Participating media | OUT | Cost on the XS. Wrong look. |
| Height fog | STAND-IN | A cheap custom fog chunk where a board needs a horizon (Cruise sea). |
| Rain / rain streaks / splashes | STAND-IN | Particle streaks only for the Cruise "Choppy Seas" report, which is presentation for an event that exists. |
| FFT ocean | OUT → STAND-IN | Cartoon vertex waves on the Cruise sea. |
| Foam / whitecaps | STAND-IN | Scrolling foam texture at the hull and shore. |
| Shoreline wetness | STAND-IN | A darker sand band in the texture. |
| Underwater scattering / absorption | OUT | Nothing underwater. |
| Refraction | OUT | Glass is plain transparency. |

### Camera (image)

| Item | Fate | Why / how |
|---|---|---|
| Tone mapping (ACES / AgX) | OUT | Banned by the quality bar (raw cel colours). |
| Exposure / eye adaptation | OUT | Banned by the quality bar (raw cel colours). |
| Colour grading / LUT | OUT | Banned by the quality bar (raw cel colours). |
| White balance | OUT | Banned by the quality bar (raw cel colours). |
| Physical camera (aperture, shutter, ISO) | OUT | Banned by the quality bar (raw cel colours). |
| Depth of field / bokeh | OUT | Banned by the quality bar. |
| Motion blur | OUT | Wrong look. Hurts readability on phones. |
| Bloom / glare | HAVE | High tier: stars and coins. |
| Lens flare | OUT | Wrong look. |
| Chromatic aberration | OUT | Wrong look. |
| Vignetting | HAVE | Light vignette. |
| Film grain / sensor noise | OUT | Wrong look. |
| Lens distortion | OUT | Wrong look. |
| Halation | OUT | Wrong look. |
| Image stability | IN | No shimmer: mipmaps, aniso, snapped shadows, stable outlines. |
| TAA | OUT | Ghosts on cel edges, and costly. |
| TAAU / temporal upscaling | OUT | Ghosts on cel edges, and costly. |
| MSAA / FXAA / SMAA | HAVE | Renderer MSAA plus FXAA in the post pass. Confirm MSAA survives the composer. |
| Ghosting | OUT | Nothing temporal. |
| Disocclusion | OUT | Nothing temporal. |
| Motion vectors | OUT | Nothing temporal. |
| Denoising (SVGF / a-trous) | OUT | Nothing stochastic to denoise. |
| Specular aliasing | OUT | No specular. Keep the rim band wide. |
| Mip mapping | IN | Every canvas texture. |
| Anisotropic filtering | IN | Ground, trails and lanes. |
| Temporal stability / flicker | IN | Audit z-fighting (decals use polygon offset) and shadow shimmer. |
| Blue noise / dithering | IN | Sky and vignette gradients, and occluder fades. |

### Geometry and detail

| Item | Fate | Why / how |
|---|---|---|
| Virtualized geometry / meshlets | OUT | Not in WebGL2. |
| Mesh shaders | OUT | Not in WebGL2. |
| Alpha to coverage | IN | Leaf cutouts when MSAA is on. |
| Alpha testing vs alpha blending | RULE | Foliage tests. Glass blends, sorted. |
| Order-independent transparency | OUT | Mall glass uses explicit render order instead. |
| Hair and fur strands | OUT | Toy characters. |
| Cloth simulation | STAND-IN (HAVE) | Vertex sway on pennants and flags. |
| Skinning / blend shapes | HAVE | Procedural rigs and face textures. Nothing new needed. |
| Silhouette detail | HAVE→RULE | Every new prop gets an ink outline. |
| Bevelled edges | IN | New props use rounded shapes (toy look). |
| Edge wear | OUT | Clean toy look. |

### Nature (v1.0 #9 unless noted)

| Item | Fate | Why / how |
|---|---|---|
| Foliage translucency | STAND-IN (High) | A back-light tint term. |
| Wind animation (trunk, branch, leaf) | IN | Three frequencies in the vertex shader. |
| Grass blades | HAVE→IN | Instanced and player-bent. Gets density falloff. |
| Procedural scattering | HAVE | Cosmetic seed. |
| Biome / ecotope rules | IN | Scatter rules per board. No carnival plants on the Cruise or in the Mall. |
| Tree growth models (space colonization, L-systems) | OUT | Hand-tuned procedural toy trees read better. |
| Leaf litter | IN | Fairground trail (v1.0 #7). |
| Terrain blending | IN | Grounding rings under props. |
| Erosion / hydrology | OUT | Flat toy islands. |

### Audio (§8.5)

| Item | Fate | Why / how |
|---|---|---|
| Spatial audio / HRTF | STAND-IN | Screen-x stereo pan. HRTF is costly and lost on phone speakers. |
| Occlusion / obstruction | STAND-IN | A low-pass in mall rooms and behind glass. |
| Reverb zones / convolution reverb | IN | One shared convolver per board theme. |
| Doppler effect | OUT | Nothing moves fast enough past the camera to hear it. |
| Ambience beds | HAVE→IN | Per board. |
| Randomized variation (pitch, volume) | IN | — |
| Audio LOD | IN | Emitter range culling. |
| Adaptive / dynamic music | HAVE→IN | A lift in the last 5 turns and on a star chase. |
| Sound priority / voice limiting | IN | — |

### Production and quality (§8.7)

| Item | Fate | Why / how |
|---|---|---|
| Kill switches / feature flags | HAVE→IN | Flags registry. |
| A/B captures | IN | Flag on and off, same seed. |
| Blind review | HAVE | Quality-bar critics. |
| Reference matching (photo targets) | STAND-IN | Matched against MP7 *timings and beats*, not photos. |
| Look development | RULE | The quality bar is the look. |
| Telemetry / heatmaps | IN | GA4 events, landing heatmap. |
| Playtesting | IN | A checklist session on Joey's XS at the end of each wave. |
| Crash reporting | IN | GA4 `exception`. |
| Bisecting regressions | IN | `tools/bisect-seed.mjs`. |
| Visual regression testing | IN | Nightly screenshot goldens. |

## 12. Waves (each gets its own implementation plan and PRs)

| Wave | Contents | Exit gate |
|---|---|---|
| **W0 Green main** | Restore the #69 boot phase. Restore the engine-split wiring: workspaces, the `packages/*` typecheck, `check:boundaries` in CI, and `happy-dom` for the parity harness (D4). Every other part of `f568058` stays. Where `src/` and `packages/shared` both hold a moved file, the `src/` copy wins and moves back. `roster.ts` holds the v1.0 fair dice and `FAIR_DIE`. `anims.ts` differs only by `settings.hopDuration` vs `HOP_DURATION`, the same 0.34 s. The `src/` copy then becomes a re-export or is removed, and imports are re-pointed, as S2's codemod did. | `npm run typecheck`, `npm run build` and `npx vitest run` are green. CI `check` is green. |
| **W1 Kits on a slice** | Feel, input (no online transport), camera director, acting, audio mix, flags. The slice is one board turn (3 dice, hops, blue landing, coins, buy a star, ceremony) plus Cake Dash. | A/B captures with flags on and off. A critic PASS on the quality bar's juice section. Turn time within +0.5 s. `perf()` fps and draw calls no worse than `main`. |
| **W2 Comfort, safety nets, photo mode** | §8.6 settings, controller menus, telemetry and crash events, invariants, fuzz, property tests, visual goldens, liveness watchdogs, photo mode (§9.1). | The new probes pass. The nightly suite runs. A playtest on the XS. |
| **W3 The v1.0 ideas, polished** | §9 order: 1, 4 and 3, 2, 6, 7, 9, 8, 10, 11. | Each idea's watch-outs are checked. A critic PASS per idea. |
| **W3b Collection book** | §9.1, after its own short design. | Its own design's gates. |
| **W4 Minigame passes** | §10, one game at a time: contact games first (Rapier swap), then aim, timing and rhythm, and puzzle and memory, including tic-tac-toe (v1.0 #5). | Each pass's tests (§10.10). |
| **W5 Online minigames (GATED)** | Starts only when multiplayer comes off hold: the split's iframe runtime, lockstep transport, adaptive delay, clock sync, takeover watchdog, the `feel` contract message, and emotes (§9.1). | The two-tab and two-phone net probes. Hashes agree over 50 rounds. |
| **W6 Coherence and blind review** | One agent plays the whole game and smooths the seams. A blind side-by-side against remembered MP7. | Every critic gives PASS. |

**W1 result (2026-12-09).** Measured with `tools/probe-w1-slice.mjs` on seed 7, flags as shipped vs `?feel=0&shake=0&hitstop=0&audioMix=0&reverb=0&voiceLimit=0`. The outputs are in the git-ignored `tools/out/w1/`.

- **A/B captures.** Four beats on and off: dice land, the star ceremony at t=0.3 s, the blue-space coin gain and a Cake Dash jump. With flags on, every big beat has sound and a picture channel. With flags off, each is its sound only (4 of 4 both ways).
- **Turn time.** Turns 2–4 of a 4-CPU match, fixed step, average 12.722 s on vs 12.656 s off: **+0.066 s** (gate +0.5 s). No star fell in turns 2–4, so no ceremony was excluded.
- **Draw calls and triangles.** Read on the settled overview (fixed step, 3600 frames in, the same camera on every build): **282** draw calls on, off and at W0 (`3ba5ad2`). Triangles are 202,473 on all three.
- **fps.** Headless (SwiftShader) fps is reported, not gated. Each build was run alone on the settled overview, in two rounds: frame time is 149.4 / 149.0 ms on, 148.3 / 146.9 ms off and 154.8 / 149.0 ms at W0, about 6.7 fps for all three. That is the same within noise, so no worse than `main` on this measure. (The probe's own read, 4 / 6 / 7 fps, overlapped two turn-time pages for "on" only and is not comparable.) A real-device check is W2's XS playtest.
- **Shake.** Measured, because stills cannot show it: camera jitter over the 24 frames after `dice.land` is 0.00352 on vs 0.00014 off.
- **Juice.** PASS on QUALITY_BAR §2, by self-review (`docs/superpowers/reviews/2026-12-09-w1-juice-review.md`). The implementer wrote it, not a fresh critic, because subagents were not authorized in this session.
- **Departures from the gate as written.** fps is reported, not gated. The critic is a self-review. The board beats are captured from a natural autoplay run, so hit-stop is not in the stills.

## 13. Calls I made (please check)

1. **Controller support** is added (Goal 8, §8.2).
2. **Comfort settings** are new, each with its own new storage key (§8.6).
3. **The hit-stop split:** on the board it freezes everything; in minigames it is visual only (§8.1).
4. **Pacing budget:** polish may add at most +0.5 s to a turn, outside the 5 s star celebration (§6).
5. **Perf checks without new tooling (D6):** each wave compares the existing `perf()` readings with `main`, plus a playtest on the XS (§8.7).
6. **Crash reporting goes through GA4**, with no new service (§8.7).
7. **Localization is prepared but not built** (§8.6).
8. **Numbers:** buffer 120 ms, debounce 250 ms, stick 0.15, 0.95 and 1.6, voices 3 per name and 16 in total, input delay 4–10 ticks starting at 6, 8 KB/s. The kits tune all of these in one place.
9. **Colour-blind help is off by default**, so the existing boards keep their look unless a player opts in (§8.6, note: "existing boards stay as they are").
10. **Minigame passes make each game online-ready** (fixed step, dmath, seat-aware inputs) even while multiplayer is on hold. Fixed step also makes offline play the same at any frame rate, and each game is opened only once (D3).
11. **Fairness telemetry and dev-only invariants** sit beside the existing GA4 (#59). No new service or personal data is added.

## 14. Answers to the open questions (chat, 2026-12-09)

1. **Fix `main` first?** Yes. W0 restores #69's boot guard and the engine-split wiring (D4).
2. **Multiplayer hold?** It stands. W5 stays gated (D5).
3. **Performance tooling while the mobile performance plan is parked?** It stays parked (D6).
4. **Collection book, photo mode, emotes?** Yes to all. Emotes wait for the hold (D7).

## 15. Left to the builder

- Exact recipe values in the moments table, and the reaction table per hero, tuned against MP7 reference beats with A/B captures.
- Where the kit code lives: `packages/shared` once W0 restores the split, keeping §8's boundary rule.
- Probe and test names, and how the +0.5 s turn budget is timed (outside autoplay).
- Which lively scenery is tappable, the fork-arrow look, and the per-board impulse responses for reverb.
