import { describe, expect, it } from "vitest";
import vectors from "../fixtures/dmath-vectors.json";
import { FUNCTIONS, runS0Sequence, runVectors, VECTOR_SAMPLES } from "./dmathVectors";
import { datan2, dcos, dexp, dhypot, dlog, dpow, dsin } from "../src/dmath";

describe("dmath", () => {
  it("reproduces the S0 phone-test hash (iPhone 13 Pro Max Safari, Linux WebKit, Chromium)", () => {
    expect(runS0Sequence()).toBe("5197ebdc");
  });

  const run = runVectors(vectors.seed);
  for (const f of FUNCTIONS) {
    it(`${f.name}: ${VECTOR_SAMPLES} golden vectors are bit-exact and within ${f.budget} of native`, () => {
      const want = (vectors.functions as Record<string, { hash: string; first: number[] }>)[f.name];
      expect(want, `missing golden for ${f.name}`).toBeTruthy();
      expect(run[f.name].first).toEqual(want.first);
      expect(run[f.name].hash).toBe(want.hash);
      expect(run[f.name].maxErr).toBeLessThan(f.budget);
    });
  }

  it("handles edges", () => {
    expect(dsin(0)).toBe(0);
    // The S0 polynomial (kept bit-exact for the phone-verified hash) can overshoot 1 by under 7e-10.
    expect(Math.abs(dcos(0) - 1)).toBeLessThan(1e-9);
    expect(datan2(0, 0)).toBe(0);
    expect(datan2(1, 0)).toBeCloseTo(Math.PI / 2, 9);
    expect(datan2(-1, 0)).toBeCloseTo(-Math.PI / 2, 9);
    expect(datan2(0, -1)).toBeCloseTo(Math.PI, 9);
    expect(dhypot(3, 4)).toBe(5);
    expect(dexp(0)).toBe(1);
    expect(dexp(1000)).toBe(Infinity);
    expect(dexp(-1000)).toBe(0);
    expect(dlog(1)).toBe(0);
    expect(dlog(0)).toBe(-Infinity);
    expect(Number.isNaN(dlog(-1))).toBe(true);
    expect(dpow(2, 10)).toBe(1024);
    expect(dpow(2, -2)).toBe(0.25);
    expect(dpow(-2, 3)).toBe(-8);
    expect(dpow(5, 0)).toBe(1);
    expect(Number.isNaN(dpow(-2, 0.5))).toBe(true);
  });
});
