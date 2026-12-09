/**
 * SUPER STAR PARTY — who reacts how to a board moment. A pure table over the
 * standings: the feel kit hands a moment's `react` event to the board sink,
 * which asks here and plays the beats on idle onlookers.
 *
 * Standings are read as the caller passes them, after the moment's change
 * (the board fires coin.lose after the coins are gone).
 */
import { heftOf } from "./heft";

export type ReactBeat = "cheer" | "laugh" | "shock" | "sad" | "sulkBig" | "look";

export interface ReactState {
  /** The seat the moment happened to. */
  actor: number;
  stars: readonly number[];
  coins: readonly number[];
  /** Roster key of a seat (for heft). */
  key: (seat: number) => string;
}

export interface Reaction {
  seat: number;
  beat: ReactBeat;
  size: number;
}

/** The seat ranked first (dir 1) or last (dir -1) by stars, then coins; -1 on a tie. */
function standout(stars: readonly number[], coins: readonly number[], dir: 1 | -1): number {
  let best = -1;
  let tied = false;
  for (let s = 0; s < stars.length; s++) {
    if (best < 0) {
      best = s;
      continue;
    }
    const d = (stars[s] - stars[best]) * dir || ((coins[s] ?? 0) - (coins[best] ?? 0)) * dir;
    if (d > 0) {
      best = s;
      tied = false;
    } else if (d === 0) {
      tied = true;
    }
  }
  return tied ? -1 : best;
}

export const leaderOf = (stars: readonly number[], coins: readonly number[]): number => standout(stars, coins, 1);
export const lastOf = (stars: readonly number[], coins: readonly number[]): number => standout(stars, coins, -1);

export function reactionsFor(event: string, s: ReactState): Reaction[] {
  const out: Reaction[] = [];
  const add = (seat: number, beat: ReactBeat, base = 1): void => {
    out.push({ seat, beat, size: base * heftOf(s.key(seat)).react });
  };
  const others = (beat: ReactBeat): void => {
    for (let seat = 0; seat < s.stars.length; seat++) if (seat !== s.actor) add(seat, beat);
  };
  switch (event) {
    case "star.get":
      add(s.actor, "cheer");
      others(leaderOf(s.stars, s.coins) === s.actor ? "sad" : "look");
      break;
    case "coin.lose": {
      add(s.actor, "sad");
      if (leaderOf(s.stars, s.coins) === s.actor) {
        const last = lastOf(s.stars, s.coins);
        if (last >= 0 && last !== s.actor) add(last, "cheer");
      }
      break;
    }
    case "land.red":
      add(s.actor, "shock");
      break;
    case "land.blue":
    case "coin.gain":
      add(s.actor, "cheer", 0.6);
      break;
    default:
      break;
  }
  return out;
}
