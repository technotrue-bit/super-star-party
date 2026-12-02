// @vitest-environment happy-dom
/**
 * Parity goldens: today's 15 minigames, headless, seed 7, autoplay CPUs.
 * Compares against tools/golden/mg-<id>-seed7.json. Record (reviewed!) with
 *   SSP_PARITY_RECORD=1 npx vitest run tools/parity
 * Every engine-split port PR must pass this unchanged.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { LIVE_MINIGAMES } from "./games";
import "./canvasStub";

// The real src/core/debug.ts imports src/main.ts (boots the renderer). Games only read isAutoplay().
vi.mock("../../src/core/debug", () => ({ isAutoplay: () => true }));
// src/main.ts boots the whole game (WebGL renderer, analytics) on import. Anything that reaches it
// (framework.ts registers every module, control_lab imports the minigame screen) gets an empty world.
// framework.ts eagerly imports every game module on load (registerAllMinigames, the coupling S3 removes).
// Under resetModules that races the game under test through the framework <-> game import cycle, so the
// list is empty here and the harness imports the one game directly. Games only call registerMinigame at load.
vi.mock("../../src/minigames/index", () => ({ MINIGAME_MODULES: [] }));
vi.mock("../../src/main", () => ({ world: { renderer: null, scene: null, camera: null } }));

// Repo-root relative (happy-dom rewrites import.meta.url, so it is not used here). vitest runs from the root.
const goldenPath = (id: string) => resolve(process.cwd(), "tools/golden", `mg-${id}-seed7.json`);
const RECORD = process.env.SSP_PARITY_RECORD === "1";
const ONLY = process.env.SSP_PARITY_ONLY?.split(",").filter(Boolean);

const srcOnly = (b: Record<string, number>) => Object.fromEntries(Object.entries(b).filter(([f]) => f.startsWith("src/")));

describe("minigame parity goldens (seed 7, headless, autoplay)", () => {
  for (const id of LIVE_MINIGAMES) {
    if (ONLY && !ONLY.includes(id)) continue;
    it(`${id} replays its golden`, async () => {
      vi.resetModules();
      (await import("./canvasStub")).installCanvasStub();
      const { runGolden } = await import("./harness");
      const framework = await import("../../src/minigames/framework");
      const { createCharacter } = await import("@ssp/shared/characters/characterFactory");
      const { settings } = await import("../../src/config/settings");
      const contact = await import("../../src/physics/contact");
      const got = await runGolden(id, { framework, createCharacter, contact, defaultTimeLimit: settings.minigameTimeLimit });
      const path = goldenPath(id);
      if (RECORD) {
        writeFileSync(path, JSON.stringify(got, null, 2) + "\n");
        return;
      }
      expect(existsSync(path), `missing golden ${path}; record with SSP_PARITY_RECORD=1`).toBe(true);
      const want = JSON.parse(readFileSync(path, "utf8"));
      expect(got.result).toEqual(want.result);
      expect(got.events).toEqual(want.events);
      // Ambient-call audit: repo files only. Dependency counts (three's uuids, happy-dom timers) move with upgrades.
      const own = (a: typeof got.audit) => ({
        ...a,
        mathRandom: srcOnly(a.mathRandom),
        perfNow: srcOnly(a.perfNow),
        dateNow: srcOnly(a.dateNow),
      });
      expect(own(got.audit)).toEqual(own(want.audit));
      expect(got.rapier).toBe(want.rapier);
      // Per-sample compare last: the first diverging tick is the useful message.
      for (let i = 0; i < Math.max(got.samples.length, want.samples.length); i++) {
        expect(got.samples[i], `${id}: first divergence at sample ${i} (tick ${want.samples[i]?.tick})`).toEqual(want.samples[i]);
      }
    }, 120_000);
  }
});
