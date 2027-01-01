/**
 * Floor 2 glass balcony + finished soffit for Bubble Gum Mall.
 *
 * Inner walkway over the food court is one merged translucent mesh (walkway
 * + rail panes). Remaining underside is an opaque soffit with trims and a
 * few light panels — never a blank gray slab. Cheap on phones: two extra
 * opaque draws and one transparent draw for all static glass.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { palette } from "@ssp/shared/palette";
import { toonMat } from "../boardScenery";
import type { BoardTextures } from "../boardTextures";
import { MALL_FLOOR2_Y } from "../boards/mallData";

export const MALL_ATRIUM_HX = 19.4;
export const MALL_ATRIUM_HZ = 14.4;
export const MALL_GLASS_STRIP = 3.4;
export const MALL_STAIR_GAP = 1.72;
export const MALL_DECK_HX = 32.5;
export const MALL_DECK_HZ = 26.5;

const SOFFIT = "#F7EDE4";
const SOFFIT_BEAM = "#E8D4C4";
const LIP = "#FF70B8";
const LIGHT = "#FFF4C2";
const FRAME = "#FFFFFF";
const MULLION = "#FFF8FC";
const MULLION_STEP = 3.85;

const tmpColor = new THREE.Color();

/** Soft sheen baked into the one glass material so it reads on phones without extra draws. */
export function createMallGlassSheen(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 64, 64);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.12, "#ffe6f4");
  g.addColorStop(0.28, "#7af0ff");
  g.addColorStop(0.55, "#5ce1e6");
  g.addColorStop(0.78, "#ff9ec8");
  g.addColorStop(1, "#6ee8ff");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.fillRect(0, 10, 64, 7);
  ctx.fillRect(0, 40, 64, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createMallGlassMat(map?: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: "#7AF0FF",
    map: map ?? null,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function paint(geo: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute("uv");
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const c = tmpColor.set(color);
  const n = g.getAttribute("position").count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

function boxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

function planeGeo(
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  rotX: number,
  rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

class SoffitParts {
  readonly list: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: string): void {
    this.list.push(paint(geo, color));
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotY = 0): void {
    this.add(boxGeo(w, h, d, x, y, z, rotY), color);
  }

  plane(w: number, h: number, x: number, y: number, z: number, color: string, rotX: number, rotY = 0): void {
    this.add(planeGeo(w, h, x, y, z, rotX, rotY), color);
  }

  build(mat: THREE.Material, name: string): THREE.Mesh {
    const merged = mergeGeometries(this.list, false);
    for (const p of this.list) p.dispose();
    this.list.length = 0;
    if (!merged) throw new Error(`[SSP] mall soffit merge failed: ${name}`);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function glassOuterX(): number {
  return MALL_ATRIUM_HX + MALL_GLASS_STRIP;
}

function glassOuterZ(): number {
  return MALL_ATRIUM_HZ + MALL_GLASS_STRIP;
}

/** Inner balcony walkway + atrium rail panes, in world space. */
export function collectBalconyGlass(): THREE.BufferGeometry[] {
  const geos: THREE.BufferGeometry[] = [];
  const y = MALL_FLOOR2_Y + 0.02;
  const g = MALL_GLASS_STRIP;
  const hx = MALL_ATRIUM_HX;
  const hz = MALL_ATRIUM_HZ;
  const ox = glassOuterX();
  const oz = glassOuterZ();
  const gap = MALL_STAIR_GAP;

  // North / south strips include the corners. Thin planes: edges come from the soffit lip.
  geos.push(planeGeo(ox * 2, g, 0, y, -(hz + g / 2), -Math.PI / 2));
  geos.push(planeGeo(ox * 2, g, 0, y, hz + g / 2, -Math.PI / 2));

  // West / east strips, split around the grand stairs.
  const span = hz - gap;
  const mid = (hz + gap) / 2;
  geos.push(planeGeo(g, span, -(hx + g / 2), y, -mid, -Math.PI / 2));
  geos.push(planeGeo(g, span, -(hx + g / 2), y, mid, -Math.PI / 2));
  geos.push(planeGeo(g, span, hx + g / 2, y, -mid, -Math.PI / 2));
  geos.push(planeGeo(g, span, hx + g / 2, y, mid, -Math.PI / 2));

  // Rail panes at the atrium lip (planes, same glass material, one draw).
  const railH = 0.91;
  const railY = MALL_FLOOR2_Y + railH / 2;
  geos.push(planeGeo(38.8, railH, 0, railY, -14.55, 0));
  geos.push(planeGeo(38.8, railH, 0, railY, 14.55, 0));
  geos.push(planeGeo(12.6, railH, -19.55, railY, -8.2, 0, Math.PI / 2));
  geos.push(planeGeo(12.6, railH, -19.55, railY, 8.2, 0, Math.PI / 2));
  geos.push(planeGeo(12.6, railH, 19.55, railY, -8.2, 0, Math.PI / 2));
  geos.push(planeGeo(12.6, railH, 19.55, railY, 8.2, 0, Math.PI / 2));

  return geos;
}

export function mergeMallGlass(geos: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh {
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) throw new Error("[SSP] mall glass merge failed");
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = "mall:glass";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Opaque Floor 2 deck (outer shops + walkway past the glass strip), soffit,
 * atrium lip, glass frames, and a few underside light panels.
 */
export function addMallFloor2(root: THREE.Group, kit: BoardTextures, f2Mat: THREE.Material): void {
  const hx = MALL_ATRIUM_HX;
  const hz = MALL_ATRIUM_HZ;
  const ox = glassOuterX();
  const oz = glassOuterZ();
  const deckHx = MALL_DECK_HX;
  const deckHz = MALL_DECK_HZ;
  const topY = MALL_FLOOR2_Y;
  const soffitY = MALL_FLOOR2_Y - 0.14;

  const northD = deckHz - oz;
  const northZ = -(oz + northD / 2);
  const westW = deckHx - ox;
  const westX = -(ox + westW / 2);
  const wingD = oz * 2;

  const topGeos = [
    planeGeo(deckHx * 2, northD, 0, topY, northZ, -Math.PI / 2),
    planeGeo(deckHx * 2, northD, 0, topY, -northZ, -Math.PI / 2),
    planeGeo(westW, wingD, westX, topY, 0, -Math.PI / 2),
    planeGeo(westW, wingD, -westX, topY, 0, -Math.PI / 2),
  ];
  const topMerged = mergeGeometries(topGeos, false);
  for (const geo of topGeos) geo.dispose();
  if (!topMerged) throw new Error("[SSP] mall floor2 deck merge failed");
  const deck = new THREE.Mesh(topMerged, f2Mat);
  deck.name = "mall:floor2-deck";
  deck.receiveShadow = true;
  deck.castShadow = false;
  root.add(deck);

  const soffit = new SoffitParts();
  // Finished underside of the remaining (non-glass) floor.
  soffit.plane(deckHx * 2, northD, 0, soffitY, northZ, SOFFIT, Math.PI / 2);
  soffit.plane(deckHx * 2, northD, 0, soffitY, -northZ, SOFFIT, Math.PI / 2);
  soffit.plane(westW, wingD, westX, soffitY, 0, SOFFIT, Math.PI / 2);
  soffit.plane(westW, wingD, -westX, soffitY, 0, SOFFIT, Math.PI / 2);

  // Beams at the glass / solid joint so the ring reads as a balcony, not a slab.
  soffit.box(ox * 2, 0.2, 0.22, 0, soffitY, -oz, SOFFIT_BEAM);
  soffit.box(ox * 2, 0.2, 0.22, 0, soffitY, oz, SOFFIT_BEAM);
  soffit.box(0.22, 0.2, hz * 2, -ox, soffitY, 0, SOFFIT_BEAM);
  soffit.box(0.22, 0.2, hz * 2, ox, soffitY, 0, SOFFIT_BEAM);

  // Atrium lip + bright cap so the glass edge reads at iPhone XS width.
  const lipY = MALL_FLOOR2_Y - 0.08;
  soffit.box(hx * 2 + 0.35, 0.32, 0.3, 0, lipY, -hz, LIP);
  soffit.box(hx * 2 + 0.35, 0.32, 0.3, 0, lipY, hz, LIP);
  soffit.box(0.3, 0.32, 12.8, -hx, lipY, -8.1, LIP);
  soffit.box(0.3, 0.32, 12.8, -hx, lipY, 8.1, LIP);
  soffit.box(0.3, 0.32, 12.8, hx, lipY, -8.1, LIP);
  soffit.box(0.3, 0.32, 12.8, hx, lipY, 8.1, LIP);
  soffit.box(hx * 2, 0.07, 0.16, 0, MALL_FLOOR2_Y + 0.08, -hz, FRAME);
  soffit.box(hx * 2, 0.07, 0.16, 0, MALL_FLOOR2_Y + 0.08, hz, FRAME);
  soffit.box(0.16, 0.07, 12.8, -hx, MALL_FLOOR2_Y + 0.08, -8.1, FRAME);
  soffit.box(0.16, 0.07, 12.8, -hx, MALL_FLOOR2_Y + 0.08, 8.1, FRAME);
  soffit.box(0.16, 0.07, 12.8, hx, MALL_FLOOR2_Y + 0.08, -8.1, FRAME);
  soffit.box(0.16, 0.07, 12.8, hx, MALL_FLOOR2_Y + 0.08, 8.1, FRAME);

  // Rail top + bottom bars (opaque frame around the glass panes).
  const railH = 1.05;
  const barY = MALL_FLOOR2_Y + railH - 0.05;
  const botY = MALL_FLOOR2_Y + 0.06;
  soffit.box(38.9, 0.11, 0.16, 0, barY, -14.55, FRAME);
  soffit.box(38.9, 0.11, 0.16, 0, barY, 14.55, FRAME);
  soffit.box(0.16, 0.11, 12.7, -19.55, barY, -8.2, FRAME);
  soffit.box(0.16, 0.11, 12.7, -19.55, barY, 8.2, FRAME);
  soffit.box(0.16, 0.11, 12.7, 19.55, barY, -8.2, FRAME);
  soffit.box(0.16, 0.11, 12.7, 19.55, barY, 8.2, FRAME);
  soffit.box(38.9, 0.08, 0.14, 0, botY, -14.55, LIP);
  soffit.box(38.9, 0.08, 0.14, 0, botY, 14.55, LIP);
  soffit.box(0.14, 0.08, 12.7, -19.55, botY, -8.2, LIP);
  soffit.box(0.14, 0.08, 12.7, -19.55, botY, 8.2, LIP);
  soffit.box(0.14, 0.08, 12.7, 19.55, botY, -8.2, LIP);
  soffit.box(0.14, 0.08, 12.7, 19.55, botY, 8.2, LIP);

  addGlassMullions(soffit, hx, hz);

  // A few light panels along each wing underside (not a grid — keep tris down).
  const panelY = soffitY - 0.02;
  for (const x of [-16, -6, 6, 16]) {
    soffit.plane(2.2, 0.9, x, panelY, northZ, LIGHT, Math.PI / 2);
    soffit.plane(2.2, 0.9, x, panelY, -northZ, LIGHT, Math.PI / 2);
  }
  for (const z of [-10, -4, 4, 10]) {
    soffit.plane(0.9, 2.0, westX, panelY, z, LIGHT, Math.PI / 2);
    soffit.plane(0.9, 2.0, -westX, panelY, z, LIGHT, Math.PI / 2);
  }

  const soffitMat = new THREE.MeshToonMaterial({
    color: palette.white,
    gradientMap: kit.grad,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  root.add(soffit.build(soffitMat, "mall:floor2-soffit"));
}

/** Thin opaque posts and walkway bars every few meters — phone-readable glass panes. */
function addGlassMullions(soffit: SoffitParts, hx: number, hz: number): void {
  const g = MALL_GLASS_STRIP;
  const postH = 1.0;
  const postY = MALL_FLOOR2_Y + postH / 2;
  const barY = MALL_FLOOR2_Y + 0.07;
  const xs: number[] = [];
  for (let x = -hx + MULLION_STEP; x < hx - 0.4; x += MULLION_STEP) xs.push(x);
  for (const x of xs) {
    soffit.box(0.1, postH, 0.1, x, postY, -hz - 0.12, MULLION);
    soffit.box(0.1, postH, 0.1, x, postY, hz + 0.12, MULLION);
    soffit.box(0.1, 0.1, g, x, barY, -(hz + g / 2), MULLION);
    soffit.box(0.1, 0.1, g, x, barY, hz + g / 2, MULLION);
  }
  const zs: number[] = [];
  for (let z = -hz + MULLION_STEP; z < -MALL_STAIR_GAP; z += MULLION_STEP) zs.push(z);
  for (let z = MALL_STAIR_GAP + 0.2; z < hz - 0.4; z += MULLION_STEP) zs.push(z);
  for (const z of zs) {
    soffit.box(0.1, postH, 0.1, -hx - 0.12, postY, z, MULLION);
    soffit.box(0.1, postH, 0.1, hx + 0.12, postY, z, MULLION);
    soffit.box(g, 0.1, 0.1, -(hx + g / 2), barY, z, MULLION);
    soffit.box(g, 0.1, 0.1, hx + g / 2, barY, z, MULLION);
  }
}

export function applyWorldPlane(w: number, h: number, matrix: THREE.Matrix4, yaw = 0): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  if (yaw) geo.rotateY(yaw);
  geo.applyMatrix4(matrix);
  return geo;
}

