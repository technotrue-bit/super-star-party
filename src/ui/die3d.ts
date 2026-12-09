/**
 * SUPER STAR PARTY — the 3D pipped dice (simultaneous multi-dice throw).
 *
 * Renders up to 6 real toon-shaded cubes with canvas-2D pips (red body + white
 * pips + ink outline) that float together in a camera-aligned formation above
 * the active player, throw out at the same time along fanning arcs, tumble on
 * independent axes, and slam-land simultaneously on their rolled faces.
 *
 * Hard contracts:
 *  - FACE authority: the turn loop calls setFace(faces); the dice NEVER roll
 *    their own faces. Every face comes from gameplay `rng` via rollPressed ->
 *    setFace, so the landed faces always match `match.lastDice`.
 *  - Determinism: cosmetic animation jitter (spin axis/speed, drift, apex)
 *    draws from a PRIVATE mulberry32 stream. Zero gameplay `rng` draws.
 *  - Timing: the tumble lasts exactly `settings.diceSuspense` (same game-time
 *    dt the turn loop uses for `diceT`), so setFace arrives right as all dice
 *    finish their simultaneous arc.
 *
 * True die pip layout (opposite faces sum to 7):
 *   top=+Y=1  bottom=-Y=6 | front=+Z=2  back=-Z=5 | right=+X=3  left=-X=4
 */
import * as THREE from "three";
import { match } from "../core/game";
import { mulberry32, ease } from "../core/rng";
import { palette } from "@ssp/shared/palette";
import { settings } from "../config/settings";
import { buildKit } from "../board/boardTextures";
import { outline } from "../board/boardScenery";
import type { BoardScene } from "../board/boardScene";
import type { DiceView } from "../game/turnLoop";
import { PLAYER_OFFSETS } from "../game/turnLoop";
import { getProfile, type DiceSkinId } from "../game/profile";

/* ---------------- geometry / timing ---------------- */

const MAX_DICE = 6;
const DIE = 2.0; // base world units — scaled per formation for clean multi-dice framing
const APEAK = 3.1; // energetic upward arc that stays comfortably below the top HUD
const DRIFT = 0.42; // outward fan amplitude at arc apex
const HOVER_HEIGHT = 4.1; // height above the player's current floor (works on Mall F2 & Cruise!)
const LAND_FWD_OFFSET = 1.35; // park slightly forward toward open view / camera side of roller
const TUMBLE_DUR = settings.diceSuspense; // 1.1s — matches the suspense countdown
const LAND_DUR = 0.28; // squash + settle onto the board
const OUTLINE_SCALE = 1.06;
const PIP_TEX = 128;

// BoxGeometry group order is [+X, -X, +Y, -Y, +Z, -Z]; map each to its face value.
// (+X=right=3, -X=left=4, +Y=top=1, -Y=bottom=6, +Z=front=2, -Z=back=5)
const GROUP_FACE: ReadonlyArray<number> = [3, 4, 1, 6, 2, 5];

/* ---------------- face -> orientation ---------------- */

// Rotations that bring each face value to TOP (+Y). Single-axis, unambiguous.
const FACE_QUAT: THREE.Quaternion[] = (() => {
  const out: THREE.Quaternion[] = [];
  const axis = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
  out[1] = new THREE.Quaternion(); // identity: top already up
  out[2] = new THREE.Quaternion().setFromAxisAngle(axis(1, 0, 0), -Math.PI / 2); // +Z front -> top
  out[3] = new THREE.Quaternion().setFromAxisAngle(axis(0, 0, 1), Math.PI / 2); // +X right -> top
  out[4] = new THREE.Quaternion().setFromAxisAngle(axis(0, 0, 1), -Math.PI / 2); // -X left -> top
  out[5] = new THREE.Quaternion().setFromAxisAngle(axis(1, 0, 0), Math.PI / 2); // -Z back -> top
  out[6] = new THREE.Quaternion().setFromAxisAngle(axis(1, 0, 0), Math.PI); // -Y bottom -> top
  return out;
})();

/* ---------------- formation layouts ---------------- */

interface FormationLayout {
  scale: number;
  /** Offsets in camera-aligned [right, depth, hoverHeightDelta] world units. */
  slots: ReadonlyArray<readonly [number, number, number]>;
}

const FORMATIONS: Record<number, FormationLayout> = {
  1: {
    scale: 0.9,
    slots: [[0, 0, 0]],
  },
  2: {
    scale: 0.64,
    slots: [
      [-1.15, 0, 0],
      [1.15, 0, 0],
    ],
  },
  3: {
    scale: 0.56,
    slots: [
      [-1.78, 0.14, -0.12],
      [0, -0.14, 0.24],
      [1.78, 0.14, -0.12],
    ],
  },
  4: {
    scale: 0.52,
    slots: [
      [-1.05, -0.82, 0.18],
      [1.05, -0.82, 0.18],
      [-1.05, 0.82, -0.1],
      [1.05, 0.82, -0.1],
    ],
  },
  5: {
    scale: 0.48,
    slots: [
      [-1.68, -0.86, 0.22],
      [0, -0.86, 0.32],
      [1.68, -0.86, 0.22],
      [-0.92, 0.86, -0.12],
      [0.92, 0.86, -0.12],
    ],
  },
  6: {
    scale: 0.46,
    slots: [
      [-1.62, -0.86, 0.22],
      [0, -0.86, 0.3],
      [1.62, -0.86, 0.22],
      [-1.62, 0.86, -0.12],
      [0, 0.86, -0.12],
      [1.62, 0.86, -0.12],
    ],
  },
};

function clampCount(count?: number): number {
  if (typeof count !== "number" || !Number.isFinite(count)) return 3;
  return Math.max(1, Math.min(MAX_DICE, Math.round(count)));
}

/* ---------------- pip canvases ---------------- */

const PIP_POS: Record<number, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [[0.22, 0.22], [0.78, 0.78]],
  3: [[0.22, 0.22], [0.5, 0.5], [0.78, 0.78]],
  4: [[0.22, 0.22], [0.78, 0.22], [0.22, 0.78], [0.78, 0.78]],
  5: [[0.22, 0.22], [0.78, 0.22], [0.22, 0.78], [0.78, 0.78], [0.5, 0.5]],
  6: [[0.22, 0.18], [0.22, 0.5], [0.22, 0.82], [0.78, 0.18], [0.78, 0.5], [0.78, 0.82]],
};

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

interface DiceSkinStyle {
  body: string;
  pip: string;
  stroke: string;
  trim?: string;
  speckle?: string;
}

const DICE_SKIN_STYLES: Record<DiceSkinId, DiceSkinStyle> = {
  dice_classic: { body: palette.lava, pip: palette.white, stroke: palette.ink },
  dice_mint: { body: palette.mint, pip: palette.cream, stroke: palette.ink, trim: palette.bubble },
  dice_candy: { body: palette.candy, pip: palette.sun, stroke: palette.ink, trim: palette.cream },
  dice_gold: { body: palette.sun, pip: palette.ink, stroke: palette.sunDeep, trim: palette.cream },
  dice_galaxy: { body: palette.berry, pip: palette.bubble, stroke: palette.ink, speckle: palette.sun },
  dice_midnight: { body: palette.ink, pip: palette.sun, stroke: palette.berry, trim: palette.sun },
};

/** Procedural die face texture supporting unlockable Dice Skins. */
export function createDiceFaceTexture(face: number, skinId: DiceSkinId = "dice_classic"): THREE.CanvasTexture {
  const style = DICE_SKIN_STYLES[skinId] ?? DICE_SKIN_STYLES.dice_classic;
  const [c, ctx] = makeCanvas(PIP_TEX, PIP_TEX);
  ctx.fillStyle = style.body;
  ctx.fillRect(0, 0, PIP_TEX, PIP_TEX);
  if (style.trim) {
    ctx.strokeStyle = style.trim;
    ctx.lineWidth = PIP_TEX * 0.05;
    ctx.strokeRect(PIP_TEX * 0.045, PIP_TEX * 0.045, PIP_TEX * 0.91, PIP_TEX * 0.91);
  }
  if (style.speckle) {
    ctx.fillStyle = style.speckle;
    const stars = [
      [0.14, 0.5],
      [0.86, 0.48],
      [0.5, 0.12],
      [0.5, 0.88],
    ];
    for (const [sx, sy] of stars) {
      ctx.beginPath();
      ctx.arc(sx * PIP_TEX, sy * PIP_TEX, PIP_TEX * 0.025, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const r = PIP_TEX * 0.155;
  ctx.fillStyle = style.pip;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = PIP_TEX * 0.02;
  ctx.textRendering = "optimizeSpeed";
  for (const [u, v] of PIP_POS[face] ?? PIP_POS[1]) {
    ctx.beginPath();
    ctx.arc(u * PIP_TEX, v * PIP_TEX, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  return toTexture(c);
}

function writeRandomAxis(out: THREE.Vector3, r: () => number): THREE.Vector3 {
  const u1 = r();
  const u2 = r();
  const cosA = 2 * u1 - 1;
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const p = 2 * Math.PI * u2;
  return out.set(sinA * Math.cos(p), sinA * Math.sin(p), cosA);
}

/* ---------------- module-scope scratch math (zero GC in render loop) ---------------- */

const _UP = new THREE.Vector3(0, 1, 0);
const _spinQ = new THREE.Quaternion();
const _camDir = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _basePos = new THREE.Vector3();
const _horizPos = new THREE.Vector3();

/* ---------------- 3D multi-dice ---------------- */

export interface Die3DHandle extends DiceView {
  /** Advance the roll animation. Called by the board screen's update(dt). */
  update(dt: number): void;
  dispose(): void;
  /** Trigger a full-screen colour flash rendered via the WebGL canvas. */
  flash(color: string): void;
  /** Swap the cosmetic dice skin live (procedural CanvasTextures). */
  setSkin(skinId: DiceSkinId): void;
}

interface DieSlot {
  group: THREE.Group;
  hoverPos: THREE.Vector3;
  startPos: THREE.Vector3;
  landPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  spinAxis: THREE.Vector3;
  spinSpeed: number;
  driftX: number;
  driftZ: number;
  apexExtra: number;
  phaseOffset: number;
}

export function createDie3d(scene: THREE.Scene, camera: THREE.Camera, board: BoardScene): Die3DHandle {
  const kit = buildKit();
  const geo = new THREE.BoxGeometry(DIE, DIE, DIE);
  let activeSkin: DiceSkinId = getProfile().equipped.diceSkinId;
  const mats = GROUP_FACE.map((f) => {
    // MeshBasicMaterial keeps body + pips razor-sharp at every angle and viewport width.
    return new THREE.MeshBasicMaterial({
      color: palette.white,
      map: createDiceFaceTexture(f, activeSkin),
      toneMapped: false,
      side: THREE.FrontSide,
    });
  });

  const setSkin = (skinId: DiceSkinId): void => {
    if (skinId === activeSkin) return;
    activeSkin = skinId;
    GROUP_FACE.forEach((f, idx) => {
      const mat = mats[idx];
      if (!mat) return;
      const old = mat.map;
      mat.map = createDiceFaceTexture(f, skinId);
      mat.needsUpdate = true;
      old?.dispose();
    });
  };

  const root = new THREE.Group();
  root.name = "ssp-dice-group";
  root.visible = false;
  scene.add(root);

  const slots: DieSlot[] = [];
  for (let i = 0; i < MAX_DICE; i++) {
    const body = new THREE.Mesh(geo, mats);
    body.castShadow = true;
    body.receiveShadow = false;
    body.name = i === 0 ? "ssp-die" : `ssp-die-${i}`;
    const shell = outline(body, OUTLINE_SCALE);
    const group = new THREE.Group();
    group.add(body, shell);
    group.visible = false;
    root.add(group);
    slots.push({
      group,
      hoverPos: new THREE.Vector3(),
      startPos: new THREE.Vector3(),
      landPos: new THREE.Vector3(),
      targetQuat: new THREE.Quaternion(),
      spinAxis: new THREE.Vector3(1, 0, 0),
      spinSpeed: 8,
      driftX: 0,
      driftZ: 0,
      apexExtra: 0,
      phaseOffset: i * 1.05,
    });
  }
  (globalThis as unknown as { __DIE?: THREE.Group }).__DIE = root;

  // Full-screen red flash rendered via WebGL canvas for red-space sting visibility.
  const FLASH_DUR = 0.42;
  const FLASH_DIST = 20;
  let flashActive = false;
  let flashStartReal = 0;
  let flashBaseOpacity = 0;
  const flashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.lava),
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const flashGeo = new THREE.PlaneGeometry(1, 1);
  const flashMesh = new THREE.Mesh(flashGeo, flashMat);
  flashMesh.frustumCulled = false;
  flashMesh.renderOrder = 1000;
  scene.add(flashMesh);
  (globalThis as unknown as { __FLASH?: THREE.Mesh }).__FLASH = flashMesh;

  let state: "hidden" | "tumbling" | "landing" | "resting" | "hovering" = "hidden";
  let timer = 0;
  let activeCount = 3;
  let activeScale = FORMATIONS[3].scale;
  let hoverPid = -1;

  // Private animation rng — never touches gameplay `rng`.
  const animRng = mulberry32(0xd1ce);

  const computeCamBasis = (): void => {
    if (camera) {
      camera.getWorldDirection(_camDir);
      _camFwd.set(_camDir.x, 0, _camDir.z);
    } else {
      _camFwd.set(0, 0, -1);
    }
    if (_camFwd.lengthSq() < 1e-6) _camFwd.set(0, 0, -1);
    else _camFwd.normalize();
    _camRight.crossVectors(_camFwd, _UP);
    if (_camRight.lengthSq() < 1e-6) _camRight.set(1, 0, 0);
    else _camRight.normalize();
  };

  const playerWorldAnchor = (pid: number, out: THREE.Vector3): THREE.Vector3 => {
    const player = match.players[pid];
    const space = player?.space ?? 0;
    const sp = board.spaceWorldPos(space);
    const off = PLAYER_OFFSETS[pid] ?? [0, 0];
    return out.set(sp.x + off[0], sp.y, sp.z + off[1]);
  };

  const applyActiveSlots = (count: number): FormationLayout => {
    activeCount = clampCount(count);
    const layout = FORMATIONS[activeCount] ?? FORMATIONS[3];
    activeScale = layout.scale;
    for (let i = 0; i < MAX_DICE; i++) {
      const slot = slots[i];
      const on = i < activeCount;
      slot.group.visible = on;
      if (!on) slot.group.position.set(0, -1000, 0);
    }
    return layout;
  };

  const update = (dt: number): void => {
    (globalThis as unknown as { __DIE_STATE?: string }).__DIE_STATE = state;
    (globalThis as unknown as { __DIE?: THREE.Group }).__DIE = root;

    // --- Full-screen flash ---
    if (camera && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const cam = camera as THREE.PerspectiveCamera;
      camera.getWorldDirection(_camDir);
      flashMesh.position.copy(camera.position).add(_camDir.multiplyScalar(FLASH_DIST));
      flashMesh.quaternion.copy(camera.quaternion);
      const fovRad = (cam.fov * Math.PI) / 180;
      const h = 2 * FLASH_DIST * Math.tan(fovRad / 2);
      const w = h * (cam.aspect || 1);
      flashMesh.scale.set(w, h, 1);
      if (flashActive) {
        const elapsed = (performance.now() - flashStartReal) / 1000;
        const t = Math.min(1, elapsed / FLASH_DUR);
        flashMat.opacity = flashBaseOpacity * (1 - t);
        if (elapsed >= FLASH_DUR) {
          flashActive = false;
          flashMat.opacity = 0;
        }
      }
    }

    if (state === "hidden") return;

    if (state === "hovering") {
      timer += dt;
      for (let i = 0; i < activeCount; i++) {
        const s = slots[i];
        const phase = timer + s.phaseOffset;
        s.group.rotation.y = timer * 1.85 + i * 0.65;
        s.group.rotation.x = Math.sin(phase * 1.5) * 0.14;
        s.group.rotation.z = Math.cos(phase * 1.2) * 0.08;
        s.group.position.set(
          s.hoverPos.x,
          s.hoverPos.y + Math.sin(phase * 2.6) * 0.2,
          s.hoverPos.z,
        );
      }
      return;
    }

    if (state === "tumbling") {
      timer += dt;
      const p = Math.min(1, timer / TUMBLE_DUR);
      const arc = 4 * p * (1 - p); // parabola: 0 -> 1 (apex) -> 0
      const moveT = Math.min(1, p * 1.05);
      const driftSin = Math.sin(p * Math.PI) * DRIFT;

      for (let i = 0; i < activeCount; i++) {
        const s = slots[i];
        _horizPos.copy(s.startPos).lerp(s.landPos, moveT);
        s.group.position.x = _horizPos.x + s.driftX * driftSin;
        s.group.position.z = _horizPos.z + s.driftZ * driftSin;
        const baseY = THREE.MathUtils.lerp(s.startPos.y, s.landPos.y, moveT);
        s.group.position.y = baseY + arc * (APEAK + s.apexExtra);

        _spinQ.setFromAxisAngle(s.spinAxis, s.spinSpeed * dt);
        s.group.quaternion.multiply(_spinQ);
      }
      return;
    }

    if (state === "landing") {
      timer += dt;
      const u = Math.min(1, timer / LAND_DUR);
      const k = ease.outBack(u);
      const sy = activeScale * (0.58 + 0.42 * k);
      const sx = activeScale * (1.16 - 0.18 * k);
      for (let i = 0; i < activeCount; i++) {
        const s = slots[i];
        s.group.quaternion.slerp(s.targetQuat, k);
        s.group.position.x = THREE.MathUtils.lerp(s.group.position.x, s.landPos.x, 0.55);
        s.group.position.y = THREE.MathUtils.lerp(s.group.position.y, s.landPos.y, 0.65);
        s.group.position.z = THREE.MathUtils.lerp(s.group.position.z, s.landPos.z, 0.55);
        s.group.scale.set(sx, sy, sx);
      }
      if (u >= 1) {
        state = "resting";
        timer = 0;
        for (let i = 0; i < activeCount; i++) {
          slots[i].group.position.copy(slots[i].landPos);
          slots[i].group.quaternion.copy(slots[i].targetQuat);
          slots[i].group.scale.setScalar(activeScale);
        }
      }
      return;
    }

    if (state === "resting") {
      timer += dt;
      // Gentle upright yaw while keeping every die's settled top face clearly readable
      _spinQ.setFromAxisAngle(_UP, 0.22 * dt);
      for (let i = 0; i < activeCount; i++) {
        slots[i].group.quaternion.premultiply(_spinQ);
      }
    }
  };

  const show = (): void => {
    state = "hidden";
    root.visible = true;
  };

  const hide = (): void => {
    if ((globalThis as unknown as { __SSP_HOLD_DIE?: boolean }).__SSP_HOLD_DIE) return;
    state = "hidden";
    hoverPid = -1;
    root.visible = false;
    for (let i = 0; i < MAX_DICE; i++) {
      slots[i].group.visible = false;
      slots[i].group.position.set(0, -1000, 0);
    }
  };

  const hover = (pid: number, count?: number): void => {
    const nextCount = count !== undefined ? clampCount(count) : activeCount;
    const layout = applyActiveSlots(nextCount);
    state = "hovering";
    timer = 0;
    hoverPid = pid;
    computeCamBasis();
    playerWorldAnchor(pid, _basePos);

    const baseHoverY = _basePos.y + HOVER_HEIGHT;
    for (let i = 0; i < activeCount; i++) {
      const s = slots[i];
      const [rx, dz, dy] = layout.slots[i];
      s.hoverPos.set(
        _basePos.x + _camRight.x * rx + _camFwd.x * (dz * 0.45),
        baseHoverY + dy,
        _basePos.z + _camRight.z * rx + _camFwd.z * (dz * 0.45),
      );
      s.group.position.copy(s.hoverPos);
      s.group.quaternion.identity();
      s.group.scale.setScalar(activeScale);
    }
    root.visible = true;
  };

  const tumble = (count?: number): void => {
    const pid = match.currentPlayer;
    const nextCount = count !== undefined ? clampCount(count) : activeCount;
    const wasHoveringSame = state === "hovering" && hoverPid === pid && nextCount === activeCount;
    const layout = applyActiveSlots(nextCount);

    computeCamBasis();
    playerWorldAnchor(pid, _basePos);

    const groundY = _basePos.y + (DIE * activeScale) / 2 + 0.12;
    const spreadMult = activeCount <= 3 ? 1.06 : 1.05;

    for (let i = 0; i < activeCount; i++) {
      const s = slots[i];
      const [rx, dz, dy] = layout.slots[i];
      // Fan landing positions cleanly in front of the player (compact enough to clear nearby board props)
      const landR = rx * spreadMult;
      const landD = -LAND_FWD_OFFSET + dz * 1.05;
      s.landPos.set(
        _basePos.x + _camRight.x * landR + _camFwd.x * landD,
        groundY,
        _basePos.z + _camRight.z * landR + _camFwd.z * landD,
      );

      if (wasHoveringSame) {
        // Launch seamlessly from the current hovering position with an energetic upward throw pop
        s.startPos.copy(s.group.position);
        s.startPos.y += 0.45;
      } else {
        s.startPos.set(
          _basePos.x + _camRight.x * rx,
          _basePos.y + HOVER_HEIGHT + dy + 0.45,
          _basePos.z + _camRight.z * rx,
        );
      }
      s.group.position.copy(s.startPos);
      s.group.scale.setScalar(activeScale);
      s.group.quaternion.identity();
      writeRandomAxis(s.spinAxis, animRng);
      s.spinSpeed = 7.5 + animRng() * 3.5;
      // Fan outward along each die's slot direction so dice separate cleanly mid-air with zero collisions
      const fanR = rx === 0 ? (animRng() - 0.5) * 0.25 : Math.sign(rx) * (0.85 + animRng() * 0.35);
      const fanF = -0.35 + (animRng() - 0.5) * 0.25;
      s.driftX = _camRight.x * fanR + _camFwd.x * fanF;
      s.driftZ = _camRight.z * fanR + _camFwd.z * fanF;
      s.apexExtra = (animRng() - 0.3) * 0.85;
    }

    state = "tumbling";
    timer = 0;
    hoverPid = -1;
    root.visible = true;
  };

  const setFace = (faceOrFaces: number | readonly number[]): void => {
    const faces = Array.isArray(faceOrFaces) ? faceOrFaces : [faceOrFaces];
    if (faces.length > 1 && faces.length !== activeCount) {
      applyActiveSlots(faces.length);
    }
    for (let i = 0; i < activeCount; i++) {
      const raw = faces[i] ?? faces[0] ?? 1;
      const n = Math.max(1, Math.min(6, Math.round(raw)));
      slots[i].targetQuat.copy(FACE_QUAT[n] ?? FACE_QUAT[1]);
    }
    state = "landing";
    timer = 0;
    hoverPid = -1;
  };

  const flash = (color: string): void => {
    const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) {
      flashMat.color.setHex(0xff5a3c);
      flashBaseOpacity = 0.55;
    } else {
      flashMat.color.setRGB(
        parseInt(m[1], 10) / 255,
        parseInt(m[2], 10) / 255,
        parseInt(m[3], 10) / 255,
      );
      const a = m[4] ? parseFloat(m[4]) : 1;
      flashBaseOpacity = a * 1.6;
    }
    flashMat.opacity = flashBaseOpacity;
    flashStartReal = performance.now();
    flashActive = true;
  };

  return {
    show,
    hide,
    tumble,
    setFace,
    hover,
    flash,
    setSkin,
    update,
    dispose: () => {
      state = "hidden";
      const disposedGeo = new Set<THREE.BufferGeometry>();
      const disposedMat = new Set<THREE.Material>();
      const disposedTex = new Set<THREE.Texture>();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry && !disposedGeo.has(m.geometry)) {
          disposedGeo.add(m.geometry);
          m.geometry.dispose();
        }
        const disposeOneMat = (mm: THREE.Material) => {
          if (disposedMat.has(mm)) return;
          disposedMat.add(mm);
          const tex = (mm as unknown as { map?: THREE.Texture }).map;
          if (tex && !disposedTex.has(tex)) {
            disposedTex.add(tex);
            tex.dispose();
          }
          mm.dispose();
        };
        if (Array.isArray(m.material)) {
          for (const mm of m.material) disposeOneMat(mm);
        } else if (m.material) {
          disposeOneMat(m.material);
        }
      });
      flashMat.dispose();
      flashGeo.dispose();
      flashMesh.removeFromParent();
      root.removeFromParent();
      kit.dispose();
    },
  };
}
