/**
 * SUPER STAR PARTY — Board-specific Opening Ceremony Spot (round-circle hub).
 *
 * Every board gets a distinctive, non-blocking circular plaza medallion centered
 * around `def.startIndex` where players gather at the start of the match to line up,
 * roll for turn order, receive starting coins, and head out onto the path.
 *
 * Presentation only — never modifies match state, never draws from rng.ts, and sits
 * flush under the start disk so it never blocks `startIndex` or the first hop.
 */
import * as THREE from "three";
import { palette } from "@ssp/shared/palette";
import { groundHeight, type BoardDef } from "./boardData";
import type { BoardTextures } from "./boardTextures";

function makeHubTexture(theme: BoardDef["theme"]): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const cx = S / 2;
  const cy = S / 2;

  ctx.clearRect(0, 0, S, S);

  if (theme === "carnival") {
    // Festive striped carousel-plaza medallion with star inlays
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 120, 0, Math.PI * 2);
    ctx.clip();
    const wedges = 16;
    for (let i = 0; i < wedges; i++) {
      const a0 = (i * Math.PI * 2) / wedges;
      const a1 = ((i + 1) * Math.PI * 2) / wedges;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 122, a0, a1);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? palette.cream : "#FFE299";
      ctx.fill();
    }
    ctx.restore();
    // Outer festive candy border + ink trim
    ctx.strokeStyle = palette.candy;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, 114, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 121, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 78, 0, Math.PI * 2);
    ctx.fillStyle = "#FFF7E6";
    ctx.fill();
    ctx.strokeStyle = palette.sunDeep;
    ctx.lineWidth = 6;
    ctx.stroke();
  } else if (theme === "cruise") {
    // Nautical brass compass-rose inlaid teak deck circle
    ctx.beginPath();
    ctx.arc(cx, cy, 120, 0, Math.PI * 2);
    ctx.fillStyle = "#E7C58B";
    ctx.fill();
    // Brass compass points
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 108 : 82;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a - 0.14) * 32, cy + Math.sin(a - 0.14) * 32);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.lineTo(cx + Math.cos(a + 0.14) * 32, cy + Math.sin(a + 0.14) * 32);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "#1D4E89" : "#D4AF37";
      ctx.fill();
    }
    ctx.strokeStyle = "#B88928";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 115, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#1D4E89";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 122, 0, Math.PI * 2);
    ctx.stroke();
  } else if (theme === "mall") {
    // Bubble Gum Mall glossy pastel terrazzo star-atrium plaza
    ctx.beginPath();
    ctx.arc(cx, cy, 120, 0, Math.PI * 2);
    ctx.fillStyle = "#FFF0F7";
    ctx.fill();
    // Concentric pastel rings
    ctx.strokeStyle = "#FF7EB6";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#5CE1E6";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 90, 0, Math.PI * 2);
    ctx.stroke();
    // Center sparkle star emblem
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 64 : 28;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = palette.sun;
    ctx.fill();
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    // Downtown: clean stone Central Station rotunda plaza
    ctx.beginPath();
    ctx.arc(cx, cy, 120, 0, Math.PI * 2);
    ctx.fillStyle = "#E4DFD3";
    ctx.fill();
    ctx.strokeStyle = "#B6AE9E";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();
    // Radial paving joints
    ctx.strokeStyle = "#C6BFAF";
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.lineTo(cx + Math.cos(a) * 116, cy + Math.sin(a) * 116);
      ctx.stroke();
    }
    ctx.strokeStyle = "#5B606E";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 121, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build the circular Opening Ceremony Hub around `def.startIndex`.
 * One flat textured disc + subtle decorative border ring (2 draw calls max,
 * zero shadow overhead, sits slightly above lanes and below space disks).
 */
export function buildOpeningHub(def: BoardDef, kit: BoardTextures): THREE.Group {
  const root = new THREE.Group();
  root.name = `opening-hub:${def.theme}`;
  const start = def.spaces[def.startIndex];
  if (!start) return root;

  const y = groundHeight(def, start.x, start.y);
  const radius = def.theme === "cruise" ? 2.15 : def.theme === "mall" ? 2.55 : 2.35;

  const tex = makeHubTexture(def.theme);
  const mat = new THREE.MeshToonMaterial({
    map: tex,
    gradientMap: kit.grad,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
  });
  mat.addEventListener("dispose", () => tex.dispose());

  const discGeo = new THREE.CircleGeometry(radius, 36);
  discGeo.rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, mat);
  disc.position.set(start.x, y + 0.042, start.y);
  disc.receiveShadow = true;
  disc.renderOrder = 0;
  root.add(disc);

  // Subtle low-profile perimeter collar ring so the hub reads crisply as a plaza stage
  const rimColor =
    def.theme === "mall"
      ? "#FF85B3"
      : def.theme === "cruise"
        ? "#D4AF37"
        : def.theme === "downtown"
          ? "#B6AE9E"
          : palette.sun;
  const ringGeo = new THREE.TorusGeometry(radius, 0.055, 8, 36);
  ringGeo.rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshToonMaterial({ color: rimColor, gradientMap: kit.grad }),
  );
  ring.position.set(start.x, y + 0.055, start.y);
  ring.receiveShadow = true;
  root.add(ring);

  return root;
}
