import { describe, expect, it } from "vitest";
import { MIX, admit, chaseLift, sfxPriority, vary, type Priority, type VoiceRef } from "./mix";
import { mulberry32 } from "@ssp/contract/rng";

const v = (name: string, prio: Priority, start: number, until = start + 100): VoiceRef => ({ name, prio, start, until });

describe("audio mix", () => {
  it("4th copy of a name steals the oldest", () => {
    expect(MIX.perName).toBe(3);
    const voices = [v("pop", 1, 2), v("pop", 1, 0), v("pop", 1, 1), v("hop", 0, 0)];
    const r = admit(voices, "pop", 1, 5);
    expect(r.ok).toBe(true);
    expect(r.steal).toBe(voices[1]);
    // Voices that have ended don't count.
    const ended = [v("pop", 1, 0, 1), v("pop", 1, 1, 2), v("pop", 1, 2, 3)];
    expect(admit(ended, "pop", 1, 5)).toEqual({ ok: true, steal: null });
  });

  it("17th voice steals the oldest low-priority voice", () => {
    expect(MIX.total).toBe(16);
    const voices: VoiceRef[] = [];
    for (let i = 0; i < 8; i++) voices.push(v(`a${i}`, 1, i));
    for (let i = 0; i < 8; i++) voices.push(v(`b${i}`, 0, 8 + i));
    const r = admit(voices, "new", 1, 20);
    expect(r.ok).toBe(true);
    expect(r.steal?.name).toBe("b0"); // lowest priority first, then the oldest
    // A priority-0 newcomer can't take a priority-1 voice.
    const full1 = voices.map((x) => ({ ...x, prio: 1 as Priority }));
    expect(admit(full1, "new", 0, 20)).toEqual({ ok: false, steal: null });
  });

  it("ceremony and ui are never stolen", () => {
    expect(sfxPriority("ui.click")).toBe(2);
    expect(sfxPriority("star.get")).toBe(2);
    expect(sfxPriority("fanfare.big")).toBe(2);
    expect(sfxPriority("minigame.start")).toBe(2);
    expect(sfxPriority("whistle")).toBe(2);
    expect(sfxPriority("hop")).toBe(0);
    expect(sfxPriority("land")).toBe(0);
    expect(sfxPriority("coin.gain")).toBe(0);
    expect(sfxPriority("pop")).toBe(1);
    const full: VoiceRef[] = [];
    for (let i = 0; i < 16; i++) full.push(v(`ui.${i}`, 2, i));
    expect(admit(full, "pop", 1, 20)).toEqual({ ok: false, steal: null });
    const three = [v("star.get", 2, 0), v("star.get", 2, 1), v("star.get", 2, 2)];
    expect(admit(three, "star.get", 2, 5)).toEqual({ ok: false, steal: null });
  });

  it("vary stays within ±60 cents and ±1.5 dB over 1000 draws and uses both signs", () => {
    const rand = mulberry32(0xa0d10);
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 1000; i++) {
      const { cents, db } = vary(rand);
      expect(Math.abs(cents)).toBeLessThanOrEqual(MIX.cents);
      expect(Math.abs(db)).toBeLessThanOrEqual(MIX.db);
      if (cents < 0) lo++;
      if (cents > 0) hi++;
    }
    expect(lo).toBeGreaterThan(100);
    expect(hi).toBeGreaterThan(100);
  });

  it("chaseLift when the roll reaches the star", () => {
    expect(chaseLift(5, 5)).toBe(true);
    expect(chaseLift(5, 9)).toBe(true);
    expect(chaseLift(5, 4)).toBe(false);
    expect(chaseLift(0, 4)).toBe(false); // already on it: the roll walks away
    expect(chaseLift(Number.POSITIVE_INFINITY, 12)).toBe(false); // unreachable
  });
});
