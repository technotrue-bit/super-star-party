/**
 * SUPER STAR PARTY — canonical game state + match flow skeleton.
 * Wave 2 (turn-loop) owns the full orchestration; this module defines the
 * data model every system reads/writes. Keep fields stable.
 */
import { isCpuLevel, storedCpuLevel, type CpuLevel } from "../config/cpuLevel";
import { rng } from "./rng";
import { settings } from "../config/settings";
import { defaultSeatController, type SeatController } from "@ssp/shared/seat";
import { resetMinigameTracking } from "../minigames/registry";
import { assignPlayerPacks, blankPlayedByPack, readPersistedRules, syncPersistedRules } from "../minigames/packRules";
import { bindLiveRules } from "../minigames/liveRules";
import { restockShops } from "../game/shopStock";
import { activeBoard, bindActiveBoard, DEFAULT_BOARD, isBoardId, resolveBoardRule, type BoardId } from "../board/registry";
import type { CoinMultiplier, MinigamePackId } from "../minigames/packRules";
import { pickWanderingBalloonStart } from "../game/wanderingBalloon";
import { computeMallDoubleActive, type MallDoubleMode } from "../game/mallRules";

export type SpaceType =
  | "blue"
  | "red"
  | "green"
  | "star"              // disk style only; the balloon lives on match.starBalloonPos
  | "shop"
  | "grumpus"
  | "stamp"             // collect a Fizz, Crumb, or Taffy stamp
  | "minigame_balloon"; // passing/landing pays 5 or 10 and flags a minigame

/** The three carnival stamps. A full set pays the Carnival Jackpot. */
export type StampKind = "shy" | "goomba" | "koopa";

export const STAMP_KINDS: readonly StampKind[] = ["shy", "goomba", "koopa"];

export const STAMP_LABEL: Record<StampKind, string> = {
  shy: "Fizz",
  goomba: "Crumb",
  koopa: "Taffy",
};

export interface SpaceDef {
  index: number;
  type: SpaceType;
  name: string; // e.g. "Fizzy Fountain", "Gumball Shop"
  x: number;
  y: number;
  /** Which stamp this space grants. Set on stamp spaces. */
  stamp?: StampKind;
  /** Coin price shown on a minigame balloon (5 or 10). Paid on pass and land. */
  balloonCoins?: 5 | 10;
  /** Optional level index for multi-floor boards like Bubble Gum Mall (1 or 2). */
  floor?: 1 | 2;
  /** Optional room label for Bubble Gum Mall shop rooms. */
  room?: string;
}

/**
 * Pending item effects. Dice faces stay outcome-first; rollBonus and
 * rollPenalty change the movement total after the face is chosen.
 */
export interface PlayerItemFx {
  rollBonus: number;
  rollPenalty: number;
  /** Mushroom: keeps its classic 2-roll behavior (unchanged by dice overhaul). */
  mushroomDice: boolean;
  /** Double Dice: adds 2 more dice (3 + 2 = 5 dice total). */
  doubleDice: boolean;
  /** Triple Dice: adds 3 more dice (3 + 3 = 6 dice total). */
  tripleDice: boolean;
  /** Triple this player's pack weight on the next minigame roulette. */
  lucky: boolean;
  /** Next blue space pays one extra coin. */
  luckyBlue: boolean;
  /** Grumpus Coat: skip this player's upcoming turn. */
  skipTurn: boolean;
}

export function blankItemFx(): PlayerItemFx {
  return {
    rollBonus: 0,
    rollPenalty: 0,
    mushroomDice: false,
    doubleDice: false,
    tripleDice: false,
    lucky: false,
    luckyBlue: false,
    skipTurn: false,
  };
}

export interface PlayerState {
  id: number;
  kind: string; // character key
  name: string;
  coins: number;
  stars: number;
  space: number; // board space index
  minigameWins: number;
  items: string[]; // item keys
  /** Effects waiting on the next roll, blue space, roulette, or turn. */
  itemFx: PlayerItemFx;
  active: boolean;
  /** Minigame pack chosen by this player (for roulette weighting). */
  pack?: string;
  /**
   * Who supplies this seat's choices. Solo matches use one "local"
   * seat and the rest "cpu". "remote" waits for a session that does
   * not exist yet.
   */
  controller: SeatController;
  /**
   * Stamps currently held toward the next Carnival Jackpot.
   * Cleared when the three-stamp set pays out.
   */
  stamps: StampKind[];
  /**
   * Lifetime new stamps gained, including sets cashed in.
   * Stamp Star reads this so a jackpot does not wipe the bonus tally.
   */
  stampsCollected: number;
}

export type Phase =
  | "idle"
  | "dice"
  | "moving"
  | "space-effect"
  | "minigame"
  | "results"
  | "ended";

export type TrapKind =
  | "coin10"
  | "coin20"
  | "star_steal"
  | "wreck"
  | "duel"
  | "snag"
  | "swap"
  | "tree"
  | "circus"
  | "star_shift";

export interface SpaceTrap {
  space: number;
  kind: TrapKind;
  ownerId: number;
  /** Coins grown on a Money Tree. Paid to the owner when they land. */
  grown?: number;
  /** Turns a Mini Circus has left. Counts down once per full round. */
  turnsLeft?: number;
}

export interface DuelState {
  challengerId: number;
  victimId: number;
}

export interface MatchState {
  seed: number;
  turn: number; // 1-based
  totalTurns: number;
  phase: Phase;
  currentPlayer: number; // who is acting
  players: PlayerState[];
  lastDice: number[];
  events: string[]; // happening event ids fired this match (no repeats)
  /** Current position of the movable Prize Balloon (Star Balloon). */
  starBalloonPos: number;
  /** True if any player popped a Minigame Balloon this round (triggers minigame after all moves). */
  minigameTriggeredThisRound: boolean;
  /** Player IDs in the order they take turns this round. Set by initial dice roll. */
  turnOrder: number[];
  /** The dice rolls used to determine turn order (for display). */
  orderRolls: number[];
  /** Orbs sitting on spaces, waiting for someone else to land. */
  traps: SpaceTrap[];
  /** Set when a Duel Orb fires. Cleared when the 1v1 minigame returns. */
  duel?: DuelState;
  /** Minigame the roulette just dealt. The coin payout reads its pack. */
  lastMinigameId: string | null;
  lastMinigamePack: string | null;
  /**
   * Minigame ids that have drawn a die on `turn`, in deal order.
   * The die index is the id's place in `ids`. A repeat visit keeps that
   * place. Cleared when a match starts, so the first minigame of a turn
   * stays the seed-and-turn stream.
   */
  minigameDice: { turn: number; ids: string[] } | null;
  /** Packs the host left in the roulette. Copied from storage at match start. */
  enabledPacks: MinigamePackId[];
  /** Host coin scale, ×1–×4. Payouts read this, and snapshot() includes it. */
  coinMultiplier: CoinMultiplier;
  /** How good the computer players are this match (see src/config/cpuLevel.ts). */
  cpuLevel: CpuLevel;
  /** Pack owned by each local seat. */
  humanPack: MinigamePackId;
  /**
   * Minigame ids already dealt from each pack, in deal order.
   * A pack opens again once every game in it has been dealt.
   */
  playedByPack: Record<string, string[]>;
  /** Gumball stock per shop space index ("10", "21"): 3 item keys in draw order. */
  shopStock: Record<string, string[]>;
  /** match.turn the current stock was drawn for. */
  shopStockRound: number;
  /**
   * The current player already used their one pre-roll item this turn.
   * Reset in the turn loop's nextTurn, so it is false at every checkpoint.
   */
  itemUsedThisTurn: boolean;
  /**
   * Board this match plays, resolved at match start ("random" never reaches
   * here). activeBoard() reads it. Last key so the JSON order of every other
   * field stays as it was before boards existed.
   */
  boardId: BoardId;
  /**
   * Funhouse Gate (boards with a `gate`): true while the gate is open and the
   * cut is the stay edge, false while movers walk the detour. Flips at every
   * round rollover. Unused (always true) on boards without a gate.
   */
  gateOpen: boolean;
  /**
   * The starting purse (settings.startCoins each) has been dealt. Dealt by the
   * turn loop's first start(), after the turn order, MP-style.
   */
  startCoinsDealt: boolean;
  /** Current space of the wandering minigame balloon (0-coin free minigame balloon). */
  wanderingBalloonPos: number;
  /** True once final turns have swapped fixed minigame_balloon spaces into blue spaces. */
  fixedBalloonsSwapped: boolean;
  /** Mall-only 2x red/blue cadence ("every3" default, or "random"). */
  mallDoubleMode: MallDoubleMode;
  /** Mall-only: true on turns where red/blue spaces are doubled (±6 instead of ±3). */
  mallDoubleActive: boolean;
  /** Mid-round resume context when final-turns wandering balloon triggers an instant minigame. */
  instantMinigameResume: {
    turnIdx: number;
    moverId: number;
    remainingSteps: number;
    phase: "moving" | "between" | "turn-start";
  } | null;
  /** Transient flag set when restoring a saved Solo Party match from localStorage. */
  resumedFromSave?: boolean;
}

function makePlayer(id: number, kind: string, name: string, controller: SeatController, startSpace: number): PlayerState {
  return {
    id,
    kind,
    name,
    coins: 0, // the starting purse is dealt when play begins (match.startCoinsDealt)
    stars: 0,
    space: startSpace,
    minigameWins: 0,
    items: [],
    itemFx: blankItemFx(),
    active: true,
    pack: undefined,
    controller,
    stamps: [],
    stampsCollected: 0,
  };
}

/** Who drives this seat. Missing data keeps the solo default (seat 0 local). */
export function playerController(playerId: number): SeatController {
  const controller = match.players[playerId]?.controller;
  if (controller === "local" || controller === "cpu" || controller === "remote") return controller;
  return defaultSeatController(playerId);
}

const persistedRules = readPersistedRules();

/** The one live match. Screens read it; the turn-loop mutates it. */
export const match: MatchState = {
  seed: 1,
  turn: 1,
  totalTurns: 10,
  phase: "idle",
  currentPlayer: 0,
  players: [],
  lastDice: [],
  events: [],
  starBalloonPos: 0,
  minigameTriggeredThisRound: false,
  turnOrder: [0, 1, 2, 3],
  orderRolls: [],
  traps: [],
  lastMinigameId: null,
  lastMinigamePack: null,
  minigameDice: null,
  enabledPacks: persistedRules.enabledPacks,
  coinMultiplier: persistedRules.coinMultiplier,
  cpuLevel: storedCpuLevel(),
  humanPack: persistedRules.humanPack,
  playedByPack: blankPlayedByPack(),
  shopStock: {},
  shopStockRound: 0,
  itemUsedThisTurn: false,
  boardId: DEFAULT_BOARD,
  gateOpen: true,
  startCoinsDealt: false,
  wanderingBalloonPos: -1,
  fixedBalloonsSwapped: false,
  mallDoubleMode: "every3",
  mallDoubleActive: false,
  instantMinigameResume: null,
};

bindLiveRules(match);
bindActiveBoard(() => match.boardId);

/**
 * Start a fresh match. Kinds = character keys, e.g. ["pip","bounce",...].
 * `controllers` assigns each seat. Omit it for one local human at seat 0
 * and CPUs in the rest, which is the current solo screen.
 */
export function startMatch(
  kinds: string[],
  names: string[],
  totalTurns = 10,
  seed?: number,
  controllers?: SeatController[],
  opts: { board?: BoardId; cpuLevel?: CpuLevel } = {},
): void {
  // A provided seed is preserved (critic replays, debug API); otherwise a
  // fresh random seed starts a new match.
  const used = seed === undefined ? rng.reset(Math.floor(Math.random() * 2 ** 31)) : rng.reset(seed);
  match.seed = used;
  // Board first: everything below reads activeBoard(), which is match.boardId.
  // A friends room passes the host's board; solo reads the saved rule
  // (?board= wins). "random" resolves here, from the seed when one was
  // given, never from the match rng.
  match.boardId = isBoardId(opts.board) ? opts.board : resolveBoardRule(readPersistedRules().board, seed);
  // The CPU level is part of the match, so every peer of an online room runs the same one.
  match.cpuLevel = isCpuLevel(opts.cpuLevel) ? opts.cpuLevel : storedCpuLevel();
  match.turn = 1;
  match.totalTurns = totalTurns;
  match.phase = "idle";
  match.currentPlayer = 0;
  match.lastDice = [];
  match.events = [];
  const def = activeBoard();
  match.players = kinds.map((k, i) =>
    makePlayer(i, k, names[i] ?? `P${i + 1}`, controllers?.[i] ?? defaultSeatController(i), def.startIndex),
  );
  // The board picks the balloon's start: a random blue or red start where the board asks for one (match rng, so
  // every peer and every replay of the seed agrees), never the start space.
  const firstSpots = def.prizeSpots.filter((i) => i !== def.startIndex);
  match.starBalloonPos = def.prizeStartRandom && firstSpots.length > 0 ? rng.pick(firstSpots) : def.prizeStart;
  match.minigameTriggeredThisRound = false;
  match.turnOrder = [0, 1, 2, 3];
  match.orderRolls = [];
  match.traps = [];
  match.duel = undefined;
  match.lastMinigameId = null;
  match.lastMinigamePack = null;
  match.minigameDice = null;
  match.shopStock = {};
  match.shopStockRound = 0;
  match.itemUsedThisTurn = false;
  match.gateOpen = true;
  match.startCoinsDealt = false;
  match.fixedBalloonsSwapped = false;
  match.mallDoubleMode = "every3";
  match.mallDoubleActive = computeMallDoubleActive(def, 1, match.mallDoubleMode);
  match.instantMinigameResume = null;
  match.resumedFromSave = false;

  // Pull the host's saved rotation onto this match, then deal packs.
  // Local seats keep the human pack; CPU and remote seats draw.
  syncPersistedRules(match);
  assignPlayerPacks(match.seed, match.players);

  // Reset minigame pack tracking for a fresh match (MP7 no-repeat within pack)
  resetMinigameTracking();

  // Round 1 gumball stock. Fixed draw count, same point on every peer.
  restockShops(match);

  // Place the wandering minigame balloon on a legal spot via match rng.
  match.wanderingBalloonPos = pickWanderingBalloonStart(def, match.starBalloonPos, () => rng.next());
}

/** Hydrate the live `match` object from a saved Party Resume snapshot. */
export function restoreMatchState(saved: MatchState): void {
  const clone = JSON.parse(JSON.stringify(saved)) as MatchState;
  // Backfill any newly added fields for forward-compatibility.
  for (const p of clone.players) {
    p.itemFx = { ...blankItemFx(), ...(p.itemFx ?? {}) };
  }
  if (typeof clone.wanderingBalloonPos !== "number") clone.wanderingBalloonPos = -1;
  if (typeof clone.fixedBalloonsSwapped !== "boolean") clone.fixedBalloonsSwapped = false;
  if (!clone.mallDoubleMode) clone.mallDoubleMode = "every3";
  if (typeof clone.mallDoubleActive !== "boolean") clone.mallDoubleActive = false;
  if (clone.instantMinigameResume === undefined) clone.instantMinigameResume = null;
  Object.assign(match, clone);
  match.resumedFromSave = true;
}

/** Deep snapshot for the debug API / critics. */
export function snapshot(): MatchState {
  return JSON.parse(JSON.stringify(match)) as MatchState;
}

/** Rank players: stars desc, coins desc, minigame wins desc. Returns ids. */
export function ranking(): number[] {
  const copy = [...match.players];
  copy.sort((a, b) => {
    if (b.stars !== a.stars) return b.stars - a.stars;
    if (b.coins !== a.coins) return b.coins - a.coins;
    return b.minigameWins - a.minigameWins;
  });
  return copy.map((p) => p.id);
}

/**
 * Mario Party style: every player hits an order block at the start of the
 * match. Numbers never repeat; highest goes first, then down the line.
 * Fully deterministic via the match rng (the board's dice blocks only show
 * these numbers, outcome-first).
 * Sets match.turnOrder and match.currentPlayer.
 */
export function rollForTurnOrder(): void {
  const n = match.players.length;
  if (n === 0) return;
  // Mario Party order blocks: every player hits a block numbered 1..max and
  // no two players can land the same number, so the order is never a tie.
  // Drawn in seat order; a repeat number is redrawn.
  const max = Math.max(n, settings.orderBlockMax);
  const rolls: number[] = new Array(n).fill(0);
  const taken = new Set<number>();
  for (let i = 0; i < n; i++) {
    let r = rng.int(1, max);
    while (taken.has(r)) r = rng.int(1, max);
    taken.add(r);
    rolls[i] = r;
  }
  // Highest number goes first, then down the line.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => rolls[b] - rolls[a]);

  match.orderRolls = rolls;
  match.turnOrder = order;
  match.currentPlayer = order[0];
}
