import { describe, it, expect, beforeEach } from "vitest";
import { match, startMatch } from "../core/game";
import { rng } from "../core/rng";
import {
  MAX_SAVE_SLOTS,
  PARTY_SAVES_KEY,
  deletePartySave,
  listPartySaves,
  loadAndRestorePartySave,
  resolveAutoSaveSlot,
  saveCurrentPartyToSlot,
  setActiveSaveSlot,
} from "./partySave";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.has(k) ? map.get(k)! : null; },
    key(i: number) { return Array.from(map.keys())[i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, String(v)); },
  };
}

describe("Party Resume 3-slot persistence & deterministic RNG restore", () => {
  beforeEach(() => {
    const ls = makeMemoryStorage();
    (globalThis as unknown as { localStorage: Storage }).localStorage = ls;
    ls.setItem("ssp.musicVolume", "0.75");
    ls.setItem("ssp.speed", "1.5");
    setActiveSaveSlot(null);
  });

  it("saves up to 3 slots on its own key without touching existing settings keys", () => {
    expect(MAX_SAVE_SLOTS).toBe(3);

    for (let s = 0; s < 3; s++) {
      setActiveSaveSlot(null);
      rng.reset(100 + s);
      startMatch(["pip", "nib", "boo", "zuzu"], ["Pip", "Nib", "Boo", "Zuzu"], 10, 100 + s);
      match.turn = s + 2;
      const target = resolveAutoSaveSlot();
      expect(target).toBe(s);
      const saved = saveCurrentPartyToSlot(target!, `data:image/jpeg;base64,SLOT${s}`);
      expect(saved).not.toBeNull();
    }

    // All 3 slots full -> a new unbound match gets null so the UI prompts instead of silently overwriting
    setActiveSaveSlot(null);
    expect(resolveAutoSaveSlot()).toBeNull();
    expect(listPartySaves().every((x) => x !== null)).toBe(true);

    // Existing settings keys remain completely intact!
    expect(localStorage.getItem("ssp.musicVolume")).toBe("0.75");
    expect(localStorage.getItem("ssp.speed")).toBe("1.5");
    expect(localStorage.getItem(PARTY_SAVES_KEY)).not.toBeNull();
  });

  it("restores full match state and exact deterministic RNG stream", () => {
    rng.reset(777);
    startMatch(["pip", "nib", "boo", "zuzu"], ["Pip", "Nib", "Boo", "Zuzu"], 10, 777);
    match.turn = 6;
    match.players[0].coins = 42;
    match.players[0].stars = 2;
    match.players[0].space = 19;
    match.wanderingBalloonPos = 14;
    match.fixedBalloonsSwapped = true;
    match.mallDoubleActive = true;

    // Advance RNG a few draws before saving
    rng.next();
    rng.next();
    rng.next();

    const saved = saveCurrentPartyToSlot(0, "data:image/jpeg;base64,BOARD");
    expect(saved).not.toBeNull();

    // Capture the next 5 draws from the original stream
    const expectedDraws = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next()];

    // Clobber in-memory state with a totally different match
    rng.reset(9999);
    startMatch(["zuzu", "boo", "nib", "pip"], ["Zuzu", "Boo", "Nib", "Pip"], 5, 9999);

    // Restore from Slot 0
    const loaded = loadAndRestorePartySave(0);
    expect(loaded).not.toBeNull();
    expect(match.turn).toBe(6);
    expect(match.players[0].coins).toBe(42);
    expect(match.players[0].stars).toBe(2);
    expect(match.players[0].space).toBe(19);
    expect(match.wanderingBalloonPos).toBe(14);
    expect(match.fixedBalloonsSwapped).toBe(true);
    expect(match.mallDoubleActive).toBe(true);
    expect(match.resumedFromSave).toBe(true);

    // Next 5 RNG draws match the saved stream identically!
    const actualDraws = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next()];
    expect(actualDraws).toEqual(expectedDraws);

    // Deleting the slot clears it cleanly
    deletePartySave(0);
    expect(listPartySaves()[0]).toBeNull();
  });
});
