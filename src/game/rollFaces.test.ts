import { describe, it, expect } from "vitest";
import { rollFaces } from "./rollFaces";

/** A draw that counts its calls: forced dice must not spend an rng draw. */
const drawer = (face = 4) => {
  const d = { calls: 0, draw: () => (d.calls++, face) };
  return d;
};

describe("rollFaces (one throw, all dice at once)", () => {
  it("draws every die when nothing is forced", () => {
    const d = drawer();
    expect(rollFaces(3, undefined, d.draw)).toEqual([4, 4, 4]);
    expect(d.calls).toBe(3);
  });

  it("a forced number sets the first die and draws the rest", () => {
    const d = drawer(1);
    expect(rollFaces(2, 3, d.draw)).toEqual([3, 1]);
    expect(d.calls).toBe(1);
  });

  it("a forced list sets the dice in order, so a two-dice throw can be forced whole", () => {
    const d = drawer();
    expect(rollFaces(2, [3, 2], d.draw)).toEqual([3, 2]);
    expect(d.calls).toBe(0);
  });

  it("a list longer than the throw uses only what the throw needs", () => {
    const d = drawer();
    expect(rollFaces(1, [5, 6], d.draw)).toEqual([5]);
  });

  it("forced faces are rounded and kept on the die (1-6); junk is ignored", () => {
    const d = drawer(2);
    expect(rollFaces(3, [0, 9.4, Number.NaN], d.draw)).toEqual([1, 6, 2]);
    expect(rollFaces(1, "6", d.draw)).toEqual([2]);
  });
});
