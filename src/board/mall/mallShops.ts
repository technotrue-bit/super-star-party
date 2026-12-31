/**
 * SUPER STAR PARTY — Bubble Gum Mall shops (presentation only).
 *
 * 64 open storefronts: one merged vertex-coloured mesh for shells, roofs,
 * awnings, counters and goods, plus one named-sign mesh that shares a single
 * canvas atlas. Cheap on phones: two draw calls, fewer triangles than the
 * old closed white boxes.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { palette } from "@ssp/shared/palette";
import type { BoardTextures } from "../boardTextures";
import type { MallRoomDef } from "../boards/mallData";
import { MALL_FLOOR1_Y, MALL_FLOOR2_Y } from "../boards/mallData";
import { fxMulberry32 } from "../lively/fxRng";

export interface MallShopsHandle {
  group: THREE.Group;
  textures: THREE.Texture[];
  /** Shop-only triangle count (geometry * instances; merged meshes count once). */
  triangles: number;
  /** Shop-only draw calls (one mesh per material). */
  drawCalls: number;
}

/** Previous shop pass: 5 instanced boxes (shell, awning, sign, 2 shelves, 5 goods). */
export const PREV_SHOP_TRIANGLES = 64 * 12 + 64 * 12 + 64 * 12 + 128 * 12 + 320 * 12;
export const PREV_SHOP_DRAW_CALLS = 5;

const ATLAS_COLS = 8;
const ATLAS_ROWS = 8;
const ATLAS_CELL_W = 256;
const ATLAS_CELL_H = 64;
const ATLAS_W = ATLAS_COLS * ATLAS_CELL_W;
const ATLAS_H = ATLAS_ROWS * ATLAS_CELL_H;

const CATEGORY_WALL: Record<MallRoomDef["category"], string> = {
  candy: palette.candy,
  toys: palette.sun,
  fashion: palette.berry,
  arcade: palette.bubble,
  music: palette.lava,
  bakery: palette.heroJack,
  plush: palette.heroTusk,
  books: palette.mint,
};

const CATEGORY_GOODS: Record<MallRoomDef["category"], readonly [string, string, string]> = {
  candy: [palette.sun, palette.bubble, palette.mint],
  toys: [palette.lava, palette.berry, palette.bubble],
  fashion: [palette.cream, palette.candy, palette.sun],
  arcade: [palette.sun, palette.candy, palette.mint],
  music: [palette.ink, palette.sun, palette.berry],
  bakery: [palette.cream, palette.candy, palette.sun],
  plush: [palette.cream, palette.bubble, palette.sun],
  books: [palette.sun, palette.berry, palette.lava],
};

const tmpColor = new THREE.Color();
const tmpMat = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScl = new THREE.Vector3(1, 1, 1);
const tmpEuler = new THREE.Euler();

function mixHex(a: string, b: string, t: number): string {
  return tmpColor.set(a).lerp(new THREE.Color(b), t).getHexString().replace(/^/, "#");
}

function dimHex(hex: string, t: number): string {
  return mixHex(hex, palette.ink, t);
}

function lightHex(hex: string, t: number): string {
  return mixHex(hex, palette.cream, t);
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

function compose(x: number, y: number, z: number, yaw: number, pitch = 0): THREE.Matrix4 {
  tmpEuler.set(pitch, yaw, 0);
  tmpQuat.setFromEuler(tmpEuler);
  tmpPos.set(x, y, z);
  tmpScl.set(1, 1, 1);
  return tmpMat.compose(tmpPos, tmpQuat, tmpScl);
}

class ShopParts {
  readonly list: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: string, matrix?: THREE.Matrix4): void {
    const g = paint(geo, color);
    if (matrix) g.applyMatrix4(matrix);
    this.list.push(g);
  }

  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string,
    yaw = 0,
    pitch = 0,
  ): void {
    this.add(new THREE.BoxGeometry(w, h, d), color, compose(x, y, z, yaw, pitch).clone());
  }

  plane(w: number, h: number, x: number, y: number, z: number, color: string, yaw: number, pitch: number): void {
    this.add(new THREE.PlaneGeometry(w, h), color, compose(x, y, z, yaw, pitch).clone());
  }

  octa(r: number, x: number, y: number, z: number, color: string, yaw = 0): void {
    const g = new THREE.OctahedronGeometry(r, 0);
    this.add(g, color, compose(x, y, z, yaw).clone());
  }

  build(mat: THREE.Material, name: string): THREE.Mesh {
    const merged = mergeGeometries(this.list, false);
    for (const p of this.list) p.dispose();
    this.list.length = 0;
    if (!merged) throw new Error(`[SSP] mall shop merge failed: ${name}`);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function wrapShopName(name: string): string[] {
  if (name.length <= 13) return [name];
  const words = name.split(" ");
  if (words.length === 1) return [name];
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

function drawShopSignAtlas(rooms: readonly MallRoomDef[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = palette.ink;
  ctx.fillRect(0, 0, ATLAS_W, ATLAS_H);

  for (let i = 0; i < rooms.length; i++) {
    const rm = rooms[i];
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    const x = col * ATLAS_CELL_W;
    const y = row * ATLAS_CELL_H;
    const pad = 4;
    ctx.fillStyle = palette.cream;
    roundRect(ctx, x + pad, y + pad, ATLAS_CELL_W - pad * 2, ATLAS_CELL_H - pad * 2, 12);
    ctx.fill();
    ctx.fillStyle = rm.accent;
    ctx.fillRect(x + pad, y + pad, 14, ATLAS_CELL_H - pad * 2);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrapShopName(rm.name);
    const cx = x + ATLAS_CELL_W / 2 + 4;
    const cy = y + ATLAS_CELL_H / 2;
    const size = lines.length > 1 || rm.name.length > 16 ? 20 : 24;
    ctx.font = `700 ${size}px Fredoka, system-ui, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = palette.cream;
    ctx.fillStyle = palette.ink;
    const maxW = ATLAS_CELL_W - 40;
    if (lines.length === 1) {
      ctx.strokeText(lines[0], cx, cy, maxW);
      ctx.fillText(lines[0], cx, cy, maxW);
    } else {
      ctx.strokeText(lines[0], cx, cy - 11, maxW);
      ctx.fillText(lines[0], cx, cy - 11, maxW);
      ctx.strokeText(lines[1], cx, cy + 11, maxW);
      ctx.fillText(lines[1], cx, cy + 11, maxW);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function setAtlasUv(geo: THREE.BufferGeometry, index: number): void {
  const col = index % ATLAS_COLS;
  const row = Math.floor(index / ATLAS_COLS);
  const uPad = 0.004;
  const vPad = 0.008;
  const u0 = col / ATLAS_COLS + uPad;
  const u1 = (col + 1) / ATLAS_COLS - uPad;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + vPad;
  const v1 = 1 - row / ATLAS_ROWS - vPad;
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
  }
}

function worldOf(rm: MallRoomDef, lx: number, ly: number, lz: number): THREE.Vector3 {
  const c = Math.cos(rm.yaw);
  const s = Math.sin(rm.yaw);
  return new THREE.Vector3(rm.x + lx * c + lz * s, ly, rm.z - lx * s + lz * c);
}

function addGoods(
  parts: ShopParts,
  rm: MallRoomDef,
  baseY: number,
  w: number,
  d: number,
  goods: readonly [string, string, string],
  fx: () => number,
): void {
  const yaw = rm.yaw;
  const putBox = (bw: number, bh: number, bd: number, lx: number, ly: number, lz: number, color: string, extraYaw = 0): void => {
    const p = worldOf(rm, lx, baseY + ly, lz);
    parts.box(bw, bh, bd, p.x, p.y, p.z, color, yaw + extraYaw);
  };
  const putOcta = (r: number, lx: number, ly: number, lz: number, color: string): void => {
    const p = worldOf(rm, lx, baseY + ly, lz);
    parts.octa(r, p.x, p.y, p.z, color, yaw);
  };

  const xs = [-w * 0.22, 0, w * 0.22];
  const z = d * 0.08;
  switch (rm.category) {
    case "candy":
      for (let i = 0; i < 3; i++) putOcta(0.28 + fx() * 0.06, xs[i], 0.95, z, goods[i]);
      break;
    case "toys":
      putBox(0.42, 0.42, 0.42, xs[0], 0.92, z, goods[0]);
      putBox(0.32, 0.55, 0.32, xs[1], 0.98, z, goods[1], 0.3);
      putBox(0.38, 0.28, 0.5, xs[2], 0.86, z, goods[2]);
      break;
    case "fashion":
      putBox(0.22, 1.15, 0.18, xs[0], 1.15, z, goods[0]);
      putBox(0.22, 1.05, 0.18, xs[2], 1.1, z, goods[1]);
      putBox(0.5, 0.22, 0.36, 0, 0.82, z + 0.12, goods[2]);
      break;
    case "arcade":
      putBox(0.52, 1.2, 0.4, xs[0], 1.16, z, goods[0]);
      putBox(0.52, 1.1, 0.4, xs[2], 1.1, z, goods[1]);
      break;
    case "music":
      putBox(0.48, 0.72, 0.3, xs[0], 1.06, z, palette.ink);
      putBox(0.4, 0.1, 0.4, xs[2], 0.9, z, goods[0], 0.35);
      break;
    case "bakery":
      putBox(0.48, 0.24, 0.48, xs[0], 0.86, z, goods[0]);
      putBox(0.42, 0.32, 0.42, xs[2], 0.92, z, goods[2]);
      break;
    case "plush":
      putOcta(0.34, xs[0], 0.98, z, goods[0]);
      putOcta(0.28, xs[1], 0.92, z, goods[1]);
      putOcta(0.32, xs[2], 0.96, z, goods[2]);
      break;
    case "books":
      putBox(0.14, 0.62, 0.4, xs[0], 1.02, z, goods[0], 0.05);
      putBox(0.14, 0.52, 0.38, xs[1], 0.96, z, goods[1], -0.08);
      putBox(0.14, 0.58, 0.4, xs[2], 1.0, z, goods[2], 0.1);
      break;
    default: {
      const _never: never = rm.category;
      void _never;
      break;
    }
  }
}

/**
 * Open-front shops: coloured interiors you can see into, painted roofs/backs,
 * readable named signs, and bigger category goods. Two draw calls.
 */
export function buildMallShops(kit: BoardTextures, rooms: readonly MallRoomDef[]): MallShopsHandle {
  const fx = fxMulberry32(0xb0bb1e);
  const group = new THREE.Group();
  group.name = "mall:shops";
  const parts = new ShopParts();
  const signGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < rooms.length; i++) {
    const rm = rooms[i];
    const baseY = rm.floor === 1 ? MALL_FLOOR1_Y : MALL_FLOOR2_Y;
    const h = rm.floor === 1 ? 2.7 : 2.9;
    const w = rm.w * 0.94;
    const d = rm.d * 0.78;
    const yaw = rm.yaw;
    const wall = CATEGORY_WALL[rm.category];
    const trim = rm.accent;
    const floorCol = dimHex(wall, 0.42);
    const ceilCol = lightHex(wall, 0.28);
    const backCol = dimHex(wall, 0.22);
    const roofCol = dimHex(wall, 0.12);

    const back = worldOf(rm, 0, baseY + h / 2, -d / 2);
    const backOut = worldOf(rm, 0, baseY + h / 2, -d / 2 - 0.03);
    const left = worldOf(rm, -w / 2, baseY + h / 2, 0);
    const right = worldOf(rm, w / 2, baseY + h / 2, 0);
    const ceil = worldOf(rm, 0, baseY + h, 0);
    const floorP = worldOf(rm, 0, baseY + 0.03, 0);
    const roof = worldOf(rm, 0, baseY + h + 0.1, -0.04);
    const awning = worldOf(rm, 0, baseY + h - 0.08, d * 0.42);
    const lintel = worldOf(rm, 0, baseY + h - 0.16, d / 2);
    const jambL = worldOf(rm, -w / 2 + 0.07, baseY + h / 2, d / 2);
    const jambR = worldOf(rm, w / 2 - 0.07, baseY + h / 2, d / 2);
    const counter = worldOf(rm, 0, baseY + 0.38, -d * 0.12);
    const signFace = worldOf(rm, 0, baseY + h + 0.48, d * 0.55);
    const signBackFace = worldOf(rm, 0, baseY + h + 0.72, -d / 2 - 0.08);
    const backWin = worldOf(rm, 0, baseY + h * 0.52, -d / 2 - 0.02);
    const backStripe = worldOf(rm, 0, baseY + 0.18, -d / 2 - 0.015);

    // Inward-facing planes so the walkway looks into a real room.
    parts.plane(w, h, back.x, back.y, back.z, wall, yaw, 0);
    parts.plane(d, h, left.x, left.y, left.z, wall, yaw + Math.PI / 2, 0);
    parts.plane(d, h, right.x, right.y, right.z, wall, yaw - Math.PI / 2, 0);
    parts.plane(w - 0.04, d - 0.04, floorP.x, floorP.y, floorP.z, floorCol, yaw, -Math.PI / 2);
    parts.plane(w, d, ceil.x, ceil.y, ceil.z, ceilCol, yaw, Math.PI / 2);

    // Painted roof / underside so shops are not gray slabs from below.
    parts.box(w * 1.08, 0.18, d * 1.1, roof.x, roof.y, roof.z, roofCol, yaw);
    // Back facade: darker wall + window + kick stripe.
    parts.plane(w * 0.92, h * 0.92, backOut.x, backOut.y, backOut.z, backCol, yaw + Math.PI, 0);
    parts.plane(w * 0.42, h * 0.38, backWin.x, backWin.y, backWin.z, mixHex(trim, palette.ink, 0.35), yaw + Math.PI, 0);
    parts.box(w * 0.96, 0.16, 0.08, backStripe.x, backStripe.y, backStripe.z, trim, yaw);

    // Front frame (open doorway). Thin planes for the jambs keep triangle count down.
    parts.plane(0.16, h, jambL.x, jambL.y, jambL.z, trim, yaw + Math.PI / 2, 0);
    parts.plane(0.16, h, jambR.x, jambR.y, jambR.z, trim, yaw - Math.PI / 2, 0);
    parts.box(w, 0.22, 0.14, lintel.x, lintel.y, lintel.z, trim, yaw);

    parts.box(w * 0.96, 0.28, 0.7, awning.x, awning.y, awning.z, trim, yaw, 0.28);
    parts.box(w * 0.72, 0.52, 0.42, counter.x, counter.y, counter.z, palette.cream, yaw);

    addGoods(parts, rm, baseY, w, d, CATEGORY_GOODS[rm.category], fx);

    const signW = Math.max(1.6, w * 0.86);
    const signH = 0.5;
    const sign = new THREE.PlaneGeometry(signW, signH);
    sign.applyMatrix4(compose(signFace.x, signFace.y, signFace.z, yaw).clone());
    setAtlasUv(sign, i);
    signGeos.push(sign);
    const rear = new THREE.PlaneGeometry(signW * 0.92, signH * 0.9);
    rear.applyMatrix4(compose(signBackFace.x, signBackFace.y, signBackFace.z, yaw + Math.PI).clone());
    setAtlasUv(rear, i);
    signGeos.push(rear);
  }

  const shopMat = new THREE.MeshToonMaterial({
    color: palette.white,
    gradientMap: kit.grad,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const shops = parts.build(shopMat, "mall:rooms-shell");
  group.add(shops);

  const atlas = drawShopSignAtlas(rooms);
  const signMerged = mergeGeometries(signGeos, false);
  for (const g of signGeos) g.dispose();
  if (!signMerged) throw new Error("[SSP] mall sign merge failed");
  const signs = new THREE.Mesh(
    signMerged,
    new THREE.MeshBasicMaterial({
      map: atlas,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  );
  signs.name = "mall:rooms-signs";
  signs.castShadow = false;
  group.add(signs);

  const shopTris = (() => {
    const g = shops.geometry;
    const idx = g.getIndex();
    return idx ? idx.count / 3 : g.getAttribute("position").count / 3;
  })();
  const signTris = (() => {
    const g = signs.geometry;
    const idx = g.getIndex();
    return idx ? idx.count / 3 : g.getAttribute("position").count / 3;
  })();

  return {
    group,
    textures: [atlas],
    triangles: shopTris + signTris,
    drawCalls: 2,
  };
}
