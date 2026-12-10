/**
 * SUPER STAR PARTY — heft: how heavy each hero reads. A heavy hero squashes
 * deeper and lands harder but reacts smaller; a floaty one barely dents the
 * ground and reacts big. Multipliers on the anim controller's base values.
 */

export interface Heft {
  /** Squash depth (board landing on a space, bumps). */
  squash: number;
  /** The land beat's squash and overshoot. */
  land: number;
  /** Size of a reaction beat (cheer, shock...). */
  react: number;
}

const NEUTRAL: Heft = { squash: 1, land: 1, react: 1 };
const FLOATY: Heft = { squash: 0.6, land: 0.55, react: 1.2 };

/** Keyed by roster hero key. Heroes not singled out move at the neutral weight. */
export const HEFT: Record<string, Heft> = {
  pip: NEUTRAL,
  bounce: NEUTRAL,
  glimmer: NEUTRAL,
  tusk: { squash: 1.35, land: 1.3, react: 0.8 },
  mallow: NEUTRAL,
  rumble: NEUTRAL,
  jack: FLOATY,
  wisp: FLOATY,
  rattle: NEUTRAL,
  pops: NEUTRAL,
};

export function heftOf(key: string): Heft {
  return HEFT[key] ?? NEUTRAL;
}
