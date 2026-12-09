/**
 * SUPER STAR PARTY — the feel kit: `moment(name)` fires a recipe from the
 * moments table through a FeelSink (sound, rumble, music, flash, impact
 * frame, particles, reactions, squash), and owns the two shared clocks of
 * juice: hit-stop and trauma.
 *
 *   board     hit-stop pauses the presentation clock (feelStep returns 0),
 *             turn-loop timers included; trauma shakes the camera.
 *   minigame  hit-stop is visual-only slow motion (dt × dilation): the sim
 *             never pauses, so timing stays fair. Trauma becomes a squash on
 *             the object that was hit plus a white flash (camera lock).
 *
 * Presentation only: never reads or advances the match generator or ctx.rng.
 * Shake noise comes from a private fixed seed. No per-frame allocations.
 */
import type * as THREE from "three";
import { kitGates } from "../gates";
import { MOMENTS, type MomentName, type ParticlePreset, type Recipe, type SfxSpec } from "./moments";

export const FEEL = {
  /** Moments this close together merge (same name: dropped; others: trauma max, no new hit-stop). */
  mergeMs: 50,
  /** At most one hit-stop per this many ms. */
  hitstopGapMs: 250,
  hitstopMaxMs: 120,
  /** Minigame hit-stop: visuals run at this fraction of real time. */
  dilation: 0.18,
  /** Trauma lost per second (linear). */
  traumaDecay: 1.6,
  /** Shake at trauma 1, world units (x/y) and radians (roll). */
  shakeMax: 0.35,
  shakeRoll: 0.025,
  /** Noise samples per second: a quick, chunky cartoon shake. */
  shakeHz: 18,
} as const;

export interface MomentOpts {
  /** World position of the beat (particles; falls back to the seat). */
  at?: THREE.Vector3;
  seat?: number;
  /** 0..1, scales trauma, rumble and loudness. Default 1. */
  strength?: number;
  /** 0..1 screen x of the beat, for stereo pan. */
  screenX?: number;
  /** Extra semitones on top of the recipe's (a rising coin count). */
  pitch?: number;
}

export interface FeelSink {
  sfx(name: string, o: { volume: number; pitch: number; pan: number }): void;
  haptic(ms: number, strength: number): void;
  music(cmd: "duck" | "lift"): void;
  flash(color: string, ms: number, strength: number): void;
  impactFrame(): void;
  particles(preset: ParticlePreset, count: number, opts: MomentOpts): void;
  react(event: string, seat: number | undefined): void;
  /** Minigames: squash the hit object instead of shaking the camera. */
  squash?(seat: number | undefined, amount: number): void;
  /** 0..1 screen x of a world point, so a moment with only `at` still pans. */
  screenX?(at: THREE.Vector3): number | undefined;
}

export interface MomentLog {
  name: string;
  /** Feel clock, ms. */
  t: number;
  channels: string[];
}

/* ---- state ---- */

let sink: FeelSink | null = null;
let mode: "board" | "minigame" = "board";
let now = 0; // ms, real time (feelStep's raw dt)
let shakeT = 0; // s
let hitstopLeft = 0; // ms
let lastHitstopAt = -Infinity;
let lastAnyAt = -Infinity;
const lastByName = new Map<string, number>();
let traumaVal = 0;

const LOG_SIZE = 64;
const log: MomentLog[] = [];
let logHead = 0;

/* ---- shake noise: smooth value noise from a private fixed seed ---- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE = new Float32Array(256);
{
  const r = mulberry32(0x5ee0f00d);
  for (let i = 0; i < NOISE.length; i++) NOISE[i] = r() * 2 - 1;
}

/** Smooth noise in [-1, 1] for channel `ch` at time-sample `s`. */
function noise(s: number, ch: number): number {
  const i = Math.floor(s);
  const f = s - i;
  const a = NOISE[(i + ch * 97) & 255];
  const b = NOISE[(i + 1 + ch * 97) & 255];
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

/* ---- public API ---- */

export function setFeelSink(s: FeelSink | null): void {
  sink = s;
}

/** Board or minigame rules. Switching clears any running hit-stop and trauma. */
export function setFeelMode(m: "board" | "minigame"): void {
  mode = m;
  hitstopLeft = 0;
  traumaVal = 0;
}

export function feelMode(): "board" | "minigame" {
  return mode;
}

function pushLog(name: string, channels: string[]): void {
  const entry = { name, t: now, channels };
  if (log.length < LOG_SIZE) log.push(entry);
  else log[logHead] = entry;
  logHead = (logHead + 1) % LOG_SIZE;
}

function sfxList(r: Recipe): readonly SfxSpec[] {
  if (r.sfx === undefined) return [];
  return Array.isArray(r.sfx) ? (r.sfx as readonly SfxSpec[]) : [r.sfx as SfxSpec];
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Fire a named recipe. Cheap; safe to call with no sink installed. */
export function moment(name: MomentName, opts: MomentOpts = {}): void {
  const r: Recipe = MOMENTS[name];
  const g = kitGates();
  // One beat per actor: the same moment for another seat is another beat
  // (four runners clearing one hurdle), so the merge key carries the seat.
  const key = opts.seat === undefined ? name : `${name}#${opts.seat}`;
  const lastSame = lastByName.get(key);
  if (lastSame !== undefined && now - lastSame < FEEL.mergeMs) return;
  lastByName.set(key, now);
  const merged = now - lastAnyAt < FEEL.mergeMs;
  lastAnyAt = now;

  const strength = clamp01(opts.strength ?? 1);
  const channels: string[] = [];

  const specs = sfxList(r);
  if (specs.length > 0) {
    const sx = opts.screenX ?? (opts.at ? sink?.screenX?.(opts.at) : undefined);
    const pan = sx === undefined ? 0 : Math.max(-1, Math.min(1, (sx - 0.5) * 2)) * 0.6;
    for (const s of specs) {
      sink?.sfx(s.name, {
        volume: (s.volume ?? 1) * (0.6 + 0.4 * strength),
        pitch: (s.pitch ?? 0) + (opts.pitch ?? 0),
        pan,
      });
    }
    channels.push("sfx");
  }

  // Kill switch: with the feel kit off a moment is just its sound, the beat as it was before the kit.
  if (!g.feel) {
    pushLog(name, channels);
    return;
  }

  if (r.haptic && g.haptics) {
    sink?.haptic(r.haptic.ms, r.haptic.strength * strength);
    channels.push("haptic");
  }

  if (r.hitstop && g.hitstop && !g.autoplay && !merged && now - lastHitstopAt >= FEEL.hitstopGapMs) {
    hitstopLeft = Math.max(hitstopLeft, Math.min(r.hitstop, FEEL.hitstopMaxMs));
    lastHitstopAt = now;
    channels.push("hitstop");
  }

  if (r.trauma) {
    const amount = r.trauma * strength;
    if (mode === "board") {
      traumaVal = merged ? Math.max(traumaVal, amount) : Math.min(1, traumaVal + amount);
    } else {
      sink?.squash?.(opts.seat, amount);
      sink?.flash("#ffffff", 80, g.flashes === "reduced" ? 0.5 : 1);
    }
    channels.push("trauma");
  }

  // The impact frame first: two frames of ink, then the colour flash.
  if (r.impactFrame && g.impactFrames && !g.reducedMotion) {
    sink?.impactFrame();
    channels.push("impactFrame");
  }

  if (r.flash) {
    sink?.flash(r.flash.color, r.flash.ms, g.flashes === "reduced" ? 0.5 : 1);
    channels.push("flash");
  }

  if (r.particles) {
    const count = g.particles === "min" ? Math.min(2, r.particles.count) : r.particles.count;
    sink?.particles(r.particles.preset, count, opts);
    channels.push("particles");
  }

  if (r.react) {
    sink?.react(r.react, opts.seat);
    channels.push("react");
  }

  if (r.music) {
    sink?.music(r.music);
    channels.push("music");
  }

  pushLog(name, channels);
}

/** Board ceremonies' old shakeScreen(): add trauma directly (ignored in minigames). */
export function addTrauma(amount: number): void {
  if (mode !== "board" || !kitGates().feel) return;
  traumaVal = Math.min(1, traumaVal + Math.max(0, amount));
}

/**
 * Advance the feel clocks by a real frame `dtSec` and return the presentation
 * dt: 0 during a board hit-stop, dt × dilation during a minigame one. A long
 * frame spends the hit-stop and hands the rest back.
 */
export function feelStep(dtSec: number): number {
  const dt = dtSec > 0 ? dtSec : 0;
  const ms = dt * 1000;
  now += ms;
  shakeT += dt;
  traumaVal = Math.max(0, traumaVal - FEEL.traumaDecay * dt);
  const g = kitGates();
  if (g.autoplay || !g.hitstop) hitstopLeft = 0;
  if (hitstopLeft <= 0) return dt;
  const used = Math.min(hitstopLeft, ms);
  hitstopLeft -= used;
  const free = (ms - used) / 1000;
  return mode === "board" ? free : (used / 1000) * FEEL.dilation + free;
}

export function trauma(): number {
  return traumaVal;
}

/** Camera shake for this frame into `out`: x right, y up (world units), z = roll (radians). */
export function shakeOffset(out: THREE.Vector3): THREE.Vector3 {
  const g = kitGates();
  const k = traumaVal * traumaVal * (g.reducedMotion ? 0 : g.shake);
  if (mode !== "board" || k <= 0) return out.set(0, 0, 0);
  const s = shakeT * FEEL.shakeHz;
  return out.set(k * FEEL.shakeMax * noise(s, 0), k * FEEL.shakeMax * noise(s, 1), k * FEEL.shakeRoll * noise(s, 2));
}

/** The last 64 moments, oldest first (debug: `__SSP__.moments()`). */
export function recentMoments(): readonly MomentLog[] {
  if (log.length < LOG_SIZE) return log.slice();
  return [...log.slice(logHead), ...log.slice(0, logHead)];
}

/** Back to a clean board state with no sink (tests, and leaving a screen). */
export function resetFeel(): void {
  sink = null;
  mode = "board";
  now = 0;
  shakeT = 0;
  hitstopLeft = 0;
  lastHitstopAt = -Infinity;
  lastAnyAt = -Infinity;
  lastByName.clear();
  traumaVal = 0;
  log.length = 0;
  logHead = 0;
}
