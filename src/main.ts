/**
 * SUPER STAR PARTY — boot. Renderer, camera, main loop, screen wiring.
 * Wave agents build on this; do not restructure the boot contract.
 */
import * as THREE from "three";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import { settings } from "./config/settings";
import { palette } from "@ssp/shared/palette";
import { rng } from "./core/rng";
import { screens } from "./screens/screenManager";
import { installDebugAPI, tickFrame, tickRender, instrumentRenderer, autoplayTick, isAutoplay } from "./core/debug";
import { bus } from "./core/events";
import { audio, unlock } from "./audio/audioEngine";
import { fitAppToViewport, onViewportChange, viewportSize } from "@ssp/shared/viewport";
import { installScreenLock } from "@ssp/shared/screenLock";
import { installPostFx, renderPostFx, resizePostFx } from "./render/postFx";
import { warmPortraits } from "@ssp/shared/characters/portrait";

import "./analytics";
import { markGameReady } from "./ready";

export const world = {
  renderer: null as THREE.WebGLRenderer | null,
  scene: null as THREE.Scene | null,
  camera: null as THREE.PerspectiveCamera | null,
  clock: new THREE.Clock(),
  /**
   * True while an isolated minigame (engine split S3, `?mgIsolate=1`) owns the
   * screen: the board stops updating and drawing, its canvas shrinks to 1x1 and
   * post-FX targets shrink with it. The WebGL context is kept (S0: keep returns
   * in 26-29 ms on an iPhone 13 Pro Max). Timers, net and postMessage still run.
   * Always false on the default path.
   */
  paused: false,
};

let refit: (() => void) | null = null;

/** Isolated minigame up: stop the board's update/render and shrink its canvas. */
export function pauseBoardRender(): void {
  if (world.paused) return;
  world.paused = true;
  world.renderer?.setSize(1, 1, false);
  resizePostFx(1, 1);
}

/** Isolated minigame gone: refit the board canvas and post-FX to the viewport, then draw again. */
export function resumeBoardRender(): void {
  if (!world.paused) return;
  world.paused = false;
  refit?.();
}

function boot(): void {
  installScreenLock();
  const container = document.getElementById("app")!;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.maxDpr));
  const boot = viewportSize();
  renderer.setSize(boot.w, boot.h, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // cel look: keep raw colors
  container.appendChild(renderer.domElement);
  instrumentRenderer(renderer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.ink);

  const camera = new THREE.PerspectiveCamera(45, boot.w / boot.h, 0.1, 400);

  // Basic lights — screens may add their own; these guarantee nothing is black.
  // Named so the lively board's time of day (board/lively/night.ts) can find,
  // drive, and restore them.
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
  installPostFx(renderer, scene, camera);

  // URL params for critics: ?seed=N&screen=NAME&autoplay=1&audio=0&speed=2
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get("seed") ?? "1");
  rng.reset(seed); // URL seed wins at boot (critic replays)
  let screen = params.get("screen") ?? "title";
  const audioOff = params.get("audio") === "0";
  const speed = Number(params.get("speed") ?? "1");
  const fixedStep = params.get("fixedstep") === "1";

  // ?shop=1 jumps straight to the board and opens the gumball shop for
  // inspection — the shop stays open indefinitely (no auto-resolve).
  if (params.get("shop") === "1") screen = "board";

  if (audioOff) {
    // No AudioContext at all — silence, but the engine object must still work.
  }

  // Debug harness: ?audio=1 forces an unlock so headless critics can verify
  // the music system in a real browser without a user gesture.
  if (params.get("audio") === "1") {
    setTimeout(() => unlock(), 400);
  }

  // First gesture unlocks audio (autoplay policy).
  const unlockOnce = () => {
    unlock();
    window.removeEventListener("pointerdown", unlockOnce);
    window.removeEventListener("keydown", unlockOnce);
  };
  window.addEventListener("pointerdown", unlockOnce);
  window.addEventListener("keydown", unlockOnce);

  // Register screens (lazy imports so every screen can be added independently).
  // A normal start loads the title alone and shows it, then loads the rest behind it
  // (idle, or at once on the first touch, or when a goto() needs one). A start on
  // another screen (?screen=, ?shop=1, tests) waits for all of them, as before.
  const screenLoaders: Array<() => Promise<unknown>> = [
    () => import("./screens/titleScreen").then((m) => screens.register(m.titleScreen)),
    () => import("./screens/showcaseScreen").then((m) => screens.register(m.showcaseScreen)),
    () => import("./screens/boardScreenPlaceholder").then((m) => screens.register(m.boardScreenPlaceholder)),
    () => import("./screens/minigameScreen").then((m) => screens.register(m.minigameScreen)),
    () => import("./screens/characterSelect").then((m) => screens.register(m.characterSelect)),
    () => import("./screens/friendsScreen").then((m) => screens.register(m.friendsScreen)),
    () => import("./screens/howToPlay").then((m) => screens.register(m.howToPlay)),
    () => import("./screens/matchFinale").then((m) => screens.register(m.matchFinale)),
    () => import("./screens/minigameMenu").then((m) => screens.register(m.minigameMenuScreen)),
    () => import("./screens/minigameReady").then((m) => screens.register(m.minigameReadyScreen)),
    () => import("./screens/modeMenu").then((m) => screens.register(m.modeMenuScreen)),
    () => import("./screens/boardMenu").then((m) => screens.register(m.boardMenuScreen)),
    () => import("./screens/partyLineup").then((m) => screens.register(m.partyLineupScreen)),
  ];
  const enterBootScreen = () => {
    // A debug hook (__SSP__.goto / openMinigame, from a test) can navigate before
    // every screen chunk has loaded. That goto already took the wipe-free first
    // render; going to the boot screen now would wipe it away and cancel it.
    if (!screens.booted) screens.goto(screen);
  };
  // Deep links used by the test probes (?screen=, ?minigame=, ?autoplay=, ?shop=)
  // need every screen registered before the first goto, same as before this change.
  // A normal visit still shows the title first, then loads the rest behind it.
  const loadAllFirst =
    screen !== "title" ||
    params.get("minigame") != null ||
    params.get("autoplay") === "1" ||
    params.get("quickend") === "1";
  if (!loadAllFirst) {
    const [loadTitle, ...loadRest] = screenLoaders;
    screens.setDeferredLoader(() => Promise.all(loadRest.map((load) => load())));
    void loadTitle().then(() => {
      enterBootScreen();
      const startRest = () => void screens.loadDeferred();
      window.addEventListener("pointerdown", startRest, { once: true, passive: true });
      window.addEventListener("keydown", startRest, { once: true });
      requestAnimationFrame(() => {
        if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(startRest, { timeout: 800 });
        else setTimeout(startRest, 200);
      });
    });
  } else {
    void Promise.all(screenLoaders.map((load) => load())).then(enterBootScreen);
  }

  // Resize to the visible phone viewport (Safari toolbar), not the layout viewport.
  const fit = () => {
    fitAppToViewport();
    const { w, h } = viewportSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    resizePostFx(w, h);
  };
  onViewportChange(fit);
  fit();
  refit = fit;

  installDebugAPI();

  // Debug-only URL hook: ?quickend=1 jumps straight to the finale screen.
  if (new URLSearchParams(window.location.search).get("quickend") === "1") {
    setTimeout(() => {
      const ssp = (window as unknown as { __SSP__: { endMatch(): void } }).__SSP__;
      if (ssp) ssp.endMatch();
    }, 600);
  }

  let readySent = false;
  bus.on("screen:change", ({ to }) => {
    console.log(`[SSP] screen -> ${to}`);
    // The first screen has been entered: two frames later it is drawn and usable.
    if (readySent) return;
    readySent = true;
    requestAnimationFrame(() => requestAnimationFrame(() => markGameReady("super-star-party")));
  });

  // Main loop.
  let last = performance.now();
  function frame(now: number): void {
    const rawDelta = (now - last) / 1000;
    last = now;
    // ?fixedstep=1 is a probe-only switch (probe-lively-shots): every frame
    // advances the same game time, so two runs of a seed hit each turn-loop
    // beat on the same frame. Without the param the dt is unchanged.
    const dt = (fixedStep ? 1 / 60 : Math.min(rawDelta, settings.maxDelta)) * speed;
    tickFrame(rawDelta * 1000, dt);
    if (!world.paused) {
      if (isAutoplay()) autoplayTick();
      screens.update(dt);
      screens.render();
      renderPostFx();
      tickRender();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // Hero face avatars for the HUD and cards: drawn by this renderer into an
  // offscreen target, one per idle moment.
  warmPortraits(renderer);

  console.log(`[SSP] SUPER STAR PARTY booted — seed ${seed}, screen ${screen}`);
}

boot();
