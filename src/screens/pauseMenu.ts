/**
 * SUPER STAR PARTY — MP7-style pause overlay for the board screen.
 *
 * A living pause panel: a dimmed + blurred backdrop, a bright candy panel
 * with an ink outline and a chunky Fredoka "PAUSED" title, staggered
 * pop-in, and four real menu items:
 *
 *   RESUME         — closes the overlay; the match continues exactly where
 *                    it was (the board is frozen while open, see below).
 *   SETTINGS       — inline sub-panel with live MUSIC + SFX sliders (via
 *                    setMusicGain/setSfxGain, persisted to the SAME
 *                    localStorage keys the title uses) and a 1x/1.5x/2x
 *                    game-speed selector (persisted; applies next match), and
 *                    an EFFECTS toggle (Off / Low / High, persisted, applies
 *                    immediately). Off does not load the postprocessing chunk.
 *   HOW TO PLAY    — compact rules card INSIDE the panel (leaving the board
 *                    would destroy the match, so the rules come to you).
 *   QUIT TO TITLE  — confirm step ("Quit this match? All progress is lost.")
 *                    with YES/NO; YES returns to the title and ends the match.
 *
 * The overlay never touches the turn loop's own timing. The board screen
 * gates its per-frame update() on the overlay's open flag — so while open,
 * the loop, the board idle animation, the characters and the party camera
 * all FREEZE, and they resume seamlessly with no visual jump. Seeded
 * determinism runs that never open the overlay are byte-identical.
 *
 * localStorage keys are imported from the title screen so settings are
 * consistent everywhere.
 */
import { buildRulesGuide } from "../ui/rulesGuide";
import { resetTips, setTipsEnabled, tipsEnabled } from "../ui/tips";
import { palette } from "@ssp/shared/palette";
import { effectsQualityChoices, type EffectsQuality } from "../config/settings";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { getMusicGain, setMusicGain, getSfxGain, setSfxGain } from "../ui/sound";
import { mountPackPicker } from "../ui/packPicker";
import { getEffectsQuality, setEffectsQuality } from "../render/postFx";
import { onlineMatch } from "../net/mode";
import { listPartySaves, resolveAutoSaveSlot, type PartySaveSlot } from "../game/partySave";
import {
  cameraState,
  surfaceState,
  updateCameraState,
  updateSurfaceState,
  type AntiAliasMode,
  type CameraDebugMode,
  type SurfaceDebugMode,
  type ToneMapMode,
  type VisualStyleMode,
} from "../render/graphicsState";
import {
  LIGHTING_MOODS,
  LIGHTING_MOOD_ORDER,
  type LightingMoodId,
} from "../render/lightingDirector";
import {
  a11yState,
  updateA11y,
  type ColorBlindMode,
  type LocaleCode,
} from "../ui/accessibilityAndLocale";
import { perfEngine } from "../render/performanceEngine";

/* ------------------------------------------------------------------ */
/*  localStorage keys (MUST match src/screens/titleScreen.ts)          */
/* ------------------------------------------------------------------ */

const LS_MUSIC = "ssp.musicVolume";
const LS_SFX = "ssp.sfxVolume";
const LS_SPEED = "ssp.speed";

/* ------------------------------------------------------------------ */
/*  Scoped stylesheet (injected once)                                  */
/* ------------------------------------------------------------------ */

let pauseStylesInjected = false;

function injectPauseStyles(): void {
  if (pauseStylesInjected) return;
  pauseStylesInjected = true;
  if (document.getElementById("ssp-pause-styles")) return;
  const style = document.createElement("style");
  style.id = "ssp-pause-styles";
  style.textContent = `
    .ssp-pause-overlay {
      position: fixed; inset: 0; z-index: 210;
      background: rgba(28, 19, 52, 0.56);
      display: flex; align-items: center; justify-content: center;
      padding: 20px;
      opacity: 0; pointer-events: none; visibility: hidden;
      transition: opacity 160ms ease-out;
      font-family: 'Fredoka', 'Comic Sans MS', sans-serif;
    }
    .ssp-pause-overlay--open {
      opacity: 1; pointer-events: auto; visibility: visible;
    }
    .ssp-pause-panel {
      background: linear-gradient(180deg, ${palette.white} 0%, ${palette.cream} 55%, ${palette.creamShadow} 100%);
      border: 6px solid ${palette.ink};
      border-radius: 30px;
      box-shadow: 0 10px 0 ${palette.ink};
      width: min(400px, 92vw);
      max-height: 86vh; overflow-y: auto;
      padding: clamp(18px, 4vw, 28px);
      display: flex; flex-direction: column;
      gap: clamp(12px, 2.5vh, 18px);
      transform: scale(.78) rotate(-2deg);
      transition: transform 240ms cubic-bezier(.34,1.56,.64,1);
    }
    .ssp-pause-overlay--open .ssp-pause-panel {
      transform: scale(1) rotate(0deg);
    }
    .ssp-pause-title {
      font-size: clamp(30px, 8vw, 46px);
      font-weight: 700;
      color: ${palette.ink};
      text-align: center;
      letter-spacing: 3px;
      text-shadow: 3px 3px 0 ${palette.sun}, -2px -2px 0 ${palette.sun};
      margin: 0;
      line-height: 1;
    }
    .ssp-pause-items {
      display: flex; flex-direction: column; gap: clamp(8px, 2vh, 12px);
    }
    .ssp-pause-item {
      width: 100%;
      opacity: 0; transform: translateX(-16px);
      animation: sspPauseItemIn 280ms cubic-bezier(.34,1.56,.64,1) forwards;
    }
    .ssp-pause-item:nth-child(1) { animation-delay: .06s; }
    .ssp-pause-item:nth-child(2) { animation-delay: .12s; }
    .ssp-pause-item:nth-child(3) { animation-delay: .18s; }
    .ssp-pause-item:nth-child(4) { animation-delay: .24s; }
    @keyframes sspPauseItemIn {
      to { opacity: 1; transform: translateX(0); }
    }
    .ssp-pause-sub {
      display: flex; flex-direction: column; gap: 10px;
      animation: sspPauseSubIn 220ms ease-out;
    }
    @keyframes sspPauseSubIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
    .ssp-pause-sub__title {
      font-size: 22px; font-weight: 700; color: ${palette.ink};
      text-align: center; margin: 0;
    }
    .ssp-pause-slider-row { display: flex; flex-direction: column; gap: 4px; }
    .ssp-pause-slider-row > div {
      display: flex; justify-content: space-between;
      font-size: 14px; font-weight: 600; color: ${palette.ink};
    }
    .ssp-pause-pct { color: ${palette.candy}; font-variant-numeric: tabular-nums; }
    .ssp-pause-slider {
      -webkit-appearance: none; appearance: none;
      width: 100%; height: 32px; background: transparent;
      touch-action: manipulation; cursor: pointer; margin: 0;
    }
    .ssp-pause-slider::-webkit-slider-runnable-track {
      height: 10px; border-radius: 999px;
      background: ${palette.creamShadow}; border: 2px solid ${palette.ink};
    }
    .ssp-pause-slider::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none;
      width: 24px; height: 24px; border-radius: 50%; margin-top: -5px;
      background: linear-gradient(180deg, ${palette.candy} 0%, ${palette.candyDeep} 100%);
      border: 3px solid ${palette.ink}; box-shadow: 0 3px 0 ${palette.ink};
    }
    .ssp-pause-slider--music::-webkit-slider-thumb {
      background: linear-gradient(180deg, ${palette.sun} 0%, ${palette.sunDeep} 100%);
    }
    .ssp-pause-slider::-moz-range-track {
      height: 10px; border-radius: 999px;
      background: ${palette.creamShadow}; border: 2px solid ${palette.ink};
    }
    .ssp-pause-slider::-moz-range-thumb {
      width: 24px; height: 24px; border-radius: 50%;
      background: linear-gradient(180deg, ${palette.candy} 0%, ${palette.candyDeep} 100%);
      border: 3px solid ${palette.ink}; box-shadow: 0 3px 0 ${palette.ink};
    }
    .ssp-pause-speed {
      display: flex; align-items: center; gap: 8px;
      font-size: 14px; font-weight: 600; color: ${palette.ink};
    }
    .ssp-pause-speedbtns { display: flex; gap: 6px; flex-wrap: wrap; }
    .ssp-pause-speedbtn {
      font-family: inherit; font-weight: 700; font-size: 13px;
      padding: 5px 14px; border-radius: 999px;
      border: 3px solid ${palette.ink}; background: ${palette.white};
      color: ${palette.ink}; cursor: pointer;
      transition: transform .12s cubic-bezier(.34,1.56,.64,1), background .12s;
      box-shadow: 0 3px 0 ${palette.ink};
    }
    .ssp-pause-speedbtn--sel { background: ${palette.sun}; transform: scale(1.06); }
    .ssp-pause-moodbar {
      display: flex; flex-direction: column; gap: 6px;
      padding: 10px 12px; border-radius: 18px;
      background: rgba(255, 255, 255, 0.72);
      border: 3px solid ${palette.ink};
      box-shadow: 0 3px 0 ${palette.ink};
    }
    .ssp-pause-moodbar__head {
      display: flex; align-items: center; justify-content: space-between;
      font-size: 12px; font-weight: 700; letter-spacing: 0.6px; color: ${palette.ink};
    }
    .ssp-pause-moodbar__active {
      color: ${palette.candyDeep}; font-size: 12px; font-weight: 700;
    }
    .ssp-pause-moodbar__row {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
    }
    .ssp-pause-moodbtn {
      font-family: inherit; font-weight: 700; font-size: 12px;
      padding: 6px 4px; border-radius: 12px;
      border: 2.5px solid ${palette.ink}; background: ${palette.white};
      color: ${palette.ink}; cursor: pointer; white-space: nowrap;
      box-shadow: 0 2.5px 0 ${palette.ink};
      transition: transform .12s cubic-bezier(.34,1.56,.64,1), background .12s;
    }
    .ssp-pause-moodbtn--sel {
      background: ${palette.sun};
      transform: translateY(-1px);
    }
    .ssp-pause-note {
      font-size: 12px; font-weight: 600; color: ${palette.inkSoft};
      text-align: center; margin: 0; line-height: 1.4;
    }
    .ssp-pause-rules {
      display: flex; flex-direction: column; gap: 10px;
      text-align: left; font-size: 14px; font-weight: 500; color: ${palette.inkSoft};
      line-height: 1.5;
    }
    .ssp-pause-rules h4 {
      font-size: 16px; font-weight: 700; color: ${palette.ink};
      margin: 4px 0 0;
    }
    .ssp-pause-rules ul { margin: 0; padding-left: 18px; }
    .ssp-pause-rules li { margin-bottom: 4px; }
    .ssp-pause-rules b { color: ${palette.ink}; }
    .ssp-pause-chiprow { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
    .ssp-pause-chip {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 8px; border-radius: 999px;
      border: 2px solid ${palette.ink}; font-size: 12px; font-weight: 600;
      color: ${palette.ink};
    }
    .ssp-pause-chip__dot {
      width: 11px; height: 11px; border-radius: 50%;
      border: 1.5px solid ${palette.ink}; flex-shrink: 0;
    }
    .ssp-pause-confirm {
      text-align: center; font-size: 16px; font-weight: 600;
      color: ${palette.ink}; line-height: 1.5;
      animation: sspPauseSubIn 220ms ease-out;
    }
    .ssp-pause-confirm__btns { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
    .ssp-pause-slots { display: flex; flex-direction: column; gap: 8px; margin: 10px 0 12px; text-align: left; }
    .ssp-pause-slot {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      background: ${palette.white}; border: 3px solid ${palette.ink}; border-radius: 14px;
      padding: 8px 10px; box-shadow: 0 3px 0 ${palette.ink}; cursor: pointer;
      font-family: inherit; color: ${palette.ink}; text-align: left; width: 100%;
    }
    .ssp-pause-slot:hover { background: ${palette.sun}; }
    .ssp-pause-slot__meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .ssp-pause-slot__name { font-weight: 700; font-size: 14px; }
    .ssp-pause-slot__sub { font-size: 12px; font-weight: 600; color: ${palette.inkSoft}; }
    @media (prefers-reduced-motion: reduce) {
      .ssp-pause-overlay, .ssp-pause-panel, .ssp-pause-item, .ssp-pause-sub, .ssp-pause-confirm {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }
  `;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/*  View types                                                         */
/* ------------------------------------------------------------------ */

type PauseView = "menu" | "settings" | "rules" | "quit";

/* ------------------------------------------------------------------ */
/*  Public handle                                                      */
/* ------------------------------------------------------------------ */

export interface PauseOverlayHandle {
  /** The overlay scrim element (for screenshots / DOM inspection). */
  el: HTMLDivElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Remove the scrim from the DOM. Call once when the host screen exits. */
  destroy(): void;
}

export interface PauseOverlayOpts {
  /** Called when the user picks RESUME (or otherwise dismisses). */
  onResume: () => void;
  /**
   * Called when the user confirms QUIT.
   * `saveSlot`: 0|1|2 to save to that slot before quitting, or null to quit without saving.
   */
  onQuit: (saveSlot: 0 | 1 | 2 | null) => void;
}

/* ------------------------------------------------------------------ */
/*  Factory                                                            */
/* ------------------------------------------------------------------ */

export function createPauseOverlay(opts: PauseOverlayOpts): PauseOverlayHandle {
  injectPauseStyles();

  let open = false;
  let view: PauseView = "menu";
  let quitTimer: number | null = null;
  let quitting = false;
  const onResume = opts.onResume;
  const onQuit = opts.onQuit;

  const cancelPendingQuit = (): void => {
    if (quitTimer !== null) {
      window.clearTimeout(quitTimer);
      quitTimer = null;
    }
    quitting = false;
  };

  const scheduleQuit = (slot: 0 | 1 | 2 | null, delayMs: number): void => {
    if (quitting) return;
    quitting = true;
    quitTimer = window.setTimeout(() => {
      quitTimer = null;
      onQuit(slot);
    }, delayMs);
  };

  // ---- scrim ----
  const scrim = document.createElement("div");
  scrim.className = "ssp-pause-overlay";
  scrim.setAttribute("role", "dialog");
  scrim.setAttribute("aria-modal", "true");
  scrim.setAttribute("aria-label", "Paused");

  // Click the scrim (outside the panel) to resume — MP7-friendly.
  scrim.addEventListener("pointerdown", (e) => {
    if (e.target === scrim && view === "menu") {
      audio.sfx.play("ui.back");
      onResume();
    }
  });

  // ---- panel ----
  const panel = document.createElement("div");
  panel.className = "ssp-pause-panel ssp-on-light";
  scrim.appendChild(panel);

  document.body.appendChild(scrim);

  /* ---- view renderers ---- */

  const clearPanel = (): void => {
    panel.innerHTML = "";
  };

  const title = (text: string): HTMLHeadingElement => {
    const h = document.createElement("h2");
    h.className = "ssp-pause-title";
    h.textContent = text;
    return h;
  };

  const backBtn = (label: string, target: PauseView): void => {
    const back = ui.button({
      label,
      kind: "ghost",
      size: "sm",
      sound: "ui.back",
      ariaLabel: "Back",
      onClick: () => {
        audio.sfx.play("ui.back");
        showView(target);
      },
    });
    back.el.style.width = "140px";
    back.el.style.alignSelf = "center";
    panel.appendChild(back.el);
  };

  const showMenu = (): void => {
    view = "menu";
    clearPanel();
    panel.appendChild(title("PAUSED"));

    const items = document.createElement("div");
    items.className = "ssp-pause-items";

    const resumeBtn = ui.button({
      label: "▶  RESUME",
      kind: "gold",
      size: "lg",
      sound: "pop",
      ariaLabel: "Resume the match",
      onClick: () => {
        audio.sfx.play("pop");
        onResume();
      },
    });
    resumeBtn.el.classList.add("ssp-pause-item");

    const settingsBtn = ui.button({
      label: "⚙  SETTINGS",
      kind: "primary",
      size: "lg",
      sound: "pop",
      ariaLabel: "Settings",
      onClick: () => {
        audio.sfx.play("pop");
        showSettings();
      },
    });
    settingsBtn.el.classList.add("ssp-pause-item");

    const howBtn = ui.button({
      label: "📖  HOW TO PLAY",
      kind: "primary",
      size: "lg",
      sound: "pop",
      ariaLabel: "How to play",
      onClick: () => {
        audio.sfx.play("pop");
        showRules();
      },
    });
    howBtn.el.classList.add("ssp-pause-item");

    const quitBtn = ui.button({
      label: "🚪  QUIT TO TITLE",
      kind: "danger",
      size: "lg",
      sound: "pop",
      ariaLabel: "Quit to title",
      onClick: () => {
        audio.sfx.play("pop");
        showQuit();
      },
    });
    quitBtn.el.classList.add("ssp-pause-item");

    for (const el of [resumeBtn.el, settingsBtn.el, howBtn.el, quitBtn.el]) {
      el.style.width = "100%";
      items.appendChild(el);
    }
    panel.appendChild(items);

    // Quick 1-tap Lighting Mood switcher right on the pause card for live board preview
    const moodBar = document.createElement("div");
    moodBar.className = "ssp-pause-moodbar";
    const moodHead = document.createElement("div");
    moodHead.className = "ssp-pause-moodbar__head";
    const moodTitle = document.createElement("span");
    moodTitle.textContent = "LIGHTING MOOD";
    const moodActive = document.createElement("span");
    moodActive.className = "ssp-pause-moodbar__active";
    moodActive.textContent = LIGHTING_MOODS[surfaceState.lightingMood].label;
    moodHead.append(moodTitle, moodActive);

    const moodRow = document.createElement("div");
    moodRow.className = "ssp-pause-moodbar__row";
    const moodBtns: HTMLButtonElement[] = [];
    for (const moodId of LIGHTING_MOOD_ORDER) {
      const profile = LIGHTING_MOODS[moodId];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ssp-pause-moodbtn";
      b.dataset.lightingMood = moodId;
      b.textContent = profile.shortLabel;
      b.setAttribute("aria-label", `Lighting mood ${profile.label}`);
      const isSel = moodId === surfaceState.lightingMood;
      b.classList.toggle("ssp-pause-moodbtn--sel", isSel);
      b.setAttribute("aria-pressed", isSel ? "true" : "false");
      b.addEventListener("click", () => {
        audio.sfx.play("pop");
        updateSurfaceState({ lightingMood: moodId });
        moodActive.textContent = profile.label;
        for (const el of moodBtns) {
          const on = el.dataset.lightingMood === moodId;
          el.classList.toggle("ssp-pause-moodbtn--sel", on);
          el.setAttribute("aria-pressed", on ? "true" : "false");
        }
      });
      moodBtns.push(b);
      moodRow.appendChild(b);
    }
    moodBar.append(moodHead, moodRow);
    panel.appendChild(moodBar);
  };

  const showSettings = (): void => {
    view = "settings";
    clearPanel();
    panel.appendChild(title("⚙ SETTINGS"));

    const sub = document.createElement("div");
    sub.className = "ssp-pause-sub";

    // Music slider
    sub.appendChild(
      sliderRow("🎵 MUSIC VOLUME", getMusicGain(), "", (v: number) => {
        localStorage.setItem(LS_MUSIC, String(v));
        setMusicGain(v);
      })
    );

    // SFX slider
    sub.appendChild(
      sliderRow("🔊 SFX VOLUME", getSfxGain(), "", (v: number) => {
        localStorage.setItem(LS_SFX, String(v));
        setSfxGain(v);
      })
    );

    // Speed selector
    const speedRow = document.createElement("div");
    speedRow.className = "ssp-pause-speed";
    const speedLabel = document.createElement("span");
    speedLabel.textContent = "⏱ GAME SPEED";
    speedRow.appendChild(speedLabel);

    const btns = document.createElement("div");
    btns.className = "ssp-pause-speedbtns";
    const savedSpeed = parseFloat(localStorage.getItem(LS_SPEED) ?? "1");
    const opts2: Array<{ label: string; val: number }> = [
      { label: "1×", val: 1 },
      { label: "1.5×", val: 1.5 },
      { label: "2×", val: 2 },
    ];
    const speedBtnEls: HTMLButtonElement[] = [];
    for (const o of opts2) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ssp-pause-speedbtn";
      b.textContent = o.label;
      if (o.val === savedSpeed) b.classList.add("ssp-pause-speedbtn--sel");
      b.addEventListener("click", () => {
        audio.sfx.play("pop");
        localStorage.setItem(LS_SPEED, String(o.val));
        for (const el of speedBtnEls) el.classList.remove("ssp-pause-speedbtn--sel");
        b.classList.add("ssp-pause-speedbtn--sel");
      });
      speedBtnEls.push(b);
      btns.appendChild(b);
    }
    speedRow.appendChild(btns);
    sub.appendChild(speedRow);

    const fxRow = document.createElement("div");
    fxRow.className = "ssp-pause-speed";
    const fxLabel = document.createElement("span");
    fxLabel.textContent = "✨ EFFECTS";
    fxRow.appendChild(fxLabel);
    const fxBtns = document.createElement("div");
    fxBtns.className = "ssp-pause-speedbtns";
    const fxBtnEls: HTMLButtonElement[] = [];
    const paintFx = (current: EffectsQuality): void => {
      for (const el of fxBtnEls) {
        const on = el.dataset.fx === current;
        el.classList.toggle("ssp-pause-speedbtn--sel", on);
        el.setAttribute("aria-pressed", on ? "true" : "false");
      }
    };
    for (const choice of effectsQualityChoices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ssp-pause-speedbtn";
      b.dataset.fx = choice;
      b.textContent = choice.toUpperCase();
      b.setAttribute("aria-label", `Effects ${choice}`);
      b.addEventListener("click", () => {
        audio.sfx.play("pop");
        paintFx(setEffectsQuality(choice, true));
      });
      fxBtnEls.push(b);
      fxBtns.appendChild(b);
    }
    paintFx(getEffectsQuality());
    fxRow.appendChild(fxBtns);
    sub.appendChild(fxRow);

    // ---- Live Materials & Camera Pipeline Controls ----
    const makeChoiceRow = <T extends string>(
      rowLabel: string,
      choices: ReadonlyArray<[T, string]>,
      current: T,
      onSelect: (val: T) => void,
    ): HTMLDivElement => {
      const row = document.createElement("div");
      row.className = "ssp-pause-speed";
      row.style.flexWrap = "wrap";
      const lbl = document.createElement("span");
      lbl.textContent = rowLabel;
      row.appendChild(lbl);
      const wrap = document.createElement("div");
      wrap.className = "ssp-pause-speedbtns";
      const buttons: HTMLButtonElement[] = [];
      for (const [val, text] of choices) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ssp-pause-speedbtn";
        b.textContent = text;
        if (val === current) b.classList.add("ssp-pause-speedbtn--sel");
        b.addEventListener("click", () => {
          audio.sfx.play("pop");
          for (const el of buttons) el.classList.remove("ssp-pause-speedbtn--sel");
          b.classList.add("ssp-pause-speedbtn--sel");
          onSelect(val);
        });
        buttons.push(b);
        wrap.appendChild(b);
      }
      row.appendChild(wrap);
      return row;
    };

    sub.appendChild(
      makeChoiceRow<LightingMoodId>(
        "☀️ LIGHTING MOOD",
        LIGHTING_MOOD_ORDER.map((id) => [id, LIGHTING_MOODS[id].shortLabel]),
        surfaceState.lightingMood,
        (lightingMood) => updateSurfaceState({ lightingMood }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<VisualStyleMode>(
        "🎨 VISUAL STYLE",
        [
          ["pbr", "Stylized PBR"],
          ["cel", "Classic Cel"],
        ],
        surfaceState.style,
        (style) => updateSurfaceState({ style }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<ToneMapMode>(
        "🎞 TONE MAP",
        [
          ["agx", "AgX"],
          ["aces", "ACES"],
          ["neutral", "Neutral"],
          ["off", "Off"],
        ],
        cameraState.toneMap,
        (toneMap) => updateCameraState({ toneMap }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<AntiAliasMode>(
        "🔍 ANTI-ALIAS",
        [
          ["taa", "TAA"],
          ["taau", "TAAU"],
          ["fxaa", "FXAA"],
          ["smaa", "SMAA"],
          ["msaa", "MSAA"],
          ["off", "Off"],
        ],
        cameraState.aaMode,
        (aaMode) => updateCameraState({ aaMode }),
      ),
    );

    sub.appendChild(
      sliderRow("💧 WETNESS & PUDDLES", surfaceState.wetness, "", (wetness: number) => {
        updateSurfaceState({ wetness });
      }),
    );

    sub.appendChild(
      sliderRow("❄️ SNOW / DUST", surfaceState.snowDust, "", (snowDust: number) => {
        updateSurfaceState({ snowDust });
      }),
    );

    type CombinedOverlay = "off" | "texel" | "vt" | "motion" | "disocclusion";
    const curOverlay: CombinedOverlay =
      cameraState.cameraDebug === "motion"
        ? "motion"
        : cameraState.cameraDebug === "disocclusion"
        ? "disocclusion"
        : surfaceState.surfaceDebug === "texel"
        ? "texel"
        : surfaceState.surfaceDebug === "vt"
        ? "vt"
        : "off";

    sub.appendChild(
      makeChoiceRow<CombinedOverlay>(
        "🧭 DEBUG OVERLAY",
        [
          ["off", "Off"],
          ["texel", "Texel"],
          ["vt", "VT Cache"],
          ["motion", "Motion"],
          ["disocclusion", "Disocc"],
        ],
        curOverlay,
        (ov) => {
          const sDbg: SurfaceDebugMode = ov === "texel" || ov === "vt" ? ov : "none";
          const cDbg: CameraDebugMode = ov === "motion" || ov === "disocclusion" ? ov : "none";
          updateSurfaceState({ surfaceDebug: sDbg });
          updateCameraState({ cameraDebug: cDbg });
        },
      ),
    );

    sub.appendChild(
      makeChoiceRow<ColorBlindMode>(
        "COLOR VISION",
        [
          ["none", "Default"],
          ["protanopia", "Protan"],
          ["deuteranopia", "Deutan"],
          ["tritanopia", "Tritan"],
        ],
        a11yState.colorBlind,
        (colorBlind) => updateA11y({ colorBlind }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<"off" | "on">(
        "SUBTITLES",
        [
          ["off", "Off"],
          ["on", "On"],
        ],
        a11yState.subtitles ? "on" : "off",
        (v) => updateA11y({ subtitles: v === "on" }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<"off" | "on">(
        "MOTION COMFORT",
        [
          ["off", "Standard"],
          ["on", "Reduced"],
        ],
        a11yState.motionComfort ? "on" : "off",
        (v) => updateA11y({ motionComfort: v === "on" }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<LocaleCode>(
        "LANGUAGE",
        [
          ["en", "EN"],
          ["es", "ES"],
          ["fr", "FR"],
          ["ja", "JA"],
        ],
        a11yState.locale,
        (locale) => updateA11y({ locale }),
      ),
    );

    sub.appendChild(
      makeChoiceRow<"off" | "on">(
        "DYNAMIC RES",
        [
          ["off", "Native"],
          ["on", "Auto DRS"],
        ],
        perfEngine.drsEnabled ? "on" : "off",
        (v) => {
          perfEngine.drsEnabled = v === "on";
        },
      ),
    );

    sub.appendChild(mountPackPicker().el);

    const note = document.createElement("p");
    note.className = "ssp-pause-note";
    note.textContent = "Visual style, tone mapping, accessibility, language, and debug overlays apply live.";
    sub.appendChild(note);

    panel.appendChild(sub);
    backBtn("◀ BACK", "menu");
  };

  const showRules = (): void => {
    view = "rules";
    clearPanel();
    panel.appendChild(title("HOW TO PLAY"));

    const rules = document.createElement("div");
    rules.className = "ssp-pause-rules";
    rules.appendChild(buildRulesGuide());

    // Beginner tips: on/off, and show them all again.
    const tipsRow = document.createElement("div");
    tipsRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:12px;";
    const toggle = ui.button({
      label: tipsEnabled() ? "💡 Tips: ON" : "💡 Tips: OFF",
      kind: "primary",
      size: "sm",
      onClick: () => {
        setTipsEnabled(!tipsEnabled());
        toggle.setLabel(tipsEnabled() ? "💡 Tips: ON" : "💡 Tips: OFF");
      },
    });
    const again = ui.button({
      label: "↺ Show tips again",
      kind: "ghost",
      size: "sm",
      onClick: () => {
        resetTips();
        setTipsEnabled(true);
        toggle.setLabel("💡 Tips: ON");
        again.setLabel("✓ Tips reset");
      },
    });
    tipsRow.append(toggle.el, again.el);
    rules.appendChild(tipsRow);

    panel.appendChild(rules);
    backBtn("◀ BACK", "menu");
  };

  const showQuit = (): void => {
    view = "quit";
    clearPanel();
    panel.appendChild(title("QUIT?"));

    const confirm = document.createElement("div");
    confirm.className = "ssp-pause-confirm";

    const canSave = !onlineMatch();
    const autoSlot = canSave ? resolveAutoSaveSlot() : null;

    if (canSave && autoSlot === null) {
      // All 3 save slots are occupied by other parties — NEVER silently overwrite!
      const msg = document.createElement("p");
      msg.style.margin = "0 0 8px";
      msg.textContent = "All 3 Party Resume slots are full! Pick a slot to replace, or quit without saving.";
      confirm.appendChild(msg);

      const slotsWrap = document.createElement("div");
      slotsWrap.className = "ssp-pause-slots";
      const saves = listPartySaves();
      saves.forEach((s: PartySaveSlot | null, i: number) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ssp-pause-slot";
        btn.dataset.replaceSlot = String(i);
        const meta = document.createElement("div");
        meta.className = "ssp-pause-slot__meta";
        const nm = document.createElement("div");
        nm.className = "ssp-pause-slot__name";
        nm.textContent = `Slot ${i + 1}: ${s?.boardName ?? "Saved Party"}`;
        const sub = document.createElement("div");
        sub.className = "ssp-pause-slot__sub";
        sub.textContent = s ? `Turn ${s.turn} / ${s.totalTurns}` : "Empty";
        meta.append(nm, sub);
        const tag = document.createElement("span");
        tag.style.fontWeight = "700";
        tag.textContent = "REPLACE ▶";
        btn.append(meta, tag);
        btn.addEventListener("click", () => {
          if (quitting) return;
          audio.sfx.play("pop");
          scheduleQuit(i as 0 | 1 | 2, 160);
        });
        slotsWrap.appendChild(btn);
      });
      confirm.appendChild(slotsWrap);

      const btns = document.createElement("div");
      btns.className = "ssp-pause-confirm__btns";
      const noBtn = ui.button({
        label: "NO, STAY",
        kind: "gold",
        size: "sm",
        sound: "pop",
        ariaLabel: "Cancel quit",
        onClick: () => {
          audio.sfx.play("ui.back");
          showMenu();
        },
      });
      const skipBtn = ui.button({
        label: "QUIT WITHOUT SAVING",
        kind: "danger",
        size: "sm",
        sound: "pop",
        ariaLabel: "Quit without saving",
        onClick: () => {
          if (quitting) return;
          audio.sfx.play("fanfare.lose");
          scheduleQuit(null, 180);
        },
      });
      btns.append(noBtn.el, skipBtn.el);
      confirm.appendChild(btns);
      panel.appendChild(confirm);
      return;
    }

    const msg = document.createElement("p");
    msg.style.margin = "0 0 14px";
    msg.textContent = canSave
      ? `Quit to title? Your party will auto-save to Slot ${(autoSlot ?? 0) + 1} so you can resume anytime!`
      : "Quit this online match? All progress is lost.";
    confirm.appendChild(msg);

    const btns = document.createElement("div");
    btns.className = "ssp-pause-confirm__btns";

    const noBtn = ui.button({
      label: "NO, STAY",
      kind: "gold",
      size: "md",
      sound: "pop",
      ariaLabel: "Cancel quit",
      onClick: () => {
        audio.sfx.play("ui.back");
        showMenu();
      },
    });
    noBtn.el.style.width = "130px";

    const yesBtn = ui.button({
      label: canSave ? "SAVE & QUIT" : "YES, QUIT",
      kind: "danger",
      size: "md",
      sound: "pop",
      ariaLabel: canSave ? "Save and quit to title" : "Confirm quit to title",
      onClick: () => {
        if (quitting) return;
        audio.sfx.play(canSave ? "pop" : "fanfare.lose");
        scheduleQuit(canSave ? autoSlot : null, 180);
      },
    });
    yesBtn.el.style.width = "148px";

    btns.append(noBtn.el, yesBtn.el);
    confirm.appendChild(btns);
    panel.appendChild(confirm);
  };

  const showView = (v: PauseView): void => {
    switch (v) {
      case "menu":
        showMenu();
        break;
      case "settings":
        showSettings();
        break;
      case "rules":
        showRules();
        break;
      case "quit":
        showQuit();
        break;
    }
  };

  /* ---- slider row helper (mirrors the title screen's slider) ---- */

  function sliderRow(
    label: string,
    initial: number,
    _unused: string,
    apply: (v: number) => void
  ): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "ssp-pause-slider-row";

    const labelRow = document.createElement("div");
    const lab = document.createElement("span");
    lab.textContent = label;
    const pct = document.createElement("span");
    pct.className = "ssp-pause-pct";
    pct.textContent = `${Math.round(initial * 100)}%`;
    labelRow.append(lab, pct);

    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "1";
    input.step = "0.01";
    input.value = String(initial);
    const cls = label.includes("MUSIC") ? "ssp-pause-slider ssp-pause-slider--music" : "ssp-pause-slider";
    input.className = cls;
    input.setAttribute("aria-label", label);
    input.addEventListener("input", () => {
      const v = Number(input.value);
      pct.textContent = `${Math.round(v * 100)}%`;
      apply(v);
    });

    row.append(labelRow, input);
    return row;
  }

  /* ---- lifecycle ---- */

  showMenu();

  return {
    el: scrim,
    open() {
      if (open) return;
      open = true;
      cancelPendingQuit();
      // Re-render the menu so the staggered pop-in replays every open.
      showMenu();
      void scrim.offsetHeight;
      scrim.classList.add("ssp-pause-overlay--open");
    },
    close() {
      cancelPendingQuit();
      if (!open) return;
      open = false;
      scrim.classList.remove("ssp-pause-overlay--open");
    },
    isOpen() {
      return open;
    },
    destroy() {
      cancelPendingQuit();
      // Remove scrim + panel from the DOM and detach their listeners. The
      // scrim node clones cleanly because the handler closures only touch
      // local state — no external subscriptions to unregister.
      scrim.remove();
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Pause button helper                                                */
/* ------------------------------------------------------------------ */

export interface PauseButtonHandle {
  el: HTMLButtonElement;
  destroy(): void;
}

/**
 * A small, round, MP7-style pause button. The board screen pins it to a
 * top corner. onClick fires onOpen (so the board screen can freeze + open).
 */
export function makePauseButton(onOpen: () => void): PauseButtonHandle {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "ssp-pause-fab";
  el.textContent = "⏸";
  el.setAttribute("aria-label", "Pause");
  el.addEventListener("click", () => {
    audio.sfx.play("ui.click");
    onOpen();
  });
  return {
    el,
    destroy() {
      el.remove();
    },
  };
}
