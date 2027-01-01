/**
 * SUPER STAR PARTY — the MP7-grade title screen (Wave 4).
 *
 * A living front door: the full Fizzy Fairground board scene seen from above
 * while the camera slowly orbits it (board/titleOrbit.ts), a chunky animated
 * "SUPER STAR PARTY" wordmark with sparkles, and a button menu
 * (PLAY / WITH FRIENDS / HOW TO PLAY / SETTINGS; PLAY opens the PARTY or
 * MINIGAMES menu) with full keyboard + touch nav, MP7-style
 * hover/press bounce, live audio, persisted settings and a polished scale
 * wipe on exit.
 *
 * Everything visual comes from the palette + UI kit; no hand-rolled buttons
 * or off-palette colors. Music uses only the existing "title" track id.
 */
import { setFreeplay } from "../game/freeplay";
import type { Object3D } from "three";
import { palette } from "@ssp/shared/palette";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { settings } from "../config/settings";
import { world } from "../main";
import { screens } from "./screenManager";
import { boardSceneSteps, type BoardScene } from "../board/boardScene";
import { drain, type Steps } from "../core/slices";
import { fizzyFairground } from "../board/boardData";
import { titleOrbitNear, titleOrbitPose, type OrbitPose } from "../board/titleOrbit";
import { getMusicGain, setMusicGain, getSfxGain, setSfxGain } from "../ui/sound";
import { mountPackPicker } from "../ui/packPicker";
import { setOnlineMatch } from "../net/mode";
import { surfaceState } from "../render/graphicsState";
import { applyStageLighting } from "../render/lightingDirector";
import type { Screen } from "./screenManager";

/* ------------------------------------------------------------------ */
/*  Scoped stylesheet (injected once)                                  */
/* ------------------------------------------------------------------ */

let titleStylesInjected = false;

function injectTitleStyles(): void {
  if (titleStylesInjected) return;
  titleStylesInjected = true;
  if (document.getElementById("ssp-title-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-title-styles";
  style.textContent = `
    .ssp-title-stage {
      position: fixed; inset: 0; z-index: 60;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      pointer-events: none;
      font-family: 'Fredoka', 'Comic Sans MS', sans-serif;
      box-sizing: border-box;
      padding: calc(16px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px))
        calc(20px + env(safe-area-inset-bottom, 0px)) calc(16px + env(safe-area-inset-left, 0px));
      max-height: 100vh; max-height: 100dvh;
      /* centred when it fits, scrolls from the top when it doesn't (never clips the menu) */
      justify-content: safe center;
      overflow-x: hidden; overflow-y: auto;
      -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
    }
    .ssp-title-stage > * { pointer-events: auto; }
    .ssp-title-stage > .ssp-title-sparkles { pointer-events: none; }
    .ssp-title-logo {
      font-size: clamp(30px, 8.5vw, 68px);
      font-weight: 700;
      color: ${palette.cream};
      text-shadow:
        3px 3px 0 ${palette.ink},
        -2px -2px 0 ${palette.ink},
        2px -2px 0 ${palette.ink},
        -2px 2px 0 ${palette.ink},
        0 5px 0 rgba(43,29,78,.45);
      letter-spacing: 2px;
      text-align: center;
      padding: 0 16px;
      margin-bottom: clamp(20px, 5vh, 40px);
      animation: sspTLogoBob 2.4s ease-in-out infinite;
      position: relative;
      white-space: normal;
      line-height: 0.95;
      max-width: 92vw;
    }
    .ssp-title-logo::after {
      content: "★";
      position: absolute;
      top: -10px; right: -18px;
      font-size: .55em;
      color: ${palette.sun};
      text-shadow: 2px 2px 0 ${palette.ink};
      animation: sspTLogoStarSpin 3s linear infinite;
    }
    @keyframes sspTLogoBob {
      0%,100% { transform: translateY(0) scale(1); }
      50% { transform: translateY(-12px) scale(1.02); }
    }
    @keyframes sspTLogoStarSpin {
      0% { transform: rotate(0deg) scale(1); }
      50% { transform: rotate(180deg) scale(1.2); }
      100% { transform: rotate(360deg) scale(1); }
    }
    .ssp-title-sparkles {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .ssp-title-sparkle {
      position: absolute;
      width: 8px; height: 8px;
      background: ${palette.sun};
      border-radius: 50%;
      box-shadow: 0 0 8px ${palette.sun};
      animation: sspTSparkle 1.6s ease-in-out infinite;
    }
    @keyframes sspTSparkle {
      0%,100% { opacity: 0; transform: scale(0); }
      50% { opacity: 1; transform: scale(1); }
    }
    .ssp-title-menu {
      display: flex;
      flex-direction: column;
      gap: clamp(10px, 2.5vh, 18px);
      align-items: center;
      margin-top: clamp(12px, 3vh, 28px);
    }
    .ssp-title-btn {
      transition: transform .14s cubic-bezier(.34,1.56,.64,1),
                  box-shadow .14s ease-out !important;
      width: min(280px, 82vw);
    }
    .ssp-title-btn--sel {
      transform: scale(1.09) !important;
      box-shadow: 0 8px 0 ${palette.ink},
                  0 0 22px rgba(255,210,63,.65) !important;
    }
    .ssp-title-btn:hover { transform: scale(1.05) !important; }
    /* Non-profit / no-affiliation notice under the menu. */
    .ssp-title-notice {
      margin-top: clamp(14px, 3vh, 26px);
      max-width: min(440px, 88vw);
      text-align: center;
      font-size: 12px; line-height: 1.35; font-weight: 600;
      color: rgba(255,246,229,0.92);
      text-shadow: 1px 1px 0 ${palette.ink};
      background: rgba(43,29,78,0.62);
      border-radius: 12px;
      padding: 6px 12px;
      box-sizing: border-box;
      pointer-events: none;
    }
    .ssp-title-notice strong {
      display: block;
      font-size: 13px; font-weight: 700; letter-spacing: 1px;
      color: ${palette.sun};
    }
    /* Short screens: tighter logo + menu. Landscape phones: logo left, menu right. */
    @media (max-height: 600px) {
      .ssp-title-logo { margin-bottom: 10px; }
      .ssp-title-menu { gap: 9px; margin-top: 6px; }
      .ssp-title-btn.ssp-btn--lg { min-height: 50px; padding-top: 9px; padding-bottom: 9px; font-size: 23px; }
      .ssp-title-btn.ssp-btn--md { min-height: 44px; padding-top: 7px; padding-bottom: 7px; }
    }
    @media (orientation: landscape) and (max-height: 500px) {
      .ssp-title-stage {
        display: grid;
        grid-template-columns: minmax(0, 1.15fr) minmax(240px, 42vw);
        grid-template-rows: auto auto;
        grid-template-areas: "logo menu" "notice menu";
        align-items: center;
        justify-items: center;
        column-gap: clamp(12px, 4vw, 40px);
        row-gap: 8px;
      }
      .ssp-title-logo { grid-area: logo; margin: 0; font-size: clamp(26px, 5.5vw, 48px); max-width: 100%; }
      .ssp-title-menu { grid-area: menu; margin-top: 0; gap: 6px; align-self: center; }
      .ssp-title-btn { width: min(260px, 40vw); }
      .ssp-title-btn.ssp-btn--lg { min-height: 48px; padding-top: 8px; padding-bottom: 8px; font-size: 20px; }
      .ssp-title-notice {
        grid-area: notice;
        position: static;
        transform: none;
        left: auto; bottom: auto;
        margin: 0;
        max-width: 100%;
        font-size: 10.5px;
      }
      .ssp-title-notice strong { display: inline; font-size: 11px; margin-right: 6px; }
      .ssp-title-build { left: 10px; right: auto; }
    }
    .ssp-title-settings-overlay {
      position: fixed; inset: 0; z-index: 200;
      background: ${palette.overlay};
      display: flex; align-items: center; justify-content: center;
      padding: 10px;
      box-sizing: border-box;
      animation: sspTFadeIn .18s ease-out;
    }
    @keyframes sspTFadeIn { from { opacity: 0; } to { opacity: 1; } }
    .ssp-title-settings {
      background: ${palette.cream};
      border: 5px solid ${palette.ink};
      border-radius: 28px;
      box-shadow: 0 8px 0 ${palette.ink};
      padding: clamp(16px, 4vw, 32px) clamp(20px, 5vw, 36px);
      width: min(400px, 92vw);
      max-height: min(92dvh, 720px);
      overflow: hidden;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: clamp(12px, 3vw, 20px);
      animation: sspTPopIn .22s cubic-bezier(.34,1.56,.64,1);
    }
    .ssp-title-settings__scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      overscroll-behavior: contain;
      display: flex;
      flex-direction: column;
      gap: clamp(12px, 3vw, 20px);
    }
    @keyframes sspTPopIn {
      from { transform: scale(.8); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
    .ssp-title-settings__title {
      font-size: clamp(22px, 5vw, 30px);
      font-weight: 700;
      color: ${palette.ink};
      text-align: center;
      text-shadow: 2px 2px 0 ${palette.sun};
    }
    .ssp-title-settings__row {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ssp-title-settings__row > div {
      display: flex;
      justify-content: space-between;
      font-size: 15px;
      font-weight: 600;
      color: ${palette.ink};
    }
    .ssp-title-settings__pct {
      color: ${palette.candy};
      font-variant-numeric: tabular-nums;
    }
    .ssp-title-settings__slider {
      width: 100%;
      accent-color: ${palette.candy};
      height: 24px;
      cursor: pointer;
    }
    .ssp-title-settings__speed {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
      font-weight: 600;
      color: ${palette.ink};
      flex-wrap: wrap;
    }
    .ssp-title-settings__speedlabel { margin-right: 4px; }
    .ssp-title-settings__speedbtn {
      font-family: inherit;
      font-weight: 700;
      font-size: 14px;
      padding: 6px 16px;
      border-radius: 999px;
      border: 3px solid ${palette.ink};
      background: ${palette.white};
      color: ${palette.ink};
      cursor: pointer;
      transition: transform .12s cubic-bezier(.34,1.56,.64,1), background .12s;
      box-shadow: 0 3px 0 ${palette.ink};
    }
    .ssp-title-settings__speedbtn:active {
      transform: translateY(2px);
      box-shadow: 0 1px 0 ${palette.ink};
    }
    .ssp-title-settings__speedbtn--sel {
      background: ${palette.sun};
      transform: scale(1.06);
    }
    .ssp-title-settings__close {
      align-self: center;
      margin-top: 4px;
      position: static;
      flex: none;
      z-index: 2;
      background: ${palette.cream};
    }
    @media (orientation: landscape) and (max-height: 500px) {
      .ssp-title-settings {
        width: min(720px, 96vw);
        height: min(96dvh, 360px);
        max-height: min(96dvh, 360px);
        padding: 12px 16px 10px;
        gap: 8px;
      }
      .ssp-title-settings__scroll {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr);
        gap: 10px 16px;
        align-items: start;
      }
      .ssp-title-settings__title { grid-column: 1 / -1; font-size: 22px; }
      .ssp-title-settings__sound {
        display: flex; flex-direction: column; gap: 8px; min-width: 0;
      }
      .ssp-title-settings__packs { min-width: 0; }
      .ssp-title-settings__slider { height: 20px; }
    }
    /* Credits: the text scrolls inside the panel, so CLOSE never leaves the screen. */
    .ssp-title-settings--credits {
      box-sizing: border-box; /* max-height counts the padding, so a short landscape phone still fits it */
      width: min(520px, 92vw);
      overflow: hidden;
    }
    .ssp-title-credits__text {
      flex: 1 1 auto;
      min-height: 0;
      margin: 0;
      padding: 10px 12px;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
      background: ${palette.white};
      border: 3px solid ${palette.ink};
      border-radius: 14px;
      font: 500 13px/1.45 'Fredoka', 'Comic Sans MS', sans-serif;
      color: ${palette.ink};
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/*  Persistent settings (localStorage)                                 */
/* ------------------------------------------------------------------ */

const LS_MUSIC = "ssp.musicVolume";
const LS_SFX = "ssp.sfxVolume";
const LS_SPEED = "ssp.speed";

/* ------------------------------------------------------------------ */
/*  Screen state                                                       */
/* ------------------------------------------------------------------ */

interface TitleState {
  _board?: BoardScene;
  _orbit?: OrbitPose;
  /** Camera near/far planes before the title adjusted them for the scenic orbit. */
  _savedNear?: number;
  _savedFar?: number;
  _confettiTimer?: number;
  _t?: number;
  _onKeyDown?: (e: KeyboardEvent) => void;
  _onResize?: () => void;
  _onFirstGesture?: () => void;
  _buttons?: Array<{ el: HTMLButtonElement; destroy: () => void }>;
  _highlighted?: number;
  _stage?: HTMLDivElement;
  _settingsOpen?: boolean;
  _existing?: Set<Object3D>;
  /** The backdrop: built ahead of enter() when the game opens here, by enter() otherwise. */
  _backdrop: () => Steps<void>;
  _applyHighlight: () => void;
  _placeCamera: () => void;
  _goPlay: () => void;
  _goHowTo: () => void;
  _openSettings: () => void;
  _showSettingsPanel: () => void;
  _showCreditsPanel: (returnTo: HTMLElement) => void;
  _sliderRow: (label: string, initial: number, apply: (v: number) => void) => HTMLDivElement;
}

/* ------------------------------------------------------------------ */
/*  Screen                                                             */
/* ------------------------------------------------------------------ */

const titleImpl: TitleState & Screen = {
  id: "title",

  *_backdrop() {
    // Snapshot existing scene children so exit() only sweeps what we add.
    this._existing = new Set(world.scene?.children ?? []);
    applyStageLighting("board", surfaceState.lightingMood, world.scene, world.renderer);
    this._board = yield* boardSceneSteps(fizzyFairground, { fastBackdrop: true });
  },

  prepare() {
    return this._backdrop();
  },

  unprepare() {
    this._board?.dispose();
    this._board = undefined;
  },

  enter() {
    // Back at the title: neither mode is chosen yet.
    setFreeplay(false);
    injectTitleStyles();
    ui.clearScreen();
    setOnlineMatch(false);

    this._t = 0;
    this._highlighted = 0;
    this._settingsOpen = false;
    this._buttons = [];

    // ---- backdrop: the first board, seen from a graceful scenic orbit ----
    if (!this._board) drain(this._backdrop());
    const cam = world.camera!;
    cam.fov = 45;
    this._savedNear = cam.near;
    this._savedFar = cam.far;
    cam.updateProjectionMatrix();
    this._orbit = undefined;
    this._placeCamera();

    // ---- DOM overlay stage ----
    const stage = document.createElement("div");
    stage.className = "ssp-title-stage";
    document.body.appendChild(stage);
    this._stage = stage;

    // Logo
    const logo = document.createElement("div");
    logo.className = "ssp-title-logo";
    logo.textContent = "SUPER STAR PARTY";
    logo.setAttribute("aria-label", "Super Star Party");
    stage.appendChild(logo);

    // Sparkles container
    const sparkles = document.createElement("div");
    sparkles.className = "ssp-title-sparkles";
    for (let i = 0; i < 10; i++) {
      const sp = document.createElement("div");
      sp.className = "ssp-title-sparkle";
      sp.style.left = `${10 + Math.random() * 80}%`;
      sp.style.top = `${10 + Math.random() * 60}%`;
      sp.style.animationDelay = `${Math.random() * 1.6}s`;
      sp.style.animationDuration = `${1.2 + Math.random() * 1.2}s`;
      sparkles.appendChild(sp);
    }
    stage.appendChild(sparkles);

    // Menu buttons
    const menu = document.createElement("div");
    menu.className = "ssp-title-menu";

    const playBtn = ui.button({
      label: "PLAY",
      kind: "gold",
      size: "lg",
      onClick: () => this._goPlay(),
      sound: "pop",
      ariaLabel: "Play — pick party or minigames",
    });
    playBtn.el.classList.add("ssp-title-btn");

    const clubBtn = ui.button({
      label: "PARTY CLUB",
      kind: "primary",
      size: "lg",
      onClick: () => {
        audio.sfx.play("pop");
        screens.goto("club");
      },
      sound: "pop",
      ariaLabel: "Party Club — Style Locker, Sticker Album, and Photo Vault",
    });
    clubBtn.el.classList.add("ssp-title-btn");

    const friendsBtn = ui.button({
      label: "WITH FRIENDS",
      kind: "primary",
      size: "lg",
      onClick: () => screens.goto("friends"),
      sound: "pop",
      ariaLabel: "Play with friends on two phones",
    });
    friendsBtn.el.classList.add("ssp-title-btn");
    friendsBtn.el.dataset.party = "menu";

    const howBtn = ui.button({
      label: "HOW TO PLAY",
      kind: "primary",
      size: "lg",
      onClick: () => this._goHowTo(),
      sound: "pop",
      ariaLabel: "How to play",
    });
    howBtn.el.classList.add("ssp-title-btn");

    const labBtn = ui.button({
      label: "GRAPHICS LAB",
      kind: "primary",
      size: "lg",
      onClick: () => {
        audio.sfx.play("pop");
        screens.goto("lab");
      },
      sound: "pop",
      ariaLabel: "Graphics Lab — Materials, Surfaces, and Cinematic Camera Studio",
    });
    labBtn.el.classList.add("ssp-title-btn");

    const setBtn = ui.button({
      label: "SETTINGS",
      kind: "ghost",
      size: "lg",
      onClick: () => this._openSettings(),
      sound: "pop",
      ariaLabel: "Settings",
    });
    setBtn.el.classList.add("ssp-title-btn");

    this._buttons = [playBtn, clubBtn, friendsBtn, howBtn, labBtn, setBtn];
    for (const b of this._buttons) menu.appendChild(b.el);
    stage.appendChild(menu);

    // Non-profit notice: this is a free fan game; nobody makes money from it.
    const notice = document.createElement("div");
    notice.className = "ssp-title-notice";
    notice.setAttribute("role", "note");
    const noticeHead = document.createElement("strong");
    noticeHead.textContent = "NON-PROFIT FAN PROJECT";
    notice.appendChild(noticeHead);
    notice.appendChild(
      document.createTextNode(
        "Free to play, no ads, no real-money purchases. No money is made from this game. " +
          "Not affiliated with, endorsed by or sponsored by Nintendo."
      )
    );
    stage.appendChild(notice);

    // Which build this is, so a playtester can tell a fresh deploy from a cached one.
    const build = document.createElement("div");
    build.className = "ssp-title-build";
    build.dataset.sspBuild = __BUILD_ID__;
    build.textContent = `build ${__BUILD_ID__}`;
    build.style.cssText =
      "position:absolute;right:10px;bottom:calc(8px + env(safe-area-inset-bottom,0px));font:600 11px Fredoka,sans-serif;" +
      "color:rgba(255,246,229,0.65);letter-spacing:.5px;pointer-events:none;";
    stage.appendChild(build);

    // Initial highlight
    this._applyHighlight();

    // ---- keyboard nav ----
    this._onKeyDown = (e: KeyboardEvent) => {
      if (this._settingsOpen) return;
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        const count = this._buttons?.length ?? 1;
        this._highlighted = ((this._highlighted ?? 0) - 1 + count) % count;
        this._applyHighlight();
        audio.sfx.play("pop");
      } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        const count = this._buttons?.length ?? 1;
        this._highlighted = ((this._highlighted ?? 0) + 1) % count;
        this._applyHighlight();
        audio.sfx.play("pop");
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const b = this._buttons?.[this._highlighted ?? 0];
        if (b) b.el.click();
      }
    };
    window.addEventListener("keydown", this._onKeyDown);

    // ---- resize refits the orbit to the new aspect ----
    this._onResize = () => {
      this._placeCamera();
    };
    window.addEventListener("resize", this._onResize);

    // ---- first gesture: unlock audio, apply saved volumes, start music ----
    this._onFirstGesture = () => {
      audio.unlock();
      const savedMusic = parseFloat(
        localStorage.getItem(LS_MUSIC) ?? String(settings.musicVolume)
      );
      const savedSfx = parseFloat(
        localStorage.getItem(LS_SFX) ?? String(settings.sfxVolume)
      );
      setMusicGain(savedMusic);
      setSfxGain(savedSfx);
      if (audio.music.track() === "silence") {
        audio.music.play("title", { intensity: 0.6 });
      }
      window.removeEventListener("pointerdown", this._onFirstGesture!);
      window.removeEventListener("keydown", this._onFirstGesture!);
    };
    window.addEventListener("pointerdown", this._onFirstGesture);
    window.addEventListener("keydown", this._onFirstGesture);

    // ---- ambient confetti (periodic, no sfx) ----
    ui.confettiBurst(undefined, undefined, { sound: null });
    this._confettiTimer = window.setInterval(() => {
      ui.confettiBurst(
        Math.random() * window.innerWidth,
        window.innerHeight * (0.25 + Math.random() * 0.2),
        { sound: null, count: 28 }
      );
    }, 2400);
  },

  /* ---- camera: graceful scenic island orbit (dt-driven, presentation only) ---- */
  _placeCamera() {
    const cam = world.camera;
    if (!cam) return;
    this._orbit = titleOrbitPose(fizzyFairground, this._t ?? 0, cam.aspect, cam.fov, this._orbit);
    cam.position.copy(this._orbit.pos);
    cam.lookAt(this._orbit.look);
    // Keep depth precision crisp between lanes & disks, and ensure the sky dome
    // (radius 300) never clips on the far horizon from the lower scenic angle.
    const near = titleOrbitNear(this._orbit);
    const far = Math.max(540, this._orbit.pos.distanceTo(this._orbit.look) + 360);
    if (Math.abs(cam.near - near) > 1e-3 || Math.abs(cam.far - far) > 1) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  },

  /* ---- highlight state ---- */
  _applyHighlight() {
    const idx = this._highlighted ?? 0;
    this._buttons?.forEach((b, i) => {
      if (i === idx) b.el.classList.add("ssp-title-btn--sel");
      else b.el.classList.remove("ssp-title-btn--sel");
    });
  },

  /* ---- actions ---- */
  /** PLAY opens the mode menu: PARTY or MINIGAMES. */
  _goPlay() {
    setFreeplay(false);
    audio.sfx.play("pop");
    screens.goto("mode");
  },

  _goHowTo() {
    audio.sfx.play("pop");
    screens.goto("howto");
  },

  _openSettings() {
    if (this._settingsOpen) return;
    this._settingsOpen = true;
    audio.sfx.play("pop");
    this._showSettingsPanel();
  },

  /* ---- settings panel ---- */
  _showSettingsPanel() {
    const overlay = document.createElement("div");
    overlay.className = "ssp-title-settings-overlay";

    const panel = document.createElement("div");
    panel.className = "ssp-title-settings";
    const scroll = document.createElement("div");
    scroll.className = "ssp-title-settings__scroll";
    const sound = document.createElement("div");
    sound.className = "ssp-title-settings__sound";
    const packs = document.createElement("div");
    packs.className = "ssp-title-settings__packs";

    // Title
    const titleEl = document.createElement("div");
    titleEl.className = "ssp-title-settings__title";
    titleEl.textContent = "⚙ SETTINGS";
    scroll.appendChild(titleEl);

    // Music volume
    sound.appendChild(
      this._sliderRow("🎵 MUSIC VOLUME", getMusicGain(), (v: number) => {
        localStorage.setItem(LS_MUSIC, String(v));
        setMusicGain(v);
      })
    );

    // SFX volume
    sound.appendChild(
      this._sliderRow("🔊 SFX VOLUME", getSfxGain(), (v: number) => {
        localStorage.setItem(LS_SFX, String(v));
        setSfxGain(v);
      })
    );

    // Game speed selector
    const speedRow = document.createElement("div");
    speedRow.className = "ssp-title-settings__speed";
    const speedLabel = document.createElement("span");
    speedLabel.className = "ssp-title-settings__speedlabel";
    speedLabel.textContent = "⏱ GAME SPEED";
    speedRow.appendChild(speedLabel);

    const savedSpeed = parseFloat(localStorage.getItem(LS_SPEED) ?? "1");
    const speedOpts: Array<{ label: string; val: number }> = [
      { label: "1×", val: 1 },
      { label: "1.5×", val: 1.5 },
      { label: "2×", val: 2 },
    ];
    const speedBtnEls: HTMLButtonElement[] = [];
    for (const opt of speedOpts) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ssp-title-settings__speedbtn";
      b.textContent = opt.label;
      if (opt.val === savedSpeed) b.classList.add("ssp-title-settings__speedbtn--sel");
      b.addEventListener("click", () => {
        localStorage.setItem(LS_SPEED, String(opt.val));
        for (const el of speedBtnEls) el.classList.remove("ssp-title-settings__speedbtn--sel");
        b.classList.add("ssp-title-settings__speedbtn--sel");
        const url = new URL(window.location.href);
        url.searchParams.set("speed", String(opt.val));
        window.location.href = url.toString();
      });
      speedBtnEls.push(b);
      speedRow.appendChild(b);
    }
    sound.appendChild(speedRow);
    packs.appendChild(mountPackPicker().el);

    // Credits
    const creditsBtn = ui.button({
      label: "CREDITS",
      kind: "ghost",
      sound: "ui.click",
      onClick: () => this._showCreditsPanel(creditsBtn.el),
    });
    creditsBtn.el.style.alignSelf = "center";
    creditsBtn.el.style.width = "160px";
    packs.appendChild(creditsBtn.el);
    scroll.append(sound, packs);

    // Close button stays outside the scroll so it never covers the pack row.
    const closeBtn = ui.button({
      label: "CLOSE",
      kind: "gold",
      size: "md",
      sound: "ui.back",
      onClick: () => {
        this._settingsOpen = false;
        overlay.remove();
      },
    });
    closeBtn.el.classList.add("ssp-title-settings__close");
    closeBtn.el.style.width = "160px";
    panel.append(scroll, closeBtn.el);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    // Click scrim to close
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target === overlay) {
        this._settingsOpen = false;
        overlay.remove();
      }
    });
  },

  /**
   * The music sample credits (public/music/CREDITS.txt) over the settings panel. Focus moves to the
   * credits text, so a second Enter or Space cannot open another panel, and back to `returnTo` (the
   * CREDITS button) on close.
   */
  _showCreditsPanel(returnTo: HTMLElement) {
    // Same class as the settings overlay: exit() sweeps it with the rest.
    const overlay = document.createElement("div");
    overlay.className = "ssp-title-settings-overlay";

    const panel = document.createElement("div");
    panel.className = "ssp-title-settings ssp-title-settings--credits";

    const titleEl = document.createElement("div");
    titleEl.className = "ssp-title-settings__title";
    titleEl.textContent = "CREDITS";
    panel.appendChild(titleEl);

    const text = document.createElement("pre");
    text.className = "ssp-title-credits__text";
    text.tabIndex = 0; // keyboard users can scroll it
    text.setAttribute("role", "region"); // a labelled landmark: aria-label is not allowed on a bare <pre>
    text.setAttribute("aria-label", "Music credits");
    text.textContent = "Loading the credits…";
    panel.appendChild(text);
    fetch(`${import.meta.env.BASE_URL}music/CREDITS.txt`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((body) => {
        text.textContent = body.trim();
      })
      .catch(() => {
        text.textContent = "The credits could not be loaded. Check your connection and try again.";
      });

    const close = () => {
      overlay.remove();
      returnTo.focus();
    };
    const closeBtn = ui.button({
      label: "CLOSE",
      kind: "gold",
      size: "md",
      sound: "ui.back",
      onClick: close,
    });
    closeBtn.el.classList.add("ssp-title-settings__close");
    closeBtn.el.style.width = "160px";
    panel.appendChild(closeBtn.el);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    text.focus();

    // Click scrim to close (the settings panel stays open underneath)
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target === overlay) close();
    });
  },

  _sliderRow(
    label: string,
    initial: number,
    apply: (v: number) => void
  ): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "ssp-title-settings__row";

    const labelRow = document.createElement("div");
    const lab = document.createElement("span");
    lab.textContent = label;
    const pct = document.createElement("span");
    pct.className = "ssp-title-settings__pct";
    pct.textContent = `${Math.round(initial * 100)}%`;
    labelRow.append(lab, pct);

    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "1";
    input.step = "0.01";
    input.value = String(initial);
    input.className = "ssp-title-settings__slider";
    input.setAttribute("aria-label", label);
    input.addEventListener("input", () => {
      const v = Number(input.value);
      pct.textContent = `${Math.round(v * 100)}%`;
      apply(v);
    });

    row.append(labelRow, input);
    return row;
  },

  /* ---- cleanup ---- */
  exit() {
    if (this._confettiTimer !== undefined) {
      window.clearInterval(this._confettiTimer);
      this._confettiTimer = undefined;
    }
    if (this._onKeyDown) {
      window.removeEventListener("keydown", this._onKeyDown);
      this._onKeyDown = undefined;
    }
    if (this._onResize) {
      window.removeEventListener("resize", this._onResize);
      this._onResize = undefined;
    }
    if (this._onFirstGesture) {
      window.removeEventListener("pointerdown", this._onFirstGesture);
      window.removeEventListener("keydown", this._onFirstGesture);
      this._onFirstGesture = undefined;
    }
    this._board?.dispose();
    this._board = undefined;
    this._orbit = undefined;
    // Hand the next screen the close, low pose the title used to leave
    // behind: hero select inherits it until its own fit runs.
    const cam = world.camera;
    if (cam) {
      cam.position.set(0, 2.6, 7.5);
      cam.lookAt(0, 1, 0);
      // Give the close-up screens back their near & far planes.
      cam.near = this._savedNear ?? 0.1;
      cam.far = this._savedFar ?? 400;
      cam.updateProjectionMatrix();
    }
    this._savedNear = undefined;
    this._savedFar = undefined;
    this._stage?.remove();
    this._stage = undefined;
    this._buttons = undefined;
    document.querySelectorAll(".ssp-title-settings-overlay").forEach((el) => el.remove());
    ui.clearScreen();
  },

  /* ---- per-frame ---- */
  update(dt: number) {
    this._t = (this._t ?? 0) + dt;
    this._board?.update(dt);
    this._placeCamera();
  },

  render() {},
};

export const titleScreen = titleImpl as Screen;
