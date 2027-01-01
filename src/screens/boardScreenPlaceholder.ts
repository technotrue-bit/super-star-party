/**
 * SUPER STAR PARTY — board screen (replaces the wave-0 placeholder; same
 * filename + export so src/main.ts keeps working).
 *
 * Owns: the Fizzy Fairground scene, the 4 characters, the party HUD + ROLL
 * button, the big DOM die, the item bar, the Grumpus flash overlay, and the
 * party camera (whole board INCLUDING corner landmarks in frame, no dead
 * band at the top, pitch ~55deg, slow breathing, punch-in on rolls). The
 * turn loop (src/game/turnLoop.ts) owns the match phase machine; this
 * screen just feeds it the world + UI handles every frame.
 */
import * as THREE from "three";
import { world } from "../main";
import { palette } from "@ssp/shared/palette";
import { settings } from "../config/settings";
import { flagRaw } from "../config/flags";
import { match, playerController, startMatch, rollForTurnOrder } from "../core/game";
import { playerLabel, labelDoes } from "../ui/labels";
import { setOnlineMatch } from "../net/mode";
import { rng, ease } from "../core/rng";
import { bus } from "../core/events";
import { roster, MATCH_SEATS } from "@ssp/shared/characters/roster";
import { audio } from "../audio/audioEngine";
import { ui, queue } from "../ui/kit";
import { setAutoplay } from "../core/debug";
import { isAutoplay } from "../core/debug";
import { buildBoardScene, boardBounds, type BoardScene } from "../board/boardScene";
import { activeBoard } from "../board/registry";
import { MALL_FOLLOW_OFFSET, mallOverviewElev, mallOverviewLookY } from "../board/mall/mallCamera";
import { liveNext, type BoardDef } from "../board/boardData";
import { createBoardShowcaseIntro, type BoardShowcaseHandle } from "../board/boardShowcaseIntro";
import { createOpening, type Opening } from "./boardOpening";
import { playSpeed, prefersReducedMotion } from "../config/settings";
import { onlineMatch } from "../net/mode";
import { distanceTo } from "../board/boardGraph";
import { createMoveCountdown, type MoveCountdown } from "../ui/moveCountdown";
import { createPrizeHint, type PrizeHint } from "../ui/prizeHint";
import { seaReport } from "../game/seaReport";
import { setBoardShot, setHudViewReader, type HudView } from "../core/debug";import { createCharacter, type Character } from "@ssp/shared/characters/characterFactory";
import { createTurnLoop, PLAYER_OFFSETS, type DiceView, type TurnLoop } from "../game/turnLoop";
import { createDie3d, type Die3DHandle } from "../ui/die3d";
import { createPauseOverlay, makePauseButton } from "./pauseMenu";
import type { PauseOverlayHandle } from "./pauseMenu";
import type { Screen } from "./screenManager";
import { screens } from "./screenManager";
import { openShop } from "./shopScreen";
import { onViewportChange, viewportSize } from "@ssp/shared/viewport";
import { createMapLook, type MapLook } from "../ui/mapLook";
import { createOrbMarkers, type OrbMarkers } from "../board/orbProp";
import { installTips, resetRemindersForMatch, type TipsHandle } from "../ui/tips";
import { applyCameraShots } from "../board/lively/shots";
import { createDirector, type Director, type ShotName } from "@ssp/shared/kit/camera/director";
import { addTrauma, feelStep, setFeelMode, setFeelSink } from "@ssp/shared/kit/feel/feel";
import { setKitGates } from "@ssp/shared/kit/gates";
import { createBoardFeelSink } from "../board/feelSink";
import { burstAt } from "../board/lively/landFx";
import { themeOf } from "../audio/reverb";
import { createGamepadPoller, type PadPoll } from "@ssp/shared/kit/input/gamepad";
import { kitGates } from "@ssp/shared/kit/gates";
import {
  captureBoardSnapshotDataUrl,
  deletePartySave,
  getActiveSaveSlot,
  saveCurrentPartyToSlot,
} from "../game/partySave";
import { getProfile } from "../game/profile";
import { getActiveToybox } from "../game/toybox";
import { createHopTrailSystem, type HopTrailHandle } from "@ssp/shared/characters/cosmetics";
import { createDiegeticWorld, type DiegeticWorldHandle } from "../board/lively/diegeticWorld";
import { createBoardSecrets, type BoardSecretsHandle } from "../board/lively/boardSecrets";
import { getSharedVirtualTexture } from "../render/virtualTexture";
import { createBoardMinimap, type MinimapHandle } from "../ui/minimapWayfinder";
import { createRainWeatherSystem, type RainSystemHandle } from "../render/skyWaterWeather";
import { spatialAudio } from "../audio/spatialAudio";
import { squashStretchScale } from "../game/gameFeel";
import { showSubtitle } from "../ui/accessibilityAndLocale";
import { featureFlags, qualityMonitor } from "../core/productionStudio";
import { installEmoteWheel, type EmoteWheelHandle } from "../ui/emoteWheel";
import { installPhotoMode, type PhotoModeHandle } from "../ui/photoMode";

// Reusable hot-path scratch objects (zero per-frame heap allocations in update())
const _MINIMAP_COLORS = ["#ffd23f", "#45a6ff", "#40e0a8", "#d46bff"] as const;
const _scratchCamLook = new THREE.Vector3();
const _scratchHead = new THREE.Vector3();
const _scratchScale = new THREE.Vector3();
const _scratchPlayerPositions: THREE.Vector3[] = [];
const _scratchMinimapActors: Array<{ name: string; color: string; x: number; z: number; isCurrent: boolean }> = [];
const _charSquashY = new Float32Array(4).fill(1);
const _charSquashVel = new Float32Array(4);
let _lastBoardTurn = -1;
let _lastBoardGate: boolean | null = null;
let _lastBoardSwap: boolean | null = null;
let _lastDiceFeelAt = -1;

/* ------------------------------------------------------------------ */
/*  Scoped styles (injected once; every color from the palette)        */
/* ------------------------------------------------------------------ */

let stylesInjected = false;

function injectBoardStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  if (document.getElementById("ssp-board-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-board-styles";
  style.textContent = `
/* The wrap stays STABLE for clickability — pulse is a non-layout glow on the
   inner button (.ssp-roll-pulse), never on the hit target itself. Playwright's
   actionability check (stable bounding box) and a real finger both succeed. */
body.ssp-board-on { --ssp-fb-banner-top: calc(env(safe-area-inset-top, 0px) + 140px); }
.ssp-roll-wrap { position:fixed; left:50%; bottom:calc(22px + env(safe-area-inset-bottom, 0px)); transform:translateX(-50%); z-index:89; }
.ssp-roll-pulse { animation:sspRollPulse 1.15s ease-in-out infinite; }
@keyframes sspRollPulse { 0%,100% { filter:brightness(1); } 50% { filter:brightness(1.18); } }
.ssp-item-bar [data-item-used] { opacity:.45; filter:grayscale(1); cursor:default; pointer-events:none; }
.ssp-item-bar { position:fixed; left:50%; bottom:calc(118px + env(safe-area-inset-bottom, 0px)); transform:translateX(-50%); display:flex; gap:10px; z-index:63; max-width:96vw; flex-wrap:wrap; justify-content:center; }
.ssp-die { position:fixed; left:50%; top:32%; transform:translateX(-50%); width:104px; height:104px; border-radius:24px; background:${palette.cream}; border:5px solid ${palette.ink}; box-shadow:7px 7px 0 ${palette.ink}; display:flex; align-items:center; justify-content:center; z-index:90; }
.ssp-die__face { font-size:52px; font-weight:700; color:${palette.ink}; user-select:none; line-height:1; }
.ssp-die--tumble { animation:sspDieTumble .8s ease-in-out infinite; }
@keyframes sspDieTumble {
  0% { transform:translateX(-50%) rotate(0deg) translateY(0); }
  15% { transform:translateX(-50%) rotate(-16deg) translateY(-14px); }
  30% { transform:translateX(-50%) rotate(12deg) translateY(0); }
  45% { transform:translateX(-50%) rotate(-10deg) translateY(-10px); }
  60% { transform:translateX(-50%) rotate(8deg) translateY(2px); }
  80% { transform:translateX(-50%) rotate(-5deg) translateY(-5px); }
  100% { transform:translateX(-50%) rotate(0deg) translateY(0); }
}
.ssp-die--slam { animation:sspDieSlam .34s cubic-bezier(.2,1.6,.4,1); }
@keyframes sspDieSlam { 0% { transform:translateX(-50%) scale(1.45) rotate(8deg); } 60% { transform:translateX(-50%) scale(0.94); } 100% { transform:translateX(-50%) scale(1); } }
.ssp-pause-fab { position:fixed; top:calc(8px + env(safe-area-inset-top, 0px)); right:calc(8px + env(safe-area-inset-right, 0px)); z-index:65; width:54px; height:54px; border-radius:50%; font-size:24px; display:flex; align-items:center; justify-content:center; background:linear-gradient(180deg, rgba(255,255,255,.4) 0%, rgba(255,255,255,0) 40%), linear-gradient(180deg, ${palette.cream} 0%, ${palette.creamShadow} 100%); border:4px solid ${palette.ink}; color:${palette.ink}; box-shadow:0 5px 0 ${palette.ink}; cursor:pointer; touch-action:manipulation; transition:transform .1s cubic-bezier(.34,1.56,.64,1), box-shadow .1s ease-out; }
.ssp-pause-fab:hover { transform:scale(1.08); }
.ssp-pause-fab:active { transform:scale(0.94) translateY(3px); box-shadow:0 2px 0 ${palette.ink}; }
.ssp-map-fab { position:fixed; top:calc(70px + env(safe-area-inset-top, 0px)); right:calc(8px + env(safe-area-inset-right, 0px)); z-index:65; width:54px; height:54px; border-radius:50%; font-size:26px; display:none; align-items:center; justify-content:center; background:linear-gradient(180deg, rgba(255,255,255,.4) 0%, rgba(255,255,255,0) 40%), linear-gradient(180deg, ${palette.cream} 0%, ${palette.creamShadow} 100%); border:4px solid ${palette.ink}; color:${palette.ink}; box-shadow:0 5px 0 ${palette.ink}; cursor:pointer; touch-action:manipulation; }
.ssp-map-fab--on { display:flex; }
.ssp-map-fab:active { transform:scale(0.94) translateY(3px); box-shadow:0 2px 0 ${palette.ink}; }
.ssp-flash { position:fixed; inset:0; pointer-events:none; z-index:99999; opacity:0; }
.ssp-podium { display:flex; flex-direction:column; gap:8px; max-height:44vh; overflow-y:auto; text-align:left; font-size:16px; }
.ssp-podium__row { background:${palette.cream}; border:3px solid ${palette.ink}; border-radius:14px; padding:8px 12px; box-shadow:0 3px 0 ${palette.ink}; }
.ssp-podium__row--win { background:${palette.sun}; font-weight:700; }
.ssp-vignette { position:fixed; inset:0; pointer-events:none; z-index:80;
  background:radial-gradient(ellipse at center, transparent 25%, rgba(43,29,78,0.4) 100%);
  opacity:0; transition:opacity 120ms ease-out; }
.ssp-fb-banner--gold { color:${palette.sun};
  font-size:clamp(28px, 7.5vw, 56px);
  text-shadow:0 3px 0 ${palette.ink}, 3px 0 0 ${palette.ink}, -3px 0 0 ${palette.ink}, 0 -3px 0 ${palette.ink},
    3px 3px 0 ${palette.ink}, -3px 3px 0 ${palette.ink}, 3px -3px 0 ${palette.ink}, -3px -3px 0 ${palette.ink},
    0 6px 0 ${palette.ink}; }
.ssp-fb-banner--gold.ssp-fb-banner--show { transform:translateX(-50%) scale(1.08); }
`;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/*  Party camera                                                       */
/* ------------------------------------------------------------------ */

interface CamFit {
  base: THREE.Vector3;
  look: THREE.Vector3;
}

/**
 * Fit the WHOLE board + scenery for the current aspect:
 * - scenery pad ~5.2u beyond the space-loop bounds (tents ~2.9u, ferris
 *   wheel ~4.2u) so corner landmarks never clip;
 * - distance = fit * distMul (fit = max bounds + pad), elevation per aspect;
 * - the camera shoots from the NORTH in landscape (ferris wheel in the near
 *   foreground, big + face-on; its wheel faces +/-z so only a north/south
 *   camera reads it), and from the classic SOUTH in portrait;
 * - lookAt biased toward the ferris corner so the signature landmark stays
 *   readable, with the board center projecting near the screen center.
 */

const FOLLOW_OFFSET = { y: 18, z: -12 } as const;

/** The party camera's framing of a player standing at `at`: high, pulled back, looking down. */
function followPose(at: THREE.Vector3): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const mall = activeBoard().theme === "mall";
  const off = mall ? MALL_FOLLOW_OFFSET : FOLLOW_OFFSET;
  const pos = at.clone();
  pos.y += off.y;
  pos.z += off.z;
  const look = at.clone();
  look.y += 2;
  return { pos, look };
}

/** How long a tap on the prize hint holds the camera on the next Star. */
const STAR_PEEK_SEC = 2.75;

/** A ceremony hold's longest beat (the star ceremony runs ~7.4 s); the director's watchdog adds 2 s. */
const HOLD_BEAT_SEC = 9;
/** Orb aiming and the throw. */
const AIM_BEAT_SEC = 6;
/** Camera-to-target distance past which the near plane is pulled out (see update). */
const FAR_VIEW = 60;

function computeCameraFit(): CamFit {
  const b = boardBounds();
  const { w, h } = viewportSize();
  const aspect = w / h;
  const portrait = aspect < 1;
  const cam = settings.matchCamera;
  if (activeBoard().theme !== "carnival") return computeWholeBoardFit(b, w, h, portrait);

  const fitX = b.maxX - b.minX + cam.sceneryPad * 2;
  const fitZ = b.maxY - b.minY + cam.sceneryPad * 2;
  const fit = Math.max(fitX, fitZ);

  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minY + b.maxY) / 2;

  const elev = portrait ? cam.elevPortrait : cam.elevLandscape;
  const m = fit * (portrait ? cam.distMulPortrait : cam.distMulLandscape);
  const H = m * Math.sin(elev);
  const D = m * Math.cos(elev);

  // North in landscape (ferris near + face-on), south in portrait; the
  // landscape camera sits slightly east of the board axis so the grass's far
  // edge exits the frame side (no sky wedge in the top strip).
  const base = new THREE.Vector3(cx + (portrait ? 0 : cam.camXLandscape), H, cz + (portrait ? D : -D));
  const look = new THREE.Vector3(
    cx + (portrait ? cam.lookXPortrait : cam.lookXLandscape),
    0,
    cz + (portrait ? cam.lookZPortrait : cam.lookZLandscape)
  );
  return { base, look };
}

/** HUD bands (px) the whole-board fit keeps the board clear of. */
const FIT_PAD_TOP = 120;
const FIT_PAD_BOTTOM = 96;
const FIT_PAD_SIDE = 8;

/**
 * Boards without the carnival's landmark framing (Downtown): the classic
 * south camera in both aspects, pulled back until every space (boardBounds)
 * projects inside the frame minus the HUD bands, then times def.cam.fit.
 */
function computeWholeBoardFit(
  b: ReturnType<typeof boardBounds>,
  w: number,
  h: number,
  portrait: boolean
): CamFit {
  const def = activeBoard();
  const cam = settings.matchCamera;
  const mall = def.theme === "mall";
  const elev = mall ? mallOverviewElev(portrait) : portrait ? cam.elevPortrait : cam.elevLandscape;
  const cx = (b.minX + b.maxX) / 2 + def.cam.center[0];
  const cz = (b.minY + b.maxY) / 2 + def.cam.center[1];
  const lookY = mall ? mallOverviewLookY() : 0;
  const look = new THREE.Vector3(cx, lookY, cz);
  const probe = new THREE.PerspectiveCamera(world.camera?.fov ?? 45, w / Math.max(1, h), 0.1, 1000);
  const corners = [
    new THREE.Vector3(b.minX, 0, b.minY),
    new THREE.Vector3(b.maxX, 0, b.minY),
    new THREE.Vector3(b.maxX, 0, b.maxY),
    new THREE.Vector3(b.minX, 0, b.maxY),
  ];
  const xLim = 1 - (2 * FIT_PAD_SIDE) / Math.max(1, w);
  const yTop = 1 - (2 * FIT_PAD_TOP) / Math.max(1, h);
  const yBot = -1 + (2 * FIT_PAD_BOTTOM) / Math.max(1, h);
  // Centre the board's projected band between the HUD bands.
  const yMid = (yTop + yBot) / 2;
  const place = (m: number): void => {
    probe.position.set(cx, m * Math.sin(elev), cz + m * Math.cos(elev));
    probe.lookAt(look);
    probe.updateMatrixWorld(true);
  };
  const fits = (m: number): boolean => {
    place(m);
    for (const c of corners) {
      const p = c.clone().project(probe);
      if (Math.abs(p.x) > xLim || p.y - yMid > yTop - yMid || p.y < yBot) return false;
    }
    return true;
  };
  let lo = 5;
  let hi = 600;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const m = hi * def.cam.fit;
  // Shift the look so the board's band sits between the HUD bands, not at NDC 0.
  const shift = (yMid * m * Math.tan(((probe.fov / 2) * Math.PI) / 180)) / Math.max(0.2, Math.sin(elev));
  const base = new THREE.Vector3(cx, m * Math.sin(elev), cz + m * Math.cos(elev) + shift);
  return { base, look: new THREE.Vector3(cx, lookY, cz + shift) };
}


interface Punch {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  t: number;
}

/** Active 3D star-travel animation, driven from the board update loop. */
interface StarTravelActive {
  group: THREE.Group;
  geo: THREE.ExtrudeGeometry;
  mat: THREE.MeshBasicMaterial;
  elapsed: number;
  duration: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  sparkleCooldown: number;
}

/** 5-pointed star shape for the traveling star mesh (replicates boardScenery's starShape5). */
/** Width of the purchase star, tip to tip: about a dice block. */
const STAR_SIZE = 1.15;

function starShape5(): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1 : 0.42;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

/* ------------------------------------------------------------------ */
/*  Screen state                                                       */
/* ------------------------------------------------------------------ */

interface BoardScreenState {
  _board?: BoardScene;
  _chars?: Character[];
  _hud?: ReturnType<typeof ui.hud>;
  _loop?: TurnLoop;
  _countdown?: MoveCountdown;
  _hint?: PrizeHint;
  _hintKey?: string;
  _hintDist?: number | null;
  _headY?: Map<number, number>;
  _rollWrap?: HTMLDivElement;
  _rollBtn?: ReturnType<typeof ui.button>;
  /** The gamepad on the board: A (confirm) presses ROLL. */
  _pad?: { poll(): PadPoll };
  _itemBar?: HTMLDivElement;
  _die?: HTMLDivElement;
  _die3d?: Die3DHandle;
  _dieFace?: HTMLDivElement;
  _flash?: HTMLDivElement;
  _vignette?: HTMLDivElement;
  _starTravels?: StarTravelActive[];
  _cam?: CamFit;
  /** A ceremony or peek holding the camera: the framing to restore, and the director shot it rides. */
  _camHold?: { base: THREE.Vector3; look: THREE.Vector3; shot: "ceremonyHold" | "reveal" } | null;
  _punch?: Punch | null;
  /** Orb aim / throw: the follow camera looks here instead of the active player. */
  _camAim?: THREE.Vector3 | null;
  /** True while a prize-hint tap holds the camera on the next Star. */
  _peekStar?: boolean;
  _endStarPeek: () => void;
  _orbMarkers?: OrbMarkers;
  /** One-time beginner tips (src/ui/tips.ts). */
  _tips?: TipsHandle;
  /** The board camera's layers (kit/camera): springs, swoops, output spring, shake. */
  _director?: Director;
  _releaseHold(): void;
  /** Reused scratch for the walk look-ahead point. */
  _aheadPt?: THREE.Vector3;
  _t?: number;
  _onResize?: () => void;
  _offResize?: () => void;
  _pauseBtn?: { el: HTMLButtonElement; destroy: () => void };
  _mapBtn?: HTMLButtonElement;
  _mapLook?: MapLook;
  _pause?: PauseOverlayHandle;
  _onPauseKey?: (e: KeyboardEvent) => void;
  _unfreezeAutoplay?: boolean;
  /** Match-start cinematic board showcase (hotspots, twists, secret hints & star reveal). */
  _intro?: { showcase: BoardShowcaseHandle; done: () => void };
  _startIntro: (def: BoardDef, hud: IntroHud, done: () => void) => void;
  /** Line-up, board tour, and order-block roll (boardOpening.ts) while it plays. */
  _opening?: Opening;
  _startOpening: (def: BoardDef, hud: IntroHud) => void;

  _finaleShown?: boolean;
  _hopTrail?: HopTrailHandle;
  _diegetic?: DiegeticWorldHandle;
  _secrets?: BoardSecretsHandle;
  _emoteWheel?: EmoteWheelHandle;
  _photoMode?: PhotoModeHandle;
  _minimap?: MinimapHandle;
  _rain?: RainSystemHandle;
  _timers: number[];
  _schedule: (fn: () => void, ms: number) => number;
  _clearTimers: () => void;
  _unsubs: Array<() => void>;
  _updateHudExtras: () => void;
  _readHudView: () => HudView;
  _openPause: () => void;
  _closePause: () => void;
}

/** What the flyover needs from the HUD: banners. */
type IntroHud = { showBanner: (text: string, opts?: { durationMs?: number; style?: "default" }) => unknown };

/** The move graph as it stands this round (the Funhouse Gate applied). */
const graphDef = () => {
  const def = activeBoard();
  return { next: liveNext(def, match.gateOpen), startIndex: def.startIndex };
};

function projectToScreen(pos: THREE.Vector3): { x: number; y: number } | null {
  const cam = world.camera;
  if (!cam) return null;

  // Three.js updates camera.matrixWorldInverse inside renderer.render().
  // Callers fire during screens.update() (BEFORE render), so on the first
  // frame it is identity and on subsequent frames it is one frame behind —
  // projecting points far off-screen (x ≈ -193px on a 390px viewport).
  // Fix: refresh the matrix before projecting.
  cam.updateMatrixWorld();
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

  const v = pos.clone().project(cam);

  // Guard: return null for off-screen / behind-camera points so callers
  // can skip rather than pile up invisible DOM nodes.
  if (v.z < -1 || v.z > 1 || v.x < -1.5 || v.x > 1.5 || v.y < -1.5 || v.y > 1.5) {
    return null;
  }

  return {
    x: (v.x * 0.5 + 0.5) * viewportSize().w,
    y: (-v.y * 0.5 + 0.5) * viewportSize().h,
  };
}

/**
 * Screen point for the move countdown: the head's projection kept inside a safe band of the viewport
 * (clear of the corner cards, the hint and ROLL), so a swooping camera never makes the number blink out
 * mid-walk. null only when the point is not in front of the camera.
 */
function projectCountdown(pos: THREE.Vector3): { x: number; y: number } | null {
  const cam = world.camera;
  if (!cam) return null;
  cam.updateMatrixWorld();
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  const v = pos.clone().project(cam);
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z > 1) return null;
  const { w, h } = viewportSize();
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
  return {
    x: clamp((v.x * 0.5 + 0.5) * w, 28, w - 28),
    y: clamp((-v.y * 0.5 + 0.5) * h, 190, h - 190),
  };
}

/** Module-level sparkle emitter (reused by ceremony.sparkle + star-travel trail). */
function emitSparkle(x: number, y: number, count: number, color: string): void {
  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    const size = 4 + ((i * 37) % 8);
    el.style.cssText = `
      position: fixed; left: ${x}px; top: ${y}px;
      width: ${size}px; height: ${size}px;
      background: ${color};
      clip-path: polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%);
      z-index: 96; pointer-events: none;
      transform: translate(-50%,-50%);
    `;
    document.body.appendChild(el);
    const angle = (i / count) * Math.PI * 2;
    const dist = 30 + (i % 5) * 18;
    const vx = Math.cos(angle) * dist;
    const vy = Math.sin(angle) * dist - 20;
    try {
      el.animate(
        [
          { transform: "translate(-50%,-50%) scale(0)", opacity: 0 },
          { transform: `translate(calc(-50% + ${vx.toFixed(0)}px), calc(-50% + ${vy.toFixed(0)}px)) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(calc(-50% + ${(vx * 1.3).toFixed(0)}px), calc(-50% + ${(vy * 1.3 + 40).toFixed(0)}px)) scale(0.3)`, opacity: 0 },
        ],
        { duration: 550 + (i % 4) * 80, easing: "cubic-bezier(.2,.55,.35,1)", fill: "both" }
      ).onfinish = () => el.remove();
    } catch {
      window.setTimeout(() => el.remove(), 700);
    }
  }
}

/** The impact frame: two frames of ink at 60 fps. */
const IMPACT_FRAME_MS = 33;
/** How long an onlooker's cheer, groan or look lasts before they go back to idle. */
const REACT_HOLD_SEC = 1.6;

const boardScreenImpl: BoardScreenState & Screen = {
  id: "board",
  _timers: [],
  _unsubs: [],

  _schedule(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      const idx = this._timers.indexOf(id);
      if (idx !== -1) this._timers.splice(idx, 1);
      fn();
    }, ms);
    this._timers.push(id);
    return id;
  },

  _clearTimers(): void {
    for (const id of this._timers) window.clearTimeout(id);
    this._timers.length = 0;
  },

  enter() {
    this._clearTimers();
    injectBoardStyles();
    document.body.classList.add("ssp-board-on");
    ui.clearScreen();
    this._t = 0;
    this._punch = null;
    this._finaleShown = false; // a fresh board entry can reach the finale again (rematch)

    // ---- match: start a default one when nothing is running (URL-direct) ----
    const params = new URLSearchParams(window.location.search);
    // URL-direct boards (?screen=board: critics, probes) skip the intro flyover.
    const urlDirect = match.players.length === 0;
    if (match.players.length === 0) {
      const seed = Number(params.get("seed") ?? "1");
      const used = Number.isFinite(seed) ? seed : 1;
      // Pass the URL seed in so pack assignment and the match share it.
      // The reset below restarts the dice stream at that seed (pack picks
      // use their own stream and do not consume this one).
      setOnlineMatch(false);
      const seated = roster.slice(0, MATCH_SEATS);
      startMatch(
        seated.map((c) => c.key),
        seated.map((c) => c.name),
        10,
        used,
      );
      rng.reset(used);
      match.seed = used;
    }
    if (params.get("autoplay") === "1") {
      setAutoplay(true);
    }
    bus.emit("match:start", { seed: match.seed, players: match.players.map((p) => p.id) });

    // Roll for turn order (Mario Party style) — only on fresh start
    if (match.orderRolls.length === 0) {
      rollForTurnOrder();
    }

    // ---- board ----
    const boardDef = activeBoard();
    audio.reverb(themeOf(boardDef)); // the board's room: fairground, ship's hull, mall atrium
    const board = buildBoardScene(boardDef);
    this._board = board;
    this._camAim = null;
    this._orbMarkers = createOrbMarkers(board);
    this._tips?.dispose();
    if (match.turn === 1 && !match.startCoinsDealt) resetRemindersForMatch();
    this._tips = installTips();
    // Lively time of day snaps to this turn's look before the first frame.
    board.setTimeOfDay(match.turn, match.totalTurns);
    const activeToybox = getActiveToybox();
    if (activeToybox.isToyboxMatch && activeToybox.timeOfDayLock !== "auto") {
      board.setLightingOverride(activeToybox.timeOfDayLock);
    }
    board.setWanderingBalloon(match.players.length > 0 ? match.wanderingBalloonPos : null);
    board.setFixedBalloonsSwapped(match.fixedBalloonsSwapped);

    // 3D pipped die — arcs, tumbles, lands on the sim's face.
    // Falls back to the DOM die if the 3D die throws.
    try {
      this._die3d = createDie3d(world.scene!, world.camera!, board);
    } catch (e) {
      console.error("[SSP] 3D die failed, falling back to DOM die:", e);
      this._die3d = undefined;
    }

    // North-side party camera in landscape: the disk icons (designed to read
    // upright from the south) get a 180deg in-plane flip so they stay upright.
    if (viewportSize().w / viewportSize().h >= 1) {
      for (let i = 0; i < boardDef.spaces.length; i++) {
        for (const c of board.spaceMesh(i).children) {
          if (c instanceof THREE.Mesh && Math.abs(c.rotation.y - Math.PI / 2) < 1e-4) {
            c.rotation.y = -Math.PI / 2;
          }
        }
      }
    }

    // ---- characters at their current match space (start on fresh match, saved space on resume) ----
    const equippedHat = getProfile().equipped.hatId;
    this._chars = match.players.map((p, i) => {
      const off = PLAYER_OFFSETS[i] ?? [0, 0];
      const spPos = board.spaceWorldPos(p.space ?? boardDef.startIndex);
      const ch = createCharacter(p.kind);
      if (p.controller === "local") ch.setHat(equippedHat);
      ch.group.position.set(spPos.x + off[0], spPos.y, spPos.z + off[1]);
      ch.group.scale.setScalar(0.92);
      ch.setFacing(Math.PI / 4 + i);
      ch.anim.idle();
      world.scene?.add(ch.group);
      return ch;
    });

    // ---- Fun & Motivation 3D world layers (purely cosmetic, zero gameplay RNG) ----
    if (world.scene) {
      this._hopTrail = createHopTrailSystem(world.scene);
      this._diegetic = createDiegeticWorld(world.scene, board);
      this._rain = createRainWeatherSystem(140, 28);
      world.scene.add(this._rain.group);
      if (world.camera && world.renderer) {
        this._secrets = createBoardSecrets(
          world.scene,
          world.camera,
          world.renderer.domElement,
          match.boardId,
          board,
          () =>
            !this._pause?.isOpen() &&
            !this._photoMode?.isActive() &&
            !document.querySelector(".ssp-shop") &&
            !document.querySelector(".ssp-popup"),
        );
      }
    }

    // ---- Wayfinding Minimap + Spatial Reverb Zone ----
    _charSquashY.fill(1);
    _charSquashVel.fill(0);
    _lastBoardTurn = -1;
    _lastBoardGate = null;
    _lastBoardSwap = null;
    spatialAudio.setReverbZone(
      match.boardId === "cruise-ship" ? "cruise" : match.boardId === "bubble-gum-mall" ? "mall" : "fairground",
    );
    if (featureFlags.minimap) {
      this._minimap = createBoardMinimap(
        boardDef.spaces.map((sp, index) => {
          const wp = board.spaceWorldPos(index);
          return { index, x: wp.x, z: wp.z, kind: sp.type };
        }),
      );
    }

    // ---- HUD ----
    const hud = ui.hud();
    this._hud = hud;
    setHudViewReader(() => this._readHudView());
    this._countdown = createMoveCountdown();
    this._hint = createPrizeHint({
      onPeek: () => {
        // A peek at the next Star rides the W1 director's hold shot: the
        // follow framing glides over to the balloon's space and back.
        const cam = world.camera;
        if (!this._director || !this._board || !this._cam || !cam) return;
        if (this._peekStar) {
          this._endStarPeek();
          return;
        }
        if (this._camHold) return; // a ceremony owns the camera
        const idx = match.starBalloonPos;
        const pos = this._board.spaceWorldPos(idx);
        this._board.highlight(idx);
        audio.sfx.play("whoosh", { volume: 0.5 });
        this._camHold = { base: this._cam.base.clone(), look: this._cam.look.clone(), shot: "reveal" };
        this._cam.look.copy(pos).add(new THREE.Vector3(0, 2.0, 0));
        this._peekStar = true;
        // A star reveal shot: a crane arc over, and main's 39.5° peek zoom.
        this._director.request("hold", "reveal", STAR_PEEK_SEC);
        this._schedule(() => this._endStarPeek(), STAR_PEEK_SEC * 1000);
      },
    });
    this._hintKey = undefined;
    this._hintDist = null;
    this._headY = new Map();
    this._chars.forEach((ch, pid) => {
      this._headY?.set(pid, new THREE.Box3().setFromObject(ch.group).max.y - ch.group.position.y);
    });

    // ---- ROLL button (gold, pulsing — pulse is an inner glow so the
    // ---- wrap stays a STABLE hit target for automation and real fingers)
    const rollWrap = document.createElement("div");
    rollWrap.className = "ssp-roll-wrap";
    const rollBtn = ui.button({
      label: "ROLL!",
      kind: "gold",
      size: "lg",
      ariaLabel: "Roll the dice",
      onClick: () => this._loop?.rollPressed(),
    });
    rollBtn.el.classList.add("ssp-roll-pulse");
    rollWrap.appendChild(rollBtn.el);
    document.body.appendChild(rollWrap);
    this._rollWrap = rollWrap;
    this._rollBtn = rollBtn;

    // ---- pause button (top-right corner, MP7-style) ----
    const pauseBtn = makePauseButton(() => {
      if (this._pause && !this._pause.isOpen()) this._openPause();
    });
    document.body.appendChild(pauseBtn.el);
    this._pauseBtn = pauseBtn;

    const mapBtn = document.createElement("button");
    mapBtn.type = "button";
    mapBtn.className = "ssp-map-fab";
    mapBtn.textContent = "🔍";
    mapBtn.setAttribute("aria-label", "Look at the map");
    mapBtn.addEventListener("click", () => {
      if (this._mapLook?.isOpen()) this._mapLook.close();
      else this._mapLook?.open();
    });
    document.body.appendChild(mapBtn);
    this._mapBtn = mapBtn;
    if (world.camera) {
      this._mapLook = createMapLook({
        camera: world.camera,
        bounds: boardBounds(),
        onChange: (open) => {
          if (!open && world.camera && this._director && this._mapLook) {
            // Hand the live map vantage back to the director so it glides down, not cuts
            this._director.reset(world.camera.position, this._mapLook.getLookTarget(), world.camera.fov);
          }
        },
      });
    }

    // ---- pause overlay (lives over the board, freezes on open) ----
    this._pause = createPauseOverlay({
      onResume: () => this._closePause(),
      onQuit: (saveSlot) => {
        this._pause?.close();
        this._unfreezeAutoplay = false;
        if (saveSlot !== null && !onlineMatch() && match.players.length > 0 && match.phase !== "ended" && match.phase !== "results") {
          const snap = captureBoardSnapshotDataUrl(world.renderer, world.scene, world.camera);
          saveCurrentPartyToSlot(saveSlot, snap);
        }
        this.exit();
        screens.goto("title");
      },
    });

    // ---- keyboard: Escape toggles the pause overlay (P is reserved for Photo Mode) ----
    this._onPauseKey = (e: KeyboardEvent) => {
      if (!this._pause) return;
      if (this._photoMode?.isActive()) return;
      // A modal owns the keyboard while it is up: closing the shop with Escape must
      // not also pop the pause menu behind it.
      if (document.querySelector(".ssp-shop") || document.querySelector(".ssp-popup")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (this._pause.isOpen()) {
          this._closePause();
        } else {
          this._openPause();
        }
      }
    };
    window.addEventListener("keydown", this._onPauseKey);

    // ---- item bar (pre-roll items for the human) ----
    const itemBar = document.createElement("div");
    itemBar.className = "ssp-item-bar";
    document.body.appendChild(itemBar);
    this._itemBar = itemBar;

    // ---- big DOM die ----
    const die = document.createElement("div");
    die.className = "ssp-die";
    die.style.display = "none";
    const dieFace = document.createElement("div");
    dieFace.className = "ssp-die__face";
    dieFace.textContent = "?";
    die.appendChild(dieFace);
    document.body.appendChild(die);
    this._die = die;
    this._dieFace = dieFace;

    const diceView: DiceView = {
      show() {
        die.style.display = "flex";
      },
      hide() {
        die.style.display = "none";
        die.classList.remove("ssp-die--tumble", "ssp-die--slam");
        dieFace.textContent = "?";
      },
      tumble(count = 3) {
        dieFace.textContent = "?".repeat(Math.max(1, Math.min(6, count)));
        die.classList.remove("ssp-die--slam");
        die.classList.add("ssp-die--tumble");
      },
      setFace(n: number | readonly number[]) {
        die.classList.remove("ssp-die--tumble");
        dieFace.textContent = Array.isArray(n) ? n.join("+") : String(n);
        die.classList.add("ssp-die--slam");
        try {
          dieFace.animate(
            [
              { transform: "scale(2.2) rotate(-14deg)", opacity: 0.2 },
              { transform: "scale(0.92)", opacity: 1, offset: 0.6 },
              { transform: "scale(1.06) rotate(3deg)", offset: 0.8 },
              { transform: "scale(1) rotate(0deg)" },
            ],
            { duration: 340, easing: "cubic-bezier(.2,1.4,.4,1)" }
          );
        } catch {
          /* WAAPI unavailable — die still lands */
        }
      },
      hover(_pid: number, count = 3) {
        // 2D fallback: show ? placeholders for all dice about to be thrown
        die.style.display = "flex";
        dieFace.textContent = "?".repeat(Math.max(1, Math.min(6, count)));
        die.classList.remove("ssp-die--slam");
      },
    };

    // ---- Grumpus lava flash overlay ----
    const flash = document.createElement("div");
    flash.className = "ssp-flash";
    document.body.appendChild(flash);
    this._flash = flash;

    // Gold/bubble vignette overlay for ceremony background reactions.
    const vignette = document.createElement("div");
    vignette.className = "ssp-vignette";
    document.body.appendChild(vignette);
    this._vignette = vignette;

    /* A red-space STING, not a red screen: snap to peak, then fade over ~0.42s.
       Wall-clock timed (game dt is useless here: at speed=2 it expires in ~4 frames), and
       mirrored to __SSP_FLASH so a probe can verify the timeline without racing
       Playwright's screenshot stall, which cannot catch a sub-500ms flash. */
    const STING_PEAK = 0.62;
    const STING_DUR = 420;
    const stingFlash = (color: string) => {
      if (!flash) return;
      flash.style.background = color;
      flash.style.transition = "none";
      flash.style.opacity = String(STING_PEAK);
      (globalThis as any).__SSP_FLASH = { at: performance.now(), peak: STING_PEAK, dur: STING_DUR };
      requestAnimationFrame(() => {
        flash.style.transition = `opacity ${STING_DUR}ms ease-out`;
        flash.style.opacity = "0";
      });
      this._schedule(() => {
        flash.style.opacity = "0";
        flash.style.background = "";
        (globalThis as any).__SSP_FLASH = null;
      }, STING_DUR + 220);
    };

    // ---- camera: fit for the current aspect, then drive the loop ----
    this._cam = computeCameraFit();
    const cam = world.camera!;
    cam.fov = 44.5;
    cam.updateProjectionMatrix();
    cam.position.copy(this._cam.base);
    cam.lookAt(this._cam.look);

    // The camera director: springs, swoops, output spring and shake in one place.
    // A ceremony that forgets to release its shot is released by the watchdog.
    this._director = createDirector({
      onExpire: (owner) => {
        if (owner === "hold") {
          this._peekStar = false;
          this._releaseHold();
        }
        if (owner === "aim") this._camAim = null;
      },
    });
    this._director.reset(this._cam.base, this._cam.look);

    // ---- the feel kit's board sink: where moment() lands on this screen ----
    // The impact frame is two frames of ink on the flash overlay; a colour
    // flash asked for while it shows waits for it to clear.
    let impactUntil = 0;
    const pulseFlash = (color: string, ms: number, strength: number): void => {
      if (!flash) return;
      const wait = impactUntil - performance.now();
      if (wait > 0) {
        window.setTimeout(() => pulseFlash(color, ms, strength), wait + 1);
        return;
      }
      flash.style.background = color;
      flash.style.transition = "none";
      flash.style.opacity = String(0.55 * strength);
      requestAnimationFrame(() => {
        flash.style.transition = `opacity ${Math.max(60, ms)}ms ease-out`;
        flash.style.opacity = "0";
      });
    };
    const impactFrame = (): void => {
      if (!flash) return;
      impactUntil = performance.now() + IMPACT_FRAME_MS;
      flash.style.background = palette.ink;
      flash.style.transition = "none";
      flash.style.opacity = "0.85";
      window.setTimeout(() => {
        if (performance.now() + 1 < impactUntil) return; // a newer impact frame owns the overlay
        flash.style.opacity = "0";
      }, IMPACT_FRAME_MS);
    };
    const walkerPos = new THREE.Vector3();
    const seatPos = (seat: number | undefined): THREE.Vector3 => {
      const ch = this._chars?.[seat ?? match.currentPlayer];
      return ch ? ch.group.position : walkerPos.copy(this._cam?.look ?? walkerPos);
    };
    setFeelSink(
      createBoardFeelSink({
        audio,
        seatPos,
        flash: pulseFlash,
        sparkle: (pos, count, color) => {
          const sc = projectToScreen(pos);
          if (sc) emitSparkle(sc.x, sc.y - 20, count, color);
        },
        confetti: (pos, count) => {
          const sc = projectToScreen(pos);
          if (sc) ui.confettiBurst(sc.x, sc.y, { count, sound: null });
        },
        burst: (pos, kind, count) => {
          // The lively board's pooled 3D burst; with `?lively=0` a screen sparkle stands in.
          if (burstAt(pos, kind, count)) return;
          const sc = projectToScreen(pos);
          if (sc) emitSparkle(sc.x, sc.y, count, kind === "puff" ? palette.cream : palette.sun);
        },
        impactFrame,
        cast: () => ({
          walker: match.currentPlayer,
          stars: match.players.map((p) => p.stars),
          coins: match.players.map((p) => p.coins),
          key: (seat) => this._chars?.[seat]?.kind.key ?? "",
          current: (seat) => this._chars?.[seat]?.anim.current(),
        }),
        act: (seat, beat, size, actor) => {
          const anim = this._chars?.[seat]?.anim;
          if (!anim) return;
          // Looping beats play as timed reactions; the one-shots end on their own.
          if (beat === "cheer") anim.cheer(size, REACT_HOLD_SEC);
          else if (beat === "sad") anim.sad(size, REACT_HOLD_SEC);
          else if (beat === "shock") anim.shock(size);
          else if (beat === "laugh") anim.laugh(size);
          else if (beat === "sulkBig") anim.sulkBig(size);
          else anim.lookAt(seatPos(actor).clone(), REACT_HOLD_SEC);
        },
        screenX: (pos) => {
          const sc = projectToScreen(pos);
          return sc ? sc.x / Math.max(1, viewportSize().w) : undefined;
        },
      })
    );
    setFeelMode("board");

    const onResize = (): void => {
      if (this._cam) this._cam = computeCameraFit();
    };
    this._offResize = onViewportChange(onResize);
    this._onResize = onResize;

    // ---- feedback wiring: route HUD banners through the queue, ----
    // ---- listen for coin changes + happenings + star buys.    ----
    this._unsubs = [];
    // The Cruise Ship's Sea Report rides along on the hint pill for the round.
    this._unsubs.push(bus.on("board:sea", ({ kind }) => this._hint?.setNote(seaReport(kind).short)));
    const suppressNextBanner = { current: false };
    const queuedHud = {
      ...hud,
      showBanner: (text: string, opts?: { durationMs?: number; style?: "default" | "green" | "grumpus" | "gold"; priority?: "normal" | "high" | "critical" }) => {
        if (suppressNextBanner.current) {
          suppressNextBanner.current = false;
          return { el: document.createElement("div"), destroy() {} };
        }
        const { durationMs, style, priority } = opts ?? {};
        // Star ceremony: clear any active turn banner so the gold spectacle takes center stage.
        if (style === "gold") {
          ui.clearFeedback();
        }
        return queue.banner(text, { durationMs, style, priority });
      },
    };
    const charPos = (pid: number): THREE.Vector3 => {
      const off = PLAYER_OFFSETS[pid] ?? [0, 0];
      const v = board.spaceWorldPos(match.players[pid]?.space ?? 0);
      v.x += off[0];
      v.z += off[1];
      return v;
    };
    this._unsubs.push(
      bus.on("coins:change", ({ player, delta }) => {
        if (delta === 0) return;
        const pos = charPos(player);
        const sc = projectToScreen(pos);
        if (sc) {
          ui.showFloatingNumber(sc.x, sc.y - 30, delta);
        }
      })
    );
    this._unsubs.push(
      bus.on("happening:event", ({ player, label, eventId }) => {
        suppressNextBanner.current = true;
        // Clear any active turn banner so the happening banner fires immediately.
        ui.clearFeedback();
        const isGrumpus = eventId.startsWith("grumpus");
        queue.happening(label, {
          durationMs: 1900,
          kind: isGrumpus ? "grumpus" : "green",
        });
      })
    );
    this._unsubs.push(
      bus.on("star:buy", ({ player, spent }) => {
        if (spent <= 0) return;
        const pos = charPos(player);
        const sc = projectToScreen(pos);
        if (sc) ui.showFloatingNumber(sc.x, sc.y - 30, -spent);
      })
    );
    this._unsubs.push(
      bus.on("star:balloon_moved", ({ from, to }) => {
        const burst = (index: number, count: number): void => {
          const sc = projectToScreen(board.spaceWorldPos(index));
          if (sc) ui.confettiBurst(sc.x, sc.y, { count, sound: null });
        };
        burst(from, 46);
        burst(to, 32);
      })
    );
    this._unsubs.push(
      bus.on("player:move", ({ player, from }) => {
        // Tactile hop launch stretch for every moving character
        if (player >= 0 && player < _charSquashY.length) {
          _charSquashY[player] = 1.16;
          _charSquashVel[player] = 0;
        }
        if (playerController(player) !== "local") return;
        const trailId = getProfile().equipped.trailId;
        if (trailId === "trail_none") return;
        const pos = this._chars?.[player]?.group.position ?? board.spaceWorldPos(from);
        this._hopTrail?.emit(pos, trailId);
      }),
      bus.on("dice:roll", ({ player }) => {
        // Multi-dice items emit dice:roll per die in the same frame — fire camera/haptic punch once
        const now = performance.now();
        if (now - _lastDiceFeelAt > 120) {
          _lastDiceFeelAt = now;
          showSubtitle("capDice");
        }
        if (player >= 0 && player < _charSquashY.length) {
          _charSquashY[player] = 1.24;
          _charSquashVel[player] = 0;
        }
        const activeCh = this._chars?.[player];
        if (activeCh) {
          spatialAudio.playSpatial({
            id: "dice-smash",
            freqHz: 520,
            durationSec: 0.14,
            position: activeCh.group.position,
            priority: 7,
          });
          qualityMonitor.heatmap.recordWorldPos(activeCh.group.position.x, activeCh.group.position.z);
        }
      }),
      bus.on("star:buy", ({ player }) => {
        showSubtitle("capStar", 2600);
        if (player >= 0 && player < _charSquashY.length) {
          _charSquashY[player] = 1.32;
          _charSquashVel[player] = 0;
        }
        const activeCh = this._chars?.[player];
        if (activeCh) {
          spatialAudio.playSpatial({
            id: "star-claim",
            freqHz: 880,
            durationSec: 0.28,
            position: activeCh.group.position,
            priority: 10,
          });
        }
      }),
      bus.on("coins:change", ({ player, delta }) => {
        if (delta > 0) {
          showSubtitle("capCoin", 1400);
        } else if (delta < 0) {
          if (player >= 0 && player < _charSquashY.length) {
            _charSquashY[player] = 0.78;
            _charSquashVel[player] = 0;
          }
        }
      }),
    );

    // ---- Social Emote Wheel & Live 3D Photo Mode ----
    this._emoteWheel = installEmoteWheel({
      chars: this._chars,
      getPlayerPos: (pid) => this._chars?.[pid]?.group.position.clone() ?? charPos(pid),
      projectToScreen,
      isBlocked: () =>
        Boolean(
          this._pause?.isOpen() ||
            this._photoMode?.isActive() ||
            document.querySelector(".ssp-shop") ||
            document.querySelector(".ssp-popup"),
        ),
    });
    if (world.renderer && world.scene && world.camera) {
      this._photoMode = installPhotoMode({
        renderer: world.renderer,
        scene: world.scene,
        camera: world.camera,
        chars: this._chars,
        getDefaultLook: () => (this._director?.out.look ?? new THREE.Vector3(0, 1, 0)).clone(),
        setLightingOverride: (mode) => {
          const toy = getActiveToybox();
          if (mode === "live" && toy.isToyboxMatch && toy.timeOfDayLock !== "auto") {
            board.setLightingOverride(toy.timeOfDayLock);
          } else {
            board.setLightingOverride(mode);
          }
        },
        canOpen: () =>
          !this._pause?.isOpen() &&
          !this._intro &&
          !this._opening &&
          !document.querySelector(".ssp-shop") &&
          !document.querySelector(".ssp-popup"),
      });
    }

    // ---- turn loop (created but not started yet) ----
    this._loop = createTurnLoop({
      board,
      chars: this._chars,
      hud: queuedHud,
      rollButton: rollBtn,
      dice: this._die3d ?? diceView,
      itemBar,
      punchCamera: (target: THREE.Vector3) => {
        // A small push in from where the camera already is (not from the
        // whole-board overview, which used to swing the view on every roll).
        const f = this._director?.follow;
        if (!f) return;
        this._punch = {
          pos: f.pos.clone().lerp(target, 0.14),
          look: f.look.clone().lerp(target, 0.35),
          t: 0,
        };
      },
      ceremony: {
        focusCamera: (target: THREE.Vector3, intensity: number) => {
          // Lean toward the moment from the current framing, never a jump cut.
          const f = this._director?.follow;
          if (!f) return;
          const k = Math.min(0.5, Math.max(0, intensity));
          this._punch = {
            pos: f.pos.clone().lerp(target, k * 0.4),
            look: f.look.clone().lerp(target, k),
            t: 0,
          };
        },
        holdCamera: (pos: THREE.Vector3, look: THREE.Vector3, fov: number, kind?: "star-ceremony" | "star-reveal" | "custom") => {
          if (!this._cam) return;
          // A star reveal cranes over like a peek; other holds ride the ceremony shot.
          // The director glides to the ceremony's FOV instead of cutting to it.
          const shot = kind === "star-reveal" ? "reveal" : "ceremonyHold";
          if (!this._camHold) this._camHold = { base: this._cam.base.clone(), look: this._cam.look.clone(), shot };
          this._camHold.shot = shot;
          this._peekStar = false;
          this._director?.request("hold", shot, HOLD_BEAT_SEC, fov);
          this._cam.base.copy(pos);
          this._cam.look.copy(look);
        },
        aimCamera: (target: THREE.Vector3 | null) => {
          this._camAim = target ? target.clone() : null;
          // Glide (not snap) there and back again: the director softens both ways.
          if (target) this._director?.request("aim", "aim", AIM_BEAT_SEC);
          else this._director?.release("aim");
        },
        releaseCamera: () => {
          this._director?.release("hold");
          this._releaseHold();
        },
        projectToScreen,
        flashOverlay: (color: string) => {
          this._die3d?.flash(color);
          if (!flash) return;
          flash.style.zIndex = "9999999";
          flash.style.setProperty("z-index", "9999999", "important");
          stingFlash(color);
        },
        shakeScreen: (amp: number, _duration: number) => {
          // Trauma (kit/feel) replaces the old CSS canvas shake: it decays on its
          // own, honours the comfort gates, and rides the camera director.
          addTrauma(Math.min(0.7, Math.max(0, amp / 12)));
        },
        sparkle: (x: number, y: number, count: number, color: string) => {
          emitSparkle(x, y, count, color);
        },
        starTravel: (startPos: THREE.Vector3, endPos: THREE.Vector3, duration: number) => {
          if (!world.scene) return;
          // A chunky upright gold star about the size of a dice block
          // (STAR_SIZE across), ink-outlined, spinning on its own axis.
          const geo = new THREE.ExtrudeGeometry(starShape5(), {
            depth: 0.32, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 2,
          });
          geo.center();
          const mat = new THREE.MeshBasicMaterial({ color: palette.sun, transparent: true, opacity: 1 });
          const star = new THREE.Mesh(geo, mat);
          // Ink outline shell (BackSide = silhouette border)
          const shell = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
            color: palette.ink, side: THREE.BackSide, transparent: true, opacity: 1,
          }));
          shell.scale.setScalar(1.14);
          star.add(shell);
          const group = new THREE.Group();
          group.add(star);
          group.scale.setScalar(0.001);
          group.position.copy(startPos);
          group.position.y = startPos.y + 1.2; // pops out of the balloon
          world.scene?.add(group);
          (boardScreenImpl._starTravels = boardScreenImpl._starTravels ?? []).push({
            group, geo, mat, elapsed: 0, duration,
            start: startPos.clone(), end: endPos.clone(), sparkleCooldown: 0,
          });
        },
        vignettePulse: (color: string, intensity: number, duration: number) => {
          const v = boardScreenImpl._vignette;
          if (!v) return;
          // Parse hex color (#RRGGBB) to rgb; fall back to ink.
          let r = 43, g = 29, b = 78;
          const h = color.replace("#", "");
          if (h.length === 6) {
            r = parseInt(h.slice(0, 2), 16);
            g = parseInt(h.slice(2, 4), 16);
            b = parseInt(h.slice(4, 6), 16);
          }
          v.style.background = `radial-gradient(ellipse at center, transparent 25%, rgba(${r},${g},${b},${intensity}) 100%)`;
          v.style.transition = "opacity 120ms ease-out";
          v.style.opacity = "1";
          const holdMs = Math.max(50, Math.round(duration * 1000) - 520);
          this._schedule(() => {
            v.style.transition = "opacity 400ms ease-out";
            v.style.opacity = "0";
            this._schedule(() => { if (v) v.style.background = ""; }, 400);
          }, holdMs);
        },
      },
      projectToScreen,
      flashOverlay: (color: string) => {
        this._die3d?.flash(color);
        if (!flash) return;
        // DOM flash as visual backup (3D WebGL flash is the census path)
        // Inline style for immediate render; WAAPI drives the fade-out.
        flash.style.background = color;
        flash.style.opacity = "0.62";
        flash.animate(
          [
            { opacity: "0.62", backgroundColor: color },
            { opacity: "0", backgroundColor: "transparent" },
          ],
          { duration: 420, easing: "ease-out", fill: "forwards" }
        );
        (globalThis as any).__SSP_FLASH = { at: performance.now(), peak: 0.62, dur: 420 };
        this._schedule(() => {
          flash.style.background = "";
          (globalThis as any).__SSP_FLASH = null;
        }, 640);
      },
    });

    // Mario Party "roll to see who goes first" — show the rolls with suspense
    // The match and first turn only start after the order ceremony finishes.
    const orderCeremony = (): void => {
      const order = match.turnOrder;
      const rolls = match.orderRolls;

      queuedHud.showBanner("ROLLING FOR TURN ORDER!", { durationMs: 1200, style: "default" });

      let delay = 1400;
      order.forEach((pid) => {
        const p = match.players[pid];
        if (!p) return;
        const roll = rolls[pid] || 1;
        this._schedule(() => {
          queuedHud.showBanner(`${playerLabel(pid)} rolled ${roll}!`, { durationMs: 850, style: "default" });
        }, delay);
        delay += 900;
      });

      this._schedule(() => {
        const first = match.players[order[0]];
        if (first) {
          queuedHud.showBanner(`${labelDoes(first.id, "GO", "GOES")} FIRST!`, { durationMs: 1500, style: "default" });
        }
        // The match now officially begins. The first player in the determined order gets their turn.
        this._loop?.start();
      }, delay + 150);
    };
    const wasResumed = match.resumedFromSave === true;
    if (wasResumed) {
      match.resumedFromSave = false;
      this._loop?.start();
    } else if (match.orderRolls.length > 0 && match.turn === 1 && !match.startCoinsDealt) {
      // Match-start flyover over the island first (menu starts only; never
      // under autoplay, ?speed, reduced motion, or online play). ?intro=1
      // forces it, ?intro=0 turns it off.
      const introParam = flagRaw("intro");
      const wantIntro =
        introParam === "1" ||
        (introParam !== "0" &&
          !urlDirect &&
          !isAutoplay() &&
          params.get("autoplay") !== "1" &&
          playSpeed() === 1 &&
          !prefersReducedMotion() &&
          !onlineMatch());
      if (wantIntro && this._cam) {
        // Flyover, then the Mario Party opening: line up, optional board
        // tour, everyone hits an order block, then the loop deals coins.
        rollBtn.setVisible(false);
        this._startIntro(boardDef, queuedHud, () => this._startOpening(boardDef, queuedHud));
      } else {
        orderCeremony();
      }
    } else {
      // Not a fresh match start (e.g. returning from minigame)
      this._loop?.start();
    }

    // ?shop=1 opens the Gumball Shop on demand for inspection — the shop
    // stays open indefinitely (no auto-resolve) so the critic can reach it.
    if (params.get("shop") === "1") {
      // Small delay so the board is rendered under the shop.
      this._schedule(() => openShop(0), 250);
    }
  },


  _startIntro(def: BoardDef, _hud: IntroHud, done: () => void) {
    if (!this._cam) {
      done();
      return;
    }
    const showcase = createBoardShowcaseIntro({
      def,
      board: this._board,
      scene: world.scene ?? undefined,
      starSpaceIndex: match.starBalloonPos ?? def.startIndex,
      startNow: performance.now(),
      endPos: this._cam.base.clone(),
      endLook: this._cam.look.clone(),
      endFov: 44.5,
    });
    audio.sfx.play("whoosh");
    this._intro = { showcase, done };
  },

  _startOpening(def: BoardDef, hud: IntroHud) {
    const cam = world.camera;
    if (!this._cam || !cam || !this._board || !this._chars || !world.scene) {
      this._loop?.start();
      return;
    }
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    // The flyover ends on the overview: carry its real look distance over.
    const lookDist = Math.max(20, cam.position.distanceTo(this._cam.look));
    const board = this._board;
    this._opening = createOpening({
      def,
      board: this._board,
      chars: this._chars,
      camera: cam,
      overview: { pos: this._cam.base.clone(), look: this._cam.look.clone() },
      from: { pos: cam.position.clone(), look: cam.position.clone().addScaledVector(fwd, lookDist) },
      follow: (pid) => {
        const off = PLAYER_OFFSETS[pid] ?? [0, 0];
        const at = board.spaceWorldPos(def.startIndex);
        at.x += off[0];
        at.z += off[1];
        return followPose(at);
      },
      scene: world.scene,
      banner: (text, opts) => hud.showBanner(text, { durationMs: opts?.durationMs, style: "default" }),
      project: projectToScreen,
      isLocal: (pid) => playerController(pid) === "local",
      label: (pid) => playerLabel(pid),
      onDone: () => {
        this._opening = undefined;
        this._loop?.start();
      },
    });
  },

  exit() {
    setFeelSink(null);
    this._clearTimers();
    this._intro?.showcase.dispose();
    this._intro = undefined;
    this._opening?.dispose();
    this._opening = undefined;
    document.body.classList.remove("ssp-board-on");
    for (const off of this._unsubs ?? []) off();
    this._unsubs = [];
    ui.clearFeedback();
    this._loop?.dispose();
    this._loop = undefined;
    if (this._offResize) {
      this._offResize();
      this._offResize = undefined;
    }
    this._onResize = undefined;
    for (const ch of this._chars ?? []) {
      world.scene?.remove(ch.group);
      ch.dispose();
    }
    this._chars = undefined;
    this._orbMarkers?.dispose();
    this._tips?.dispose();
    this._tips = undefined;
    this._orbMarkers = undefined;
    this._camAim = null;
    this._hopTrail?.dispose();
    this._hopTrail = undefined;
    this._diegetic?.dispose();
    this._diegetic = undefined;
    this._secrets?.dispose();
    this._secrets = undefined;
    this._emoteWheel?.dispose();
    this._emoteWheel = undefined;
    this._photoMode?.dispose();
    this._photoMode = undefined;
    this._minimap?.dispose();
    this._minimap = undefined;
    if (this._rain) {
      world.scene?.remove(this._rain.group);
      this._rain.dispose();
      this._rain = undefined;
    }
    spatialAudio.setAmbienceBed(false);
    this._board?.dispose();
    this._board = undefined;
    this._die3d?.dispose();
    this._die3d = undefined;
    this._hud?.destroy();
    this._hud = undefined;
    this._countdown?.destroy();
    this._countdown = undefined;
    this._hint?.destroy();
    this._hint = undefined;
    this._headY = undefined;
    setHudViewReader(null);
    setBoardShot(null);
    this._rollBtn?.destroy();
    this._rollBtn = undefined;
    this._pad = undefined;
    this._rollWrap?.remove();
    this._rollWrap = undefined;
    this._itemBar?.remove();
    this._itemBar = undefined;
    this._die?.remove();
    this._die = undefined;
    this._dieFace = undefined;
    this._flash?.remove();
    this._flash = undefined;
    this._cam = undefined;
    this._punch = null;
    this._peekStar = false;
    // Give the next screen back the close-up near plane (far views pulled it out).
    if (world.camera && world.camera.near !== 0.1) {
      world.camera.near = 0.1;
      world.camera.updateProjectionMatrix();
    }
    if (this._onPauseKey) {
      window.removeEventListener("keydown", this._onPauseKey);
      this._onPauseKey = undefined;
    }
    this._pause?.destroy();
    this._pause = undefined;
    this._pauseBtn?.destroy();
    this._pauseBtn = undefined;
    this._mapLook?.destroy();
    this._mapLook = undefined;
    this._mapBtn?.remove();
    this._mapBtn = undefined;
    ui.clearScreen();
    audio.music.stop(0.3);
    // Clean up vignette overlay.
    if (this._vignette) {
      this._vignette.remove();
      this._vignette = undefined;
    }
    // Clean up any active star travels.
    if (this._starTravels) {
      for (const s of this._starTravels) {
        world.scene?.remove(s.group);
        s.geo.dispose();
        s.mat.dispose();
        ((s.group.children[0].children[0] as THREE.Mesh).material as THREE.Material).dispose();
      }
      this._starTravels = [];
    }
  },

  /** End a prize-hint peek at the next Star (a no-op once a ceremony took the hold over). */
  _endStarPeek(): void {
    if (!this._peekStar) return;
    this._peekStar = false;
    this._director?.release("hold");
    this._releaseHold();
  },

  /** Undo a ceremony holdCamera: base pose and fov back to before the hold. */
  _releaseHold(): void {
    const cam = world.camera;
    if (!this._cam || !this._camHold || !cam) return;
    this._cam.base.copy(this._camHold.base);
    this._cam.look.copy(this._camHold.look);
    // The director glides the FOV back (no cut).
    this._camHold = null;
  },

  update(realDt: number) {
    // ---- freeze guard: while the pause overlay is open, NOTHING advances ----
    // No board idle animation, no character animation, no turn-loop phase
    // machine, no party camera breathing. The last rendered frame just persists
    // behind the dimmed overlay. We do NOT touch the turn loop's own timing
    // here — seeded-determinism runs that never open the overlay are unaffected.
    if (this._pause?.isOpen()) {
      return;
    }
    // The feel clock: a board hit-stop holds every presentation clock below
    // (board, characters, turn loop, die, star travels, camera) at 0 for its
    // few frames; trauma decays on real time inside feelStep. Autoplay never
    // stops (the gate is read every frame: a probe can toggle it mid-match).
    setKitGates({ autoplay: isAutoplay() });
    const dt = feelStep(realDt);
    // Gamepad A presses ROLL while it is up and enabled (a real click: its sound and debounce apply).
    if (kitGates().gamepad) {
      this._pad ??= createGamepadPoller(() =>
        typeof navigator !== "undefined" && typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [],
      );
      const roll = this._rollBtn?.el;
      if (this._pad.poll().pressed.includes("confirm") && roll?.isConnected && !roll.disabled && roll.style.display !== "none") {
        roll.click();
      }
    }
    if (this._photoMode?.isActive()) {
      this._board?.update(dt);
      this._diegetic?.update(dt, this._board?.lampGlow() ?? 0);
      this._secrets?.update(dt);
      this._hopTrail?.update(dt);
      for (const ch of this._chars ?? []) ch.update(dt);
      this._photoMode.update(dt);
      return;
    }
    if (this._mapBtn) {
      const myTurn = playerController(match.currentPlayer) === "local" && (match.phase === "dice" || match.phase === "moving");
      this._mapBtn.classList.toggle("ssp-map-fab--on", myTurn && !this._mapLook?.isOpen());
    }
    if (_lastBoardTurn !== match.turn) {
      _lastBoardTurn = match.turn;
      this._board?.setTimeOfDay(match.turn, match.totalTurns);
      // Ramp dynamic audio tension smoothly during the final 3 turns
      const turnsLeft = Math.max(0, match.totalTurns - match.turn);
      spatialAudio.setMusicTension(turnsLeft <= 3 ? Math.min(1, (4 - turnsLeft) / 3.5) : 0);
    }
    if (_lastBoardGate !== match.gateOpen) {
      _lastBoardGate = match.gateOpen;
      this._board?.setGate(match.gateOpen);
    }
    if (this._mapLook?.isOpen()) {
      this._countdown?.update(null);
      this._hint?.update(null);
      this._board?.setPrizeBalloon(match.players.length > 0 ? match.starBalloonPos : null);
      this._board?.update(dt);
      this._mapLook.update(dt);
      return;
    }

    this._t = (this._t ?? 0) + dt;
    const t = this._t;

    // The balloon waits out the star ceremony, then flies to its new space.
    const starCeremonyOn = this._loop?.starCeremonyActive === true;
    if (!starCeremonyOn) this._board?.setPrizeBalloon(match.players.length > 0 ? match.starBalloonPos : null);
    this._board?.setWanderingBalloon(match.players.length > 0 ? match.wanderingBalloonPos : null);
    if (_lastBoardSwap !== match.fixedBalloonsSwapped) {
      _lastBoardSwap = match.fixedBalloonsSwapped;
      this._board?.setFixedBalloonsSwapped(match.fixedBalloonsSwapped);
    }
    if (this._chars && this._chars.length > 0) {
      _scratchPlayerPositions.length = this._chars.length;
      for (let i = 0; i < this._chars.length; i++) _scratchPlayerPositions[i] = this._chars[i].group.position;
      this._board?.setPlayerWorldPositions(_scratchPlayerPositions);
    }
    this._board?.update(dt);
    this._orbMarkers?.update(dt);
    this._hopTrail?.update(dt);
    this._diegetic?.update(dt, this._board?.lampGlow() ?? 0);
    this._secrets?.update(dt);
    this._emoteWheel?.update(dt);
    this._photoMode?.update(dt);
    const chars = this._chars;
    if (chars) {
      const h = Math.min(0.05, Math.max(0, dt));
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        ch.update(dt);
        // Smooth volume-preserving squash & stretch spring recovery
        if (i < _charSquashY.length && (Math.abs(_charSquashY[i] - 1) > 0.002 || Math.abs(_charSquashVel[i]) > 0.002)) {
          const acc = (1 - _charSquashY[i]) * 195 - _charSquashVel[i] * 18;
          _charSquashVel[i] += acc * h;
          _charSquashY[i] += _charSquashVel[i] * h;
          squashStretchScale(_charSquashY[i], _scratchScale);
          ch.group.scale.copy(_scratchScale);
        } else if (i < _charSquashY.length && _charSquashY[i] !== 1) {
          _charSquashY[i] = 1;
          _charSquashVel[i] = 0;
          ch.group.scale.set(1, 1, 1);
        }
      }
    }
    if (this._rain) {
      const activePos = chars?.[match.currentPlayer]?.group.position;
      this._rain.update(dt, activePos);
    }
    if (this._minimap && chars && match.players.length > 0) {
      while (_scratchMinimapActors.length < match.players.length) {
        _scratchMinimapActors.push({ name: "", color: "#ffd23f", x: 0, z: 0, isCurrent: false });
      }
      _scratchMinimapActors.length = match.players.length;
      for (let idx = 0; idx < match.players.length; idx++) {
        const p = match.players[idx];
        const pos = chars[idx]?.group.position;
        const slot = _scratchMinimapActors[idx];
        slot.name = p.name;
        slot.color = _MINIMAP_COLORS[idx % _MINIMAP_COLORS.length];
        slot.x = pos?.x ?? 0;
        slot.z = pos?.z ?? 0;
        slot.isCurrent = idx === match.currentPlayer;
      }
      this._minimap.update(_scratchMinimapActors, match.starBalloonPos ?? 0, this._hintDist ?? -1);
    }

    // Advance the turn loop BEFORE solving the camera so character movement and
    // camera framing stay 100% locked on the exact same frame (zero 1-frame walk jitter!).
    this._loop?.update(dt);

    // ---- party camera: the W1 camera director (kit/camera/director) ----
    const cam = world.camera;
    const intro = this._intro;
    let introPose: { pos: THREE.Vector3; look: THREE.Vector3; fov?: number } | null = null;
    if (intro) {
      introPose = intro.showcase.update(performance.now());
      if (!introPose) {
        if (cam && this._cam) {
          cam.position.copy(this._cam.base);
          cam.lookAt(this._cam.look);
          if (Math.abs(cam.fov - 44.5) > 0.01) {
            cam.fov = 44.5;
            cam.updateProjectionMatrix();
          }
          this._director?.reset(this._cam.base, this._cam.look);
        }
        this._intro = undefined;
        intro.done();
      }
    }
    if (cam && !introPose && this._opening) {
      introPose = this._opening.update();
    }
    if (introPose) setBoardShot(null);
    if (cam && introPose) {
      if (introPose.fov !== undefined && Math.abs(cam.fov - introPose.fov) > 0.01) {
        cam.fov = introPose.fov;
        cam.updateProjectionMatrix();
      }
      cam.position.copy(introPose.pos);
      cam.lookAt(introPose.look);
      this._director?.reset(introPose.pos, introPose.look, cam.fov);
    } else if (cam && this._cam && this._director) {
      const director = this._director;
      const phase = match.phase;
      const currentPid = match.currentPlayer;

      let idealPos: THREE.Vector3;
      let idealLook: THREE.Vector3;
      let idealIsFollow = false;

      if (
        (phase === "idle" || phase === "dice" || phase === "moving" || phase === "space-effect") &&
        match.players[currentPid]
      ) {
        // Follow the active player's token as it is drawn. During a hop it
        // slides smoothly between spaces, so the camera rides along instead of
        // lurching at every landing. "idle" (back from a minigame) follows too: the next
        // player is a glide away, not a fly-out to the overview and back.
        const off = PLAYER_OFFSETS[currentPid] ?? [0, 0];
        const token = this._chars?.[currentPid]?.group.position;
        const playerPos = token
          ? token.clone()
          : (this._board?.spaceWorldPos(match.players[currentPid]?.space ?? 0) ?? new THREE.Vector3()).add(
              new THREE.Vector3(off[0], 0, off[1]),
            );
        // Lead the walker: a smoothed camera trails a moving target by about
        // speed x settle time, which left a walking character near the screen
        // edge. The director aims ahead along the averaged velocity (over a few
        // hops, so no per-hop bob) and leans toward the next two spaces.
        let ahead: THREE.Vector3 | null = null;
        const next = this._loop?.walkAhead ?? [];
        if (next.length > 0 && this._board) {
          const pt = (this._aheadPt ??= new THREE.Vector3());
          pt.copy(this._board.spaceWorldPos(next[0]));
          if (next.length > 1) pt.add(this._board.spaceWorldPos(next[1])).multiplyScalar(0.5);
          pt.x += off[0];
          pt.z += off[1];
          ahead = pt;
        }
        playerPos.add(director.lead(token ?? null, currentPid, dt, ahead));
        // Frame the walker at the ground under them, not the hop's arc: the
        // director eases stairs and ramps, and a hop never bobs the camera.
        if (this._loop) playerPos.y = director.ground(this._loop.activeGroundY, currentPid, dt);
        // Orb aim / throw: frame the target instead (the turn loop glides it).
        if (this._camAim) playerPos.copy(this._camAim);
        // A ceremony hold ("THE STAR IS HERE!", a star buy) frames its look
        // point from the same angle as play, so the camera glides over to it
        // and back instead of ignoring it or swinging round the board.
        if (this._camHold) playerPos.copy(this._cam.look).setY(this._cam.look.y - 2);

        const fp = followPose(playerPos);
        idealPos = fp.pos;
        idealLook = fp.look;
        idealIsFollow = true;
      } else if (phase === "minigame") {
        // Slow graceful pan around the map center (while board still visible briefly)
        const center = new THREE.Vector3(0, 8, 0);
        const radius = 38;
        const angle = t * 0.25;
        idealPos = new THREE.Vector3(
          Math.cos(angle) * radius,
          22 + Math.sin(t * 0.4) * 2,
          Math.sin(angle) * radius * 0.7
        );
        idealLook = center;
      } else {
        // Default centered overview (idle / between turns)
        idealPos = this._cam.base.clone();
        idealPos.y += Math.sin(t * 0.23) * 0.14;
        idealPos.z += Math.cos(t * 0.17) * 0.09;
        idealLook = this._cam.look.clone();
        idealLook.z += Math.sin(t * 0.21) * 0.3;
      }

      // The director: critically damped springs (settle per shot), lively
      // swoops and the dice punch, a short output spring, then trauma shake.
      const shot: ShotName = this._camHold
        ? this._camHold.shot
        : this._camAim
          ? "aim"
          : phase === "moving"
            ? "followWalker"
            : phase === "dice"
              ? "dicePunch"
              : idealIsFollow
                ? "follow"
                : "overview";
      const pose = director.update(dt, shot, idealPos, idealLook, (sdt, pos, lk) => {
        // Lively swoops (lively/shots.ts) ride on the follow camera; the dice
        // punch still takes priority (committed shot during roll) and pauses
        // them, as does a ceremony holdCamera.
        this._punch = applyCameraShots(sdt, pos, lk, this._punch ?? null, !!this._camHold, this._board);
      });
      cam.position.copy(pose.pos);
      cam.lookAt(pose.look);
      if (pose.roll !== 0) cam.rotateZ(pose.roll);
      if (Math.abs(cam.fov - pose.fov) > 0.01) {
        cam.fov = pose.fov;
        cam.updateProjectionMatrix();
      }
      setBoardShot(shot, pose.lift);
    }
    const probeCam = (window as unknown as { __SSP_CAM?: { pos: number[]; look: number[] } }).__SSP_CAM;
    if (cam && probeCam) {
      cam.position.set(probeCam.pos[0], probeCam.pos[1], probeCam.pos[2]);
      cam.lookAt(probeCam.look[0], probeCam.look[1], probeCam.look[2]);
    }
    // Far views (the cruise ship's overview and flyover sit 100+ units out):
    // with the close-up 0.1 near plane a 24-bit depth buffer can't tell the
    // lanes from the space disks a few hundredths above them, so the path
    // bleeds through the disks. Nothing is within a fifth of that distance.
    const lookAt = probeCam ? new THREE.Vector3(probeCam.look[0], probeCam.look[1], probeCam.look[2]) : introPose ? introPose.look : this._director?.out.look;
    if (cam && lookAt) {
      const d = cam.position.distanceTo(lookAt);
      const near = d > FAR_VIEW ? d * 0.2 : 0.1;
      if (Math.abs(cam.near - near) > 1e-3) {
        cam.near = near;
        cam.updateProjectionMatrix();
      }
      getSharedVirtualTexture().updateFeedback(lookAt.x * 0.04, lookAt.z * 0.04, d);
    }

    this._die3d?.update(dt);
    this._updateHudExtras();

    // Animate active star travels (MP7: the star physically arcs to the buyer).
    if (this._starTravels && this._starTravels.length > 0) {
      for (let i = this._starTravels.length - 1; i >= 0; i--) {
        const s = this._starTravels[i];
        s.elapsed += dt;
        s.sparkleCooldown -= dt;
        const p = Math.min(1, s.elapsed / s.duration);
        // Three beats (MP-style): pop out of the balloon and rise (0-35%),
        // hover and spin over the buyer's head (35-70%), then dive into the
        // buyer, shrinking away (70-100%).
        const over = s.end.clone().add(new THREE.Vector3(0, 2.7, 0));
        const into = s.end.clone().add(new THREE.Vector3(0, 0.8, 0));
        const pos = new THREE.Vector3();
        let size = STAR_SIZE;
        if (p < 0.35) {
          const u = p / 0.35;
          const e = ease.outCubic(u);
          pos.lerpVectors(s.start.clone().setY(s.start.y + 1.2), over, e);
          // Pop-in with a little overshoot.
          size = STAR_SIZE * (u < 0.6 ? (u / 0.6) * 1.25 : 1.25 - 0.25 * ((u - 0.6) / 0.4));
        } else if (p < 0.7) {
          const u = (p - 0.35) / 0.35;
          pos.copy(over);
          pos.y += Math.sin(u * Math.PI * 2) * 0.12;
        } else {
          const u = (p - 0.7) / 0.3;
          const e = u * u;
          pos.lerpVectors(over, into, e);
          size = STAR_SIZE * (1 - e * 0.95);
        }
        s.group.position.copy(pos);
        // Spin faster as it dives in.
        s.group.rotation.y += dt * (p < 0.7 ? 5 : 14);
        s.group.scale.setScalar(Math.max(0.001, size / 2));
        // Sparkle trail at the star's projected screen position.
        if (s.sparkleCooldown <= 0 && p < 0.98) {
          s.sparkleCooldown = 0.08;
          const sc = projectToScreen(s.group.position);
          if (sc) emitSparkle(sc.x, sc.y, 4, palette.sun);
        }
        if (p >= 1) {
          // Arrival: big sparkle burst.
          const sc = projectToScreen(s.group.position);
          if (sc) emitSparkle(sc.x, sc.y, 20, palette.sun);
          world.scene?.remove(s.group);
          s.geo.dispose();
          s.mat.dispose();
          ((s.group.children[0].children[0] as THREE.Mesh).material as THREE.Material).dispose();
          this._starTravels.splice(i, 1);
        }
      }
    }

    // Natural end of match -> the awards finale (MP7's closing ceremony).
    // The turn loop sets phase='ended' after the final round + bonus stars.
    if (match.phase === "ended" && !this._finaleShown) {
      this._finaleShown = true;
      const boundSlot = getActiveSaveSlot();
      if (boundSlot !== null) deletePartySave(boundSlot);
      screens.goto("finale");
    }
  },

  render() {},

  /** Display only: move countdown over the mover's head and the prize distance hint. */
  _updateHudExtras() {
    const mc = this._loop?.moveCountdown ?? null;
    const ch = mc ? this._chars?.[mc.pid] : undefined;
    let at: { left: number; x: number; y: number } | null = null;
    if (mc && ch) {
      _scratchHead.copy(ch.group.position);
      _scratchHead.y += (this._headY?.get(mc.pid) ?? 2) + 0.35;
      const p = projectCountdown(_scratchHead);
      if (p) at = { left: mc.left, x: p.x, y: p.y - 6 };
    }
    this._countdown?.update(at);

    const pid = match.currentPlayer;
    const pl = match.players[pid];
    if (!pl || !(match.phase === "dice" || match.phase === "moving")) {
      this._hint?.update(null);
      this._hint?.setPeekable(false);
      return;
    }
    const key = `${pid}:${pl.space}:${match.starBalloonPos}`;
    if (key !== this._hintKey) {
      this._hintKey = key;
      this._hintDist = distanceTo(graphDef(), pl.space, match.starBalloonPos);
    }
    this._hint?.update(this._hintDist ?? null);
    const canPeek =
      playerController(pid) === "local" &&
      this._loop?.isWaitingForRoll() === true &&
      !this._intro &&
      !this._opening &&
      !this._mapLook?.isOpen();
    if (!canPeek && this._peekStar) this._endStarPeek();
    this._hint?.setPeekable(canPeek, this._peekStar === true);
  },

  /** Display only: DOM-measured HUD layout for probes (registered on enter, gated in debug.ts). */
  _readHudView(): HudView {
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".ssp-hud-chip")).map((c) => {
      const pill = c.querySelector<HTMLElement>(".ssp-hud-chip__you");
      const rankEl = c.querySelector<HTMLElement>(".ssp-hud-chip__rank");
      const num = (label: string) => Number(c.querySelector(`[aria-label="${label}"]`)?.textContent ?? 0);
      return {
        id: Number(c.dataset.hudPlayer),
        corner: (c.dataset.corner ?? "tl") as "tl" | "tr" | "bl" | "br",
        rank: Number(rankEl?.dataset.rank ?? 0),
        rankText: rankEl?.textContent ?? "",
        label: c.querySelector(".ssp-hud-chip__name")?.textContent ?? "",
        stars: num("stars"),
        coins: num("coins"),
        you: c.dataset.you === "1",
        active: c.classList.contains("ssp-hud-chip--active"),
        rect: box(c) ?? { x: 0, y: 0, w: 0, h: 0 },
        pillRect: pill && !pill.hidden ? box(pill) : null,
      };
    });
    const banners = Array.from(document.querySelectorAll<HTMLElement>(".ssp-fb-banner, .ssp-hud-banner"))
      .filter((b) => Number(getComputedStyle(b).opacity) > 0.05)
      .map((b) => box(b))
      .filter((r): r is NonNullable<typeof r> => r !== null);
    const hintRect = this._hint?.rect();
    const hintText = this._hint?.text();
    const mc = this._loop?.moveCountdown ?? null;
    const cdRect = this._countdown?.rect();
    return {
      viewport: { w: vw, h: vh },
      cards,
      banners,
      hint:
        hintText && hintRect
          ? { text: hintText, distance: this._hintDist ?? null, rect: { x: hintRect.x, y: hintRect.y, w: hintRect.width, h: hintRect.height } }
          : null,
      countdown: mc
        ? { pid: mc.pid, value: mc.left, rect: cdRect ? { x: cdRect.x, y: cdRect.y, w: cdRect.width, h: cdRect.height } : null }
        : null,
      chrome: {
        roll: box(document.querySelector(".ssp-roll-wrap")),
        itemBar: box(document.querySelector(".ssp-item-bar")),
        pause: box(document.querySelector(".ssp-pause-fab")),
        mapFab: box(document.querySelector(".ssp-map-fab--on")),
        toast: box(document.querySelector(".ssp-fb-toast")),
        pads: Array.from(document.querySelectorAll(".ssp-stick, .ssp-act"))
          .map((p) => box(p))
          .filter((r): r is NonNullable<typeof r> => r !== null),
      },
      centre: { x: vw * 0.25, y: vh * 0.3, w: vw * 0.5, h: vh * 0.4 },
    };
  },

  _openPause() {
    if (!this._pause || this._pause.isOpen()) return;
    // Snapshot the autoplay state so we can freeze it. The autoplay hook
    // fires rollPressed() directly from main.ts, bypassing this.update()'s
    // freeze gate — so we toggle autoplay off here and restore it on close.
    this._unfreezeAutoplay = isAutoplay();
    if (this._unfreezeAutoplay) setAutoplay(false);
    this._pause.open();
  },

  _closePause() {
    if (!this._pause || !this._pause.isOpen()) return;
    this._pause.close();
    if (this._unfreezeAutoplay) setAutoplay(true);
    this._unfreezeAutoplay = false;
  },
};

export const boardScreenPlaceholder = boardScreenImpl as Screen;
