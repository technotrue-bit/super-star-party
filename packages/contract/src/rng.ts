/**
 * Seeded randomness for the sim. Same algorithm as src/core/rng.ts mulberry32,
 * so a game moved behind the contract draws the exact same stream.
 */
export type MgRng = () => number;

export function mulberry32(seed: number): MgRng {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Today's per-round seed (src/screens/minigameScreen.ts minigameDie): match seed,
 * turn and the minigame's index in that turn, mixed to one uint32. Kept bit-exact
 * so the parity goldens and a port agree.
 */
export function roundSeed(matchSeed: number, turn: number, round: number): number {
  const mixed = (Math.imul(matchSeed, 0x9e3779b1) ^ Math.imul(turn, 0x85ebca6b)) >>> 0;
  const withRound = round === 0 ? mixed : (mixed ^ Math.imul(round, 0xc2b2ae35)) >>> 0;
  return withRound || 1;
}

/** A counting wrapper: `draws` is how many numbers the sim has taken (part of the sim hash). */
export function countingRng(seed: number): { next: MgRng; readonly draws: number } {
  const fn = mulberry32(seed);
  let draws = 0;
  return {
    next: () => {
      draws++;
      return fn();
    },
    get draws() {
      return draws;
    },
  };
}
