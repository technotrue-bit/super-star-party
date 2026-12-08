import { describe, it, expect } from "vitest";
import { BOARDS, boardIds } from "../board/registry";
import { mulberry32 } from "../core/rng";
import {
  effectiveSpaceType,
  fixedBalloonSpaces,
  isFinalTurns,
  isForbiddenWanderingSpot,
  pickWanderingBalloonStart,
  playersAtSpace,
  stepWanderingBalloon,
} from "./wanderingBalloon";

describe("Wandering Minigame Balloon & Final-Turns Swap", () => {
  it("detects final 5 turns cleanly", () => {
    expect(isFinalTurns(1, 10)).toBe(false);
    expect(isFinalTurns(5, 10)).toBe(false);
    expect(isFinalTurns(6, 10)).toBe(true);
    expect(isFinalTurns(10, 10)).toBe(true);
  });

  it("swaps fixed minigame_balloon spaces to blue at runtime without mutating static BoardDef", () => {
    const cruise = BOARDS["cruise-ship"].def;
    const fixed = fixedBalloonSpaces(cruise);
    expect(fixed.length).toBeGreaterThan(0);

    for (const idx of fixed) {
      expect(effectiveSpaceType(cruise, idx, false)).toBe("minigame_balloon");
      expect(effectiveSpaceType(cruise, idx, true)).toBe("blue");
      // Static BoardDef remains untouched!
      expect(cruise.spaces[idx].type).toBe("minigame_balloon");
    }
  });

  it("places and steps the wandering balloon legally across all 4 boards", () => {
    for (const id of boardIds()) {
      const def = BOARDS[id].def;
      const draw = mulberry32(12345);
      const starPos = (def.startIndex + 5) % def.spaces.length;

      const startPos = pickWanderingBalloonStart(def, starPos, draw);
      expect(isForbiddenWanderingSpot(def, startPos, starPos, false, true)).toBe(false);

      let cur = startPos;
      for (let step = 0; step < 20; step++) {
        const swapped = step >= 10;
        const next = stepWanderingBalloon(def, cur, starPos, swapped, draw);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(def.spaces.length);
        expect(next).not.toBe(cur);
        expect(isForbiddenWanderingSpot(def, next, starPos, swapped, false)).toBe(false);
        cur = next;
      }
    }
  });

  it("identifies all active players colliding with the balloon space", () => {
    const players = [
      { id: 0, active: true, space: 12 },
      { id: 1, active: true, space: 4 },
      { id: 2, active: true, space: 12 },
      { id: 3, active: false, space: 12 },
    ];
    expect(playersAtSpace(players, 12)).toEqual([0, 2]);
    expect(playersAtSpace(players, 9)).toEqual([]);
  });
});
