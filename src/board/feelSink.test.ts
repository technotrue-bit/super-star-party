import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import { createBoardFeelSink, type BoardFeelDeps } from "./feelSink";
import type { ReactBeat } from "@ssp/shared/kit/acting/reactions";
import type { audio } from "../audio/audioEngine";

interface Calls {
  sfx: Array<[string, Record<string, number>]>;
  sparkle: Array<[THREE.Vector3, number, string]>;
  confetti: Array<[THREE.Vector3, number]>;
  burst: Array<[THREE.Vector3, string, number]>;
  flash: Array<[string, number, number]>;
  impact: number;
  act: Array<[number, ReactBeat, number, number]>;
  duck: number;
}

function fakeDeps(): { deps: BoardFeelDeps; calls: Calls; walker: THREE.Vector3; seat2: THREE.Vector3 } {
  const calls: Calls = { sfx: [], sparkle: [], confetti: [], burst: [], flash: [], impact: 0, act: [], duck: 0 };
  const walker = new THREE.Vector3(1, 0, 1);
  const seat2 = new THREE.Vector3(5, 0, 5);
  const fakeAudio = {
    sfx: { play: (name: string, o: Record<string, number>) => calls.sfx.push([name, o]) },
    music: { duck: () => calls.duck++ },
  } as unknown as typeof audio;
  const deps: BoardFeelDeps = {
    audio: fakeAudio,
    seatPos: (seat) => (seat === 2 ? seat2 : walker),
    flash: (c, ms, s) => calls.flash.push([c, ms, s]),
    sparkle: (p, n, c) => calls.sparkle.push([p, n, c]),
    confetti: (p, n) => calls.confetti.push([p, n]),
    burst: (p, k, n) => calls.burst.push([p, k, n]),
    impactFrame: () => calls.impact++,
    // Seat 1 walks and leads; seat 3 is mid-animation; 0 and 2 stand idle.
    cast: () => ({
      walker: 1,
      stars: [0, 2, 1, 1],
      coins: [5, 9, 5, 5],
      key: () => "pip",
      current: (seat) => (seat === 3 ? "cheer" : "idle"),
    }),
    act: (seat, beat, size, actor) => calls.act.push([seat, beat, size, actor]),
  };
  return { deps, calls, walker, seat2 };
}

describe("board feel sink", () => {
  let f: ReturnType<typeof fakeDeps>;
  beforeEach(() => {
    f = fakeDeps();
  });

  it("each preset reaches its emitter", () => {
    const sink = createBoardFeelSink(f.deps);
    const at = new THREE.Vector3(9, 0, 9);
    sink.particles("sparkle", 8, { at });
    sink.particles("spark", 6, { seat: 2 });
    sink.particles("confetti", 40, {});
    sink.particles("coins", 8, { at });
    sink.particles("puff", 6, { at });
    sink.particles("dust", 2, {});

    expect(f.calls.sparkle).toHaveLength(1);
    expect(f.calls.sparkle[0][0]).toBe(at);
    expect(f.calls.sparkle[0][1]).toBe(8);
    expect(f.calls.sparkle[0][2]).toMatch(/^#/);
    // spark: the landing's 3D sparks (see the Task 4 ruling), at the seat when there is no `at`
    expect(f.calls.burst[0]).toEqual([f.seat2, "spark", 6]);
    // a moment with no `at` and no seat lands on the walker
    expect(f.calls.confetti).toEqual([[f.walker, 40]]);
    expect(f.calls.burst[1]).toEqual([at, "coin", 8]);
    expect(f.calls.burst[2]).toEqual([at, "puff", 6]);
    // dust is a half-size puff
    expect(f.calls.burst[3]).toEqual([f.walker, "puff", 1]);
  });

  it("sfx carries pan and pitch to audio.sfx.play", () => {
    const sink = createBoardFeelSink(f.deps);
    sink.sfx("coin.gain", { volume: 0.7, pitch: 3.5, pan: -0.4 });
    expect(f.calls.sfx).toEqual([["coin.gain", { volume: 0.7, pitch: 3.5, pan: -0.4 }]]);
  });

  it("flash, impact frame and duck reach their deps", () => {
    const sink = createBoardFeelSink(f.deps);
    sink.flash("#ffd84a", 120, 0.5);
    sink.impactFrame();
    sink.music("duck");
    expect(f.calls.flash).toEqual([["#ffd84a", 120, 0.5]]);
    expect(f.calls.impact).toBe(1);
    expect(f.calls.duck).toBe(1);
  });

  it("react plays the reactions table on idle onlookers, never the walker", () => {
    const sink = createBoardFeelSink(f.deps);
    // The walker (seat 1, now leading) buys a star: rivals groan. The walker's own
    // cheer belongs to the turn loop; seat 3 is busy and is left alone.
    sink.react("star.get", undefined);
    expect(f.calls.act).toEqual([
      [0, "sad", 1, 1],
      [2, "sad", 1, 1],
    ]);
  });
});
