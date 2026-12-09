/**
 * SUPER STAR PARTY — the sfx mix: voice limits with priority stealing, a
 * little pitch and level variation so repeats never sound machine-gunned,
 * and the star-chase music cue. Pure functions; audioEngine wires them.
 */

export const MIX = {
  /** Copies of one sound playing at once. */
  perName: 3,
  /** Voices playing at once, all sounds. */
  total: 16,
  /** Variation: ± cents of pitch and ± dB of level per play. */
  cents: 60,
  db: 1.5,
  /** Stereo spread limit for panned one-shots. */
  panMax: 0.6,
} as const;

/** 2: never stolen (ui, ceremonies, minigame calls). 0: first to go (hops, landings, coin ticks). */
export type Priority = 0 | 1 | 2;

export interface VoiceRef {
  name: string;
  prio: Priority;
  /** Start time and when it stops counting (audio clock, s). */
  start: number;
  until: number;
}

const TOP = /^(ui|fanfare|minigame)\./;
const TOP_NAMES = new Set(["star.get", "whistle"]);
const LOW_NAMES = new Set(["hop", "land", "coin.gain"]);

export function sfxPriority(name: string): Priority {
  if (TOP.test(name) || TOP_NAMES.has(name)) return 2;
  if (LOW_NAMES.has(name)) return 0;
  return 1;
}

/** The oldest voice that `match` accepts and that a `prio` newcomer may take; lowest priority first when `byPrio`. */
function victim(voices: readonly VoiceRef[], now: number, prio: Priority, match: (v: VoiceRef) => boolean, byPrio: boolean): VoiceRef | null {
  let best: VoiceRef | null = null;
  for (const v of voices) {
    if (v.until < now || !match(v) || v.prio >= 2 || v.prio > prio) continue;
    if (!best || (byPrio && v.prio < best.prio) || ((!byPrio || v.prio === best.prio) && v.start < best.start)) best = v;
  }
  return best;
}

/** May a new `name` voice play now, and which voice (if any) must stop for it. */
export function admit(voices: readonly VoiceRef[], name: string, prio: Priority, now: number): { ok: boolean; steal: VoiceRef | null } {
  let live = 0;
  let same = 0;
  for (const v of voices) {
    if (v.until < now) continue;
    live++;
    if (v.name === name) same++;
  }
  if (same >= MIX.perName) {
    const steal = victim(voices, now, prio, (v) => v.name === name, false);
    return steal ? { ok: true, steal } : { ok: false, steal: null };
  }
  if (live >= MIX.total) {
    const steal = victim(voices, now, prio, () => true, true);
    return steal ? { ok: true, steal } : { ok: false, steal: null };
  }
  return { ok: true, steal: null };
}

/** A play's random detune and level offset, from the caller's private stream. */
export function vary(rand: () => number): { cents: number; db: number } {
  return { cents: (rand() * 2 - 1) * MIX.cents, db: (rand() * 2 - 1) * MIX.db };
}

/** The music lifts when this roll can carry the walker to the star. */
export function chaseLift(stepsToStar: number, roll: number): boolean {
  return Number.isFinite(stepsToStar) && stepsToStar > 0 && roll >= stepsToStar;
}
