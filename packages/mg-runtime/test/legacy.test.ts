import { describe, expect, it } from "vitest";
import { FIXED_DT, validateUp, type MgStart, type MgUp } from "@ssp/contract";
import start from "../../contract/fixtures/start-ok.json";
import { COUNTDOWN_TICKS, createMgRuntime, wrapLegacy, type IsoMinigame, type LegacyView } from "../src/index";

const FRAME_MS = 1000 / 60 + 1e-9;

function fakeView() {
  const calls: string[] = [];
  const chars = [0, 1, 2, 3].map((i) => {
    const group = { position: { x: i, y: 0, z: 5.4 }, rotation: { y: 0 } };
    let t = 0;
    return { group, kind: "pip", anim: {}, setFacing() {}, update: (dt: number) => (t += dt), dispose() {}, get t() { return t; } };
  });
  const view: LegacyView = {
    scene: {} as LegacyView["scene"],
    camera: {} as LegacyView["camera"],
    probe: { inputs: [] },
    buildArena: () => (calls.push("arena"), chars as never),
    hud: () => ({ score: (id, v) => calls.push(`hud:${id}=${v}`), tag() {}, timer() {}, unit() {} }),
    announce: (t) => calls.push(`announce:${t}`),
    countdown: (b) => calls.push(`count:${b}`),
    beginPlay: (_mg, seat) => calls.push(`play:${seat}`),
    teardown: () => calls.push("teardown"),
  };
  return { view, calls, chars };
}

/** A tiny game in today's shape: logs holds, scores, ends 1 s into play. */
function labGame(): IsoMinigame {
  let t = 0;
  let ctx: Parameters<IsoMinigame["setup"]>[0] | null = null;
  return {
    id: "lab",
    name: "Lab",
    genre: "memory",
    howTo: "test",
    goal: "test",
    tap: null,
    steer: false,
    pad: "hold",
    rules: { format: "ffa", length: "1 s", win: "-", touch: [], keys: [] },
    setup(c) {
      ctx = c;
      c.input.hold = (down, held) => c.probe.inputs.push(`hold:${down ? 1 : 0}:${held.toFixed(2)}`);
    },
    update(dt) {
      t += dt;
      if (Math.abs(t - 0.5) < dt / 2) ctx!.hud.score(2, 7);
      if (t >= 1 - 1e-9) ctx!.finish([2, 0, 1, 3]);
    },
    teardown() {},
  };
}

function setup() {
  const out: MgUp[] = [];
  const { view, calls, chars } = fakeView();
  const rt = createMgRuntime({ post: (m) => out.push(m), games: { lab: () => wrapLegacy("lab", labGame, view).game } });
  const s = { ...(start as MgStart), minigameId: "lab", timeLimitSec: 10 } as MgStart;
  return { rt, out, s, calls, chars, view, of: (t: MgUp["type"]) => out.filter((m) => m.type === t) };
}

describe("legacy-shape games on the runtime (S3)", () => {
  it("runs 3-2-1-GO on ticks, then play, then one valid result", () => {
    const { rt, out, s, calls, of, chars } = setup();
    rt.receive(s);
    expect(calls.slice(0, 1)).toEqual(["arena"]);
    for (let i = 0; i < COUNTDOWN_TICKS + 70; i++) rt.frame(FRAME_MS);
    expect(calls.filter((c) => c.startsWith("count:"))).toEqual(["count:0", "count:1", "count:2", "count:3"]);
    expect(calls).toContain("play:0");
    const sfx = of("sfx").map((m) => (m as { name: string }).name);
    expect(sfx).toEqual(["minigame.count", "minigame.count", "minigame.count", "minigame.go"]);
    expect(of("music")).toEqual([{ type: "music", theme: "minigame_b", intensity: 1 }]);
    const r = of("result")[0] as Extract<MgUp, { type: "result" }>;
    expect(r.ranking).toEqual([2, 0, 1, 3]);
    expect(r.endTick).toBe(COUNTDOWN_TICKS + 60);
    expect(r.scores).toEqual({ 2: 7 });
    expect(calls).toContain("hud:2=7");
    expect(calls[calls.length - 1]).toBe("teardown");
    expect(chars[0].t).toBeCloseTo(r.endTick * FIXED_DT, 6);
    for (const m of out) expect(validateUp(m)).toMatchObject({ ok: true });
  });

  it("drops presses before GO and delivers later ones at the next tick", () => {
    const { rt, s, view } = setup();
    rt.receive(s);
    for (let i = 0; i < 10; i++) rt.frame(FRAME_MS);
    rt.localInput(0, { k: "hold", down: true, heldSec: 0 });
    rt.frame(FRAME_MS);
    expect(view.probe.inputs).toEqual([]);
    for (let i = 0; i < COUNTDOWN_TICKS; i++) rt.frame(FRAME_MS);
    rt.localInput(0, { k: "hold", down: true, heldSec: 0 });
    rt.localInput(0, { k: "hold", down: false, heldSec: 0.8 });
    rt.localInput(1, { k: "hold", down: true, heldSec: 0 }); // a CPU seat: never applied
    rt.frame(FRAME_MS);
    expect(view.probe.inputs).toEqual(["hold:1:0.00", "hold:0:0.80"]);
  });

  it("the time limit counts the countdown too (board safety net counts play only)", () => {
    const out: MgUp[] = [];
    const { view } = fakeView();
    const never = (): IsoMinigame => ({ ...labGame(), update() {} });
    const rt = createMgRuntime({ post: (m) => out.push(m), games: { lab: () => wrapLegacy("lab", never, view).game } });
    rt.receive({ ...(start as MgStart), minigameId: "lab", timeLimitSec: COUNTDOWN_TICKS * FIXED_DT + 1 });
    for (let i = 0; i < COUNTDOWN_TICKS + 80; i++) rt.frame(FRAME_MS);
    const r = out.find((m) => m.type === "result") as Extract<MgUp, { type: "result" }>;
    expect(r.forced).toBe(true);
    expect(r.endTick).toBe(COUNTDOWN_TICKS + 61);
  });
});
