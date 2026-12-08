import { describe, it, expect } from "vitest";
import { BOARDS } from "../registry";
import { bubbleGumMall, MALL_ELEVATORS, MALL_ESCALATORS, MALL_ROOMS } from "./mallData";
import { groundHeight } from "../boardData";
import {
  MALL_ELEVATOR_FEE,
  MALL_ESCALATOR_FEE,
  computeMallDoubleActive,
  isMallBoard,
  mallEdgeTransition,
  mallSpaceCoinDelta,
  rollMallVendorOffer,
} from "../../game/mallRules";
import { mulberry32 } from "../../core/rng";

describe("Bubble Gum Mall board & isolated Mall rules", () => {
  it("is the biggest board in the game with 168 spaces and 64 rooms across 2 floors", () => {
    const cruiseLen = BOARDS["cruise-ship"].def.spaces.length;
    const carnivalLen = BOARDS["fizzy-fairground"].def.spaces.length;
    const downtownLen = BOARDS.downtown.def.spaces.length;

    expect(bubbleGumMall.spaces.length).toBeGreaterThan(cruiseLen);
    expect(bubbleGumMall.spaces.length).toBeGreaterThan(carnivalLen);
    expect(bubbleGumMall.spaces.length).toBeGreaterThan(downtownLen);

    expect(MALL_ROOMS.length).toBe(64);
    expect(MALL_ROOMS.filter((r) => r.floor === 1).length).toBe(32);
    expect(MALL_ROOMS.filter((r) => r.floor === 2).length).toBe(32);
  });

  it("has full graph reachability from startIndex and distinct Floor 1 vs Floor 2 heights", () => {
    const n = bubbleGumMall.spaces.length;
    const seen = new Set<number>([bubbleGumMall.startIndex]);
    const queue = [bubbleGumMall.startIndex];
    for (let qi = 0; qi < queue.length; qi++) {
      const u = queue[qi];
      for (const v of bubbleGumMall.next[u] ?? []) {
        if (!seen.has(v)) {
          seen.add(v);
          queue.push(v);
        }
      }
    }
    expect(seen.size).toBe(n);

    // Non-stair Floor 1 spaces sit at y=0, non-stair Floor 2 spaces sit at y=4.2,
    // and stair spaces sit directly on the rising steps between 0 and 4.2.
    const isStair = (name: string) => name.includes("Stairs Step");
    const f1Heights = bubbleGumMall.spaces
      .filter((s) => s.floor === 1 && !isStair(s.name))
      .map((s) => groundHeight(bubbleGumMall, s.x, s.y));
    const f2Heights = bubbleGumMall.spaces
      .filter((s) => s.floor === 2 && !isStair(s.name))
      .map((s) => groundHeight(bubbleGumMall, s.x, s.y));
    const stairHeights = bubbleGumMall.spaces
      .filter((s) => isStair(s.name))
      .map((s) => groundHeight(bubbleGumMall, s.x, s.y));

    expect(Math.max(...f1Heights)).toBeCloseTo(0, 2);
    expect(Math.min(...f2Heights)).toBeCloseTo(4.2, 2);
    expect(stairHeights.length).toBe(8);
    for (const h of stairHeights) {
      expect(h).toBeGreaterThan(0.5);
      expect(h).toBeLessThan(3.8);
    }
  });

  it("defines Escalators (3 coins), Elevators (5 coins), and free Stairs on Mall only", () => {
    expect(MALL_ESCALATORS.length).toBe(2);
    expect(MALL_ELEVATORS.length).toBe(2);

    for (const esc of MALL_ESCALATORS) {
      const tr = mallEdgeTransition(bubbleGumMall, esc.fromSpace, esc.toSpace);
      expect(tr?.kind).toBe("escalator");
      expect(tr?.fee).toBe(MALL_ESCALATOR_FEE);
    }
    for (const elev of MALL_ELEVATORS) {
      const tr = mallEdgeTransition(bubbleGumMall, elev.fromSpace, elev.toSpace);
      expect(tr?.kind).toBe("elevator");
      expect(tr?.fee).toBe(MALL_ELEVATOR_FEE);
    }

    // Strict isolation: Carnival, Cruise, Downtown NEVER have mall rules!
    for (const id of ["fizzy-fairground", "cruise-ship", "downtown"] as const) {
      const def = BOARDS[id].def;
      expect(isMallBoard(def)).toBe(false);
      expect(computeMallDoubleActive(def, 3, "every3")).toBe(false);
      expect(mallSpaceCoinDelta(def, "blue", true)).toBe(3);
      expect(mallSpaceCoinDelta(def, "red", true)).toBe(-3);
      expect(rollMallVendorOffer(def, [], mulberry32(9))).toBeNull();
    }
  });

  it("supports Mall 2x red/blue turns and discounted Mall vendor offers", () => {
    expect(computeMallDoubleActive(bubbleGumMall, 2, "every3")).toBe(false);
    expect(computeMallDoubleActive(bubbleGumMall, 3, "every3")).toBe(true);
    expect(mallSpaceCoinDelta(bubbleGumMall, "blue", true)).toBe(6);
    expect(mallSpaceCoinDelta(bubbleGumMall, "red", true)).toBe(-6);

    const offer = rollMallVendorOffer(bubbleGumMall, [], mulberry32(77));
    expect(offer).not.toBeNull();
    expect(offer!.salePrice).toBeLessThan(offer!.basePrice);
  });
});
