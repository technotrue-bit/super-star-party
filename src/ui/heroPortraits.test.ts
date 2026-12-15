import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { roster } from "@ssp/shared/characters/roster";
import { heroPortraitUrl } from "./avatar";

describe("hero portraits", () => {
  it("has a ready-made face picture for every hero (run tools/capture-hero-portraits.mjs)", () => {
    const missing = roster
      .map((r) => r.key)
      .filter((key) => !existsSync(join(process.cwd(), "public", "portraits", `${key}.png`)));
    expect(missing).toEqual([]);
  });

  it("serves each face from the portraits folder", () => {
    for (const r of roster) expect(heroPortraitUrl(r.key)).toMatch(new RegExp(`portraits/${r.key}\\.png$`));
  });
});
