/**
 * SUPER STAR PARTY — boot. Renderer, camera, main loop, screen wiring.
 * Wave agents build on this; do not restructure the boot contract.
 */
import * as THREE from "three";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import { settings, prefersReducedMotion } from "./config/settings";
import { applyKitGates, drawOn } from "./config/flags";
import { palette } from "@ssp/shared/palette";
import { rng } from "./core/rng";
import { screens } from "./screens/screenManager";
import { installDebugAPI, tickFrame, tickRender, instrumentRenderer, autoplayTick, isAutoplay } from "./core/debug";
import { sspLog } from "./core/log";
import { bus } from "./core/events";
import { audio, unlock } from "./audio/audioEngine";
import { fitAppToViewport, onViewportChange, viewportSize } from "@ssp/shared/viewport";
import { installScreenLock } from "@ssp/shared/screenLock";
import { installPostFx, postFxSettled, renderPostFx, resetCameraHistory, resizePostFx, resolveEffectsQuality, warmForPostFx } from "./render/postFx";
import { firstLookSteps } from "./render/firstLook";
import { inSlices } from "./core/slices";
import { subscribeGraphics, surfaceState, tickSharedSurfaceTime } from "./render/graphicsState";
import { applyStageLighting, bindWorldLighting } from "./render/lightingDirector";
import { applyTextureFilteringState, setRendererMaxAnisotropy } from "./render/pbrTextures";
import { ensureStudioEnvironment } from "./render/stylizedPbr";
import { gameFeel } from "./game/gameFeel";
import { frameGameDt } from "./core/frameDt";
import { spatialAudio } from "./audio/spatialAudio";
import { applySceneLodAndCulling, perfEngine } from "./render/performanceEngine";
import { qualityMonitor } from "./core/productionStudio";
import { applyA11yDom } from "./ui/accessibilityAndLocale";
import { preloadHeroPortraits } from "./ui/avatar";

import "./analytics";
import { markGameReady } from "./ready";
import { installProgressionListener } from "./game/progressionListener";

export const world = {
  renderer: null as THREE.WebGLRenderer | null,
  scene: null as THREE.Scene | null,
  camera: null as THREE.PerspectiveCamera | null,
  clock: new THREE.Clock(),
  /** Draw frames. ?draw=0 boots it off; a probe can flip it (__SSP__.setDrawing). */
  drawFrames: true,
};

function dismissBootSplash(): void {
  const splash = document.getElementById("ssp-boot-splash");
  if (!splash || splash.dataset.dismissed === "1") return;
  splash.dataset.dismissed = "1";
  splash.classList.add("is-hidden");
  window.setTimeout(() => splash.remove(), 260);
}

/**
 * Screens a player is likely to open next from each screen. Their chunks load
 * in idle time after the screen opens (see prefetchNextScreens).
 */
const NEXT_SCREENS: Readonly<Record<string, readonly string[]>> = {
  title: ["mode", "friends"],
  mode: ["select", "toybox", "club"],
  select: ["boards", "minigames"],
  boards: ["lineup", "board"],
  lineup: ["board"],
  friends: ["board"],
  minigames: ["mgready", "minigame"],
  mgready: ["minigame"],
  board: ["minigame", "finale"],
  minigame: ["board", "minigames"],
  finale: ["board", "club"],
};

function whenIdle(fn: () => void, timeout: number): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout });
  else window.setTimeout(fn, Math.min(timeout, 600));
}

/** Prefetch the likely next screens of `id`, one at a time, after the screen has settled. */
function prefetchNextScreens(id: string): void {
  const next = NEXT_SCREENS[id];
  if (!next?.length) return;
  window.setTimeout(() => {
    let i = 0;
    const step = (): void => {
      if (i >= next.length || screens.current !== id) return;
      const target = next[i++];
      void screens.prefetch(target).then(() => whenIdle(step, 1500));
    };
    whenIdle(step, 1500);
  }, 700);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Under the closed wipe: let the main loop draw the new screen twice before
 * the wipe opens, so its shaders compile and its textures upload while the
 * screen is covered, not as it is revealed. Only the first draw of what is on
 * screen is warmed (compiling the whole scene, hidden parts too, cost more
 * than it saved). Skipped when frames are not drawn (?draw=0 probes) and under
 * an opaque menu, where nothing is drawn.
 */
async function warmUnderCover(): Promise<void> {
  if (!world.drawFrames || screens.currentCoversCanvas) return;
  await nextFrame();
  await nextFrame();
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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  // Asking a shader for its errors waits for the graphics chip, and the page with it. Only worth it while building the game.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  container.appendChild(renderer.domElement);
  renderer.domElement.addEventListener("webglcontextlost", () => {
    qualityMonitor.recordCrash("webgl-lost", "WebGL2 rendering context lost");
  });
  applyA11yDom();
  instrumentRenderer(renderer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.ink);

  const camera = new THREE.PerspectiveCamera(45, boot.w / boot.h, 0.1, 400);

  // Canonical calibrated 3-point lighting rig (world:hemi, world:key, world:rim)
  // managed by the central Lighting Director & layered by board time-of-day.
  bindWorldLighting(scene, renderer);
  applyStageLighting("board", surfaceState.lightingMood, scene, renderer);

  world.renderer = renderer;
  world.scene = scene;
  world.camera = camera;
  setRendererMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
  subscribeGraphics(applyTextureFilteringState);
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

  // Per-screen lazy registry: boot loads ONLY the target screen (zero 15-chunk storm at startup!).
  const screenEntries: Array<[string, () => Promise<unknown>]> = [
    ["title", () => import("./screens/titleScreen").then((m) => screens.register(m.titleScreen))],
    ["board", () => import("./screens/boardScreenPlaceholder").then((m) => screens.register(m.boardScreenPlaceholder))],
    ["minigame", () => import("./screens/minigameScreen").then((m) => screens.register(m.minigameScreen))],
    ["select", () => import("./screens/characterSelect").then((m) => screens.register(m.characterSelect))],
    ["friends", () => import("./screens/friendsScreen").then((m) => screens.register(m.friendsScreen))],
    ["howto", () => import("./screens/howToPlay").then((m) => screens.register(m.howToPlay))],
    ["finale", () => import("./screens/matchFinale").then((m) => screens.register(m.matchFinale))],
    ["minigames", () => import("./screens/minigameMenu").then((m) => screens.register(m.minigameMenuScreen))],
    ["mgready", () => import("./screens/minigameReady").then((m) => screens.register(m.minigameReadyScreen))],
    ["mode", () => import("./screens/modeMenu").then((m) => screens.register(m.modeMenuScreen))],
    ["boards", () => import("./screens/boardMenu").then((m) => screens.register(m.boardMenuScreen))],
    ["lineup", () => import("./screens/partyLineup").then((m) => screens.register(m.partyLineupScreen))],
    ["club", () => import("./screens/partyClubScreen").then((m) => screens.register(m.partyClubScreen))],
    ["toybox", () => import("./screens/toyboxScreen").then((m) => screens.register(m.toyboxScreen))],
    ["lab", () => import("./screens/graphicsLabScreen").then((m) => screens.register(m.graphicsLabScreen))],
  ];
  for (const [id, loader] of screenEntries) {
    screens.registerLazy(id, loader);
  }
  screens.setDeferredLoader(() => Promise.all(screenEntries.map(([id]) => screens.prefetch(id))));

  // A screen that has just entered under the closed wipe: compile its shaders
  // and draw it once before the wipe opens, so the reveal does not stutter.
  screens.setCoverWarmup(() => warmUnderCover());

  installProgressionListener();
  const enterBootScreen = () => {
    // A debug hook (__SSP__.goto / openMinigame, from a test) can navigate before
    // every screen chunk has loaded. That goto already took the wipe-free first
    // render; going to the boot screen now would wipe it away and cancel it.
    screens.bootTo(screen);
  };

  // Load ONLY the requested boot screen first (title, or deep-linked ?screen=board / ?screen=lab).
  // Deep links with ?minigame=, ?autoplay=, or ?quickend= also prefetch their companion screens.
  const needsCompanionScreens =
    params.get("minigame") != null ||
    params.get("autoplay") === "1" ||
    params.get("quickend") === "1";

  const bootLoad = needsCompanionScreens
    ? screens.loadDeferred()
    : screens.prefetch(screen);

  void bootLoad
    // The title's fairground is built in small pieces, so the page the game sits in keeps answering meanwhile.
    .then(() => screens.prepareBoot(screen))
    .then(() => {
      enterBootScreen();
    })
    .catch((err) => {
      console.error("[SSP] boot screen load failed, retrying title:", err);
      void screens.prefetch("title").then(() => {
        screens.bootTo("title");
        dismissBootSplash();
      });
    });

  // Safety failsafe so the splash screen can never linger even on slow devices
  window.setTimeout(dismissBootSplash, 12000);

  /** The first screen is being drawn for the first time, under the splash: the main loop leaves the scene alone (see firstLook.ts). */
  let opening = true;
  const openFirstScreen = async (id: string): Promise<void> => {
    try {
      if (id === "title" && drawOn()) {
        await postFxSettled();
        await inSlices(firstLookSteps({ scene, draw: renderPostFx, warm: warmForPostFx, over: () => screens.current !== id }));
      }
    } catch (err) {
      // The plain first draw does the job, only slower.
      console.warn("[SSP] first look skipped:", err);
    }
    opening = false;
  };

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

  installDebugAPI();
  // Kit gates: every polish kit's kill switch, reduced motion and the effects level.
  applyKitGates({ reducedMotion: prefersReducedMotion(), effects: resolveEffectsQuality() });

  // Debug-only URL hook: ?quickend=1 jumps straight to the finale screen.
  if (new URLSearchParams(window.location.search).get("quickend") === "1") {
    setTimeout(() => {
      const ssp = (window as unknown as { __SSP__: { endMatch(): void } }).__SSP__;
      if (ssp) ssp.endMatch();
    }, 600);
  }

  let readySent = false;
  bus.on("screen:change", ({ to }) => {
    sspLog(`[SSP] screen -> ${to}`);
    resetCameraHistory();
    if (readySent) {
      // Left before its first picture was through: draw the new screen as usual.
      opening = false;
      dismissBootSplash();
      return;
    }
    readySent = true;
    void openFirstScreen(to).then(() =>
      // Two frames later it is drawn and usable.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          dismissBootSplash();
          markGameReady("super-star-party");
          // Defer GPU-heavy PMREM IBL generation and next-menu prefetch
          // until AFTER the first screen is interactive on screen!
          window.setTimeout(() => {
            void ensureStudioEnvironment(renderer, scene);
          }, 180);
          window.setTimeout(preloadHeroPortraits, 600);
        }),
      ),
    );
  });
  // Load the screens a player is likely to open next while they look at this
  // one, so a tap never waits on the network or on parsing a big chunk.
  bus.on("screen:change", ({ to }) => {
    prefetchNextScreens(to);
    // Pick a Hero leads to the board menu: fetch and decode its board pictures
    // now, so the menu opens with every picture already in place.
    if (to === "select") {
      window.setTimeout(() => {
        whenIdle(() => {
          void Promise.all([import("./board/registry"), import("./board/boardPictures")]).then(([reg, pics]) => {
            for (const id of reg.boardIds()) void pics.loadBoardPicture(id);
          });
        }, 2000);
      }, 900);
    }
  });

  // Main loop with frame-pacing jitter smoother, tab-return spike guard & smooth DRS sync.
  let last = performance.now();
  let smoothDelta = 1 / 60;
  let lastAppliedDpr = renderer.getPixelRatio();
  let frameCounter = 0;
  // ?draw=0: run without drawing frames, for probes that read state only.
  world.drawFrames = drawOn();

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      last = performance.now();
      smoothDelta = 1 / 60;
    }
  });

  function frame(now: number): void {
    perfEngine.beginFrame();
    const rawDelta = Math.max(0.001, (now - last) / 1000);
    last = now;

    // Gentle exponential smoothing on normal frame intervals eliminates rAF timestamp jitter
    // without adding latency on real frame spikes or deterministic fixedstep runs.
    let pacedDelta = Math.min(rawDelta, settings.maxDelta);
    if (!fixedStep && pacedDelta < 0.045) {
      smoothDelta += (pacedDelta - smoothDelta) * 0.45;
      pacedDelta = smoothDelta;
    } else {
      smoothDelta = pacedDelta;
    }

    const rawDt = (fixedStep ? 1 / 60 : pacedDelta) * speed;
    const dt = frameGameDt(pacedDelta, speed, fixedStep, (d) => gameFeel.step(d));
    tickFrame(rawDelta * 1000, dt);
    if (isAutoplay()) autoplayTick();
    tickSharedSurfaceTime(dt);
    screens.update(dt);

    const shake = fixedStep ? null : gameFeel.getCameraShakeOffset(0.16);
    const hasShake = shake !== null && (shake.x !== 0 || shake.y !== 0 || shake.z !== 0);
    if (hasShake) {
      shake.applyQuaternion(camera.quaternion);
      camera.position.add(shake);
    }

    // Sync 3D HRTF audio listener smoothly at 30 Hz (imperceptible latency, half WebAudio writes)
    frameCounter += 1;
    if ((frameCounter & 1) === 0) spatialAudio.syncListener(camera);

    // An opaque menu page covers the canvas: drawing the scene under it only
    // costs the phone frames (and battery) that the menu needs.
    if (world.drawFrames && !screens.coversCanvas && !opening) {
      screens.render();
      renderPostFx(rawDt);
    } else {
      // Keep the world matrices a draw would have refreshed, so code that reads
      // them next frame sees what it sees when frames are drawn.
      scene.updateMatrixWorld();
      if (camera.parent === null) camera.updateMatrixWorld();
    }

    if (hasShake) camera.position.sub(shake);

    // Sync smooth DRS pixelRatio cleanly when adaptive resolution changes
    const baseDpr = Math.min(window.devicePixelRatio || 1, settings.maxDpr);
    const desiredDpr = perfEngine.drsEnabled ? Math.max(0.75, +(baseDpr * perfEngine.drsScale).toFixed(2)) : baseDpr;
    if (Math.abs(desiredDpr - lastAppliedDpr) >= 0.05) {
      lastAppliedDpr = desiredDpr;
      renderer.setPixelRatio(desiredDpr);
      const { w, h } = viewportSize();
      resizePostFx(w, h);
    }

    // Amortized scene LOD/culling metrics every 24 frames (time-sliced inside PerformanceEngine)
    if (frameCounter % 24 === 0) {
      perfEngine.scheduler.enqueue(() => {
        perfEngine.recordLodStats(applySceneLodAndCulling(scene, camera));
        return true;
      });
    }

    perfEngine.endFrame(renderer, rawDelta);
    tickRender();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  sspLog(`[SSP] SUPER STAR PARTY booted — seed ${seed}, screen ${screen}`);
}

boot();
