import { describe, expect, it } from "vitest";
import { createSimHasher, fnv1a, hashSample, q2, sampleText } from "../src/simHash";

describe("simHash", () => {
  it("fnv1a matches the reference values (same function as src/net/hash.ts)", () => {
    expect(fnv1a("")).toBe("811c9dc5");
    expect(fnv1a("a")).toBe("e40c292c");
    expect(fnv1a("foobar")).toBe("bf9cf968");
  });

  it("quantizes to 1e-2 and folds -0", () => {
    expect(q2(1.234)).toBe("123");
    expect(q2(-0.001)).toBe("0");
    expect(q2(-0)).toBe("0");
    expect(q2(NaN)).toBe("nan");
    expect(q2(Infinity)).toBe("inf");
  });

  const sample = {
    tick: 30,
    rngDraws: 12,
    scores: { 1: 3, 0: "2/5", 3: undefined },
    poses: [
      { x: 1.001, y: 0, z: -2.5, yaw: 3.14159 },
      { x: 0, y: 0, z: 0, yaw: 0 },
    ],
  };

  it("has a canonical text: sorted seats, fixed numbers", () => {
    expect(sampleText(sample)).toBe("t30;r12;s0=2/5,1=300,3=;p100,0,-250,314|0,0,0,0");
  });

  it("ignores noise under 1e-2 but not a real change", () => {
    const a = hashSample(sample);
    const noisy = { ...sample, poses: [{ ...sample.poses[0], x: 1.0012 }, sample.poses[1]] };
    const moved = { ...sample, poses: [{ ...sample.poses[0], x: 1.02 }, sample.poses[1]] };
    expect(hashSample(noisy)).toBe(a);
    expect(hashSample(moved)).not.toBe(a);
  });

  it("rolls samples into one run hash, order-sensitive", () => {
    const h1 = createSimHasher();
    h1.add(sample);
    h1.add({ ...sample, tick: 60 });
    const h2 = createSimHasher();
    h2.add({ ...sample, tick: 60 });
    h2.add(sample);
    expect(h1.count).toBe(2);
    expect(h1.value).toMatch(/^[0-9a-f]{8}$/);
    expect(h1.value).not.toBe(h2.value);
  });
});
