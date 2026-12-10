/**
 * SUPER STAR PARTY — Sandbox Toybox Mutators & Adaptive Pacing / Comeback Engine.
 *
 * Keeps standard Party rules intact by default (`DEFAULT_TOYBOX`), while
 * unlocking custom sandbox presets and a toggleable Comeback Mode (`gentle`,
 * `off`, `wild`) that adjusts shop warmth and Final-5 pacing without ever
 * rigging dice faces.
 */
import { settings } from "../config/settings";
import type { PlayerState } from "../core/game";

export const TOYBOX_STORAGE_KEY = "ssp.toybox.v1";

export type ComebackMode = "gentle" | "off" | "wild";
/**
 * "standard-3" is the stored key from before dice became a board setting (saved
 * Toybox settings still carry it): it now means the board's own dice count.
 */
export type ToyboxDiceRule = "standard-3" | "turbo-4" | "chaos-mix";
export type TimeOfDayLock = "auto" | "day" | "dusk" | "night";
export type ToyboxPresetId = "classic" | "turbo" | "high_roller" | "midnight" | "custom";

export interface ToyboxConfig {
  presetId: ToyboxPresetId;
  /** True when launched from Sandbox Toybox with custom rules. */
  isToyboxMatch: boolean;
  startingCoins: 10 | 25 | 50;
  starCost: 5 | 10 | 20;
  turns: 5 | 10 | 15 | 20;
  diceRule: ToyboxDiceRule;
  /** Give each player a free random starter item at turn start if bag has room. */
  bonusItemsPerTurn: 0 | 1;
  /** Extra trap orbs in shops for chaotic emergent board play. */
  trapFrenzy: boolean;
  /** Lock diorama lighting or let Day -> Dusk -> Night progress naturally. */
  timeOfDayLock: TimeOfDayLock;
  /** Gentle adaptive comeback by default; toggleable off or wild. */
  comebackMode: ComebackMode;
  /** Extra-bouncy high-arc character hops on the board. */
  lowGravityHops: boolean;
}

export const DEFAULT_TOYBOX: ToyboxConfig = {
  presetId: "classic",
  isToyboxMatch: false,
  startingCoins: 10,
  starCost: 10,
  turns: 10,
  diceRule: "standard-3",
  bonusItemsPerTurn: 0,
  trapFrenzy: false,
  timeOfDayLock: "auto",
  comebackMode: "gentle",
  lowGravityHops: false,
};

export interface ToyboxPresetDef {
  id: Exclude<ToyboxPresetId, "custom">;
  name: string;
  icon: string;
  blurb: string;
  config: Omit<ToyboxConfig, "isToyboxMatch">;
}

export const TOYBOX_PRESETS: readonly ToyboxPresetDef[] = [
  {
    id: "classic",
    name: "Classic Party",
    icon: "🎲",
    blurb: "Balanced 3-dice rules, 10-coin Stars, gentle Comeback Mode.",
    config: {
      presetId: "classic",
      startingCoins: 10,
      starCost: 10,
      turns: 10,
      diceRule: "standard-3",
      bonusItemsPerTurn: 0,
      trapFrenzy: false,
      timeOfDayLock: "auto",
      comebackMode: "gentle",
      lowGravityHops: false,
    },
  },
  {
    id: "turbo",
    name: "Turbo Chaos",
    icon: "⚡",
    blurb: "4 dice every roll, 5-coin Stars, Trap Frenzy, and wild comebacks.",
    config: {
      presetId: "turbo",
      startingCoins: 25,
      starCost: 5,
      turns: 5,
      diceRule: "turbo-4",
      bonusItemsPerTurn: 1,
      trapFrenzy: true,
      timeOfDayLock: "auto",
      comebackMode: "wild",
      lowGravityHops: true,
    },
  },
  {
    id: "high_roller",
    name: "High Rollers",
    icon: "💎",
    blurb: "50 starting coins, 20-coin prestige Stars, pure no-comeback skill.",
    config: {
      presetId: "high_roller",
      startingCoins: 50,
      starCost: 20,
      turns: 15,
      diceRule: "standard-3",
      bonusItemsPerTurn: 0,
      trapFrenzy: false,
      timeOfDayLock: "dusk",
      comebackMode: "off",
      lowGravityHops: false,
    },
  },
  {
    id: "midnight",
    name: "Midnight Carnival",
    icon: "🌙",
    blurb: "Permanent starlight night, glowing lanterns, bouncy moon hops, 1 free item each turn.",
    config: {
      presetId: "midnight",
      startingCoins: 25,
      starCost: 10,
      turns: 10,
      diceRule: "chaos-mix",
      bonusItemsPerTurn: 1,
      trapFrenzy: true,
      timeOfDayLock: "night",
      comebackMode: "gentle",
      lowGravityHops: true,
    },
  },
];

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

let liveToybox: ToyboxConfig = { ...DEFAULT_TOYBOX };

export function readStoredToybox(): ToyboxConfig {
  const ls = safeStorage();
  if (!ls) return { ...DEFAULT_TOYBOX };
  try {
    const raw = ls.getItem(TOYBOX_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TOYBOX };
    const parsed = JSON.parse(raw) as Partial<ToyboxConfig>;
    return {
      ...DEFAULT_TOYBOX,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_TOYBOX };
  }
}

export function writeStoredToybox(cfg: ToyboxConfig): void {
  liveToybox = { ...cfg };
  const ls = safeStorage();
  if (!ls) return;
  try {
    ls.setItem(TOYBOX_STORAGE_KEY, JSON.stringify(liveToybox));
  } catch {
    /* ignore quota */
  }
}

export function getActiveToybox(): ToyboxConfig {
  return liveToybox;
}

export function setActiveToybox(cfg: Partial<ToyboxConfig> | null): ToyboxConfig {
  if (!cfg) {
    liveToybox = { ...DEFAULT_TOYBOX, comebackMode: readStoredToybox().comebackMode };
  } else {
    liveToybox = { ...DEFAULT_TOYBOX, ...cfg };
  }
  return liveToybox;
}

/** Reset Toybox back to default standard Party settings (preserves Comeback toggle if requested). */
export function resetActiveToybox(preserveComeback = false): ToyboxConfig {
  const prevComeback = liveToybox.comebackMode;
  liveToybox = {
    ...DEFAULT_TOYBOX,
    comebackMode: preserveComeback ? prevComeback : "gentle",
  };
  return liveToybox;
}

/** Effective star cost for the active match (defaults cleanly to settings.starCost = 10). */
export function activeStarCost(cfg: ToyboxConfig = liveToybox): number {
  return cfg.isToyboxMatch ? cfg.starCost : settings.starCost;
}

/** Effective starting coins for the active match (defaults cleanly to settings.startCoins = 10). */
export function activeStartCoins(cfg: ToyboxConfig = liveToybox): number {
  return cfg.isToyboxMatch ? cfg.startingCoins : settings.startCoins;
}

/**
 * Effective base dice count for a normal roll: `standard` (the board's own
 * count, from its dice rule) unless a Toybox match picks Turbo 4 or the
 * 2-5 cycling Chaos Mix.
 */
export function activeBaseDiceCount(turn: number, standard: number, cfg: ToyboxConfig = liveToybox): number {
  if (!cfg.isToyboxMatch || cfg.diceRule === "standard-3") return standard;
  if (cfg.diceRule === "turbo-4") return 4;
  // chaos-mix: deterministic turn-based variety (2, 4, 3, 5) — zero extra RNG draws!
  const cycle = [2, 4, 3, 5];
  return cycle[(Math.max(1, turn) - 1) % cycle.length];
}

/* ------------------------------------------------------------------ */
/*  Adaptive 3-Act Pacing & Gentle Comeback Director                  */
/* ------------------------------------------------------------------ */

export type MatchAct = "act1" | "act2" | "act3";

export interface PacingSnapshot {
  act: MatchAct;
  label: string;
  subtitle: string;
  isFinalStretch: boolean;
}

export function computePacingAct(turn: number, totalTurns: number): PacingSnapshot {
  const safeTotal = Math.max(1, totalTurns);
  const turnsLeft = Math.max(0, safeTotal - turn + 1);
  if (turnsLeft <= Math.min(5, Math.max(2, Math.floor(safeTotal / 2)))) {
    return {
      act: "act3",
      label: "Act III · Final Stretch",
      subtitle: "High stakes! Wandering Balloon triggers instant minigames & comeback gifts.",
      isFinalStretch: true,
    };
  }
  const progress = (turn - 1) / Math.max(1, safeTotal - 1);
  if (progress < 0.35) {
    return {
      act: "act1",
      label: "Act I · Opening Sprint",
      subtitle: "Gather coins, grab stamps, and claim the first Grand Prize Balloon.",
      isFinalStretch: false,
    };
  }
  return {
    act: "act2",
    label: "Act II · Rivalry & Traps",
    subtitle: "Shops stock power items & traps — set ambushes ahead of the Balloon!",
    isFinalStretch: false,
  };
}

/**
 * Check if `playerId` qualifies for a gentle Comeback Spark aura & warmer shop odds.
 * Never triggers on Turn 1 or when Comeback Mode is "off".
 */
export function isComebackEligible(
  players: readonly PlayerState[],
  playerId: number,
  turn: number,
  mode: ComebackMode = liveToybox.comebackMode,
): boolean {
  if (mode === "off" || turn <= 1 || players.length < 2) return false;
  const me = players[playerId];
  if (!me) return false;
  let maxStars = 0;
  let maxCoins = 0;
  for (const p of players) {
    if (p.stars > maxStars) maxStars = p.stars;
    if (p.coins > maxCoins) maxCoins = p.coins;
  }
  const starGap = maxStars - me.stars;
  const coinGap = maxCoins - me.coins;
  if (mode === "wild") {
    return starGap >= 1 || coinGap >= 15;
  }
  // Gentle mode: trailing by 2+ stars, or trailing by 1 star & 12+ coins from Act II onward
  return starGap >= 2 || (starGap >= 1 && coinGap >= 12);
}

const COMEBACK_ITEMS = new Set(["double_dice", "triple_dice", "golden_dash", "warp_pipe", "genie_lamp", "star_cannon"]);
const TRAP_ITEMS = new Set([
  "orb_coin10",
  "orb_coin20",
  "orb_snag",
  "orb_duel",
  "orb_swap",
  "orb_tree",
  "orb_wreck",
  "orb_star",
  "orb_circus",
  "orb_starshift",
]);

/**
 * Pure weight modifier applied during shop restocking.
 * Preserves the exact number of RNG draws per shop (3 picks) while nudging
 * exciting mobility/trap variety when Comeback Mode or Trap Frenzy is active.
 */
export function mutatorShopWeightScale(key: string, act: MatchAct, cfg: ToyboxConfig = liveToybox): number {
  let mult = 1;
  if (cfg.isToyboxMatch && cfg.trapFrenzy && TRAP_ITEMS.has(key)) {
    mult *= 2.4;
  }
  if (cfg.comebackMode === "gentle" && act === "act3" && COMEBACK_ITEMS.has(key)) {
    mult *= 1.35;
  } else if (cfg.comebackMode === "wild" && (act === "act2" || act === "act3") && COMEBACK_ITEMS.has(key)) {
    mult *= 2.0;
  }
  return mult;
}
