import { afterEach, describe, expect, it } from "vitest";
import { REVERB, impulseSamples, sendFor, setReverbTheme, themeOf } from "./reverb";
import { mulberry32 } from "@ssp/contract/rng";

const rms = (a: Float32Array, from: number, to: number): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
};

afterEach(() => setReverbTheme("fair"));

describe("reverb", () => {
  it("impulse length is seconds × rate", () => {
    const [l, r] = impulseSamples("ship", 48000, mulberry32(1));
    expect(l.length).toBe(Math.round(REVERB.ship.seconds * 48000));
    expect(r.length).toBe(l.length);
    expect(REVERB.fair).toEqual({ seconds: 0.9, decay: 3.2, wet: 0.1 });
    expect(REVERB.atrium).toEqual({ seconds: 2.4, decay: 2.0, wet: 0.18 });
  });

  it("impulse decays", () => {
    for (const t of ["fair", "ship", "atrium"] as const) {
      const [l] = impulseSamples(t, 44100, mulberry32(7));
      const n = l.length;
      expect(rms(l, Math.floor(n * 0.9), n), t).toBeLessThan(0.2 * rms(l, 0, Math.floor(n * 0.1)));
    }
  });

  it("ui sends nothing", () => {
    setReverbTheme("ship");
    expect(sendFor("ui.click")).toBe(0);
    expect(sendFor("pop")).toBeCloseTo(REVERB.ship.wet);
    expect(sendFor("crowd.cheer")).toBeCloseTo(0.2 * REVERB.ship.wet);
  });

  it("dry theme is silent", () => {
    setReverbTheme("dry");
    expect(sendFor("pop")).toBe(0);
    expect(sendFor("crowd.cheer")).toBe(0);
    const [l, r] = impulseSamples("dry", 48000, mulberry32(1));
    expect(l.length + r.length).toBe(0);
  });

  it("each board picks its room", () => {
    expect(themeOf({ theme: "carnival" })).toBe("fair");
    expect(themeOf({ theme: "cruise" })).toBe("ship");
    expect(themeOf({ theme: "mall" })).toBe("atrium");
    expect(themeOf({ theme: "downtown" })).toBe("fair");
  });
});
