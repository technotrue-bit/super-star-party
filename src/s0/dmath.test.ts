import { describe, expect, it } from "vitest";
import { datan2, dcos, dhypot, dsin } from "./dmath";
import { runDmath } from "./determinism";

describe("S0 dmath", () => {
  it("stays within the 1e-6 budget of Math", () => {
    for (let x = -300; x <= 300; x += 0.173) {
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-6);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-6);
    }
    for (let a = -3.1; a <= 3.1; a += 0.1) {
      expect(Math.abs(datan2(Math.sin(a), Math.cos(a)) - a)).toBeLessThan(1e-6);
    }
    expect(dhypot(3, 4)).toBe(5);
  });

  it("gives the same hash every run (fixed seed)", () => {
    expect(runDmath().dmathHash).toBe(runDmath().dmathHash);
    expect(runDmath().dmathHash).toBe("5197ebdc"); // the value seen on Linux WebKit and Node: a phone must match it
  });
});
