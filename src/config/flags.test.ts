import { describe, expect, it } from "vitest";
import { allFlags, drawOn, flagOn, flagRaw, type FlagEnv } from "./flags";

const store = (map: Record<string, string>): FlagEnv["storage"] => ({ getItem: (k: string) => map[k] ?? null });
const env = (search: string, map: Record<string, string> = {}): FlagEnv => ({ search, storage: store(map) });

describe("flags registry", () => {
  it("url beats storage beats default", () => {
    expect(flagOn("feel", env("?feel=0", { "ssp.flag.feel": "1" }))).toBe(false);
    expect(flagOn("feel", env("?feel=1", { "ssp.flag.feel": "0" }))).toBe(true);
    expect(flagOn("feel", env("", { "ssp.flag.feel": "0" }))).toBe(false);
    expect(flagOn("feel", { search: "", storage: null })).toBe(true);
  });

  it("lively keeps ?lively=0", () => {
    expect(flagOn("lively", env("?lively=0"))).toBe(false);
    expect(flagOn("lively", env(""))).toBe(true);
    expect(flagOn("lively", env("?lively=1"))).toBe(true);
  });

  it("fx falls back to ssp.effectsQuality", () => {
    expect(flagRaw("fx", env("", { "ssp.effectsQuality": "off" }))).toBe("off");
    expect(flagRaw("fx", env("?fx=high", { "ssp.effectsQuality": "off" }))).toBe("high");
    expect(flagRaw("fx", env("?fx=ultra"))).toBe(null);
  });

  it("intro is tri-state", () => {
    expect(flagRaw("intro", env("?intro=1"))).toBe("1");
    expect(flagRaw("intro", env("?intro=0"))).toBe("0");
    expect(flagRaw("intro", env(""))).toBe(null);
    // URL only: a stored value never forces the flyover.
    expect(flagRaw("intro", env("", { "ssp.flag.intro": "1" }))).toBe(null);
  });

  it("draw is a URL-only kill switch for drawing frames (state-only probes)", () => {
    expect(drawOn(env(""))).toBe(true);
    expect(drawOn(env("?draw=1"))).toBe(true);
    expect(drawOn(env("?draw=0"))).toBe(false);
    expect(flagRaw("draw", env("?draw=0"))).toBe("0");
    // URL only: a stored value never blanks a player's screen.
    expect(drawOn(env("", { "ssp.flag.draw": "0" }))).toBe(true);
    expect(drawOn(env("?draw=no"))).toBe(true);
  });

  it("bad values are ignored", () => {
    expect(flagOn("feel", env("?feel=maybe", { "ssp.flag.feel": "yes" }))).toBe(true);
    expect(flagRaw("feel", env("?feel=maybe"))).toBe(null);
  });

  it("throwing storage is no storage", () => {
    const bad: FlagEnv = {
      search: "",
      storage: {
        getItem: () => {
          throw new Error("private mode");
        },
      },
    };
    expect(() => flagOn("reverb", bad)).not.toThrow();
    expect(flagOn("reverb", bad)).toBe(true);
    expect(flagRaw("fx", bad)).toBe(null);
  });

  it("allFlags lists every flag", () => {
    const all = allFlags(env("?shake=0&fx=low"));
    expect(Object.keys(all).sort()).toEqual(
      ["aimAssist", "audioMix", "draw", "feel", "fx", "gamepad", "haptics", "hitstop", "intro", "lively", "reverb", "shake", "voiceLimit"].sort()
    );
    expect(all.shake).toBe(false);
    expect(all.fx).toBe("low");
    expect(all.feel).toBe(true);
  });
});
