/**
 * SUPER STAR PARTY — stick shaping and response curves. A radial dead zone
 * (no drift at rest), an outer zone (full speed before the physical rim) and
 * an exponent for fine control near the middle.
 */

export function shapeStick(
  x: number,
  y: number,
  o: { inner?: number; outer?: number; exponent?: number } = {},
): { x: number; y: number; mag: number } {
  const inner = o.inner ?? 0.15;
  const outer = o.outer ?? 0.95;
  const exponent = o.exponent ?? 1.6;
  const raw = Math.sqrt(x * x + y * y);
  if (!(raw > inner)) return { x: 0, y: 0, mag: 0 };
  const u = Math.min(1, (raw - inner) / (outer - inner));
  const mag = u >= 1 ? 1 : Math.pow(u, exponent);
  return { x: (x / raw) * mag, y: (y / raw) * mag, mag };
}

/**
 * The raw deflection that a linear shapeStick (same zones, exponent 1) maps
 * back to `s`. A pad's curved stick crosses the wire as raw axes this way, so
 * one linear shaper downstream serves touch and pad alike.
 */
export function rawFor(
  s: { x: number; y: number; mag: number },
  o: { inner?: number; outer?: number } = {},
): { x: number; y: number } {
  if (!(s.mag > 0)) return { x: 0, y: 0 };
  const inner = o.inner ?? 0.15;
  const outer = o.outer ?? 0.95;
  const r = inner + (outer - inner) * Math.min(1, s.mag);
  return { x: (s.x / s.mag) * r, y: (s.y / s.mag) * r };
}

export type PadKind = "touch" | "keys" | "pad";

/** Response exponents per control kind: a pad's stick is coarse, so its middle is softened. */
export const SENSITIVITY = {
  dial: { touch: 1, keys: 1, pad: 1.4 },
  aim: { touch: 1, keys: 1, pad: 1.6 },
} as const;

/** sign(v)·|v|^exponent, clamped to [-1, 1]. */
export function curve(v: number, exponent: number): number {
  const a = Math.min(1, Math.abs(v));
  const c = a === 1 ? 1 : Math.pow(a, exponent);
  return v < 0 ? -c : c;
}
