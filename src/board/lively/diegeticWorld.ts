/**
 * SUPER STAR PARTY — Diegetic Golden Path Breadcrumbs, Landmark Beacons,
 * Comeback Spark Auras, Ambient Wildlife, and Day-Night Routines.
 *
 * Pure presentation layer: zero gameplay `rng.ts` draws, zero per-frame GC,
 * single-call instanced meshes where counts exceed 10.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import { match } from "../../core/game";
import { activeBoard } from "../registry";
import { liveNext, type BoardDef } from "../boardData";
import { successors, type GraphDef } from "../boardGraph";
import type { BoardScene } from "../boardScene";
import { isComebackEligible } from "../../game/toybox";

function liveGraph(def: BoardDef, gateOpen = match.gateOpen): GraphDef {
  return { next: liveNext(def, gateOpen), startIndex: def.startIndex };
}

/* ------------------------------------------------------------------ */
/*  Shortest-path BFS for Golden Path Breadcrumbs & Fork Previews     */
/* ------------------------------------------------------------------ */

/**
 * Returns the sequence of space indices `[from, ..., target]` along the
 * shortest route (inclusive). Returns `[]` if unreachable within `cap`.
 */
export function shortestPath(def: GraphDef, from: number, target: number, cap = 200): number[] {
  if (from === target) return [from];
  const parent = new Map<number, number>();
  parent.set(from, -1);
  let frontier: number[] = [from];
  let steps = 0;

  while (frontier.length > 0 && steps < cap) {
    steps += 1;
    const next: number[] = [];
    for (const s of frontier) {
      for (const nxt of successors(def, s)) {
        if (parent.has(nxt)) continue;
        parent.set(nxt, s);
        if (nxt === target) {
          const out: number[] = [];
          let cur = target;
          while (cur !== -1) {
            out.push(cur);
            cur = parent.get(cur) ?? -1;
          }
          out.reverse();
          return out;
        }
        next.push(nxt);
      }
    }
    frontier = next;
  }
  return [];
}

/**
 * Finds the shortest path using the live gate state, falling back to the
 * flipped gate state if the target sits behind an alternating gate (e.g.
 * Funhouse Row while the Funhouse Cut is open this round).
 */
function pathToTarget(def: BoardDef, from: number, target: number, cap = 200): number[] {
  const live = shortestPath(liveGraph(def, match.gateOpen), from, target, cap);
  if (live.length > 0 || !def.gate) return live;
  return shortestPath(liveGraph(def, !match.gateOpen), from, target, cap);
}

/** Summarise a fork branch (steps to Grand Prize Balloon + nearby POIs within 6 steps). */
export function summarizeForkBranch(branchStart: number, starPos: number): {
  stepsToStar: number | null;
  poiTags: string[];
} {
  const def = activeBoard();
  const graph = liveGraph(def);
  const path = pathToTarget(def, branchStart, starPos);
  const stepsToStar = path.length > 0 ? path.length : null; // includes entering branchStart

  // Walk 5 steps forward along the stay lane from branchStart to spot notable POIs
  const poiSet = new Set<string>();
  let cur = branchStart;
  for (let i = 0; i < 6; i++) {
    const sp = def.spaces[cur];
    if (sp) {
      if (cur === starPos) poiSet.add("Star");
      else if (sp.type === "shop") poiSet.add("Shop");
      else if (sp.type === "stamp") poiSet.add("Stamp");
      else if (sp.type === "grumpus") poiSet.add("Grumpus Risk");
      else if (sp.type === "minigame_balloon") poiSet.add("Balloon");
    }
    const nxt = successors(graph, cur)[0];
    if (nxt === undefined || nxt === cur) break;
    cur = nxt;
  }
  return { stepsToStar, poiTags: [...poiSet].slice(0, 2) };
}

/* ------------------------------------------------------------------ */
/*  3D Diegetic World Handle                                          */
/* ------------------------------------------------------------------ */

export interface DiegeticWorldHandle {
  update(dt: number, lampGlow: number): void;
  dispose(): void;
}

const MAX_CRUMBS = 18;
const BIRD_COUNT = 6;
const FIREFLY_COUNT = 26;

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _nextPos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

export function createDiegeticWorld(scene: THREE.Scene, board: BoardScene): DiegeticWorldHandle {
  const root = new THREE.Group();
  root.name = "ssp-diegetic-world";
  scene.add(root);

  // 1. Golden Path Breadcrumbs (Instanced golden directional chevrons)
  const crumbGeo = new THREE.ConeGeometry(0.28, 0.56, 3);
  crumbGeo.rotateX(Math.PI / 2); // point along +Z
  const crumbMat = new THREE.MeshBasicMaterial({
    color: palette.sun,
    transparent: true,
    opacity: 0.9,
    toneMapped: false,
  });
  const crumbs = new THREE.InstancedMesh(crumbGeo, crumbMat, MAX_CRUMBS);
  crumbs.name = "ssp-golden-breadcrumbs";
  crumbs.frustumCulled = false;
  root.add(crumbs);

  // 2. Grand Prize Landmark Weenie Beacon (translucent rising beam + rotating star halo)
  const beaconGroup = new THREE.Group();
  beaconGroup.name = "ssp-star-beacon";
  const beamGeo = new THREE.CylinderGeometry(0.32, 1.15, 11.5, 16, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: palette.sun,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = 5.9;
  const haloGeo = new THREE.TorusGeometry(1.45, 0.08, 8, 28);
  haloGeo.rotateX(Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: palette.sun,
    transparent: true,
    opacity: 0.58,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 0.28;
  beaconGroup.add(beam, halo);
  root.add(beaconGroup);

  // 3. Comeback Spark Aura ring (placed beneath active player when Comeback Mode sparks!)
  const auraGeo = new THREE.RingGeometry(1.15, 1.52, 24);
  auraGeo.rotateX(-Math.PI / 2);
  const auraMat = new THREE.MeshBasicMaterial({
    color: palette.bubble,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const comebackAura = new THREE.Mesh(auraGeo, auraMat);
  comebackAura.visible = false;
  root.add(comebackAura);

  // 4. Ambient Daytime Wildlife (gliding paper-craft gulls/butterflies on gentle sky orbits)
  const birds: Array<{
    group: THREE.Group;
    wingL: THREE.Mesh;
    wingR: THREE.Mesh;
    radius: number;
    height: number;
    speed: number;
    phase: number;
  }> = [];
  const birdBodyGeo = new THREE.ConeGeometry(0.14, 0.55, 6);
  birdBodyGeo.rotateX(Math.PI / 2);
  const birdWingGeo = new THREE.BoxGeometry(0.46, 0.04, 0.24);
  const birdMat = new THREE.MeshBasicMaterial({ color: palette.cream });
  const birdAccentMat = new THREE.MeshBasicMaterial({ color: palette.sun });

  for (let i = 0; i < BIRD_COUNT; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(birdBodyGeo, i % 2 === 0 ? birdMat : birdAccentMat);
    const wingL = new THREE.Mesh(birdWingGeo, birdMat);
    wingL.position.set(-0.24, 0.02, 0);
    const wingR = new THREE.Mesh(birdWingGeo, birdMat);
    wingR.position.set(0.24, 0.02, 0);
    g.add(body, wingL, wingR);
    root.add(g);
    birds.push({
      group: g,
      wingL,
      wingR,
      radius: 13 + (i % 3) * 4.5,
      height: 11.5 + (i % 4) * 1.4,
      speed: 0.24 + (i % 3) * 0.06,
      phase: (i / BIRD_COUNT) * Math.PI * 2,
    });
  }

  // 5. Dusk & Night Routine Fireflies / Lantern Motes (InstancedMesh, visible as lampGlow rises)
  const flyGeo = new THREE.OctahedronGeometry(0.14, 0);
  const flyMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const fireflies = new THREE.InstancedMesh(flyGeo, flyMat, FIREFLY_COUNT);
  fireflies.name = "ssp-night-fireflies";
  fireflies.frustumCulled = false;
  const flySeeds = Array.from({ length: FIREFLY_COUNT }, (_, i) => ({
    angle: (i / FIREFLY_COUNT) * Math.PI * 2,
    radius: 6 + (i % 5) * 3.4,
    baseY: 1.6 + (i % 4) * 1.15,
    speed: 0.35 + (i % 4) * 0.14,
    phase: i * 1.37,
  }));
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    fireflies.setColorAt(i, _color.setHex(i % 3 === 0 ? 0xffd23f : i % 3 === 1 ? 0x2ee6a8 : 0x3fd6ff));
  }
  if (fireflies.instanceColor) fireflies.instanceColor.needsUpdate = true;
  root.add(fireflies);

  // Cache last computed breadcrumb path so BFS only runs when player/balloon moves
  let cachedKey = "";
  let cachedPath: number[] = [];
  let clock = 0;

  const update = (dt: number, lampGlow: number): void => {
    clock += dt;

    // --- 1. Grand Prize Balloon Landmark Beacon ---
    const starIdx = match.starBalloonPos;
    const starWorld = board.spaceWorldPos(starIdx);
    beaconGroup.position.set(starWorld.x, starWorld.y, starWorld.z);
    halo.rotation.z = clock * 1.1;
    const haloScale = 1 + Math.sin(clock * 3.2) * 0.08;
    halo.scale.set(haloScale, haloScale, 1);
    beamMat.opacity = 0.11 + lampGlow * 0.12 + Math.sin(clock * 2.4) * 0.03;

    // --- 2. Golden Path Breadcrumbs ---
    const pid = match.currentPlayer;
    const activePlayer = match.players[pid];
    const fromSpace = activePlayer?.space ?? 0;
    const def = activeBoard();
    const key = `${def.id}:${fromSpace}:${starIdx}:${match.gateOpen ? 1 : 0}`;
    if (key !== cachedKey) {
      cachedKey = key;
      cachedPath = pathToTarget(def, fromSpace, starIdx, MAX_CRUMBS + 2);
    }

    const showCrumbs = match.phase === "dice" || match.phase === "moving";
    const segCount = showCrumbs ? Math.min(MAX_CRUMBS, Math.max(0, cachedPath.length - 1)) : 0;
    for (let i = 0; i < MAX_CRUMBS; i++) {
      if (i < segCount) {
        const a = board.spaceWorldPos(cachedPath[i]);
        const b = board.spaceWorldPos(cachedPath[i + 1]);
        _pos.copy(a).lerp(b, 0.52);
        const wave = Math.sin(clock * 5.2 - i * 0.65);
        _pos.y = Math.max(a.y, b.y) + 0.55 + wave * 0.12;
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        _euler.set(0, yaw, 0);
        _quat.setFromEuler(_euler);
        const sc = 0.72 + (wave * 0.5 + 0.5) * 0.32;
        _scale.setScalar(sc);
        _mat.compose(_pos, _quat, _scale);
        crumbs.setMatrixAt(i, _mat);
      } else {
        _mat.makeTranslation(0, -1000, 0);
        crumbs.setMatrixAt(i, _mat);
      }
    }
    crumbs.instanceMatrix.needsUpdate = true;

    // --- 3. Comeback Spark Aura ---
    if (activePlayer && isComebackEligible(match.players, pid, match.turn)) {
      const pWorld = board.spaceWorldPos(activePlayer.space);
      comebackAura.visible = true;
      comebackAura.position.set(pWorld.x, pWorld.y + 0.14, pWorld.z);
      const pulse = 1 + Math.sin(clock * 4.5) * 0.12;
      comebackAura.scale.set(pulse, pulse, 1);
      comebackAura.rotation.z = -clock * 1.4;
      auraMat.opacity = 0.5 + Math.sin(clock * 4.5) * 0.2;
    } else {
      comebackAura.visible = false;
    }

    // --- 4. Daytime Ambient Wildlife (gulls glide high, softly tuck away at deep night) ---
    const dayVisibility = Math.max(0.15, 1 - lampGlow * 0.85);
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.group.visible = dayVisibility > 0.22;
      if (!b.group.visible) continue;
      const a = clock * b.speed + b.phase;
      const x = Math.cos(a) * b.radius;
      const z = Math.sin(a * 0.85) * b.radius * 0.75;
      const y = b.height + Math.sin(a * 2.1) * 0.8;
      const nx = Math.cos(a + 0.05) * b.radius;
      const nz = Math.sin((a + 0.05) * 0.85) * b.radius * 0.75;
      b.group.position.set(x, y, z);
      _nextPos.set(nx, y, nz);
      b.group.lookAt(_nextPos);
      const flap = Math.sin(clock * 7.5 + b.phase) * 0.52;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }

    // --- 5. Dusk & Night Routine Fireflies ---
    const nightAlpha = Math.max(0, Math.min(0.95, (lampGlow - 0.18) * 1.25));
    flyMat.opacity = nightAlpha;
    fireflies.visible = nightAlpha > 0.03;
    if (fireflies.visible) {
      for (let i = 0; i < FIREFLY_COUNT; i++) {
        const f = flySeeds[i];
        const a = f.angle + clock * 0.18 * (i % 2 === 0 ? 1 : -1);
        const r = f.radius + Math.sin(clock * f.speed + f.phase) * 1.2;
        _pos.set(
          Math.cos(a) * r,
          f.baseY + Math.sin(clock * (f.speed * 1.6) + f.phase) * 0.65,
          Math.sin(a) * r,
        );
        const twinkle = 0.55 + Math.sin(clock * 4.2 + f.phase) * 0.45;
        _quat.identity();
        _scale.setScalar(twinkle);
        _mat.compose(_pos, _quat, _scale);
        fireflies.setMatrixAt(i, _mat);
      }
      fireflies.instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = (): void => {
    root.removeFromParent();
    crumbGeo.dispose();
    crumbMat.dispose();
    beamGeo.dispose();
    beamMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    auraGeo.dispose();
    auraMat.dispose();
    birdBodyGeo.dispose();
    birdWingGeo.dispose();
    birdMat.dispose();
    birdAccentMat.dispose();
    flyGeo.dispose();
    flyMat.dispose();
  };

  return { update, dispose };
}
