/**
 * Sim hash: FNV-1a 32-bit over a canonical text of the sim state at a tick.
 * Generic part (no game code needed): tick, rng draws, HUD scores by seat, and
 * each avatar's x, y, z, yaw quantized to 1e-2. Games may add `hashState()` text.
 * Quantizing keeps the hash stable against float noise far below what a player
 * could see, while any real divergence still flips it.
 */

/** FNV-1a 32-bit over the UTF-16 code units of `text`, as 8 hex chars. Same as src/net/hash.ts. */
export function fnv1a(text: string, seed = 0x811c9dc5): string {
  return (fnv1aInt(text, seed) >>> 0).toString(16).padStart(8, "0");
}

export function fnv1aInt(text: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Quantize to 1e-2 as an integer; -0 becomes 0, NaN and infinities get fixed markers. */
export function q2(v: number): string {
  if (Number.isNaN(v)) return "nan";
  if (v === Infinity) return "inf";
  if (v === -Infinity) return "-inf";
  const r = Math.round(v * 100);
  return r === 0 ? "0" : String(r);
}

export interface SimPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SimSample {
  tick: number;
  rngDraws: number;
  /** HUD score per seat id (number or short text), missing seats omitted. */
  scores: Record<number, number | string | undefined>;
  /** Avatar pose per seat, in seat order. */
  poses: readonly SimPose[];
  /** Optional game-specific state text. */
  extra?: string;
}

/** Canonical text for one sample. Stable key order, fixed number format. */
export function sampleText(s: SimSample): string {
  const scores = Object.keys(s.scores)
    .map(Number)
    .sort((a, b) => a - b)
    .map((id) => {
      const v = s.scores[id];
      return `${id}=${typeof v === "number" ? q2(v) : v === undefined ? "" : String(v)}`;
    })
    .join(",");
  const poses = s.poses.map((p) => `${q2(p.x)},${q2(p.y)},${q2(p.z)},${q2(p.yaw)}`).join("|");
  return `t${s.tick};r${s.rngDraws};s${scores};p${poses}${s.extra ? `;x${s.extra}` : ""}`;
}

export function hashSample(s: SimSample): string {
  return fnv1a(sampleText(s));
}

/** Rolling hash: each sample folds into the previous value, so the final hash covers the whole run. */
export function createSimHasher(): { add(s: SimSample): string; readonly value: string; readonly count: number } {
  let h = 0x811c9dc5;
  let count = 0;
  return {
    add(s: SimSample): string {
      h = fnv1aInt(sampleText(s), h);
      count++;
      return (h >>> 0).toString(16).padStart(8, "0");
    },
    get value() {
      return (h >>> 0).toString(16).padStart(8, "0");
    },
    get count() {
      return count;
    },
  };
}

/** FNV-1a over the raw float64 bytes (bit-exact compare across devices; used by the dmath vectors). */
export function hashFloats(values: readonly number[]): string {
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
