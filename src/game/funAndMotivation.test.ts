import { describe, it, expect, beforeEach } from "vitest";
import { rng } from "../core/rng";
import { match, startMatch } from "../core/game";
import { fizzyFairground, liveNext } from "../board/boardData";
import {
  ALL_COSMETICS,
  DICE_SKIN_DEFS,
  HAT_DEFS,
  STICKER_DEFS,
  TRAIL_DEFS,
  awardTickets,
  computeBoardGrade,
  computeMinigameGrade,
  equipCosmetic,
  getProfile,
  markFtueStep,
  partyRankOf,
  profileCompletionStats,
  recordEmoteSent,
  recordMatchCompletion,
  recordMinigameOutcome,
  recordPhotoTaken,
  recordSecretDiscovery,
  resetProfile,
  totalDiscoveredSecrets,
  unlockCosmetic,
  unlockSticker,
} from "./profile";
import {
  DEFAULT_TOYBOX,
  TOYBOX_PRESETS,
  activeBaseDiceCount,
  activeStarCost,
  activeStartCoins,
  computePacingAct,
  getActiveToybox,
  isComebackEligible,
  mutatorShopWeightScale,
  resetActiveToybox,
  setActiveToybox,
} from "./toybox";
import { shortestPath, summarizeForkBranch } from "../board/lively/diegeticWorld";
import { BOARD_SECRETS } from "../board/lively/boardSecrets";

describe("Fun & Motivation — Profile, Progression & Collections", () => {
  beforeEach(() => {
    resetProfile();
    resetActiveToybox(false);
  });

  it("initializes with starter tickets, default free cosmetics, and zero RNG draws", () => {
    rng.reset(42);
    const before = rng.draws;
    const p = getProfile();
    expect(p.tickets).toBe(25);
    expect(p.equipped.hatId).toBe("hat_none");
    expect(p.equipped.trailId).toBe("trail_none");
    expect(p.equipped.diceSkinId).toBe("dice_classic");
    expect(HAT_DEFS.length).toBe(7);
    expect(TRAIL_DEFS.length).toBe(6);
    expect(DICE_SKIN_DEFS.length).toBe(6);
    expect(STICKER_DEFS.length).toBe(16);
    expect(ALL_COSMETICS.length).toBe(19);
    expect(rng.draws).toBe(before);
  });

  it("unlocks and equips cosmetics while enforcing Star Ticket cost", () => {
    const tooExpensive = unlockCosmetic("hat_crown"); // costs 45, we have 25
    expect(tooExpensive.ok).toBe(false);

    const affordable = unlockCosmetic("hat_party_cone"); // costs 15
    expect(affordable.ok).toBe(true);
    expect(getProfile().tickets).toBe(10);
    expect(equipCosmetic("hat_party_cone")).toBe(true);
    expect(getProfile().equipped.hatId).toBe("hat_party_cone");

    // Equipping a locked item fails cleanly
    expect(equipCosmetic("hat_crown")).toBe(false);

    awardTickets(50, 120);
    expect(unlockCosmetic("hat_crown").ok).toBe(true);
    expect(equipCosmetic("hat_crown")).toBe(true);
    expect(getProfile().equipped.hatId).toBe("hat_crown");
  });

  it("unlocks stickers idempotently and tracks board secret discoveries", () => {
    const first = unlockSticker("first_star");
    expect(first.newlyUnlocked).toBe(true);
    const second = unlockSticker("first_star");
    expect(second.newlyUnlocked).toBe(false);

    const s1 = recordSecretDiscovery("fizzy-fairground", "ff_duck");
    expect(s1.isNew).toBe(true);
    expect(totalDiscoveredSecrets()).toBe(1);
    expect(s1.unlockedStickers.some((s) => s.id === "first_secret")).toBe(true);

    // Duplicate discovery does not double-count
    const s1Again = recordSecretDiscovery("fizzy-fairground", "ff_duck");
    expect(s1Again.isNew).toBe(false);
    expect(totalDiscoveredSecrets()).toBe(1);
  });

  it("computes Party Rank XP, Mastery Grades, match rewards, and completion stats", () => {
    expect(partyRankOf(0).rank).toBe(1);
    expect(partyRankOf(100).rank).toBe(2);
    expect(computeBoardGrade({ plays: 0, wins: 0, bestStars: 0 })).toBe("—");
    expect(computeBoardGrade({ plays: 1, wins: 0, bestStars: 0 })).toBe("C");
    expect(computeBoardGrade({ plays: 1, wins: 0, bestStars: 1 })).toBe("B");
    expect(computeBoardGrade({ plays: 1, wins: 1, bestStars: 3 })).toBe("A");
    expect(computeBoardGrade({ plays: 2, wins: 1, bestStars: 4 })).toBe("S");
    expect(computeMinigameGrade({ plays: 3, wins: 3 })).toBe("S");

    const reward = recordMatchCompletion({
      boardId: "fizzy-fairground",
      won: true,
      stars: 4,
      coins: 55,
      usedToybox: true,
    });
    expect(reward.ticketsEarned).toBeGreaterThan(25);
    expect(reward.boardGrade).toBe("S");
    expect(reward.unlockedStickers.some((s) => s.id === "first_win")).toBe(true);
    expect(reward.unlockedStickers.some((s) => s.id === "toybox_tinker")).toBe(true);

    recordEmoteSent();
    recordPhotoTaken();
    recordMinigameOutcome("button_mash", true);
    markFtueStep("firstRoll");
    markFtueStep("firstFork");
    expect(getProfile().ftue.firstRoll).toBe(true);
    expect(getProfile().ftue.firstFork).toBe(true);

    const stats = profileCompletionStats(BOARD_SECRETS.length);
    expect(stats.overallPct).toBeGreaterThan(0);
    expect(stats.secretsTotal).toBe(12);
  });
});

describe("Fun & Motivation — Toybox Mutators, Pacing & Comeback Mode", () => {
  beforeEach(() => {
    resetActiveToybox(false);
  });

  it("preserves exact classic defaults when not in a Toybox match", () => {
    expect(getActiveToybox().isToyboxMatch).toBe(false);
    expect(activeStarCost()).toBe(10);
    expect(activeStartCoins()).toBe(10);
    expect(activeBaseDiceCount(1, 1)).toBe(1);
    expect(activeBaseDiceCount(9, 3)).toBe(3);
    expect(TOYBOX_PRESETS.length).toBe(4);
  });

  it("applies custom Toybox mutators when isToyboxMatch is enabled", () => {
    const turbo = TOYBOX_PRESETS.find((p) => p.id === "turbo")!;
    setActiveToybox({ ...turbo.config, isToyboxMatch: true });
    expect(getActiveToybox().isToyboxMatch).toBe(true);
    expect(activeStarCost()).toBe(5);
    expect(activeStartCoins()).toBe(25);
    expect(activeBaseDiceCount(1, 1)).toBe(4);

    setActiveToybox({ ...DEFAULT_TOYBOX, isToyboxMatch: true, diceRule: "chaos-mix", trapFrenzy: true });
    expect(activeBaseDiceCount(1, 1)).toBe(2);
    expect(activeBaseDiceCount(2, 1)).toBe(4);
    expect(mutatorShopWeightScale("orb_coin10", "act2")).toBeGreaterThan(1);
  });

  it("computes 3-Act pacing and Comeback Mode eligibility cleanly", () => {
    expect(computePacingAct(1, 10).act).toBe("act1");
    expect(computePacingAct(5, 10).act).toBe("act2");
    expect(computePacingAct(9, 10).act).toBe("act3");

    startMatch(["pip", "tina", "bop", "wisp"], ["Pip", "Tina", "Bop", "Wisp"], 10, 12);
    match.players[0].stars = 3;
    match.players[0].coins = 30;
    match.players[1].stars = 2;
    match.players[1].coins = 20;
    match.players[2].stars = 2;
    match.players[2].coins = 15;
    match.players[3].stars = 0;
    match.players[3].coins = 5;

    // Off mode never triggers comeback
    expect(isComebackEligible(match.players, 3, 9, "off")).toBe(false);
    // Turn 1 never triggers comeback
    expect(isComebackEligible(match.players, 3, 1, "gentle")).toBe(false);
    // Gentle mode triggers for trailing player from turn 2+
    expect(isComebackEligible(match.players, 3, 9, "gentle")).toBe(true);
    expect(isComebackEligible(match.players, 0, 9, "gentle")).toBe(false);
    // Wild mode triggers even when trailing by 1 star
    expect(isComebackEligible(match.players, 1, 5, "wild")).toBe(true);
  });
});

describe("Fun & Motivation — Diegetic Golden Path, Board Secrets & Zero-RNG Isolation", () => {
  it("computes shortest path and fork branch summaries with zero gameplay RNG draws", () => {
    startMatch(["pip", "tina", "bop", "wisp"], ["Pip", "Tina", "Bop", "Wisp"], 10, 77);
    const drawsBefore = rng.draws;

    const graph = {
      next: liveNext(fizzyFairground, false),
      startIndex: fizzyFairground.startIndex,
    };
    const path = shortestPath(graph, 0, match.starBalloonPos);
    expect(path.length).toBeGreaterThan(0);
    expect(path[0]).toBe(0);
    expect(path[path.length - 1]).toBe(match.starBalloonPos);

    const summary = summarizeForkBranch(1, match.starBalloonPos);
    expect(summary.stepsToStar).not.toBeNull();
    expect(summary.stepsToStar!).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(summary.poiTags)).toBe(true);

    // Every board has 4 unique secrets (12 total)
    expect(BOARD_SECRETS.length).toBe(12);
    const ids = new Set(BOARD_SECRETS.map((s) => s.id));
    expect(ids.size).toBe(12);
    for (const sec of BOARD_SECRETS) {
      expect(sec.name.length).toBeGreaterThan(2);
      expect(sec.lore.length).toBeGreaterThan(10);
    }

    // Confirm zero RNG pollution across all new presentation/meta operations
    expect(rng.draws).toBe(drawsBefore);
  });
});
