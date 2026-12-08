/**
 * SUPER STAR PARTY — Bubble Gum Mall 3D scene (instanced & iPhone XS friendly).
 *
 * Builds the 2-level shopping mall diorama:
 * - Floor 1 polished pastel terrazzo atrium & central open Food Court with
 *   tables, chairs, colorful umbrellas, and food counter stalls.
 * - 32 lively product-filled rooms on Floor 1 + 32 lively product-filled rooms
 *   on Floor 2 (64 rooms total), heavily instanced so all 64 rooms share just
 *   a handful of draw calls (shell walls, colorful awnings, display shelves,
 *   and bright product racks/goods!).
 * - Floor 2 Glass Balcony walkway ringing the open Food Court with transparent
 *   tinted glass railings (`depthWrite: false`) so players looking up from Floor 1
 *   can see Floor 2 lanes & balcony, and looking down from Floor 2 shows the Food Court.
 * - Animated Escalators (moving step treads), Glass Elevators (moving cabs
 *   programmable by the turn loop when a player rides!), and Grand Staircases.
 *
 * Presentation only — cosmetic seed (`fxMulberry32`), never touches match rng.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import type { BoardDef } from "../boardData";
import type { BoardTextures } from "../boardTextures";
import { toonMat, type Prop } from "../boardScenery";
import { fxMulberry32 } from "../lively/fxRng";
import {
  MALL_ELEVATORS,
  MALL_ESCALATORS,
  MALL_FLOOR1_Y,
  MALL_FLOOR2_Y,
  MALL_ROOMS,
} from "../boards/mallData";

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
  const fx = fxMulberry32(0xb0bb1e);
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

  // Level 2 floor slab built from 4 wide perimeter strips leaving a crisp central atrium cutout
  // over the Food Court (|x| < 19.4, |z| < 14.4)!
  const f2Mat = toonMat(kit, "#FFFFFF", { map: f2Tex });
  const slabH = 0.35;
  const f2Y = MALL_FLOOR2_Y - slabH / 2;
  const addSlab = (w: number, d: number, x: number, z: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, slabH, d), f2Mat);
    m.position.set(x, f2Y, z);
    m.receiveShadow = true;
    m.castShadow = false;
    root.add(m);
  };
  // North & South Level 2 wings (full width 65, depth 12.1 each)
  addSlab(65, 12.1, 0, -(14.4 + 12.1 / 2));
  addSlab(65, 12.1, 0, 14.4 + 12.1 / 2);
  // West & East Level 2 wings (width 13.1 each, spanning between north & south cutouts)
  addSlab(13.1, 28.8, -(19.4 + 13.1 / 2), 0);
  addSlab(13.1, 28.8, 19.4 + 13.1 / 2, 0);

  // Pastel fascia trim around the atrium opening underside
  const fasciaMat = toonMat(kit, "#FF85B3");
  const addFascia = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fasciaMat);
    m.position.set(x, y, z);
    root.add(m);
  };
  addFascia(39.0, 0.45, 0.35, 0, MALL_FLOOR2_Y - 0.22, -14.4);
  addFascia(39.0, 0.45, 0.35, 0, MALL_FLOOR2_Y - 0.22, 14.4);
  // Split West & East fascia cleanly around the Grand Staircases (|z| < 1.65)
  addFascia(0.35, 0.45, 12.8, -19.4, MALL_FLOOR2_Y - 0.22, -8.1);
  addFascia(0.35, 0.45, 12.8, -19.4, MALL_FLOOR2_Y - 0.22, 8.1);
  addFascia(0.35, 0.45, 12.8, 19.4, MALL_FLOOR2_Y - 0.22, -8.1);
  addFascia(0.35, 0.45, 12.8, 19.4, MALL_FLOOR2_Y - 0.22, 8.1);

  // ---- 2) Level 2 Glass Balcony Railings (transparent tinted glass overlooking Food Court) ----
  const glassMat = new THREE.MeshPhongMaterial({
    color: "#A8E8FF",
    transparent: true,
    opacity: 0.36,
    shininess: 90,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const railMat = toonMat(kit, palette.white);
  const railH = 1.05;
  const railY = MALL_FLOOR2_Y + railH / 2;

  const addGlassRail = (len: number, x: number, z: number, rotY: number): void => {
    const g = new THREE.Group();
    g.position.set(x, railY, z);
    g.rotation.y = rotY;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(len, railH - 0.14, 0.08), glassMat);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.1, 0.14), railMat);
    topBar.position.y = railH / 2 - 0.05;
    g.add(pane, topBar);
    root.add(g);
  };
  // North & South railings along the atrium edge
  addGlassRail(38.8, 0, -14.55, 0);
  addGlassRail(38.8, 0, 14.55, 0);
  // West & East railings split around the Grand Staircase openings (|z| < 1.8)
  addGlassRail(12.6, -19.55, -8.2, Math.PI / 2);
  addGlassRail(12.6, -19.55, 8.2, Math.PI / 2);
  addGlassRail(12.6, 19.55, -8.2, Math.PI / 2);
  addGlassRail(12.6, 19.55, 8.2, Math.PI / 2);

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

  // ---- 3) 64 Lively Product-Filled Rooms (32 Floor 1 + 32 Floor 2, heavily instanced!) ----
  const roomCount = MALL_ROOMS.length; // 64
  const c = new THREE.Color();

  // Room back/side shells (open front facing the walkway so products inside are visible!)
  const shellGeo = new THREE.BoxGeometry(1, 1, 1);
  const roomBodies = new THREE.InstancedMesh(shellGeo, toonMat(kit, palette.white), roomCount);
  roomBodies.name = "mall:rooms-shell";
  roomBodies.receiveShadow = true;

  // Colorful striped awnings over every storefront
  const awningGeo = new THREE.BoxGeometry(1.04, 0.32, 0.65);
  const roomAwnings = new THREE.InstancedMesh(awningGeo, toonMat(kit, palette.white), roomCount);
  roomAwnings.name = "mall:rooms-awnings";

  // Glowing storefront signboards
  const signGeo = new THREE.BoxGeometry(0.74, 0.36, 0.14);
  const roomSigns = new THREE.InstancedMesh(signGeo, new THREE.MeshBasicMaterial({ color: palette.white }), roomCount);
  roomSigns.name = "mall:rooms-signs";

  // Interior display counters / shelves (2 per room = 128 instanced shelves)
  const shelfGeo = new THREE.BoxGeometry(0.45, 0.55, 0.35);
  const roomShelves = new THREE.InstancedMesh(shelfGeo, toonMat(kit, palette.cream), roomCount * 2);
  roomShelves.name = "mall:rooms-shelves";

  // Colorful lively products sitting on shelves & display racks (5 per room = 320 instanced products!)
  const prodGeo = new THREE.BoxGeometry(0.24, 0.26, 0.24);
  const roomProducts = new THREE.InstancedMesh(prodGeo, toonMat(kit, palette.white), roomCount * 5);
  roomProducts.name = "mall:rooms-products";

  const productPalette = [
    palette.candy,
    palette.sun,
    palette.bubble,
    palette.mint,
    palette.berry,
    "#FF9E64",
    "#70D6FF",
    "#FF70A6",
  ];

  const wallTintF1 = "#FFF7FB";
  const wallTintF2 = "#F7FAFF";

  let shelfIdx = 0;
  let prodIdx = 0;
  const localPos = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();

  MALL_ROOMS.forEach((rm, i) => {
    const baseY = rm.floor === 1 ? MALL_FLOOR1_Y : MALL_FLOOR2_Y;
    const h = rm.floor === 1 ? 2.65 : 2.85;

    // Back wall + alcove body
    dummy.position.set(rm.x, baseY + h / 2, rm.z);
    dummy.rotation.set(0, rm.yaw, 0);
    dummy.scale.set(rm.w * 0.92, h, rm.d * 0.62);
    dummy.updateMatrix();
    roomBodies.setMatrixAt(i, dummy.matrix);
    roomBodies.setColorAt(i, c.set(rm.floor === 1 ? wallTintF1 : wallTintF2));

    // Awning projecting slightly toward the walkway (+local Z after yaw)
    rotMat.makeRotationY(rm.yaw);
    localPos.set(0, h - 0.12, rm.d * 0.36).applyMatrix4(rotMat);
    dummy.position.set(rm.x + localPos.x, baseY + localPos.y, rm.z + localPos.z);
    dummy.rotation.set(0.22, rm.yaw, 0);
    dummy.scale.set(rm.w * 0.94, 1, 1);
    dummy.updateMatrix();
    roomAwnings.setMatrixAt(i, dummy.matrix);
    roomAwnings.setColorAt(i, c.set(rm.accent));

    // Signboard above the awning
    localPos.set(0, h + 0.18, rm.d * 0.32).applyMatrix4(rotMat);
    dummy.position.set(rm.x + localPos.x, baseY + localPos.y, rm.z + localPos.z);
    dummy.rotation.set(0, rm.yaw, 0);
    dummy.scale.set(rm.w * 0.72, 1, 1);
    dummy.updateMatrix();
    roomSigns.setMatrixAt(i, dummy.matrix);
    roomSigns.setColorAt(i, c.set(rm.accent).lerp(new THREE.Color("#FFFFFF"), 0.25));

    // 2 display tables/shelves inside the storefront opening
    for (const side of [-1, 1]) {
      localPos.set(side * rm.w * 0.24, 0.32, rm.d * 0.42).applyMatrix4(rotMat);
      dummy.position.set(rm.x + localPos.x, baseY + localPos.y, rm.z + localPos.z);
      dummy.rotation.set(0, rm.yaw, 0);
      dummy.scale.set(rm.w * 0.34, 1, 1);
      dummy.updateMatrix();
      roomShelves.setMatrixAt(shelfIdx++, dummy.matrix);
    }

    // 5 colorful products stacked across the shelves & racks
    for (let p = 0; p < 5; p++) {
      const lx = ((p - 2) / 2.2) * rm.w * 0.35;
      const ly = 0.72 + (p % 2) * 0.22;
      const lz = rm.d * 0.42 + (fx() - 0.5) * 0.12;
      localPos.set(lx, ly, lz).applyMatrix4(rotMat);
      dummy.position.set(rm.x + localPos.x, baseY + localPos.y, rm.z + localPos.z);
      dummy.rotation.set(0, rm.yaw + (fx() - 0.5) * 0.4, 0);
      const s = 0.85 + fx() * 0.5;
      dummy.scale.set(s, s * (0.9 + (p % 3) * 0.25), s);
      dummy.updateMatrix();
      roomProducts.setMatrixAt(prodIdx, dummy.matrix);
      roomProducts.setColorAt(
        prodIdx,
        c.set(productPalette[(i * 3 + p) % productPalette.length]),
      );
      prodIdx++;
    }
  });

  for (const im of [roomBodies, roomAwnings, roomSigns, roomShelves, roomProducts]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    root.add(im);
  }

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
      const glassSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, len), glassMat);
      glassSide.position.set(s, 0.5, 0);
      glassSide.rotation.x = -pitch;
      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, len + 0.1), toonMat(kit, palette.ink));
      handrail.position.set(s, 0.96, 0);
      handrail.rotation.x = -pitch;
      g.add(glassSide, handrail);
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

  // ---- 7) Glass Elevators (NE Up & SW Down, 5-coin fee) ----
  const elevatorCabs = new Map<"ne" | "sw", { cab: THREE.Group; overrideT: number | null; phase: number }>();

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
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.85, 1.82), glassMat);
    cabGlass.position.y = 1.06;
    cab.add(cabFloor, cabRoof, cabGlass);
    cab.position.y = el.fromFloor === 1 ? MALL_FLOOR1_Y : MALL_FLOOR2_Y;
    shaft.add(cab);

    root.add(shaft);
    elevatorCabs.set(el.id, { cab, overrideT: null, phase: el.id === "ne" ? 0 : Math.PI });
  }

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
    },
    dispose(): void {
      for (const tex of textures) tex.dispose();
    },
  };
}
