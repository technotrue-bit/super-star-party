# W1 juice review: QUALITY_BAR §2 on the slice

**This is a self-review, not a fresh critic.** The implementer wrote it,
because subagents were not authorized in this session. Same author, same
blind spots: Joey decides whether it is enough before merge.

- **Slice:** one board turn and a Cake Dash jump (spec §12, W1).
- **Seed:** 7, flags as shipped ("on") against
  `?feel=0&shake=0&hitstop=0&audioMix=0&reverb=0&voiceLimit=0` ("off").
- **Evidence:** `tools/out/w1/<beat>-on.png` and `-off.png`, plus
  `summary.json`. The folder is git-ignored; regenerate it with
  `node tools/probe-w1-slice.mjs`.

## Limits of the evidence

- **Natural, unstaged stills.** The board beats run seed 7 under autoplay,
  where player 1 (Bounce) rolls, buys the star and lands on a blue space in
  the first turn.
- **No hit-stop in the board stills.** Autoplay turns hit-stop off, so the
  stills never show the freeze. Hit-stop is covered by the feel kit's unit
  tests and by `tools/parity/cakeDashFeel.test.ts`.
- **Sound is judged from the moment log, not by ear.** The probe runs with
  `audio=0`. Every captured big beat logged its sound, on and off (4 of 4).
- **Motion is measured, because a still cannot show it.** Camera jitter is
  the mean |second difference| of the unrounded camera position over the 24
  frames after a beat. A smooth follow scores near 0 and shake scores high:

  | Beat | On | Off |
  |---|---|---|
  | `dice.land` | 0.00352 | 0.00014 (25× less) |
  | `star.get` | 0.01844 | 0.01381 |

  The star ceremony moves its own camera, so the off run is already busy
  there. Shake adds about a third on top.
- **How far the pairs differ.** Each still pair's pixel difference
  (share of pixels changed by more than 40/255):

  | Beat | Pixels changed |
  |---|---|
  | Dice land | 0.72% |
  | Star at t=0.3 s | 5.50% |
  | Blue coin gain | 13.16% |
  | Cake jump | 0.87% |

  The star and coin diffs show edges across the whole frame, so most of the
  difference is camera position, not added effects. The star diff also
  shows confetti specks.

## One line per bullet

| §2 bullet | What W1 adds on the slice | Verdict |
|---|---|---|
| **Dice roll:** drumroll, zoom punch, slam with shake and bounce, never a flat pop | `dice.hit`: 60 ms hit-stop, trauma 0.25, 8 sparkles, rumble. `dice.land`: trauma 0.35, 10 sparkles, rumble. These sit on the dice punch the director owns and the "rolled 3 + 2 + 4 = 9!" sum banner, both of which predate W1. The landing shakes 25× more with the kit on. The drumroll is still the existing `dice.roll` sound; W1 adds no anticipation beat. | **PASS** |
| **Coins:** sparkle burst, cha-ching, counter tween, every gain or loss a moment | `land.blue`: 12 coin particles, its sound, the lander cheers. `coin.gain`: 6 sparkles, cha-ching, a cheer. `coin.tick` per counted coin. `coin.lose`: puff, trauma 0.2, the loser turns sad, and when the leader pays, the last-place seat cheers. Off keeps the disk's own pre-kit coin burst, so the two stills read alike: the kit's additions here are the sparkle and the reactions, which are small at 960×540. The counter tween is the existing HUD's. | **PASS** (subtle in stills) |
| **Star:** fanfare, fireworks, dance, camera pull, "STAR!" banner | At t=0.05 `star.get` adds an impact frame, 100 ms hit-stop, trauma 0.5, a 120 ms gold flash, 40 confetti, full rumble, and reactions: the buyer cheers; the others look, or turn sad if the buyer now leads. The banner (t=0.25), confetti waves, fanfare and camera punch to the buyer (t=1.6) predate W1. There are no fireworks: confetti stands in. The "dance" is the cheer pose. | **PASS** for W1's scope. Fireworks are noted, not added. |
| **Movement:** hop-hop-hop with squash and stretch, landing bounce, facing, small dust | Each hop is a moment: its sound, plus a scuff of dust at half size. Floaters and Pip get lighter variants. The lively disk squash and landing ring predate W1. In Cake Dash, `mg.jump` and `mg.land` throw 3 dust each; the land pose replaces the old squash name; bumps and slips get a squash pulse on the runner (the minigame camera is locked, so trauma becomes squash). In the jump still, the take-off dust is a few specks, "a scuff, never a cloud" as the spec asks. | **PASS** |
| **Hit-stop, shake and confetti** on wins, fails and big moments | Hit-stop: `dice.hit` 60, `star.get` 100, `mg.perfect` 50, `mg.bump` 60, `mg.win` 80 ms. In minigames it slows only the picture (dt × 0.18); the sim never stops. Shake: dice, red space, coin loss, star. Confetti: star and Cake Dash win. The `feel`, `shake`, `hitstop` and `haptics` flags each switch their part off, and autoplay runs no hit-stop. | **PASS** |
| **Nothing waits silently:** idle animations, crowd ambience, banter | Every beat in the slice has a sound in both variants. Onlookers react to big beats, but only seats standing idle, so a seat mid-animation is never yanked. Banter is not in W1. Nothing waits longer for it: turns 2-4 of a 4-CPU match average 12.722 s on vs 12.656 s off (+0.066 s; the gate is +0.5 s). | **PASS** for the slice |

Screen transitions (curtain and starburst wipes) are not in the slice, so
they get no verdict here.

## Verdict per beat

| Beat | Verdict | Note |
|---|---|---|
| Dice land | PASS | The slam is motion, rumble and sparkle; the measured shake carries it, the still barely does |
| Blue coin gain | PASS | Subtle: off already had a coin burst |
| Star ceremony | PASS | The kit's flash, impact frame and hit-stop sit before the existing banner and camera punch |
| Cake Dash jump | PASS | Dust and the jump sound; small on a phone-sized frame |

**Overall: PASS on QUALITY_BAR §2 for the W1 slice (self-review).** In
stills, the kit's additions are small differences. The felt difference is
in motion, sound, rumble and hit-stop, which stills cannot carry. A
playtest on a real phone is the honest check. W2 has an XS playtest in its
exit gate.

## Seen in passing (not W1 changes)

- The ROLL! button stays on screen through CPU turns. It is the same at
  3ba5ad2 (W0), so it predates W1.
- With `?feel=0`, the old CSS screen shake is gone as well: `shakeScreen`
  now feeds trauma, and trauma is off with the kit. This is ledgered as a
  deferred minor.
