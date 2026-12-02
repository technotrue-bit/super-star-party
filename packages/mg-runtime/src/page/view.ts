/**
 * The iframe's own 3D view and DOM: renderer, scene, camera, the party arena
 * the in-page minigame screen builds today (lights, sky, lawn, rings, four
 * avatars, party camera), the score HUD, banner, countdown and goal pill.
 * Same numbers as src/screens/minigameScreen.ts buildArenaAndStart() and
 * src/main.ts boot(), so an isolated round looks like an in-page one.
 */
import * as THREE from "three";
import type { MgSeat } from "@ssp/contract";
import { palette, hex } from "@ssp/shared/palette";
import { createCharacter, type Character } from "@ssp/shared/characters/characterFactory";
import { viewportSize, onViewportChange, fitAppToViewport } from "@ssp/shared/viewport";
import { clearFraming, makeLawnTexture, makeSkyTexture, reframe } from "@ssp/shared/minigame/framing";
import { createScoreHud, type ScoreHud } from "@ssp/shared/minigame/scoreHud";
import { mountSeatTags, type SeatTags } from "@ssp/shared/minigame/seatTags";
import type { HudPlayer, IsoMinigame, LegacyView } from "../legacy";

/** The board's settings.maxDpr. */
const MAX_DPR = 2;

export interface PageView extends LegacyView {
  readonly renderer: THREE.WebGLRenderer;
  render(): void;
  /** Called by beginPlay so the page can mount the game's pads. */
  onBeginPlay?: (mg: IsoMinigame, localSeat: number) => void;
  dispose(): void;
}

let stylesInjected = false;
function injectStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement("style");
  style.id = "ssp-mg-runtime-styles";
  style.textContent = `
.ssp-mg-count { position:fixed; left:50%; top:36%; transform:translateX(-50%); font-family:Fredoka, sans-serif; font-size:112px; font-weight:700; color:${palette.sun}; text-shadow:6px 6px 0 ${palette.ink}, 10px 10px 0 rgba(43,29,78,.35); z-index:80; pointer-events:none; user-select:none; line-height:1; }
.ssp-mg-count--pop { animation:sspMgPop .55s cubic-bezier(.34,1.56,.64,1); }
@keyframes sspMgPop { 0% { transform:translateX(-50%) scale(.2) rotate(-10deg); opacity:0; } 100% { transform:translateX(-50%) scale(1) rotate(0deg); opacity:1; } }
.ssp-mg-count--go { color:${palette.mint}; }
.ssp-mg-count--out { opacity:0; transform:translateX(-50%) scale(1.15); transition:opacity 200ms ease-out, transform 200ms ease-out; }
.ssp-mg-flash { position:fixed; inset:0; pointer-events:none; z-index:79; opacity:0; }
.ssp-mg-goal { position:fixed; left:50%; top:calc(72px + env(safe-area-inset-top, 0px)); transform:translateX(-50%); z-index:76; pointer-events:none; max-width:min(92vw, 420px); padding:8px 14px; border-radius:999px; background:${palette.ink}; color:${palette.cream}; border:3px solid ${palette.cream}; box-shadow:0 4px 0 ${palette.ink}; font-family:Fredoka, sans-serif; font-size:16px; font-weight:700; letter-spacing:0.01em; text-align:center; line-height:1.25; display:none; }
.ssp-mg-goal--on { display:block; }
/* Seat tags (YOU), copied from src/screens/minigameScreen.ts injectMinigameStyles until S12 removes the in-page screen. */
.ssp-seat-tags { position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 74; pointer-events: none; }
.ssp-seat {
  position: fixed; left: 0; top: 0; width: max-content; pointer-events: none;
  display: none; color: ${palette.sun}; will-change: transform;
}
.ssp-seat--on { display: block; }
.ssp-seat--hide { visibility: hidden; }
.ssp-seat__stack {
  position: relative; transform: translate(-50%, -100%);
  display: flex; flex-direction: column; align-items: center;
}
.ssp-seat--edge .ssp-seat__stack { transform: translate(-50%, -50%); }
.ssp-seat__pill {
  background: ${palette.ink};
  color: ${palette.cream};
  border: 3px solid var(--ssp-seat, ${palette.sun});
  border-radius: 999px;
  padding: 2px 8px;
  font-family: Fredoka, sans-serif;
  font-size: 13px; font-weight: 700; letter-spacing: 0.08em;
  box-shadow: 0 2px 0 ${palette.ink};
  white-space: nowrap;
}
.ssp-seat--peer .ssp-seat__pill { background: var(--ssp-seat, ${palette.sun}); color: ${palette.ink}; border-color: ${palette.ink}; }
.ssp-seat__down { width: 0; height: 0;
  border-left: 8px solid transparent; border-right: 8px solid transparent;
  border-top: 12px solid currentColor;
  filter: drop-shadow(0 2px 0 ${palette.ink});
}
.ssp-seat--edge .ssp-seat__down { display: none; }
.ssp-seat__arrow { display: none; width: 0; height: 0;
  border-left: 10px solid transparent; border-right: 10px solid transparent;
  border-bottom: 16px solid currentColor;
  filter: drop-shadow(0 2px 0 ${palette.ink});
}
.ssp-seat--edge .ssp-seat__arrow { display: block; }
.ssp-mg-banner { position:fixed; left:50%; top:40%; transform:translate(-50%,-50%); z-index:85; pointer-events:none; padding:12px 22px; border-radius:18px; background:${palette.sun}; color:${palette.ink}; border:4px solid ${palette.ink}; box-shadow:0 6px 0 ${palette.ink}; font-family:Fredoka, sans-serif; font-size:30px; font-weight:700; text-align:center; max-width:88vw; }
`;
  document.head.appendChild(style);
}

export function createPageView(container: HTMLElement): PageView {
  injectStyles();
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
  const size0 = viewportSize();
  renderer.setSize(size0.w, size0.h, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.ink);
  const camera = new THREE.PerspectiveCamera(45, size0.w / size0.h, 0.1, 400);
  // The board's world lights (src/main.ts), always present under a minigame.
  const worldHemi = new THREE.HemisphereLight(0xffffff, 0x2b1d4e, 1.1);
  const worldKey = new THREE.DirectionalLight(0xffffff, 1.6);
  worldKey.position.set(6, 14, 8);
  worldKey.castShadow = true;
  scene.add(worldHemi, worldKey);
  const base = new Set<THREE.Object3D>(scene.children);

  const fit = () => {
    fitAppToViewport();
    const { w, h } = viewportSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    reframe();
  };
  const offResize = onViewportChange(fit);
  fit();

  const probe = { inputs: [] as string[] };
  let chars: Character[] = [];
  let seatList: readonly MgSeat[] = [];
  let seatTags: SeatTags | null = null;
  let sky: THREE.Texture | null = null;
  let lawn: THREE.Texture | null = null;
  let hud: ScoreHud | null = null;
  let countEl: HTMLDivElement | null = null;
  let flashEl: HTMLDivElement | null = null;
  let goalEl: HTMLDivElement | null = null;
  let bannerEl: HTMLDivElement | null = null;
  let bannerTimer = 0;

  const view: PageView = {
    renderer,
    scene,
    camera,
    probe,

    buildArena(seats: readonly MgSeat[]): Character[] {
      sky = makeSkyTexture();
      scene.background = sky;
      scene.fog = null;
      const hemi = new THREE.HemisphereLight(0xffffff, 0x2b1d4e, 1.1);
      const key = new THREE.DirectionalLight(0xffffff, 1.5);
      key.position.set(6, 14, 8);
      scene.add(hemi, key);
      lawn = makeLawnTexture(72);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 64), new THREE.MeshBasicMaterial({ map: lawn }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.03;
      scene.add(ground);
      const bands = new THREE.Group();
      const bandMat = new THREE.MeshBasicMaterial({ color: hex(palette.grassMid) });
      for (let r = 13.5; r < 88; r += 5.5) {
        const band = new THREE.Mesh(new THREE.RingGeometry(r, r + 2.5, 64), bandMat);
        band.rotation.x = -Math.PI / 2;
        band.position.y = -0.025;
        bands.add(band);
      }
      scene.add(bands);
      seatList = seats;
      chars = seats.map((s, i) => {
        const ch = createCharacter(s.kind);
        const x = (i - (seats.length - 1) / 2) * 2.4;
        ch.group.position.set(x, 0, 5.4);
        ch.setFacing(0);
        ch.anim.idle();
        scene.add(ch.group);
        return ch;
      });
      const portrait = window.innerWidth / window.innerHeight < 1;
      const dist = portrait ? 46 : 32;
      const elev = 1.05;
      camera.position.set(0, Math.sin(elev) * dist, Math.cos(elev) * dist);
      camera.lookAt(0, 0.4, 0);
      countEl = document.createElement("div");
      countEl.className = "ssp-mg-count";
      document.body.appendChild(countEl);
      flashEl = document.createElement("div");
      flashEl.className = "ssp-mg-flash";
      document.body.appendChild(flashEl);
      return chars;
    },

    hud(players: HudPlayer[]) {
      hud = createScoreHud(players);
      return hud;
    },

    announce(text, opts) {
      bannerEl?.remove();
      window.clearTimeout(bannerTimer);
      goalEl?.classList.remove("ssp-mg-goal--on");
      const el = document.createElement("div");
      el.className = "ssp-mg-banner";
      el.textContent = text;
      document.body.appendChild(el);
      bannerEl = el;
      bannerTimer = window.setTimeout(() => el.remove(), opts?.durationMs ?? 1800);
    },

    countdown(beat: number) {
      const el = countEl;
      if (!el) return;
      if (beat < 3) {
        el.textContent = ["3", "2", "1"][beat];
        el.classList.remove("ssp-mg-count--pop", "ssp-mg-count--go");
        void el.offsetHeight;
        el.classList.add("ssp-mg-count--pop");
        return;
      }
      el.textContent = "GO!";
      el.classList.remove("ssp-mg-count--pop");
      el.classList.add("ssp-mg-count--pop", "ssp-mg-count--go");
      if (flashEl) {
        flashEl.style.background = palette.mint;
        try {
          flashEl.animate([{ opacity: 0 }, { opacity: 0.5, offset: 0.25 }, { opacity: 0 }], { duration: 500, easing: "ease-out" });
        } catch {
          flashEl.style.opacity = "0";
        }
      }
    },

    beginPlay(mg: IsoMinigame, localSeat: number) {
      const el = countEl;
      if (el) {
        el.classList.add("ssp-mg-count--out");
        window.setTimeout(() => el.remove(), 250);
        countEl = null;
      }
      if (flashEl) flashEl.style.opacity = "0";
      goalEl = document.createElement("div");
      goalEl.className = "ssp-mg-goal ssp-mg-goal--on";
      goalEl.dataset.mgGoal = mg.goal;
      goalEl.textContent = mg.goal;
      document.body.appendChild(goalEl);
      const g = goalEl;
      window.setTimeout(() => g.classList.remove("ssp-mg-goal--on"), 4200);
      // The local seat's ring and the YOU tag (minigameScreen ensureMarker). Offline: only local seats are human.
      const at = seatList.findIndex((s) => s.id === localSeat);
      const ch = chars[at >= 0 ? at : 0];
      const seat = seatList[at >= 0 ? at : 0];
      if (ch && seat) {
        const group = new THREE.Group();
        group.name = "ssp-seat-mark";
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.62, 0.86, 28),
          new THREE.MeshBasicMaterial({ color: hex(seat.color), side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.06;
        group.add(ring);
        ch.group.add(group);
        seatTags = mountSeatTags({
          chars,
          camera,
          seats: seatList
            .map((s, index) => ({ s, index }))
            .filter(({ s }) => s.control === "local")
            .map(({ s, index }) => ({ id: s.id, index, color: s.color, text: "YOU", you: true })),
        });
      }
      view.onBeginPlay?.(mg, localSeat);
    },

    render() {
      seatTags?.tick();
      renderer.render(scene, camera);
    },

    teardown() {
      clearFraming();
      seatTags?.destroy();
      seatTags = null;
      for (const ch of chars) {
        scene.remove(ch.group);
        ch.dispose();
      }
      chars = [];
      for (const obj of [...scene.children]) if (!base.has(obj)) scene.remove(obj);
      sky?.dispose();
      lawn?.dispose();
      hud?.destroy();
      hud = null;
      countEl?.remove();
      flashEl?.remove();
      goalEl?.remove();
      bannerEl?.remove();
    },

    dispose() {
      offResize();
      renderer.dispose();
    },
  };
  return view;
}
