/**
 * SUPER STAR PARTY — the moments table.
 *
 * Every big beat's feel lives here, once: its sound, rumble, hit-stop,
 * trauma, flash, impact frame, particles, reaction and music cue. Boards,
 * ceremonies and minigames call `moment(name)` (./feel.ts); no game keeps a
 * private copy of a beat's juice. Tune values here only, against A/B captures.
 *
 * Rules (checked by moments.test.ts): every recipe has sound AND a picture
 * channel; rumble is extra, never the only channel; impact frames only on
 * the biggest beats.
 */

export type ParticlePreset = "sparkle" | "confetti" | "coins" | "puff" | "spark" | "dust" | "crumbs" | "splash";

export interface SfxSpec {
  name: string;
  /** Volume multiplier, 0..2. */
  volume?: number;
  /** Semitones. */
  pitch?: number;
}

export interface Recipe {
  sfx?: SfxSpec | readonly SfxSpec[];
  haptic?: { ms: number; strength: number };
  /** Milliseconds. Board: pauses presentation. Minigame: visual-only slow-down. */
  hitstop?: number;
  /** 0..1 trauma (board: camera shake; minigame: squash on the hit object + flash). */
  trauma?: number;
  flash?: { color: string; ms: number };
  impactFrame?: boolean;
  particles?: { preset: ParticlePreset; count: number };
  /** A reaction event handed to the acting kit (who reacts how). */
  react?: string;
  music?: "duck" | "lift";
}

export const PICTURE_CHANNELS = ["flash", "impactFrame", "particles", "react", "trauma", "hitstop"] as const;
export const IMPACT_FRAME_BEATS = ["star.get", "mg.win"] as const;

const CHANNELS = ["sfx", "haptic", "hitstop", "trauma", "flash", "impactFrame", "particles", "react", "music"] as const;

export function channelsOf(r: Recipe): string[] {
  return CHANNELS.filter((c) => r[c] !== undefined && r[c] !== false && r[c] !== 0);
}

export const MOMENTS = {
  // ---- board turn ----
  "dice.hit": {
    sfx: { name: "dice.roll" },
    hitstop: 60,
    trauma: 0.25,
    particles: { preset: "sparkle", count: 8 },
    haptic: { ms: 20, strength: 0.5 },
  },
  "dice.land": {
    sfx: { name: "dice.land" },
    trauma: 0.35,
    particles: { preset: "sparkle", count: 10 },
    haptic: { ms: 30, strength: 0.6 },
  },
  hop: { sfx: { name: "hop", volume: 0.7 }, particles: { preset: "dust", count: 2 } },
  "hop.float": { sfx: { name: "hop", volume: 0.3, pitch: 5.2 }, particles: { preset: "dust", count: 1 } },
  "hop.pip": { sfx: { name: "whoosh", volume: 0.28, pitch: 3.9 }, particles: { preset: "dust", count: 1 } },
  "land.blue": { sfx: { name: "land.blue", volume: 0.8 }, particles: { preset: "coins", count: 12 }, react: "land.blue" },
  "land.red": { sfx: { name: "land.red", volume: 0.8 }, particles: { preset: "puff", count: 12 }, trauma: 0.2, react: "land.red" },
  "land.green": { sfx: { name: "land.green", volume: 0.8 }, particles: { preset: "spark", count: 12 } },
  "coin.gain": { sfx: { name: "coin.gain" }, particles: { preset: "sparkle", count: 6 }, react: "coin.gain" },
  "coin.tick": { sfx: { name: "coin.gain", volume: 0.7 }, particles: { preset: "sparkle", count: 3 } },
  "coin.lose": {
    sfx: { name: "coin.lose", volume: 0.9 },
    particles: { preset: "puff", count: 6 },
    trauma: 0.2,
    react: "coin.lose",
  },
  "star.get": {
    sfx: { name: "star.get" },
    impactFrame: true,
    hitstop: 100,
    trauma: 0.5,
    flash: { color: "#ffd84a", ms: 120 },
    particles: { preset: "confetti", count: 40 },
    haptic: { ms: 60, strength: 1 },
    react: "star.get",
  },

  // ---- minigames (camera lock: trauma becomes squash + flash) ----
  "mg.jump": { sfx: { name: "jump", pitch: 0.8 }, particles: { preset: "dust", count: 3 } },
  "mg.land": { sfx: { name: "land", pitch: -1.8 }, particles: { preset: "dust", count: 3 } },
  "mg.perfect": {
    sfx: { name: "coin.gain", volume: 0.6, pitch: 5.8 },
    particles: { preset: "sparkle", count: 5 },
    hitstop: 50,
    haptic: { ms: 15, strength: 0.4 },
  },
  "mg.bump": {
    sfx: [{ name: "pop", pitch: -5 }, { name: "crowd.aah", volume: 0.6 }],
    particles: { preset: "crumbs", count: 6 },
    trauma: 0.4,
    hitstop: 60,
    haptic: { ms: 40, strength: 0.8 },
  },
  "mg.slip": {
    sfx: [{ name: "whoosh", volume: 0.8, pitch: -6.2 }, { name: "pop", volume: 0.5, pitch: -12 }],
    particles: { preset: "splash", count: 7 },
    trauma: 0.3,
  },
  "mg.win": { sfx: { name: "whistle" }, impactFrame: true, hitstop: 80, particles: { preset: "confetti", count: 30 } },
} as const satisfies Record<string, Recipe>;

export type MomentName = keyof typeof MOMENTS;
