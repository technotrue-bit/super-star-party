/**
 * What the runtime drives. S1 has no real game wired in: this is the minimal
 * sim-side shape the genre engines will implement (S3+), plus a stub game used
 * by tests and, later, by the board's crash probes (mg/stub.html).
 */
import type { MgFormat, MgInput, MgRng, MgSeat } from "@ssp/contract";

export interface MgGameContext {
  readonly seats: readonly MgSeat[];
  readonly format: MgFormat;
  readonly cpuSkill: number;
  readonly online: boolean;
  /** Gameplay randomness. The ONLY randomness a sim may use. */
  readonly rng: MgRng;
  /** Current sim tick (0 before the first step). */
  readonly tick: number;
  /** Score shown on the HUD for a seat; part of the sim hash. */
  score(seat: number, value: number | string): void;
  /** Seats best first; coinWinners for a team result. Once. */
  finish(ranking: number[], coinWinners?: number[]): void;
  sfx(name: string, opts?: { volume?: number; pitch?: number; rate?: number }): void;
  music(cue: { intensity?: number; theme?: string }): void;
}

export interface MgGame {
  readonly id: string;
  setup(ctx: MgGameContext): void;
  /** One input for a seat, delivered at the start of the tick it is stamped with. */
  input?(seat: number, ev: MgInput): void;
  /** One fixed step (FIXED_DT). */
  step(tick: number): void;
  /** Avatar poses for the generic sim hash, by seat. */
  poses?(): { x: number; y: number; z: number; yaw: number }[];
  /** Extra game state for the hash (card deck, tile grid). */
  hashState?(): string;
  teardown?(): void;
}

export type StubMode = "ok" | "crash-setup" | "crash-sim" | "bad-result" | "never-finish" | "double-finish";

/**
 * Stub game: each seat collects points from the rng each tick, pointer/key
 * inputs add a point to the inputting seat, and the round ends at `endTick`.
 * Modes reproduce the failure cases the board must survive.
 */
export function createStubGame(mode: StubMode = "ok", endTick = 120, crashTick = 30): MgGame {
  let ctx: MgGameContext | null = null;
  const pts = [0, 0, 0, 0];
  const pos = [0, 0, 0, 0];
  return {
    id: "stub",
    setup(c) {
      if (mode === "crash-setup") throw new Error("stub: crash in setup");
      ctx = c;
      pts.fill(0);
      pos.fill(0);
      c.music({ intensity: 0.5 });
    },
    input(seat, ev) {
      if (ev.k === "pointer" && ev.down) pts[seat] += 1;
      if (ev.k === "key" && ev.action === "confirm") pts[seat] += 1;
    },
    step(tick) {
      const c = ctx!;
      if (mode === "crash-sim" && tick === crashTick) throw new Error("stub: crash in sim");
      for (let s = 0; s < 4; s++) {
        if (c.rng() < 0.05) {
          pts[s] += 1;
          c.score(s, pts[s]);
        }
        pos[s] += c.rng() * 0.1;
      }
      if (tick % 60 === 0) c.sfx("pop");
      if (mode === "never-finish") return;
      if (tick >= endTick) {
        const ranking = [0, 1, 2, 3].sort((a, b) => pts[b] - pts[a] || a - b);
        if (mode === "bad-result") c.finish([0, 0, 1, 2]);
        else c.finish(ranking);
        if (mode === "double-finish") c.finish([3, 2, 1, 0]);
      }
    },
    poses: () => pos.map((x, i) => ({ x, y: 0, z: i, yaw: 0 })),
    hashState: () => pts.join(","),
  };
}
