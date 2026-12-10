// @vitest-environment happy-dom
/**
 * Cake Dash on the kits (W1 Task 8): seed 7, headless, autoplay. Its beats
 * are feel moments with a sound and a picture, and the match is the same one
 * the golden recorded (result, Rapier, and every sample's sim hash).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import "./canvasStub";

vi.mock("../../src/core/debug", () => ({ isAutoplay: () => true }));
vi.mock("../../src/minigames/index", () => ({ MINIGAME_MODULES: [] }));
vi.mock("../../src/main", () => ({ world: { renderer: null, scene: null, camera: null } }));

describe("cake dash on the feel kit (seed 7, headless, autoplay)", () => {
  it("fires mg moments with sound and picture, and plays the golden's match", async () => {
    vi.resetModules();
    (await import("./canvasStub")).installCanvasStub();
    const { runGolden } = await import("./harness");
    const framework = await import("../../src/minigames/framework");
    const { createCharacter } = await import("@ssp/shared/characters/characterFactory");
    const { settings } = await import("../../src/config/settings");
    const contact = await import("../../src/physics/contact");
    const { recentMoments } = await import("@ssp/shared/kit/feel/feel");
    const { PICTURE_CHANNELS } = await import("@ssp/shared/kit/feel/moments");

    const got = await runGolden("cake_dash", { framework, createCharacter, contact, defaultTimeLimit: settings.minigameTimeLimit });

    const mg = recentMoments().filter((m) => m.name.startsWith("mg."));
    expect(mg.length).toBeGreaterThan(0);
    const names = new Set(mg.map((m) => m.name));
    expect(names.has("mg.jump")).toBe(true);
    expect(names.has("mg.land")).toBe(true);
    const picture: readonly string[] = PICTURE_CHANNELS;
    for (const m of mg) {
      expect(m.channels, m.name).toContain("sfx");
      expect(m.channels.some((c) => picture.includes(c)), `${m.name} has a picture channel`).toBe(true);
    }

    const want = JSON.parse(readFileSync(resolve(process.cwd(), "tools/golden/mg-cake_dash-seed7.json"), "utf8"));
    expect(got.result).toEqual(want.result);
    expect(got.rapier).toBe(want.rapier);
    expect(got.samples.map((s) => s.sim)).toEqual(want.samples.map((s: { sim: string }) => s.sim));
  }, 120_000);

  it("the kit jump buffer fires on exactly the steps the old 0.15 s countdown did", async () => {
    vi.resetModules();
    (await import("./canvasStub")).installCanvasStub();
    const { JUMP_BUFFER_MS } = await import("../../src/minigames/cake_dash/index");
    const { createInputBuffer } = await import("@ssp/shared/kit/input/buffer");
    const dt = 1 / 60;
    // The old countdown: set 0.15 on a mid-air press, minus dt per airborne step
    // (clamped), then on the first grounded step minus dt again and jump if > 0.
    const oldFires = (airSteps: number): boolean => {
      let b = 0.15;
      for (let i = 0; i < airSteps; i++) b = Math.max(0, b - dt);
      if (!(b > 0)) return false;
      b -= dt;
      return b > 0;
    };
    const raceT = [0];
    for (let i = 1; i < 6000; i++) raceT.push(raceT[i - 1] + dt); // summed like S.raceT
    let mismatches = 0;
    let fired = 0;
    for (let k = 0; k < 5900; k++) {
      for (let n = 1; n <= 12; n++) {
        const buf = createInputBuffer();
        buf.press("jump", raceT[k] * 1000);
        const now = buf.consume("jump", raceT[k + n + 1] * 1000, JUMP_BUFFER_MS);
        if (now) fired++;
        if (now !== oldFires(n)) mismatches++;
      }
    }
    expect(fired).toBeGreaterThan(0);
    expect(mismatches).toBe(0);
  });
});
