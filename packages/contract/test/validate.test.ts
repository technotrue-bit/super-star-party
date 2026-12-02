import { describe, expect, it } from "vitest";
import start from "../fixtures/start-ok.json";
import transcript from "../fixtures/transcript-solo.json";
import { isCurrent, isPermutation, validateDown, validateInput, validateResult, validateStart, validateUp } from "../src/validate";
import { MG_CONTRACT_VERSION } from "../src/version";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe("validators", () => {
  it("accepts the fixture start and every fixture message", () => {
    expect(validateStart(start).ok).toBe(true);
    for (const m of transcript.down) {
      const msg = "$ref" in m ? start : m;
      expect(validateDown(msg)).toMatchObject({ ok: true });
    }
    for (const m of transcript.up) expect(validateUp(m)).toMatchObject({ ok: true });
  });

  it("rejects a version mismatch with a 'version' error (board shows Refresh)", () => {
    const s = clone(start);
    s.v = MG_CONTRACT_VERSION + 1;
    const r = validateStart(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/version/);
    expect(validateUp({ type: "ready", v: 0, id: "" }).ok).toBe(false);
  });

  it.each([
    ["three seats", (s: any) => s.seats.pop()],
    ["duplicate seat ids", (s: any) => (s.seats[1].id = 0)],
    ["NaN seed", (s: any) => (s.seed = NaN)],
    ["attempt 3", (s: any) => (s.attempt = 3)],
    ["bad control", (s: any) => (s.seats[0].control = "ghost")],
    ["online with practice", (s: any) => ((s.online = true), (s.practice = true))],
    ["oversize avatar", (s: any) => (s.seats[0].avatarPng = "data:image/png;base64," + "A".repeat(20000))],
    ["bad minigame id", (s: any) => (s.minigameId = "../evil")],
  ])("rejects a start with %s", (_name, mutate) => {
    const s = clone(start);
    mutate(s);
    expect(validateStart(s).ok).toBe(false);
  });

  it("result: ranking must be a permutation, coinWinners a subset, hash 8 hex", () => {
    const base = { type: "result", roundId: "3:0", attempt: 1, endTick: 10, ranking: [0, 1, 2, 3], simHash: "00000000" };
    expect(validateResult(base).ok).toBe(true);
    expect(validateResult({ ...base, ranking: [0, 1, 2, 2] }).ok).toBe(false);
    expect(validateResult({ ...base, ranking: [0, 1, 2] }).ok).toBe(false);
    expect(validateResult({ ...base, coinWinners: [0, 3] }).ok).toBe(true);
    expect(validateResult({ ...base, coinWinners: [0, 0] }).ok).toBe(false);
    expect(validateResult({ ...base, coinWinners: [7] }).ok).toBe(false);
    expect(validateResult({ ...base, coinWinners: [] }).ok).toBe(false);
    expect(validateResult({ ...base, simHash: "xyz" }).ok).toBe(false);
    expect(validateResult({ ...base, endTick: NaN }).ok).toBe(false);
    expect(isPermutation([3, 2, 1, 0], [0, 1, 2, 3])).toBe(true);
  });

  it("tick-stamped, seat-aware inputs", () => {
    const frame = {
      type: "frame",
      roundId: "3:0",
      toTick: 40,
      inputs: [
        { tick: 10, seat: 0, ev: { k: "pointer", x: 0.5, y: 0.5, down: true } },
        { tick: 12, seat: 2, ev: { k: "stick", x: 0.2, y: -1 } },
        { tick: 12, seat: 1, ev: { k: "takeover", control: "cpu" } },
      ],
    };
    expect(validateDown(frame).ok).toBe(true);
    expect(validateDown({ ...frame, inputs: [frame.inputs[1], frame.inputs[0]] }).ok).toBe(false); // out of order
    expect(validateDown({ ...frame, toTick: 11 }).ok).toBe(false); // input after toTick
    expect(validateDown({ ...frame, inputs: [{ tick: 1, seat: 4, ev: frame.inputs[0].ev }] }).ok).toBe(false);
    for (const ev of [
      { k: "drag", x: 0.1, y: 0.9 },
      { k: "key", action: "confirm" },
      { k: "hold", down: false, heldSec: 1.2 },
      { k: "swipe", dx: 0, dy: -1, power: 0.7 },
      { k: "button", which: "b", down: true },
      { k: "dial", deltaRad: -0.3 },
      { k: "draw", phase: "move", x: 0.3, y: 0.4 },
    ]) {
      expect(validateInput(ev).ok).toBe(true);
    }
    expect(validateInput({ k: "key", action: "jump" }).ok).toBe(false);
    expect(validateInput({ k: "pointer", x: NaN, y: 0, down: true }).ok).toBe(false);
    expect(validateInput({ k: "teleport" }).ok).toBe(false);
    expect(validateUp({ type: "input", roundId: "3:0", tick: 5, seat: 0, ev: { k: "key", action: "up" } }).ok).toBe(true);
  });

  it("heartbeat, audio and crash messages", () => {
    expect(validateUp({ type: "hb", tick: 1, fps: 59.8 }).ok).toBe(true);
    expect(validateUp({ type: "hb", tick: -1, fps: 60 }).ok).toBe(false);
    expect(validateUp({ type: "sfx", name: "pop", pitch: 2 }).ok).toBe(true);
    expect(validateUp({ type: "sfx", name: "" }).ok).toBe(false);
    expect(validateUp({ type: "music", intensity: 2 }).ok).toBe(false);
    expect(validateUp({ type: "crash", roundId: "3:0", attempt: 1, phase: "sim", message: "x", tick: 4 }).ok).toBe(true);
    expect(validateUp({ type: "crash", roundId: "3:0", attempt: 1, phase: "nope", message: "x" }).ok).toBe(false);
    expect(validateUp({ type: "hash", roundId: "3:0", tick: 30, hash: "deadbeef" }).ok).toBe(true);
    expect(validateUp({ type: "bogus" }).ok).toBe(false);
    expect(validateUp(null).ok).toBe(false);
    expect(validateUp({ type: "sfx", name: "x".repeat(20000) }).ok).toBe(false);
  });

  it("stale filter ignores old rounds and attempts", () => {
    expect(isCurrent({ roundId: "3:0", attempt: 1 }, "3:0", 1)).toBe(true);
    expect(isCurrent({ roundId: "3:0", attempt: 1 }, "3:0", 2)).toBe(false);
    expect(isCurrent({ roundId: "2:0" }, "3:0", 1)).toBe(false);
  });
});
