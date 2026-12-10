import { describe, expect, it } from "vitest";
import { GameFeelDirector } from "../game/gameFeel";
import { frameGameDt } from "./frameDt";

describe("frameGameDt: one frame's game time", () => {
  it("keeps ?speed on a slow frame (the feel step clamps real time, not sped-up time)", () => {
    const feel = new GameFeelDirector();
    // A 0.05 s frame (settings.maxDelta) at ?speed=4 is 0.2 s of game time.
    expect(frameGameDt(0.05, 4, false, (d) => feel.step(d))).toBeCloseTo(0.2, 6);
  });

  it("a hit-stop still freezes the frame at any speed", () => {
    const feel = new GameFeelDirector();
    feel.triggerHitstop(0.1);
    expect(frameGameDt(1 / 60, 4, false, (d) => feel.step(d))).toBe(0);
  });

  it("?fixedstep=1 advances a 60 Hz tick times speed, skipping the feel step", () => {
    let called = 0;
    const step = (d: number) => {
      called += 1;
      return d;
    };
    expect(frameGameDt(0.2, 4, true, step)).toBeCloseTo(4 / 60, 9);
    expect(called).toBe(0);
  });
});
