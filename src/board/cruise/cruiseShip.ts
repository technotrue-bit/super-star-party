/**
 * SUPER STAR PARTY — The Cruise Ship diorama: the luxury liner S.S. Super Star
 * steaming through living sunlit waters.
 *
 * Sculpted yacht-lacquer hull with recessed stateroom balconies, brass-bezeled
 * portholes, crimson boot stripe & gold sheer pinstripe over a royal-navy lower
 * hull; richly planked honey-teak decks; raised Mediterranean-travertine Lido
 * Deck with a deep mosaic pool, translucent caustic water, resort cabanas,
 * buffet pavilion, and waterslide; cantilevered Navigation Bridge with SATCOM
 * radomes & aero mast; winged twin crimson-and-gold funnels; cutaway Art Deco
 * Grand Ballroom & Panorama Lounge (rooms.ts); lifeboats on davits.
 *
 * Around it: a living 3D Gerstner ocean with Fresnel sky reflection, dancing
 * sun glints, turquoise hull scatter, Kelvin bow/stern wake, whitecaps,
 * dolphins, bobbing buoys, yachts, far islets, and circling gulls.
 *
 * Deck geometry comes strictly from boards/cruiseData.ts so every space disk
 * sits flush on its deck. Presentation only: never reads or writes match state.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import { groundHeight, type BoardDef } from "../boardData";
import type { BoardTextures } from "../boardTextures";
import type { Prop } from "../boardScenery";
import { buildSkyDome } from "../boardIsland";
import { CRUISE_H, CRUISE_SHIP, type RoundRect } from "../boards/cruiseData";
import { fxMulberry32 } from "../lively/fxRng";
import { Parts, type P2, cap, canvasTex, offsetPts, roundRectPts, segNormal, signedArea, starShape, wall, worldUv } from "./shipKit";
import { type Box, floorGeometry, levelLoops, riserGeometry, risers, sunkenLoops } from "./levels";
import { buildRooms } from "./rooms";
import { createCruiseOcean, createLuxuryPoolWater } from "./cruiseWater";
import { bus, type SSPEventMap } from "../../core/events";
import { isSoftwareGl } from "../../render/graphicsState";

type SeaMoodKind = SSPEventMap["board:sea"]["kind"];

/** Cruising speed: how fast the sea runs aft beneath the ship (world units / s). */
const SHIP_SPEED = 2.6;

interface SeaMood {
  /** Ship speed multiplier. */
  speed: number;
  /** Roll / heave multiplier. */
  roll: number;
  /** Whitecap size and strength. */
  cap: number;
  /** Gold tint on the whitecaps & sparkles (0..1). */
  gold: number;
}

const SEA_MOODS: Record<SeaMoodKind, SeaMood> = {
  calm: { speed: 1, roll: 0.6, cap: 0.75, gold: 0 },
  tailwind: { speed: 1.8, roll: 1, cap: 1.25, gold: 0 },
  choppy: { speed: 1.1, roll: 2.6, cap: 1.7, gold: 0 },
  treasure: { speed: 1, roll: 0.9, cap: 1.05, gold: 1 },
  dinner: { speed: 0.85, roll: 0.7, cap: 0.9, gold: 0.35 },
};

/** v wrapped into [-r, r). */
const wrapRange = (v: number, r: number): number => ((((v + r) % (2 * r)) + 2 * r) % (2 * r)) - r;
const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Sea level under the ship (world y). */
export const CRUISE_SEA_Y = -3.4;
const HULL_BOTTOM = -5.0;
const SEA_RADIUS = 320;
const SKY_RADIUS = 380;

export interface CruiseShip {
  /** Static diorama plus the animated pieces (add to the board's decor). */
  root: THREE.Group;
  /** Animated pieces, already parented under root. */
  props: Prop[];
  /** Deck lamp glows for the night rig. */
  lamps: { glow: THREE.Mesh; halo: THREE.Mesh }[];
  /** Signal-flag lines ("dressed overall"), for the bunting and string lights. */
  strands: Array<[THREE.Vector3, THREE.Vector3]>;
  /** Crowd bleacher spots on the forecastle (deck level). */
  bleachers: P2[];
  setSky(top: number, horizon: number): void;
  update(t: number, dt: number): void;
  dispose(): void;
}

// ---- outlines ---------------------------------------------------------------------------

/** The hull's deck edge: straight sides, an ogive bow, a rounded stern. */
function hullPts(): P2[] {
  const H = CRUISE_SHIP.hull;
  const out: P2[] = [];
  const BOW = 60;
  const STERN = 44;
  for (let z = H.sternStart; z > H.bowStart; z -= 0.6) out.push({ x: H.halfX, z });
  for (let k = 0; k <= BOW; k++) {
    const u = k / BOW;
    out.push({ x: H.halfX * Math.pow(1 - Math.pow(u, 1.8), 0.7), z: H.bowStart + (H.bowTip - H.bowStart) * u });
  }
  for (let k = BOW - 1; k >= 0; k--) {
    const u = k / BOW;
    out.push({ x: -H.halfX * Math.pow(1 - Math.pow(u, 1.8), 0.7), z: H.bowStart + (H.bowTip - H.bowStart) * u });
  }
  for (let z = H.bowStart + 0.6; z < H.sternStart; z += 0.6) out.push({ x: -H.halfX, z });
  for (let k = 0; k < STERN; k++) {
    const th = Math.PI - (k / STERN) * Math.PI;
    const c = Math.cos(th);
    const s = Math.sin(th);
    out.push({
      x: H.halfX * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3),
      z: H.sternStart + (H.sternTip - H.sternStart) * Math.pow(Math.abs(s), 2 / 3),
    });
  }
  return out.reverse();
}

/** Pull outline points inside a stairway notch in to the notch's inner edge. */
function notch(pts: P2[], side: 1 | -1, inner: number, z0: number, z1: number): P2[] {
  return pts.map((p) => (Math.sign(p.x) === side && Math.abs(p.x) > inner && p.z > z0 && p.z < z1 ? { x: side * inner, z: p.z } : p));
}

// ---- luxury procedural textures ---------------------------------------------------------

/** Warm yacht-grade honey-teak planking with organic grain, tonal variation & caulked seams. */
function teakTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    const planks = 8;
    const pw = 256 / planks;
    const tones = ["#D59A5E", "#CE9256", "#DC9F64", "#C88B4F", "#D89D62", "#CC8F54", "#DF9F66", "#CE9357"];
    for (let i = 0; i < planks; i++) {
      const x = i * pw;
      ctx.fillStyle = tones[i % tones.length];
      ctx.fillRect(x, 0, pw, 256);
      // Subtle organic woodgrain fibers running fore-aft
      for (let g = 0; g < 10; g++) {
        const gx = x + 3 + ((g * 7 + i * 5) % (pw - 6));
        ctx.fillStyle = g % 2 === 0 ? "rgba(128, 72, 28, 0.14)" : "rgba(255, 224, 178, 0.12)";
        ctx.fillRect(gx, 0, 1.5, 256);
      }
      // Slight sheen highlight down plank center
      const grad = ctx.createLinearGradient(x, 0, x + pw, 0);
      grad.addColorStop(0, "rgba(75, 42, 18, 0.18)");
      grad.addColorStop(0.2, "rgba(255, 232, 198, 0.08)");
      grad.addColorStop(0.8, "rgba(255, 232, 198, 0.04)");
      grad.addColorStop(1, "rgba(75, 42, 18, 0.2)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, pw, 256);
      // Dark marine caulking seam
      ctx.fillStyle = "#5B3820";
      ctx.fillRect(x, 0, 2.5, 256);
      // Staggered butt joint + twin bung plugs
      const butt = ((i * 89 + 34) % 210) + 18;
      ctx.fillRect(x, butt, pw, 2.5);
      ctx.fillStyle = "rgba(85, 48, 22, 0.45)";
      ctx.beginPath();
      ctx.arc(x + 8, butt - 5, 1.6, 0, Math.PI * 2);
      ctx.arc(x + pw - 6, butt - 5, 1.6, 0, Math.PI * 2);
      ctx.arc(x + 8, butt + 7, 1.6, 0, Math.PI * 2);
      ctx.arc(x + pw - 6, butt + 7, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Sunlit Mediterranean travertine limestone pavers & subtle aqua mosaic inlay for Lido Deck. */
function lidoTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    const tiles = 4;
    const tw = 256 / tiles;
    const shades = ["#F8F2E7", "#F2E9DB", "#EFE6D6", "#FAF5EC"];
    for (let i = 0; i < tiles; i++) {
      for (let j = 0; j < tiles; j++) {
        const x = i * tw;
        const y = j * tw;
        ctx.fillStyle = shades[(i * 3 + j * 5) % shades.length];
        ctx.fillRect(x, y, tw, tw);
        // Subtle travertine mineral veining
        ctx.fillStyle = "rgba(186, 166, 138, 0.14)";
        ctx.fillRect(x + 6, y + ((i * 19 + j * 13) % 44) + 8, tw - 12, 3);
        ctx.fillRect(x + 12, y + ((i * 11 + j * 29) % 42) + 10, tw - 24, 2);
        // Delicate turquoise diamond cabochon at tile corners
        if ((i + j) % 2 === 0) {
          ctx.fillStyle = "rgba(62, 186, 218, 0.35)";
          ctx.beginPath();
          ctx.moveTo(x + tw / 2, y + tw / 2 - 5);
          ctx.lineTo(x + tw / 2 + 5, y + tw / 2);
          ctx.lineTo(x + tw / 2, y + tw / 2 + 5);
          ctx.lineTo(x + tw / 2 - 5, y + tw / 2);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Crisp stone grout lines
    ctx.fillStyle = "rgba(154, 136, 114, 0.32)";
    for (let i = 0; i <= tiles; i++) {
      ctx.fillRect(i * tw - 1, 0, 2, 256);
      ctx.fillRect(0, i * tw - 1, 256, 2);
    }
  });
}

/** Deep sapphire-azure mosaic ceramic tile floor for the submerged swimming pool basin. */
function poolMosaicTexture(): THREE.CanvasTexture {
  return canvasTex(128, 128, (ctx) => {
    const n = 8;
    const s = 128 / n;
    const cols = ["#198EC8", "#1F9DD6", "#1682BC", "#28ABD9", "#1B94CE"];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = cols[(i * 7 + j * 3) % cols.length];
        ctx.fillRect(i * s, j * s, s, s);
      }
    }
    ctx.fillStyle = "rgba(210, 246, 255, 0.35)";
    for (let i = 0; i <= n; i++) {
      ctx.fillRect(i * s - 0.6, 0, 1.2, 128);
      ctx.fillRect(0, i * s - 0.6, 128, 1.2);
    }
  });
}

/** Plush royal-burgundy Art Deco ballroom carpet with subtle gold filigree medallions. */
function ballroomCarpetTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#6F1D45";
    ctx.fillRect(0, 0, 256, 256);
    // Subtle velvet diagonal cross-weave
    ctx.strokeStyle = "rgba(145, 42, 92, 0.35)";
    ctx.lineWidth = 2;
    for (let i = -256; i < 512; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 256, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }
    // Art Deco gold diamond trellis & rosettes
    ctx.strokeStyle = "rgba(244, 198, 86, 0.42)";
    ctx.lineWidth = 2;
    for (let gx = 0; gx < 256; gx += 64) {
      for (let gy = 0; gy < 256; gy += 64) {
        ctx.beginPath();
        ctx.moveTo(gx + 32, gy + 6);
        ctx.lineTo(gx + 58, gy + 32);
        ctx.lineTo(gx + 32, gy + 58);
        ctx.lineTo(gx + 6, gy + 32);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 212, 98, 0.32)";
        ctx.beginPath();
        ctx.arc(gx + 32, gy + 32, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

/** Luxury burnished-gold on midnight-navy nameplate: "S.S. SUPER STAR". */
function nameTexture(): THREE.CanvasTexture {
  const t = canvasTex(512, 96, (ctx) => {
    const bg = ctx.createLinearGradient(0, 0, 0, 96);
    bg.addColorStop(0, "#1D2856");
    bg.addColorStop(0.5, "#141C42");
    bg.addColorStop(1, "#0E1433");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = "#F5CB5C";
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, 502, 86);
    ctx.strokeStyle = "rgba(245, 203, 92, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(11, 11, 490, 74);

    const g = ctx.createLinearGradient(0, 20, 0, 76);
    g.addColorStop(0, "#FFF4C4");
    g.addColorStop(0.5, "#FFD45E");
    g.addColorStop(1, "#D49628");
    ctx.fillStyle = g;
    ctx.font = "700 44px Georgia, 'Playfair Display', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("S.S. SUPER STAR", 256, 51);
    for (const x of [36, 476]) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 7 : 17;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(x + Math.cos(a) * r, 49 + Math.sin(a) * r);
      }
      ctx.fill();
    }
  });
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---- the ship ---------------------------------------------------------------------------

export function buildCruiseShip(def: BoardDef, kit: BoardTextures): CruiseShip {
  const S = CRUISE_SHIP;
  const root = new THREE.Group();
  root.name = "cruise-ship";
  const props: Prop[] = [];
  const lamps: { glow: THREE.Mesh; halo: THREE.Mesh }[] = [];
  const textures: THREE.Texture[] = [];
  const skyListeners: Array<(top: number, horizon: number) => void> = [];
  const fx = fxMulberry32(0xc401);

  const toon = (opts: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial =>
    new THREE.MeshToonMaterial({ color: palette.white, gradientMap: kit.grad, ...opts });

  // Five curated architectural material buckets for tactile superyacht contrast
  const solid = new Parts(); // Glossy pearl-ivory yacht lacquer & painted hull
  const brass = new Parts(); // Gleaming brushed maritime gold/brass hardware
  const glazing = new Parts(); // Deep reflective tinted marine windows & portholes
  const wood = new Parts(); // Rich varnished yacht mahogany & teak trim
  const plush = new Parts(); // Velvet cushions, resort cabanas, linens & palms

  const lidoH = CRUISE_H.lido;
  const seaRig = new THREE.Group();
  seaRig.name = "cruise:sea-rig";
  root.add(seaRig);

  // ---- living ocean, sky dome, far tropical islands -------------------------------------
  const ocean = createCruiseOcean(SEA_RADIUS, CRUISE_SEA_Y);
  seaRig.add(ocean.mesh);
  skyListeners.push((top, horizon) => ocean.setSky(top, horizon));

  const sky = buildSkyDome();
  sky.mesh.scale.setScalar(SKY_RADIUS / 300);
  sky.mesh.onBeforeRender = (_r, _s, cam) => {
    sky.mesh.position.set(cam.position.x, 0, cam.position.z);
    sky.mesh.updateMatrixWorld();
  };
  root.add(sky.mesh);

  // Distant tropical islets drifting aft past the horizon
  const islets: { mesh: THREE.Mesh; x: number; z0: number; s: number }[] = [];
  {
    const isletMat = toon({ vertexColors: true });
    const spots: [number, number, number][] = [
      [-2.4, 150, 1.4],
      [-1.1, 190, 1.0],
      [0.5, 165, 1.7],
      [2.1, 200, 1.2],
      [2.9, 140, 1.1],
      [-0.4, 230, 2.2],
    ];
    spots.forEach(([a, d, s], k) => {
      const isl = new Parts();
      const at = (dx: number, dy: number, dz: number) => new THREE.Matrix4().makeTranslation(dx * s, dy * s, dz * s);
      const sc = (m: THREE.Matrix4) => m.multiply(new THREE.Matrix4().makeScale(s, s, s));
      isl.add(new THREE.CylinderGeometry(3.6, 4.6, 1.1, 14), palette.sand, sc(at(0, 0.2, 0)));
      isl.add(new THREE.CylinderGeometry(2.5, 3.3, 0.65, 12), palette.grassA, sc(at(0.4, 0.9, -0.3)));
      for (const [px, pz, h] of [[-1, 0.6, 3.2], [1.2, -0.4, 2.6], [0.2, 1.4, 2.2]] as const) {
        isl.add(new THREE.CylinderGeometry(0.14, 0.2, h, 6), palette.bark, sc(at(px, 1.0 + h / 2, pz)));
        isl.add(new THREE.ConeGeometry(1.3, 0.7, 6), palette.leaf, sc(at(px, 1.1 + h, pz)));
      }
      if (k === 2) {
        isl.add(new THREE.CylinderGeometry(0.5, 0.8, 5, 10), "#FFFDF7", sc(at(-1.4, 3.5, -0.6)));
        isl.add(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 10), "#D63144", sc(at(-1.4, 4.4, -0.6)));
        isl.add(new THREE.ConeGeometry(0.7, 0.8, 10), "#D63144", sc(at(-1.4, 6.4, -0.6)));
      }
      const mesh = isl.build(isletMat, "cruise:islet", false);
      mesh.position.set(Math.cos(a) * d, CRUISE_SEA_Y, Math.sin(a) * d);
      seaRig.add(mesh);
      islets.push({ mesh, x: Math.cos(a) * d, z0: Math.sin(a) * d, s });
    });
  }

  // ---- sculpted superyacht hull ---------------------------------------------------------
  const hull = hullPts();
  const ccwHull = signedArea(hull) > 0;
  {
    // Stepped yacht hull bands: pearl-ivory topsides, crimson boot stripe, deep marine-navy keel
    const rows: Array<{ y: number; inset: number }> = [
      { y: 0, inset: 0 },
      { y: -0.22, inset: -0.06 }, // Subtle outward flare lip under the sheerline
      { y: -2.2, inset: 0.26 },
      { y: -2.62, inset: 0.34 },
      { y: HULL_BOTTOM, inset: 1.05 },
    ];
    const colors = ["#FFFDF7", "#FBF7EE", "#C9283D", "#192657"];
    const rings = rows.map((r) => offsetPts(hull, -r.inset));
    for (let b = 0; b < colors.length; b++) {
      const top = rings[b];
      const bot = rings[b + 1];
      const pos: number[] = [];
      for (let i = 0; i < hull.length; i++) {
        const j = (i + 1) % hull.length;
        const a0 = [bot[i].x, rows[b + 1].y, bot[i].z];
        const a1 = [bot[j].x, rows[b + 1].y, bot[j].z];
        const b0 = [top[i].x, rows[b].y, top[i].z];
        const b1 = [top[j].x, rows[b].y, top[j].z];
        for (const v of [a0, b0, a1, a1, b0, b1]) pos.push(v[0], v[1], v[2]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      solid.add(g, colors[b]);
    }

    // Gleaming metallic gold sheerline & boot-top pinstripe moldings wrapping the entire hull!
    wall(brass, offsetPts(hull, 0.08), [{ y0: -0.14, y1: -0.05, color: "#F5C855" }]);
    wall(brass, offsetPts(hull, -0.24), [{ y0: -2.23, y1: -2.14, color: "#F3C350" }]);

    // Recessed midship stateroom balcony gallery along port & starboard flanks (real 3D depth!)
    for (const side of [1, -1]) {
      const spRange = side > 0 ? S.sponson.starboard : S.sponson.port;
      // Place sculpted balcony stateroom suites cleanly fore and aft of the sponsons
      const zones: Array<[number, number]> = [
        [-15.2, spRange[0] - 0.6],
        [spRange[1] + 0.6, 20.6],
      ];
      for (const [z0, z1] of zones) {
        if (z1 - z0 < 2.2) continue;
        const bays = Math.max(2, Math.floor((z1 - z0) / 2.6));
        const bayLen = (z1 - z0) / bays;
        const xWall = side * (S.hull.halfX - 0.06);
        const xGlass = side * (S.hull.halfX - 0.02);
        const xRail = side * (S.hull.halfX + 0.24);
        // Continuous projecting balcony deck slab + overhanging cornice brow
        wood.box(0.42, 0.08, z1 - z0, side * (S.hull.halfX + 0.08), -1.16, (z0 + z1) / 2, "#C98D52");
        solid.box(0.46, 0.1, z1 - z0 + 0.16, side * (S.hull.halfX + 0.09), -0.34, (z0 + z1) / 2, "#FFFDF7");
        brass.bar(new THREE.Vector3(xRail, -0.78, z0), new THREE.Vector3(xRail, -0.78, z1), 0.032, "#F4C44E");
        glazing.box(0.05, 0.34, z1 - z0 - 0.1, xRail - side * 0.02, -0.96, (z0 + z1) / 2, "#244D85");
        for (let k = 0; k <= bays; k++) {
          const zb = z0 + k * bayLen;
          // Crisp white stateroom privacy divider fin
          solid.box(0.42, 0.78, 0.11, side * (S.hull.halfX + 0.07), -0.75, zb, "#FFFDF7");
          brass.post(0.025, 0.025, xRail, -1.14, -0.76, zb, "#EAB84E", 5);
          if (k < bays) {
            // Deep-tinted sliding stateroom glass door panel framed in brass
            const zc = zb + bayLen / 2;
            glazing.box(0.08, 0.68, bayLen - 0.36, xGlass, -0.76, zc, "#1C3F78");
            brass.box(0.09, 0.04, bayLen - 0.32, xWall + side * 0.04, -0.42, zc, "#E8B647");
          }
        }
      }
    }

    // Sculpted two-tier bulwark with varnished mahogany top rail & brass stanchion accents
    const bulwarkIn = offsetPts(hull, -0.24);
    const open = (p: P2): boolean => {
      const sp = S.sponson;
      return (p.x > 0 && p.z > sp.starboard[0] && p.z < sp.starboard[1]) || (p.x < 0 && p.z > sp.port[0] && p.z < sp.port[1]);
    };
    wall(solid, hull, [{ y0: 0, y1: 0.44, color: "#FFFDF7" }], (m) => open(m) && Math.abs(m.x) > 15);
    wall(solid, bulwarkIn, [{ y0: 0, y1: 0.44, color: "#F7F1E5" }], (m) => open(m) && Math.abs(m.x) > 15, true);

    // Rich varnished mahogany rail cap sitting atop the bulwark
    const capPos: number[] = [];
    for (let i = 0; i < hull.length; i++) {
      const j = (i + 1) % hull.length;
      const mid = { x: (hull[i].x + hull[j].x) / 2, z: (hull[i].z + hull[j].z) / 2 };
      if (open(mid) && Math.abs(mid.x) > 15) continue;
      const a = hull[i];
      const b = hull[j];
      const c = bulwarkIn[j];
      const d = bulwarkIn[i];
      for (const v of [a, d, b, b, d, c]) capPos.push(v.x, 0.47, v.z);
    }
    const capG = new THREE.BufferGeometry();
    capG.setAttribute("position", new THREE.Float32BufferAttribute(capPos, 3));
    capG.computeVertexNormals();
    wood.add(capG, "#8C4A22");
    wood.add(capG.clone().translate(0, -0.04, 0), "#7A3F1C");
    wall(wood, offsetPts(hull, 0.03), [{ y0: 0.36, y1: 0.48, color: "#7B3F1D" }], (m) => open(m) && Math.abs(m.x) > 15);
    // Thin gleaming brass trim rail slightly above the mahogany cap along the bow & stern
    let railAcc = 0;
    for (let i = 0; i < hull.length; i++) {
      const j = (i + 1) % hull.length;
      const mid = { x: (hull[i].x + hull[j].x) / 2, z: (hull[i].z + hull[j].z) / 2 };
      if (open(mid) && Math.abs(mid.x) > 15) continue;
      const segL = Math.hypot(hull[j].x - hull[i].x, hull[j].z - hull[i].z);
      railAcc += segL;
      if (railAcc >= 1.8) {
        railAcc = 0;
        const p = bulwarkIn[i];
        brass.post(0.028, 0.028, p.x, 0.46, 0.68, p.z, "#F2C14E", 5);
      }
      brass.bar(new THREE.Vector3(bulwarkIn[i].x, 0.68, bulwarkIn[i].z), new THREE.Vector3(bulwarkIn[j].x, 0.68, bulwarkIn[j].z), 0.028, "#F5C855");
    }

    // 3D brass-bezeled portholes with reflective dark marine glass along the hull topsides
    const portBezel = new THREE.TorusGeometry(0.24, 0.05, 7, 14);
    const portGlass = new THREE.CircleGeometry(0.21, 12);
    let acc = 0;
    for (let i = 0; i < hull.length; i++) {
      const j = (i + 1) % hull.length;
      acc += Math.hypot(hull[j].x - hull[i].x, hull[j].z - hull[i].z);
      if (acc < 1.85) continue;
      acc = 0;
      const n = segNormal(hull, i, ccwHull);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, 0, n.z));
      // Lower gallery porthole ring always present; upper porthole on bow/stern curves
      const isCurved = hull[i].z < -15.5 || hull[i].z > 21.0;
      const ys = isCurved ? [-0.82, -1.68] : [-1.72];
      for (const y of ys) {
        const out = 0.05 - (0.26 * -y) / 2.2;
        const px = hull[i].x + n.x * out;
        const pz = hull[i].z + n.z * out;
        const mBezel = new THREE.Matrix4().compose(new THREE.Vector3(px, y, pz), q, new THREE.Vector3(1, 1, 1));
        const mGlass = new THREE.Matrix4().compose(new THREE.Vector3(px + n.x * 0.015, y, pz + n.z * 0.015), q, new THREE.Vector3(1, 1, 1));
        brass.add(portBezel.clone(), "#F2C04C", mBezel);
        glazing.add(portGlass.clone(), "#19386B", mGlass);
      }
    }
    portBezel.dispose();
    portGlass.dispose();

    // Ornate 3D brass winged star crest at the bow prow!
    const prowStar = new THREE.ExtrudeGeometry(starShape(0.48), { depth: 0.09, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    brass.add(prowStar, "#FFD662", new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, -0.78, S.hull.bowTip - 0.06));

    // Recessed stern transom grand observation windows
    for (const wx of [-4.2, -2.1, 0, 2.1, 4.2]) {
      brass.box(1.5, 0.72, 0.08, wx, -1.78, S.hull.sternTip - 0.14, "#EAB84E");
      glazing.box(1.36, 0.58, 0.1, wx, -1.78, S.hull.sternTip - 0.12, "#1A3B70");
    }

    // Gold-framed ship nameplates on both bow flanks and across the stern
    const nameTex = nameTexture();
    textures.push(nameTex);
    const nameMat = new THREE.MeshBasicMaterial({ map: nameTex });
    const bowAt = (u: number): P2 => ({
      x: S.hull.halfX * Math.pow(1 - Math.pow(u, 1.8), 0.7),
      z: S.hull.bowStart + (S.hull.bowTip - S.hull.bowStart) * u,
    });
    for (const side of [1, -1]) {
      const a = bowAt(0.16);
      const b = bowAt(0.26);
      const mid = bowAt(0.21);
      const tx = (b.x - a.x) * side;
      const tz = b.z - a.z;
      const len = Math.hypot(tx, tz);
      const nx = (side * Math.abs(tz)) / len;
      const nz = side > 0 ? tx / len : -tx / len;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 0.88), nameMat);
      plate.position.set(side * mid.x + nx * 0.14, -1.0, mid.z + nz * 0.14);
      plate.lookAt(plate.position.x + nx, plate.position.y, plate.position.z + nz);
      plate.name = "cruise:name";
      root.add(plate);
    }
    brass.box(7.5, 1.5, 0.12, 0, -0.96, S.hull.sternTip + 0.02, "#EAB84E");
    const stern = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 1.38), nameMat);
    stern.position.set(0, -0.96, S.hull.sternTip + 0.1);
    stern.name = "cruise:name";
    root.add(stern);
  }

  // ---- main deck (varnished honey teak) -------------------------------------------------
  const teak = teakTexture();
  textures.push(teak);
  const teakMat = toon({ map: teak });
  const carpetTex = ballroomCarpetTexture();
  textures.push(carpetTex);
  const carpetMat = toon({ map: carpetTex });
  const ground = (x: number, z: number): number => groundHeight(def, x, z);

  const AREA: Record<"ballroom" | "bow" | "lounge", { box: Box; levels: number[]; wall: string; lip: string }> = {
    ballroom: { box: { x0: -13.5, x1: 13.5, z0: 18.2, z1: 28.8 }, levels: [CRUISE_H.ballroom, -CRUISE_H.step], wall: "#5C1B3D", lip: "#F2C04C" },
    bow: { box: { x0: -13, x1: 13, z0: -41.2, z1: -29.3 }, levels: [CRUISE_H.mooring, -CRUISE_H.step], wall: "#F7F3EA", lip: "#7B3F1D" },
    lounge: { box: { x0: -11.6, x1: 11.6, z0: -24.2, z1: -16.0 }, levels: [CRUISE_H.step, CRUISE_H.lounge], wall: "#FFFDF7", lip: "#F2C04C" },
  };
  const levelOutline = new Map<string, P2[][]>();
  const bowHole = sunkenLoops(ground, AREA.bow.box);
  {
    const holes = [...sunkenLoops(ground, AREA.ballroom.box), ...bowHole];
    const deck = new THREE.Mesh(worldUv(cap(offsetPts(hull, -0.2), 0, holes), 2.8, true), teakMat);
    deck.name = "cruise:teak-deck";
    deck.receiveShadow = true;
    root.add(deck);

    // Lifeboat sponsons: teak platforms on sculpted brackets with brass-capped safety rails
    const sp = S.sponson;
    for (const [side, zr] of [[1, sp.starboard], [-1, sp.port]] as const) {
      const x0 = side * (sp.x0 - 0.4);
      const x1 = side * sp.x1;
      const pts: P2[] = [
        { x: Math.min(x0, x1), z: zr[0] },
        { x: Math.max(x0, x1), z: zr[0] },
        { x: Math.max(x0, x1), z: zr[1] },
        { x: Math.min(x0, x1), z: zr[1] },
      ];
      const top = new THREE.Mesh(worldUv(cap(pts, 0), 2.8, true), teakMat);
      top.receiveShadow = true;
      top.name = "cruise:teak-sponson";
      root.add(top);
      solid.box(Math.abs(x1 - x0), 0.56, zr[1] - zr[0], (x0 + x1) / 2, -0.3, (zr[0] + zr[1]) / 2, "#FFFDF7");
      brass.box(0.08, 0.08, zr[1] - zr[0], x1 + side * 0.02, -0.06, (zr[0] + zr[1]) / 2, "#F2C04C");
      for (let z = zr[0] + 0.6; z < zr[1]; z += 2.4) {
        solid.add(
          new THREE.CylinderGeometry(0.18, 0.16, 2.7, 7),
          "#F6F2E8",
          new THREE.Matrix4().makeRotationZ(side * 0.75).setPosition(side * (S.hull.halfX + 1.6), -1.45, z)
        );
      }
      for (let z = zr[0] + 0.2; z <= zr[1] - 0.1; z += 0.9) solid.post(0.048, 0.048, x1 - side * 0.12, 0, 0.78, z, "#FFFDF7", 6);
      brass.bar(new THREE.Vector3(x1 - side * 0.12, 0.8, zr[0] + 0.2), new THREE.Vector3(x1 - side * 0.12, 0.8, zr[1] - 0.1), 0.055, "#F4C44E");
      brass.bar(new THREE.Vector3(x1 - side * 0.12, 0.42, zr[0] + 0.2), new THREE.Vector3(x1 - side * 0.12, 0.42, zr[1] - 0.1), 0.025, "#E8B647");
      for (const z of [zr[0], zr[1]]) brass.bar(new THREE.Vector3(side * S.hull.halfX, 0.8, z), new THREE.Vector3(x1 - side * 0.12, 0.8, z), 0.055, "#F4C44E");
    }
  }

  // ---- split levels: floors and step risers, traced from the terrain --------------------
  const B = S.ballroom;
  const DANCE = { n: 6, m: 3, tile: 1.15, z: B.z + 0.35 };
  const dancePts: P2[] = [
    { x: (-DANCE.n / 2) * DANCE.tile, z: DANCE.z - (DANCE.m / 2) * DANCE.tile },
    { x: (DANCE.n / 2) * DANCE.tile, z: DANCE.z - (DANCE.m / 2) * DANCE.tile },
    { x: (DANCE.n / 2) * DANCE.tile, z: DANCE.z + (DANCE.m / 2) * DANCE.tile },
    { x: (-DANCE.n / 2) * DANCE.tile, z: DANCE.z + (DANCE.m / 2) * DANCE.tile },
  ];
  for (const [name, area] of Object.entries(AREA)) {
    for (const h of area.levels) {
      const loops = levelLoops(ground, area.box, h);
      if (!loops.length) continue;
      levelOutline.set(`${name}:${h}`, loops);
      const carpet = name === "ballroom" && h === CRUISE_H.ballroom;
      const geo = floorGeometry(carpet ? [...loops, dancePts.slice().reverse()] : loops, h);
      if (geo) {
        const uvGeo = worldUv(geo, carpet ? 3.2 : 2.8, !carpet);
        const floor = new THREE.Mesh(uvGeo, carpet ? carpetMat : teakMat);
        floor.name = carpet ? "cruise:carpet-ballroom" : `cruise:teak-level-${name}`;
        floor.receiveShadow = true;
        root.add(floor);
      }
      const { body, lip } = riserGeometry(risers(ground, loops, h));
      if (body.getAttribute("position").count) solid.add(body, area.wall);
      if (lip.getAttribute("position").count) {
        if (area.lip === "#F2C04C") brass.add(lip, area.lip);
        else wood.add(lip, area.lip);
      }
    }
  }
  // Brass-and-white safety balustrade round the drop into the mooring deck
  {
    const sp = (i: number): P2 => ({ x: def.spaces[i].x, z: def.spaces[i].y });
    const steps: Array<[P2, P2]> = [[sp(14), sp(15)], [sp(22), sp(23)]];
    const near = (m: P2, a: P2, b: P2): number => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const u = Math.max(0, Math.min(1, ((m.x - a.x) * dx + (m.z - a.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(a.x + dx * u - m.x, a.z + dz * u - m.z);
    };
    const railed = (m: P2): boolean => m.z > S.mooringZ - 0.3 && !steps.some(([a, b]) => near(m, a, b) < 1.5);
    for (const loop of bowHole) {
      const edge = offsetPts(loop, 0.12);
      let acc = 0;
      for (let i = 0; i < edge.length; i++) {
        const p = edge[i];
        const q = edge[(i + 1) % edge.length];
        if (!railed({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 })) continue;
        acc += Math.hypot(q.x - p.x, q.z - p.z);
        if (acc >= 0.85) {
          acc = 0;
          solid.post(0.045, 0.045, p.x, 0, 0.64, p.z, "#FFFDF7", 6);
        }
        brass.bar(new THREE.Vector3(p.x, 0.66, p.z), new THREE.Vector3(q.x, 0.66, q.z), 0.048, "#F2C14E");
        solid.bar(new THREE.Vector3(p.x, 0.34, p.z), new THREE.Vector3(q.x, 0.34, q.z), 0.028, "#FFFDF7");
      }
    }
  }

  // ---- sculpted superstructure blocks with real 3D overhangs & recessed glazing ---------
  const buildLayeredWall = (pts: P2[], h: number, skip?: (mid: P2) => boolean): void => {
    const innerPts = offsetPts(pts, -0.14);
    const eavePts = offsetPts(pts, 0.18);
    // Lower crisp white coaming + brass chair-rail molding
    wall(solid, pts, [{ y0: 0, y1: h * 0.33, color: "#FFFDF7" }], skip);
    wall(brass, offsetPts(pts, 0.02), [{ y0: h * 0.31, y1: h * 0.35, color: "#F2C04C" }], skip);
    // Recessed dark reflective marine glazing band (casts authentic architectural shadow!)
    wall(glazing, innerPts, [{ y0: h * 0.33, y1: h * 0.72, color: "#1B3F77" }], skip);
    // Upper frieze + overhanging sunlit cornice brow
    wall(solid, pts, [{ y0: h * 0.72, y1: h, color: "#FFFDF7" }], skip);
    wall(solid, eavePts, [{ y0: h - 0.14, y1: h + 0.02, color: "#FFFDF7" }], skip);
    wall(brass, offsetPts(eavePts, 0.02), [{ y0: h - 0.15, y1: h - 0.09, color: "#F4C44E" }], skip);
    // Vertical architectural pilasters framing the recessed window bays
    let pAcc = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      if (skip?.(mid)) continue;
      pAcc += Math.hypot(q.x - p.x, q.z - p.z);
      if (pAcc >= 1.55) {
        pAcc = 0;
        solid.post(0.09, 0.09, p.x, h * 0.3, h * 0.76, p.z, "#FFFDF7", 6);
      }
    }
  };

  // Lido Deck: travertine resort stone deck, deep mosaic pool, cabanas, buffet & waterslide
  const st = S.stairs;
  let lidoPts = roundRectPts(S.lido, 0.25);
  const inner = Math.abs(st[0].x1);
  const notchZ = (a: number, b: number): [number, number] => [Math.min(st[a].z, st[b].z) - st[a].w / 2, Math.max(st[a].z, st[b].z) + st[a].w / 2];
  const notches: Array<[1 | -1, [number, number]]> = [
    [1, notchZ(0, 1)],
    [1, notchZ(2, 3)],
    [-1, notchZ(4, 5)],
    [-1, notchZ(6, 7)],
  ];
  for (const [side, [z0, z1]] of notches) lidoPts = notch(lidoPts, side, inner, z0, z1);
  const poolPts = roundRectPts(S.pool, 0.2);
  const lidoTex = lidoTexture();
  textures.push(lidoTex);
  {
    const top = new THREE.Mesh(worldUv(cap(lidoPts, lidoH, [poolPts]), 2.6), toon({ map: lidoTex }));
    top.name = "cruise:lido-stone";
    top.receiveShadow = true;
    root.add(top);

    const inNotch = (m: P2): boolean =>
      notches.some(([side, [z0, z1]]) => Math.sign(m.x) === side && Math.abs(m.x) < inner + 0.6 && m.z > z0 - 0.05 && m.z < z1 + 0.05);
    buildLayeredWall(lidoPts, lidoH, inNotch);

    // Deep recessed mosaic pool basin (lidoH - 1.05) + chamfered travertine coping rim!
    const POOL_DEPTH = 1.05;
    const poolFloorY = lidoH - POOL_DEPTH;
    wall(solid, poolPts, [
      { y0: poolFloorY, y1: lidoH - 0.22, color: "#28A3D6" },
      { y0: lidoH - 0.22, y1: lidoH, color: "#E6F7FF" },
    ], undefined, true);
    // Warm cream chamfered coping stone lip edging the pool
    const copingOut = offsetPts(poolPts, 0.34);
    const copingGeo = cap(copingOut, lidoH + 0.025, [poolPts]);
    solid.add(copingGeo, "#F9F1E4");
    wall(solid, copingOut, [{ y0: lidoH, y1: lidoH + 0.025, color: "#E2D5C0" }]);

    // Mosaic ceramic tiled pool floor + submerged steps + inlaid brass compass star
    const mosaicTex = poolMosaicTexture();
    textures.push(mosaicTex);
    const poolFloor = new THREE.Mesh(worldUv(cap(poolPts, poolFloorY), 2.0), toon({ map: mosaicTex }));
    poolFloor.name = "cruise:pool-floor";
    root.add(poolFloor);

    // Submerged travertine swim-out steps at the pool's bow end
    const stepZ = S.pool.z - S.pool.hz + 0.42;
    solid.box(3.2, 0.3, 0.65, 0, poolFloorY + 0.15, stepZ + 0.55, "#5EC8E8");
    solid.box(2.8, 0.56, 0.55, 0, poolFloorY + 0.28, stepZ + 0.08, "#8AE0F5");
    // Inlaid golden star medallion shimmering on the pool floor
    const poolStarGeo = new THREE.ShapeGeometry(starShape(1.1));
    poolStarGeo.rotateX(-Math.PI / 2);
    brass.add(poolStarGeo, "#F6CA5E", new THREE.Matrix4().makeTranslation(0, poolFloorY + 0.02, S.pool.z + 1.8));

    // Gleaming brass chrome pool entry ladders on both sides
    for (const side of [-1, 1]) {
      const lx = side * (S.pool.hx - 0.08);
      const lz = S.pool.z + 2.3;
      for (const dz of [-0.28, 0.28]) {
        brass.post(0.032, 0.032, lx, poolFloorY + 0.15, lidoH + 0.55, lz + dz, "#F4C44E", 6);
        brass.bar(new THREE.Vector3(lx, lidoH + 0.55, lz + dz), new THREE.Vector3(lx + side * 0.34, lidoH + 0.55, lz + dz), 0.032, "#F4C44E");
        brass.post(0.032, 0.032, lx + side * 0.34, lidoH, lidoH + 0.55, lz + dz, "#F4C44E", 6);
      }
      for (const ry of [lidoH - 0.18, lidoH - 0.52]) {
        brass.bar(new THREE.Vector3(lx, ry, lz - 0.28), new THREE.Vector3(lx, ry, lz + 0.28), 0.028, "#FFF4D2");
      }
    }

    // Lido glass-and-brass perimeter balustrade, open at the stairways
    const nearStairs = (v: P2): boolean =>
      notches.some(([side, [z0, z1]]) => Math.sign(v.x) === side && Math.abs(v.x) > inner - 0.5 && v.z > z0 - 0.4 && v.z < z1 + 0.4);
    let acc = 0;
    const edge = offsetPts(lidoPts, -0.15);
    for (let i = 0; i < edge.length; i++) {
      const j = (i + 1) % edge.length;
      const p = edge[i];
      const q = edge[j];
      acc += Math.hypot(q.x - p.x, q.z - p.z);
      if (nearStairs(p)) continue;
      if (acc >= 0.9) {
        acc = 0;
        solid.post(0.045, 0.045, p.x, lidoH, lidoH + 0.72, p.z, "#FFFDF7", 6);
      }
      if (!nearStairs(q)) {
        brass.bar(new THREE.Vector3(p.x, lidoH + 0.74, p.z), new THREE.Vector3(q.x, lidoH + 0.74, q.z), 0.048, "#F4C44E");
        brass.bar(new THREE.Vector3(p.x, lidoH + 0.38, p.z), new THREE.Vector3(q.x, lidoH + 0.38, q.z), 0.022, "#E8B647");
      }
    }
  }

  // Translucent caustic Lido Pool water + footbridge
  const poolWater = createLuxuryPoolWater(poolPts, lidoH - 0.2, { name: "cruise:pool-water" });
  root.add(poolWater.mesh);
  skyListeners.push((top, horizon) => poolWater.setSky(top, horizon));
  {
    const bz = S.poolBridge.z;
    const bw = S.poolBridge.w;
    const span = S.pool.hx + 0.6;
    const bridge = new THREE.Mesh(
      worldUv(
        cap(
          [
            { x: -span, z: bz - bw / 2 },
            { x: span, z: bz - bw / 2 },
            { x: span, z: bz + bw / 2 },
            { x: -span, z: bz + bw / 2 },
          ],
          lidoH + 0.004
        ),
        2.6,
        true
      ),
      teakMat
    );
    bridge.receiveShadow = true;
    bridge.name = "cruise:teak-pool-bridge";
    root.add(bridge);
    solid.box(span * 2, 0.24, bw, 0, lidoH - 0.12, bz, "#FFFDF7");
    brass.box(span * 2, 0.06, bw + 0.04, 0, lidoH - 0.02, bz, "#F2C04C");
    for (const side of [-1, 1]) {
      const z = bz + side * (bw / 2 - 0.06);
      for (let x = -span + 0.3; x <= span; x += 1.05) solid.post(0.042, 0.042, x, lidoH, lidoH + 0.62, z, "#FFFDF7", 6);
      brass.bar(new THREE.Vector3(-span + 0.3, lidoH + 0.64, z), new THREE.Vector3(span - 0.3, lidoH + 0.64, z), 0.052, "#F4C44E");
    }
  }

  // Grand Stairways: varnished teak treads, gleaming brass nosings & double handrails
  for (let k = 0; k < st.length; k += 2) {
    const a = st[k];
    const b = st[k + 1];
    const z0 = Math.min(a.z, b.z) - a.w / 2;
    const z1 = Math.max(a.z, b.z) + a.w / 2;
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const u0 = i / steps;
      const u1 = (i + 1) / steps;
      const xa = a.x0 + (a.x1 - a.x0) * u0;
      const xb = a.x0 + (a.x1 - a.x0) * u1;
      const h = (lidoH * (i + 1)) / steps;
      wood.box(Math.abs(xb - xa) + 0.02, h, z1 - z0 - 0.2, (xa + xb) / 2, h / 2, (z0 + z1) / 2, i % 2 ? "#C88C52" : "#B47840");
      brass.box(0.04, 0.04, z1 - z0 - 0.22, xa, h - 0.01, (z0 + z1) / 2, "#F2C04C");
    }
    for (const z of [z0 + 0.06, (z0 + z1) / 2, z1 - 0.06]) {
      brass.bar(new THREE.Vector3(a.x0, 0.86, z), new THREE.Vector3(a.x1, lidoH + 0.86, z), 0.055, "#F5C855");
      brass.bar(new THREE.Vector3(a.x0, 0.48, z), new THREE.Vector3(a.x1, lidoH + 0.48, z), 0.025, "#E8B647");
      brass.post(0.055, 0.055, a.x0, 0, 0.88, z, "#EAB84E", 8);
      brass.add(new THREE.SphereGeometry(0.095, 8, 6), "#FFD662", new THREE.Matrix4().makeTranslation(a.x0, 0.92, z));
    }
    for (const z of [z0, z1]) solid.bar(new THREE.Vector3(a.x0, 0.12, z), new THREE.Vector3(a.x1, lidoH + 0.12, z), 0.13, "#FFFDF7");
  }

  // ---- Grand Navigation Bridge (cantilevered wings, visor brow, SATCOM radomes) ----------
  const BH = CRUISE_H.bridge;
  {
    const pts = roundRectPts(S.bridge, 0.3);
    buildLayeredWall(pts, BH);
    solid.add(cap(pts, BH), "#F6F1E6");

    // Sculpted wheelhouse deck with overhanging sun visor & deep panoramic marine glass
    const wh: RoundRect = { x: 0, z: S.bridge.z + 0.55, hx: 5.0, hz: 1.55, r: 0.75 };
    const whPts = roundRectPts(wh, 0.2);
    wall(solid, whPts, [{ y0: BH, y1: BH + 0.56, color: "#FFFDF7" }]);
    wall(brass, offsetPts(whPts, 0.03), [{ y0: BH + 0.52, y1: BH + 0.59, color: "#F2C04C" }]);
    wall(glazing, offsetPts(whPts, -0.1), [{ y0: BH + 0.56, y1: BH + 1.48, color: "#153263" }]);
    // Mullion pillars across the panoramic bridge windows
    for (let x = -4.2; x <= 4.21; x += 1.4) {
      solid.post(0.06, 0.06, x, BH + 0.54, BH + 1.5, wh.z - wh.hz + 0.04, "#FFFDF7", 5);
    }
    // Deep overhanging aerodynamic visor roof
    const roofPts = offsetPts(whPts, 0.42);
    wall(solid, roofPts, [{ y0: BH + 1.48, y1: BH + 1.94, color: "#FFFDF7" }]);
    solid.add(cap(roofPts, BH + 1.94), "#F9F5EC");
    wall(brass, offsetPts(roofPts, 0.04), [{ y0: BH + 1.66, y1: BH + 1.74, color: "#F5C855" }]);

    // Cantilevered Port & Starboard Navigation Bridge Wings with glass fronts & underside brackets
    for (const side of [-1, 1]) {
      const wx = side * 6.95;
      const wz = S.bridge.z - 0.15;
      solid.box(3.4, 0.22, 1.85, wx, BH + 0.11, wz, "#FFFDF7");
      solid.box(3.1, 0.45, 1.7, wx, BH + 0.42, wz, "#FFFDF7");
      glazing.box(2.9, 0.58, 1.55, wx, BH + 0.92, wz, "#163569");
      solid.box(3.35, 0.16, 1.9, wx, BH + 1.28, wz, "#FFFDF7");
      // Sculpted diagonal wing support strut
      solid.bar(new THREE.Vector3(side * 5.0, BH - 0.85, wz), new THREE.Vector3(side * 8.1, BH + 0.06, wz), 0.16, "#F4EFE4");
      // Port (red) / Starboard (green) navigation sidelight housing
      solid.box(0.28, 0.24, 0.36, side * 8.65, BH + 0.95, wz - 0.3, side > 0 ? "#1BD47A" : "#F23A4B");
    }

    // Bridge terrace brass railing
    const edge = offsetPts(pts, -0.16);
    for (let i = 0; i < edge.length; i += 2) {
      const p = edge[i];
      const q = edge[(i + 2) % edge.length];
      solid.post(0.038, 0.038, p.x, BH, BH + 0.62, p.z, "#FFFDF7", 5);
      brass.bar(new THREE.Vector3(p.x, BH + 0.64, p.z), new THREE.Vector3(q.x, BH + 0.64, q.z), 0.036, "#F4C44E");
    }

    // Twin luxury white SATCOM radar radome spheres on pedestals atop the bridge roof
    for (const side of [-1, 1]) {
      solid.post(0.28, 0.22, side * 3.1, BH + 1.94, BH + 2.38, wh.z, "#EAE4D8", 10);
      solid.add(new THREE.SphereGeometry(0.68, 16, 12), "#FFFDF7", new THREE.Matrix4().makeTranslation(side * 3.1, BH + 2.95, wh.z));
      brass.add(new THREE.TorusGeometry(0.68, 0.025, 6, 20), "#E8B647", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(side * 3.1, BH + 2.95, wh.z));
    }

    // Aerodynamic raked central radar mast + yardarm + twin gleaming brass air horns
    solid.bar(new THREE.Vector3(-0.7, BH + 1.94, wh.z + 0.3), new THREE.Vector3(0, BH + 4.55, wh.z - 0.1), 0.14, "#FFFDF7");
    solid.bar(new THREE.Vector3(0.7, BH + 1.94, wh.z + 0.3), new THREE.Vector3(0, BH + 4.55, wh.z - 0.1), 0.14, "#FFFDF7");
    solid.box(2.2, 0.1, 0.12, 0, BH + 3.65, wh.z + 0.02, "#FFFDF7");
    brass.add(new THREE.SphereGeometry(0.14, 10, 8), "#FFD662", new THREE.Matrix4().makeTranslation(0, BH + 4.78, wh.z - 0.1));
    for (const hx of [1.45, 1.9]) {
      brass.post(0.14, 0.24, hx, BH + 1.94, BH + 2.58, wh.z - 0.2, "#F4C44E", 10);
    }
  }
  const radar = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.18, 0.32), toon({ color: "#F2C04C" }));
  radar.position.set(0, BH + 4.62, S.bridge.z + 0.45);
  radar.name = "cruise:radar";
  root.add(radar);
  props.push({ root: radar, update: (t) => (radar.rotation.y = t * 1.4) });

  // ---- Sculpted Winged Luxury Twin Funnels + Conservatory Skylight -----------------------
  const FH = CRUISE_H.funnel;
  const funnels: THREE.Vector3[] = [];
  {
    const pts = roundRectPts(S.funnelDeck, 0.3);
    buildLayeredWall(pts, FH);
    solid.add(cap(pts, FH), "#F6F1E6");
    // Brass perimeter rail on the funnel sun deck
    const fEdge = offsetPts(pts, -0.16);
    for (let i = 0; i < fEdge.length; i += 2) {
      const p = fEdge[i];
      const q = fEdge[(i + 2) % fEdge.length];
      solid.post(0.036, 0.036, p.x, FH, FH + 0.56, p.z, "#FFFDF7", 5);
      brass.bar(new THREE.Vector3(p.x, FH + 0.58, p.z), new THREE.Vector3(q.x, FH + 0.58, q.z), 0.034, "#F4C44E");
    }

    const funnelGeo = (): THREE.BufferGeometry => {
      const g = new THREE.CylinderGeometry(1.18, 1.52, 4.2, 22, 4);
      g.scale(1.0, 1, 1.42);
      g.translate(0, 2.1, 0);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + p.getY(i) * 0.17);
      g.computeVertexNormals();
      return g;
    };
    for (const z of [S.funnelDeck.z - 1.65, S.funnelDeck.z + 1.85]) {
      // Sculpted white plinth collar at the base of each funnel
      const plinth = new THREE.CylinderGeometry(1.56, 1.72, 0.5, 20);
      plinth.scale(1.04, 1, 1.44);
      solid.add(plinth, "#FFFDF7", new THREE.Matrix4().makeTranslation(0, FH + 0.25, z));

      // Sleek crimson raked ocean-liner funnel body
      solid.add(funnelGeo(), "#C9263C", new THREE.Matrix4().makeTranslation(0, FH, z));

      // Swept aerodynamic side wing fins (classic flagship luxury liner silhouette!)
      for (const side of [-1, 1]) {
        const wingM = new THREE.Matrix4()
          .makeTranslation(side * 1.48, FH + 3.25, z + 3.25 * 0.17 + 0.15)
          .multiply(new THREE.Matrix4().makeRotationZ(side * -0.18));
        solid.add(new THREE.BoxGeometry(0.95, 0.16, 1.35), "#FFFDF7", wingM);
        brass.add(new THREE.BoxGeometry(0.98, 0.05, 0.12), "#F5C855", wingM.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.09, -0.62)));
      }

      // Twin gleaming gold bands + crisp white band + recessed dark flue housing twin exhaust pipes
      const whiteBand = new THREE.CylinderGeometry(1.25, 1.3, 0.56, 22);
      whiteBand.scale(1.02, 1, 1.44);
      solid.add(whiteBand, "#FFFDF7", new THREE.Matrix4().makeTranslation(0, FH + 3.1, z + 3.1 * 0.17));
      for (const by of [2.76, 3.42]) {
        const gBand = new THREE.CylinderGeometry(1.24, 1.26, 0.13, 22);
        gBand.scale(1.04, 1, 1.46);
        brass.add(gBand, "#F5C855", new THREE.Matrix4().makeTranslation(0, FH + by, z + by * 0.17));
      }
      const crown = new THREE.CylinderGeometry(1.18, 1.2, 0.42, 22);
      crown.scale(1.02, 1, 1.44);
      glazing.add(crown, "#181C30", new THREE.Matrix4().makeTranslation(0, FH + 4.02, z + 4.02 * 0.17));
      // Twin brushed-steel exhaust stacks inside the recessed flue crown
      for (const dz of [-0.45, 0.45]) {
        brass.post(0.28, 0.24, 0, FH + 4.05, FH + 4.46, z + 4.15 * 0.17 + dz, "#C8D3E0", 12);
      }

      // 3D beveled gold star medallion on both flanks
      const starGeo = new THREE.ExtrudeGeometry(starShape(0.6), { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
      for (const side of [-1, 1]) {
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(side * 1.4, FH + 1.85, z + 1.85 * 0.17),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, side * (Math.PI / 2), 0)),
          new THREE.Vector3(1, 1, 1)
        );
        brass.add(starGeo.clone(), "#FFD662", m);
      }
      starGeo.dispose();
      funnels.push(new THREE.Vector3(0, FH + 4.5, z + 4.4 * 0.17));
    }
  }

  // ---- Grand Ballroom Floor, Stage Platform & Glowing Jewel Dance Floor ------------------
  {
    const floorH = CRUISE_H.ballroom;
    const { n: N, m: M, tile } = DANCE;
    // Gleaming brass dance-floor curb border + jewel-toned animated dance tiles
    brass.add(cap(offsetPts(dancePts, 0.18), floorH - 0.008, [dancePts]), "#F4C44E");
    solid.add(cap(dancePts, floorH - 0.03), "#16122A");
    const floor = new THREE.InstancedMesh(new THREE.BoxGeometry(tile - 0.1, 0.04, tile - 0.1), new THREE.MeshBasicMaterial({ color: palette.white }), N * M);
    floor.name = "cruise:dance-floor";
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        floor.setMatrixAt(i * M + j, m4.makeTranslation((i - (N - 1) / 2) * tile, floorH - 0.015, DANCE.z + (j - (M - 1) / 2) * tile));
      }
    }
    const lights = ["#FF5FA2", "#47DCFF", "#3EEBB4", "#FFD859", "#9D6BFF"].map((c) => new THREE.Color(c));
    const col = new THREE.Color();
    let beat = -1;
    const paintFloor = (k: number): void => {
      for (let i = 0; i < N * M; i++) floor.setColorAt(i, col.copy(lights[(i * 7 + k * 3 + ((i / M) | 0)) % lights.length]));
      if (floor.instanceColor) floor.instanceColor.needsUpdate = true;
    };
    paintFloor(0);
    root.add(floor);
    props.push({
      root: floor,
      update: (t) => {
        const k = Math.floor(t * 2.2);
        if (k !== beat) {
          beat = k;
          paintFloor(k);
        }
      },
    });
    // Varnished mahogany stage riser with gleaming brass apron & footlight sconces
    const stageZ = B.z + B.hz - 0.92;
    wood.box(6.6, 0.44, 1.56, 0, floorH + 0.22, stageZ, "#6E3B20");
    brass.box(6.76, 0.07, 1.66, 0, floorH + 0.46, stageZ, "#F4C44E");
    for (let x = -2.8; x <= 2.81; x += 0.8) {
      brass.post(0.09, 0.09, x, floorH + 0.48, floorH + 0.58, stageZ - 0.72, "#FFD55C", 8);
    }

    // Gleaming brass overhead truss & multi-faceted crystal disco ball over the stage
    const discoZ = B.z + B.hz - 0.36;
    for (const side of [-1, 1]) brass.post(0.09, 0.09, side * 2.6, floorH, 2.95, discoZ, "#E8B647", 8);
    brass.bar(new THREE.Vector3(-2.6, 2.95, discoZ), new THREE.Vector3(2.6, 2.95, discoZ), 0.09, "#F4C44E");
    const ballGeo = new THREE.IcosahedronGeometry(0.56, 2).toNonIndexed();
    ballGeo.computeVertexNormals();
    const ballMat = new THREE.MeshStandardMaterial({
      color: "#F2F7FF",
      metalness: 0.96,
      roughness: 0.1,
      envMapIntensity: 1.4,
    });
    ballMat.userData.sspKeepMaterial = true;
    const ball = new THREE.Mesh(ballGeo, ballMat);
    ball.position.set(0, 2.28, discoZ);
    ball.name = "cruise:disco-ball";
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.65, 5), toon({ color: "#E8B647" }));
    wire.position.set(0, 2.62, discoZ);
    root.add(ball, wire);
    props.push({ root: ball, update: (t) => (ball.rotation.y = t * 0.9) });
  }

  // ---- forecastle, mooring deck and stern yacht fittings --------------------------------
  {
    // Tapered white foremast with varnished mahogany crow's nest, brass yardarm tips & masthead light
    const mz = -30.6;
    solid.post(0.22, 0.12, 0, 0, 8.8, mz, "#FFFDF7", 10);
    brass.post(0.26, 0.24, 0, 0, 0.35, mz, "#E8B647", 10);
    wood.post(0.58, 0.54, 0, 6.2, 6.76, mz, "#7B4223", 12);
    brass.add(new THREE.TorusGeometry(0.58, 0.04, 6, 16), "#F4C44E", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 6.78, mz));
    solid.box(3.8, 0.11, 0.11, 0, 7.65, mz, "#FFFDF7");
    brass.add(new THREE.SphereGeometry(0.16, 10, 8), "#FFD662", new THREE.Matrix4().makeTranslation(0, 8.95, mz));

    // Mooring deck: brass-capped windlasses, heavy anchor chains, hawse pipes, bollards & anchors
    const mf = CRUISE_H.mooring;
    const clear = (x: number, z: number, r: number): boolean => !def.spaces.some((sp) => Math.hypot(sp.x - x, sp.y - z) < r + 1.3);
    for (const side of [-1, 1]) {
      const wx = side * 1.9;
      const wz = -37.0;
      solid.post(0.48, 0.42, wx, mf, mf + 0.64, wz, "#1D2446", 14);
      brass.post(0.52, 0.52, wx, mf + 0.64, mf + 0.78, wz, "#F4C44E", 14);
      brass.post(0.15, 0.15, wx, mf + 0.78, mf + 0.98, wz, "#FFD55C", 10);

      const hx = side * 6.0;
      const hz = -36.1;
      const steps = 14;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const x = wx + (hx - wx) * u;
        const z = wz + (hz - wz) * u;
        const ring = new THREE.TorusGeometry(0.11, 0.036, 5, 8);
        solid.add(
          ring,
          "#3B3D52",
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, mf + 0.06, z),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(k % 2 ? Math.PI / 2 : 0, Math.atan2(hx - wx, hz - wz), 0)),
            new THREE.Vector3(1, 1, 1)
          )
        );
      }
      brass.post(0.24, 0.28, hx, mf, mf + 0.32, hz, "#C8D2DE", 12);

      for (const [bx, bz] of [[side * 8.9, -33.4], [side * 7.0, -35.8]] as const) {
        if (!clear(bx, bz, 0.4)) continue;
        for (const dz of [-0.28, 0.28]) {
          solid.post(0.15, 0.15, bx, mf, mf + 0.42, bz + dz, "#1E2547", 10);
          brass.post(0.21, 0.21, bx, mf + 0.42, mf + 0.52, bz + dz, "#F2C04C", 10);
        }
      }
      // Heavy anchor nestled against the flared bow
      const az = -27;
      const u = (az - S.hull.bowStart) / (S.hull.bowTip - S.hull.bowStart);
      const ax = side * S.hull.halfX * Math.pow(1 - Math.pow(u, 1.8), 0.7);
      solid.box(0.2, 1.6, 0.2, ax + side * 0.14, -1.0, az, "#272C40");
      brass.add(new THREE.TorusGeometry(0.18, 0.05, 6, 12), "#E8B647", new THREE.Matrix4().makeTranslation(ax + side * 0.14, -0.22, az));
      solid.add(new THREE.TorusGeometry(0.58, 0.12, 7, 14, Math.PI), "#272C40", new THREE.Matrix4().makeRotationZ(Math.PI).setPosition(ax + side * 0.14, -1.65, az));
    }
    for (let k = 0; k < 3; k++) {
      wood.add(new THREE.TorusGeometry(0.42 - k * 0.1, 0.07, 6, 16), "#C89B62", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, mf + 0.07 + k * 0.1, -38.4));
    }
    // Jackstaff & stern flagpole with gleaming brass ball finials
    solid.post(0.06, 0.05, 0, mf, 3.2, S.hull.bowTip + 0.9, "#FFFDF7", 8);
    brass.add(new THREE.SphereGeometry(0.11, 8, 6), "#FFD662", new THREE.Matrix4().makeTranslation(0, 3.26, S.hull.bowTip + 0.9));
    solid.post(0.08, 0.06, 0, 0.4, 4.7, S.hull.sternTip - 0.9, "#FFFDF7", 8);
    brass.add(new THREE.SphereGeometry(0.13, 8, 6), "#FFD662", new THREE.Matrix4().makeTranslation(0, 4.78, S.hull.sternTip - 0.9));

    // Classic marine life rings with crisp white bands on the promenade rails
    for (const [x, z] of [[16.9, -14.6], [-16.9, -14.6], [16.9, 15.6], [-16.9, 15.6], [9, 32.6], [-9, 32.6]] as const) {
      const ring = new THREE.TorusGeometry(0.36, 0.12, 8, 16);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0.56, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.abs(x) > 12 ? Math.PI / 2 : 0, 0)),
        new THREE.Vector3(1, 1, 1)
      );
      solid.add(ring, palette.lifeboat, m);
    }
  }

  // Waving royal-blue & gold star ensign flags
  {
    const flagGeo = new THREE.PlaneGeometry(1.75, 1.05, 8, 1);
    flagGeo.translate(0.875, 0, 0);
    const flagTex = canvasTex(64, 40, (ctx) => {
      ctx.fillStyle = "#1B3D8C";
      ctx.fillRect(0, 0, 64, 40);
      ctx.strokeStyle = "#F5CB5C";
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, 58, 34);
      ctx.fillStyle = "#FFD65A";
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 5.5 : 13;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(32 + Math.cos(a) * r, 20 + Math.sin(a) * r);
      }
      ctx.fill();
    });
    textures.push(flagTex);
    const flagMat = toon({ map: flagTex, side: THREE.DoubleSide });
    const base = flagGeo.getAttribute("position").array.slice();
    for (const [z, y, s] of [[S.hull.sternTip - 0.9, 4.18, 1], [S.hull.bowTip + 0.9, 2.85, 0.6]] as const) {
      const flag = new THREE.Mesh(flagGeo.clone(), flagMat);
      flag.position.set(0.06, y, z);
      flag.rotation.y = Math.PI / 2;
      flag.scale.setScalar(s);
      flag.name = "cruise:flag";
      root.add(flag);
      const pos = flag.geometry.getAttribute("position");
      const ph = z * 0.3;
      props.push({
        root: flag,
        update: (t) => {
          for (let i = 0; i < pos.count; i++) {
            const x = base[i * 3];
            pos.setZ(i, Math.sin(t * 5 + x * 3 + ph) * 0.12 * x);
          }
          pos.needsUpdate = true;
        },
      });
    }
    flagGeo.dispose();
  }

  // ---- sleek luxury tenders / lifeboats on davits ---------------------------------------
  {
    const sp = S.sponson;
    const boatBody = (): THREE.BufferGeometry => {
      const g = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      g.scale(0.86, 0.76, 1.72);
      return g;
    };
    for (const [side, zr] of [[1, sp.starboard], [-1, sp.port]] as const) {
      const count = 4;
      for (let k = 0; k < count; k++) {
        const z = zr[0] + 1.9 + ((zr[1] - zr[0] - 3.8) * k) / (count - 1);
        const x = side * (sp.x1 + 1.35);
        const y = 0.5;
        solid.add(boatBody(), "#F77420", new THREE.Matrix4().makeRotationX(Math.PI).setPosition(x, y, z));
        const canopy = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        canopy.scale(0.79, 0.44, 1.56);
        solid.add(canopy, "#FFFDF7", new THREE.Matrix4().makeTranslation(x, y + 0.02, z));
        // Sleek dark tender window strip + crisp rub-rail
        glazing.box(1.58, 0.14, 1.7, x, y + 0.18, z, "#1A3C70");
        solid.box(1.74, 0.12, 3.34, x, y, z, "#FFFDF7");
        for (const dz of [-1.1, 1.1]) {
          const foot = new THREE.Vector3(side * (sp.x1 - 0.2), 0, z + dz);
          const knee = new THREE.Vector3(side * (sp.x1 + 0.2), 1.92, z + dz);
          const tip = new THREE.Vector3(x, 1.78, z + dz);
          solid.bar(foot, knee, 0.095, "#E8ECEF");
          solid.bar(knee, tip, 0.085, "#E8ECEF");
          brass.bar(tip, new THREE.Vector3(x, y + 0.36, z + dz), 0.026, "#D8A43C");
        }
      }
    }
  }

  // ---- luxury resort loungers, four-poster cabanas, Lido buffet pavilion & waterslide ---
  {
    const occupied = (x: number, z: number, r: number): boolean =>
      def.spaces.some((s) => Math.hypot(s.x - x, s.y - z) < r + 1.25);

    const lounger = (x: number, y: number, z: number, yaw: number, color: string): void => {
      const m = (dx: number, dy: number, dz: number, rx = 0) =>
        new THREE.Matrix4()
          .makeRotationY(yaw)
          .multiply(new THREE.Matrix4().makeTranslation(dx, dy, dz))
          .multiply(new THREE.Matrix4().makeRotationX(rx))
          .premultiply(new THREE.Matrix4().makeTranslation(x, y, z));
      // Varnished teak frame + plush coastal striped cushion + rolled ivory headrest pillow
      wood.add(new THREE.BoxGeometry(0.68, 0.22, 1.92), "#9C6132", m(0, 0.14, -0.05));
      plush.add(new THREE.BoxGeometry(0.62, 0.11, 1.26), color, m(0, 0.31, 0.2));
      plush.add(new THREE.BoxGeometry(0.62, 0.11, 0.72), color, m(0, 0.56, -0.62, -0.75));
      plush.add(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8).rotateZ(Math.PI / 2), "#FFF9EE", m(0, 0.74, -0.76));
    };

    const resortColors = ["#F4EEE0", "#3EA4C8", "#E65F78", "#2B6DA8"];
    let c = 0;
    // Promenade resort loungers in neat rows along the superstructure flanks
    for (const side of [1, -1]) {
      for (let z = -16.5; z <= 18; z += 1.15) {
        const wallX = z < S.lido.z - S.lido.hz ? S.bridge.hx : z > S.lido.z + S.lido.hz ? S.funnelDeck.hx : S.lido.hx;
        const x = side * (wallX + 1.25);
        if (occupied(x, z, 0.75) || st.some((s) => Math.sign(s.x0) === side && Math.abs(s.z - z) < 1.9)) continue;
        lounger(x, 0, z, side > 0 ? -Math.PI / 2 : Math.PI / 2, resortColors[c++ % resortColors.length]);
      }
    }

    // Four-poster mahogany & ivory linen resort cabanas at the clear Lido corners!
    for (const [x, z, stripe] of [
      [8.15, -10.8, "#D44862"],
      [-8.15, -10.8, "#2A84B8"],
      [8.2, 9.8, "#2A84B8"],
      [-8.2, 9.8, "#D44862"],
    ] as const) {
      if (occupied(x, z, 0.85)) continue;
      // Sleek four-poster mahogany pavilion frame with billowing ivory curtains & brass finial
      const hw = 0.78;
      for (const [dx, dz] of [[-hw, -hw], [hw, -hw], [-hw, hw], [hw, hw]] as const) {
        wood.post(0.045, 0.045, x + dx, lidoH, lidoH + 2.02, z + dz, "#7A4223", 6);
        plush.post(0.11, 0.08, x + dx * 0.9, lidoH + 0.08, lidoH + 1.92, z + dz * 0.9, "#FAF4E8", 6);
      }
      // Cushioned cabana daybed inside
      wood.box(1.36, 0.24, 1.36, x, lidoH + 0.14, z, "#9E6334");
      plush.box(1.26, 0.16, 1.26, x, lidoH + 0.34, z, "#FFF9EE");
      plush.box(0.45, 0.22, 0.22, x, lidoH + 0.5, z - 0.36, stripe);
      // Peaked resort canvas roof + brass spire finial
      plush.add(new THREE.ConeGeometry(1.22, 0.58, 4), "#FFFBF2", new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(x, lidoH + 2.32, z));
      plush.box(1.66, 0.12, 1.66, x, lidoH + 2.0, z, stripe);
      brass.add(new THREE.SphereGeometry(0.1, 8, 6), "#F5C855", new THREE.Matrix4().makeTranslation(x, lidoH + 2.66, z));
    }

    // Opulent Lido Terrace Buffet Pavilion (marble counter, brass sneeze rail, chafing domes, scalloped awning)
    const bz = S.pool.z + S.pool.hz + 1.35;
    wood.box(6.1, 0.82, 0.94, 0, lidoH + 0.41, bz, "#784122");
    solid.box(6.3, 0.12, 1.16, 0, lidoH + 0.88, bz, "#FAF5EB"); // Marble counter top
    brass.box(6.34, 0.04, 1.18, 0, lidoH + 0.81, bz, "#F2C04C"); // Brass counter trim
    for (let i = 0; i < 6; i++) {
      const x = -2.5 + i;
      brass.add(new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? "#F2C65A" : "#D6DFEA", new THREE.Matrix4().makeTranslation(x, lidoH + 0.94, bz));
      brass.add(new THREE.SphereGeometry(0.055, 6, 5), "#FFD662", new THREE.Matrix4().makeTranslation(x, lidoH + 1.27, bz));
    }
    // Tiered champagne / fruit display centerpiece
    brass.post(0.28, 0.28, 2.9, lidoH + 0.94, lidoH + 1.26, bz, "#E5AE3C", 12);
    plush.post(0.22, 0.22, 2.9, lidoH + 1.26, lidoH + 1.52, bz, "#E54C6D", 12);
    for (const x of [-3.05, 3.05]) {
      brass.post(0.055, 0.055, x, lidoH, lidoH + 2.28, bz + 0.62, "#F2C04C", 8);
      brass.add(new THREE.SphereGeometry(0.095, 8, 6), "#FFD662", new THREE.Matrix4().makeTranslation(x, lidoH + 2.38, bz + 0.62));
    }
    for (let i = 0; i < 6; i++) {
      plush.box(1.02, 0.12, 1.66, -2.5 + i, lidoH + 2.28, bz + 0.1, i % 2 ? "#A82442" : "#FFF8EC");
    }

    // Waterslide: gleaming curved aqua chute on a teak & brass tower
    const tx = 2.7;
    const tz = S.pool.z - S.pool.hz - 1.1;
    for (const [dx, dz] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]] as const) {
      solid.post(0.065, 0.065, tx + dx, lidoH, lidoH + 3.05, tz + dz, "#FFFDF7", 6);
    }
    wood.box(1.16, 0.14, 1.16, tx, lidoH + 3.02, tz, "#9C6132");
    brass.box(1.2, 0.06, 1.2, tx, lidoH + 3.1, tz, "#F4C44E");
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx, lidoH + 3.08, tz),
      new THREE.Vector3(tx - 1.4, lidoH + 2.6, tz + 0.4),
      new THREE.Vector3(tx - 1.6, lidoH + 1.8, tz + 1.9),
      new THREE.Vector3(tx - 0.2, lidoH + 1.1, tz + 2.4),
      new THREE.Vector3(tx - 0.4, lidoH - 0.15, tz + 3.4),
    ]);
    solid.add(new THREE.TubeGeometry(curve, 36, 0.3, 10, false), "#22B8E6");

    // Mediterranean potted palms in brass-banded ivory planters on clear promenade landings
    for (const [px, pz] of [[11.2, -13.6], [-11.2, -13.6], [11.0, 14.8], [-11.0, 14.8]] as const) {
      if (occupied(px, pz, 0.8)) continue;
      solid.post(0.24, 0.34, px, 0, 0.56, pz, "#F6EFE2", 12);
      brass.post(0.36, 0.36, px, 0.48, 0.57, pz, "#F2C04C", 12);
      wood.post(0.08, 0.06, px, 0.54, 1.25, pz, "#8A5E38", 7);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const m = new THREE.Matrix4()
          .makeTranslation(px + Math.cos(a) * 0.44, 1.3, pz + Math.sin(a) * 0.44)
          .multiply(new THREE.Matrix4().makeRotationY(-a))
          .multiply(new THREE.Matrix4().makeRotationZ(-0.42))
          .multiply(new THREE.Matrix4().makeScale(0.78, 0.1, 0.3));
        plush.add(new THREE.SphereGeometry(0.55, 7, 5), k % 2 ? "#359E52" : "#44B860", m);
      }
    }
  }

  // ---- ornate brass deck lanterns (the night rig lights them warmly) ---------------------
  {
    const glowGeo = new THREE.SphereGeometry(0.21, 10, 8);
    const haloGeo = new THREE.SphereGeometry(0.42, 10, 8);
    const spots: Array<[number, number, number]> = [
      [9.9, lidoH, -11.6],
      [-9.9, lidoH, -11.6],
      [9.9, lidoH, 10.6],
      [-9.9, lidoH, 10.6],
      [7.4, BH, -17.2],
      [-7.4, BH, -17.2],
      [6.3, FH, 18.5],
      [-6.3, FH, 18.5],
      [15.8, 0, -16.8],
      [-15.8, 0, -16.8],
      [15.8, 0, 17.8],
      [-15.8, 0, 17.8],
    ];
    for (const [x, y, z] of spots) {
      brass.post(0.14, 0.09, x, y, y + 0.18, z, "#E5AE3C", 8);
      brass.post(0.05, 0.055, x, y + 0.18, y + 1.62, z, "#F2C04C", 8);
      brass.add(new THREE.ConeGeometry(0.24, 0.12, 8), "#E8B647", new THREE.Matrix4().makeTranslation(x, y + 1.98, z));
      const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ color: palette.lampHot }));
      glow.position.set(x, y + 1.78, z);
      glow.name = "lamp-glow";
      const halo = new THREE.Mesh(
        haloGeo,
        new THREE.MeshBasicMaterial({ color: palette.lampWarm, transparent: true, opacity: 0.24, depthWrite: false })
      );
      halo.position.copy(glow.position);
      halo.name = "lamp-halo";
      root.add(glow, halo);
      lamps.push({ glow, halo });
    }
  }

  // ---- glass rooms & pavilions (rooms.ts) -----------------------------------------------
  buildRooms({
    def,
    root,
    solid,
    brass,
    glazing,
    wood,
    plush,
    textures,
    lamps,
    ground,
    loungeOutline: levelOutline.get(`lounge:${CRUISE_H.lounge}`) ?? [],
    onSky: (cb) => skyListeners.push(cb),
  });

  // ---- finalize the 5 dedicated luxury PBR material meshes ------------------------------
  // Built with calibrated yacht finishes; boardMaterialUpgrader recognizes their names
  // for seamless PBR/Cel switching while preserving metallic brass, clearcoat lacquer & glazing.
  const hullMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.26, metalness: 0.04, envMapIntensity: 0.55 })
    : new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.04,
        clearcoat: 0.78,
        clearcoatRoughness: 0.14,
        envMapIntensity: 0.72,
      });
  hullMat.userData.sspKeepMaterial = true;
  root.add(solid.build(hullMat, "cruise:ship-hull"));

  const brassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.24, metalness: 0.88, envMapIntensity: 1.05 })
    : new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.22,
        metalness: 0.9,
        clearcoat: 0.4,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.25,
      });
  brassMat.userData.sspKeepMaterial = true;
  root.add(brass.build(brassMat, "cruise:ship-brass"));

  // Deep reflective marine glazing that warms with inviting golden cabin light at dusk & night!
  const glazingMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.12,
        metalness: 0.24,
        emissive: new THREE.Color("#FFB85C"),
        emissiveIntensity: 0.08,
        envMapIntensity: 1.1,
      })
    : new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.08,
        metalness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        emissive: new THREE.Color("#FFB85C"),
        emissiveIntensity: 0.08,
        envMapIntensity: 1.35,
      });
  glazingMat.userData.sspKeepMaterial = true;
  root.add(glazing.build(glazingMat, "cruise:ship-glazing"));

  const woodMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.02,
    envMapIntensity: 0.45,
  });
  woodMat.userData.sspKeepMaterial = true;
  root.add(wood.build(woodMat, "cruise:ship-wood"));

  const plushMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.18 })
    : new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.0,
        sheen: 0.72,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color("#FFF2DF"),
        envMapIntensity: 0.2,
      });
  plushMat.userData.sspKeepMaterial = true;
  root.add(plush.build(plushMat, "cruise:ship-plush"));

  // Warm cabin windows glow smoothly as dusk & night settle over the ocean
  const skyProbeCol = new THREE.Color();
  skyListeners.push((_top, horizon) => {
    skyProbeCol.setHex(horizon);
    const lum = 0.2126 * skyProbeCol.r + 0.7152 * skyProbeCol.g + 0.0722 * skyProbeCol.b;
    const duskNight = 1 - smooth(0.18, 0.75, lum);
    glazingMat.emissiveIntensity = 0.08 + duskNight * 0.78;
  });

  // ---- water life: frothy hull collar foam, silky wake ribbons, smoke, dolphins ---------
  {
    const water = offsetPts(hull, 0.08);
    const n = water.length;
    const pos = new Float32Array(n * 2 * 3);
    const col = new Float32Array(n * 2 * 4);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1);
    }
    const g = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", pa);
    g.setAttribute("color", new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    const foam = new THREE.Color(palette.foam);
    const ccw = signedArea(water) > 0;
    const norms = water.map((_, i) => {
      const a = segNormal(water, (i - 1 + n) % n, ccw);
      const b = segNormal(water, i, ccw);
      const l = Math.hypot(a.x + b.x, a.z + b.z) || 1;
      return { x: (a.x + b.x) / l, z: (a.z + b.z) / l };
    });
    const width = water.map((p) => 0.6 + Math.max(0, -p.z - 14) * 0.065);
    for (let i = 0; i < n; i++) {
      col.set([foam.r, foam.g, foam.b, 0.88], i * 8);
      col.set([foam.r, foam.g, foam.b, 0], i * 8 + 4);
    }
    const foamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(g, foamMat);
    mesh.position.y = CRUISE_SEA_Y + 0.14;
    mesh.name = "cruise:hull-foam";
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    const place = (t: number): void => {
      for (let i = 0; i < n; i++) {
        const w = width[i] * (1 + 0.28 * Math.sin(t * 2.4 + i * 0.25) + 0.14 * Math.cos(t * 3.8 - i * 0.42));
        const p = water[i];
        pos.set([p.x - norms[i].x * 0.25, 0, p.z - norms[i].z * 0.25], i * 6);
        pos.set([p.x + norms[i].x * w, 0, p.z + norms[i].z * w], i * 6 + 3);
      }
      pa.needsUpdate = true;
    };
    place(0);
    seaRig.add(mesh);
    props.push({ root: mesh, update: (t) => place(t) });
    skyListeners.push((_top, horizon) => {
      skyProbeCol.setHex(horizon);
      const k = Math.min(1, (0.2126 * skyProbeCol.r + 0.7152 * skyProbeCol.g + 0.0722 * skyProbeCol.b) / 0.82);
      foamMat.color.set(palette.white).lerp(skyProbeCol, 0.35 * (1 - k)).multiplyScalar(0.45 + 0.55 * k);
    });
  }

  // Silky feathered twin wake ribbons fanning aft behind the stern
  {
    const wakeTex = canvasTex(64, 256, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, "rgba(244,252,255,0)");
      g.addColorStop(0.32, "rgba(235,252,255,0.62)");
      g.addColorStop(0.5, "rgba(255,255,255,0.78)");
      g.addColorStop(0.68, "rgba(235,252,255,0.62)");
      g.addColorStop(1, "rgba(244,252,255,0)");
      ctx.fillStyle = g;
      for (let y = 0; y < 256; y += 24) {
        ctx.globalAlpha = 0.45 + 0.45 * Math.sin(y * 0.07) ** 2;
        ctx.fillRect(0, y, 64, 18);
      }
    });
    textures.push(wakeTex);
    wakeTex.wrapS = THREE.ClampToEdgeWrapping;
    const len = 76;
    const wakeMat = new THREE.MeshBasicMaterial({ map: wakeTex, transparent: true, opacity: 0.72, depthWrite: false, color: palette.white, vertexColors: true });
    const geo = new THREE.BufferGeometry();
    const SEG = 24;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const w = 2.4 + u * 9.5;
      const z = u * len;
      pos.push(-w / 2, 0, z, w / 2, 0, z);
      uv.push(0, u * 6, 1, u * 6);
      const a = (1 - u) * (1 - u * 0.45);
      col.push(1, 1, 1, a, 1, 1, 1, a);
      if (i < SEG) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(geo, wakeMat);
      w.position.set(side * 5.8, CRUISE_SEA_Y + 0.14, S.hull.sternTip - 1.5);
      w.rotation.y = -side * 0.24;
      w.renderOrder = 2;
      w.name = "cruise:wake";
      seaRig.add(w);
    }
    const churn = new THREE.Mesh(geo, wakeMat);
    churn.position.set(0, CRUISE_SEA_Y + 0.15, S.hull.sternTip - 1);
    churn.scale.set(1.15, 1, 0.55);
    churn.renderOrder = 2;
    seaRig.add(churn);
    props.push({ root: churn, update: (t) => wakeTex.offset.set(0, -t * 0.42) });
    skyListeners.push((_top, horizon) => {
      skyProbeCol.setHex(horizon);
      const k = Math.min(1, (0.2126 * skyProbeCol.r + 0.7152 * skyProbeCol.g + 0.0722 * skyProbeCol.b) / 0.82);
      wakeMat.color.set(palette.white).lerp(skyProbeCol, 0.4 * (1 - k)).multiplyScalar(0.42 + 0.58 * k);
    });
  }

  // Soft wispy funnel steam puffs
  {
    const PUFFS = 14;
    const smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.68, 1),
      new THREE.MeshToonMaterial({ color: palette.white, gradientMap: kit.grad, transparent: true, opacity: 0.72 }),
      PUFFS * funnels.length
    );
    smoke.name = "cruise:smoke";
    smoke.frustumCulled = false;
    smoke.castShadow = false;
    const seeds = Array.from({ length: PUFFS * funnels.length }, () => ({ ph: fx(), sx: fx() - 0.5 }));
    const dummy = new THREE.Object3D();
    const place = (t: number): void => {
      for (let i = 0; i < seeds.length; i++) {
        const f = funnels[Math.floor(i / PUFFS)];
        const u = (t * 0.16 + seeds[i].ph) % 1;
        dummy.position.set(f.x + seeds[i].sx * 0.8 + u * 0.6, f.y + 0.35 + u * 4.4, f.z + u * 6.8);
        dummy.scale.setScalar(Math.max(0.001, (0.42 + u * 1.15) * Math.min(1, (1 - u) * 3) * Math.min(1, u * 8)));
        dummy.updateMatrix();
        smoke.setMatrixAt(i, dummy.matrix);
      }
      smoke.instanceMatrix.needsUpdate = true;
    };
    place(0);
    root.add(smoke);
    props.push({ root: smoke, update: (t) => place(t) });
  }

  // Playful dolphins leaping alongside the bow wave
  {
    const body = new THREE.SphereGeometry(1, 12, 8);
    body.scale(0.35, 0.32, 1.25);
    const fin = new THREE.ConeGeometry(0.22, 0.45, 4);
    fin.translate(0, 0.42, -0.1);
    const tail = new THREE.ConeGeometry(0.3, 0.5, 4);
    tail.rotateX(Math.PI / 2);
    tail.translate(0, 0, 1.35);
    const parts = new Parts();
    parts.add(body, "#6C8FB5");
    parts.add(fin, "#5E80A8");
    parts.add(tail, "#5E80A8");
    const proto = parts.build(toon({ vertexColors: true }), "cruise:dolphin", false);
    const pod = [
      { x: 25.5, z0: -30, ph: 0 },
      { x: 27.5, z0: -24, ph: 0.37 },
      { x: -26, z0: -18, ph: 0.71 },
    ];
    for (const d of pod) {
      const m = new THREE.Mesh(proto.geometry, proto.material);
      m.name = "cruise:dolphin";
      seaRig.add(m);
      props.push({
        root: m,
        update: (t) => {
          const u = (t * 0.22 + d.ph) % 1;
          const leap = Math.min(1, u / 0.3);
          const air = u < 0.3;
          m.visible = air;
          if (!air) return;
          const z = d.z0 - leap * 7;
          const y = CRUISE_SEA_Y - 0.35 + Math.sin(leap * Math.PI) * 2.45;
          m.position.set(d.x, y, z);
          m.rotation.set(-Math.cos(leap * Math.PI) * 0.9, Math.PI, 0);
        },
      });
    }
  }

  // ---- under way: sparkling whitecaps, channel buoys, luxury yachts, gulls --------------
  const CAPS = 150;
  const CAP_X = 100;
  const CAP_Z = 120;
  const capMat = new THREE.MeshBasicMaterial({ color: palette.white, transparent: true, opacity: 0.52, depthWrite: false });
  const capGeo = new THREE.CircleGeometry(1, 10);
  capGeo.rotateX(-Math.PI / 2);
  const caps = new THREE.InstancedMesh(capGeo, capMat, CAPS);
  caps.name = "cruise:whitecaps";
  caps.frustumCulled = false;
  caps.renderOrder = 1;
  const capSeeds = Array.from({ length: CAPS }, () => {
    const side = fx() < 0.5 ? -1 : 1;
    return {
      x: side * (22 + fx() * (CAP_X - 22)),
      z: (fx() * 2 - 1) * CAP_Z,
      len: 0.55 + fx() * 1.1,
      wid: 0.11 + fx() * 0.16,
      ph: fx(),
      rate: 0.2 + fx() * 0.22,
    };
  });
  seaRig.add(caps);

  const buoys: { g: THREE.Group; lamp: THREE.Mesh; x: number; z0: number; ph: number }[] = [];
  {
    const bp = new Parts();
    bp.post(0.9, 0.9, 0, -0.6, 0.2, 0, "#D43044", 12);
    bp.post(0.75, 0.55, 0, 0.2, 1.1, 0, "#FFFDF7", 12);
    bp.post(0.55, 0.35, 0, 1.1, 1.9, 0, "#D43044", 12);
    bp.post(0.06, 0.06, 0, 1.9, 2.6, 0, "#E8B647", 6);
    const proto = bp.build(toon({ vertexColors: true }), "cruise:buoy", false);
    const lampGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const spots = [
      { x: 34, z0: -60, ph: 0 },
      { x: -40, z0: 10, ph: 0.4 },
      { x: 48, z0: 95, ph: 0.7 },
      { x: -55, z0: -140, ph: 0.2 },
    ];
    for (const b of spots) {
      const g = new THREE.Group();
      g.name = "cruise:buoy";
      g.add(new THREE.Mesh(proto.geometry, proto.material));
      const lamp = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: palette.sun }));
      lamp.position.y = 2.75;
      g.add(lamp);
      seaRig.add(g);
      buoys.push({ g, lamp, x: b.x, z0: b.z0, ph: b.ph });
    }
  }

  const boats: { g: THREE.Group; x: number; z0: number; ph: number; rel: number }[] = [];
  {
    const hullGeo = new THREE.CylinderGeometry(0.9, 0.5, 6, 10, 1);
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.scale(1, 0.55, 1);
    const sp = new Parts();
    sp.add(hullGeo, "#FFFDF7", new THREE.Matrix4().makeTranslation(0, 0.2, 0));
    sp.box(1.5, 0.12, 4.6, 0, 0.55, 0.2, "#C98E54");
    sp.post(0.07, 0.07, 0, 0.5, 7.2, -0.5, "#E8B647", 6);
    const hullMesh = sp.build(toon({ vertexColors: true }), "cruise:sailboat", false);
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(0, 6.2);
    sailShape.lineTo(3.4, 0);
    sailShape.closePath();
    const mainGeo = new THREE.ShapeGeometry(sailShape);
    mainGeo.rotateY(Math.PI / 2);
    const jibShape = new THREE.Shape();
    jibShape.moveTo(0, 0);
    jibShape.lineTo(0, 5.2);
    jibShape.lineTo(-2.4, 0);
    jibShape.closePath();
    const jibGeo = new THREE.ShapeGeometry(jibShape);
    jibGeo.rotateY(Math.PI / 2);
    const sailMats = ["#FFFDF7", "#FFE08A"].map((c) => toon({ color: c, side: THREE.DoubleSide }));
    const spots = [
      { x: -62, z0: -90, ph: 0.1, rel: 0.45, sail: 0 },
      { x: 78, z0: 60, ph: 0.6, rel: 0.6, sail: 1 },
    ];
    for (const b of spots) {
      const g = new THREE.Group();
      g.name = "cruise:sailboat";
      g.add(new THREE.Mesh(hullMesh.geometry, hullMesh.material));
      const main = new THREE.Mesh(mainGeo, sailMats[b.sail]);
      main.position.set(0, 0.9, -0.4);
      main.rotation.y = 0.25;
      const jib = new THREE.Mesh(jibGeo, sailMats[1 - b.sail]);
      jib.position.set(0, 0.9, -0.7);
      jib.rotation.y = -0.15;
      g.add(main, jib);
      g.scale.setScalar(1.3);
      seaRig.add(g);
      boats.push({ g, x: b.x, z0: b.z0, ph: b.ph, rel: b.rel });
    }
  }

  const gulls: { g: THREE.Group; wl: THREE.Object3D; wr: THREE.Object3D; cx: number; cz: number; r: number; h: number; w: number; ph: number }[] = [];
  {
    const gp = new Parts();
    const body = new THREE.SphereGeometry(1, 10, 8);
    body.scale(0.2, 0.18, 0.55);
    gp.add(body, "#FFFDF7");
    gp.add(new THREE.SphereGeometry(0.15, 8, 6), "#FFFDF7", new THREE.Matrix4().makeTranslation(0, 0.1, -0.5));
    const beak = new THREE.ConeGeometry(0.06, 0.22, 5);
    beak.rotateX(-Math.PI / 2);
    gp.add(beak, palette.sunDeep, new THREE.Matrix4().makeTranslation(0, 0.08, -0.72));
    const tail = new THREE.ConeGeometry(0.16, 0.35, 4);
    tail.rotateX(Math.PI / 2);
    gp.add(tail, palette.metal, new THREE.Matrix4().makeTranslation(0, 0.02, 0.6));
    const bodyMesh = gp.build(toon({ vertexColors: true }), "cruise:gull", false);
    const wp = new Parts();
    wp.box(0.8, 0.04, 0.34, 0.42, 0, 0, "#FFFDF7");
    wp.box(0.32, 0.045, 0.3, 0.98, 0, 0.02, palette.inkSoft);
    const wingMesh = wp.build(toon({ vertexColors: true }), "cruise:gull-wing", false);
    const flock = [
      { cx: 0, cz: 14, r: 8, h: 12.5, w: 0.42 },
      { cx: 0, cz: 10, r: 10.5, h: 14.5, w: -0.33 },
      { cx: 0, cz: -4, r: 9, h: 13, w: 0.27 },
      { cx: 0, cz: -10, r: 10.5, h: 15, w: -0.22 },
      { cx: 0, cz: -24, r: 7, h: 11, w: 0.36 },
      { cx: 0, cz: 24, r: 6, h: 11, w: -0.48 },
    ];
    for (const f of flock) {
      const g = new THREE.Group();
      g.name = "cruise:gull";
      const b = new THREE.Mesh(bodyMesh.geometry, bodyMesh.material);
      b.castShadow = true;
      const wr = new THREE.Mesh(wingMesh.geometry, wingMesh.material);
      const wl = new THREE.Mesh(wingMesh.geometry, wingMesh.material);
      wl.scale.x = -1;
      wr.position.set(0.12, 0.06, -0.05);
      wl.position.set(-0.12, 0.06, -0.05);
      g.add(b, wr, wl);
      g.scale.setScalar(1.35);
      root.add(g);
      gulls.push({ g, wl, wr, ...f, ph: fx() * Math.PI * 2 });
    }
  }

  // ---- Sea Report mood easing + living water motion -------------------------------------
  const mood: SeaMood = { ...SEA_MOODS.calm };
  let moodTarget: SeaMood = SEA_MOODS.calm;
  const offSea = bus.on("board:sea", ({ kind }) => {
    moodTarget = SEA_MOODS[kind] ?? SEA_MOODS.calm;
  });
  let sailed = 0;
  let lastT = 0;
  const capColor = new THREE.Color();
  const white = new THREE.Color(palette.white);
  const gold = new THREE.Color(palette.sun);
  const capDummy = new THREE.Object3D();

  const sailOn = (t: number, dtIn: number): void => {
    const dt = Math.min(0.1, Math.max(0, Number.isFinite(dtIn) ? dtIn : t - lastT));
    lastT = t;
    const k = 1 - Math.exp(-dt * 0.8);
    mood.speed += (moodTarget.speed - mood.speed) * k;
    mood.roll += (moodTarget.roll - mood.roll) * k;
    mood.cap += (moodTarget.cap - mood.cap) * k;
    mood.gold += (moodTarget.gold - mood.gold) * k;
    sailed += SHIP_SPEED * mood.speed * dt;

    // Gentle ocean swell rolling & heaving beneath the liner
    const R = mood.roll;
    seaRig.rotation.z = 0.0105 * R * Math.sin(t * 0.84) + 0.003 * R * Math.sin(t * 2.1 + 0.6);
    seaRig.rotation.x = 0.0055 * R * Math.sin(t * 0.63 + 1.2);
    seaRig.position.y = 0.13 * R * Math.sin(t * 1.17 + 0.4);

    ocean.update({ time: t, sailed, speed: mood.speed, roll: mood.roll, cap: mood.cap, gold: mood.gold });

    for (const isl of islets) {
      const z = wrapRange(isl.z0 + sailed * 0.9, 260);
      isl.mesh.position.set(isl.x, CRUISE_SEA_Y - smooth(195, 255, Math.abs(z)) * 14 * isl.s, z);
    }

    capColor.copy(white).lerp(gold, mood.gold * 0.85);
    capMat.color.copy(capColor);
    capMat.opacity = Math.min(0.85, 0.36 + 0.22 * mood.cap);
    for (let i = 0; i < CAPS; i++) {
      const c = capSeeds[i];
      const z = wrapRange(c.z + sailed, CAP_Z);
      const u = (t * c.rate + c.ph) % 1;
      const life = Math.sin(u * Math.PI);
      const edge = 1 - smooth(CAP_Z - 25, CAP_Z, Math.abs(z));
      const sz = Math.max(0.001, life * edge * mood.cap);
      capDummy.position.set(c.x, CRUISE_SEA_Y + 0.16, z);
      capDummy.scale.set(c.wid * sz * 2, 1, c.len * sz * (1 + 0.15 * mood.speed));
      capDummy.updateMatrix();
      caps.setMatrixAt(i, capDummy.matrix);
    }
    caps.instanceMatrix.needsUpdate = true;

    for (const b of buoys) {
      const z = wrapRange(b.z0 + sailed, 180);
      const fade = 1 - smooth(150, 180, Math.abs(z));
      b.g.position.set(b.x, CRUISE_SEA_Y + 0.16 * Math.sin(t * 1.6 + b.ph * 6) * (0.6 + 0.5 * R), z);
      b.g.rotation.set(0.12 * Math.sin(t * 1.3 + b.ph * 5) * R, 0, 0.1 * Math.sin(t * 1.1 + b.ph * 3) * R);
      b.g.scale.setScalar(Math.max(0.001, fade));
      b.lamp.visible = (t + b.ph * 2) % 2 < 0.45;
    }

    for (const b of boats) {
      const z = wrapRange(b.z0 + sailed * b.rel, 200);
      const fade = 1 - smooth(165, 200, Math.abs(z));
      b.g.position.set(b.x, CRUISE_SEA_Y + 0.22 * Math.sin(t * 1.25 + b.ph * 6), z);
      b.g.rotation.set(
        0.05 * Math.sin(t * 0.9 + b.ph * 4) * R,
        0,
        (b.x > 0 ? -1 : 1) * (0.12 + 0.04 * Math.sin(t * 0.7 + b.ph)) * (0.7 + 0.3 * mood.speed)
      );
      b.g.scale.setScalar(1.3 * Math.max(0.001, fade));
    }

    for (const gl of gulls) {
      const a = gl.ph + t * gl.w;
      const x = gl.cx + Math.cos(a) * gl.r;
      const z = gl.cz + Math.sin(a) * gl.r;
      gl.g.position.set(x, gl.h + 0.6 * Math.sin(t * 0.9 + gl.ph), z);
      const dir = Math.sign(gl.w);
      gl.g.rotation.set(0, Math.atan2(Math.sin(a) * dir, -Math.cos(a) * dir), dir * 0.32, "YXZ");
      const glide = Math.sin(t * 0.5 + gl.ph) > 0.2;
      const flap = glide ? 0.12 + 0.05 * Math.sin(t * 2 + gl.ph) : 0.55 * Math.sin(t * 11 + gl.ph);
      gl.wr.rotation.z = flap;
      gl.wl.rotation.z = -flap;
    }
  };

  // ---- signal-flag lines ("dressed overall") & forecastle crowd bleachers ----------------
  const strands: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(0, 3.0, S.hull.bowTip + 0.9), new THREE.Vector3(0, 8.6, -30.6)],
    [new THREE.Vector3(0, 8.6, -30.6), new THREE.Vector3(0, BH + 4.5, S.bridge.z + 0.45)],
    [new THREE.Vector3(0, BH + 4.5, S.bridge.z + 0.45), new THREE.Vector3(0, funnels[0].y + 0.1, funnels[0].z)],
    [new THREE.Vector3(0, funnels[1].y + 0.1, funnels[1].z), new THREE.Vector3(0, 4.6, S.hull.sternTip - 0.9)],
  ];

  return {
    root,
    props,
    lamps,
    strands,
    bleachers: [
      { x: -3.4, z: -27.4 },
      { x: 3.4, z: -27.4 },
    ],
    setSky(top: number, horizon: number) {
      sky.set(top, horizon);
      for (const cb of skyListeners) cb(top, horizon);
    },
    update(t: number, dt: number) {
      sailOn(t, dt);
      poolWater.update(t);
    },
    dispose() {
      offSea();
      ocean.dispose();
      poolWater.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
