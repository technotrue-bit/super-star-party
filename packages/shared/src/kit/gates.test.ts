import { afterEach, describe, expect, it } from "vitest";
import { kitGates, resetKitGates, setKitGates } from "./gates";

afterEach(() => resetKitGates());

describe("kit gates", () => {
  it("defaults are all on", () => {
    expect(kitGates()).toEqual({
      feel: true,
      shake: 1,
      hitstop: true,
      haptics: true,
      impactFrames: true,
      flashes: "on",
      particles: "full",
      reducedMotion: false,
      autoplay: false,
      gamepad: true,
      aimAssist: true,
    });
  });

  it("setKitGates merges and resetKitGates restores", () => {
    setKitGates({ shake: 0.5, autoplay: true });
    expect(kitGates().shake).toBe(0.5);
    expect(kitGates().autoplay).toBe(true);
    expect(kitGates().feel).toBe(true);
    resetKitGates();
    expect(kitGates().shake).toBe(1);
    expect(kitGates().autoplay).toBe(false);
  });
});
