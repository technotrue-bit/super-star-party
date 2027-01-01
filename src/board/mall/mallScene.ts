/**
 * SUPER STAR PARTY — Bubble Gum Mall 3D scene (instanced & iPhone XS friendly).
 *
 * Builds the 2-level shopping mall diorama:
 * - Floor 1 polished pastel terrazzo atrium & central open Food Court with
 *   tables, chairs, colorful umbrellas, and food counter stalls.
 * - 32 open storefronts on Floor 1 + 32 on Floor 2 (64 rooms), merged into two
 *   draw calls: coloured open shells with goods, and one named-sign atlas.
 * - Floor 2 glass balcony: a merged translucent walkway + rail over the Food
 *   Court (one transparent draw), with a finished soffit on the remaining
 *   underside. Looking up from Floor 1 shows the court through the glass;
 *   looking down from Floor 2 shows the Food Court.
 * - Animated Escalators (moving step treads), Glass Elevators (moving cabs
 *   programmable by the turn loop when a player rides!), and Grand Staircases.
 *
 * Presentation only — shop jitter uses the cosmetic seed, never the match rng.
 */
import * as THREE from "three";
import { palette } from "@ssp/shared/palette";
import type { BoardDef } from "../boardData";
import type { BoardTextures } from "../boardTextures";
import { toonMat, type Prop } from "../boardScenery";
import {
  MALL_ELEVATORS,
  MALL_ESCALATORS,
  MALL_FLOOR1_Y,
  MALL_FLOOR2_Y,
  MALL_ROOMS,
} from "../boards/mallData";
import { buildMallShops } from "./mallShops";
import {
  addMallFloor2,
  applyWorldPlane,
  collectBalconyGlass,
  createMallGlassMat,
  createMallGlassSheen,
  mergeMallGlass,
} from "./mallBalcony";

export interface MallSceneHandle {
  root: THREE.Group;
  props: Prop[];
  /** Move a specific elevator cab smoothly between floors (0 = F1, 1 = F2). */
  setElevatorProgress(id: "ne" | "sw", t01: number): void;
  update(t: number, dt: number): void;
  dispose(): void;
}

function tileTexture(baseA: string, baseB: string, grout: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = baseA;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = baseB;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillRect(64, 64, 64, 64);
  // Subtle pastel diamond accents in corners
  ctx.fillStyle = "rgba(255,111,165,0.14)";
  for (const [cx, cy] of [[0, 0], [64, 64], [128, 128], [64, 0], [0, 64]]) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 8, cy);
    ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx - 8, cy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = grout;
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 64, 64);
  ctx.strokeRect(64, 64, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 15);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildMallScene(_def: BoardDef, kit: BoardTextures): MallSceneHandle {
  const root = new THREE.Group();
  root.name = "mall:diorama";
  const props: Prop[] = [];
  const textures: THREE.Texture[] = [];

  // ---- 1) Floors: Level 1 polished tile floor & Level 2 open-atrium balcony ring ----
  const f1Tex = tileTexture("#FFF4F8", "#FCE6F0", "#E8C6D8");
  const f2Tex = tileTexture("#F4F8FF", "#E8F0FF", "#C8D6EE");
  textures.push(f1Tex, f2Tex);

  const floor1Geo = new THREE.BoxGeometry(68, 0.4, 56);
  const floor1 = new THREE.Mesh(floor1Geo, toonMat(kit, "#FFFFFF", { map: f1Tex }));
  floor1.position.set(0, MALL_FLOOR1_Y - 0.2, 0);
  floor1.receiveShadow = true;
  floor1.name = "mall:floor1";
  root.add(floor1);

  // Level 2: glass inner balcony over the Food Court, opaque outer deck, finished soffit.
  const f2Mat = toonMat(kit, "#FFFFFF", { map: f2Tex });
  addMallFloor2(root, kit, f2Mat);
  const glassSheen = createMallGlassSheen();
  textures.push(glassSheen);
  const glassMat = createMallGlassMat(glassSheen);
  const glassGeos = collectBalconyGlass();

  // Support pillars at atrium corners (instanced, 8 columns)
  const colGeo = new THREE.CylinderGeometry(0.42, 0.48, MALL_FLOOR2_Y, 12);
  const colMesh = new THREE.InstancedMesh(colGeo, toonMat(kit, palette.cream), 8);
  const dummy = new THREE.Object3D();
  const colSpots: Array<[number, number]> = [
    [-19.1, -14.1], [19.1, -14.1], [-19.1, 14.1], [19.1, 14.1],
    [-9.5, -14.1], [9.5, -14.1], [-9.5, 14.1], [9.5, 14.1],
  ];
  colSpots.forEach(([x, z], i) => {
    dummy.position.set(x, MALL_FLOOR2_Y / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    colMesh.setMatrixAt(i, dummy.matrix);
  });
  colMesh.instanceMatrix.needsUpdate = true;
  root.add(colMesh);

  // ---- 3) 64 open, named shops (merged shells + one sign atlas) ----
  const shops = buildMallShops(kit, MALL_ROOMS);
  root.add(shops.group);
  textures.push(...shops.textures);
  const c = new THREE.Color();

  // ---- 4) Central Floor 1 Food Court (scenery + play mixed together!) ----
  const fcGroup = new THREE.Group();
  fcGroup.name = "mall:food-court";
  // Pastel checkered central Food Court rug/pad
  const fcPad = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.4, 0.04, 32),
    toonMat(kit, "#FFE6F2"),
  );
  fcPad.position.set(0, 0.015, 0);
  fcPad.receiveShadow = true;
  fcGroup.add(fcPad);

  // Decorative Bubble Gum Fountain centerpiece at (0, 0) — clear of Food Court lanes at z = ±2.6!
  const fBase = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.55, 0.45, 20), toonMat(kit, palette.white));
  fBase.position.y = 0.225;
  const fWater = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.48, 20), toonMat(kit, palette.bubble));
  fWater.position.y = 0.23;
  const fStem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.3, 12), toonMat(kit, "#FF85B3"));
  fStem.position.y = 0.9;
  const fGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), toonMat(kit, palette.candy));
  fGlobe.position.y = 1.82;
  fcGroup.add(fBase, fWater, fStem, fGlobe);
  props.push({
    root: fGlobe,
    update(t: number) {
      fGlobe.position.y = 1.82 + Math.sin(t * 2.2) * 0.1;
      fGlobe.rotation.y = t * 0.8;
    },
  });

  // Food Court seating clusters (tables + chairs + festive umbrellas) tucked cleanly between lanes!
  const tableSpots: Array<[number, number, string]> = [
    [-4.8, 0.0, palette.candy],
    [4.8, 0.0, palette.sun],
    [-9.5, 4.6, palette.bubble],
    [9.5, 4.6, palette.mint],
    [-9.5, -4.6, palette.berry],
    [9.5, -4.6, palette.candy],
    [0.0, 5.4, palette.sun],
    [0.0, -5.4, palette.bubble],
  ];
  const tblTopGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.1, 14);
  const tblPoleGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8);
  const umbGeo = new THREE.ConeGeometry(1.15, 0.55, 8);
  const chairGeo = new THREE.BoxGeometry(0.36, 0.42, 0.36);

  const tables = new THREE.InstancedMesh(tblTopGeo, toonMat(kit, palette.white), tableSpots.length);
  const poles = new THREE.InstancedMesh(tblPoleGeo, toonMat(kit, palette.metal), tableSpots.length);
  const umbrellas = new THREE.InstancedMesh(umbGeo, toonMat(kit, palette.white), tableSpots.length);
  const chairs = new THREE.InstancedMesh(chairGeo, toonMat(kit, palette.white), tableSpots.length * 4);

  let chairIdx = 0;
  tableSpots.forEach(([x, z, color], i) => {
    dummy.position.set(x, 0.68, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tables.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 1.0, z);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 2.08, z);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.updateMatrix();
    umbrellas.setMatrixAt(i, dummy.matrix);
    umbrellas.setColorAt(i, c.set(color));

    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      dummy.position.set(x + Math.cos(a) * 0.92, 0.25, z + Math.sin(a) * 0.92);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chairs.setMatrixAt(chairIdx, dummy.matrix);
      chairs.setColorAt(chairIdx, c.set(color));
      chairIdx++;
    }
  });
  for (const im of [tables, poles, umbrellas, chairs]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    fcGroup.add(im);
  }
  root.add(fcGroup);

  // ---- 5) Grand Staircases (West & East — spaces sit directly on steps!) ----
  const stepMat = toonMat(kit, "#FFF0F6");
  const railSideMat = toonMat(kit, "#FF85B3");
  const buildStairs = (xStart: number, xEnd: number): void => {
    const steps = 14;
    const g = new THREE.Group();
    const dx = xEnd - xStart;
    const stepW = Math.abs(dx) / steps;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps;
      const h = Math.max(0.25, MALL_FLOOR2_Y * ((i + 1) / steps));
      const m = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.08, h, 3.0), stepMat);
      m.position.set(xStart + dx * u, h / 2, 0);
      m.receiveShadow = true;
      g.add(m);
    }
    // Side balustrades
    const len = Math.hypot(dx, MALL_FLOOR2_Y);
    const pitch = Math.atan2(MALL_FLOOR2_Y, Math.abs(dx)) * (dx > 0 ? 1 : -1);
    for (const side of [-1.55, 1.55]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.18), railSideMat);
      rail.position.set((xStart + xEnd) / 2, MALL_FLOOR2_Y / 2 + 0.72, side);
      rail.rotation.z = pitch;
      g.add(rail);
    }
    root.add(g);
  };
  buildStairs(-15.4, -21.2);
  buildStairs(15.4, 21.2);

  // ---- 6) Animated Escalators (NW Up & SE Down, 3-coin fee) ----
  const escSteps: Array<{
    mesh: THREE.InstancedMesh;
    x0: number;
    z0: number;
    y0: number;
    x1: number;
    z1: number;
    y1: number;
    yaw: number;
    count: number;
  }> = [];

  for (const esc of MALL_ESCALATORS) {
    const dx = esc.x1 - esc.x0;
    const dz = esc.z1 - esc.z0;
    const dy = esc.y1 - esc.y0;
    const horiz = Math.hypot(dx, dz);
    const len = Math.hypot(horiz, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, horiz);

    const g = new THREE.Group();
    g.position.set((esc.x0 + esc.x1) / 2, (esc.y0 + esc.y1) / 2, (esc.z0 + esc.z1) / 2);
    g.rotation.y = yaw;

    // Metallic frame + glowing neon side trim
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, len), toonMat(kit, palette.metal));
    deck.rotation.x = -pitch;
    g.add(deck);

    for (const s of [-0.78, 0.78]) {
      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, len + 0.1), toonMat(kit, palette.ink));
      handrail.position.set(s, 0.96, 0);
      handrail.rotation.x = -pitch;
      g.add(handrail);

      const side = new THREE.Object3D();
      side.position.set(s, 0.5, 0);
      side.rotation.x = -pitch;
      g.add(side);
      g.updateMatrixWorld(true);
      glassGeos.push(applyWorldPlane(len, 0.9, side.matrixWorld, Math.PI / 2));
      g.remove(side);
    }
    root.add(g);

    // Moving escalator step treads (instanced)
    const count = 12;
    const tread = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.32, 0.14, 0.48),
      toonMat(kit, palette.sun),
      count,
    );
    tread.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(tread);
    escSteps.push({
      mesh: tread,
      x0: esc.x0,
      z0: esc.z0,
      y0: esc.y0,
      x1: esc.x1,
      z1: esc.z1,
      y1: esc.y1,
      yaw,
      count,
    });
  }

  const glassMesh = mergeMallGlass(glassGeos, glassMat);
  root.add(glassMesh);

  // ---- 7) Glass Elevators (NE Up & SW Down, 5-coin fee) ----
  const elevatorCabs = new Map<
    "ne" | "sw",
    { cab: THREE.Group; overrideT: number | null; phase: number; x: number; z: number }
  >();
  const cabGlass = new THREE.InstancedMesh(new THREE.BoxGeometry(1.82, 1.85, 1.82), glassMat, 2);
  cabGlass.name = "mall:elevator-glass";
  cabGlass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cabGlass.frustumCulled = false;
  cabGlass.castShadow = false;
  root.add(cabGlass);
  const cabIds: Array<"ne" | "sw"> = [];

  for (const el of MALL_ELEVATORS) {
    const shaft = new THREE.Group();
    shaft.position.set(el.x, 0, el.z);
    // 4 corner steel rails
    const railGeo = new THREE.CylinderGeometry(0.09, 0.09, MALL_FLOOR2_Y + 2.8, 8);
    const frameMat = toonMat(kit, palette.metal);
    for (const sx of [-1.05, 1.05]) {
      for (const sz of [-1.05, 1.05]) {
        const p = new THREE.Mesh(railGeo, frameMat);
        p.position.set(sx, (MALL_FLOOR2_Y + 2.8) / 2, sz);
        shaft.add(p);
      }
    }
    // Shaft crown
    const crown = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 2.4), toonMat(kit, palette.candy));
    crown.position.y = MALL_FLOOR2_Y + 2.85;
    shaft.add(crown);

    // Moving glass elevator cab
    const cab = new THREE.Group();
    const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 1.9), toonMat(kit, palette.sun));
    cabFloor.position.y = 0.08;
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 1.9), toonMat(kit, palette.candy));
    cabRoof.position.y = 2.05;
    cab.add(cabFloor, cabRoof);
    cab.position.y = el.fromFloor === 1 ? MALL_FLOOR1_Y : MALL_FLOOR2_Y;
    shaft.add(cab);

    root.add(shaft);
    elevatorCabs.set(el.id, {
      cab,
      overrideT: null,
      phase: el.id === "ne" ? 0 : Math.PI,
      x: el.x,
      z: el.z,
    });
    cabIds.push(el.id);
  }

  const syncCabGlass = (): void => {
    cabIds.forEach((id, i) => {
      const entry = elevatorCabs.get(id);
      if (!entry) return;
      dummy.position.set(entry.x, entry.cab.position.y + 1.06, entry.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cabGlass.setMatrixAt(i, dummy.matrix);
    });
    cabGlass.instanceMatrix.needsUpdate = true;
  };
  syncCabGlass();

  // ---- 8) Pastel Mall Backdrop Dome (bright sky skylight atmosphere) ----
  const skyGeo = new THREE.SphereGeometry(180, 20, 12);
  const skyMat = new THREE.MeshBasicMaterial({ color: "#FFE8F4", side: THREE.BackSide });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.name = "mall:sky";
  root.add(sky);

  const updateEscalators = (t: number): void => {
    for (const e of escSteps) {
      for (let i = 0; i < e.count; i++) {
        const u = ((i / e.count + t * 0.28) % 1 + 1) % 1;
        dummy.position.set(
          e.x0 + (e.x1 - e.x0) * u,
          e.y0 + (e.y1 - e.y0) * u + 0.12,
          e.z0 + (e.z1 - e.z0) * u,
        );
        dummy.rotation.set(0, e.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        e.mesh.setMatrixAt(i, dummy.matrix);
      }
      e.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  updateEscalators(0);

  return {
    root,
    props,
    setElevatorProgress(id: "ne" | "sw", t01: number): void {
      const entry = elevatorCabs.get(id);
      if (!entry) return;
      if (t01 < 0) {
        entry.overrideT = null;
      } else {
        entry.overrideT = Math.max(0, Math.min(1, t01));
        entry.cab.position.y = MALL_FLOOR1_Y + (MALL_FLOOR2_Y - MALL_FLOOR1_Y) * entry.overrideT;
        syncCabGlass();
      }
    },
    update(t: number, _dt: number): void {
      updateEscalators(t);
      for (const [, entry] of elevatorCabs) {
        if (entry.overrideT !== null) continue;
        // Gentle idle cycle between Floor 1 and Floor 2 when not actively transporting a player
        const wave = 0.5 + 0.5 * Math.sin(t * 0.35 + entry.phase);
        entry.cab.position.y = MALL_FLOOR1_Y + (MALL_FLOOR2_Y - MALL_FLOOR1_Y) * wave;
      }
      syncCabGlass();
    },
    dispose(): void {
      for (const tex of textures) tex.dispose();
    },
  };
}
