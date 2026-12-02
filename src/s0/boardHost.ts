/**
 * S0 board side: the REAL board scene (buildBoardScene, carnival board) in its own renderer,
 * plus the pause / free / restore steps used around a minigame round.
 *   keep: stop drawing and shrink the canvas to 1x1; the WebGL context and GPU data stay.
 *   lose: WEBGL_lose_context.loseContext() frees the GPU; restoreContext() on return, three re-uploads.
 */
import * as THREE from "three";
import { palette } from "../config/palette";
import { settings } from "../config/settings";
import { activeBoard } from "../board/registry";
import { buildBoardScene, type BoardScene } from "../board/boardScene";
import { fitAppToViewport, onViewportChange, viewportSize } from "../ui/viewport";
import { world } from "./worldStub";
import { nextFrame, round1, sampleFrames } from "./stats";

export type FreeMode = "keep" | "lose";

export interface BoardHost {
  buildMs: number;
  /** Draw calls and triangles of one board frame (renderer.info). */
  info(): { draws: number; tris: number };
  counters: { lost: number; restored: number; intentionalLost: number };
  /** Stop drawing and free per the mode. Returns ms taken. */
  pause(mode: FreeMode): Promise<number>;
  /** Bring the board back. ctxMs = wait for the context (lose only), firstFrameMs = until a board frame is on screen. */
  resume(mode: FreeMode): Promise<{ ctxMs: number; firstFrameMs: number; ok: boolean }>;
  /** Frame times (ms) of the next `count` live board frames. */
  sample(count: number): Promise<number[]>;
}

function fitCamera(camera: THREE.PerspectiveCamera, board: BoardScene): void {
  const box = new THREE.Box3();
  const n = activeBoard().spaces.length;
  for (let i = 0; i < n; i++) box.expandByPoint(board.spaceWorldPos(i));
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.z) * 0.62;
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const dist = radius / Math.tan(Math.min(vFov, hFov) / 2);
  const pitch = THREE.MathUtils.degToRad(55);
  camera.position.set(centre.x, centre.y + Math.sin(pitch) * dist, centre.z + Math.cos(pitch) * dist);
  camera.lookAt(centre);
}

export function createBoardHost(container: HTMLElement): BoardHost {
  const t0 = performance.now();
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.maxDpr));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.ink);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x2b1d4e, 1.1);
  hemi.name = "world:hemi";
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.name = "world:key";
  key.position.set(6, 14, 8);
  key.castShadow = true;
  scene.add(key);
  world.renderer = renderer;
  world.scene = scene;
  world.camera = camera;

  const board = buildBoardScene();
  const buildMs = round1(performance.now() - t0);

  let paused = false;
  const fit = (): void => {
    fitAppToViewport();
    if (paused) return;
    const { w, h } = viewportSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    fitCamera(camera, board);
  };
  onViewportChange(fit);
  fit();

  const counters = { lost: 0, restored: 0, intentionalLost: 0 };
  let intentional = false;
  let waiter: (() => void) | null = null;
  canvas.addEventListener("webglcontextlost", () => {
    counters.lost++;
    if (intentional) counters.intentionalLost++;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    counters.restored++;
    waiter?.();
  });

  let last = performance.now();
  const draw = (now: number): void => {
    if (!paused) {
      board.update(Math.min((now - last) / 1000, 0.05));
      renderer.render(scene, camera);
    }
    last = now;
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  // Grab it now: a lost context returns null from getExtension, and restoreContext() needs the object.
  const loseExt = renderer.getContext().getExtension("WEBGL_lose_context");

  return {
    buildMs,
    counters,
    info: () => ({ draws: renderer.info.render.calls, tris: renderer.info.render.triangles }),
    async pause(mode) {
      const t = performance.now();
      paused = true;
      canvas.style.visibility = "hidden";
      renderer.setSize(1, 1, false);
      renderer.renderLists.dispose();
      if (mode === "lose") {
        intentional = true;
        loseExt?.loseContext();
        await nextFrame();
        intentional = false;
      }
      return round1(performance.now() - t);
    },
    async resume(mode) {
      const t = performance.now();
      let ok = true;
      let ctxMs = 0;
      if (mode === "lose") {
        const restored = new Promise<void>((resolve) => {
          waiter = resolve;
        });
        loseExt?.restoreContext();
        const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 4000));
        ok = await Promise.race([restored.then(() => true), timeout]);
        waiter = null;
        ctxMs = round1(performance.now() - t);
      }
      paused = false;
      canvas.style.visibility = "visible";
      fit();
      renderer.render(scene, camera);
      await nextFrame();
      await nextFrame();
      return { ctxMs, firstFrameMs: round1(performance.now() - t), ok };
    },
    sample: (count) => sampleFrames(count),
  };
}
