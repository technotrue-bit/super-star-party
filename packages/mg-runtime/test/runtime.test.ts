import { describe, expect, it } from "vitest";
import { attemptSeed, FIXED_DT, HEARTBEAT_MS, MAX_STEPS_PER_FRAME, MG_CONTRACT_VERSION, validateUp, type MgStart, type MgUp } from "@ssp/contract";
import start from "../../contract/fixtures/start-ok.json";
import { createMgRuntime, createStubGame, type StubMode } from "../src/index";

const FRAME_MS = 1000 / 60;

function setup(mode: StubMode = "ok", over: Partial<MgStart> = {}, dev = false) {
  const out: MgUp[] = [];
  const rt = createMgRuntime({ post: (m) => out.push(m), games: { stub: () => createStubGame(mode, 120, 30) }, dev });
  const s = { ...(start as MgStart), minigameId: "stub", ...over } as MgStart;
  return { rt, out, s, of: (t: MgUp["type"]) => out.filter((m) => m.type === t) };
}

function runFrames(rt: ReturnType<typeof createMgRuntime>, n: number) {
  for (let i = 0; i < n; i++) rt.frame(FRAME_MS + 1e-9);
}

describe("mg-runtime stub", () => {
  it("says ready with the contract version before any start", () => {
    const { out } = setup();
    expect(out[0]).toEqual({ type: "ready", v: MG_CONTRACT_VERSION, id: "" });
  });

  it("runs a round to exactly one valid result; everything it sends passes the contract", () => {
    const { rt, out, s, of } = setup();
    rt.receive(s);
    expect(rt.state).toBe("running");
    runFrames(rt, 200);
    expect(rt.state).toBe("done");
    const results = of("result");
    expect(results).toHaveLength(1);
    const r = results[0] as Extract<MgUp, { type: "result" }>;
    expect(r.roundId).toBe(s.roundId);
    expect(r.endTick).toBe(120);
    expect([...r.ranking].sort()).toEqual([0, 1, 2, 3]);
    expect(r.simHash).toMatch(/^[0-9a-f]{8}$/);
    for (const m of out) expect(validateUp(m)).toMatchObject({ ok: true });
    expect(of("music")).toHaveLength(1);
    expect(of("sfx").length).toBeGreaterThanOrEqual(2);
  });

  it("is deterministic: same seed, same hash; attempt 2 seed gives a fresh layout", () => {
    const a = setup();
    const b = setup();
    a.rt.receive(a.s);
    b.rt.receive(b.s);
    runFrames(a.rt, 200);
    // Different frame pacing, same ticks.
    for (let i = 0; i < 100; i++) b.rt.frame(FRAME_MS * 2 + 1e-9);
    expect(a.rt.simHash).toBe(b.rt.simHash);
    const c = setup("ok", { attempt: 2, seed: attemptSeed(a.s.seed, 2) });
    c.rt.receive(c.s);
    runFrames(c.rt, 200);
    expect(c.rt.simHash).not.toBe(a.rt.simHash);
  });

  it("caps catch-up at MAX_STEPS_PER_FRAME", () => {
    const { rt, s } = setup();
    rt.receive(s);
    expect(rt.frame(10_000)).toBe(MAX_STEPS_PER_FRAME);
    expect(rt.tick).toBe(MAX_STEPS_PER_FRAME);
  });

  it("sends a heartbeat every HEARTBEAT_MS", () => {
    const { rt, s, of } = setup("never-finish", { timeLimitSec: 600 });
    rt.receive(s);
    runFrames(rt, Math.ceil((HEARTBEAT_MS * 4) / FRAME_MS));
    expect(of("hb").length).toBe(4);
  });

  it.each([
    ["crash-setup", "setup", undefined],
    ["crash-sim", "sim", 30],
  ] as const)("%s is reported as crash{%s}", (mode, phase, tick) => {
    const { rt, s, of } = setup(mode);
    rt.receive(s);
    runFrames(rt, 60);
    const crashes = of("crash");
    expect(crashes).toHaveLength(1);
    expect(crashes[0]).toMatchObject({ roundId: s.roundId, attempt: 1, phase });
    if (tick) expect((crashes[0] as { tick?: number }).tick).toBe(tick);
    expect(rt.state).toBe("crashed");
    expect(of("result")).toHaveLength(0);
  });

  it("an invalid result from the game becomes crash{contract}, never a result", () => {
    const { rt, s, of } = setup("bad-result");
    rt.receive(s);
    runFrames(rt, 200);
    expect(of("result")).toHaveLength(0);
    expect(of("crash")[0]).toMatchObject({ phase: "contract" });
  });

  it("a second finish is ignored (result once)", () => {
    const { rt, s, of } = setup("double-finish");
    rt.receive(s);
    runFrames(rt, 200);
    expect(of("result")).toHaveLength(1);
  });

  it("time-limit safety net ends the round with a forced result", () => {
    const { rt, s, of } = setup("never-finish", { timeLimitSec: 1 });
    rt.receive(s);
    runFrames(rt, 120);
    const r = of("result")[0] as Extract<MgUp, { type: "result" }>;
    expect(r.forced).toBe(true);
    expect(r.endTick).toBe(61);
  });

  it("version mismatch answers crash{contract} with 'version' and starts nothing", () => {
    const { rt, s, of } = setup();
    rt.receive({ ...s, v: MG_CONTRACT_VERSION + 1 });
    expect(rt.state).toBe("idle");
    expect(of("crash")[0]).toMatchObject({ phase: "contract", roundId: s.roundId });
    expect((of("crash")[0] as { message: string }).message).toMatch(/version/);
  });

  it("unknown minigame is a load crash", () => {
    const { rt, s, of } = setup("ok", { minigameId: "nope" });
    rt.receive(s);
    expect(of("crash")[0]).toMatchObject({ phase: "load" });
  });

  it("offline: local inputs apply on the next tick, only for local seats", () => {
    const a = setup();
    const b = setup();
    a.rt.receive(a.s);
    b.rt.receive(b.s);
    runFrames(a.rt, 10);
    runFrames(b.rt, 10);
    a.rt.localInput(0, { k: "pointer", x: 0.5, y: 0.5, down: true });
    a.rt.localInput(1, { k: "pointer", x: 0.5, y: 0.5, down: true }); // cpu seat: ignored
    b.rt.localInput(0, { k: "pointer", x: 0.5, y: 0.5, down: true });
    runFrames(a.rt, 200);
    runFrames(b.rt, 200);
    expect(a.rt.simHash).toBe(b.rt.simHash);
    const c = setup();
    c.rt.receive(c.s);
    runFrames(c.rt, 210);
    expect(c.rt.simHash).not.toBe(a.rt.simHash); // the input changed the sim
  });

  it("online: sends inputs up, steps only to the host's toTick, applies the host log; stale frames ignored", () => {
    const host = setup("ok", { online: true, practice: false });
    host.rt.receive(host.s);
    runFrames(host.rt, 30);
    expect(host.rt.tick).toBe(0); // gated until the host allows ticks
    host.rt.localInput(0, { k: "key", action: "confirm" });
    const up = host.of("input")[0] as Extract<MgUp, { type: "input" }>;
    expect(up).toMatchObject({ roundId: host.s.roundId, seat: 0, tick: host.s.inputDelayTicks });
    host.rt.receive({ type: "frame", roundId: "old:9", toTick: 500, inputs: [] }); // stale
    runFrames(host.rt, 5);
    expect(host.rt.tick).toBe(0);
    const log = { type: "frame", roundId: host.s.roundId, toTick: 40, inputs: [{ tick: up.tick, seat: 0, ev: up.ev }] };
    host.rt.receive(log);
    runFrames(host.rt, 100);
    expect(host.rt.tick).toBe(40);
    // A second peer fed the same log reaches the same hash.
    const peer = setup("ok", { online: true, practice: false });
    peer.rt.receive(peer.s);
    peer.rt.receive(log);
    runFrames(peer.rt, 100);
    expect(peer.rt.simHash).toBe(host.rt.simHash);
    expect(host.of("hash").length).toBeGreaterThan(0);
  });

  it("a malformed message about the live round is crash{contract}; unrelated garbage is ignored", () => {
    const { rt, s, of } = setup();
    rt.receive(s);
    rt.receive({ type: "frame", roundId: "other", toTick: -1, inputs: [] });
    expect(rt.state).toBe("running");
    rt.receive({ type: "frame", roundId: s.roundId, toTick: 5, inputs: [{ tick: 9, seat: 0, ev: { k: "key", action: "up" } }] });
    expect(rt.state).toBe("crashed");
    expect(of("crash")[0]).toMatchObject({ phase: "contract" });
  });

  it("abort stops silently", () => {
    const { rt, s, out } = setup();
    rt.receive(s);
    const n = out.length;
    rt.receive({ type: "abort", roundId: s.roundId });
    runFrames(rt, 200);
    expect(rt.state).toBe("aborted");
    expect(out.length).toBe(n);
  });

  it("testFlags only reach the game in dev builds", () => {
    const prod = setup("ok", { testFlags: { freezeCpu: true } }, false);
    prod.rt.receive(prod.s);
    expect(prod.rt.start?.testFlags).toBeUndefined();
    const dev = setup("ok", { testFlags: { freezeCpu: true } }, true);
    dev.rt.receive(dev.s);
    expect(dev.rt.start?.testFlags).toEqual({ freezeCpu: true });
  });

  it("FIXED_DT is 1/60", () => {
    expect(FIXED_DT).toBeCloseTo(1 / 60, 12);
  });
});
