import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInputBuffer, grace } from "./buffer";
import { SENSITIVITY, curve, rawFor, shapeStick } from "./stick";
import { assist } from "./assist";
import { createDebounce } from "./debounce";
import { DEFAULT_BINDINGS, loadBindings, saveBindings } from "./bindings";
import { createGamepadPoller } from "./gamepad";

/** A minimal Gamepad: `down` lists pressed button indices. */
function pad(down: number[], axes: [number, number] = [0, 0]): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: down.includes(i) ? 1 : 0 }));
  return { connected: true, buttons, axes, id: "fake", index: 0, mapping: "standard", timestamp: 0 } as unknown as Gamepad;
}

describe("input kit", () => {
  it("buffered press is consumed once inside the window", () => {
    const b = createInputBuffer();
    b.press("jump", 1000);
    expect(b.consume("jump", 1100)).toBe(true); // inside the default 120 ms
    expect(b.consume("jump", 1100)).toBe(false); // once
    b.press("jump", 2000);
    expect(b.consume("jump", 2140, 150)).toBe(true); // a game's own window
    expect(b.consume("dash", 2140)).toBe(false);
  });

  it("press older than the window is dropped", () => {
    const b = createInputBuffer();
    b.press("jump", 1000);
    expect(b.consume("jump", 1121)).toBe(false);
    expect(b.consume("jump", 1050)).toBe(false); // dropped, not kept for later
    b.press("jump", 3000);
    b.clear();
    expect(b.consume("jump", 3001)).toBe(false);
  });

  it("grace accepts a press 70 ms late, refuses 90 ms", () => {
    expect(grace(1000, 1070)).toBe(true);
    expect(grace(1000, 1090)).toBe(false);
    expect(grace(1000, 1090, 100)).toBe(true);
  });

  it("stick: inside 0.15 is zero, ≥0.95 is full, 0.5 maps to ((0.5-.15)/.8)^1.6", () => {
    expect(shapeStick(0.1, 0.05)).toEqual({ x: 0, y: 0, mag: 0 });
    const full = shapeStick(0.96, 0);
    expect(full.mag).toBe(1);
    expect(full.x).toBeCloseTo(1);
    const half = shapeStick(0, -0.5);
    expect(half.mag).toBeCloseTo(Math.pow((0.5 - 0.15) / 0.8, 1.6), 10);
    expect(half.y).toBeCloseTo(-half.mag); // keeps the direction
    expect(half.x).toBeCloseTo(0);
  });

  it("assist pulls toward a target inside the cone by strength, ignores one outside", () => {
    const from = { x: 0, z: 0 };
    const aim = { x: 0, z: 1 };
    // A target 10° off the aim, inside a 20° cone: pulled half way.
    const near = { x: Math.sin((10 * Math.PI) / 180) * 5, z: Math.cos((10 * Math.PI) / 180) * 5 };
    const pulled = assist(aim, from, [near], { coneDeg: 20, strength: 0.5 });
    const ang = (Math.atan2(pulled.x, pulled.z) * 180) / Math.PI;
    expect(ang).toBeGreaterThan(4);
    expect(ang).toBeLessThan(6);
    expect(Math.hypot(pulled.x, pulled.z)).toBeCloseTo(1); // keeps the aim's length
    // 40° off: outside the cone, untouched.
    const far = { x: Math.sin((40 * Math.PI) / 180) * 5, z: Math.cos((40 * Math.PI) / 180) * 5 };
    expect(assist(aim, from, [far], { coneDeg: 20, strength: 0.5 })).toEqual(aim);
    expect(assist(aim, from, [], { coneDeg: 20, strength: 1 })).toEqual(aim);
  });

  it("assist.ts uses no Math trig", () => {
    const src = readFileSync(resolve(__dirname, "assist.ts"), "utf8");
    expect(src).not.toMatch(/Math\.(sin|cos|atan2?|pow|hypot)\b/);
  });

  it("debounce drops a second press within 250 ms", () => {
    const ok = createDebounce();
    expect(ok(1000)).toBe(true);
    expect(ok(1200)).toBe(false);
    expect(ok(1251)).toBe(true);
    const fast = createDebounce(50);
    expect(fast(0)).toBe(true);
    expect(fast(60)).toBe(true);
  });

  it("bindings round-trip; throwing storage gives defaults", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const mine = { ...DEFAULT_BINDINGS, gamepad: { ...DEFAULT_BINDINGS.gamepad, confirm: [3] } };
    saveBindings(mine, storage);
    expect(store.has("ssp.bindings.v1")).toBe(true);
    expect(loadBindings(storage)).toEqual(mine);
    const throwing = { getItem: (): string | null => { throw new Error("blocked"); } };
    expect(loadBindings(throwing)).toEqual(DEFAULT_BINDINGS);
    expect(loadBindings(null)).toEqual(DEFAULT_BINDINGS);
    store.set("ssp.bindings.v1", "{not json");
    expect(loadBindings(storage)).toEqual(DEFAULT_BINDINGS);
    expect(DEFAULT_BINDINGS.gamepad.confirm).toEqual([0]);
    expect(DEFAULT_BINDINGS.gamepad.back).toEqual([1]);
    expect(DEFAULT_BINDINGS.gamepad.hold).toEqual([6, 7]);
    expect([DEFAULT_BINDINGS.gamepad.up, DEFAULT_BINDINGS.gamepad.down, DEFAULT_BINDINGS.gamepad.left, DEFAULT_BINDINGS.gamepad.right]).toEqual([[12], [13], [14], [15]]);
  });

  it("poller reports edges once", () => {
    let pads: (Gamepad | null)[] = [pad([])];
    const p = createGamepadPoller(() => pads);
    expect(p.poll().pressed).toEqual([]);
    pads = [pad([0, 12])];
    const first = p.poll();
    expect(first.pressed.sort()).toEqual(["confirm", "up"]);
    expect(p.poll().pressed).toEqual([]); // held: no new edge
    pads = [pad([12])];
    expect(p.poll().released).toEqual(["confirm"]);
    pads = [pad([7], [0.96, 0])];
    const s = p.poll();
    expect(s.pressed).toContain("hold");
    expect(s.stick.mag).toBe(1);
  });

  it("rawFor sends a pad-shaped stick as the raw deflection a linear shape recovers", () => {
    const pad = shapeStick(0.5, -0.3, { exponent: SENSITIVITY.aim.pad });
    const r = rawFor(pad);
    const back = shapeStick(r.x, r.y, { exponent: SENSITIVITY.aim.touch });
    expect(back.mag).toBeCloseTo(pad.mag, 9);
    expect(back.x).toBeCloseTo(pad.x, 9);
    expect(back.y).toBeCloseTo(pad.y, 9);
    expect(rawFor(shapeStick(0.1, 0))).toEqual({ x: 0, y: 0 }); // rest stays at rest
    const full = rawFor(shapeStick(0, 1));
    expect(shapeStick(full.x, full.y, { exponent: 1 }).mag).toBe(1); // the rim stays full
  });

  it("curve keeps sign and ends, softens the middle for pad aim", () => {
    expect(curve(-1, 1.6)).toBe(-1);
    expect(curve(1, 1.6)).toBe(1);
    expect(curve(0.5, 1.6)).toBeLessThan(0.5);
    expect(curve(-0.5, 1.6)).toBeGreaterThan(-0.5);
    expect(curve(0.5, 1)).toBe(0.5);
    expect(curve(3, 1.4)).toBe(1);
    expect(SENSITIVITY.aim.pad).toBe(1.6);
    expect(SENSITIVITY.dial).toEqual({ touch: 1, keys: 1, pad: 1.4 });
  });

  it("unplugged pad releases held actions", () => {
    let pads: (Gamepad | null)[] = [pad([0])];
    const p = createGamepadPoller(() => pads);
    expect(p.poll().pressed).toEqual(["confirm"]);
    pads = [null];
    const r = p.poll();
    expect(r.released).toContain("confirm");
    expect(r.stick.mag).toBe(0);
  });
});
