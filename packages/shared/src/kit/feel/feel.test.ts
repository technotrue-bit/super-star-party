import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { resetKitGates, setKitGates } from "../gates";
import {
  FEEL,
  addTrauma,
  feelStep,
  moment,
  recentMoments,
  resetFeel,
  setFeelMode,
  setFeelSink,
  shakeOffset,
  trauma,
  type FeelSink,
} from "./feel";
import { MOMENTS } from "./moments";

interface Call {
  ch: string;
  args: unknown[];
}

function fakeSink(): { sink: FeelSink; calls: Call[] } {
  const calls: Call[] = [];
  const rec = (ch: string) => (...args: unknown[]) => void calls.push({ ch, args });
  return {
    calls,
    sink: {
      sfx: rec("sfx"),
      haptic: rec("haptic"),
      music: rec("music"),
      flash: rec("flash"),
      impactFrame: rec("impactFrame"),
      particles: rec("particles"),
      react: rec("react"),
      squash: rec("squash"),
    },
  };
}

let calls: Call[];
const of = (ch: string) => calls.filter((c) => c.ch === ch);

beforeEach(() => {
  resetFeel();
  resetKitGates();
  const f = fakeSink();
  calls = f.calls;
  setFeelSink(f.sink);
});
afterEach(() => {
  resetFeel();
  resetKitGates();
  vi.restoreAllMocks();
});

describe("feel kit", () => {
  it("the impact frame lands before the colour flash", () => {
    // Two frames of ink first, then the gold: a flash first would be painted over by the ink.
    moment("star.get");
    const order = calls.map((c) => c.ch).filter((ch) => ch === "impactFrame" || ch === "flash");
    expect(order).toEqual(["impactFrame", "flash"]);
  });

  it("plays sound and picture together", () => {
    moment("coin.gain");
    expect(of("sfx").length).toBe(1);
    expect(of("particles").length).toBe(1);
    expect(of("sfx")[0].args[0]).toBe("coin.gain");
  });

  it("same name within 50 ms merges", () => {
    moment("coin.gain");
    feelStep(0.03);
    moment("coin.gain");
    expect(of("sfx").length).toBe(1);
    feelStep(0.03);
    moment("coin.gain");
    expect(of("sfx").length).toBe(2);
  });

  it("the same name for two seats in one instant plays for each, and still merges per seat", () => {
    setFeelMode("minigame");
    moment("mg.jump", { seat: 1 });
    moment("mg.jump", { seat: 2 }); // four runners take the same hurdle together
    expect(of("sfx").length).toBe(2);
    moment("mg.jump", { seat: 2 });
    expect(of("sfx").length).toBe(2);
  });

  it("a different name within 50 ms plays but trauma takes the max", () => {
    moment("dice.land"); // trauma .35
    moment("coin.lose"); // trauma .2, different name, same instant
    expect(of("sfx").length).toBe(2);
    expect(trauma()).toBeCloseTo(0.35, 6);
  });

  it("one hit-stop per 250 ms", () => {
    moment("dice.hit");
    feelStep(0.1);
    moment("mg.bump");
    // The first hit-stop (60 ms) is spent; the second came 100 ms later: refused.
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
    feelStep(0.2);
    moment("mg.bump");
    expect(feelStep(0.016)).toBe(0);
  });

  it("board hit-stop returns 0 dt, minigame returns dt*0.18", () => {
    setFeelMode("board");
    moment("dice.hit");
    expect(feelStep(0.016)).toBe(0);
    resetFeel();
    setFeelMode("minigame");
    moment("mg.bump");
    expect(feelStep(0.016)).toBeCloseTo(0.016 * FEEL.dilation, 9);
  });

  it("5 s frame ends hit-stop and trauma", () => {
    moment("star.get"); // hit-stop 100 ms, trauma .5
    expect(trauma()).toBeGreaterThan(0);
    const out = feelStep(5);
    expect(out).toBeCloseTo(5 - 0.1, 9);
    expect(trauma()).toBe(0);
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
  });

  it("setFeelMode clears hit-stop and trauma", () => {
    moment("star.get");
    setFeelMode("minigame");
    expect(trauma()).toBe(0);
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
  });

  it("autoplay on ends a running hit-stop", () => {
    moment("dice.hit");
    expect(feelStep(0.01)).toBe(0);
    setKitGates({ autoplay: true });
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
    moment("star.get");
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
  });

  it("reduced motion: no shake, no impact frame", () => {
    setKitGates({ reducedMotion: true });
    moment("star.get");
    expect(of("impactFrame").length).toBe(0);
    const v = shakeOffset(new Vector3(9, 9, 9));
    expect(v.x).toBe(0);
    expect(v.y).toBe(0);
    expect(v.z).toBe(0);
    // Sound and the other picture channels still play.
    expect(of("sfx").length).toBe(1);
    expect(of("particles").length).toBe(1);
  });

  it("minigame trauma becomes squash and a flash, never shake", () => {
    setFeelMode("minigame");
    moment("mg.bump", { seat: 2 });
    expect(of("squash").length).toBe(1);
    expect(of("squash")[0].args[0]).toBe(2);
    expect(of("flash").length).toBe(1);
    addTrauma(1);
    for (let i = 0; i < 20; i++) {
      feelStep(0.016);
      const v = shakeOffset(new Vector3());
      expect(v.length()).toBe(0);
    }
  });

  it("effects off caps particles at 2", () => {
    setKitGates({ particles: "min" });
    moment("star.get");
    expect(of("particles")[0].args[1]).toBe(2);
  });

  it("feel off plays the sound only (the pre-kit beat) and logs it", () => {
    setKitGates({ feel: false });
    moment("star.get");
    expect(calls.map((c) => c.ch)).toEqual(["sfx"]);
    expect(feelStep(0.016)).toBeCloseTo(0.016, 9);
    expect(trauma()).toBe(0);
    const log = recentMoments();
    expect(log.length).toBe(1);
    expect(log[0].name).toBe("star.get");
    expect(log[0].channels).toEqual(["sfx"]);
  });

  it("pan comes from the sink's screenX when only `at` is given", () => {
    const f = fakeSink();
    calls = f.calls;
    setFeelSink({ ...f.sink, screenX: () => 0 });
    moment("coin.gain", { at: new Vector3(1, 0, 1) });
    expect((of("sfx")[0].args[1] as { pan: number }).pan).toBeCloseTo(-0.6, 9);
  });

  it("pan follows screenX", () => {
    moment("coin.gain", { screenX: 1 });
    expect((of("sfx")[0].args[1] as { pan: number }).pan).toBeCloseTo(0.6, 9);
    feelStep(0.1);
    moment("coin.gain", { screenX: 0.5 });
    expect((of("sfx")[1].args[1] as { pan: number }).pan).toBeCloseTo(0, 9);
  });

  it("pitch adds recipe and caller offsets", () => {
    moment("mg.jump", { pitch: 2 });
    expect((of("sfx")[0].args[1] as { pitch: number }).pitch).toBeCloseTo(0.8 + 2, 9);
  });

  it("shake magnitude ≤ trauma² × shakeMax", () => {
    addTrauma(0.7);
    const v = new Vector3();
    let moved = 0;
    for (let i = 0; i < 60; i++) {
      const t = trauma();
      shakeOffset(v);
      const cap = t * t * FEEL.shakeMax + 1e-12;
      expect(Math.abs(v.x)).toBeLessThanOrEqual(cap);
      expect(Math.abs(v.y)).toBeLessThanOrEqual(cap);
      expect(Math.abs(v.z)).toBeLessThanOrEqual(t * t * FEEL.shakeRoll + 1e-12);
      if (v.x !== 0 || v.y !== 0) moved++;
      feelStep(1 / 60);
    }
    expect(moved).toBeGreaterThan(10);
  });

  it("shake scales by the comfort gate", () => {
    addTrauma(1);
    setKitGates({ shake: 0 });
    expect(shakeOffset(new Vector3()).length()).toBe(0);
  });

  it("trauma decays linearly", () => {
    addTrauma(0.8);
    feelStep(0.25);
    expect(trauma()).toBeCloseTo(0.8 - FEEL.traumaDecay * 0.25, 9);
  });

  it("logs the channels that fired", () => {
    moment("dice.land");
    const last = recentMoments().at(-1)!;
    expect(last.name).toBe("dice.land");
    expect(last.channels).toContain("sfx");
    expect(last.channels).toContain("particles");
  });

  it("haptics gate off sends no rumble", () => {
    setKitGates({ haptics: false });
    moment("star.get");
    expect(of("haptic").length).toBe(0);
  });

  it("never calls Math.random", () => {
    const spy = vi.spyOn(Math, "random");
    const names = Object.keys(MOMENTS) as (keyof typeof MOMENTS)[];
    for (let i = 0; i < 200; i++) {
      moment(names[i % names.length], { screenX: (i % 10) / 10, seat: i % 4 });
      feelStep(0.06);
      shakeOffset(new Vector3());
    }
    expect(spy).not.toHaveBeenCalled();
  });
});
