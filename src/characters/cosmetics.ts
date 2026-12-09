/**
 * SUPER STAR PARTY — Procedural 3D Character Hats & Pooled Hop Trails.
 *
 * Every hat is a composite 3-8 part cel-shaded THREE.Group with chunky ink
 * outlines matching `characters/models.ts`. Hop trails use one pre-allocated
 * InstancedMesh (zero per-frame allocations, 1 draw call). Purely cosmetic:
 * never touches gameplay `rng.ts`.
 */
import * as THREE from "three";
import { palette } from "../config/palette";
import { celGradient } from "./cel";
import type { HatId, TrailId } from "../game/profile";

const HAT_OUTLINE_SCALE = 1.07;

/** Tuned crown Y height per character rig so every hero wears hats flush. */
const HEAD_Y_BY_KIND: Record<string, number> = {
  pip: 1.56,
  bounce: 1.72,
  glimmer: 1.62,
  tusk: 1.66,
  mallow: 1.64,
  rumble: 1.68,
  jack: 1.66,
  wisp: 1.62,
  rattle: 1.64,
  pops: 1.76,
};

function toonMat(color: string): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ gradientMap: celGradient, color });
}

function addPart(
  root: THREE.Group,
  inkMat: THREE.Material,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  root.add(m);

  const outlineGeo = geo.clone();
  outlineGeo.scale(HAT_OUTLINE_SCALE, HAT_OUTLINE_SCALE, HAT_OUTLINE_SCALE);
  const shell = new THREE.Mesh(outlineGeo, inkMat);
  shell.position.copy(m.position);
  shell.rotation.copy(m.rotation);
  shell.scale.copy(m.scale);
  root.add(shell);
  return m;
}

export function buildHatMesh(hatId: HatId, characterKey: string, crownY?: number): THREE.Group | null {
  if (hatId === "hat_none") return null;

  const group = new THREE.Group();
  group.name = `ssp-hat-${hatId}`;
  const headY = crownY ?? HEAD_Y_BY_KIND[characterKey] ?? 1.12;
  group.position.set(0, headY, 0);

  const inkMat = new THREE.MeshBasicMaterial({ color: palette.ink, side: THREE.BackSide });

  if (hatId === "hat_party_cone") {
    const pink = toonMat(palette.candy);
    const gold = toonMat(palette.sun);
    const cream = toonMat(palette.cream);
    addPart(group, inkMat, new THREE.ConeGeometry(0.28, 0.62, 12), pink, [0, 0.3, 0]);
    addPart(group, inkMat, new THREE.TorusGeometry(0.27, 0.055, 8, 16), cream, [0, 0.03, 0], [Math.PI / 2, 0, 0]);
    addPart(group, inkMat, new THREE.TorusGeometry(0.18, 0.03, 6, 14), gold, [0, 0.24, 0], [Math.PI / 2, 0, 0]);
    addPart(group, inkMat, new THREE.SphereGeometry(0.1, 10, 8), gold, [0, 0.64, 0]);
    group.rotation.z = -0.14;
  } else if (hatId === "hat_visor") {
    const cyan = toonMat(palette.bubble);
    const cream = toonMat(palette.cream);
    const sun = toonMat(palette.sun);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.36, 0.38, 0.14, 16, 1, false), cyan, [0, 0.04, 0]);
    addPart(group, inkMat, new THREE.BoxGeometry(0.62, 0.05, 0.36), cream, [0, 0.01, 0.3], [0.16, 0, 0]);
    addPart(group, inkMat, new THREE.BoxGeometry(0.42, 0.06, 0.08), sun, [0, 0.08, 0.36]);
  } else if (hatId === "hat_beret") {
    const berry = toonMat(palette.berry);
    const mint = toonMat(palette.mint);
    const cream = toonMat(palette.cream);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.31, 0.33, 0.09, 14), cream, [0, 0.04, 0]);
    addPart(group, inkMat, new THREE.SphereGeometry(0.42, 14, 10), berry, [0.05, 0.2, -0.02], [0, 0, -0.18], [1.05, 0.48, 1.0]);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.03, 0.04, 0.14, 8), mint, [0.08, 0.42, -0.02], [0, 0, -0.22]);
  } else if (hatId === "hat_captain") {
    const white = toonMat(palette.white);
    const navy = toonMat(palette.hullNavy);
    const gold = toonMat(palette.sun);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.33, 0.34, 0.13, 14), navy, [0, 0.06, 0]);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.42, 0.34, 0.19, 16), white, [0, 0.21, -0.02], [-0.08, 0, 0]);
    addPart(group, inkMat, new THREE.BoxGeometry(0.46, 0.045, 0.28), navy, [0, 0.02, 0.32], [0.2, 0, 0]);
    addPart(group, inkMat, new THREE.OctahedronGeometry(0.085, 0), gold, [0, 0.18, 0.35]);
  } else if (hatId === "hat_tophat") {
    const dark = toonMat(palette.ink);
    const ribbon = toonMat(palette.candy);
    const buckle = toonMat(palette.sun);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.46, 0.46, 0.06, 16), dark, [0, 0.03, 0]);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.34, 0.29, 0.52, 16), dark, [0, 0.31, 0]);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.315, 0.305, 0.12, 16), ribbon, [0, 0.12, 0]);
    addPart(group, inkMat, new THREE.BoxGeometry(0.14, 0.12, 0.06), buckle, [0, 0.12, 0.31]);
  } else if (hatId === "hat_crown") {
    const gold = toonMat(palette.sun);
    const ruby = toonMat(palette.lava);
    const gemCyan = toonMat(palette.bubble);
    const cushion = toonMat(palette.candy);
    addPart(group, inkMat, new THREE.CylinderGeometry(0.34, 0.3, 0.18, 16), gold, [0, 0.09, 0]);
    addPart(group, inkMat, new THREE.SphereGeometry(0.24, 12, 8), cushion, [0, 0.17, 0], undefined, [1, 0.65, 1]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const sx = Math.sin(a) * 0.29;
      const sz = Math.cos(a) * 0.29;
      addPart(group, inkMat, new THREE.ConeGeometry(0.09, 0.24, 6), gold, [sx, 0.28, sz]);
      addPart(
        group,
        inkMat,
        new THREE.OctahedronGeometry(0.05, 0),
        i % 2 === 0 ? ruby : gemCyan,
        [Math.sin(a) * 0.34, 0.11, Math.cos(a) * 0.34],
      );
    }
  }

  return group;
}

export function disposeHatMesh(hat: THREE.Group | null): void {
  if (!hat) return;
  const mats = new Set<THREE.Material>();
  hat.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
    else if (m.material) mats.add(m.material);
  });
  mats.forEach((m) => m.dispose());
}

/* ------------------------------------------------------------------ */
/*  Pooled Instanced Hop Trails (1 draw call, zero per-frame GC)      */
/* ------------------------------------------------------------------ */

const TRAIL_PALETTES: Record<Exclude<TrailId, "trail_none">, readonly number[]> = {
  trail_gold: [0xffd23f, 0xf5a623, 0xfff6e5],
  trail_mint: [0x2ee6a8, 0x3fd6ff, 0xffffff],
  trail_candy: [0xff4f9a, 0xfff6e5, 0xffd23f],
  trail_rainbow: [0xff5a3c, 0xffd23f, 0x2ee6a8, 0x3fd6ff, 0x7b3ff2, 0xff4f9a],
  trail_starlight: [0x7b3ff2, 0xffd23f, 0x3fd6ff],
};

interface TrailParticle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  spin: number;
}

export interface HopTrailHandle {
  emit(worldPos: THREE.Vector3, trailId: TrailId, burstCount?: number): void;
  update(dt: number): void;
  dispose(): void;
}

const MAX_TRAIL = 64;
const _tMat = new THREE.Matrix4();
const _tQuat = new THREE.Quaternion();
const _tEuler = new THREE.Euler();
const _tScale = new THREE.Vector3();
const _tColor = new THREE.Color();

export function createHopTrailSystem(scene: THREE.Scene): HopTrailHandle {
  const geo = new THREE.OctahedronGeometry(0.18, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_TRAIL);
  mesh.name = "ssp-hop-trails";
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const pool: TrailParticle[] = [];
  for (let i = 0; i < MAX_TRAIL; i++) {
    pool.push({
      active: false,
      life: 0,
      maxLife: 0.6,
      pos: new THREE.Vector3(0, -1000, 0),
      vel: new THREE.Vector3(),
      scale: 0,
      spin: 0,
    });
    _tMat.makeTranslation(0, -1000, 0);
    mesh.setMatrixAt(i, _tMat);
    mesh.setColorAt(i, _tColor.setHex(0xffd23f));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  let cursor = 0;
  let colorTick = 0;

  const emit = (worldPos: THREE.Vector3, trailId: TrailId, burstCount = 5): void => {
    if (trailId === "trail_none") return;
    const colors = TRAIL_PALETTES[trailId] ?? TRAIL_PALETTES.trail_gold;
    for (let k = 0; k < burstCount; k++) {
      const idx = cursor;
      cursor = (cursor + 1) % MAX_TRAIL;
      const p = pool[idx];
      const angle = ((colorTick + k * 2.39996) % (Math.PI * 2));
      const spread = 0.25 + ((k % 3) * 0.18);
      p.active = true;
      p.life = 0;
      p.maxLife = 0.5 + (k % 3) * 0.12;
      p.pos.set(
        worldPos.x + Math.cos(angle) * spread,
        worldPos.y + 0.35 + (k % 2) * 0.2,
        worldPos.z + Math.sin(angle) * spread,
      );
      p.vel.set(Math.cos(angle) * 0.7, 1.3 + (k % 3) * 0.35, Math.sin(angle) * 0.7);
      p.scale = 0.75 + (k % 3) * 0.22;
      p.spin = (k % 2 === 0 ? 1 : -1) * (4 + k);
      const hexCol = colors[colorTick % colors.length];
      colorTick += 1;
      mesh.setColorAt(idx, _tColor.setHex(hexCol));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const update = (dt: number): void => {
    let dirty = false;
    for (let i = 0; i < MAX_TRAIL; i++) {
      const p = pool[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _tMat.makeTranslation(0, -1000, 0);
        mesh.setMatrixAt(i, _tMat);
        continue;
      }
      const u = p.life / p.maxLife;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y -= 2.2 * dt;
      const sc = p.scale * (1 - u * u);
      _tEuler.set(p.life * p.spin, p.life * p.spin * 0.7, 0);
      _tQuat.setFromEuler(_tEuler);
      _tScale.setScalar(Math.max(0.001, sc));
      _tMat.compose(p.pos, _tQuat, _tScale);
      mesh.setMatrixAt(i, _tMat);
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = (): void => {
    scene.remove(mesh);
    geo.dispose();
    mat.dispose();
  };

  return { emit, update, dispose };
}
