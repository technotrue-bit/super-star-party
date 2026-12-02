/**
 * SUPER STAR PARTY — minigame screen ('minigame').
 *
 * Runs one minigame round end to end:
 *   enter()  -> read the pending entry (set by the turn loop) and build the
 *               arena: lights, party floor, the 4 live avatars, arena
 *               camera, minigame_intro, 3-2-1-GO countdown (minigame.count
 *               per tick, minigame.go + flash on GO), then the minigame
 *               runs with minigame_a/minigame_b (chosen by genre).
 *   update() -> countdown -> minigame.update(dt) -> on ctx.finish(ranking):
 *               RESULTS phase — payout (each winning player, full pot), minigame:end emit,
 *               fanfare + confetti + winner banner, characters cheer/sulk,
 *               rank popup, ~3.5s later auto-return to the board (the turn
 *               loop resumes its minigame round on re-entry).
 *   exit()   -> minigame.teardown(), dispose characters, sweep every scene
 *               object added since enter, clear UI + listeners, stop music.
 *
 * Robustness: with no pending minigame (or no match) enter() bails straight
 * back to the board, and an unresolvable minigame id does the same — the
 * turn loop's resume path keeps the match moving either way.
 *
 * Determinism: each minigame draws from a mulberry32 stream mixed from
 * match.seed, match.turn, and that minigame's index within the turn.
 * The index is the id's place in match.minigameDice for this turn.
 * A repeat visit keeps its place. Index 0 is the first minigame, so its
 * stream matches seed and turn alone. A later deal on that turn, such as
 * a duel, gets the next index.
 * The VS splash uses a separate stream mixed from the seed. Music follows
 * genre. Countdown and results advance on dt. performance.now only times
 * the coin-count tween. Gameplay does not call Math.random.
 */
import { isFreeplay } from "../game/freeplay";
import * as THREE from "three";
import { world } from "../main";
import { palette, hex } from "@ssp/shared/palette";
import { settings } from "../config/settings";
import { match, startMatch } from "../core/game";
import { playerLabel, seatLabels, youGrammar } from "../ui/labels";
import { mountSeatTags, type SeatTagSeat, type SeatTags } from "@ssp/shared/minigame/seatTags";
import { mulberry32, rng } from "../core/rng";
import { bus } from "../core/events";
import { audio } from "../audio/audioEngine";
import { ui } from "../ui/kit";
import { characterColor } from "@ssp/shared/characters/roster";
import { createCharacter, type Character } from "@ssp/shared/characters/characterFactory";
import { awardMinigameResult, playerCoins, resolveMinigameCoinWinners } from "../game/economy";
import { isAutoplay } from "../core/debug";
import {
  armTapCooldown,
  consumePendingMinigame,
  cpuSkill,
  loadMinigame,
  resetTapCooldown,
  setPendingMinigame,
  setPracticeBeat,
  stickGround,
  tapClockIsSim,
  tapCooldownRatio,
  tapReady,
  tickTapCooldown,
  type Minigame,
  type MinigameContext,
  type MinigameEntry,
} from "../minigames/framework";
import { minigameDescription, minigameEntry } from "../minigames/registry";
import { createScoreHud, type ScoreHud } from "@ssp/shared/minigame/scoreHud";
import type { MinigameInput, MinigamePad, MinigameRules } from "../minigames/framework";
import { prefersTouchControls } from "@ssp/shared/minigame/touchPad";
import { isContactMinigame, loadRapier } from "../physics/contact";
import { cpuPlayout, onlineMatch, partyAssist, setCpuPlayout } from "../net/mode";
import { isHost, publishMinigame } from "../net/session";
import type { Screen } from "./screenManager";
import { screens } from "./screenManager";
import { startResultsCeremony, type ResultsCeremony } from "./resultsCeremony";
import { createTouchPad, type TouchPad } from "@ssp/shared/minigame/touchPad";
import { onViewportChange } from "@ssp/shared/viewport";
import { createPadKeys, type PadKeys } from "@ssp/shared/minigame/padKeys";
import { clearFraming, makeLawnTexture, makeSkyTexture, reframe } from "@ssp/shared/minigame/framing";
import { roundSeed, type MgResult, type MgStart } from "@ssp/contract";
import { getEffectsQuality } from "../render/postFx";
import { isolatedFor } from "../minigameHost/flag";
import { loadHost, loadedHost } from "../minigameHost/lazy";

/* ------------------------------------------------------------------ */
/*  Scoped styles (injected once; every color from the palette)        */
/* ------------------------------------------------------------------ */

let stylesInjected = false;

function injectMinigameStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  if (document.getElementById("ssp-minigame-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-minigame-styles";
  style.textContent = `
.ssp-mg-count { position:fixed; left:50%; top:36%; transform:translateX(-50%); font-size:112px; font-weight:700; color:${palette.sun}; text-shadow:6px 6px 0 ${palette.ink}, 10px 10px 0 rgba(43,29,78,.35); z-index:80; pointer-events:none; user-select:none; line-height:1; }
.ssp-mg-count--pop { animation:sspMgPop .55s cubic-bezier(.34,1.56,.64,1); }
@keyframes sspMgPop { 0% { transform:translateX(-50%) scale(.2) rotate(-10deg); opacity:0; } 100% { transform:translateX(-50%) scale(1) rotate(0deg); opacity:1; } }
.ssp-mg-count--go { color:${palette.mint}; }
.ssp-mg-count--out { opacity:0; transform:translateX(-50%) scale(1.15); transition:opacity 200ms ease-out, transform 200ms ease-out; }
.ssp-mg-flash { position:fixed; inset:0; pointer-events:none; z-index:79; opacity:0; }
.ssp-mg-results { display:flex; flex-direction:column; gap:8px; text-align:left; font-size:17px; }
.ssp-mg-results__row { background:${palette.cream}; border:3px solid ${palette.ink}; border-radius:14px; padding:8px 12px; box-shadow:0 3px 0 ${palette.ink}; }
.ssp-mg-results__row--win { background:${palette.sun}; font-weight:700; }
.ssp-mg-goal {
  position: fixed; left: 50%; top: calc(72px + env(safe-area-inset-top, 0px));
  transform: translateX(-50%);
  z-index: 76; pointer-events: none;
  max-width: min(92vw, 420px);
  padding: 8px 14px;
  border-radius: 999px;
  background: ${palette.ink};
  color: ${palette.cream};
  border: 3px solid ${palette.cream};
  box-shadow: 0 4px 0 ${palette.ink};
  font-family: Fredoka, sans-serif;
  font-size: 16px; font-weight: 700; letter-spacing: 0.01em;
  text-align: center; line-height: 1.25;
  display: none;
}
.ssp-mg-goal--on { display: block; }
.ssp-mg-practice {
  position: fixed; left: 50%; top: calc(14px + env(safe-area-inset-top, 0px));
  transform: translateX(-50%); z-index: 77; pointer-events: none;
  padding: 6px 14px; border-radius: 999px; width: max-content; max-width: min(94vw, 460px);
  background: ${palette.sun}; color: ${palette.ink};
  border: 3px solid ${palette.ink}; box-shadow: 0 4px 0 ${palette.ink};
  font-family: Fredoka, sans-serif; font-size: 15px; font-weight: 700; letter-spacing: 0.02em;
  text-align: center; line-height: 1.25;
}
.ssp-mg-practice--done { background: ${palette.mint}; }
/* A cream fingertip that shows the move on the phone pad. */
.ssp-mg-demo {
  position: fixed; z-index: 76; pointer-events: none;
  width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
  background: ${palette.cream}; border: 4px solid ${palette.ink};
  box-shadow: 0 3px 0 ${palette.ink}; opacity: 0.92;
}
.ssp-mg-demo--hold, .ssp-mg-demo--twin, .ssp-mg-demo--twin2, .ssp-mg-demo--dial { margin: 0; }
.ssp-mg-demo--hold {
  right: calc(57px + env(safe-area-inset-right, 0px)); bottom: calc(67px + env(safe-area-inset-bottom, 0px));
  animation: sspDemoHold 1.8s ease-in-out infinite;
}
@keyframes sspDemoHold {
  0%, 12% { transform: scale(1.25); }
  20%, 62% { transform: scale(0.85); box-shadow: 0 1px 0 ${palette.ink}; }
  74%, 100% { transform: scale(1.25) translateY(-10px); }
}
.ssp-mg-demo--swipe {
  left: 50%; top: 62%;
  animation: sspDemoSwipe 1.4s ease-in infinite;
}
@keyframes sspDemoSwipe {
  0% { transform: translateY(70px); opacity: 0; }
  15% { opacity: 0.92; }
  80% { transform: translateY(-190px); opacity: 0.92; }
  100% { transform: translateY(-230px); opacity: 0; }
}
.ssp-mg-demo--twin {
  bottom: calc(64px + env(safe-area-inset-bottom, 0px)); left: calc(52px + env(safe-area-inset-left, 0px));
  animation: sspDemoTwinA 1.6s ease-in-out infinite;
}
@keyframes sspDemoTwinA {
  0%, 40% { transform: scale(1.2); opacity: 0.92; }
  10%, 20% { transform: scale(0.8); }
  50% { transform: scale(1.2); opacity: 0; }
  100% { transform: scale(1.2); opacity: 0; }
}
.ssp-mg-demo--twin2 {
  bottom: calc(64px + env(safe-area-inset-bottom, 0px)); right: calc(52px + env(safe-area-inset-right, 0px));
  animation: sspDemoTwinB 1.6s ease-in-out infinite;
}
@keyframes sspDemoTwinB {
  0%, 50% { transform: scale(1.2); opacity: 0; }
  60%, 70% { transform: scale(0.8); opacity: 0.92; }
  80%, 95% { transform: scale(1.2); opacity: 0.92; }
  100% { transform: scale(1.2); opacity: 0; }
}
.ssp-mg-demo--dial {
  right: calc(80px + env(safe-area-inset-right, 0px)); bottom: calc(90px + env(safe-area-inset-bottom, 0px));
  animation: sspDemoDial 1.8s linear infinite;
}
@keyframes sspDemoDial {
  from { transform: rotate(0deg) translateY(-62px) rotate(0deg); }
  to { transform: rotate(360deg) translateY(-62px) rotate(-360deg); }
}
.ssp-mg-demo--draw {
  left: 50%; top: 52%;
  animation: sspDemoDraw 2s ease-in-out infinite;
}
@keyframes sspDemoDraw {
  0% { transform: translate(-90px, 40px); opacity: 0; }
  10% { opacity: 0.92; }
  30% { transform: translate(-40px, -50px); }
  55% { transform: translate(20px, 30px); }
  80% { transform: translate(90px, -40px); opacity: 0.92; }
  100% { transform: translate(100px, -30px); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .ssp-mg-demo { animation: none !important; }
}
.ssp-seat-tags { position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 74; pointer-events: none; }
.ssp-seat {
  position: fixed; left: 0; top: 0; width: max-content; pointer-events: none;
  display: none; color: ${palette.sun}; will-change: transform;
}
.ssp-seat--on { display: block; }
.ssp-seat--hide { visibility: hidden; }
.ssp-seat__stack {
  position: relative; transform: translate(-50%, -100%);
  display: flex; flex-direction: column; align-items: center;
}
.ssp-seat--edge .ssp-seat__stack { transform: translate(-50%, -50%); }
.ssp-seat__pill {
  background: ${palette.ink};
  color: ${palette.cream};
  border: 3px solid var(--ssp-seat, ${palette.sun});
  border-radius: 999px;
  padding: 2px 8px;
  font-family: Fredoka, sans-serif;
  font-size: 13px; font-weight: 700; letter-spacing: 0.08em;
  box-shadow: 0 2px 0 ${palette.ink};
  white-space: nowrap;
}
.ssp-seat--peer .ssp-seat__pill { background: var(--ssp-seat, ${palette.sun}); color: ${palette.ink}; border-color: ${palette.ink}; }
.ssp-seat__down { width: 0; height: 0;
  border-left: 8px solid transparent; border-right: 8px solid transparent;
  border-top: 12px solid currentColor;
  filter: drop-shadow(0 2px 0 ${palette.ink});
}
.ssp-seat--edge .ssp-seat__down { display: none; }
.ssp-seat__arrow { display: none; width: 0; height: 0;
  border-left: 10px solid transparent; border-right: 10px solid transparent;
  border-bottom: 16px solid currentColor;
  filter: drop-shadow(0 2px 0 ${palette.ink});
}
.ssp-seat--edge .ssp-seat__arrow { display: block; }
`;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/*  VS splash styles (injected once)                                   */
/* ------------------------------------------------------------------ */

let vsStylesInjected = false;

function injectVsSplashStyles(): void {
  if (vsStylesInjected) return;
  vsStylesInjected = true;
  if (document.getElementById("ssp-vs-splash-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-vs-splash-styles";
  style.textContent = `
    .ssp-vs-root { position:fixed; inset:0; z-index:88; pointer-events:none; overflow:hidden; }
    .ssp-vs-rect { position:absolute; bottom:0; left:0; width:100%; height:100%; }
    .ssp-vs-rect--a { background:linear-gradient(180deg, transparent 0%, ${palette.berry}22 100%); }
    .ssp-vs-rect--b { background:linear-gradient(180deg, transparent 0%, ${palette.sun}18 100%); }
    .ssp-vs-title {
      position:absolute; left:4vw; right:4vw; top:22%;
      font-size:clamp(30px, 9vw, 72px); font-weight:700; color:${palette.white};
      text-align:center; white-space:normal; overflow-wrap:anywhere; text-wrap:balance; line-height:1.05;
      text-shadow:0 3px 0 ${palette.ink}, 3px 0 0 ${palette.ink}, -3px 0 0 ${palette.ink}, 0 -3px 0 ${palette.ink},
        2px 2px 0 ${palette.ink}, -2px 2px 0 ${palette.ink}, 2px -2px 0 ${palette.ink}, -2px -2px 0 ${palette.ink},
        0 6px 0 ${palette.ink};
      letter-spacing:1px;
    }
    .ssp-vs-vs {
      position:absolute; left:50%; top:52%; transform:translateX(-50%) translateY(-50%);
      font-size:clamp(40px, 12vw, 96px); font-weight:700; color:${palette.sun};
      text-shadow:0 3px 0 ${palette.ink}, 3px 0 0 ${palette.ink}, -3px 0 0 ${palette.ink}, 0 -3px 0 ${palette.ink},
        2px 2px 0 ${palette.ink}, -2px 2px 0 ${palette.ink}, 2px -2px 0 ${palette.ink}, -2px -2px 0 ${palette.ink},
        0 7px 0 ${palette.ink};
      letter-spacing:2px;
    }
    .ssp-vs-player {
      position:absolute; width:clamp(44px, 13vw, 80px); height:clamp(44px, 13vw, 80px);
      border-radius:50%; border:3px solid ${palette.ink};
      display:flex; align-items:center; justify-content:center;
      font-weight:700; font-size:clamp(20px, 5vw, 36px); color:${palette.ink};
      box-shadow:0 3px 0 ${palette.ink};
      will-change: transform, opacity;
    }
    .ssp-vs-player--highlight { animation: sspVsPulse 0.9s ease-in-out infinite alternate; }
    @keyframes sspVsPulse { 0% { box-shadow:0 3px 0 ${palette.ink}, 0 0 0 0 rgba(255,210,63,0.7); } 100% { box-shadow:0 3px 0 ${palette.ink}, 0 0 0 8px rgba(255,210,63,0); } }
    .ssp-vs-badge {
      position:absolute; bottom:-10px; left:50%; transform:translateX(-50%);
      background:${palette.cream}; border:2px solid ${palette.ink}; border-radius:8px;
      padding:1px 6px; font-size:clamp(9px, 2vw, 13px); font-weight:700; color:${palette.ink};
      white-space:nowrap; line-height:1.2;
    }
  `;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Keep only valid, unique player ids (winner must be a real player). */
function cleanRanking(ranking: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const id of ranking) {
    if (!Number.isInteger(id)) continue;
    if (seen.has(id)) continue;
    if (!match.players[id]) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  VS splash — presentation-only layer (deterministic, pre-countdown) */
/* ------------------------------------------------------------------ */

const VS_TOTAL = 1.7; // total splash duration (s) — fits the 1.4-1.9s target
const VS_STAGGER = 0.18; // stagger between element pop-ins (s)
const VS_SKIP_DELAY = 0.6; // earliest a tap can skip the splash (s)

/**
 * Build the MP7-style VS splash overlay (game name + VS + 4 player pips).
 * Timing budget: VS_TOTAL seconds. Runs BEFORE the countdown timer starts,
 * so it adds no time to the playable budget. All randomness comes from a
 * dedicated seeded presentation stream (never ctx.rng / gameplay rng).
 */
function buildVsSplash(self: MgScreenState, mgName: string, themeColor: string): void {
  injectVsSplashStyles();
  const players = self._ctx?.players ?? match.players.map((p) => ({
    id: p.id, kind: p.kind, name: p.name, color: characterColor(p.kind),
    controller: p.controller,
  }));
  const seedFn = mulberry32(0x5eed ^ ((match.seed * 2654435761) >>> 0));

  // Root container
  const root = document.createElement("div");
  root.className = "ssp-vs-root";
  root.setAttribute("data-vs-name", mgName);
  document.body.appendChild(root);

  // Background accent rects (two soft color bands, animated via CSS)
  const rectA = document.createElement("div");
  rectA.className = "ssp-vs-rect ssp-vs-rect--a";
  root.appendChild(rectA);
  const rectB = document.createElement("div");
  rectB.className = "ssp-vs-rect ssp-vs-rect--b";
  root.appendChild(rectB);

  // Game name title — palette-colored per theme. Spans the width (left/right
  // insets) and wraps, so the pop-in's transform never pushes it off-screen.
  const titleEl = document.createElement("div");
  titleEl.className = "ssp-vs-title";
  titleEl.dataset.sspHeadline = "vs";
  titleEl.style.color = themeColor || palette.white;
  titleEl.textContent = mgName;
  root.appendChild(titleEl);

  // VS card
  const vsEl = document.createElement("div");
  vsEl.className = "ssp-vs-vs";
  vsEl.textContent = "VS";
  root.appendChild(vsEl);

  // Player pips — 4-PLAYER free-for-all layout
  const positions = [
    { x: 20, y: 70 }, { x: 55, y: 70 }, { x: 20, y: 82 }, { x: 55, y: 82 },
  ];
  const pipEls: HTMLDivElement[] = [];
  for (let i = 0; i < 4; i++) {
    const p = players[i];
    if (!p) continue;
    const el = document.createElement("div");
    el.className = "ssp-vs-player";
    const bg = p.color || palette.white;
    el.style.background = `radial-gradient(circle at 32% 28%, rgba(255,255,255,.55) 0%, rgba(255,255,255,0) 50%), linear-gradient(180deg, ${bg} 0%, ${bg} 100%)`;
    el.style.left = `${positions[i].x}vw`;
    el.style.top = `${positions[i].y}vh`;
    el.textContent = (match.players[p.id]?.name || p.name || "?")[0]?.toUpperCase() ?? "?";
    const badge = document.createElement("div");
    badge.className = "ssp-vs-badge";
    badge.textContent = playerLabel(p.id) || p.name || "?";
    el.appendChild(badge);
    root.appendChild(el);
    pipEls.push(el);
  }

  // Staggered pop-in animation (seeded so placement is deterministic)
  const popIn = (el: HTMLElement, delay: number, startScale = 0.2, startOpacity = 0, startY = 20) => {
    el.style.opacity = String(startOpacity);
    el.style.transform = el.style.transform.replace(/scale\([^)]*\)/, "").trim() +
      ` scale(${startScale}) translateY(${startY}px)`;
    try {
      el.animate(
        [
          { opacity: startOpacity, transform: `scale(${startScale}) translateY(${startY}px)` },
          { opacity: 1, transform: "scale(1.08) translateY(-3px)", offset: 0.7 },
          { opacity: 1, transform: "scale(1) translateY(0)" },
        ],
        { duration: 380, delay: delay * 1000, easing: "cubic-bezier(.34,1.56,.64,1)", fill: "both" }
      );
    } catch {
      el.style.opacity = "1";
    }
  };

  // Title pops first, then VS, then staggered player pips
  popIn(titleEl, VS_STAGGER * 0, 0.3, 0, 30);
  popIn(vsEl, VS_STAGGER * 1.5, 0.1, 0, 0);
  // VS pulse emphasis
  try {
    vsEl.animate(
      [{ transform: "translateX(-50%) translateY(-50%) scale(1)" },
       { transform: "translateX(-50%) translateY(-50%) scale(1.18)", offset: 0.4 },
       { transform: "translateX(-50%) translateY(-50%) scale(1)" }],
      { duration: 520, delay: VS_STAGGER * 1500, easing: "ease-out", fill: "both" }
    );
  } catch { /* */ }
  for (let i = 0; i < pipEls.length; i++) {
    const delay = VS_STAGGER * (2.5 + i * 0.6 + seedFn() * 0.3);
    popIn(pipEls[i], delay, 0.2, 0, 18);
  }

  // Highlight ring on the local seat's pip.
  const localPip = players.findIndex((p) => p?.controller === "local");
  const pip = pipEls[localPip >= 0 ? localPip : 0];
  if (pip) {
    setTimeout(() => pip.classList.add("ssp-vs-player--highlight"), VS_STAGGER * 2500);
  }

  // Store cleanup handle
  self._vsTimer = window.setTimeout(() => {
    self._vsTimer = undefined;
    if (root.isConnected) root.remove();
  }, (VS_TOTAL + 0.3) * 1000);

  // Stash for skip handler
  (self as unknown as { _vsRoot?: HTMLDivElement })._vsRoot = root;
}

/** Dispose every mesh geometry/material under a root (idempotent). */
function disposeObj(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) m.dispose();
  });
}

/* ------------------------------------------------------------------ */
/*  HUD coin rolling count-up — board chip tween when board reappears  */
/* ------------------------------------------------------------------ */
/* The board HUD is torn down while the minigame/ceremony run. We read
 * the TRUE payout delta from the economy and tween the board's coin chip
 * when it re-materialises — the board screen creates its HUD AFTER
 * minigameScreen.exit() runs (during the wipe's onCover), so we poll via
 * RAF until the chip element exists. No gameplay rng is touched.
 *
 * hud.update() (called by the board's turn-loop refreshHud) sets
 * coinsEl.textContent unconditionally every call. To make the count-up
 * actually visible we temporarily intercept textContent on the target
 * element so hud.update() can't clobber the rolling value mid-tween.
 * The original accessor is restored when the tween completes. */
let _hudCoinName: string | null = null;
let _hudCoinFrom = 0;
let _hudCoinTo = 0;
let _hudCoinRAF: number | null = null;
let _hudCoinStart = 0;
let _hudTweenEl: HTMLElement | null = null;
let _hudOrigDesc: PropertyDescriptor | null = null;
let _hudTweenActive = false;

function tweenHudCoins(name: string /* chip data-hud-player id */, from: number, to: number): void {
  if (from === to) return;
  _hudCoinName = name;
  _hudCoinFrom = from;
  _hudCoinTo = to;
  _hudCoinStart = performance.now();
  if (_hudCoinRAF) cancelAnimationFrame(_hudCoinRAF);
  _hudCoinRAF = requestAnimationFrame(tweenHudCoinsStep);
}

function tweenHudCoinsStep(): void {
  if (!_hudCoinName) return;
  if (performance.now() - _hudCoinStart > 8_000) {
    _hudCoinName = null;
    _hudCoinRAF = null;
    return;
  }
  const chips = document.querySelectorAll(".ssp-hud-chip");
  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i] as HTMLElement;
    if (chip.dataset.hudPlayer === _hudCoinName) {
      const coinEl = chip.querySelector('[aria-label="coins"]') as HTMLElement | null;
      if (coinEl) {
        _hudCoinName = null;
        _hudCoinRAF = null;
        /* The board HUD is created during the wipe's onCover (inside
         * boardScreen.enter) — but the board isn't visible until the wipe
         * finishes (~250ms). Delay the tween start so the rolling count-up
         * plays out on-screen rather than during the wipe. */
        let settle = 15; // ≈250 ms at 60 fps
        const go = (): void => {
          settle--;
          if (settle > 0) {
            requestAnimationFrame(go);
          } else {
            startCoinTween(coinEl, _hudCoinFrom, _hudCoinTo);
          }
        };
        requestAnimationFrame(go);
        return;
      }
    }
  }
  _hudCoinRAF = requestAnimationFrame(tweenHudCoinsStep);
}

function startCoinTween(el: HTMLElement, from: number, to: number): void {
  const start = performance.now();
  const dur = 500; // <= 0.6s per contract
  const eased = (p: number) => 1 - Math.pow(1 - p, 3);
  let tweenVal = from;
  _hudTweenActive = true;
  _hudTweenEl = el;

  // Temporarily intercept textContent so hud.update()'s unconditional
  // write can't clobber the rolling count-up. Restore on completion.
  let origDesc: PropertyDescriptor | undefined;
  try {
    let proto: object | null = el;
    while ((proto = Object.getPrototypeOf(proto))) {
      const d = Object.getOwnPropertyDescriptor(proto, "textContent");
      if (d && (d.get || d.set)) { origDesc = d; break; }
    }
    _hudOrigDesc = origDesc || null;
    Object.defineProperty(el, "textContent", {
      configurable: true,
      get: () => String(tweenVal),
      set: () => { /* tween owns display during count-up */ },
    });
    // Seed the DOM's underlying text node so the browser paints the starting
    // value (the getter drives reads, but render comes from text nodes).
    el.innerHTML = String(from);
  } catch {
    _hudOrigDesc = null; /* interception unavailable — fall through to direct set */
  }

  const tick = (t: number): void => {
    if (!el.isConnected || !_hudTweenActive) {
      finishTween(el, to);
      return;
    }
    const p = Math.min(1, (t - start) / dur);
    tweenVal = Math.round(from + (to - from) * eased(p));
    // Update the DOM via innerHTML (bypasses our textContent interceptor's
    // no-op setter, creating a real text-node mutation the browser will paint).
    // hud.update()'s writes still hit the no-op textContent setter.
    el.innerHTML = String(tweenVal);
    if (p < 1) {
      requestAnimationFrame(tick);
    } else {
      finishTween(el, to);
    }
  };
  requestAnimationFrame(tick);

  function finishTween(el: HTMLElement, finalVal: number): void {
    _hudTweenActive = false;
    _hudTweenEl = null;
    try {
      if (_hudOrigDesc) Object.defineProperty(el, "textContent", _hudOrigDesc);
      else Reflect.deleteProperty(el, "textContent"); // fall back to prototype accessor
    } catch { /* */ }
    _hudOrigDesc = null;
    el.innerHTML = String(finalVal);
  }
}

/** Cancel any in-flight HUD coin tween and restore the element's
 *  original textContent accessor so the board HUD is fully functional. */
function cancelHudCoinsTween(): void {
  if (_hudCoinRAF) cancelAnimationFrame(_hudCoinRAF);
  _hudCoinRAF = null;
  _hudCoinName = null;
  if (_hudTweenActive && _hudTweenEl && _hudOrigDesc) {
    _hudTweenActive = false;
    try {
      Object.defineProperty(_hudTweenEl, "textContent", _hudOrigDesc);
    } catch { /* */ }
    _hudOrigDesc = null;
    _hudTweenEl = null;
  }
}

/* ------------------------------------------------------------------ */
/*  Screen state                                                       */
/* ------------------------------------------------------------------ */

/** Held-key identity: Shift and caps lock must not split a press from its release. */
const heldKeyId = (key: string): string => (key === "Enter" ? " " : key.length === 1 ? key.toLowerCase() : key);

/** "isolated": engine split S3 (`?mgIsolate=1`), the round runs in the sandboxed iframe. */
type MgPhase = "vs-splash" | "countdown" | "practice" | "go" | "play" | "results" | "isolated";

/**
 * What the `__SSP__.mgProbe()` debug hook reads. Written by the screen,
 * never read by gameplay. `inputs` is filled by the hidden control_lab game
 * and emptied at the start of every round.
 */
export const mgProbeState: {
  phase: string;
  id: string | null;
  ranking: number[] | null;
  inputs: string[];
} = { phase: "", id: null, ranking: null, inputs: [] };

function markPhase(phase: MgPhase): void {
  document.body.dataset.mgPhase = phase;
  mgProbeState.phase = phase;
}

interface MgScreenState {
  _active?: boolean;
  /** Engine split S3: this round runs in the isolated runtime (`?mgIsolate=1` + a ported game). */
  _iso?: boolean;
  /** The contract `start` for the isolated round, built with the arena. */
  _isoStart?: Omit<MgStart, "type" | "v">;
  _minigame?: Minigame;
  _ctx?: MinigameContext;
  _chars?: Character[];
  _phase?: MgPhase;
  _countdownT?: number;
  _tick?: number;
  _playT?: number;
  _finished?: boolean;
  _ranking?: number[];
  /** Winning side. Unset means free-for-all: pay ranking[0] only. */
  _coinWinners?: number[];
  _resultsT?: number;
  _presented?: boolean;
  _existing?: Set<THREE.Object3D>;
  _present: () => void;
  _beginPlay: () => void;
  _countEl?: HTMLDivElement;
  _flashEl?: HTMLDivElement;
  _ceremony?: ResultsCeremony | null;
  _ceremonyDone?: boolean;
  _onPointerDown?: (e: PointerEvent) => void;
  _onPointerMove?: (e: PointerEvent) => void;
  _onPointerUp?: (e: PointerEvent) => void;
  _onKeyDown?: (e: KeyboardEvent) => void;
  _onKeyUp?: (e: KeyboardEvent) => void;
  _onBlur?: () => void;
  /** Keyboard and mouse mapping for the game's control pad. Unset for tap and steer games. */
  _padKeys?: PadKeys;
  /**
   * Pad keys physically down before play begins (key, as pressed). A key still
   * down at GO is fed to the pad as a fresh press (see _beginPlay).
   */
  _heldKeys?: Map<string, string>;
  /** Phone pads: a finger still down at GO starts its hold or button then. */
  _touchGo?: () => void;
  _touch?: TouchPad;
  _hud?: ScoreHud;
  _practiceEl?: HTMLDivElement;
  /** The pad lesson: keys feeding the practice recorder, and what it has seen. */
  _practiceKeys?: PadKeys;
  _practiceLearn?: PracticeLearn;
  /** Seconds since the lesson was learned (undefined while it is not). */
  _practiceDoneT?: number;
  _demoEls?: HTMLDivElement[];
  _goalEl?: HTMLDivElement;
  _seatTags?: SeatTags;
  _seatMark?: THREE.Group;
  _pose?: { ch: Character; x: number; y: number; z: number }[];
  _stickX?: number;
  _stickY?: number;
  _practiceKey?: { x: number; z: number } | null;
  _practiceKeyT?: number;
  _practiceT?: number;
  _goT?: number;
  _bursts?: { mesh: THREE.Mesh; life: number }[];
  _vsT?: number;
  _vsSkip?: boolean;
  _vsSeed?: () => number;
  _vsTimer?: number;
  _vsPointerX?: number;
  _vsPointerY?: number;
  /** Shared camera + scene look found on enter, put back on exit. */
  _saved?: {
    fov: number;
    pos: THREE.Vector3;
    quat: THREE.Quaternion;
    background: THREE.Scene["background"];
    fog: THREE.Scene["fog"];
  };
  _sky?: THREE.Texture;
  _lawn?: THREE.Texture;
  _offResize?: () => void;
  /** Body children present before the arena was built (minigame HUDs are the rest). */
  _domExisting?: Set<Element>;
  /** Minigame HUD elements hidden for the results scene, with their old visibility. */
  _domHidden?: { el: HTMLElement; vis: string }[];
}

const COUNT_TICKS = ["3", "2", "1"];
const PRACTICE_SEC = 3.2;
const GO_BEAT = 0.48;
const GOAL_HOLD = 4.2;

/** Autoplay, party assist, and online rooms skip the lesson so timing stays put. */
function skipPracticeBeat(): boolean {
  return isAutoplay() || partyAssist() || onlineMatch() || cpuPlayout();
}

/** What the player must do once to learn a pad. */
const PRACTICE_DIAL_RAD = Math.PI;
/** How long "NICE!" shows once the lesson is learned, in seconds. */
const PRACTICE_NICE_SEC = 0.5;

/** The practice prompt for a control pad (a tap or steer game keeps the generic one). */
function padPrompt(mg: Minigame): string | null {
  switch (mg.pad) {
    case "hold":
      return "HOLD to charge, LET GO to throw";
    case "swipe":
      return "SWIPE to flick";
    case "twin":
      return `Tap ${mg.padLabels?.a ?? "A"} and ${mg.padLabels?.b ?? "B"}`;
    case "dial":
      return "Spin the WHEEL";
    case "draw":
      return "DRAW a path";
    default:
      return null;
  }
}

/** Pad calls seen in practice. A pad is learned when its action is done once. */
interface PracticeLearn {
  calls: Required<Pick<MinigameInput, "hold" | "swipe" | "button" | "dial" | "draw">>;
}

function createPracticeLearn(pad: MinigamePad, onLearned: () => void): PracticeLearn {
  let learned = false;
  const learn = (): void => {
    if (learned) return;
    learned = true;
    onLearned();
  };
  const twin = { a: false, b: false };
  let turned = 0;
  return {
    calls: {
      // Press and let go.
      hold: (down) => {
        if (pad === "hold" && !down) learn();
      },
      swipe: () => {
        if (pad === "swipe") learn();
      },
      // Both buttons, each pressed once, in either order.
      button: (which, down) => {
        if (pad !== "twin" || !down) return;
        twin[which] = true;
        if (twin.a && twin.b) learn();
      },
      // Half a turn either way.
      dial: (deltaRad) => {
        if (pad !== "dial") return;
        turned += Math.abs(deltaRad);
        if (turned >= PRACTICE_DIAL_RAD) learn();
      },
      // One stroke, lifted.
      draw: (phase) => {
        if (pad === "draw" && phase === "end") learn();
      },
    },
  };
}

function teachKeys(mg: Minigame): string {
  if (mg.rules?.keys?.length) return mg.rules.keys.join("  ·  ");
  const parts: string[] = [];
  if (mg.steer) parts.push("WASD move");
  if (mg.tap) parts.push(`Space = ${mg.tap}`);
  return parts.join("  ·  ");
}

function keyDirFrom(action: string): { x: number; z: number } | null {
  if (action === "up") return { x: 0, z: -1 };
  if (action === "down") return { x: 0, z: 1 };
  if (action === "left") return { x: -1, z: 0 };
  if (action === "right") return { x: 1, z: 0 };
  return null;
}

function localSeat(self: MgScreenState): { index: number; color: string; char: Character | undefined } {
  const players = self._ctx?.players ?? [];
  const found = players.findIndex((p) => p.controller === "local");
  const index = found >= 0 ? found : 0;
  return {
    index,
    color: players[index]?.color ?? palette.sun,
    char: self._chars?.[index],
  };
}

function ensureGoal(self: MgScreenState): void {
  if (self._goalEl?.isConnected) return;
  const el = document.createElement("div");
  el.className = "ssp-mg-goal";
  el.setAttribute("data-mg-goal", "");
  document.body.appendChild(el);
  self._goalEl = el;
}

function applyTeach(self: MgScreenState): void {
  const mg = self._minigame;
  if (!mg) return;
  ensureGoal(self);
  if (self._goalEl) {
    self._goalEl.textContent = mg.goal;
    self._goalEl.dataset.mgGoal = mg.goal;
    self._goalEl.classList.add("ssp-mg-goal--on");
  }
  self._touch?.configure({
    verb: mg.tap,
    steer: mg.steer,
    keys: teachKeys(mg),
    repeat: mg.tapRepeat === true,
    grid: mg.steerGrid === true,
    touchVerb: mg.tapOnTouch !== false,
    pad: mg.pad,
    padLabels: mg.padLabels,
    holdMax: mg.holdMax,
  });
}

function ensureMarker(self: MgScreenState): void {
  const seat = localSeat(self);
  const ch = seat.char;
  if (!ch || self._seatTags) return;
  const color = hex(seat.color);
  const group = new THREE.Group();
  group.name = "ssp-seat-mark";
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.86, 28),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  group.add(ring);
  ch.group.add(group);
  self._seatMark = group;

  // Seats come from match.players: ctx.players are forced to cpu under cpuPlayout.
  const labels = seatLabels(match.players, onlineMatch());
  const anyLocal = match.players.some((p) => p.controller === "local");
  const seats: SeatTagSeat[] = [];
  match.players.forEach((p, index) => {
    const lab = labels[index];
    if (!lab?.human) return;
    const you = anyLocal ? lab.you : index === seat.index;
    seats.push({
      id: p.id,
      index,
      color: characterColor(p.kind),
      text: you ? "YOU" : lab.short.toUpperCase(),
      you,
    });
  });
  self._seatTags = mountSeatTags({ chars: self._chars ?? [], camera: world.camera, seats });
}

function snapshotPose(self: MgScreenState): void {
  self._pose = (self._chars ?? []).map((ch) => ({
    ch,
    x: ch.group.position.x,
    y: ch.group.position.y,
    z: ch.group.position.z,
  }));
}

function restorePose(self: MgScreenState): void {
  for (const pose of self._pose ?? []) {
    pose.ch.group.position.set(pose.x, pose.y, pose.z);
  }
  self._pose = undefined;
}

/**
 * Practice steering turns the avatar to face the way the player pushes.
 * It never walks: nobody leaves their start spot before GO.
 */
function tickPracticeMove(self: MgScreenState, dt: number): void {
  const ch = localSeat(self).char;
  const cam = world.camera;
  if (!ch || !cam) return;
  self._practiceKeyT = (self._practiceKeyT ?? 0) + dt;
  if ((self._practiceKeyT ?? 0) > 0.35) self._practiceKey = null;
  const analog = stickGround(cam, self._stickX ?? 0, self._stickY ?? 0);
  const dir = analog ?? self._practiceKey;
  if (!dir) return;
  ch.setFacing(Math.atan2(dir.x, dir.z));
}

function spawnBurst(self: MgScreenState): void {
  const scene = self._ctx?.scene;
  const ch = localSeat(self).char;
  if (!scene || !ch) return;
  const color = hex(localSeat(self).color);
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.34, 18),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  const at = new THREE.Vector3();
  ch.group.getWorldPosition(at);
  mesh.position.set(at.x, 0.16, at.z);
  scene.add(mesh);
  if (!self._bursts) self._bursts = [];
  self._bursts.push({ mesh, life: 0.28 });
}

function tickBursts(self: MgScreenState, dt: number): void {
  const list = self._bursts;
  if (!list || list.length === 0) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const burst = list[i];
    burst.life -= dt;
    const k = 1 - Math.max(0, burst.life) / 0.28;
    const scale = 1 + k * 2.4;
    burst.mesh.scale.setScalar(scale);
    const mat = burst.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.max(0, 1 - k);
    if (burst.life <= 0) {
      burst.mesh.removeFromParent();
      burst.mesh.geometry.dispose();
      mat.dispose();
      list.splice(i, 1);
    }
  }
}

function teachTap(self: MgScreenState): void {
  const phase = self._phase;
  if (phase !== "practice" && phase !== "play") return;
  const mg = self._minigame;
  if (!mg?.tap) return;
  const wait = mg.tapCooldown ?? 0;
  if (wait > 0 && !tapReady()) {
    self._touch?.deny();
    return;
  }
  if (wait > 0) armTapCooldown(wait);
  self._touch?.pulse();
  spawnBurst(self);
  if (phase === "practice") {
    if (mg.tapSfx) self._ctx?.playSfx(mg.tapSfx, { volume: 0.45, rate: 1.12 });
    const ch = localSeat(self).char;
    const cam = world.camera;
    if (ch && cam) {
      const analog = stickGround(cam, self._stickX ?? 0, self._stickY ?? 0);
      const raw = analog ?? self._practiceKey ?? {
        x: Math.sin(ch.group.rotation.y),
        z: Math.cos(ch.group.rotation.y),
      };
      // Hop in place: a practice TAP never moves the avatar off its start spot.
      ch.setFacing(Math.atan2(raw.x, raw.z));
      ch.anim.jump();
    }
    return;
  }
  document.body.dataset.sspAction = "1";
  self._ctx?.input.key("confirm");
}

function showGo(self: MgScreenState): void {
  const el = self._countEl;
  if (el) {
    el.textContent = "GO!";
    el.classList.remove("ssp-mg-count--pop", "ssp-mg-count--go", "ssp-mg-count--out");
    void el.offsetHeight;
    el.classList.add("ssp-mg-count--pop", "ssp-mg-count--go");
  }
  audio.sfx.play("minigame.go");
  const flash = self._flashEl;
  if (flash) {
    flash.style.background = palette.mint;
    try {
      flash.animate(
        [{ opacity: 0 }, { opacity: 0.5, offset: 0.25 }, { opacity: 0 }],
        { duration: 500, easing: "ease-out" },
      );
    } catch {
      flash.style.opacity = "0";
    }
  }
}

function beginPractice(self: MgScreenState): void {
  setPracticeBeat(true);
  self._phase = "practice";
  self._practiceT = 0;
  self._practiceKey = null;
  self._practiceKeyT = 0;
  self._practiceDoneT = undefined;
  self._practiceKeys = undefined;
  self._practiceLearn = undefined;
  markPhase("practice");
  snapshotPose(self);
  ensureMarker(self);
  applyTeach(self);
  self._touch?.show();
  const pad = self._minigame?.pad;
  if (pad) {
    // A pad game has no TAP to try. Its own keys feed a recorder here, never the
    // game, and doing the action once ends the beat.
    const learn = createPracticeLearn(pad, () => learnedPractice(self));
    self._practiceLearn = learn;
    self._practiceKeys = createPadKeys(pad, () => learn.calls, undefined, self._minigame?.holdMax);
    showDemo(self, pad);
  }
  // A visible "practice" label with its own countdown, so GO never comes
  // out of nowhere.
  const badge = document.createElement("div");
  badge.className = "ssp-mg-practice";
  badge.dataset.mgPractice = "";
  document.body.appendChild(badge);
  self._practiceEl = badge;
  tickPracticeBadge(self);
}

function tickPracticeBadge(self: MgScreenState): void {
  const el = self._practiceEl;
  if (!el) return;
  const left = Math.max(1, Math.ceil(PRACTICE_SEC - (self._practiceT ?? 0)));
  const prompt = self._minigame ? padPrompt(self._minigame) : null;
  const text = self._practiceDoneT !== undefined
    ? "NICE! Got it"
    : `PRACTICE! ${prompt ?? "Try the controls"} · ${left}`;
  if (el.textContent !== text) el.textContent = text;
}

/** A fingertip that plays the move on the phone pad. Touch phones only. */
function showDemo(self: MgScreenState, pad: MinigamePad): void {
  hideDemo(self);
  if (!prefersTouchControls()) return;
  const kinds = pad === "twin" ? ["twin", "twin2"] : [pad];
  self._demoEls = kinds.map((kind) => {
    const el = document.createElement("div");
    el.className = `ssp-mg-demo ssp-mg-demo--${kind}`;
    el.dataset.mgDemo = pad;
    document.body.appendChild(el);
    return el;
  });
}

function hideDemo(self: MgScreenState): void {
  for (const el of self._demoEls ?? []) el.remove();
  self._demoEls = undefined;
}

/** The player did the action once: say so, then move on to GO after a beat. */
function learnedPractice(self: MgScreenState): void {
  if (self._phase !== "practice" || self._practiceDoneT !== undefined) return;
  self._practiceDoneT = 0;
  hideDemo(self);
  const badge = self._practiceEl;
  if (badge) {
    badge.dataset.mgPracticeDone = "1";
    badge.classList.add("ssp-mg-practice--done");
  }
  tickPracticeBadge(self);
  spawnBurst(self);
  localSeat(self).char?.anim.jump();
}

function beginGo(self: MgScreenState): void {
  setPracticeBeat(false);
  hideDemo(self);
  self._practiceEl?.remove();
  self._practiceEl = undefined;
  restorePose(self);
  self._phase = "go";
  // After the phase moves on, so a key still down ends quietly instead of "learning".
  self._practiceKeys?.release();
  self._practiceKeys = undefined;
  self._practiceLearn = undefined;
  self._practiceDoneT = undefined;
  self._goT = 0;
  self._practiceKey = null;
  markPhase("go");
  showGo(self);
}

function tickTeach(self: MgScreenState, dt: number): void {
  // In play a sim-clocked game ticks the cooldown from its fixed step.
  if (self._phase !== "play" || !tapClockIsSim()) tickTapCooldown(dt);
  self._touch?.setCooldown(tapCooldownRatio());
  tickBursts(self, dt);
  // In play the tags tick right after minigame.update instead.
  if (self._phase !== "play") self._seatTags?.tick();
}

// When the pre-screen was already shown (and clicked) while the board was still
// panning for "MINI GAME TIME", the enter() should skip re-showing the card
// and go straight to building the arena so the player "jumps in" after the click.
let skipPreScreen = false;

/** Where a minigame hands back to: the board, or the menu in free play. */
function homeScreen(): string {
  return isFreeplay() ? "minigames" : "board";
}

export function skipNextMinigamePreScreen(): void {
  skipPreScreen = true;
}

/** Debug entry. Starts a match if the board is empty, then opens `id`. */
export function launchMinigame(id: string): void {
  if (match.players.length === 0) {
    startMatch(
      ["pip", "bounce", "glimmer", "tusk"],
      ["Pip", "Bounce", "Glimmer", "Tusk"],
      10,
      rng.seed,
    );
  }
  skipNextMinigamePreScreen();
  setPendingMinigame({ id, name: id });
  screens.goto("minigame");
}

/**
 * Place of this minigame in the match's list for the current turn.
 * A new deal appends. A repeat visit (debug goto, or the same page
 * without a reload) reads the place already stored on the match.
 * The first id on a turn is index 0.
 */
function minigameRoundIndex(id: string, dealt: boolean): number {
  const log = match.minigameDice;
  if (!log || log.turn !== match.turn) {
    match.minigameDice = { turn: match.turn, ids: [id] };
    return 0;
  }
  if (!dealt) {
    const at = log.ids.lastIndexOf(id);
    if (at >= 0) return at;
  }
  log.ids.push(id);
  return log.ids.length - 1;
}

function minigameDie(seed: number, turn: number, round: number) {
  const mixed = (Math.imul(seed, 0x9e3779b1) ^ Math.imul(turn, 0x85ebca6b)) >>> 0;
  const withRound = round === 0 ? mixed : (mixed ^ Math.imul(round, 0xc2b2ae35)) >>> 0;
  return mulberry32(withRound || 1);
}

/**
 * Ranking for a game that overran the safety cap: best scoreboard value
 * first. Seats with no number (or equal numbers) keep the deterministic
 * order of a per-round shuffle, never plain seat order, so seat 0 is not
 * handed the win.
 */
function forcedRanking(self: MgScreenState): number[] {
  const ids = match.players.map((p) => p.id);
  const die = minigameDie(match.seed, match.turn, 7);
  const order = new Map(ids.map((id) => [id, die()]));
  const vals = self._hud?.scores();
  const num = (id: number): number => {
    const v = vals?.get(id);
    return typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) || 0 : 0;
  };
  return [...ids].sort((a, b) => num(b) - num(a) || (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/* ------------------------------------------------------------------ */
/*  Engine split S3: isolated round (`?mgIsolate=1`, ported games only) */
/* ------------------------------------------------------------------ */

/**
 * What the board keeps of an isolated game: its card facts (name, rules,
 * genre, goal) for the VS splash and results. No pads, no tap, no logic: the
 * runtime in the iframe owns all of that.
 */
function isolatedShell(real: Minigame): Minigame {
  return {
    ...real,
    pad: undefined,
    steer: false,
    tap: null,
    tapOnTouch: false,
    setup() {},
    update() {},
    teardown() {
      loadedHost()?.stopIsolatedMinigame();
    },
  };
}

/** After the VS splash: hand the screen to the runtime (it runs its own 3-2-1-GO). */
function beginIsolated(self: MgScreenState): void {
  const start = self._isoStart;
  if (!start) {
    screens.goto(homeScreen());
    return;
  }
  self._phase = "isolated";
  markPhase("isolated");
  ui.clearFeedback();
  const mg = self._minigame;
  if (mg) bus.emit("minigame:start", { id: mg.id, name: mg.name });
  void loadHost().then((h) => {
    if (!self._active || self._phase !== "isolated") return;
    h.runIsolatedMinigame(start, {
      onResult: (r) => isolatedResult(self, r),
      onCrash: () => {
        // Replay once and the 3-coin fallback are S4. Until then: back out, no payout.
        if (self._active) screens.goto(homeScreen());
      },
    });
  });
}

/** A validated result came back: the board's own results beat, payout and podium run as usual. */
function isolatedResult(self: MgScreenState, r: MgResult): void {
  if (!self._active || self._phase !== "isolated") return;
  for (const [id, v] of Object.entries(r.scores ?? {})) self._hud?.score(Number(id), v);
  self._finished = true;
  self._ranking = [...r.ranking];
  self._coinWinners = r.coinWinners ? [...r.coinWinners] : undefined;
  mgProbeState.ranking = [...r.ranking];
  self._phase = "results";
  markPhase("results");
  self._touch?.hide();
  self._resultsT = 0.6;
}

const minigameScreenImpl: MgScreenState & Screen = {
  id: "minigame",

  enter() {
    injectMinigameStyles();
    ui.clearScreen();
    this._presented = false;
    this._finished = false;
    this._coinWinners = undefined;
    mgProbeState.ranking = null;
    mgProbeState.inputs.length = 0;

    // Robustness: no pending entry (or no live match) -> straight back to
    // the board; the turn loop's resume path continues the round.
    // Debug/critic hook: ?minigame=ID forces a specific minigame.
    let entry = consumePendingMinigame();
    const dealt = entry != null;
    const forced = new URLSearchParams(window.location.search).get("minigame");
    if (forced && match.players.length > 0) {
      entry = minigameEntry(forced) ?? { id: forced, name: forced };
    }
    if (!entry || match.players.length === 0) {
      screens.goto(homeScreen());
      return;
    }
    if (isContactMinigame(entry.id)) {
      void loadRapier().catch(() => {
        /* loadRapier already warned; the minigame keeps its own collision */
      });
    }

    this._active = true;
    mgProbeState.id = entry.id;
    // Engine split S3: a ported game behind `?mgIsolate=1` loads its sandboxed
    // runtime now, behind the MINI GAME TIME card. Off by default.
    this._iso = isolatedFor(entry.id, onlineMatch());
    if (this._iso) {
      const id = entry.id;
      void loadHost().then((h) => {
        if (this._active && this._iso) h.preloadIsolatedMinigame(id);
      });
    }
    var self = this;
    console.log('[minigameScreen] enter, skipPreScreen=', skipPreScreen, 'entry=', entry);

    if (skipPreScreen) {
      skipPreScreen = false;
      console.log('[minigameScreen] skipping pre-screen, direct build');
      buildArenaAndStart();
      return;
    }

    // --- Mini Game Pre-Screen (as requested) ---
    // Show description + "START MINI GAME". The arena and players are only
    // built AFTER the user clicks, so they "jump in".
    const desc = (entry as any).description || getMinigameDescription(entry.id, entry.name);
    // Load the module first so the card always has the real name, how-to and
    // rules (the registry may still be filling in on a cold start).
    const cardEntry = entry;
    loadMinigame(cardEntry.id)
      .catch(() => null)
      .then((mg) =>
        showMinigamePreview(mg?.name ?? cardEntry.name, mg?.howTo?.trim() || desc, mg?.rules ?? minigameEntry(cardEntry.id)?.rules),
      )
      .then((started) => {
      if (!started) {
        screens.goto(homeScreen());
        return;
      }
      buildArenaAndStart();
    });

    function buildArenaAndStart() {
      console.log('[minigameScreen] buildArenaAndStart called');
      // ---- arena inside the SHARED scene (main.ts renders world.scene with
      // world.camera — same contract as the board/showcase screens) ----
      // Snapshot existing children: on exit we sweep everything added since.
      self._existing = new Set(world.scene?.children ?? []);
      self._domExisting = new Set(Array.from(document.body.children));

      // Remember the shared camera and scene look; exit() puts them back.
      const scene0 = world.scene!;
      const cam0 = world.camera!;
      self._saved = {
        fov: cam0.fov,
        pos: cam0.position.clone(),
        quat: cam0.quaternion.clone(),
        background: scene0.background,
        fog: scene0.fog,
      };
      // A sky instead of the ink clear colour: a tall portrait frame shows
      // sky above the arena, never a flat dark void.
      self._sky = makeSkyTexture();
      scene0.background = self._sky;
      scene0.fog = null;

      const hemi = new THREE.HemisphereLight(0xffffff, 0x2b1d4e, 1.1);
      const key = new THREE.DirectionalLight(0xffffff, 1.5);
      key.position.set(6, 14, 8);
      world.scene?.add(hemi, key);

      // Decorative party floor — the minigame builds the actual arena on top.
      // Wide enough that a far portrait camera never sees past its edge: a
      // lawn checker (2.5-unit tiles) crossed by rings in a third green, so
      // no single colour fills the lower half of a tall phone frame.
      self._lawn = makeLawnTexture(72);
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(90, 64),
        new THREE.MeshBasicMaterial({ map: self._lawn })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.03;
      world.scene?.add(ground);
      const bands = new THREE.Group();
      const bandMat = new THREE.MeshBasicMaterial({ color: hex(palette.grassMid) });
      for (let r = 13.5; r < 88; r += 5.5) {
        const band = new THREE.Mesh(new THREE.RingGeometry(r, r + 2.5, 64), bandMat);
        band.rotation.x = -Math.PI / 2;
        band.position.y = -0.025;
        bands.add(band);
      }
      world.scene?.add(bands);

      // Rotation / Safari toolbar: re-fit whatever the minigame framed.
      self._offResize = onViewportChange(() => reframe());

      // ---- the 4 live avatars — players "jump in" only after START is clicked ----
      self._chars = match.players.map((p, i) => {
        const ch = createCharacter(p.kind);
        const x = (i - (match.players.length - 1) / 2) * 2.4;
        ch.group.position.set(x, 0, 5.4);
        ch.setFacing(0);
        ch.anim.idle();
        world.scene?.add(ch.group);
        return ch;
      });

      // ---- arena camera (party angle; minigames may reposition it) ----
      const cam = world.camera!;
      const portrait = window.innerWidth / window.innerHeight < 1;
      const dist = portrait ? 46 : 32;
      const elev = 1.05;
      cam.position.set(0, Math.sin(elev) * dist, Math.cos(elev) * dist);
      cam.lookAt(0, 0.4, 0);

      // ---- countdown + flash overlay elements ----
      const countEl = document.createElement("div");
      countEl.className = "ssp-mg-count";
      document.body.appendChild(countEl);
      self._countEl = countEl;
      const flashEl = document.createElement("div");
      flashEl.className = "ssp-mg-flash";
      document.body.appendChild(flashEl);
      self._flashEl = flashEl;

      // ---- input routing ----
      // Pointer listeners were defined and removed but never attached, so a
      // finger did nothing. Keys were passed raw ("ArrowLeft") while every
      // minigame listens for "left" / "confirm".
      const keyAction = (key: string): string | null => {
        switch (key) {
          case "ArrowUp":
          case "w":
          case "W":
            return "up";
          case "ArrowDown":
          case "s":
          case "S":
            return "down";
          case "ArrowLeft":
          case "a":
          case "A":
            return "left";
          case "ArrowRight":
          case "d":
          case "D":
            return "right";
          case " ":
          case "Enter":
            return "confirm";
          default:
            return null;
        }
      };
      const px = (e: PointerEvent): [number, number] => [
        Math.min(1, Math.max(0, e.clientX / window.innerWidth)),
        Math.min(1, Math.max(0, e.clientY / window.innerHeight)),
      ];
      const onPad = (e: Event): boolean =>
        (e.target as HTMLElement | null)?.closest?.(".ssp-touch") != null;
      self._onPointerDown = (e) => {
        if (onPad(e)) return;
        if (self._phase === "play") {
          const [x, y] = px(e);
          if (self._minigame?.pad === "draw") self._padKeys?.stroke("start", x, y);
          else self._ctx?.input.pointer(x, y, true);
        } else if (self._phase === "practice") {
          if (self._minigame?.pad === "draw") {
            const [x, y] = px(e);
            self._practiceKeys?.stroke("start", x, y);
          }
        } else if (self._phase === "vs-splash") {
          self._vsSkip = true;
        }
      };
      // A held finger that moves is a drag, never another press: one tap is
      // one action in every game.
      self._onPointerMove = (e) => {
        if (onPad(e)) return;
        if (self._phase === "play" && (e.buttons & 1)) {
          const [x, y] = px(e);
          if (self._minigame?.pad === "draw") self._padKeys?.stroke("move", x, y);
          else self._ctx?.input.drag?.(x, y);
        } else if (self._phase === "practice" && (e.buttons & 1) && self._minigame?.pad === "draw") {
          const [x, y] = px(e);
          self._practiceKeys?.stroke("move", x, y);
        }
      };
      self._onPointerUp = (e) => {
        if (onPad(e)) return;
        if (self._phase === "play") {
          const [x, y] = px(e);
          if (self._minigame?.pad === "draw") self._padKeys?.stroke("end", x, y);
          else self._ctx?.input.pointer(x, y, false);
        } else if (self._phase === "practice" && self._minigame?.pad === "draw") {
          const [x, y] = px(e);
          self._practiceKeys?.stroke("end", x, y);
        }
      };

      self._onKeyDown = (e: KeyboardEvent) => {
        // Remember pad keys held through the countdown: GO treats them as pressed.
        if (self._phase !== "play" && self._padKeys && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
          (self._heldKeys ??= new Map()).set(heldKeyId(e.key), e.key);
        }
        if ((e.key === " " || e.key === "Enter") && self._phase === "vs-splash") {
          self._vsSkip = true;
        }
        // A control-pad game reads its own keys in play (Space, Z, X, Q, E, arrows).
        // The old direction key() call only happens when the game also steers.
        if (self._phase === "play" && self._padKeys && self._ctx) {
          if (self._padKeys.keyDown(e.key, e.repeat, e.timeStamp)) e.preventDefault();
          const steerAction = self._minigame?.steer ? keyAction(e.key) : null;
          if (steerAction && steerAction !== "confirm") self._ctx.input.key(steerAction);
          return;
        }
        // The lesson for a control pad reads the same keys as play, but into the recorder.
        if (self._phase === "practice" && self._practiceKeys?.keyDown(e.key, e.repeat, e.timeStamp)) {
          e.preventDefault();
          const dir = self._minigame?.steer ? keyDirFrom(keyAction(e.key) ?? "") : null;
          if (dir) {
            self._practiceKey = dir;
            self._practiceKeyT = 0;
          }
          return;
        }
        const action = keyAction(e.key);
        if (!action) return;
        // Holding Space/Enter is one press, not a turbo button.
        if (action === "confirm" && e.repeat) {
          e.preventDefault();
          return;
        }
        if (self._phase === "practice") {
          e.preventDefault();
          if (action === "confirm") teachTap(self);
          else {
            self._practiceKey = keyDirFrom(action);
            self._practiceKeyT = 0;
          }
          return;
        }
        if (self._phase !== "play" || !self._ctx) return;
        e.preventDefault();
        if (action === "confirm") teachTap(self);
        else self._ctx.input.key(action);
      };
      window.addEventListener("pointerdown", self._onPointerDown);
      window.addEventListener("pointermove", self._onPointerMove);
      window.addEventListener("pointerup", self._onPointerUp);
      window.addEventListener("pointercancel", self._onPointerUp);
      window.addEventListener("keydown", self._onKeyDown);
      // Releases and a lost window matter to the pads: a hold must end when
      // Space comes up, or when alt-tab swallows the keyup.
      self._onKeyUp = (e: KeyboardEvent) => {
        self._heldKeys?.delete(heldKeyId(e.key));
        if (self._padKeys?.keyUp(e.key, e.timeStamp) && self._phase === "play") e.preventDefault();
        if (self._practiceKeys?.keyUp(e.key, e.timeStamp) && self._phase === "practice") e.preventDefault();
      };
      self._onBlur = () => {
        self._heldKeys?.clear();
        self._padKeys?.release();
        self._practiceKeys?.release();
      };
      window.addEventListener("keyup", self._onKeyUp);
      window.addEventListener("blur", self._onBlur);

      self._touch = createTouchPad({
        onSteer: (action) => {
          if (self._phase === "practice") {
            self._practiceKey = keyDirFrom(action);
            self._practiceKeyT = 0;
            return;
          }
          if (self._phase !== "play") return;
          if (self._minigame?.pad && !self._minigame.steer) return;
          document.body.dataset.sspSteer = action;
          self._ctx?.input.key(action);
        },
        onStick: (x, y) => {
          self._stickX = x;
          self._stickY = y;
          if (self._phase !== "play") return;
          if (self._minigame?.pad && !self._minigame.steer) return;
          self._ctx?.input.stick?.(x, y);
        },
        onAction: () => {
          teachTap(self);
        },
        // The phone pads. A press only counts in play; its release always gets
        // through, so a finger that lifts after the round moved on cannot leave
        // a hold or a button stuck in the game. The window handlers skip
        // everything on .ssp-touch, so nothing here fires twice.
        onPad: (() => {
          const open = { hold: false, a: false, b: false, draw: false };
          /** The finger is on the pad right now, whether or not the game took the press. */
          const down = { hold: false, a: false, b: false };
          /** When a press that started before GO was handed to the game (ms). */
          const goAt = { hold: 0 };
          const playing = (): boolean => self._phase === "play" && !!self._ctx;
          // A finger still down when play begins counts as pressing then. The
          // release path is untouched: it always reaches the game via `open`.
          self._touchGo = () => {
            if (!playing()) return;
            const at = performance.now();
            if (down.hold && !open.hold) {
              open.hold = true;
              goAt.hold = at;
              self._ctx?.input.hold?.(true, 0);
            }
            for (const which of ["a", "b"] as const) {
              if (down[which] && !open[which]) {
                open[which] = true;
                self._ctx?.input.button?.(which, true);
              }
            }
          };
          // In the practice beat the same calls feed the lesson recorder, never the game.
          const teaching = (): PracticeLearn["calls"] | null =>
            self._phase === "practice" ? self._practiceLearn?.calls ?? null : null;
          return {
            hold: (isDown, heldSec) => {
              down.hold = isDown;
              const lesson = teaching();
              if (lesson) {
                lesson.hold(isDown, heldSec);
                return;
              }
              if (isDown ? !playing() : !open.hold) return;
              open.hold = isDown;
              // A charge that began before GO counts from GO, as on the keyboard.
              const sec = !isDown && goAt.hold ? Math.min(heldSec, (performance.now() - goAt.hold) / 1000) : heldSec;
              if (!isDown) goAt.hold = 0;
              self._ctx?.input.hold?.(isDown, sec);
            },
            swipe: (dx, dy, power) => {
              const lesson = teaching();
              if (lesson) lesson.swipe(dx, dy, power);
              else if (playing()) self._ctx?.input.swipe?.(dx, dy, power);
            },
            button: (which, isDown) => {
              down[which] = isDown;
              const lesson = teaching();
              if (lesson) {
                lesson.button(which, isDown);
                return;
              }
              if (isDown ? !playing() : !open[which]) return;
              open[which] = isDown;
              self._ctx?.input.button?.(which, isDown);
            },
            dial: (deltaRad) => {
              const lesson = teaching();
              if (lesson) lesson.dial(deltaRad);
              else if (playing()) self._ctx?.input.dial?.(deltaRad);
            },
            draw: (phase, x, y) => {
              const lesson = teaching();
              if (lesson) {
                lesson.draw(phase, x, y);
                return;
              }
              if (phase === "start" ? !playing() : !open.draw) return;
              open.draw = phase !== "end";
              self._padKeys?.stroke(phase, x, y);
            },
          };
        })(),
      });

      // ---- wire minigame and start (VS splash etc) ----
      const startRound = async () => {
        if (!entry) return;
        const loadedMg = await loadMinigame(entry.id);
        if (isContactMinigame(entry.id)) {
          try {
            await loadRapier();
          } catch {
            /* loadRapier already warned; the minigame keeps its own collision */
          }
        }
        if (!self._active) return;
        if (!loadedMg) {
          screens.goto(homeScreen());
          return;
        }
        // Isolated: the board keeps only the game's card facts; the runtime runs it.
        const mg = self._iso ? isolatedShell(loadedMg) : loadedMg;
        self._minigame = mg;
        self._padKeys = mg.pad ? createPadKeys(mg.pad, () => self._ctx?.input, undefined, mg.holdMax) : undefined;

        const roundIndex = minigameRoundIndex(entry.id, dealt);
        const ctx: MinigameContext = {
          players: match.players.map(p => ({
            id: p.id,
            kind: p.kind,
            name: playerLabel(p.id),
            color: characterColor(p.kind),
            controller: cpuPlayout() ? "cpu" : p.controller,
          })),
          characters: self._chars ?? [],
          scene: world.scene!,
          camera: world.camera!,
          rng: minigameDie(match.seed, match.turn, roundIndex),
          get time() { return (self as any)._playT ?? 0; },
          announce: (text, opts) => {
            ui.clearFeedback();
            // A banner and the goal pill sit in the same band: the banner wins.
            self._goalEl?.classList.remove("ssp-mg-goal--on");
            ui.banner(youGrammar(text), { durationMs: opts?.durationMs ?? 1800, sound: opts?.sound === undefined ? null : opts.sound });
          },
          playSfx: (name, opts) => audio.sfx.play(name, opts),
          finish: (ranking, coinWinners) => {
            if (cpuPlayout() && isHost()) {
              publishMinigame({
                ranking: [...ranking],
                coinWinners: coinWinners ? [...coinWinners] : undefined,
                minigameDice: match.minigameDice
                  ? { turn: match.minigameDice.turn, ids: [...match.minigameDice.ids] }
                  : null,
              });
            }
            (self as any)._finished = true;
            (self as any)._ranking = ranking;
            (self as any)._coinWinners = coinWinners;
            mgProbeState.ranking = [...ranking];
          },
          input: {
            pointer: (x, y, down) => {},
            key: (k) => {},
          },
          hud: (self._hud = createScoreHud(
            match.players.map((p) => ({
              id: p.id,
              name: playerLabel(p.id),
              color: characterColor(p.kind),
              you: !cpuPlayout() && p.controller === "local",
            })),
          )),
        };
        self._ctx = ctx;
        if (self._iso) {
          self._isoStart = {
            roundId: `${match.turn}:${roundIndex}`,
            attempt: 1,
            minigameId: entry.id,
            // Bit-identical to the rng above (minigameDie), as a uint32 for the contract.
            seed: roundSeed(match.seed, match.turn, roundIndex),
            seats: ctx.players.map((p) => ({ id: p.id, kind: p.kind, name: p.name, color: p.color, control: p.controller })),
            format: loadedMg.rules?.format ?? "ffa",
            cpuSkill: cpuSkill(),
            online: false,
            practice: false,
            // The runtime's clock includes the 3-2-1-GO, the board's safety net counts play only.
            timeLimitSec: settings.minigameCountdown + (loadedMg.timeLimit ?? settings.minigameTimeLimit),
            inputDelayTicks: 0,
            view: {
              w: window.innerWidth,
              h: window.innerHeight,
              dpr: window.devicePixelRatio || 1,
              touch: prefersTouchControls(),
              effects: getEffectsQuality(),
            },
          };
        }

        mg.setup(ctx);

        const local = match.players.find((p) => p.controller === "local") ?? match.players[0];
        const themeColor = characterColor(local?.kind ?? "pip");
        self._vsT = 0;
        self._vsSkip = false;
        buildVsSplash(self, mg.name, themeColor);
        self._phase = "vs-splash";
        markPhase("vs-splash");
        self._countdownT = 0;
        self._tick = -1;
      };
      void startRound();
    }
  },

  update(dt: number) {
    for (const ch of this._chars ?? []) ch.update(dt);

    switch (this._phase) {
      case "vs-splash": {
        this._vsT = (this._vsT ?? 0) + dt;
        // End the splash on timer expiry, skip flag, or after grace delay
        const elapsed = this._vsT ?? 0;
        const canSkip = elapsed >= VS_SKIP_DELAY;
        if (elapsed >= VS_TOTAL || (canSkip && (this._vsSkip))) {
          // Tear down splash, advance to countdown
          const vsRoot = (this as unknown as { _vsRoot?: HTMLDivElement })._vsRoot;
          if (vsRoot?.isConnected) vsRoot.remove();
          (this as unknown as { _vsRoot?: HTMLDivElement })._vsRoot = undefined;
          this._vsTimer = undefined;
          if (this._iso) {
            beginIsolated(this);
          } else if (skipPracticeBeat()) {
            this._phase = "countdown";
            markPhase("countdown");
            this._countdownT = 0;
            this._tick = -1;
          } else {
            beginPractice(this);
          }
          // Clear the splash banner from the UI queue
          ui.clearFeedback();
        }
        break;
      }
      case "practice": {
        this._practiceT = (this._practiceT ?? 0) + dt;
        tickPracticeMove(this, dt);
        tickTeach(this, dt);
        this._practiceKeys?.tick(dt);
        if (this._practiceDoneT !== undefined) this._practiceDoneT += dt;
        tickPracticeBadge(this);
        if ((this._practiceT ?? 0) >= PRACTICE_SEC || (this._practiceDoneT ?? 0) >= PRACTICE_NICE_SEC) beginGo(this);
        break;
      }
      case "go": {
        this._goT = (this._goT ?? 0) + dt;
        tickTeach(this, dt);
        if ((this._goT ?? 0) >= GO_BEAT) this._beginPlay();
        break;
      }
      case "countdown": {
        // 4 equal beats: 3, 2, 1, GO — then play.
        this._countdownT = (this._countdownT ?? 0) + dt;
        const tick = Math.min(4, Math.floor((this._countdownT ?? 0) / (settings.minigameCountdown / 4)));
        if (tick !== this._tick) {
          this._tick = tick;
          if (tick < 3) {
            const el = this._countEl;
            if (el) {
              el.textContent = COUNT_TICKS[tick];
              el.classList.remove("ssp-mg-count--pop", "ssp-mg-count--go");
              void el.offsetHeight;
              el.classList.add("ssp-mg-count--pop");
            }
            audio.sfx.play("minigame.count");
          } else {
            const el = this._countEl;
            if (el) {
              el.textContent = "GO!";
              el.classList.remove("ssp-mg-count--pop");
              el.classList.add("ssp-mg-count--pop", "ssp-mg-count--go");
            }
            audio.sfx.play("minigame.go");
            const flash = this._flashEl;
            if (flash) {
              flash.style.background = palette.mint;
              try {
                flash.animate(
                  [{ opacity: 0 }, { opacity: 0.5, offset: 0.25 }, { opacity: 0 }],
                  { duration: 500, easing: "ease-out" }
                );
              } catch {
                flash.style.opacity = "0";
              }
            }
          }
        }
        if (tick >= 4) this._beginPlay();
        break;
      }
      case "play": {
        this._playT = (this._playT ?? 0) + dt;
        tickTeach(this, dt);
        if ((this._playT ?? 0) > GOAL_HOLD) this._goalEl?.classList.remove("ssp-mg-goal--on");
        if (!this._finished) {
          this._padKeys?.tick(dt);
          this._minigame?.update(dt);
          this._seatTags?.tick();
          // Safety net: a minigame that never calls finish must not hang
          // the match. Deterministic fallback ranking (player id order).
          if (!this._finished && (this._playT ?? 0) > (this._minigame?.timeLimit ?? settings.minigameTimeLimit)) {
            this._finished = true;
            this._ranking = forcedRanking(this);
            mgProbeState.ranking = [...this._ranking];
            this._coinWinners = undefined;
            if (cpuPlayout() && isHost()) {
              publishMinigame({
                ranking: [...(this._ranking ?? [])],
                minigameDice: match.minigameDice
                  ? { turn: match.minigameDice.turn, ids: [...match.minigameDice.ids] }
                  : null,
              });
            }
            console.warn("[minigames] time limit reached — forced finish");
          }
        }
        if (this._finished && this._ranking) {
          this._phase = "results";
          markPhase("results");
          this._padKeys?.release();
          this._touch?.hide();
          this._resultsT = 0.6; // short winner-reveal beat
        }
        break;
      }
      case "results": {
        this._resultsT = (this._resultsT ?? 0) - dt;
        // Tick the ceremony (banner/coins/confetti/card timeline).
        this._ceremony?.update(dt);
        if ((this._resultsT ?? 0) <= 0) {
          if (!this._presented) {
            this._presented = true;
            this._present();
          } else if (this._ceremony?.isDone() && !this._ceremonyDone) {
            this._ceremonyDone = true;
            screens.goto(homeScreen());
            return;
          }
        }
        break;
      }
      default:
        break;
    }
  },

  render() {},

  /** RESULTS beat: payout + full MP7-style ceremony (runs once). */
  _present() {
    this._presented = true;
    this._ceremonyDone = false;
    cancelHudCoinsTween(); // clean up any stale tween from a previous minigame

    const ranking = this._ranking ?? [];
    const mg = this._minigame;
    // Team coinWinners each get the full pot. Free-for-all pays by place
    // (10 / 6 / 3 / 0 before bonuses); the headline still names the winner(s).
    const winnerIds = resolveMinigameCoinWinners(ranking, this._coinWinners);
    const awards = awardMinigameResult(ranking, this._coinWinners);
    const winner = ranking[0] ?? awards[0]?.playerId ?? match.players[0]?.id ?? 0;
    const payout = awards.find((a) => a.playerId === winner)?.coins ?? awards[0]?.coins ?? 0;
    const paidIds = winnerIds.length > 0 ? winnerIds : awards.map((a) => a.playerId);
    const coinsById = new Map(awards.map((a) => [a.playerId, a.coins]));

    bus.emit("minigame:end", { id: mg?.id ?? "?", winner, coins: payout });

    // Schedule a rolling count-up on the board's coin chip when the board
    // reappears (its HUD is destroyed during the ceremony).
    const lead = awards.find((a) => a.playerId === winner) ?? awards[0];
    if (lead && lead.coins !== 0) {
      const leadPlayer = match.players[lead.playerId];
      if (leadPlayer) tweenHudCoins(String(leadPlayer.id),playerCoins(lead.playerId) - lead.coins, playerCoins(lead.playerId));
    }

    // Crowd cheer via the existing bus hook (minigame:end wired in crowd.ts).
    audio.music.play("win", { intensity: 0.9 });

    // One headline at a time: the minigame's own finish announce (and any
    // floating numbers) leave before the ceremony's "X WINS!".
    ui.clearFeedback();
    // The results scene leaves the minigame: its HUD (score chips, time bar,
    // goal pill, seat marker) is hidden until exit, and its 3D arena is hidden
    // by the ceremony (lights stay so the podium is lit).
    this._domHidden = [];
    for (const child of Array.from(document.body.children)) {
      if (this._domExisting?.has(child) || !(child instanceof HTMLElement)) continue;
      if (child.tagName === "SCRIPT" || child.tagName === "STYLE") continue;
      this._domHidden.push({ el: child, vis: child.style.visibility });
      child.style.visibility = "hidden";
    }
    const chars = new Set((this._chars ?? []).map((c) => c.group as THREE.Object3D));
    const hide: THREE.Object3D[] = [];
    for (const obj of world.scene?.children ?? []) {
      if (this._existing?.has(obj) || chars.has(obj) || (obj as THREE.Light).isLight) continue;
      hide.push(obj);
    }
    if (this._seatMark) hide.push(this._seatMark);

    // Start the ceremony (camera + podium + banner + coins + confetti + card).
    // A 1v1 duel: only the two duelists take the podium; the watchers step out.
    const duel = mg?.rules?.format === "1v1";
    const podiumIds = duel ? ranking.slice(0, 2) : undefined;
    if (podiumIds) {
      for (const ch of this._chars ?? []) {
        const id = (this._chars ?? []).indexOf(ch);
        if (!podiumIds.includes(id)) hide.push(ch.group);
      }
    }
    this._ceremony = startResultsCeremony({
      hide,
      podiumIds,
      chars: this._chars ?? [],
      ranking,
      winner,
      coins: payout,
      paidIds,
      coinsById,
      minigameName: mg?.name ?? "MINIGAME",
      scores: this._hud?.scores(),
      unit: this._hud?.unitText(),
    });
  },

  _beginPlay() {
    this._phase = "play";
    markPhase("play");
    this._padKeys?.release();
    // A key or finger still down at GO is a fresh press (a pre-charged pull,
    // a held paddle). Its release, and any later press, work as usual.
    if (this._padKeys && this._heldKeys) for (const key of this._heldKeys.values()) this._padKeys.keyDown(key, false);
    this._touchGo?.();
    setPracticeBeat(false);
    this._playT = 0;
    ensureMarker(this);
    applyTeach(this);
    // Clear the GO! countdown overlay so it never overlaps play or results.
    const el = this._countEl;
    if (el) {
      el.classList.add("ssp-mg-count--out");
      window.setTimeout(() => el.remove(), 250);
      this._countEl = undefined;
    }
    const flash = this._flashEl;
    if (flash) {
      flash.style.opacity = "0";
      this._flashEl = undefined;
    }
    // MP7-style: vary minigame music by genre. Action genres (survival,
    // race, timing, target, collect) get the high-energy minigame_a; puzzle
    // / memory / rhythm genres get the quirky comedic minigame_b.
    const actionGenres = new Set(["survival", "race", "timing", "target", "collect"]);
    const mgGenre = this._minigame?.genre ?? "race";
    const track = actionGenres.has(mgGenre) ? "minigame_a" : "minigame_b";
    audio.music.play(track, { intensity: 1 });
    this._touch?.show();
    const mg = this._minigame;
    if (mg) bus.emit("minigame:start", { id: mg.id, name: mg.name });
  },

  exit() {
    this._active = false;
    loadedHost()?.stopIsolatedMinigame();
    this._iso = false;
    this._isoStart = undefined;
    setPracticeBeat(false);
    resetTapCooldown();
    setCpuPlayout(false);
    // Destroy ceremony first (removes podium, DOM, restores characters).
    this._ceremony?.destroy();
    this._ceremony = null;
    this._ceremonyDone = false;
    for (const h of this._domHidden ?? []) h.el.style.visibility = h.vis;
    this._domHidden = undefined;
    this._domExisting = undefined;
    this._offResize?.();
    this._offResize = undefined;
    clearFraming();
    // VS splash cleanup: remove DOM, clear timer
    if (this._vsTimer) {
      window.clearTimeout(this._vsTimer);
      this._vsTimer = undefined;
    }
    const vsRoot = (this as unknown as { _vsRoot?: HTMLDivElement })._vsRoot;
    if (vsRoot?.isConnected) vsRoot.remove();
    (this as unknown as { _vsRoot?: HTMLDivElement })._vsRoot = undefined;
    this._minigame?.teardown();
    this._minigame = undefined;
    this._ctx = undefined;
    for (const ch of this._chars ?? []) {
      world.scene?.remove(ch.group);
      ch.dispose();
    }
    this._chars = undefined;
    // Sweep everything added since enter (lights, floor, arena objects,
    // anything a minigame forgot to remove in teardown).
    const existing = this._existing;
    if (existing && world.scene) {
      for (const obj of [...world.scene.children]) {
        if (!existing.has(obj)) {
          world.scene.remove(obj);
          disposeObj(obj);
        }
      }
    }
    this._existing = undefined;
    // Put the shared camera and scene look back as enter() found them.
    const saved = this._saved;
    if (saved && world.camera && world.scene) {
      world.camera.fov = saved.fov;
      world.camera.updateProjectionMatrix();
      world.camera.position.copy(saved.pos);
      world.camera.quaternion.copy(saved.quat);
      world.scene.background = saved.background;
      world.scene.fog = saved.fog;
    }
    this._saved = undefined;
    this._sky?.dispose();
    this._sky = undefined;
    this._lawn?.dispose();
    this._lawn = undefined;
    this._countEl?.remove();
    this._countEl = undefined;
    this._flashEl?.remove();
    this._flashEl = undefined;
    this._goalEl?.remove();
    this._goalEl = undefined;
    this._hud?.destroy();
    this._hud = undefined;
    this._practiceEl?.remove();
    this._practiceEl = undefined;
    this._practiceKeys?.release();
    this._practiceKeys = undefined;
    this._practiceLearn = undefined;
    this._practiceDoneT = undefined;
    hideDemo(this);
    this._seatTags?.destroy();
    this._seatTags = undefined;
    this._seatMark = undefined;
    this._bursts = undefined;
    this._pose = undefined;
    delete document.body.dataset.mgPhase;
    mgProbeState.phase = "";
    mgProbeState.id = null;
    if (this._onPointerDown) window.removeEventListener("pointerdown", this._onPointerDown);
    if (this._onPointerMove) window.removeEventListener("pointermove", this._onPointerMove);
    if (this._onPointerUp) {
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerUp);
    }
    if (this._onKeyDown) window.removeEventListener("keydown", this._onKeyDown);
    if (this._onKeyUp) window.removeEventListener("keyup", this._onKeyUp);
    if (this._onBlur) window.removeEventListener("blur", this._onBlur);
    this._padKeys = undefined;
    this._heldKeys = undefined;
    this._touchGo = undefined;
    this._touch?.destroy();
    this._touch = undefined;
    this._onPointerDown = undefined;
    this._onPointerMove = undefined;
    this._onPointerUp = undefined;
    this._onKeyDown = undefined;
    this._onKeyUp = undefined;
    this._onBlur = undefined;
    this._phase = undefined;
    ui.clearScreen();
    audio.music.stop(0.3);
  },
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    return "&quot;";
  });
}

/**
 * How-to for the START card. Registered games supply this as `howTo`
 * (controls and how to win). The fallback is only for an unknown id.
 */
export function getMinigameDescription(id: string, name: string): string {
  return minigameDescription(id) ?? `Play ${name} and show your skills!`;
}

const FORMAT_LABEL: Record<MinigameRules["format"], string> = {
  ffa: "FREE-FOR-ALL",
  "1v3": "1 VS 3",
  "2v2": "2 VS 2",
  "1v1": "1 VS 1",
};

/**
 * The START MINI GAME card: name, format and length chips, what you do,
 * the controls for THIS device (phone lines or keyboard lines), how to win,
 * and the prize. There is no cancel: a stray tap on the backdrop or Esc
 * must never skip the round.
 */
export async function showMinigamePreview(
  name: string,
  description: string,
  rules?: MinigameRules,
  coins?: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const touch = prefersTouchControls();
    const root = document.createElement("div");
    root.className = "ssp-mg-card";
    root.style.cssText = "position:fixed;inset:0;z-index:95;background:rgba(43,29,78,0.45);display:flex;align-items:center;justify-content:center;font-family:Fredoka,sans-serif;box-sizing:border-box;padding:calc(12px + env(safe-area-inset-top, 0px)) 12px calc(12px + env(safe-area-inset-bottom, 0px));";
    const chip = (text: string, bg: string): string =>
      `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${bg};color:${palette.ink};border:3px solid ${palette.cream};font-size:13px;font-weight:700;letter-spacing:0.04em;margin:0 3px 4px;">${escapeHtml(text)}</span>`;
    const chips = rules ? chip(FORMAT_LABEL[rules.format], palette.sun) + chip(rules.length.toUpperCase(), palette.mint) : "";
    const lines = rules ? (touch ? rules.touch : rules.keys) : [];
    const controls = lines.length
      ? `<div data-mg-controls style="text-align:left;background:rgba(255,255,255,0.08);border:2px solid rgba(255,255,255,0.18);border-radius:14px;padding:8px 12px;margin:0 0 10px;">
          <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:${palette.sun};margin-bottom:4px;">${touch ? "CONTROLS" : "KEYBOARD / MOUSE"}</div>
          ${lines.map((l) => `<div style="color:${palette.cream};font-size:15px;line-height:1.35;padding:2px 0;">▸ ${escapeHtml(l)}</div>`).join("")}
        </div>`
      : "";
    const win = rules
      ? `<div data-mg-win style="background:${palette.sun};color:${palette.ink};border-radius:12px;padding:7px 10px;font-size:16px;font-weight:700;line-height:1.25;margin-bottom:10px;">🏆 ${escapeHtml(rules.win)}</div>`
      : "";
    const prize = coins !== undefined
      ? (() => {
          // `coins` is first place's pot; the other places scale with it (10 / 6 / 3 / 0).
          const k = coins / (settings.minigamePlaceCoins[0] || 1);
          const [, c2, c3] = settings.minigamePlaceCoins.map((c) => Math.round(c * k));
          const b = (n: number): string => `<b style="color:${palette.sun}">${n}</b>`;
          return `<div style="color:${palette.cream};opacity:0.85;font-size:14px;margin-bottom:12px;">1st ${b(coins)} · 2nd ${b(c2)} · 3rd ${b(c3)} coins <span style="opacity:0.8">(team wins: ${coins} each)</span></div>`;
        })()
      : `<div style="height:4px"></div>`;
    root.innerHTML = `
      <div style="background:${palette.ink};border:5px solid ${palette.cream};border-radius:20px;padding:18px 16px;width:min(92vw, 430px);max-height:calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 24px);overflow-y:auto;box-sizing:border-box;text-align:center;box-shadow:0 8px 0 ${palette.ink};">
        <div style="font-size:clamp(22px, 6.5vw, 36px);font-weight:700;color:${palette.sun};margin-bottom:2px;line-height:1.05;text-shadow:0 3px 0 ${palette.ink};">MINI GAME TIME!</div>
        <div style="font-size:clamp(24px, 7vw, 36px);font-weight:700;color:${palette.cream};margin-bottom:6px;line-height:1.1;">${escapeHtml(name)}</div>
        <div>${chips}</div>
        <div id="mg-howto" data-mg-howto style="color:${palette.cream};font-size:16px;line-height:1.35;margin:4px 0 10px;">${escapeHtml(description)}</div>
        ${controls}
        ${win}
        ${prize}
        <button id="mg-start-btn" style="background:${palette.sunDeep};color:${palette.ink};border:4px solid ${palette.ink};border-radius:14px;padding:14px 20px;min-height:56px;width:100%;font-size:22px;font-weight:700;cursor:pointer;touch-action:manipulation;font-family:inherit;">START MINI GAME</button>
      </div>
    `;
    document.body.appendChild(root);

    const btn = root.querySelector("#mg-start-btn") as HTMLButtonElement;
    const go = (): void => {
      window.removeEventListener("keydown", onKey);
      root.remove();
      resolve(true);
    };
    btn.onclick = go;
    // Enter starts; nothing cancels.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        go();
      }
    };
    window.addEventListener("keydown", onKey);
  });
}

export const minigameScreen = minigameScreenImpl as Screen;
