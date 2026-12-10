import { describe, expect, it } from "vitest";
import { IMPACT_FRAME_BEATS, MOMENTS, PICTURE_CHANNELS, channelsOf, type Recipe, type SfxSpec } from "./moments";

/** src/audio/sfx/sounds.ts `SFX` keys (the kit can't import src/, so the list lives here). */
const SFX_NAMES = [
  "ui.click", "ui.back", "dice.roll", "dice.land", "coin.gain", "coin.lose", "star.get",
  "jump", "hop", "land", "land.blue", "land.red", "land.green", "sad", "cheer", "boing",
  "whoosh", "pop", "hug", "balloon.gasp", "fanfare.win", "fanfare.lose", "minigame.go",
  "minigame.count", "grumpus.laugh", "happening.magic", "shop.buy", "whistle",
  "crowd.cheer", "crowd.aah", "crowd.ooh",
];

const recipes = Object.entries(MOMENTS) as [string, Recipe][];
const sfxOf = (r: Recipe): readonly SfxSpec[] => (r.sfx === undefined ? [] : Array.isArray(r.sfx) ? r.sfx : [r.sfx as SfxSpec]);

describe("moments table", () => {
  it("every recipe has sound and picture", () => {
    expect(recipes.length).toBeGreaterThan(10);
    for (const [name, r] of recipes) {
      const ch = channelsOf(r);
      expect(ch, name).toContain("sfx");
      expect(ch.some((c) => (PICTURE_CHANNELS as readonly string[]).includes(c)), `${name} has a picture channel`).toBe(true);
    }
  });

  it("impact frames only on the biggest beats", () => {
    const withImpact = recipes.filter(([, r]) => r.impactFrame).map(([n]) => n);
    expect(withImpact.length).toBeGreaterThan(0);
    for (const n of withImpact) expect(IMPACT_FRAME_BEATS).toContain(n);
  });

  it("every sfx name exists", () => {
    for (const [name, r] of recipes) {
      const specs = sfxOf(r);
      expect(specs.length, name).toBeGreaterThan(0);
      for (const s of specs) expect(SFX_NAMES, `${name} → ${s.name}`).toContain(s.name);
    }
  });

  it("hit-stop and trauma stay in range", () => {
    for (const [name, r] of recipes) {
      if (r.hitstop !== undefined) expect(r.hitstop, name).toBeLessThanOrEqual(120);
      if (r.trauma !== undefined) expect(r.trauma, name).toBeLessThanOrEqual(1);
    }
  });
});
