/**
 * SUPER STAR PARTY — the faces of one throw.
 * A roll throws all its dice at once. Tests and probes can force faces
 * (window.__forcedDice via the debug rollDice hook): a number sets the first
 * die, a list sets the dice in order. A forced die skips its rng draw, as the
 * single forced die always has; every other die draws.
 */
export function rollFaces(count: number, forced: unknown, draw: () => number): number[] {
  const list: unknown[] = Array.isArray(forced) ? forced : forced === undefined ? [] : [forced];
  const faces: number[] = [];
  for (let i = 0; i < count; i++) {
    const f = list[i];
    faces.push(typeof f === "number" && Number.isFinite(f) ? Math.max(1, Math.min(6, Math.round(f))) : draw());
  }
  return faces;
}
