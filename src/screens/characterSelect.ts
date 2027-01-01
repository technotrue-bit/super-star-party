/**
 * SUPER STAR PARTY — character select screen ('select').
 *
 * A warm, joyful Starlight Pavilion showcase where picking your hero feels
 * effortless and crystal clear:
 *   - Living 3D fairground background stage (sky dome, carnival star archway,
 *     turning Ferris wheel, bunting, drifting clouds, multi-tier podium)
 *   - Interactive hero preview: drag to spin 360°, tap the hero to make them
 *     cheer, or use ◀ ▶ / keyboard arrows to step through the cast
 *   - Direct 10-hero portrait grid + "Surprise Me" button so you can see
 *     every hero at once and jump straight to your favorite in one tap
 *   - Plain-language guidance: step indicator, hero bio + fair 1–6 dice note,
 *     clear 3-CPU-rivals bar with one-tap Shuffle & Swap modal, and a tidy
 *     collapsible Match Rules drawer so the screen stays spacious & calm
 *
 * Zero gameplay RNG draws (all UI shuffles use Math.random()).
 */
import * as THREE from "three";
import { warmShaders } from "../render/warmShaders";
import { world } from "../main";
import { palette, hex } from "@ssp/shared/palette";
import { startMatch } from "../core/game";
import { setOnlineMatch } from "../net/mode";
import type { SeatController } from "@ssp/shared/seat";
import { audio } from "../audio/audioEngine";
import { ui } from "../ui/kit";
import { roster, MATCH_SEATS, type CharacterKind } from "@ssp/shared/characters/roster";
import { createCharacter, type Character } from "@ssp/shared/characters/characterFactory";
import { isFloater, floatHeight } from "@ssp/shared/characters/anims";
import type { Screen } from "./screenManager";
import { screens } from "./screenManager";
import { onViewportChange, viewportSize } from "@ssp/shared/viewport";
import { mountMatchSettings } from "../ui/packPicker";
import { getHumanPack, getMinigameCoinMultiplier, MINIGAME_PACKS } from "../minigames/packRules";
import { CPU_LEVEL_DEFS, storedCpuLevel } from "../config/cpuLevel";
import { setSelectBoundsReader, type SelectBounds, type SelectRect } from "../core/debug";
import { isFreeplay } from "../game/freeplay";
import { subscribeGraphics, surfaceState } from "../render/graphicsState";
import { applyStageLighting, LIGHTING_MOODS } from "../render/lightingDirector";
import { setPartySetup } from "../game/partySetup";
import { chooseRival, defaultRivals, reconcileRivals } from "./rivals";
import { trackEvent } from "../analytics";
import { createCharacterSelectStage, PODIUM_H, type CharacterSelectStage } from "./characterSelectStage";

const SLOT_COUNT = roster.length;
/** CPU seats after the hero. */
const RIVALS = MATCH_SEATS - 1;

/**
 * The rivals picked last time on this screen (roster indices), so coming back
 * to select in the same session keeps the lineup.
 */
let rememberedRivals: number[] | null = null;

const PARTY_FOV = 45;
/** Lens for the hero shot: long enough that the model isn't fish-eyed while still framing the background archway. */
const HERO_FOV = 34;
const HERO_NEAR = 0.1;
const HERO_FAR = 400;
/** Fraction of the slot kept clear around the hero box. */
const FIT_MARGIN = 0.09;
/** Game seconds after the swap cheer hands back to idle before the hero is at rest (past the 0.16 s cross-fade). */
const SWAP_SETTLE_SEC = 0.2;
/** How long the fit plays the swap cheer (it hands back to idle at 0.82 s) and its step. */
const CHEER_FIT_SEC = 0.9;
const CHEER_FIT_STEP = 1 / 60;
/** Wait this long after the screen opens before building the other heroes in idle moments. */
/** Timing mark for the menu smoothness probe (no-op where unsupported). */
function selectMark(name: string, start: number): void {
  try {
    performance.measure(name, { start, end: performance.now() });
  } catch {
    /* older browsers */
  }
}

const HERO_BUILD_DELAY_MS = 600;
/** Each hero's fitted rest box (holder space), kept for the session: the cheer fit is the costly part of a build. */
const restBoxCache = new Map<string, THREE.Box3>();

function whenIdle(fn: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout: 1000 });
  else window.setTimeout(fn, 120);
}
/** Camera looks slightly down on the hero so the fairground archway & Ferris wheel shine behind them. */
const CAM_ELEV = 0.14;

/** Warm, friendly character notes that give each hero personality without fake stats. */
const HERO_BIOS: Record<string, string> = {
  pip: "Bright, lucky, and always cheering for a dramatic last-turn comeback.",
  bounce: "Full of springy energy — never stands still before a minigame starts.",
  glimmer: "Playful trickster who loves secret blocks and sneaky shortcuts.",
  tusk: "Warm-hearted gentle giant who stays calm when the coin race heats up.",
  mallow: "Cozy, cheerful, and happiest when everyone is laughing together.",
  rumble: "Tiny dino with a giant competitive spirit and a victory stomp.",
  jack: "Glowing autumn spirit who floats along with a mischievous grin.",
  wisp: "Shy little cloud-ghost who turns bold the second the dice block drops.",
  rattle: "Silly party skeleton with a lucky scarf and unstoppable rhythm.",
  pops: "Sweet, breezy, and effortlessly cool even on the final turn.",
};

// ------------------------------------------------------------------
//  Scoped styles (injected once; palette tokens, zero backdrop-filter)
// ------------------------------------------------------------------

let stylesInjected = false;

function injectSelectStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  if (document.getElementById("ssp-select-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-select-styles";
  style.textContent = `
    .ssp-sel-stage{
      position:fixed;inset:0;max-height:100vh;max-height:100dvh;
      display:flex;flex-direction:column;align-items:center;gap:8px;
      pointer-events:none;z-index:10;
      padding:calc(10px + env(safe-area-inset-top, 0px)) calc(14px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) calc(14px + env(safe-area-inset-left, 0px));
      box-sizing:border-box;overflow:hidden;
      font-family:'Fredoka',system-ui,sans-serif;
    }

    /* ---- Top navigation bar ---- */
    .ssp-sel-top{
      display:flex;justify-content:space-between;align-items:center;gap:12px;
      width:100%;max-width:560px;pointer-events:auto;flex:none;
    }
    .ssp-sel-head{
      display:flex;flex-direction:column;align-items:flex-end;gap:1px;min-width:0;
      pointer-events:none;
    }
    .ssp-sel-title{
      font-size:clamp(20px, 3vw, 26px);font-weight:700;line-height:1.05;
      color:${palette.cream};
      text-shadow:2px 2px 0 ${palette.ink},0 4px 12px rgba(43,29,78,.42);
      letter-spacing:.4px;white-space:nowrap;
    }
    .ssp-sel-step{
      font-size:12.5px;font-weight:600;line-height:1.2;
      color:${palette.cream};
      text-shadow:1px 1px 0 ${palette.ink},0 2px 6px rgba(43,29,78,.5);
      white-space:nowrap;
    }

    /* ---- 3D Hero Stage Slot (interactive spin + tap-to-cheer) ---- */
    .ssp-sel-hero{
      position:relative;flex:1 1 auto;min-height:175px;width:100%;max-width:560px;
      pointer-events:auto;touch-action:none;user-select:none;cursor:grab;
    }
    .ssp-sel-hero:active{cursor:grabbing}
    .ssp-sel-arrow{
      position:absolute;top:calc(50% - 24px);min-width:48px;min-height:48px;
      padding-left:0;padding-right:0;z-index:2;
    }
    .ssp-sel-arrow--l{left:0}
    .ssp-sel-arrow--r{right:0}
    .ssp-sel-hint{
      position:absolute;left:50%;bottom:4px;transform:translateX(-50%);
      padding:4px 12px;border-radius:10px;
      background:rgba(43,29,78,.72);color:${palette.cream};
      font-size:12px;font-weight:600;letter-spacing:.2px;white-space:nowrap;
      pointer-events:none;z-index:2;
      transition:opacity .25s ease;
    }

    /* ---- Right / Bottom Selection Panel ---- */
    .ssp-sel-side{
      display:flex;flex-direction:column;gap:8px;
      width:100%;max-width:560px;flex:0 1 auto;min-height:0;
      max-height:58dvh;
      overflow:hidden;
      pointer-events:auto;
      background:rgba(255,246,229,.96);
      border:4px solid ${palette.ink};
      border-radius:22px;
      box-shadow:0 6px 0 ${palette.ink},0 14px 28px rgba(43,29,78,.28);
      padding:12px 14px 12px;
      box-sizing:border-box;
    }
    .ssp-sel-body{
      display:flex;flex-direction:column;gap:12px;
      flex:1 1 auto;min-height:0;
      overflow-x:hidden;overflow-y:auto;
      -webkit-overflow-scrolling:touch;overscroll-behavior:contain;
      touch-action:pan-y;padding:2px 4px 4px 2px;margin:-2px -4px -4px -2px;
      scrollbar-width:thin;
    }

    /* ---- Hero Info Header (inside panel) ---- */
    .ssp-sel-plate{
      display:flex;flex-direction:column;gap:4px;
      padding-bottom:10px;
      border-bottom:2px solid rgba(43,29,78,.12);
    }
    .ssp-sel-plate__row{
      display:flex;align-items:baseline;justify-content:space-between;gap:8px;
    }
    .ssp-sel-plate__namewrap{
      display:flex;align-items:baseline;gap:8px;min-width:0;
    }
    .ssp-sel-plate__swatch{
      width:14px;height:14px;border-radius:50%;flex:none;align-self:center;
      background:var(--sel-color);border:2.5px solid ${palette.ink};
    }
    .ssp-sel-plate__name{
      font-size:26px;font-weight:700;line-height:1.05;
      color:${palette.ink};letter-spacing:.3px;
    }
    .ssp-sel-plate__count{
      font-size:13px;font-weight:600;color:${palette.inkSoft};
      font-variant-numeric:tabular-nums;white-space:nowrap;
    }
    .ssp-sel-plate__tag{
      font-size:14.5px;font-weight:700;line-height:1.25;color:${palette.ink};
    }
    .ssp-sel-plate__bio{
      font-size:13px;font-weight:500;line-height:1.35;color:${palette.inkSoft};
    }
    .ssp-sel-plate__fair{
      font-size:12px;font-weight:600;line-height:1.3;color:${palette.inkSoft};
      margin-top:2px;
    }

    /* ---- Section header row ---- */
    .ssp-sel-sec{
      display:flex;flex-direction:column;gap:6px;
    }
    .ssp-sel-sec__head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
    }
    .ssp-sel-sec__title{
      font-size:14px;font-weight:700;color:${palette.ink};line-height:1.15;
    }
    .ssp-sel-sec__sub{
      font-size:12px;font-weight:500;color:${palette.inkSoft};line-height:1.3;
    }
    .ssp-sel-linkbtn{
      font-family:inherit;font-size:12.5px;font-weight:700;
      padding:5px 11px;min-height:34px;border-radius:11px;
      border:2.5px solid ${palette.ink};background:${palette.white};color:${palette.ink};
      box-shadow:2px 2px 0 ${palette.ink};cursor:pointer;white-space:nowrap;flex:none;
      transition:transform .12s cubic-bezier(.16,1,.3,1),background .12s ease;
    }
    .ssp-sel-linkbtn:hover{background:${palette.sun}}
    .ssp-sel-linkbtn:active{transform:translateY(2px);box-shadow:0 0 0 ${palette.ink}}
    .ssp-sel-linkbtn:focus-visible{outline:3px solid ${palette.berry};outline-offset:2px}

    /* ---- Direct 10-Hero Roster Grid ---- */
    .ssp-sel-roster{
      display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;
    }
    .ssp-sel-heroTile{
      position:relative;font-family:inherit;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
      padding:6px 3px 5px;min-height:60px;
      border-radius:14px;border:2.5px solid rgba(43,29,78,.28);
      background:${palette.white};color:${palette.ink};
      cursor:pointer;user-select:none;
      transition:transform .14s cubic-bezier(.16,1,.3,1),border-color .14s ease,box-shadow .14s ease,background .14s ease;
    }
    .ssp-sel-heroTile:hover{
      transform:translateY(-2px);border-color:${palette.ink};
      box-shadow:0 3px 0 ${palette.ink};
    }
    .ssp-sel-heroTile:active{transform:scale(.95)}
    .ssp-sel-heroTile:focus-visible{outline:3px solid ${palette.berry};outline-offset:2px}
    .ssp-sel-heroTile--sel{
      background:var(--tile-tint);
      border:3px solid ${palette.ink};
      box-shadow:0 3px 0 ${palette.ink},0 0 0 2.5px ${palette.sun};
      transform:translateY(-2px);
    }
    .ssp-sel-heroTile .ssp-avatar{
      width:30px;height:30px;font-size:15px;flex:none;border-width:2.5px;
    }
    .ssp-sel-heroTile .ssp-avatar::after{top:4px;left:6px;width:8px;height:5px}
    .ssp-sel-heroTile__name{
      font-size:11.5px;font-weight:700;line-height:1.05;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
    }
    .ssp-sel-heroTile__mark{
      position:absolute;top:3px;right:4px;
      font-size:9px;font-weight:700;line-height:1;
      color:${palette.inkSoft};opacity:.85;
    }
    .ssp-sel-heroTile--sel .ssp-sel-heroTile__mark{
      color:${palette.ink};opacity:1;
    }

    /* ---- 3 CPU Rivals Row ---- */
    .ssp-sel-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;width:100%}
    .ssp-sel-card{
      font-family:inherit;min-width:0;min-height:52px;
      display:flex;align-items:center;gap:6px;padding:6px 7px;
      border-radius:14px;border:3px solid ${palette.ink};
      box-shadow:2px 3px 0 ${palette.ink};cursor:pointer;user-select:none;
      color:${palette.ink};text-align:left;
      transition:transform .14s cubic-bezier(.16,1,.3,1);
    }
    .ssp-sel-card:hover{transform:translateY(-1px)}
    .ssp-sel-card:active{transform:scale(.95) translateY(1px);box-shadow:1px 1px 0 ${palette.ink}}
    .ssp-sel-card:focus-visible{outline:3px solid ${palette.berry};outline-offset:2px}
    .ssp-sel-card .ssp-avatar{width:28px;height:28px;font-size:14px;flex:none;border-width:2.5px}
    .ssp-sel-card .ssp-avatar::after{top:4px;left:5px;width:7px;height:4px}
    .ssp-sel-card__text{display:flex;flex-direction:column;align-items:flex-start;gap:1px;min-width:0}
    .ssp-sel-card__name{
      font-size:13.5px;font-weight:700;line-height:1.1;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
    }
    .ssp-sel-card__cpu{
      font-size:11px;font-weight:600;line-height:1.1;
      color:${palette.ink};opacity:.82;white-space:nowrap;
    }

    /* ---- Collapsible Match Rules Drawer ---- */
    .ssp-sel-rules{
      border-top:2px solid rgba(43,29,78,.12);
      padding-top:10px;display:flex;flex-direction:column;gap:8px;
    }
    .ssp-sel-rules__bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
    }
    .ssp-sel-rules__info{
      display:flex;flex-direction:column;gap:1px;min-width:0;
    }
    .ssp-sel-rules__summary{
      font-size:12.5px;font-weight:600;color:${palette.inkSoft};
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
    }
    .ssp-sel-rules__drawer{
      display:none;flex-direction:column;gap:6px;
    }
    .ssp-sel-rules__drawer--open{display:flex}
    .ssp-sel-rules__help{
      font-size:12px;font-weight:500;line-height:1.35;color:${palette.inkSoft};margin:0;
    }
    /* Flatten the nested card look inside our panel (whitespace + hairline instead of card-in-card) */
    .ssp-sel-rules__drawer .ssp-ms{
      background:rgba(255,255,255,.72);
      border:2px solid rgba(43,29,78,.18);
      box-shadow:none;border-radius:14px;padding:8px 10px;
    }
    .ssp-sel-rules__drawer .ssp-ms__title{display:none}

    /* ---- Rival Picker Modal ---- */
    .ssp-sel-pick{
      position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;
      padding:16px;box-sizing:border-box;background:rgba(43,29,78,.58);pointer-events:auto;
    }
    .ssp-sel-pick__panel{
      width:min(100%,460px);max-height:100%;overflow-y:auto;box-sizing:border-box;
      padding:16px;border-radius:22px;background:${palette.cream};
      border:4px solid ${palette.ink};box-shadow:0 8px 0 ${palette.ink};
      display:flex;flex-direction:column;gap:10px;
    }
    .ssp-sel-pick__head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
    .ssp-sel-pick__titles{display:flex;flex-direction:column;gap:2px}
    .ssp-sel-pick__title{font-size:20px;font-weight:700;color:${palette.ink};line-height:1.1}
    .ssp-sel-pick__sub{font-size:13px;font-weight:500;color:${palette.inkSoft};line-height:1.3}
    .ssp-sel-pick__close{
      font-family:inherit;font-size:19px;font-weight:700;width:44px;height:44px;flex:none;
      border-radius:14px;border:3px solid ${palette.ink};background:${palette.white};color:${palette.ink};
      box-shadow:2px 2px 0 ${palette.ink};cursor:pointer;
    }
    .ssp-sel-pick__close:active{transform:translateY(2px);box-shadow:none}
    .ssp-sel-pick__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .ssp-sel-pick__opt{
      font-family:inherit;display:flex;align-items:center;gap:8px;min-height:54px;
      padding:7px 9px;border-radius:14px;border:3px solid ${palette.ink};
      box-shadow:2px 3px 0 ${palette.ink};color:${palette.ink};cursor:pointer;text-align:left;
      transition:transform .12s cubic-bezier(.16,1,.3,1);
    }
    .ssp-sel-pick__opt:hover{transform:translateY(-1px)}
    .ssp-sel-pick__opt:active{transform:scale(.96);box-shadow:1px 1px 0 ${palette.ink}}
    .ssp-sel-pick__opt:focus-visible{outline:3px solid ${palette.berry};outline-offset:2px}
    .ssp-sel-pick__opt .ssp-avatar{width:32px;height:32px;font-size:15px;flex:none;border-width:2.5px}
    .ssp-sel-pick__opt[aria-pressed="true"]{box-shadow:0 0 0 3px ${palette.sun},2px 3px 0 3px ${palette.ink}}
    .ssp-sel-pick__name{display:flex;flex-direction:column;gap:1px;font-size:15px;font-weight:700;line-height:1.1;min-width:0}
    .ssp-sel-pick__tag{font-size:11px;font-weight:600;color:${palette.ink};opacity:.78;white-space:nowrap}

    /* ---- Primary CTA (always pinned) ---- */
    .ssp-sel-start{
      width:100%;flex:none;pointer-events:auto;min-height:54px;
      font-size:21px;letter-spacing:.5px;position:relative;z-index:1;
      white-space:nowrap;margin-top:auto;
    }

    /* ---- Responsive: Landscape & Desktop split layout ---- */
    @media (orientation:landscape) and (min-width:740px){
      .ssp-sel-stage{
        display:grid;
        grid-template-columns:minmax(0,1.2fr) minmax(350px,460px);
        grid-template-rows:auto minmax(0,1fr);
        grid-template-areas:"top top" "hero side";
        column-gap:16px;row-gap:8px;justify-items:stretch;align-items:stretch;
        padding:14px 20px 16px;
      }
      .ssp-sel-top{grid-area:top;max-width:none}
      .ssp-sel-hero{grid-area:hero;max-width:none;min-height:0;align-self:stretch}
      .ssp-sel-side{grid-area:side;max-width:none;max-height:100%;min-height:0;align-self:stretch;padding:16px 18px 14px;overflow:hidden}
      .ssp-sel-heroTile{min-height:66px;padding:7px 4px 6px}
      .ssp-sel-heroTile .ssp-avatar{width:34px;height:34px}
      .ssp-sel-start{min-height:58px;font-size:22px}
    }

    @media (orientation:landscape) and (max-width:739px){
      .ssp-sel-stage{
        display:grid;
        grid-template-columns:minmax(0,1fr) minmax(300px,360px);
        grid-template-rows:auto minmax(0,1fr);
        grid-template-areas:"top top" "hero side";
        column-gap:10px;row-gap:6px;justify-items:stretch;align-items:stretch;
      }
      .ssp-sel-top{grid-area:top;max-width:none}
      .ssp-sel-hero{grid-area:hero;max-width:none;min-height:0;align-self:stretch}
      .ssp-sel-side{grid-area:side;max-width:none;max-height:100%;min-height:0;padding:10px 12px;overflow:hidden}
      .ssp-sel-plate__bio{display:none}
    }

    /* ---- Short mobile portrait screens (iPhone XS is 812 tall) ---- */
    @media (max-height:850px) and (orientation:portrait){
      .ssp-sel-stage{gap:6px;padding:calc(6px + env(safe-area-inset-top, 0px)) 10px calc(8px + env(safe-area-inset-bottom, 0px))}
      .ssp-sel-hero{flex:0 1 150px;min-height:96px;max-height:24dvh}
      .ssp-sel-side{flex:1 1 auto;max-height:none;padding:10px 11px;border-radius:18px;gap:6px;overflow:hidden}
      .ssp-sel-body{gap:8px}
      .ssp-sel-plate__name{font-size:22px}
      .ssp-sel-plate__bio,.ssp-sel-plate__fair{display:none}
      .ssp-sel-sec__sub{display:none}
      .ssp-sel-heroTile{min-height:52px;padding:4px 2px}
      .ssp-sel-heroTile .ssp-avatar{width:26px;height:26px}
      .ssp-sel-start{min-height:48px;font-size:18px;padding-top:8px;padding-bottom:8px}
      .ssp-sel-rules{display:none}
    }

    /* iPhone-sized landscape: keep the grid, rivals, and Next on screen together. */
    @media (orientation:landscape) and (max-height:500px){
      .ssp-sel-stage{padding:8px 12px 8px;row-gap:4px}
      .ssp-sel-plate__bio,.ssp-sel-plate__fair,.ssp-sel-sec__sub,.ssp-sel-plate__tag,.ssp-sel-heroTile__name,.ssp-sel-plate__count{display:none}
      .ssp-sel-plate{gap:0;padding-bottom:0;border-bottom:0}
      .ssp-sel-plate__name{font-size:16px}
      .ssp-sel-body{gap:4px}
      .ssp-sel-sec__title{font-size:11px}
      .ssp-sel-linkbtn{min-height:30px;padding:2px 8px;font-size:11px}
      .ssp-sel-heroTile{min-height:34px;padding:2px 1px}
      .ssp-sel-heroTile .ssp-avatar{width:20px;height:20px;font-size:11px}
      .ssp-sel-card{min-height:36px;padding:3px 5px}
      .ssp-sel-card .ssp-avatar{width:22px;height:22px;font-size:12px}
      .ssp-sel-start{min-height:44px;font-size:17px;padding-top:6px;padding-bottom:6px}
      .ssp-sel-side{padding:6px 8px;gap:4px}
      .ssp-sel-rules{display:none}
    }

    @media (prefers-reduced-motion: reduce){
      .ssp-sel-heroTile,.ssp-sel-card,.ssp-sel-linkbtn,.ssp-sel-pick__opt,.ssp-sel-hint{
        transition:none !important;
      }
    }
  `;
  document.head.appendChild(style);
}

// ------------------------------------------------------------------
//  Screen-space helpers
// ------------------------------------------------------------------

function domRect(el: Element | null | undefined): SelectRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** Canvas origin in client px (the app is pinned to the visual viewport). */
function canvasOrigin(): { x: number; y: number } {
  const vv = window.visualViewport;
  return { x: vv?.offsetLeft ?? 0, y: vv?.offsetTop ?? 0 };
}

const corner = new THREE.Vector3();
/** Projected client-px box of a world Box3 through the current camera. */
function projectBox(box: THREE.Box3, cam: THREE.PerspectiveCamera, w: number, h: number): SelectRect {
  const o = canvasOrigin();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    corner.project(cam);
    const px = ((corner.x + 1) / 2) * w;
    const py = ((1 - corner.y) / 2) * h;
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  return { x: x0 + o.x, y: y0 + o.y, w: x1 - x0, h: y1 - y0 };
}

function clipsHero(box: THREE.Box3, cam: THREE.PerspectiveCamera): boolean {
  cam.updateMatrixWorld(true);
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    corner.applyMatrix4(cam.matrixWorldInverse);
    const depth = -corner.z;
    if (depth < cam.near || depth > cam.far) return true;
  }
  return false;
}

/** Soft pastel tint of a hero hex color for the selected tile background. */
function softTint(hexStr: string): string {
  const clean = hexStr.replace("#", "");
  if (clean.length !== 6) return palette.sun;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const mix = (c: number) => Math.round(c * 0.34 + 255 * 0.66);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/** Builds a concise, human-friendly summary of the active match settings. */
function formatRulesSummary(): string {
  const packId = getHumanPack();
  const pack = MINIGAME_PACKS.find((p) => p.id === packId)?.short ?? "Classic";
  const cpu = CPU_LEVEL_DEFS[storedCpuLevel()].name;
  const mult = getMinigameCoinMultiplier();
  return `${pack} mix · ${cpu} CPUs · ×${mult} coins`;
}

// ------------------------------------------------------------------
//  Screen state
// ------------------------------------------------------------------

interface SelectScreenState {
  _active?: boolean;
  _chars?: Character[];
  _holders?: THREE.Group[];
  /** Rest-pose box of each hero standing on the podium (holder at origin). */
  _restBox?: THREE.Box3[];
  _selected?: number;
  /** Roster indices of the CPU rivals, one per seat after the hero. */
  _rivals?: number[];
  /** The open "pick a rival" sheet, if any. */
  _picker?: HTMLDivElement;
  _time?: number;
  _popT?: number;
  /** Interactive drag-spin angle + target (radians), damped smoothly in update(). */
  _spinAngle?: number;
  _spinTarget?: number;
  _isDragging?: boolean;
  _cheerTimer?: number | null;
  /** Game seconds since the swap cheer handed back to idle; -1 while it plays. */
  _settleT?: number;
  _stage3d?: CharacterSelectStage;
  _stage?: HTMLDivElement;
  _slot?: HTMLDivElement;
  _hintEl?: HTMLDivElement;
  _plate?: HTMLDivElement;
  _rosterGrid?: HTMLDivElement;
  _cardRow?: HTMLDivElement;
  _rulesSummaryEl?: HTMLDivElement;
  _settingsEl?: HTMLElement;
  _startEl?: HTMLButtonElement;
  _arrowEls?: HTMLButtonElement[];
  _slotObserver?: ResizeObserver;
  _offResize?: () => void;
  _offGraphics?: () => void;
  _prevFog?: THREE.Scene["fog"];
  _existing?: Set<THREE.Object3D>;
  _onKeyDown?: (e: KeyboardEvent) => void;
  _applySelection: () => void;
  _renderRosterGrid: () => void;
  _renderCards: () => void;
  _triggerCheer: (idx: number) => void;
  /** Builds hero `i` (once per visit) and returns it; undefined when the screen is not open. */
  _ensureHero: (i: number) => Character | undefined;
  /** Builds the heroes not on show, one per idle moment. */
  _buildRestLater: () => void;
  _fitCamera: () => void;
  _bounds: () => SelectBounds | null;
  _doSelect: (idx: number) => void;
  _shuffleRivals: () => void;
  _surpriseHero: () => void;
  _openRivalPicker: (slot: number) => void;
  _closeRivalPicker: () => void;
  _confirmStart: () => void;
  _goBack: () => void;
}

// ------------------------------------------------------------------
//  Screen
// ------------------------------------------------------------------

const characterSelectImpl: SelectScreenState & Screen = {
  id: "select",

  enter() {
    const tEnter = performance.now();
    injectSelectStyles();
    ui.clearScreen();
    this._active = true;
    this._selected = 0;
    this._rivals = reconcileRivals(rememberedRivals ?? defaultRivals(0, RIVALS, SLOT_COUNT), 0, null, RIVALS, SLOT_COUNT);
    this._time = 0;
    this._popT = 1;
    this._settleT = undefined;
    this._spinAngle = 0;
    this._spinTarget = 0;
    this._isDragging = false;
    this._cheerTimer = null;
    this._chars = [];
    this._holders = [];
    this._restBox = [];

    // Snapshot existing scene children so exit() only sweeps what we add.
    this._existing = new Set(world.scene?.children ?? []);

    // Calibrated 3-point showcase lighting + gentle horizon-matched atmospheric fog.
    applyStageLighting("showcase", surfaceState.lightingMood, world.scene, world.renderer);
    this._prevFog = world.scene?.fog ?? null;
    if (world.scene) {
      world.scene.fog = new THREE.Fog(LIGHTING_MOODS[surfaceState.lightingMood].skyHorizon, 26, 92);
    }

    // Rich 3D Starlight Pavilion stage behind the character.
    const tStage = performance.now();
    const stage3d = createCharacterSelectStage(surfaceState.lightingMood, world.renderer);
    selectMark("ssp:sel-stage", tStage);
    world.scene?.add(stage3d.group);
    this._stage3d = stage3d;

    this._offGraphics = subscribeGraphics(() => {
      if (!this._active) return;
      applyStageLighting("showcase", surfaceState.lightingMood, world.scene, world.renderer);
      this._stage3d?.setLightingMood(surfaceState.lightingMood);
      if (world.scene?.fog instanceof THREE.Fog) {
        world.scene.fog.color.setHex(LIGHTING_MOODS[surfaceState.lightingMood].skyHorizon);
      }
    });

    // The shown hero is built now (the wipe still covers the screen); the rest
    // are built one at a time in idle moments once the screen is open, so the
    // reveal stays smooth and a swap is still instant. A swap to a hero that is
    // not built yet builds it on the spot.
    this._chars = new Array(roster.length);
    this._holders = new Array(roster.length);
    this._restBox = new Array(roster.length);
    const tHero = performance.now();
    this._ensureHero(this._selected ?? 0);
    selectMark("ssp:sel-first-hero", tHero);
    this._buildRestLater();

    // ---- DOM overlay ----
    const stage = document.createElement("div");
    stage.className = "ssp-sel-stage";
    document.body.appendChild(stage);
    this._stage = stage;

    const freeplay = isFreeplay();

    // Top bar: Back + Title & Step breadcrumb
    const topBar = document.createElement("div");
    topBar.className = "ssp-sel-top";
    const backBtn = ui.button({
      label: "◀ Back",
      kind: "ghost",
      size: "sm",
      onClick: () => this._goBack(),
      sound: "ui.back",
    });
    const headWrap = document.createElement("div");
    headWrap.className = "ssp-sel-head";
    const titleEl = document.createElement("div");
    titleEl.className = "ssp-sel-title";
    titleEl.textContent = "Pick Your Hero";
    const stepEl = document.createElement("div");
    stepEl.className = "ssp-sel-step";
    stepEl.textContent = freeplay
      ? "Step 1 of 2 · Next: Pick a Minigame"
      : "Step 1 of 2 · Next: Pick a Board";
    headWrap.append(titleEl, stepEl);
    topBar.append(backBtn.el, headWrap);

    // 3D Hero Viewport Slot with ◀ ▶ arrows + drag-to-spin + tap-to-cheer
    const slot = document.createElement("div");
    slot.className = "ssp-sel-hero";
    this._slot = slot;
    const arrowL = ui.button({
      label: "◀",
      kind: "ghost",
      size: "md",
      onClick: () => this._doSelect((this._selected ?? 0) - 1),
      ariaLabel: "Previous hero",
    });
    const arrowR = ui.button({
      label: "▶",
      kind: "ghost",
      size: "md",
      onClick: () => this._doSelect((this._selected ?? 0) + 1),
      ariaLabel: "Next hero",
    });
    arrowL.el.classList.add("ssp-sel-arrow", "ssp-sel-arrow--l");
    arrowR.el.classList.add("ssp-sel-arrow", "ssp-sel-arrow--r");

    const hintEl = document.createElement("div");
    hintEl.className = "ssp-sel-hint";
    hintEl.textContent = "Drag to spin · Tap hero to cheer";
    this._hintEl = hintEl;

    slot.append(arrowL.el, arrowR.el, hintEl);
    this._arrowEls = [arrowL.el, arrowR.el];

    // Interactive pointer gestures on the 3D hero viewport:
    //   - Drag horizontally to spin the 3D hero smoothly 360°
    //   - Tap without dragging to make the hero jump/cheer happily
    let pointerId = -1;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let moved = false;
    slot.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      startY = e.clientY;
      moved = false;
      this._isDragging = true;
      try {
        slot.setPointerCapture(e.pointerId);
      } catch {
        /* ignore if synthetic event */
      }
    });
    slot.addEventListener("pointermove", (e) => {
      if (!this._isDragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        moved = true;
      }
      this._spinTarget = (this._spinTarget ?? 0) + dx * 0.013;
    });
    const finishPointer = (e: PointerEvent): void => {
      if (!this._isDragging || e.pointerId !== pointerId) return;
      this._isDragging = false;
      pointerId = -1;
      if (!moved) {
        audio.sfx.play("boing");
        this._triggerCheer(this._selected ?? 0);
        this._stage3d?.pulseCelebration();
      }
      if (this._hintEl) this._hintEl.style.opacity = "0";
    };
    slot.addEventListener("pointerup", finishPointer);
    slot.addEventListener("pointercancel", () => {
      this._isDragging = false;
      pointerId = -1;
    });

    // ---- Selection Control Panel ----
    const side = document.createElement("div");
    side.className = "ssp-sel-side";

    const plate = document.createElement("div");
    plate.className = "ssp-sel-plate";
    this._plate = plate;

    // Section 1: All 10 Heroes Direct Picker Grid
    const rosterSec = document.createElement("div");
    rosterSec.className = "ssp-sel-sec";
    const rosterHead = document.createElement("div");
    rosterHead.className = "ssp-sel-sec__head";
    const rosterTitleWrap = document.createElement("div");
    const rosterTitle = document.createElement("div");
    rosterTitle.className = "ssp-sel-sec__title";
    rosterTitle.textContent = "Choose Your Character";
    const rosterSub = document.createElement("div");
    rosterSub.className = "ssp-sel-sec__sub";
    rosterSub.textContent = "Tap any hero below to preview them on stage.";
    rosterTitleWrap.append(rosterTitle, rosterSub);

    const surpriseBtn = document.createElement("button");
    surpriseBtn.type = "button";
    surpriseBtn.className = "ssp-sel-linkbtn";
    surpriseBtn.textContent = "Surprise Me";
    surpriseBtn.setAttribute("aria-label", "Pick a random hero");
    surpriseBtn.addEventListener("click", () => this._surpriseHero());
    rosterHead.append(rosterTitleWrap, surpriseBtn);

    const rosterGrid = document.createElement("div");
    rosterGrid.className = "ssp-sel-roster";
    this._rosterGrid = rosterGrid;
    rosterSec.append(rosterHead, rosterGrid);

    // Section 2: Your 3 CPU Rivals
    const rivalsSec = document.createElement("div");
    rivalsSec.className = "ssp-sel-sec";
    const rivalsHead = document.createElement("div");
    rivalsHead.className = "ssp-sel-sec__head";
    const rivalsTitleWrap = document.createElement("div");
    const rivalsTitle = document.createElement("div");
    rivalsTitle.className = "ssp-sel-sec__title";
    rivalsTitle.textContent = "Your 3 CPU Rivals";
    const rivalsSub = document.createElement("div");
    rivalsSub.className = "ssp-sel-sec__sub";
    rivalsSub.textContent = "These 3 join your match as opponents. Tap any card to swap.";
    rivalsTitleWrap.append(rivalsTitle, rivalsSub);

    const shuffleRivalsBtn = document.createElement("button");
    shuffleRivalsBtn.type = "button";
    shuffleRivalsBtn.className = "ssp-sel-linkbtn";
    shuffleRivalsBtn.textContent = "Shuffle";
    shuffleRivalsBtn.setAttribute("aria-label", "Shuffle all 3 CPU rivals");
    shuffleRivalsBtn.addEventListener("click", () => this._shuffleRivals());
    rivalsHead.append(rivalsTitleWrap, shuffleRivalsBtn);

    const cardRow = document.createElement("div");
    cardRow.className = "ssp-sel-cards";
    this._cardRow = cardRow;
    rivalsSec.append(rivalsHead, cardRow);

    // Section 3: Collapsible Match Rules (clean summary by default; expands on tap)
    const rulesSec = document.createElement("div");
    rulesSec.className = "ssp-sel-rules";

    const rulesBar = document.createElement("div");
    rulesBar.className = "ssp-sel-rules__bar";
    const rulesInfo = document.createElement("div");
    rulesInfo.className = "ssp-sel-rules__info";
    const rulesTitle = document.createElement("div");
    rulesTitle.className = "ssp-sel-sec__title";
    rulesTitle.textContent = "Match Rules";
    const rulesSummary = document.createElement("div");
    rulesSummary.className = "ssp-sel-rules__summary";
    rulesSummary.textContent = formatRulesSummary();
    this._rulesSummaryEl = rulesSummary;
    rulesInfo.append(rulesTitle, rulesSummary);

    const rulesToggle = document.createElement("button");
    rulesToggle.type = "button";
    rulesToggle.className = "ssp-sel-linkbtn";
    rulesToggle.textContent = "Customize ▾";
    rulesToggle.setAttribute("aria-expanded", "false");

    const rulesDrawer = document.createElement("div");
    rulesDrawer.className = "ssp-sel-rules__drawer";
    const rulesHelp = document.createElement("p");
    rulesHelp.className = "ssp-sel-rules__help";
    rulesHelp.textContent =
      "Pick your favorite minigame pack for bonus payouts, set coin rewards, and choose how tough CPU rivals play.";

    const settingsCard = mountMatchSettings({ board: false }).el;
    this._settingsEl = settingsCard;
    settingsCard.addEventListener("click", () => {
      requestAnimationFrame(() => {
        if (this._rulesSummaryEl) this._rulesSummaryEl.textContent = formatRulesSummary();
      });
    });

    rulesDrawer.append(rulesHelp, settingsCard);
    rulesToggle.addEventListener("click", () => {
      audio.sfx.play("pop");
      const open = rulesDrawer.classList.toggle("ssp-sel-rules__drawer--open");
      rulesToggle.setAttribute("aria-expanded", String(open));
      rulesToggle.textContent = open ? "Done ▴" : "Customize ▾";
    });
    rulesBar.append(rulesInfo, rulesToggle);
    rulesSec.append(rulesBar, rulesDrawer);

    if (freeplay) {
      rulesSec.style.display = "none";
    }

    // Primary CTA pinned at the foot of the panel
    const okBtn = ui.button({
      label: freeplay ? "Next: Pick a Minigame ▶" : "Next: Pick a Board ▶",
      kind: "gold",
      size: "lg",
      onClick: () => this._confirmStart(),
      ariaLabel: freeplay ? "Next: pick a minigame" : "Next: pick a board",
    });
    okBtn.el.classList.add("ssp-sel-start");
    this._startEl = okBtn.el;

    const body = document.createElement("div");
    body.className = "ssp-sel-body";
    body.append(plate, rosterSec, rivalsSec, rulesSec);
    side.append(body, okBtn.el);
    stage.append(topBar, slot, side);

    this._applySelection();

    // Keyboard: arrows cycle, Enter/Space confirms, Escape goes back.
    this._onKeyDown = (e: KeyboardEvent) => {
      if (this._picker) {
        if (e.key === "Escape") {
          e.preventDefault();
          this._closeRivalPicker();
        }
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        this._doSelect((this._selected ?? 0) - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        this._doSelect((this._selected ?? 0) + 1);
      } else if (e.key === "Enter" || e.key === " ") {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-ssp-pack-picker], button")) return;
        e.preventDefault();
        this._confirmStart();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this._goBack();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    // Re-fit on viewport change, on slot layout change, and after fonts land.
    this._offResize = onViewportChange(() => this._fitCamera());
    if (typeof ResizeObserver !== "undefined") {
      this._slotObserver = new ResizeObserver(() => this._fitCamera());
      this._slotObserver.observe(slot);
    }
    void document.fonts?.ready.then(() => this._fitCamera());
    requestAnimationFrame(() => this._fitCamera());

    setSelectBoundsReader(() => this._bounds());
    selectMark("ssp:sel-enter", tEnter);
  },

  _ensureHero(i: number) {
    const chars = this._chars;
    const holders = this._holders;
    const boxes = this._restBox;
    if (!this._active || !chars || !holders || !boxes) return undefined;
    const have = chars[i];
    if (have) return have;
    const tBuild = performance.now();
    const charKind = roster[i];
    if (!charKind) return undefined;
    const ch = createCharacter(charKind.key);
    ch.setFacing(0);
    ch.anim.idle();
    ch.group.position.set(0, 0, 0);
    ch.group.updateWorldMatrix(true, true);
    const raw = new THREE.Box3().setFromObject(ch.group);
    const holder = new THREE.Group();
    holder.add(ch.group);
    holder.position.y = -raw.min.y;
    holder.visible = i === (this._selected ?? 0);
    world.scene?.add(holder);
    holder.updateWorldMatrix(true, true);
    let rest: THREE.Box3;
    const cached = restBoxCache.get(charKind.key);
    if (cached) {
      // The fit below depends only on the hero, so later visits reuse it.
      rest = cached.clone();
      ch.anim.idle();
      ch.update(SWAP_SETTLE_SEC);
    } else {
      rest = new THREE.Box3().setFromObject(holder);
      const size = rest.getSize(new THREE.Vector3());
      // The swap cheer hops and stretches the hero. Play it once off screen and fit the shot
      // to its whole reach, so the hero stays inside the slot while it cheers.
      ch.anim.cheer();
      for (let t = 0; t < CHEER_FIT_SEC; t += CHEER_FIT_STEP) {
        ch.update(CHEER_FIT_STEP);
        holder.updateWorldMatrix(true, true);
        rest.union(new THREE.Box3().setFromObject(holder));
      }
      ch.anim.idle();
      ch.update(SWAP_SETTLE_SEC);
      const pad = Math.max(size.x, size.z) * 0.14;
      rest.min.x -= pad;
      rest.max.x += pad;
      rest.min.z -= pad;
      rest.max.z += pad;
      rest.max.y += size.y * 0.08;
      if (isFloater(charKind.key)) rest.max.y += floatHeight(charKind.key) + 0.08;
      restBoxCache.set(charKind.key, rest.clone());
    }
    chars[i] = ch;
    holders[i] = holder;
    boxes[i] = rest;
    try {
      performance.measure("ssp:hero-build", { start: tBuild, end: performance.now() });
    } catch {
      /* older browsers */
    }
    return ch;
  },

  _buildRestLater() {
    const chars = this._chars;
    const run = (): void => {
      // Stop once this visit has ended (exit clears the arrays).
      if (!this._active || this._chars !== chars) return;
      const next = roster.findIndex((_, i) => !chars?.[i]);
      if (next < 0) return;
      this._ensureHero(next);
      // Compile the new hero's materials now, off screen, so its first swap does not stutter.
      const holder = this._holders?.[next];
      if (holder && world.renderer && world.camera && world.scene) {
        void warmShaders(world.renderer, holder, world.camera, world.scene);
      }
      whenIdle(run);
    };
    window.setTimeout(() => whenIdle(run), HERO_BUILD_DELAY_MS);
  },

  _triggerCheer(idx: number) {
    if (this._cheerTimer !== null && this._cheerTimer !== undefined) {
      window.clearTimeout(this._cheerTimer);
      this._cheerTimer = null;
    }
    const ch = this._ensureHero(idx);
    if (!ch) return;
    ch.anim.cheer();
    this._settleT = -1;
    this._cheerTimer = window.setTimeout(() => {
      this._cheerTimer = null;
      this._settleT = 0;
      if (this._active) ch.anim.idle();
    }, 820);
  },

  _applySelection() {
    const sel = this._selected ?? 0;
    const kind = roster[sel];
    this._holders?.forEach((h, i) => {
      h.visible = i === sel;
    });

    const rest = this._restBox?.[sel];
    if (rest && this._stage3d) {
      const size = rest.getSize(new THREE.Vector3());
      const r = Math.max(size.x, size.z) * 0.54;
      this._stage3d.setHeroStyle(kind.color, r);
    }

    if (this._plate) {
      this._plate.style.setProperty("--sel-color", kind.color);

      const topRow = document.createElement("div");
      topRow.className = "ssp-sel-plate__row";

      const nameWrap = document.createElement("div");
      nameWrap.className = "ssp-sel-plate__namewrap";
      const swatch = document.createElement("span");
      swatch.className = "ssp-sel-plate__swatch";
      const name = document.createElement("div");
      name.className = "ssp-sel-plate__name";
      name.textContent = kind.name;
      nameWrap.append(swatch, name);

      const count = document.createElement("div");
      count.className = "ssp-sel-plate__count";
      count.textContent = `${sel + 1} of ${SLOT_COUNT}`;
      topRow.append(nameWrap, count);

      const tag = document.createElement("div");
      tag.className = "ssp-sel-plate__tag";
      tag.textContent = kind.tagline;

      const bio = document.createElement("div");
      bio.className = "ssp-sel-plate__bio";
      bio.textContent = HERO_BIOS[kind.key] ?? "";

      const fair = document.createElement("div");
      fair.className = "ssp-sel-plate__fair";
      fair.textContent = "Fair 1–6 dice · Every hero has the exact same odds — pick your favorite!";

      this._plate.replaceChildren(topRow, tag, bio, fair);
    }

    this._renderRosterGrid();
    this._renderCards();
    this._fitCamera();
  },

  _renderRosterGrid() {
    const grid = this._rosterGrid;
    if (!grid) return;
    const sel = this._selected ?? 0;
    const rivals = this._rivals ?? [];
    grid.replaceChildren();

    roster.forEach((charKind, i) => {
      const isHero = i === sel;
      const isRival = rivals.includes(i);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = `ssp-sel-heroTile${isHero ? " ssp-sel-heroTile--sel" : ""}`;
      tile.style.setProperty("--tile-tint", softTint(charKind.color));
      tile.setAttribute("aria-pressed", String(isHero));
      tile.setAttribute(
        "aria-label",
        `${charKind.name}${isHero ? " (selected hero)" : isRival ? " (currently a CPU rival)" : ""}`,
      );
      tile.dataset.sspRosterPick = charKind.key;

      const mark = document.createElement("span");
      mark.className = "ssp-sel-heroTile__mark";
      mark.textContent = isHero ? "YOU" : isRival ? "CPU" : "";

      const label = document.createElement("span");
      label.className = "ssp-sel-heroTile__name";
      label.textContent = charKind.name;

      tile.append(mark, ui.playerAvatar(charKind.key, charKind.color), label);
      tile.addEventListener("click", () => this._doSelect(i));
      grid.appendChild(tile);
    });
  },

  _renderCards() {
    const row = this._cardRow;
    if (!row) return;
    row.replaceChildren();
    (this._rivals ?? []).forEach((rosterIdx, slot) => {
      const charKind = roster[rosterIdx];
      const card = document.createElement("button");
      card.type = "button";
      card.className = "ssp-sel-card";
      card.style.background = softTint(charKind.color);
      card.setAttribute("aria-label", `Rival ${slot + 1}: ${charKind.name}. Tap to swap rival`);
      card.dataset.sspHero = charKind.key;
      card.dataset.sspRivalSlot = String(slot);

      const text = document.createElement("div");
      text.className = "ssp-sel-card__text";
      const name = document.createElement("div");
      name.className = "ssp-sel-card__name";
      name.textContent = charKind.name;
      const cpu = document.createElement("div");
      cpu.className = "ssp-sel-card__cpu";
      cpu.textContent = "CPU · Swap ▾";
      text.append(name, cpu);

      card.append(ui.playerAvatar(charKind.key, charKind.color), text);
      card.addEventListener("click", (e) => {
        e.preventDefault();
        this._openRivalPicker(slot);
      });
      row.appendChild(card);
    });
  },

  _surpriseHero() {
    const cur = this._selected ?? 0;
    const pool = roster.map((_, i) => i).filter((i) => i !== cur);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? 0;
    this._doSelect(pick);
  },

  _shuffleRivals() {
    const hero = this._selected ?? 0;
    const pool = roster.map((_, i) => i).filter((i) => i !== hero);
    // Fisher-Yates using Math.random() (pure UI convenience, zero gameplay RNG)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    this._rivals = pool.slice(0, RIVALS);
    audio.sfx.play("pop");
    this._renderRosterGrid();
    this._renderCards();
  },

  /**
   * "Pick rival N": every hero except yours. Picking one fills the seat;
   * picking someone already in another seat swaps the two, so nobody plays
   * twice. Tap outside, ✕ or Escape closes it unchanged.
   */
  _openRivalPicker(slot: number) {
    this._closeRivalPicker();
    const hero = this._selected ?? 0;
    const rivals = this._rivals ?? [];
    audio.sfx.play("pop");

    const overlay = document.createElement("div");
    overlay.className = "ssp-sel-pick";
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target === overlay) this._closeRivalPicker();
    });

    const panel = document.createElement("div");
    panel.className = "ssp-sel-pick__panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", `Pick rival ${slot + 1}`);

    const head = document.createElement("div");
    head.className = "ssp-sel-pick__head";
    const titles = document.createElement("div");
    titles.className = "ssp-sel-pick__titles";
    const title = document.createElement("div");
    title.className = "ssp-sel-pick__title";
    title.textContent = `Choose Rival ${slot + 1}`;
    const sub = document.createElement("div");
    sub.className = "ssp-sel-pick__sub";
    sub.textContent = "Pick any character below. Choosing someone already seated swaps seats.";
    titles.append(title, sub);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ssp-sel-pick__close";
    close.textContent = "✕";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => {
      audio.sfx.play("ui.back");
      this._closeRivalPicker();
    });
    head.append(titles, close);

    const grid = document.createElement("div");
    grid.className = "ssp-sel-pick__grid";
    let current: HTMLButtonElement | null = null;
    roster.forEach((charKind, i) => {
      if (i === hero) return;
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = "ssp-sel-pick__opt";
      opt.style.background = softTint(charKind.color);
      opt.dataset.sspRivalPick = charKind.key;
      const inSlot = rivals.indexOf(i);
      opt.setAttribute("aria-pressed", String(inSlot === slot));
      const name = document.createElement("div");
      name.className = "ssp-sel-pick__name";
      name.append(charKind.name);
      if (inSlot === slot) {
        const tag = document.createElement("span");
        tag.className = "ssp-sel-pick__tag";
        tag.textContent = "Currently in this seat";
        name.append(tag);
        opt.setAttribute("aria-label", `${charKind.name}, currently rival ${slot + 1}`);
      } else if (inSlot >= 0) {
        const tag = document.createElement("span");
        tag.className = "ssp-sel-pick__tag";
        tag.textContent = `⇄ Swap with Rival ${inSlot + 1}`;
        name.append(tag);
        opt.setAttribute("aria-label", `${charKind.name}, currently rival ${inSlot + 1}: swap seats`);
      } else {
        const tag = document.createElement("span");
        tag.className = "ssp-sel-pick__tag";
        tag.textContent = charKind.tagline;
        name.append(tag);
        opt.setAttribute("aria-label", charKind.name);
      }
      opt.prepend(ui.playerAvatar(charKind.key, charKind.color));
      opt.append(name);
      opt.addEventListener("click", () => {
        this._rivals = chooseRival(this._rivals ?? [], slot, i, this._selected ?? 0);
        audio.sfx.play("pop");
        audio.sfx.play("boing");
        this._closeRivalPicker();
        this._renderRosterGrid();
        this._renderCards();
        (this._cardRow?.querySelector(`[data-ssp-rival-slot="${slot}"]`) as HTMLElement | null)?.focus();
      });
      if (inSlot === slot) current = opt;
      grid.appendChild(opt);
    });

    panel.append(head, grid);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    this._picker = overlay;
    (current ?? close).focus();
  },

  _closeRivalPicker() {
    this._picker?.remove();
    this._picker = undefined;
  },

  /**
   * Point the camera so the hero (plus its podium) fills the DOM slot cleanly
   * while keeping the Starlight Pavilion archway & skyline visible behind them.
   */
  _fitCamera() {
    const cam = world.camera;
    const slot = this._slot;
    const rest = this._restBox?.[this._selected ?? 0];
    if (!this._active || !cam || !slot || !rest) return;
    const { w, h } = viewportSize();
    const r = slot.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const o = canvasOrigin();

    const arrowW = this._arrowEls?.[0]?.getBoundingClientRect().width ?? 48;
    const mx = Math.max(r.width * FIT_MARGIN, arrowW + 8);
    const my = r.height * FIT_MARGIN;
    const target = {
      x: r.left - o.x + mx,
      y: r.top - o.y + my,
      w: Math.max(8, r.width - 2 * mx),
      h: Math.max(8, r.height - 2 * my),
    };

    const box = rest.clone();
    const podR = this._stage3d?.podium.scale.x ?? 1;
    box.union(new THREE.Box3(new THREE.Vector3(-podR, -PODIUM_H, -podR), new THREE.Vector3(podR, 0, podR)));
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    cam.fov = HERO_FOV;
    cam.near = HERO_NEAR;
    cam.far = HERO_FAR;
    cam.aspect = w / h;
    const dir = new THREE.Vector3(0, Math.sin(CAM_ELEV), Math.cos(CAM_ELEV));
    let dist = (size.y * 0.5) / Math.tan(THREE.MathUtils.degToRad(HERO_FOV / 2)) / 0.72 + size.z;
    let ox = w / 2 - (target.x + target.w / 2);
    let oy = h / 2 - (target.y + target.h / 2);

    for (let pass = 0; pass < 8; pass++) {
      cam.position.copy(centre).addScaledVector(dir, dist);
      cam.lookAt(centre);
      cam.setViewOffset(w, h, ox, oy, w, h);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      const p = projectBox(box, cam, w, h);
      p.x -= o.x;
      p.y -= o.y;
      const s = Math.max(p.w / target.w, p.h / target.h);
      dist = Math.max(1.2, dist * s);
      ox += p.x + p.w / 2 - (target.x + target.w / 2);
      oy += p.y + p.h / 2 - (target.y + target.h / 2);
    }
    cam.position.copy(centre).addScaledVector(dir, dist);
    cam.lookAt(centre);
    cam.setViewOffset(w, h, ox, oy, w, h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  },

  _bounds() {
    const cam = world.camera;
    const sel = this._selected ?? 0;
    const ch = this._chars?.[sel];
    if (!this._active || !cam) return null;
    const { w, h } = viewportSize();
    let heroBox: SelectRect | null = null;
    let clipped = false;
    if (ch) {
      ch.group.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(ch.group);
      if (!b.isEmpty()) {
        heroBox = projectBox(b, cam, w, h);
        clipped = clipsHero(b, cam);
      }
    }
    return {
      viewport: { w, h },
      hero: {
        selected: roster[sel].key,
        box: heroBox,
        clipped,
        settled: (this._popT ?? 1) >= 1 && (this._settleT === undefined || this._settleT >= SWAP_SETTLE_SEC),
      },
      slot: domRect(this._slot),
      cards: [...(this._cardRow?.querySelectorAll(".ssp-sel-card") ?? [])].map((c) => domRect(c)!),
      settings: domRect(this._settingsEl),
      start: domRect(this._startEl),
      arrows: (this._arrowEls ?? []).map((a) => domRect(a)!),
      plate: domRect(this._plate),
    };
  },

  _doSelect(idx: number) {
    const wrapped = ((idx % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
    if (wrapped === this._selected) {
      audio.sfx.play("boing");
      this._triggerCheer(wrapped);
      this._stage3d?.pulseCelebration();
      return;
    }
    // Reset any idle cheer on the previous character
    const prev = this._selected ?? null;
    if (prev !== null) this._chars?.[prev]?.anim.idle();

    // A rival who becomes the hero trades places with the old hero.
    this._rivals = reconcileRivals(this._rivals ?? [], wrapped, prev, RIVALS, SLOT_COUNT);
    this._selected = wrapped;
    this._ensureHero(wrapped);
    this._popT = 0;
    this._spinTarget = 0;
    this._spinAngle = 0;
    audio.sfx.play("pop");
    audio.sfx.play("boing");
    this._applySelection();
    this._triggerCheer(wrapped);
  },

  _confirmStart() {
    const selIdx = this._selected ?? 0;
    const sel = roster[selIdx];
    trackEvent("hero_picked", { hero: sel.key });
    const rivals = reconcileRivals(this._rivals ?? [], selIdx, null, RIVALS, SLOT_COUNT);
    rememberedRivals = rivals;
    const others: CharacterKind[] = rivals.map((i) => roster[i]);
    const kinds = [sel.key, ...others.map((c) => c.key)];
    const names = [sel.name, ...others.map((c) => c.name)];
    const controllers: SeatController[] = ["local", ...others.map(() => "cpu" as const)];

    let urlSeed: number | undefined;
    try {
      const s = new URLSearchParams(window.location.search).get("seed");
      if (s) urlSeed = Number(s);
    } catch {
      /* URL parse must never break the game */
    }

    if (isFreeplay()) {
      setOnlineMatch(false);
      startMatch(kinds, names, 10, urlSeed, controllers);
      audio.sfx.play("pop");
      screens.goto("minigames");
      return;
    }
    setPartySetup({ kinds, names, controllers, seed: urlSeed });
    audio.sfx.play("pop");
    screens.goto("boards");
  },

  _goBack() {
    audio.sfx.play("ui.back");
    screens.goto("mode");
  },

  exit() {
    this._active = false;
    if (this._cheerTimer !== null && this._cheerTimer !== undefined) {
      window.clearTimeout(this._cheerTimer);
      this._cheerTimer = null;
    }
    this._settleT = undefined;
    this._closeRivalPicker();
    setSelectBoundsReader(null);
    this._offResize?.();
    this._offResize = undefined;
    this._offGraphics?.();
    this._offGraphics = undefined;
    this._slotObserver?.disconnect();
    this._slotObserver = undefined;
    if (world.camera) {
      world.camera.clearViewOffset();
      world.camera.fov = PARTY_FOV;
      world.camera.updateProjectionMatrix();
    }

    if (this._onKeyDown) {
      window.removeEventListener("keydown", this._onKeyDown);
      this._onKeyDown = undefined;
    }

    // Heroes not built yet are holes in these arrays: forEach skips them.
    this._holders?.forEach((h) => world.scene?.remove(h));
    this._chars?.forEach((ch) => ch.dispose());
    this._holders = undefined;
    this._chars = undefined;
    this._restBox = undefined;

    if (this._stage3d) {
      world.scene?.remove(this._stage3d.group);
      this._stage3d.dispose();
      this._stage3d = undefined;
    }
    if (world.scene) {
      world.scene.fog = this._prevFog ?? null;
    }
    this._prevFog = undefined;

    // Sweep any leftover scene objects added since enter.
    const existing = this._existing;
    if (existing && world.scene) {
      for (const obj of [...world.scene.children]) {
        if (!existing.has(obj)) {
          world.scene.remove(obj);
          obj.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.geometry.dispose();
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              for (const mat of mats) mat.dispose();
            }
            const l = o as THREE.Light;
            if (l.isLight) l.dispose();
          });
        }
      }
    }
    this._existing = undefined;

    this._stage?.remove();
    for (const s of document.querySelectorAll(".ssp-sel-stage")) s.remove();
    this._stage = undefined;
    this._slot = undefined;
    this._hintEl = undefined;
    this._plate = undefined;
    this._rosterGrid = undefined;
    this._cardRow = undefined;
    this._rulesSummaryEl = undefined;
    this._settingsEl = undefined;
    this._startEl = undefined;
    this._arrowEls = undefined;

    ui.clearScreen();
  },

  update(dt: number) {
    // Only the hero on show moves; hidden heroes wait (each swap plays a fresh cheer).
    this._chars?.[this._selected ?? 0]?.update(dt);
    this._stage3d?.update(dt);

    // Smooth sway, interactive spin damping & joyful pop-in on selection
    this._time = (this._time ?? 0) + dt;
    this._popT = Math.min(1, (this._popT ?? 1) + dt / 0.34);
    if (this._settleT !== undefined && this._settleT >= 0) this._settleT += dt;

    if (!this._isDragging) {
      // Gently glide spin back toward 0 after user releases drag
      this._spinTarget = THREE.MathUtils.damp(this._spinTarget ?? 0, 0, 2.2, dt);
    }
    this._spinAngle = THREE.MathUtils.damp(this._spinAngle ?? 0, this._spinTarget ?? 0, 12, dt);

    const holder = this._holders?.[this._selected ?? 0];
    if (holder) {
      const t = this._time;
      holder.rotation.y = Math.sin(t * 1.1) * 0.14 + (this._spinAngle ?? 0);
      // Elastic overshoot pop-in when switching heroes
      const p = this._popT;
      const s = p < 1 ? 0.84 + 0.16 * (1 - Math.pow(1 - p, 3)) + Math.sin(p * Math.PI) * 0.06 : 1;
      holder.scale.set(s, s, s);
    }
  },

  render() {},
};

export const characterSelect = characterSelectImpl as Screen;
