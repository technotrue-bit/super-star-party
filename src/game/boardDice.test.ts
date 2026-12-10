import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { startMatch, match } from "../core/game";
import { rng } from "../core/rng";
import { BOARDS, boardIds } from "../board/registry";
import { DICE_RULES, ITEM_DEFS, activeDiceRule, diceCountForItemFx, itemDesc, rollBaseDice, useItem } from "./items";
import { DEFAULT_TOYBOX, activeBaseDiceCount, resetActiveToybox, setActiveToybox } from "./toybox";

/**
 * How many dice a roll throws is a board setting. Every board today plays the
 * classic rule (one die); the three-dice rule stays in code for big boards
 * (the 1000-space board) to opt into.
 */
describe("dice per board", () => {
  beforeEach(() => {
    rng.reset(42);
    startMatch(["pip", "nib", "boo", "zuzu"], ["Pip", "Nib", "Boo", "Zuzu"], 10, 42);
  });

  it("every board today rolls one die", () => {
    for (const id of boardIds()) {
      expect(BOARDS[id].def.dice ?? "classic").toBe("classic");
      match.boardId = id;
      expect(activeDiceRule().base).toBe(1);
      expect(diceCountForItemFx(match.players[0].itemFx)).toBe(1);
    }
  });

  it("classic: Mushroom and Double Dice throw 2 dice, Triple Dice throws 3", () => {
    const p = match.players[0];

    p.items = ["mushroom"];
    expect(useItem(0, "mushroom").ok).toBe(true);
    expect(diceCountForItemFx(p.itemFx)).toBe(2);
    p.itemFx.mushroomDice = false;

    p.items = ["double_dice"];
    const d = useItem(0, "double_dice");
    expect(d.diceCount).toBe(2);
    expect(d.message).toContain("Roll 2 dice");
    expect(diceCountForItemFx(p.itemFx)).toBe(2);
    p.itemFx.doubleDice = false;

    p.items = ["triple_dice"];
    const t = useItem(0, "triple_dice");
    expect(t.diceCount).toBe(3);
    expect(t.message).toContain("Roll 3 dice");
    expect(diceCountForItemFx(p.itemFx)).toBe(3);
  });

  it("the big rule keeps three dice: Mushroom 2, Double Dice 5, Triple Dice 6", () => {
    const big = DICE_RULES.big;
    const fx = { ...match.players[0].itemFx };
    expect(diceCountForItemFx(fx, big)).toBe(3);
    expect(diceCountForItemFx({ ...fx, mushroomDice: true }, big)).toBe(2);
    expect(diceCountForItemFx({ ...fx, doubleDice: true }, big)).toBe(5);
    expect(diceCountForItemFx({ ...fx, tripleDice: true }, big)).toBe(6);
  });

  describe("a board that opts into the big rule", () => {
    const def = BOARDS["fizzy-fairground"].def;
    const before = def.dice;
    afterEach(() => {
      def.dice = before;
    });

    it("rolls three dice and its Double Dice throws 5", () => {
      def.dice = "big";
      match.boardId = "fizzy-fairground";
      expect(activeDiceRule().base).toBe(3);
      const p = match.players[0];
      p.items = ["double_dice"];
      const d = useItem(0, "double_dice");
      expect(d.diceCount).toBe(5);
      expect(d.message).toContain("Roll 5 dice");
      expect(diceCountForItemFx(p.itemFx)).toBe(5);
    });
  });

  it("Double and Triple Dice descriptions name the board's dice count", () => {
    expect(itemDesc("double_dice")).toContain("2 dice");
    expect(itemDesc("triple_dice")).toContain("3 dice");
    expect(itemDesc("double_dice", DICE_RULES.big)).toContain("5 dice");
    expect(itemDesc("triple_dice", DICE_RULES.big)).toContain("6 dice");
    expect(itemDesc("mushroom")).toBe(ITEM_DEFS.mushroom.desc);
  });

  it("Toybox Standard follows the board; Turbo 4 and Chaos Mix stay the player's pick", () => {
    const toy = { ...DEFAULT_TOYBOX, isToyboxMatch: true };
    expect(activeBaseDiceCount(1, 1, toy)).toBe(1);
    expect(activeBaseDiceCount(1, 3, toy)).toBe(3);
    expect(activeBaseDiceCount(1, 1, { ...toy, diceRule: "turbo-4" })).toBe(4);
    expect(activeBaseDiceCount(1, 1, { ...toy, diceRule: "chaos-mix" })).toBe(2);
    expect(activeBaseDiceCount(5, 1, { ...DEFAULT_TOYBOX, isToyboxMatch: false, diceRule: "turbo-4" })).toBe(1);
  });

  describe("Toybox Turbo 4 and Chaos Mix: dice items add on top of the turn's roll", () => {
    afterEach(() => {
      resetActiveToybox();
    });

    it("the turn's base follows the Toybox pick", () => {
      expect(rollBaseDice()).toBe(1);
      setActiveToybox({ isToyboxMatch: true, diceRule: "turbo-4" });
      expect(rollBaseDice()).toBe(4);
    });

    it("Turbo 4: Mushroom and Double Dice throw 5, Triple Dice 6", () => {
      setActiveToybox({ isToyboxMatch: true, diceRule: "turbo-4" });
      const fx = { ...match.players[0].itemFx };
      expect(diceCountForItemFx(fx)).toBe(4);
      expect(diceCountForItemFx({ ...fx, mushroomDice: true })).toBe(5);
      expect(diceCountForItemFx({ ...fx, doubleDice: true })).toBe(5);
      expect(diceCountForItemFx({ ...fx, tripleDice: true })).toBe(6);
    });

    it("never throws more than six dice", () => {
      setActiveToybox({ isToyboxMatch: true, diceRule: "chaos-mix" });
      match.turn = 4; // Chaos Mix rolls 5 this turn
      const fx = { ...match.players[0].itemFx };
      expect(diceCountForItemFx(fx)).toBe(5);
      expect(diceCountForItemFx({ ...fx, doubleDice: true })).toBe(6);
      expect(diceCountForItemFx({ ...fx, tripleDice: true })).toBe(6);
    });

    it("never throws fewer than the item alone would", () => {
      expect(diceCountForItemFx({ ...match.players[0].itemFx, mushroomDice: true }, DICE_RULES.big, 4)).toBe(3);
      expect(diceCountForItemFx({ ...match.players[0].itemFx, doubleDice: true }, DICE_RULES.classic, 1)).toBe(2);
    });

    it("using Double Dice says the real count", () => {
      setActiveToybox({ isToyboxMatch: true, diceRule: "turbo-4" });
      const p = match.players[0];
      p.items = ["double_dice"];
      const d = useItem(0, "double_dice");
      expect(d.diceCount).toBe(5);
      expect(d.message).toBe("+1 dice! Roll 5 dice and move the total!");
      expect(itemDesc("triple_dice")).toBe("+2 dice! Roll 6 dice and move the total!");
    });
  });
});
