/**
 * SUPER STAR PARTY — Passive Event-Bus Progression & Achievement Listener.
 *
 * Subscribes to canonical game events on `bus` and awards Stickers, Star Tickets,
 * and Mastery updates to local browser storage (`profile.ts`).
 *
 * Strict contract: NEVER mutates `match`, NEVER draws from `rng.ts`.
 */
import { bus } from "../core/events";
import { match } from "../core/game";
import { isAutoplay } from "../core/debug";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { recordMinigameOutcome, unlockSticker, type StickerDef } from "./profile";

let installed = false;

function isLocalHuman(pid: number): boolean {
  return match.players[pid]?.controller === "local";
}

function announceSticker(def: StickerDef | null): void {
  if (!def || isAutoplay()) return;
  ui.toast(`${def.icon} Sticker Unlocked: ${def.title} (+${def.ticketReward} Tickets!)`, {
    durationMs: 3200,
  });
  audio.sfx.play("fanfare.win");
}

export function installProgressionListener(): void {
  if (installed) return;
  installed = true;

  let turnDiceAccum = 0;
  let turnDicePlayer = -1;

  bus.on("turn:start", ({ player }) => {
    turnDiceAccum = 0;
    turnDicePlayer = player;
  });

  bus.on("dice:land", ({ player, face }) => {
    if (isAutoplay() || !isLocalHuman(player)) return;
    if (player !== turnDicePlayer) {
      turnDicePlayer = player;
      turnDiceAccum = 0;
    }
    turnDiceAccum += face;
    if (turnDiceAccum >= 15) {
      const r = unlockSticker("high_roller");
      if (r.newlyUnlocked) announceSticker(r.def);
    }
  });

  bus.on("star:buy", ({ player, bought }) => {
    if (isAutoplay() || !isLocalHuman(player)) return;
    const s1 = unlockSticker("first_star");
    if (s1.newlyUnlocked) announceSticker(s1.def);
    if (bought >= 2) {
      const s2 = unlockSticker("star_bundle");
      if (s2.newlyUnlocked) announceSticker(s2.def);
    }
  });

  bus.on("stamp:jackpot", ({ player }) => {
    if (isAutoplay() || !isLocalHuman(player)) return;
    const r = unlockSticker("stamp_jackpot");
    if (r.newlyUnlocked) announceSticker(r.def);
  });

  bus.on("squeeze:hug", ({ players }) => {
    if (isAutoplay() || !players.some(isLocalHuman)) return;
    const r = unlockSticker("group_hug");
    if (r.newlyUnlocked) announceSticker(r.def);
  });

  bus.on("hidden:block", ({ player }) => {
    if (isAutoplay() || !isLocalHuman(player)) return;
    const r = unlockSticker("hidden_block");
    if (r.newlyUnlocked) announceSticker(r.def);
  });

  bus.on("minigame:end", ({ winner }) => {
    if (isAutoplay()) return;
    const mgId = match.lastMinigameId;
    if (!mgId) return;
    const localWon = winner >= 0 && isLocalHuman(winner);
    const res = recordMinigameOutcome(mgId, localWon);
    for (const def of res.unlockedStickers) announceSticker(def);
  });
}
