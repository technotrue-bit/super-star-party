/**
 * Engine split S3: numbers the board and the isolated runtime must agree on.
 * Lives in tools/ because it reads both sides (the board never imports the
 * runtime in shipped code: check-boundaries E3).
 */
import { describe, expect, it } from "vitest";
import { settings } from "../src/config/settings";
import { COUNTDOWN_SEC, COUNTDOWN_TICKS, musicThemeFor } from "../packages/mg-runtime/src/legacy";
import { FIXED_DT } from "@ssp/contract";

describe("isolated minigame runtime matches the in-page screen", () => {
  it("uses the same 3-2-1-GO length", () => {
    expect(COUNTDOWN_SEC).toBe(settings.minigameCountdown);
    expect(COUNTDOWN_TICKS).toBe(Math.round(settings.minigameCountdown / FIXED_DT));
    expect(COUNTDOWN_TICKS % 4).toBe(0);
  });
  it("picks music by genre like minigameScreen._beginPlay", () => {
    expect(musicThemeFor("timing")).toBe("minigame_a");
    expect(musicThemeFor("memory")).toBe("minigame_b");
    expect(musicThemeFor(undefined)).toBe("minigame_a");
  });
});
