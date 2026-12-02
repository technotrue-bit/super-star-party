import { describe, expect, it } from "vitest";
import { countingRng, mulberry32, roundSeed } from "../src/rng";

describe("rng", () => {
  it("mulberry32 matches the game's stream (values from src/core/rng.ts, seed 7)", () => {
    const r = mulberry32(7);
    expect([r(), r(), r()]).toEqual([0.011704753153026104, 0.06195825757458806, 0.97690763277933]);
  });
  it("roundSeed is today's minigameDie mix", () => {
    expect(roundSeed(7, 1, 0)).toBe(((Math.imul(7, 0x9e3779b1) ^ Math.imul(1, 0x85ebca6b)) >>> 0) || 1);
    expect(roundSeed(7, 1, 2)).not.toBe(roundSeed(7, 1, 0));
  });
  it("counts draws", () => {
    const c = countingRng(1);
    c.next();
    c.next();
    expect(c.draws).toBe(2);
  });
});
