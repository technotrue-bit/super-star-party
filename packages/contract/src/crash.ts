/**
 * Crash policy (Joey, 2026-12-02):
 *  - A crashed minigame is replayed once: same game, fresh layout (seed mixed with
 *    the attempt number), VS splash and countdown again.
 *  - A second crash pays every player a flat 3 coins. Multipliers and the pack
 *    bonus do not apply. Nobody gets a minigame win. Applied once per round.
 *  - Free play (no match): a second crash returns to the MINIGAMES menu, no coins.
 *  - A version mismatch is not replayed: the board asks for a refresh.
 */
import type { MgCrash } from "./types";

export const CRASH_POLICY = {
  /** Attempt 1 plus one replay. */
  maxAttempts: 2,
  /** Coins every seat gets after the second crash. */
  fallbackCoinsPerPlayer: 3,
  ignoresCoinMultiplier: true,
  ignoresPackBonus: true,
  /** The crashed round counts as nobody's minigame win. */
  awardsMinigameWin: false,
  /** The replay re-runs the VS splash and countdown. */
  replayShowsIntro: true,
  /** The replay uses a fresh layout: seed mixed with the attempt number. */
  replayReseeds: true,
  /** Free play after the second crash. */
  freePlaySecondCrash: "menu",
  /** Applied at most once per roundId. */
  oncePerRound: true,
} as const;

/** Mixing constant for the attempt (golden-ratio odd constant, distinct from roundSeed's). */
const ATTEMPT_MIX = 0x27d4eb2f;

/**
 * Seed for an attempt. Attempt 1 is the round seed unchanged (so today's games
 * replay exactly); attempt 2 mixes in the attempt number for a fresh layout.
 */
export function attemptSeed(seed: number, attempt: number): number {
  const s = seed >>> 0;
  if (attempt <= 1) return s;
  let h = (s ^ Math.imul(attempt, ATTEMPT_MIX)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h || 1;
}

export type CrashMode = "party" | "freeplay";

export type CrashDecision =
  | { action: "replay"; attempt: 2 }
  | { action: "fallback"; coinsPerPlayer: number }
  | { action: "menu" }
  | { action: "refresh" };

/** What the board does after a crash on `attempt`. */
export function decideCrash(crash: Pick<MgCrash, "attempt" | "phase" | "message">, mode: CrashMode): CrashDecision {
  if (crash.phase === "contract" && /version/i.test(crash.message)) return { action: "refresh" };
  if (crash.attempt < CRASH_POLICY.maxAttempts) return { action: "replay", attempt: 2 };
  return mode === "freeplay" ? { action: "menu" } : { action: "fallback", coinsPerPlayer: CRASH_POLICY.fallbackCoinsPerPlayer };
}

export interface CrashFallback {
  roundId: string;
  /** Coins per seat id. Flat; the board adds these without multipliers or pack bonus. */
  coins: Record<number, number>;
  /** Always empty: no minigame win. */
  winners: number[];
  crashed: true;
}

export function crashFallback(roundId: string, seatIds: readonly number[]): CrashFallback {
  const coins: Record<number, number> = {};
  for (const id of seatIds) coins[id] = CRASH_POLICY.fallbackCoinsPerPlayer;
  return { roundId, coins, winners: [], crashed: true };
}

/**
 * Once-per-round guard. `claim(roundId)` is true the first time only, so a late
 * result after a watchdog crash, or a duplicate fallback, cannot pay twice.
 */
export interface RoundLedger {
  claim(roundId: string): boolean;
  has(roundId: string): boolean;
  readonly size: number;
}

export function createRoundLedger(limit = 256): RoundLedger {
  const seen: string[] = [];
  const set = new Set<string>();
  return {
    claim(roundId: string): boolean {
      if (set.has(roundId)) return false;
      set.add(roundId);
      seen.push(roundId);
      if (seen.length > limit) set.delete(seen.shift()!);
      return true;
    },
    has: (roundId: string) => set.has(roundId),
    get size() {
      return set.size;
    },
  };
}
