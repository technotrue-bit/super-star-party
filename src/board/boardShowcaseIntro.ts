/**
 * SUPER STAR PARTY — Graceful Cinematic Board Intro Showcase.
 *
 * Whenever a board is introduced at match start, glides the camera smoothly
 * across the board's signature panorama, key gameplay hotspots, board twists,
 * hidden 3D secrets (with a subtle golden beacon & clue), and the starting
 * Grand Prize Balloon — pairing each camera beat with a sleek, readable info
 * card and ending seamlessly on the overview pose with zero cut or jolt.
 *
 * Purely presentation: never touches match state or gameplay rng. Uses
 * wall-clock time so frame-rate variations never distort pacing.
 */
import * as THREE from "three";
import { palette } from "@ssp/shared/palette";
import { audio } from "../audio/audioEngine";
import type { BoardDef } from "./boardData";
import type { BoardScene } from "./boardScene";
import { BOARD_SECRETS, type BoardSecretDef } from "./lively/boardSecrets";
import { smootherstep } from "./cameraDirector";

export type ShowcaseTag = "BOARD INTRO" | "HOTSPOT" | "BOARD TWIST" | "SECRET HINT" | "STAR SPOT";

export type ShowcaseCameraStyle = "panorama" | "hotspot" | "secret" | "star";

export interface ShowcaseStop {
  tag: ShowcaseTag;
  title: string;
  body: string;
  hint?: string;
  /** World look target on the board. */
  look: THREE.Vector3;
  cameraStyle: ShowcaseCameraStyle;
  /** Seconds to glide from the previous vantage to this stop. */
  glideSec: number;
  /** Seconds to dwell with a slow showcase drift while the player reads. */
  holdSec: number;
  /** Optional space index to highlight on arrival. */
  highlightSpace?: number;
  /** Show a glowing golden spotlight beacon on this spot (secrets & hotspots). */
  beacon?: boolean;
}

export interface BoardShowcaseHandle {
  /** Advance (wall-clock) and return the camera pose + FOV, or null when finished. */
  update(now: number): { pos: THREE.Vector3; look: THREE.Vector3; fov: number } | null;
  /** Advance gracefully to the next stop (or finish on the last stop). */
  next(now: number): void;
  /** Smoothly blend out to the end overview pose. */
  skip(now: number): void;
  /** Current stop index (for tests/telemetry). */
  currentStop(): number;
  /** All authored stops for this board. */
  readonly stops: readonly ShowcaseStop[];
  dispose(): void;
}

const STYLE_ID = "ssp-board-showcase-style";

function injectShowcaseStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
.ssp-showcase {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: min(560px, calc(100vw - 28px));
  box-sizing: border-box;
  z-index: 72;
  pointer-events: auto;
  background: linear-gradient(180deg, #fffdf5 0%, ${palette.cream} 100%);
  color: ${palette.ink};
  border: 4px solid ${palette.ink};
  border-radius: 24px;
  box-shadow: 0 8px 0 ${palette.ink}, 0 18px 36px rgba(18, 12, 36, 0.34);
  padding: 14px 18px 14px;
  font-family: Fredoka, 'Comic Sans MS', sans-serif;
  transition: opacity 220ms ease, transform 260ms cubic-bezier(.22,1,.36,1);
}
.ssp-showcase--swap {
  opacity: 0.72;
  transform: translateX(-50%) translateY(6px);
}
.ssp-showcase__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}
.ssp-showcase__tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  border: 2px solid ${palette.ink};
  background: ${palette.bubble};
  color: ${palette.ink};
}
.ssp-showcase__tag--secret {
  background: linear-gradient(180deg, #fff1a8 0%, ${palette.sun} 100%);
  box-shadow: 0 0 12px rgba(255, 210, 63, 0.45);
}
.ssp-showcase__tag--twist {
  background: ${palette.candy};
  color: #fff;
}
.ssp-showcase__tag--star {
  background: ${palette.sun};
}
.ssp-showcase__dots {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ssp-showcase__dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: rgba(43, 29, 78, 0.22);
  border: 1.5px solid ${palette.ink};
  transition: width 220ms ease, background 220ms ease;
}
.ssp-showcase__dot--on {
  width: 20px;
  background: ${palette.sun};
}
.ssp-showcase__title {
  font-size: clamp(19px, 3vw, 23px);
  font-weight: 700;
  line-height: 1.15;
  color: ${palette.ink};
  margin-bottom: 4px;
}
.ssp-showcase__body {
  font-size: 14.5px;
  font-weight: 500;
  line-height: 1.38;
  color: ${palette.inkSoft};
}
.ssp-showcase__hint {
  margin-top: 8px;
  padding: 7px 11px;
  border-radius: 13px;
  background: rgba(255, 210, 63, 0.22);
  border: 2px dashed rgba(43, 29, 78, 0.42);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.32;
  color: ${palette.ink};
}
.ssp-showcase__hint[hidden] { display: none; }
.ssp-showcase__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
}
.ssp-showcase__bar {
  flex: 1 1 auto;
  height: 6px;
  border-radius: 999px;
  background: rgba(43, 29, 78, 0.14);
  overflow: hidden;
}
.ssp-showcase__bar-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: linear-gradient(90deg, ${palette.candy} 0%, ${palette.sun} 100%);
}
.ssp-showcase__btns {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.ssp-showcase__btn {
  appearance: none;
  border: 3px solid ${palette.ink};
  border-radius: 999px;
  padding: 5px 14px;
  font: 700 13px Fredoka, sans-serif;
  letter-spacing: 0.04em;
  cursor: pointer;
  touch-action: manipulation;
  box-shadow: 0 3px 0 ${palette.ink};
  transition: transform 100ms ease, box-shadow 100ms ease;
}
.ssp-showcase__btn:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 ${palette.ink};
}
.ssp-showcase__btn--skip {
  background: #fff;
  color: ${palette.inkSoft};
}
.ssp-showcase__btn--next {
  background: ${palette.sun};
  color: ${palette.ink};
}
`;
  document.head.appendChild(s);
}

/** Resolve a space's world position via BoardScene when available, or directly from BoardDef. */
function spacePos(def: BoardDef, idx: number, board?: BoardScene): THREE.Vector3 {
  if (board) return board.spaceWorldPos(idx);
  const sp = def.spaces[idx] ?? def.spaces[0];
  return new THREE.Vector3(sp?.x ?? 0, 0, sp?.y ?? 0);
}

/** Resolve a board secret's exact 3D world position from BOARD_SECRETS. */
export function secretWorldPos(def: BoardDef, secret: BoardSecretDef, board?: BoardScene): THREE.Vector3 {
  const idx = Math.max(0, Math.min(def.spaces.length - 1, secret.anchorSpace));
  const base = spacePos(def, idx, board);
  return base.add(new THREE.Vector3(secret.offset[0], secret.offset[1] + 0.65, secret.offset[2]));
}

/** Build the board-specific showcase stops (panorama, hotspots, board twist, secret hint, star spot). */
export function buildBoardShowcaseStops(
  def: BoardDef,
  starSpaceIndex: number,
  endLook: THREE.Vector3,
  board?: BoardScene,
): ShowcaseStop[] {
  const stops: ShowcaseStop[] = [];
  const secrets = BOARD_SECRETS.filter((s) => s.boardId === def.id);
  const firstSecret = secrets[0] ?? null;
  const starPos = spacePos(def, starSpaceIndex, board).add(new THREE.Vector3(0, 1.8, 0));

  if (def.id === "fizzy-fairground") {
    const hill = def.terrain?.hills[0];
    const hillPos = hill
      ? new THREE.Vector3(hill.x, (hill.height ?? 3.5) * 0.75 + 1.0, hill.z)
      : endLook.clone().add(new THREE.Vector3(0, 2, 0));
    const gateIdx = def.gate?.from ?? def.startIndex;
    const gatePos = spacePos(def, gateIdx, board).add(new THREE.Vector3(0, 1.4, 0));

    stops.push({
      tag: "BOARD INTRO",
      title: "Welcome to Fizzy Fairground!",
      body: "A sunlit island carnival where coins buy Stars—race around the midway, ride the hilltop loop, and outsmart the shifting Funhouse Gate.",
      look: endLook.clone().add(new THREE.Vector3(0, 1.2, 0)),
      cameraStyle: "panorama",
      glideSec: 0.95,
      holdSec: 2.35,
    });
    stops.push({
      tag: "HOTSPOT",
      title: "Starlight Rise & Stamp Stands",
      body: "Take the hilltop ramp to cut across the island over the central fountain, or circle the outer midway to collect all 3 Stamp Stands for a 15-coin jackpot.",
      hint: "Tip: Watch the Star distance pill before a fork—the hilltop lane can shave turns off your route!",
      look: hillPos,
      cameraStyle: "hotspot",
      glideSec: 1.25,
      holdSec: 2.6,
      beacon: true,
    });
    stops.push({
      tag: "BOARD TWIST",
      title: "The Shifting Funhouse Gate",
      body: "This carnival gate flips automatically at the end of every round—open for the quick Funhouse Cut, or shut to send players down Funhouse Row past its shop and Grumpus.",
      hint: "Tip: Plan ahead! The gate starts open and switches on every new round.",
      look: gatePos,
      cameraStyle: "hotspot",
      glideSec: 1.2,
      holdSec: 2.55,
      highlightSpace: gateIdx,
      beacon: true,
    });
    if (firstSecret) {
      stops.push({
        tag: "SECRET HINT",
        title: `Island Secrets: ${firstSecret.name} & More`,
        body: `Four hidden curiosities are tucked off the midway—like the ${firstSecret.name} beside the fountain and the Starlight Weathervane.`,
        hint: "Secret Hint: Spot the glowing golden rings off the track and tap them during gameplay for bonus Star Tickets & lore—plus watch Blue spaces for surprise Hidden Blocks!",
        look: secretWorldPos(def, firstSecret, board),
        cameraStyle: "secret",
        glideSec: 1.25,
        holdSec: 2.85,
        beacon: true,
      });
    }
  } else if (def.id === "cruise-ship") {
    const lidoPos = new THREE.Vector3(0, 4.2, -0.5);
    const loungePos = new THREE.Vector3(0, 6.2, -19.5);

    stops.push({
      tag: "BOARD INTRO",
      title: "All Aboard the S.S. Super Star!",
      body: "A two-deck luxury liner sailing open waters—climb between the Promenade, Lido Pool Deck, sunken Grand Ballroom, and bow Panorama Lounge.",
      look: endLook.clone().add(new THREE.Vector3(0, 2.5, 0)),
      cameraStyle: "panorama",
      glideSec: 0.95,
      holdSec: 2.4,
    });
    stops.push({
      tag: "HOTSPOT",
      title: "Lido Pool & Deck Stairways",
      body: "The upper Lido Deck flows in the opposite direction around the pool! Use any Lido Stairs and the glass Pool Bridge to reverse course and ambush the Star.",
      hint: "Tip: If a new Star pops up behind you, take the Lido Stairs to double back fast!",
      look: lidoPos,
      cameraStyle: "hotspot",
      glideSec: 1.25,
      holdSec: 2.65,
      beacon: true,
    });
    stops.push({
      tag: "BOARD TWIST",
      title: "Panorama Lounge & Sea Report",
      body: "Every round the Captain calls the weather—Tailwinds add +1 step, Treasure Waters double blue coins, Choppy Seas double red losses, and Captain's Dinner pays everyone.",
      hint: "Tip: Save extra-dice items for Treasure Waters and steer clear of red decks in Choppy Seas!",
      look: loungePos,
      cameraStyle: "hotspot",
      glideSec: 1.2,
      holdSec: 2.6,
      beacon: true,
    });
    if (firstSecret) {
      stops.push({
        tag: "SECRET HINT",
        title: `Ship Secrets: ${firstSecret.name} & Stowaways`,
        body: `Four maritime secrets hide along the ship's railings—including the ${firstSecret.name}, Lido Beach Ball, Stowaway Rubber Duck, and Starlight Deck Compass.`,
        hint: "Secret Hint: Keep an eye out for shimmering golden rings along the decks and tap them mid-match to collect Star Tickets & ship stories!",
        look: secretWorldPos(def, firstSecret, board),
        cameraStyle: "secret",
        glideSec: 1.25,
        holdSec: 2.85,
        beacon: true,
      });
    }
  } else if (def.id === "bubble-gum-mall") {
    const atriumPos = new THREE.Vector3(0, 3.8, 0);
    const shopIdx = def.spaces.find((s) => s.type === "shop")?.index ?? def.startIndex;
    const shopPos = spacePos(def, shopIdx, board).add(new THREE.Vector3(0, 1.6, 0));

    stops.push({
      tag: "BOARD INTRO",
      title: "Welcome to Bubble Gum Mall!",
      body: "A gleaming two-floor shopping palace packed with 64 boutiques, Food Court stops, escalators, glass elevators, and a skylit Glass Balcony.",
      look: endLook.clone().add(new THREE.Vector3(0, 2.0, 0)),
      cameraStyle: "panorama",
      glideSec: 0.95,
      holdSec: 2.4,
    });
    stops.push({
      tag: "HOTSPOT",
      title: "Escalators, Elevators & 2nd Floor",
      body: "Ride escalators and glass elevators up to the VIP Mezzanine to loop the upper atrium, or take express corridors straight toward the Food Court.",
      hint: "Tip: Always check whether the Star is upstairs or downstairs before picking a floor fork!",
      look: atriumPos,
      cameraStyle: "hotspot",
      glideSec: 1.25,
      holdSec: 2.6,
      beacon: true,
    });
    stops.push({
      tag: "BOARD TWIST",
      title: "Flash Sales & 2× Coin Turns",
      body: "Landing on blue spaces can spark half-price Flash Sales on rare items, while special double-coin turns amplify both blue payouts and red penalties.",
      hint: "Tip: Keep 10+ spare coins ready—discounted warp and steal items can flip the final rounds!",
      look: shopPos,
      cameraStyle: "hotspot",
      glideSec: 1.2,
      holdSec: 2.55,
      highlightSpace: shopIdx,
      beacon: true,
    });
    if (firstSecret) {
      stops.push({
        tag: "SECRET HINT",
        title: `Mall Secrets: ${firstSecret.name} & Arcade`,
        body: `Four hidden mall curiosities wait near the storefronts—from the 400-pound ${firstSecret.name} to Pip's high-score Retro Star Cabinet.`,
        hint: "Secret Hint: Spot the glowing golden rings tucked near shop corners and click them during play for Star Tickets & hidden mall lore!",
        look: secretWorldPos(def, firstSecret, board),
        cameraStyle: "secret",
        glideSec: 1.25,
        holdSec: 2.85,
        beacon: true,
      });
    }
  } else {
    // Downtown (or any future custom board)
    const fork = def.branches?.[0] ?? def.junctions?.[0];
    const forkIdx = fork ? fork.from : def.startIndex;
    const forkPos = spacePos(def, forkIdx, board).add(new THREE.Vector3(0, 1.4, 0));
    const blueIdx = def.spaces.find((s) => s.type === "blue")?.index ?? def.startIndex;
    const bluePos = spacePos(def, blueIdx, board).add(new THREE.Vector3(0, 1.2, 0));

    stops.push({
      tag: "BOARD INTRO",
      title: `Welcome to ${def.name}!`,
      body: "Race around the Ring Road, cut through bustling side streets, and collect the most Stars before the final turn.",
      look: endLook.clone().add(new THREE.Vector3(0, 1.4, 0)),
      cameraStyle: "panorama",
      glideSec: 0.95,
      holdSec: 2.35,
    });
    stops.push({
      tag: "HOTSPOT",
      title: fork ? `${fork.label} & City Shortcuts` : "City Shortcuts & Shops",
      body: "Use side-street forks to cut directly across the Ring Road toward shops, Stamp Stands, and the Grand Prize Balloon.",
      hint: "Tip: Grab movement items early so you can take the fastest street straight to the Star!",
      look: forkPos,
      cameraStyle: "hotspot",
      glideSec: 1.2,
      holdSec: 2.5,
      highlightSpace: forkIdx,
      beacon: true,
    });
    stops.push({
      tag: "SECRET HINT",
      title: "Secret Hidden Blocks",
      body: "Blue spaces across the city don't just pay coins—every now and then a secret Hidden Block bursts out above your head!",
      hint: "Secret Hint: Blue spaces can hide free coins, rare items, Coin Dice Blocks, or even a bonus Star!",
      look: bluePos,
      cameraStyle: "secret",
      glideSec: 1.2,
      holdSec: 2.65,
      highlightSpace: blueIdx,
      beacon: true,
    });
  }

  // Always conclude by gracefully showing where the Grand Prize Balloon starts!
  stops.push({
    tag: "STAR SPOT",
    title: "The Grand Prize Balloon",
    body: "Here's where the first Star is waiting! Reach this balloon with 10+ coins to claim Stars before it floats off to a brand-new hotspot.",
    hint: "Tip: Tap the Star distance pill at the top anytime on your turn to peek right back here!",
    look: starPos,
    cameraStyle: "star",
    glideSec: 1.25,
    holdSec: 2.35,
    highlightSpace: starSpaceIndex,
    beacon: true,
  });

  return stops;
}

/**
 * Compute a flattering north-side 3/4 showcase vantage for a stop at `drift`
 * (radians of gentle slow orbit during the hold). Keeps the camera consistently
 * oriented so the player builds an effortless spatial map of the whole board.
 */
function stopCameraPose(
  stop: ShowcaseStop,
  driftRad: number,
  boardRadius: number,
  endPos: THREE.Vector3,
  endLook: THREE.Vector3,
  outPos: THREE.Vector3,
  outFov: { value: number },
): void {
  if (stop.cameraStyle === "panorama") {
    const dx = endPos.x - endLook.x;
    const dz = endPos.z - endLook.z;
    const baseAz = Math.atan2(dx, dz);
    const dist = Math.max(boardRadius * 1.45, Math.min(Math.hypot(dx, dz) * 0.92, boardRadius * 2.0));
    const h = Math.max(boardRadius * 0.68, Math.min((endPos.y - endLook.y) * 0.68, boardRadius * 1.05));
    const az = baseAz - 0.55 + driftRad * 2.6;
    outPos.set(stop.look.x + Math.sin(az) * dist, stop.look.y + h, stop.look.z + Math.cos(az) * dist);
    outFov.value = 46.5;
    return;
  }
  if (stop.cameraStyle === "secret") {
    const dist = 10.6;
    const h = 8.4;
    const az = Math.PI + 0.28 + driftRad;
    outPos.set(stop.look.x + Math.sin(az) * dist, stop.look.y + h, stop.look.z + Math.cos(az) * dist);
    outFov.value = 37.8;
    return;
  }
  if (stop.cameraStyle === "star") {
    const dist = 12.6;
    const h = 10.4;
    const az = Math.PI + 0.16 + driftRad;
    outPos.set(stop.look.x + Math.sin(az) * dist, stop.look.y + h, stop.look.z + Math.cos(az) * dist);
    outFov.value = 39.5;
    return;
  }
  // hotspot
  const dist = 15.8;
  const h = 12.8;
  const az = Math.PI - 0.22 + driftRad;
  outPos.set(stop.look.x + Math.sin(az) * dist, stop.look.y + h, stop.look.z + Math.cos(az) * dist);
  outFov.value = 41.2;
}

export function createBoardShowcaseIntro(opts: {
  def: BoardDef;
  board?: BoardScene;
  scene?: THREE.Scene;
  starSpaceIndex: number;
  startNow: number;
  endPos: THREE.Vector3;
  endLook: THREE.Vector3;
  endFov?: number;
  mountUi?: boolean;
}): BoardShowcaseHandle {
  const { def, board, scene, starSpaceIndex, startNow, endPos, endLook } = opts;
  const endFov = opts.endFov ?? 44.5;
  const mountUi = opts.mountUi ?? typeof document !== "undefined";

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of def.spaces) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.y);
    maxZ = Math.max(maxZ, s.y);
  }
  const boardRadius = Math.max(12, Math.max(maxX - minX, maxZ - minZ) / 2);

  const stops = buildBoardShowcaseStops(def, starSpaceIndex, endLook, board);

  // Subtle 3D golden beacon ring + soft shimmer column to spotlight hotspots & secrets
  let beaconGroup: THREE.Group | null = null;
  let beaconRing: THREE.Mesh | null = null;
  let beaconBeam: THREE.Mesh | null = null;
  if (scene) {
    beaconGroup = new THREE.Group();
    beaconGroup.name = "showcase-beacon";
    beaconGroup.visible = false;
    const ringGeo = new THREE.RingGeometry(1.15, 1.55, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: palette.sun,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    beaconRing = new THREE.Mesh(ringGeo, ringMat);
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.08;

    const beamGeo = new THREE.CylinderGeometry(0.95, 1.3, 5.2, 24, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: "#fff2a6",
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    beaconBeam.position.y = 2.65;

    beaconGroup.add(beaconRing, beaconBeam);
    scene.add(beaconGroup);
  }

  // Sleek editorial showcase card docked cleanly at the bottom
  let cardEl: HTMLDivElement | null = null;
  let tagEl: HTMLDivElement | null = null;
  let dotsEl: HTMLDivElement | null = null;
  let titleEl: HTMLDivElement | null = null;
  let bodyEl: HTMLDivElement | null = null;
  let hintEl: HTMLDivElement | null = null;
  let fillEl: HTMLDivElement | null = null;
  let nextBtn: HTMLButtonElement | null = null;
  let skipBtn: HTMLButtonElement | null = null;
  const dotEls: HTMLDivElement[] = [];

  if (mountUi) {
    injectShowcaseStyles();
    cardEl = document.createElement("div");
    cardEl.className = "ssp-showcase";

    const top = document.createElement("div");
    top.className = "ssp-showcase__top";
    tagEl = document.createElement("div");
    tagEl.className = "ssp-showcase__tag";
    dotsEl = document.createElement("div");
    dotsEl.className = "ssp-showcase__dots";
    for (let i = 0; i < stops.length; i++) {
      const d = document.createElement("div");
      d.className = "ssp-showcase__dot";
      dotsEl.appendChild(d);
      dotEls.push(d);
    }
    top.append(tagEl, dotsEl);

    titleEl = document.createElement("div");
    titleEl.className = "ssp-showcase__title";
    bodyEl = document.createElement("div");
    bodyEl.className = "ssp-showcase__body";
    hintEl = document.createElement("div");
    hintEl.className = "ssp-showcase__hint";

    const foot = document.createElement("div");
    foot.className = "ssp-showcase__foot";
    const bar = document.createElement("div");
    bar.className = "ssp-showcase__bar";
    fillEl = document.createElement("div");
    fillEl.className = "ssp-showcase__bar-fill";
    bar.appendChild(fillEl);

    const btns = document.createElement("div");
    btns.className = "ssp-showcase__btns";
    skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "ssp-showcase__btn ssp-showcase__btn--skip";
    skipBtn.textContent = "SKIP";
    nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "ssp-showcase__btn ssp-showcase__btn--next";
    nextBtn.textContent = "NEXT ›";
    btns.append(skipBtn, nextBtn);

    foot.append(bar, btns);
    cardEl.append(top, titleEl, bodyEl, hintEl, foot);
    document.body.appendChild(cardEl);
  }

  // Camera state
  const curPos = new THREE.Vector3();
  const curLook = new THREE.Vector3();
  let curFov = 46.5;

  const segStartPos = new THREE.Vector3();
  const segStartLook = new THREE.Vector3();
  let segStartFov = 46.5;
  let segStartTime = startNow;
  let segArcLift = 0;

  // Begin slightly wider and higher than Stop 0 so the very first frame glides smoothly in
  const initFovRef = { value: 46.5 };
  stopCameraPose(stops[0], -0.18, boardRadius, endPos, endLook, segStartPos, initFovRef);
  segStartPos.y += 4.5;
  segStartLook.copy(stops[0].look);
  segStartFov = initFovRef.value + 2.0;
  curPos.copy(segStartPos);
  curLook.copy(segStartLook);
  curFov = segStartFov;

  const destPos = new THREE.Vector3();
  const destFovRef = { value: 44.5 };

  let stopIdx = 0;
  let mode: "stops" | "outro" | "done" = "stops";
  const OUTRO_SEC = 0.88;

  const renderCard = (idx: number): void => {
    const s = stops[idx];
    if (!s) return;
    if (s.highlightSpace !== undefined) board?.highlight(s.highlightSpace);
    if (beaconGroup) {
      beaconGroup.visible = Boolean(s.beacon);
      if (s.beacon) {
        beaconGroup.position.set(s.look.x, Math.max(0, s.look.y - 1.15), s.look.z);
      }
    }
    if (!cardEl || !tagEl || !titleEl || !bodyEl || !hintEl || !nextBtn) return;
    tagEl.className = "ssp-showcase__tag";
    if (s.tag === "SECRET HINT") {
      tagEl.classList.add("ssp-showcase__tag--secret");
      tagEl.textContent = "✦ SECRET HINT";
    } else if (s.tag === "BOARD TWIST") {
      tagEl.classList.add("ssp-showcase__tag--twist");
      tagEl.textContent = "⚡ BOARD TWIST";
    } else if (s.tag === "STAR SPOT") {
      tagEl.classList.add("ssp-showcase__tag--star");
      tagEl.textContent = "★ STAR SPOT";
    } else if (s.tag === "HOTSPOT") {
      tagEl.textContent = "📍 HOTSPOT";
    } else {
      tagEl.textContent = "✨ BOARD INTRO";
    }
    titleEl.textContent = s.title;
    bodyEl.textContent = s.body;
    if (s.hint) {
      hintEl.hidden = false;
      hintEl.textContent = s.hint;
    } else {
      hintEl.hidden = true;
    }
    dotEls.forEach((d, i) => d.classList.toggle("ssp-showcase__dot--on", i === idx));
    nextBtn.textContent = idx === stops.length - 1 ? "LET'S GO! ›" : "NEXT ›";

    // Subtle entrance lift when swapping stops
    cardEl.classList.add("ssp-showcase--swap");
    requestAnimationFrame(() => cardEl?.classList.remove("ssp-showcase--swap"));
  };

  const beginSegmentTo = (targetIdx: number, now: number): void => {
    segStartPos.copy(curPos);
    segStartLook.copy(curLook);
    segStartFov = curFov;
    segStartTime = now;

    if (targetIdx >= stops.length) {
      mode = "outro";
      if (beaconGroup) beaconGroup.visible = false;
      if (cardEl) cardEl.style.opacity = "0";
      const dist = segStartPos.distanceTo(endPos);
      segArcLift = Math.min(6.0, Math.max(1.2, dist * 0.14));
      return;
    }

    stopIdx = targetIdx;
    const s = stops[stopIdx];
    stopCameraPose(s, 0, boardRadius, endPos, endLook, destPos, destFovRef);
    const dist = segStartPos.distanceTo(destPos);
    segArcLift = s.cameraStyle === "panorama" ? 1.8 : Math.min(8.8, Math.max(2.2, dist * 0.2));
    renderCard(stopIdx);
    if (targetIdx > 0) audio.sfx.play("whoosh", { volume: 0.35 });
  };

  renderCard(0);

  const onNextClick = (): void => handle.next(performance.now());
  const onSkipClick = (): void => handle.skip(performance.now());
  const onKeyDown = (e: KeyboardEvent): void => {
    if (mode !== "stops") return;
    if (document.querySelector(".ssp-pause-overlay--open")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      handle.skip(performance.now());
    } else if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") {
      e.preventDefault();
      if (!e.repeat) handle.next(performance.now());
    }
  };
  nextBtn?.addEventListener("click", onNextClick);
  skipBtn?.addEventListener("click", onSkipClick);
  if (mountUi && typeof window !== "undefined") {
    window.addEventListener("keydown", onKeyDown);
  }

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    nextBtn?.removeEventListener("click", onNextClick);
    skipBtn?.removeEventListener("click", onSkipClick);
    if (mountUi && typeof window !== "undefined") {
      window.removeEventListener("keydown", onKeyDown);
    }
    cardEl?.remove();
    cardEl = null;
    if (beaconGroup && scene) {
      scene.remove(beaconGroup);
      beaconRing?.geometry.dispose();
      (beaconRing?.material as THREE.Material | undefined)?.dispose();
      beaconBeam?.geometry.dispose();
      (beaconBeam?.material as THREE.Material | undefined)?.dispose();
      beaconGroup = null;
    }
  };

  const handle: BoardShowcaseHandle = {
    stops,
    currentStop: () => stopIdx,
    next(now: number) {
      if (mode !== "stops") return;
      audio.sfx.play("ui.click", { volume: 0.55 });
      beginSegmentTo(stopIdx + 1, now);
    },
    skip(now: number) {
      if (mode !== "stops") return;
      beginSegmentTo(stops.length, now);
    },
    update(now: number) {
      if (mode === "done") return null;
      const elapsed = Math.max(0, (now - segStartTime) / 1000);

      // Gentle pulse on the 3D showcase beacon
      if (beaconGroup && beaconGroup.visible && beaconRing && beaconBeam) {
        const pulse = 1 + Math.sin(now * 0.005) * 0.14;
        beaconRing.scale.setScalar(pulse);
        beaconRing.rotation.z = now * 0.0012;
        (beaconBeam.material as THREE.MeshBasicMaterial).opacity = 0.13 + Math.sin(now * 0.004) * 0.05;
      }

      if (mode === "outro") {
        const u = elapsed / OUTRO_SEC;
        if (u >= 1) {
          mode = "done";
          dispose();
          return null;
        }
        const e = smootherstep(u);
        curPos.lerpVectors(segStartPos, endPos, e);
        curPos.y += Math.sin(Math.PI * e) * segArcLift;
        curLook.lerpVectors(segStartLook, endLook, e);
        curFov = THREE.MathUtils.lerp(segStartFov, endFov, e);
        return { pos: curPos, look: curLook, fov: curFov };
      }

      const s = stops[stopIdx];
      const total = s.glideSec + s.holdSec;
      if (elapsed >= total) {
        beginSegmentTo(stopIdx + 1, now);
        return handle.update(now);
      }

      if (fillEl) {
        fillEl.style.width = `${Math.min(100, (elapsed / total) * 100).toFixed(1)}%`;
      }

      if (elapsed < s.glideSec) {
        const u = smootherstep(elapsed / Math.max(0.001, s.glideSec));
        stopCameraPose(s, 0, boardRadius, endPos, endLook, destPos, destFovRef);
        curPos.lerpVectors(segStartPos, destPos, u);
        curPos.y += Math.sin(Math.PI * u) * segArcLift;
        curLook.lerpVectors(segStartLook, s.look, u);
        const midBreath = Math.sin(Math.PI * u) * (segArcLift > 3 ? 2.4 : 0.7);
        curFov = THREE.MathUtils.lerp(segStartFov, destFovRef.value, u) + midBreath;
      } else {
        // Settled gracefully on the hotspot/secret: slow velvety C1 showcase orbit
        const holdU = Math.min(1, (elapsed - s.glideSec) / Math.max(0.001, s.holdSec));
        const driftRad = (0.5 - 0.5 * Math.cos(holdU * Math.PI)) * 0.24;
        stopCameraPose(s, driftRad, boardRadius, endPos, endLook, curPos, destFovRef);
        curLook.copy(s.look);
        curFov = destFovRef.value;
      }

      return { pos: curPos, look: curLook, fov: curFov };
    },
    dispose,
  };

  return handle;
}
