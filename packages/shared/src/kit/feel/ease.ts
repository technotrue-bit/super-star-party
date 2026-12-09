/**
 * SUPER STAR PARTY — one easing library for the kits.
 * Today's private copies (about 45 files) move here as each pass touches them.
 */

const TAU = Math.PI * 2;

export const ease = {
  linear: (t: number): number => t,
  outCubic: (t: number): number => 1 - (1 - t) ** 3,
  inOutQuad: (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  /** Overshoots by ~10% before settling: a landing that lands. */
  outBack: (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  outElastic: (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1;
  },
  smoothstep: (t: number): number => {
    const x = t < 0 ? 0 : t > 1 ? 1 : t;
    return x * x * (3 - 2 * x);
  },
} as const;
