import { describe, expect, it } from "vitest";
import { roster } from "../../characters/roster";
import { HOP_APEX, hopArc } from "./arc";
import { HEFT, heftOf } from "./heft";
import { reactionsFor } from "./reactions";

const keys = ["pip", "tusk", "wisp", "bounce"];
const state = (actor: number, stars: number[], coins: number[]) => ({ actor, stars, coins, key: (s: number) => keys[s] });
const beatOf = (rs: ReturnType<typeof reactionsFor>, seat: number) => rs.find((r) => r.seat === seat)?.beat;

describe("acting kit", () => {
  it("hopArc hangs at the apex and falls faster", () => {
    expect(hopArc(0)).toBe(0);
    expect(hopArc(1)).toBe(0);
    expect(hopArc(HOP_APEX)).toBe(1);
    expect(HOP_APEX).toBe(0.55);
    // 0.2 after the apex is lower than 0.2 before it: a slow rise, a quicker fall.
    expect(hopArc(0.55 + 0.2)).toBeLessThan(hopArc(0.55 - 0.2));
    expect(hopArc(-0.1)).toBe(0);
    expect(hopArc(1.1)).toBe(0);
  });

  it("every roster hero has heft", () => {
    for (const k of roster) {
      const h = HEFT[k.key];
      expect(h, k.key).toBeDefined();
      expect(h.squash).toBeGreaterThan(0);
      expect(h.land).toBeGreaterThan(0);
      expect(h.react).toBeGreaterThan(0);
    }
    expect(heftOf("nobody")).toEqual({ squash: 1, land: 1, react: 1 });
  });

  it("tusk lands heavier than wisp", () => {
    expect(heftOf("tusk")).toEqual({ squash: 1.35, land: 1.3, react: 0.8 });
    expect(heftOf("wisp")).toEqual({ squash: 0.6, land: 0.55, react: 1.2 });
    expect(heftOf("jack")).toEqual(heftOf("wisp"));
    expect(heftOf("tusk").land).toBeGreaterThan(heftOf("wisp").land);
  });

  it("buyer cheers, rivals groan when the buyer leads", () => {
    // Seat 1 (tusk) buys the star that puts them in the lead.
    const lead = reactionsFor("star.get", state(1, [0, 2, 1, 1], [10, 4, 10, 10]));
    expect(beatOf(lead, 1)).toBe("cheer");
    expect(lead.find((r) => r.seat === 1)?.size).toBeCloseTo(0.8); // tusk reacts small
    for (const s of [0, 2, 3]) expect(beatOf(lead, s)).toBe("sad");
    // Seat 0 buys a star but seat 1 still leads: the others just look over.
    const behind = reactionsFor("star.get", state(0, [1, 3, 0, 0], [5, 5, 5, 5]));
    expect(beatOf(behind, 0)).toBe("cheer");
    for (const s of [1, 2, 3]) expect(beatOf(behind, s)).toBe("look");
  });

  it("last place cheers when the leader loses coins", () => {
    const rs = reactionsFor("coin.lose", state(1, [0, 2, 1, 1], [9, 3, 12, 12]));
    expect(beatOf(rs, 1)).toBe("sad");
    expect(beatOf(rs, 0)).toBe("cheer");
    expect(rs.find((r) => r.seat === 0)?.size).toBeCloseTo(1); // pip
    expect(beatOf(rs, 2)).toBeUndefined();
    // A loss by someone who isn't leading: only the loser reacts.
    expect(reactionsFor("coin.lose", state(0, [0, 2, 1, 1], [9, 3, 12, 12]))).toEqual([{ seat: 0, beat: "sad", size: 1 }]);
    // Red space and blue space beats.
    expect(reactionsFor("land.red", state(2, [0, 0, 0, 0], [1, 2, 3, 4]))).toEqual([{ seat: 2, beat: "shock", size: 1.2 }]);
    const blue = reactionsFor("land.blue", state(3, [0, 0, 0, 0], [1, 2, 3, 4]));
    expect(blue).toEqual([{ seat: 3, beat: "cheer", size: expect.closeTo(0.6) }]);
  });

  it("ties have no leader", () => {
    // Seats 1 and 2 tie on stars and coins: nobody leads, so the rivals only look.
    const rs = reactionsFor("star.get", state(1, [0, 2, 2, 0], [5, 7, 7, 5]));
    for (const s of [0, 2, 3]) expect(beatOf(rs, s)).toBe("look");
    // The leader loses coins, but last place is a tie: no one cheers.
    const lose = reactionsFor("coin.lose", state(1, [2, 3, 0, 0], [5, 7, 4, 4]));
    expect(lose).toEqual([{ seat: 1, beat: "sad", size: expect.closeTo(0.8) }]);
  });
});
