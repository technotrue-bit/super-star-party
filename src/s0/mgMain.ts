/**
 * S0 minigame frame (s0-mg.html). Runs one REAL minigame (pipe_puzzle) in its own WebGL
 * context inside a sandboxed iframe, for a fixed time, then posts the result to the board page.
 * Not the real runtime: just enough context (4 players, scene, camera, seeded rng) to run the game.
 */
import * as THREE from "three";
import { mulberry32 } from "../core/rng";
import { palette } from "../config/palette";
import { settings } from "../config/settings";
import { createCharacter, type Character } from "../characters/characterFactory";
import { fitAppToViewport, onViewportChange, viewportSize } from "../ui/viewport";
import { loadMinigame, type MinigameContext } from "../minigames/framework";
import { world } from "./worldStub";
import { post, type MgStats } from "./protocol";
import { heapMb, pct, nextFrame } from "./stats";

const bootAt = performance.now();
const params = new URLSearchParams(window.location.search);
const seed = Number(params.get("seed") ?? "7") >>> 0;
const roundMs = Number(params.get("ms") ?? "2500");
const HEROES = ["pip", "bounce", "glimmer", "tusk"];

async function run(): Promise<void> {
  const container = document.getElementById("app")!;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.maxDpr));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);
  let ctxLost = 0;
  let ctxRestored = 0;
  renderer.domElement.addEventListener("webglcontextlost", () => ctxLost++);
  renderer.domElement.addEventListener("webglcontextrestored", () => ctxRestored++);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.ink);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2b1d4e, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(6, 14, 8);
  scene.add(key);
  world.renderer = renderer;
  world.scene = scene;
  world.camera = camera;

  const fit = (): void => {
    fitAppToViewport();
    const { w, h } = viewportSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  onViewportChange(fit);
  fit();

  const mg = await loadMinigame("pipe_puzzle");
  if (!mg) throw new Error("pipe_puzzle did not load");
  const characters: Character[] = HEROES.map((k) => createCharacter(k));
  for (const c of characters) scene.add(c.group);

  let finished = false;
  let ranking: number[] = [];
  const ctx: MinigameContext = {
    players: HEROES.map((kind, id) => ({
      id,
      kind,
      name: kind,
      color: characters[id].kind.color,
      controller: id === 0 ? "local" : "cpu",
    })),
    characters,
    scene,
    camera,
    rng: mulberry32(seed),
    time: 0,
    announce: () => {},
    playSfx: () => {},
    finish: (r) => {
      if (!finished) {
        finished = true;
        ranking = r;
      }
    },
    input: { pointer: () => {}, key: () => {} },
    hud: { score: () => {}, tag: () => {}, timer: () => {}, unit: () => {} },
  };
  mg.setup(ctx);
  post({ s0: "ssp-s0", type: "ready", bootMs: performance.now() - bootAt });

  const draws: number[] = [];
  const tris: number[] = [];
  const frames: number[] = [];
  let last = await nextFrame();
  let startedAt = 0;
  let first = true;
  while (true) {
    const now = await nextFrame();
    const dt = Math.min((now - last) / 1000, 0.05);
    if (!first) frames.push(now - last);
    last = now;
    ctx.time += dt;
    mg.update(dt);
    for (const c of characters) c.update(dt);
    renderer.render(scene, camera);
    draws.push(renderer.info.render.calls);
    tris.push(renderer.info.render.triangles);
    if (first) {
      first = false;
      startedAt = now;
      await nextFrame(); // the frame is on screen
      post({ s0: "ssp-s0", type: "firstFrame", sinceBootMs: performance.now() - bootAt });
      continue;
    }
    if (finished || now - startedAt >= roundMs) break;
  }
  const stats: MgStats = {
    drawsP50: pct(draws, 50),
    drawsMax: Math.max(...draws),
    trisP50: pct(tris, 50),
    trisMax: Math.max(...tris),
    frameP50: Math.round(pct(frames, 50) * 10) / 10,
    frameP95: Math.round(pct(frames, 95) * 10) / 10,
    frames: frames.length,
    heapMb: heapMb(),
    ctxLost,
    ctxRestored,
    gameFinished: finished,
    ranking,
  };
  mg.teardown();
  post({ s0: "ssp-s0", type: "result", stats });
}

run().catch((err: unknown) => post({ s0: "ssp-s0", type: "error", message: String(err) }));
window.addEventListener("error", (e) => post({ s0: "ssp-s0", type: "error", message: e.message }));
