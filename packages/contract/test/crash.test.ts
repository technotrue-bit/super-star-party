import { describe, expect, it } from "vitest";
import { attemptSeed, CRASH_POLICY, crashFallback, createRoundLedger, decideCrash } from "../src/crash";

describe("crash policy (Joey 12/2)", () => {
  it("replays once, then pays a flat 3 coins to every player with no winner", () => {
    expect(CRASH_POLICY.maxAttempts).toBe(2);
    expect(CRASH_POLICY.fallbackCoinsPerPlayer).toBe(3);
    expect(CRASH_POLICY.ignoresCoinMultiplier).toBe(true);
    expect(CRASH_POLICY.ignoresPackBonus).toBe(true);
    expect(CRASH_POLICY.awardsMinigameWin).toBe(false);
    expect(decideCrash({ attempt: 1, phase: "sim", message: "boom" }, "party")).toEqual({ action: "replay", attempt: 2 });
    expect(decideCrash({ attempt: 2, phase: "sim", message: "boom" }, "party")).toEqual({ action: "fallback", coinsPerPlayer: 3 });
  });

  it("free play: second crash goes back to the menu, no coins", () => {
    expect(decideCrash({ attempt: 1, phase: "gl", message: "lost" }, "freeplay")).toEqual({ action: "replay", attempt: 2 });
    expect(decideCrash({ attempt: 2, phase: "gl", message: "lost" }, "freeplay")).toEqual({ action: "menu" });
  });

  it("a version mismatch asks for a refresh instead of replaying", () => {
    expect(decideCrash({ attempt: 1, phase: "contract", message: "version mismatch: got 0, want 1" }, "party")).toEqual({ action: "refresh" });
  });

  it("fallback pays every seat 3 and names no winner", () => {
    expect(crashFallback("4:0", [0, 1, 2, 3])).toEqual({ roundId: "4:0", coins: { 0: 3, 1: 3, 2: 3, 3: 3 }, winners: [], crashed: true });
  });

  it("attempt 1 keeps today's seed; attempt 2 mixes in the attempt for a fresh layout", () => {
    expect(attemptSeed(123456, 1)).toBe(123456);
    const s2 = attemptSeed(123456, 2);
    expect(s2).not.toBe(123456);
    expect(s2).toBe(attemptSeed(123456, 2)); // deterministic, so every peer replays the same layout
    expect(s2).toBeGreaterThan(0);
    expect(s2).toBeLessThanOrEqual(0xffffffff);
    expect(attemptSeed(123457, 2)).not.toBe(s2);
  });

  it("applies once per round", () => {
    const ledger = createRoundLedger(2);
    expect(ledger.claim("1:0")).toBe(true);
    expect(ledger.claim("1:0")).toBe(false);
    expect(ledger.claim("2:0")).toBe(true);
    expect(ledger.has("1:0")).toBe(true);
    ledger.claim("3:0");
    expect(ledger.size).toBe(2);
  });
});
