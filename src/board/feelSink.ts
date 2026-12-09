/**
 * SUPER STAR PARTY — the board's FeelSink: where a `moment()` lands on the
 * board. Sound goes to the audio engine with pan and pitch; rumble to the
 * device; flashes and the impact frame to the screen's overlay; particles to
 * the board's emitters (DOM sparkles and confetti at a projected point, the
 * lively board's pooled 3D bursts on the ground).
 *
 * The screen owns every emitter and passes them in, so this file stays a
 * plain mapping that tests can drive with fakes.
 */
import type * as THREE from "three";
import type { FeelSink, MomentOpts } from "@ssp/shared/kit/feel/feel";
import type { ParticlePreset } from "@ssp/shared/kit/feel/moments";
import { deviceHaptic } from "@ssp/shared/kit/feel/haptics";
import { palette } from "@ssp/shared/palette";
import type { audio } from "../audio/audioEngine";
import type { BurstKind } from "./lively/landFx";

export interface BoardFeelDeps {
  audio: typeof audio;
  /** World position of a seat's token; the current walker when `seat` is undefined. */
  seatPos(seat: number | undefined): THREE.Vector3;
  flash(color: string, ms: number, strength: number): void;
  sparkle(pos: THREE.Vector3, count: number, color: string): void;
  confetti(pos: THREE.Vector3, count: number): void;
  burst(pos: THREE.Vector3, kind: BurstKind, count: number): void;
  impactFrame(): void;
  /** Acting reactions (Task 5); a no-op until then. */
  react(event: string, seat: number | undefined): void;
  /** 0..1 screen x of a world point, for pan. */
  screenX?(pos: THREE.Vector3): number | undefined;
  /** Rumble; defaults to the device's. */
  haptic?(ms: number, strength: number): void;
}

/** Dust is a half-size puff: a scuff at the feet, never a cloud. */
const DUST_SCALE = 0.5;

export function createBoardFeelSink(deps: BoardFeelDeps): FeelSink {
  const where = (opts: MomentOpts): THREE.Vector3 => opts.at ?? deps.seatPos(opts.seat);
  return {
    sfx(name, o) {
      deps.audio.sfx.play(name, { volume: o.volume, pitch: o.pitch, pan: o.pan });
    },
    haptic(ms, strength) {
      (deps.haptic ?? deviceHaptic)(ms, strength);
    },
    music(cmd) {
      // "lift" is the final-turns key lift on the board; no board moment asks for it yet.
      if (cmd === "duck") deps.audio.music.duck();
    },
    flash(color, ms, strength) {
      deps.flash(color, ms, strength);
    },
    impactFrame() {
      deps.impactFrame();
    },
    particles(preset: ParticlePreset, count: number, opts: MomentOpts) {
      if (count <= 0) return;
      const pos = where(opts);
      switch (preset) {
        case "sparkle":
          deps.sparkle(pos, count, palette.sun);
          break;
        case "confetti":
          deps.confetti(pos, count);
          break;
        case "coins":
          deps.burst(pos, "coin", count);
          break;
        case "spark":
          deps.burst(pos, "spark", count);
          break;
        case "dust":
          deps.burst(pos, "puff", Math.max(1, Math.round(count * DUST_SCALE)));
          break;
        default: // puff, and the minigame presets (crumbs, splash) should a board moment borrow one
          deps.burst(pos, "puff", count);
      }
    },
    react(event, seat) {
      deps.react(event, seat);
    },
    screenX(at) {
      return deps.screenX?.(at);
    },
  };
}
