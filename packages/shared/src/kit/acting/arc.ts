/**
 * SUPER STAR PARTY — the hop arc. A cartoon hop rises fast, hangs at the
 * top, then drops: the apex sits past the middle of the hop, and each side is
 * a quadratic ease into it, so the body lingers up there before it falls.
 */

/** Where in the hop (0..1) the top sits. */
export const HOP_APEX = 0.55;

/** Height of a hop at progress p, 0 at both ends and 1 at the apex; 0 outside [0, 1]. */
export function hopArc(p: number): number {
  if (!(p >= 0 && p <= 1)) return 0;
  const u = p < HOP_APEX ? 1 - p / HOP_APEX : (p - HOP_APEX) / (1 - HOP_APEX);
  return 1 - u * u;
}
