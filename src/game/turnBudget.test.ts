import { describe, it, expect } from "vitest";
import { MOMENTS, type MomentName, type Recipe } from "@ssp/shared/kit/feel/moments";

/** Hit-stop a recipe asks for, in ms (0 when it has none). */
const stop = (n: MomentName): number => (MOMENTS[n] as Recipe).hitstop ?? 0;

describe("turn time budget (W1 exit gate: a turn within +0.5 s)", () => {
  it("a blue-space turn spends ≤ 250 ms of hit-stop", () => {
    const turn: MomentName[] = ["dice.hit", "dice.land", ...Array<MomentName>(10).fill("hop"), "land.blue", "coin.gain"];
    const total = turn.reduce((s, n) => s + stop(n), 0);
    // The other half of the 0.5 s budget belongs to acting (anticipation, landings).
    expect(total).toBeLessThanOrEqual(250);
  });

  it("star.get hit-stop sits inside the 5 s celebration", () => {
    // A guard, not a budget: the ceremony's 5 s hold is Joey's lock.
    expect(stop("star.get")).toBeGreaterThan(0);
    expect(stop("star.get")).toBeLessThan(5000);
  });
});
