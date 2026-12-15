/**
 * SUPER STAR PARTY — board overview pictures for the board menu and the
 * party line-up screen.
 *
 * Each board is built once, shot from high above (the title orbit's fit, so
 * the whole board and its scenery are in frame), and kept as a canvas for
 * the rest of the session. The board is disposed straight after the shot.
 *
 * Presentation only: it never touches match state or the rng.
 */
import * as THREE from "three";
import { world } from "../main";
import { buildBoardScene } from "./boardScene";
import { boardDef, boardIds, type BoardId } from "./registry";
import { titleOrbitNear, titleOrbitPose } from "./titleOrbit";

/** Picture size in pixels (16:10). The shot renders at twice this and is scaled down to smooth the edges. */
export const SNAPSHOT_W = 640;
export const SNAPSHOT_H = 400;
const SUPERSAMPLE = 2;
const FOV = 40;
/** A little toward the south-east, so the board reads as 3D rather than a flat map. */
const YAW_T = 6;

const cache = new Map<BoardId, HTMLCanvasElement>();

/** Render targets hold linear color; the picture is shown as sRGB. */
let toSrgb: Uint8Array | null = null;
function srgbTable(): Uint8Array {
  if (toSrgb) return toSrgb;
  toSrgb = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    toSrgb[i] = Math.round(Math.min(1, Math.max(0, s)) * 255);
  }
  return toSrgb;
}

/** True once `id` has a picture (getting it is then instant). */
export function hasBoardSnapshot(id: BoardId): boolean {
  return cache.has(id);
}

// ---- Pictures kept between visits ----------------------------------------
//
// A board picture costs a full board build and a big read-back, which a phone
// feels as a freeze. Each finished picture is saved (as a small JPEG) and
// loaded again on later visits. Each saved picture carries the build id (the
// commit), so a new build draws its pictures afresh and a stale one is never
// shown. Off in dev, where the code changes without a new build id.
const STORE_PREFIX = "ssp:boardpic:";
const STORE_TAG = `${SNAPSHOT_W}x${SNAPSHOT_H}@${__BUILD_ID__}`;
const persistOn = (): boolean => !import.meta.env.DEV && typeof localStorage !== "undefined";
const restoring = new Map<BoardId, Promise<void>>();

function restorePicture(id: BoardId): Promise<void> {
  const known = restoring.get(id);
  if (known) return known;
  let run: Promise<void> = Promise.resolve();
  try {
    if (persistOn() && typeof Image !== "undefined") {
      const raw = localStorage.getItem(STORE_PREFIX + id);
      const saved = raw ? (JSON.parse(raw) as { tag?: string; data?: string }) : null;
      if (saved && saved.tag === STORE_TAG && typeof saved.data === "string") {
        const img = new Image();
        img.decoding = "async";
        img.src = saved.data;
        run = img
          .decode()
          .then(() => {
            if (cache.has(id)) return;
            const out = document.createElement("canvas");
            out.width = SNAPSHOT_W;
            out.height = SNAPSHOT_H;
            out.getContext("2d")?.drawImage(img, 0, 0, SNAPSHOT_W, SNAPSHOT_H);
            cache.set(id, out);
          })
          .catch(() => undefined);
      } else if (raw) {
        localStorage.removeItem(STORE_PREFIX + id);
      }
    }
  } catch {
    /* storage blocked or bad entry: draw the picture instead */
  }
  restoring.set(id, run);
  return run;
}

function savePicture(id: BoardId, pic: HTMLCanvasElement): void {
  if (!persistOn()) return;
  whenIdle(() => {
    try {
      const data = pic.toDataURL("image/jpeg", 0.86);
      localStorage.setItem(STORE_PREFIX + id, JSON.stringify({ tag: STORE_TAG, data }));
    } catch {
      /* storage full or blocked: the picture is just drawn again next visit */
    }
  });
}

function whenIdle(fn: () => void, timeout = 1200): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 60);
}

const idle = (): Promise<void> => new Promise((resolve) => whenIdle(() => resolve()));

// Start loading saved pictures as soon as this module arrives (it is fetched
// ahead of the board menu), so the menu usually has them all at once.
for (const id of boardIds()) void restorePicture(id);

// ---- Drawing a picture ----------------------------------------------------

/**
 * Builds the board, draws it from high above into a fresh render target and
 * throws the board away again, in one go (the board build touches the shared
 * lights). Returns the render target holding the shot; the caller disposes it.
 */
function shoot(id: BoardId): THREE.WebGLRenderTarget | null {
  const renderer = world.renderer;
  const scene = world.scene;
  if (!renderer || !scene) return null;

  const hidden: THREE.Object3D[] = [];
  for (const obj of scene.children) {
    if (obj.visible && !(obj as THREE.Light).isLight) {
      obj.visible = false;
      hidden.push(obj);
    }
  }
  const def = boardDef(id);
  const w = SNAPSHOT_W * SUPERSAMPLE;
  const h = SNAPSHOT_H * SUPERSAMPLE;
  const prevTarget = renderer.getRenderTarget();
  let board: ReturnType<typeof buildBoardScene> | null = null;
  let rt: THREE.WebGLRenderTarget | null = null;
  try {
    const tBuild = performance.now();
    board = buildBoardScene(def);
    board.update(0);
    const tShot = performance.now();
    const cam = new THREE.PerspectiveCamera(FOV, w / h, 0.1, 4000);
    const pose = titleOrbitPose(def, YAW_T, w / h, FOV);
    cam.position.copy(pose.pos);
    cam.lookAt(pose.look);
    cam.near = titleOrbitNear(pose);
    cam.far = pose.pos.distanceTo(pose.look) * 4;
    cam.updateProjectionMatrix();

    rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    mark("ssp:board-build", tBuild, tShot);
    mark("ssp:board-shot", tShot, performance.now());
    return rt;
  } catch (e) {
    console.warn(`[SSP] board picture for ${id} failed:`, e);
    rt?.dispose();
    return null;
  } finally {
    renderer.setRenderTarget(prevTarget);
    board?.dispose();
    for (const obj of hidden) obj.visible = true;
  }
}

/** Timing marks for the menu smoothness probe (no-ops where unsupported). */
function mark(name: string, start: number, end: number): void {
  try {
    performance.measure(name, { start, end });
  } catch {
    /* older browsers */
  }
}

/** GL rows run bottom-up: flip while converting to sRGB, rows [y0, y1) of the picture. */
function convertRows(px: Uint8Array, data: Uint8ClampedArray, w: number, h: number, y0: number, y1: number): void {
  const lut = srgbTable();
  for (let y = y0; y < y1; y++) {
    const src = (h - 1 - y) * w * 4;
    const dst = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      data[dst + x] = lut[px[src + x]];
      data[dst + x + 1] = lut[px[src + x + 1]];
      data[dst + x + 2] = lut[px[src + x + 2]];
      data[dst + x + 3] = 255;
    }
  }
}

/** Scales the converted big picture down into the kept canvas. */
function finish(id: BoardId, big: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = SNAPSHOT_W;
  out.height = SNAPSHOT_H;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(big, 0, 0, SNAPSHOT_W, SNAPSHOT_H);
  cache.set(id, out);
  savePicture(id, out);
  return out;
}

/**
 * The overview picture of a board, rendered on first use. Null when there is
 * no renderer (or the shot failed); callers show a plain card instead.
 * Anything already in the scene is hidden for the shot and shown again after.
 * Use this only while the screen is covered: it is one long piece of work.
 */
export function boardSnapshot(id: BoardId): HTMLCanvasElement | null {
  const hit = cache.get(id);
  if (hit) return hit;
  const renderer = world.renderer;
  const rt = shoot(id);
  if (!rt || !renderer) return null;
  try {
    const w = rt.width;
    const h = rt.height;
    const px = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    const big = document.createElement("canvas");
    big.width = w;
    big.height = h;
    const bctx = big.getContext("2d")!;
    const img = bctx.createImageData(w, h);
    convertRows(px, img.data, w, h, 0, h);
    bctx.putImageData(img, 0, 0);
    return finish(id, big);
  } catch (e) {
    console.warn(`[SSP] board picture for ${id} failed:`, e);
    return null;
  } finally {
    rt.dispose();
  }
}

const preparing = new Map<BoardId, Promise<HTMLCanvasElement | null>>();

/**
 * The same picture, made in small steps in idle moments while a menu is open:
 * a saved copy when there is one; otherwise the board shot, an asynchronous
 * read-back (no wait on the GPU) and the colour conversion in slices. The one
 * piece that cannot be split is the board build and draw. `stillWanted` is
 * asked just before that build; once it says no, nothing is built.
 */
export function prepareBoardSnapshot(
  id: BoardId,
  stillWanted: () => boolean = () => true,
): Promise<HTMLCanvasElement | null> {
  const hit = cache.get(id);
  if (hit) return Promise.resolve(hit);
  const known = preparing.get(id);
  if (known) return known;
  const run = (async (): Promise<HTMLCanvasElement | null> => {
    await restorePicture(id);
    if (cache.has(id)) return cache.get(id)!;
    await idle();
    if (cache.has(id)) return cache.get(id)!;
    // The build swaps shared board state (the built board, the key light), so
    // it only runs while the asking menu is still open, never under a match.
    if (!stillWanted()) return null;
    const renderer = world.renderer;
    const rt = shoot(id);
    if (!rt || !renderer) return null;
    let rtLive = true;
    const dropTarget = (): void => {
      if (rtLive) rt.dispose();
      rtLive = false;
    };
    try {
      const w = rt.width;
      const h = rt.height;
      const px = new Uint8Array(w * h * 4);
      const readAsync = (renderer as unknown as { readRenderTargetPixelsAsync?: WebGLReadAsync }).readRenderTargetPixelsAsync;
      if (typeof readAsync === "function") {
        await readAsync.call(renderer, rt, 0, 0, w, h, px);
      } else {
        renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
      }
      dropTarget();
      if (cache.has(id)) return cache.get(id)!;
      const big = document.createElement("canvas");
      big.width = w;
      big.height = h;
      const bctx = big.getContext("2d")!;
      const img = bctx.createImageData(w, h);
      const SLICES = 4;
      for (let i = 0; i < SLICES; i++) {
        await idle();
        convertRows(px, img.data, w, h, Math.floor((h * i) / SLICES), Math.floor((h * (i + 1)) / SLICES));
      }
      await idle();
      if (cache.has(id)) return cache.get(id)!;
      bctx.putImageData(img, 0, 0);
      return finish(id, big);
    } catch (e) {
      dropTarget();
      console.warn(`[SSP] board picture for ${id} failed:`, e);
      return null;
    }
  })().finally(() => preparing.delete(id));
  preparing.set(id, run);
  return run;
}

type WebGLReadAsync = (
  renderTarget: THREE.WebGLRenderTarget,
  x: number,
  y: number,
  width: number,
  height: number,
  buffer: Uint8Array,
) => Promise<unknown>;
