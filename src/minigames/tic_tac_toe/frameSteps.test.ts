// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { mulberry32 } from "../../core/rng";
import type { MinigameContext } from "../framework";

// framework.ts registers every game module on load; this test needs only Tic-Tac-Toe.
vi.mock("../index", () => ({ MINIGAME_MODULES: [] }));
vi.mock("../../core/debug", () => ({ isAutoplay: () => true }));
vi.mock("../../main", () => ({ world: { renderer: null, scene: null, camera: null } }));

const { default: ticTacToe } = await import("./index");

/** Anything callable: a stand-in for the HUD and the character anims. */
const noop = (): unknown => new Proxy({}, { get: () => () => undefined });

/** Four CPU seats on `seed`, stepped by `frameDt(i)` until the game calls finish. */
function play(seed: number, frameDt: (i: number) => number) {
  let result: { ranking: number[]; winners: number[] | null } | null = null;
  const ctx = {
    players: [0, 1, 2, 3].map((id) => ({ id, kind: "pip", name: `P${id}`, color: "#fff", controller: "cpu" })),
    characters: [0, 1, 2, 3].map(() => ({ group: new THREE.Group(), setFacing: () => undefined, anim: noop() })),
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    rng: mulberry32(seed),
    time: 0,
    announce: () => undefined,
    playSfx: () => undefined,
    finish: (ranking: number[], winners?: number[]) => {
      result = { ranking: [...ranking], winners: winners ? [...winners] : null };
    },
    input: {},
    hud: noop(),
  } as unknown as MinigameContext;
  ticTacToe.setup(ctx);
  let t = 0;
  for (let i = 0; !result && t < 120; i++) {
    const dt = frameDt(i);
    t += dt;
    ticTacToe.update(dt);
  }
  ticTacToe.teardown();
  return result;
}

describe("Tic-Tac-Toe Showdown steps on game time", () => {
  it("plays the same match however game time is cut into frames", () => {
    // A slow runner hands the game uneven frames up to the 0.2 s clamp (0.05 s x speed 4).
    const lumpy = [0.2, 0.013, 0.05, 0.11, 0.2, 0.031, 0.017];
    for (let seed = 1; seed <= 12; seed++) {
      const smooth = play(seed, () => 1 / 60);
      const slow = play(seed, (i) => lumpy[i % lumpy.length]);
      expect(smooth, `seed ${seed}`).not.toBeNull();
      expect(slow, `seed ${seed}`).toEqual(smooth);
    }
  });
});
