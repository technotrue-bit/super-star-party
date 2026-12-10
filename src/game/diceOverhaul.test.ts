import { describe, it, expect, beforeEach } from "vitest";
import { roster, characterDice, FAIR_DIE } from "@ssp/shared/characters/roster";
import { startMatch, match } from "../core/game";
import { rng } from "../core/rng";
import {
  DICE_RULES,
  ITEM_DEFS,
  ITEM_ORDER,
  diceCountForItemFx,
  useItem,
} from "./items";
import { STOCK_WEIGHTS } from "./shopStock";

describe("Dice overhaul & fair AI dice", () => {
  beforeEach(() => {
    rng.reset(42);
    startMatch(["pip", "nib", "boo", "zuzu"], ["Pip", "Nib", "Boo", "Zuzu"], 10, 42);
  });

  it("gives every roster character a fair 1-6 die (AI rolls are no longer skewed high)", () => {
    expect(roster.length).toBe(10);
    for (const c of roster) {
      expect(c.dice).toEqual(FAIR_DIE);
      expect(characterDice(c.key)).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  // The three-dice rule is now a board setting ("big"), kept for big boards.
  it("on the big rule: rolls 3 dice normally, 2 with Mushroom, 5 with Double Dice, and 6 with Triple Dice", () => {
    const p = match.players[0];
    const big = DICE_RULES.big;
    expect(big.base).toBe(3);
    expect(diceCountForItemFx(p.itemFx, big)).toBe(3);

    // Mushroom keeps its classic 2-roll behavior
    p.items = ["mushroom"];
    const mRes = useItem(0, "mushroom");
    expect(mRes.ok).toBe(true);
    expect(mRes.extraDice).toBe(true);
    expect(p.itemFx.mushroomDice).toBe(true);
    expect(diceCountForItemFx(p.itemFx, big)).toBe(2);
    p.itemFx.mushroomDice = false;

    // Double Dice adds 2 more dice -> 3 + 2 = 5
    p.items = ["double_dice"];
    const dRes = useItem(0, "double_dice");
    expect(dRes.ok).toBe(true);
    expect(dRes.extraDice).toBe(true);
    expect(p.itemFx.doubleDice).toBe(true);
    expect(diceCountForItemFx(p.itemFx, big)).toBe(5);
    p.itemFx.doubleDice = false;

    // Triple Dice adds 3 more dice -> 3 + 3 = 6
    p.items = ["triple_dice"];
    const tRes = useItem(0, "triple_dice");
    expect(tRes.ok).toBe(true);
    expect(tRes.extraDice).toBe(true);
    expect(p.itemFx.tripleDice).toBe(true);
    expect(diceCountForItemFx(p.itemFx, big)).toBe(6);
  });

  it("registers Triple Dice in ITEM_DEFS, ITEM_ORDER, and shop STOCK_WEIGHTS", () => {
    expect(ITEM_DEFS.triple_dice).toBeDefined();
    expect(ITEM_DEFS.triple_dice.name).toBe("Triple Dice");
    expect(ITEM_ORDER).toContain("triple_dice");
    expect(STOCK_WEIGHTS.triple_dice).toBeDefined();
  });
});
