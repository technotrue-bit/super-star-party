/**
 * SUPER STAR PARTY — day -> golden dusk -> night across the match (lively board, slice 3).
 *
 * A pure function of (turn, totalTurns, lightingMood, stage): no clock, no
 * randomness, no state. The board eases toward the result (lively/night.ts);
 * the target itself only moves when match.turn or the player's Lighting Mood
 * changes. Colours are 0xRRGGBB in sRGB, blended smoothly between mood-anchored
 * daylight, glowing apricot dusk, and readable starlit night.
 */
import { palette, hex } from "../../config/palette";
import {
  resolveEffectiveLighting,
  type LightingMoodId,
  type LightingStage,
} from "../../render/lightingDirector";

export type TimePhase = "day" | "dusk" | "night";

export interface TimeOfDay {
  /** 0 at turn 1, 1 at the last turn. */
  progress: number;
  phase: TimePhase;
  /** Inside the last five turns (the same rule as the last5 camera shot). */
  last5: boolean;
  sky: number;
  /** Board sky dome: zenith and horizon (the horizon meets the fog). */
  skyTop: number;
  skyHorizon: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  /** Lamp and string-light glow, 0 by day (or mood floor for Twilight). */
  lampGlow: number;
}

/** Fog far beyond this (the camera's far plane) means no fog. */
export const FOG_OFF_FAR = 400;

interface Key {
  at: number;
  sky: number;
  skyTop: number;
  skyHorizon: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  lampGlow: number;
}

const DUSK_BASE = {
  sky: hex(palette.duskSky),
  skyTop: hex(palette.duskSkyTop),
  skyHorizon: hex(palette.duskSky),
  hemiSky: 0x9c8de8,
  hemiGround: 0x4b2a54,
  hemiIntensity: 0.62,
  keyColor: 0xffa666,
  keyIntensity: 1.02,
  rimColor: 0xff80be,
  rimIntensity: 0.46,
  fogColor: hex(palette.duskSky),
  fogNear: 58,
  fogFar: 175,
  lampGlow: 0.68,
};

// Readable starlit night: cool moonlit rim + luminous indigo shadows + warm
// carnival lamps, with distant horizon fog well past the gameplay area.
const NIGHT_BASE = {
  sky: hex(palette.nightSky),
  skyTop: hex(palette.nightSkyTop),
  skyHorizon: hex(palette.nightSky),
  hemiSky: 0x6f84d8,
  hemiGround: 0x261740,
  hemiIntensity: 0.54,
  keyColor: 0x9cb8ff,
  keyIntensity: 0.54,
  rimColor: 0x7cb8ff,
  rimIntensity: 0.52,
  fogColor: hex(palette.nightSky),
  fogNear: 48,
  fogFar: 140,
  lampGlow: 1,
};

function buildDayKey(mood: LightingMoodId, stage: LightingStage): Omit<Key, "at"> {
  const eff = resolveEffectiveLighting(mood, stage);
  return {
    sky: hex(palette.ink),
    skyTop: eff.skyTop,
    skyHorizon: eff.skyHorizon,
    hemiSky: eff.hemiSky,
    hemiGround: eff.hemiGround,
    hemiIntensity: eff.hemiIntensity,
    keyColor: eff.keyColor,
    keyIntensity: eff.keyIntensity,
    rimColor: eff.rimColor,
    rimIntensity: eff.rimIntensity,
    fogColor: hex(palette.duskSky),
    // Zero daylight board fog: keep boards crystal clear and sunlit
    fogNear: 600,
    fogFar: 1200,
    lampGlow: eff.lampGlowFloor,
  };
}

const KEY_CACHE = new Map<string, readonly Key[]>();

function keysFor(mood: LightingMoodId, stage: LightingStage): readonly Key[] {
  const id = `${mood}:${stage}`;
  let list = KEY_CACHE.get(id);
  if (!list) {
    const day = buildDayKey(mood, stage);
    list = [
      { at: 0, ...day },
      { at: 0.3, ...day },
      { at: 0.55, ...DUSK_BASE },
      { at: 0.8, ...NIGHT_BASE },
      { at: 1, ...NIGHT_BASE },
    ];
    KEY_CACHE.set(id, list);
  }
  return list;
}

/** Match progress for a turn: 0 on turn 1, 1 on the last turn (clamped). */
export function progressOf(turn: number, totalTurns: number): number {
  if (!(totalTurns > 1)) return 0;
  const p = (turn - 1) / (totalTurns - 1);
  return p <= 0 ? 0 : p >= 1 ? 1 : p;
}

export function phaseOf(progress: number): TimePhase {
  return progress < 0.35 ? "day" : progress < 0.7 ? "dusk" : "night";
}

export function isLast5(turn: number, totalTurns: number): boolean {
  return totalTurns > 0 && turn >= totalTurns - 4;
}

function lerpHex(a: number, b: number, u: number): number {
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * u);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * u);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * u);
  return (r << 16) | (g << 8) | bl;
}

/**
 * Fill `out` with the look at `progress` (0..1). Allocation-free, so the
 * board can sample an eased progress every frame. `phase` and `last5` are
 * left alone: they belong to the turn, not the blend.
 */
export function sampleTimeOfDay(
  progress: number,
  out: TimeOfDay,
  mood: LightingMoodId = "golden",
  stage: LightingStage = "board",
): TimeOfDay {
  const keys = keysFor(mood, stage);
  const p = progress <= 0 ? 0 : progress >= 1 ? 1 : progress;
  let k = 0;
  while (k < keys.length - 2 && p > keys[k + 1].at) k++;
  const a = keys[k];
  const b = keys[k + 1];
  const x = b.at > a.at ? (p - a.at) / (b.at - a.at) : 0;
  const u = x * x * (3 - 2 * x);
  out.progress = p;
  out.sky = lerpHex(a.sky, b.sky, u);
  out.skyTop = lerpHex(a.skyTop, b.skyTop, u);
  out.skyHorizon = lerpHex(a.skyHorizon, b.skyHorizon, u);
  out.hemiSky = lerpHex(a.hemiSky, b.hemiSky, u);
  out.hemiGround = lerpHex(a.hemiGround, b.hemiGround, u);
  out.hemiIntensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * u;
  out.keyColor = lerpHex(a.keyColor, b.keyColor, u);
  out.keyIntensity = a.keyIntensity + (b.keyIntensity - a.keyIntensity) * u;
  out.rimColor = lerpHex(a.rimColor, b.rimColor, u);
  out.rimIntensity = a.rimIntensity + (b.rimIntensity - a.rimIntensity) * u;
  out.fogColor = lerpHex(a.fogColor, b.fogColor, u);
  out.fogNear = a.fogNear + (b.fogNear - a.fogNear) * u;
  out.fogFar = a.fogFar + (b.fogFar - a.fogFar) * u;
  out.lampGlow = a.lampGlow + (b.lampGlow - a.lampGlow) * u;
  return out;
}

/** An empty record to sample into. */
export function blankTimeOfDay(): TimeOfDay {
  return {
    progress: 0,
    phase: "day",
    last5: false,
    sky: 0,
    skyTop: 0,
    skyHorizon: 0,
    hemiSky: 0,
    hemiGround: 0,
    hemiIntensity: 0,
    keyColor: 0,
    keyIntensity: 0,
    rimColor: 0,
    rimIntensity: 0,
    fogColor: 0,
    fogNear: 0,
    fogFar: 0,
    lampGlow: 0,
  };
}

/** The target look for a turn of the match. */
export function timeOfDay(
  turn: number,
  totalTurns: number,
  mood: LightingMoodId = "golden",
  stage: LightingStage = "board",
): TimeOfDay {
  const progress = progressOf(turn, totalTurns);
  const out = sampleTimeOfDay(progress, blankTimeOfDay(), mood, stage);
  out.phase = phaseOf(progress);
  out.last5 = isLast5(turn, totalTurns);
  return out;
}
