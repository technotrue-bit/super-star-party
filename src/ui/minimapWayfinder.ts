/**
 * SUPER STAR PARTY — Live Board Minimap, Wayfinding Compass & Waypoint HUD.
 *
 * Implements Interface & Wayfinding pillars:
 *   - Minimap / Compass pointing directly toward the active Star space
 *   - Waypoints / Markers with shape-coded + color-coded icons (no hue-only signaling)
 *   - Progressive disclosure & Safe-area/overscan compliance (compact toggle button;
 *     never obstructs the 3D board viewport and uses zero backdrop-filter)
 */
import * as THREE from "three";
import { a11yState, t } from "./accessibilityAndLocale";

export interface MinimapSpaceNode {
  index: number;
  x: number;
  z: number;
  kind: string;
}

export interface MinimapActor {
  name: string;
  color: string;
  x: number;
  z: number;
  isCurrent: boolean;
}

export interface MinimapHandle {
  update(actors: readonly MinimapActor[], starSpaceIndex: number, spacesAway: number): void;
  toggle(): void;
  setOpen(open: boolean): void;
  dispose(): void;
}

export function createBoardMinimap(spaces: readonly MinimapSpaceNode[]): MinimapHandle {
  const root = document.createElement("div");
  root.style.cssText = `
    position: fixed;
    left: calc(14px + env(safe-area-inset-left, 0px) + var(--ssp-overscan, 0px));
    bottom: calc(96px + env(safe-area-inset-bottom, 0px) + var(--ssp-overscan, 0px));
    z-index: 65;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    pointer-events: none;
    font-family: 'Fredoka', system-ui, sans-serif;
  `;

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.style.cssText = `
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 11px;
    border-radius: 10px;
    border: 3px solid #2b1d4e;
    background: #fff9ec;
    color: #2b1d4e;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 3px 0 #2b1d4e;
    cursor: pointer;
    font-variant-numeric: tabular-nums;
  `;
  const arrowSpan = document.createElement("span");
  arrowSpan.textContent = "▲";
  arrowSpan.style.cssText = "display:inline-block;color:#ff8a00;transition:transform 120ms linear;";
  const labelSpan = document.createElement("span");
  labelSpan.textContent = `${t("minimap")} · ★`;
  toggleBtn.append(arrowSpan, labelSpan);

  const mapBox = document.createElement("div");
  mapBox.style.cssText = `
    pointer-events: auto;
    width: 158px;
    height: 158px;
    border-radius: 14px;
    border: 3px solid #2b1d4e;
    background: rgba(25, 19, 48, 0.92);
    box-shadow: 0 6px 0 rgba(43, 29, 78, 0.7);
    overflow: hidden;
    display: none;
    position: relative;
  `;

  const canvas = document.createElement("canvas");
  canvas.width = 158;
  canvas.height = 158;
  canvas.style.cssText = "width:100%;height:100%;display:block;";
  mapBox.appendChild(canvas);

  root.append(mapBox, toggleBtn);
  document.body.appendChild(root);

  // Precompute normalized board bounds
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of spaces) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }
  const span = Math.max(1, maxX - minX, maxZ - minZ);
  const pad = 16;
  const drawSize = 158 - pad * 2;
  const toCanvasX = (x: number): number => pad + ((x - minX) / span) * drawSize;
  const toCanvasY = (z: number): number => pad + ((z - minZ) / span) * drawSize;

  // Precompute static space coordinates once (zero per-frame array allocations)
  const spacePts = spaces.map((s) => ({
    index: s.index,
    kind: s.kind,
    cx: toCanvasX(s.x),
    cy: toCanvasY(s.z),
  }));

  let open = false;
  let lastArrowDeg = Number.NaN;
  let lastLabel = "";
  let lastCanvasDrawMs = 0;
  let forceDraw = false;

  const setOpen = (next: boolean): void => {
    open = next;
    mapBox.style.display = open ? "block" : "none";
    if (open) forceDraw = true;
  };
  const toggle = (): void => setOpen(!open);
  toggleBtn.addEventListener("click", toggle);

  const onKey = (e: KeyboardEvent): void => {
    if (e.code === a11yState.keys.minimap && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA") toggle();
    }
  };
  window.addEventListener("keydown", onKey);

  const ctx = canvas.getContext("2d");

  const update = (actors: readonly MinimapActor[], starSpaceIndex: number, spacesAway: number): void => {
    const star = spaces[starSpaceIndex] ?? spaces[0];
    let active = actors[0];
    for (let i = 0; i < actors.length; i++) {
      if (actors[i].isCurrent) {
        active = actors[i];
        break;
      }
    }
    if (star && active) {
      const deg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(star.x - active.x, -(star.z - active.z))));
      if (Number.isNaN(lastArrowDeg) || Math.abs(deg - lastArrowDeg) >= 2) {
        lastArrowDeg = deg;
        arrowSpan.style.transform = `rotate(${deg}deg)`;
      }
    }
    const distText = Number.isFinite(spacesAway) && spacesAway >= 0 ? ` ${spacesAway}` : "";
    const nextLabel = `${t("minimap")} · ★${distText}`;
    if (nextLabel !== lastLabel) {
      lastLabel = nextLabel;
      labelSpan.textContent = nextLabel;
    }

    if (!open || !ctx) return;
    const now = performance.now();
    if (!forceDraw && now - lastCanvasDrawMs < 66) return;
    forceDraw = false;
    lastCanvasDrawMs = now;

    ctx.clearRect(0, 0, 158, 158);

    // Connect loop path
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < spacePts.length; i++) {
      const p = spacePts[i];
      if (i === 0) ctx.moveTo(p.cx, p.cy);
      else ctx.lineTo(p.cx, p.cy);
    }
    ctx.closePath();
    ctx.stroke();

    // Draw board spaces
    for (let i = 0; i < spacePts.length; i++) {
      const p = spacePts[i];
      const isStar = p.index === starSpaceIndex;
      ctx.fillStyle = isStar
        ? "#ffd23f"
        : p.kind === "red"
        ? "#ff5a79"
        : p.kind === "green"
        ? "#40e0a8"
        : p.kind === "shop"
        ? "#ff9e3d"
        : "#68b5ff";
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, isStar ? 5.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (isStar) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // Draw players with distinct outlines (current player gets white halo diamond)
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const cx = toCanvasX(a.x);
      const cy = toCanvasY(a.z);
      ctx.fillStyle = a.color;
      ctx.strokeStyle = a.isCurrent ? "#ffffff" : "#18102b";
      ctx.lineWidth = a.isCurrent ? 2.2 : 1.4;
      ctx.beginPath();
      if (a.isCurrent) {
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx + 6, cy);
        ctx.lineTo(cx, cy + 6);
        ctx.lineTo(cx - 6, cy);
        ctx.closePath();
      } else {
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }
  };

  return {
    update,
    toggle,
    setOpen,
    dispose() {
      window.removeEventListener("keydown", onKey);
      toggleBtn.removeEventListener("click", toggle);
      root.remove();
    },
  };
}
