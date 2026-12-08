/**
 * SUPER STAR PARTY — Bubble Gum Mall exclusive rules (pure helpers).
 *
 * STRICT ISOLATION: Every helper checks `def.theme === "mall"`.
 * Fizzy Fairground, The Cruise Ship, and Downtown NEVER get mall fees,
 * mall sales, or 2x red/blue spaces.
 */
import type { BoardDef } from "../board/boardData";
import { ITEM_DEFS, ITEM_ORDER, starCannonAvailable } from "./items";

export const MALL_ESCALATOR_FEE = 3;
export const MALL_ELEVATOR_FEE = 5;
export const MALL_STAIR_FEE = 0;

export const MALL_BASE_SPACE_COINS = 3;
export const MALL_DOUBLE_SPACE_COINS = 6;

export type MallDoubleMode = "every3" | "random";

export interface MallTransition {
  from: number;
  to: number;
  kind: "escalator" | "elevator" | "stairs";
  fee: number;
  label: string;
}

export interface MallVendorOffer {
  itemKey: string;
  basePrice: number;
  salePrice: number;
  discountPct: number;
}

/** True only on Bubble Gum Mall. */
export function isMallBoard(def: Pick<BoardDef, "theme">): boolean {
  return def.theme === "mall";
}

/**
 * Whether red/blue spaces are doubled (±6 coins instead of ±3) on `turn`.
 * Default mode is `"every3"` (turns 3, 6, 9, ...); `"random"` rolls ~35% via `draw`.
 * Always false on non-mall boards.
 */
export function computeMallDoubleActive(
  def: Pick<BoardDef, "theme">,
  turn: number,
  mode: MallDoubleMode = "every3",
  draw?: () => number,
): boolean {
  if (!isMallBoard(def)) return false;
  if (mode === "random") {
    return draw ? draw() < 0.35 : false;
  }
  return turn > 0 && turn % 3 === 0;
}

/**
 * Coin delta for a blue or red space.
 * Existing boards ALWAYS return +3 / -3.
 * Bubble Gum Mall returns +6 / -6 when `mallDoubleActive` is true.
 */
export function mallSpaceCoinDelta(
  def: Pick<BoardDef, "theme">,
  type: "blue" | "red",
  mallDoubleActive: boolean,
): number {
  const amt = isMallBoard(def) && mallDoubleActive ? MALL_DOUBLE_SPACE_COINS : MALL_BASE_SPACE_COINS;
  return type === "blue" ? amt : -amt;
}

/**
 * Look up a mall floor transition (escalator, elevator, or stairs) for the edge `from -> to`.
 * Always returns null on non-mall boards (Cruise Ship stairs are never charged).
 */
export function mallEdgeTransition(def: BoardDef, from: number, to: number): MallTransition | null {
  if (!isMallBoard(def) || !def.transitions) return null;
  return def.transitions.find((tr) => tr.from === from && tr.to === to) ?? null;
}

/**
 * Roll a random discounted item offered by a roaming Mall Vendor on Bubble Gum Mall.
 * Returns null on non-mall boards or if the player already owns every eligible bag item.
 */
export function rollMallVendorOffer(
  def: Pick<BoardDef, "theme">,
  ownedItems: readonly string[],
  draw: () => number,
): MallVendorOffer | null {
  if (!isMallBoard(def)) return null;
  const pool: string[] = [];
  for (const key of ITEM_ORDER) {
    const item = ITEM_DEFS[key];
    if (!item || item.places) continue;
    if (item.lateGame && !starCannonAvailable()) continue;
    if (ownedItems.includes(key)) continue;
    pool.push(key);
  }
  if (pool.length === 0) return null;
  const itemKey = pool[Math.floor(draw() * pool.length) % pool.length];
  const basePrice = ITEM_DEFS[itemKey].price;
  // 40% to 50% off sale, rounded down, minimum 2 coins.
  const discountPct = draw() < 0.5 ? 40 : 50;
  const salePrice = Math.max(2, Math.floor(basePrice * (1 - discountPct / 100)));
  return { itemKey, basePrice, salePrice, discountPct };
}
