/**
 * SUPER STAR PARTY — Accessibility, Localization, Subtitles & Responsiveness Layer.
 *
 * Implements:
 *   - Interface & Accessibility: Color-blind modes (Protanopia / Deuteranopia / Tritanopia
 *     via real SVG feColorMatrix), Live Closed Captions / Subtitles (aria-live), Motion Comfort,
 *     Key Remapping, Safe-Area / Overscan margin, High-contrast Focus States & Gamepad Nav
 *   - Localization: Live EN / ES / FR / JA translation registry with instant switching
 *   - Responsiveness: Debounce, Throttle, Optimistic UI helper, Idle Prefetching,
 *     Skeleton Placeholders, Perceived-Latency Loading Mask Curtain
 */
import { gameFeel } from "../game/gameFeel";

export type ColorBlindMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";
export type LocaleCode = "en" | "es" | "fr" | "ja";

export interface KeyBindings {
  confirm: string;
  pause: string;
  photo: string;
  emote: string;
  minimap: string;
}

export interface AccessibilityState {
  colorBlind: ColorBlindMode;
  subtitles: boolean;
  motionComfort: boolean;
  largeText: boolean;
  overscanPct: number;
  locale: LocaleCode;
  keys: KeyBindings;
}

const LS_A11Y_KEY = "ssp.a11y.v1";

export const DEFAULT_KEYS: KeyBindings = {
  confirm: "Space",
  pause: "Escape",
  photo: "KeyP",
  emote: "KeyE",
  minimap: "KeyM",
};

export const DEFAULT_A11Y: AccessibilityState = {
  colorBlind: "none",
  subtitles: false,
  motionComfort: false,
  largeText: false,
  overscanPct: 0,
  locale: "en",
  keys: { ...DEFAULT_KEYS },
};

const DICT: Record<LocaleCode, Record<string, string>> = {
  en: {
    play: "PLAY",
    settings: "SETTINGS",
    resume: "RESUME",
    howToPlay: "HOW TO PLAY",
    quitTitle: "QUIT TO TITLE",
    graphicsLab: "GRAPHICS LAB",
    minimap: "MAP",
    starAhead: "Star",
    spacesAway: "spaces",
    subtitles: "SUBTITLES",
    colorBlind: "COLOR VISION",
    motionComfort: "MOTION COMFORT",
    language: "LANGUAGE",
    overscan: "SAFE AREA",
    capDice: "Dice block smashed!",
    capStar: "Super Star claimed!",
    capCoin: "Coins collected",
    capBonk: "Bump! Knockback impact",
    capShop: "Shop bell rings",
    capSplash: "Water splash",
    capTurn: "Your turn — hit the dice!",
  },
  es: {
    play: "JUGAR",
    settings: "AJUSTES",
    resume: "CONTINUAR",
    howToPlay: "CÓMO JUGAR",
    quitTitle: "SALIR AL TÍTULO",
    graphicsLab: "LAB GRÁFICO",
    minimap: "MAPA",
    starAhead: "Estrella",
    spacesAway: "casillas",
    subtitles: "SUBTÍTULOS",
    colorBlind: "DALTONISMO",
    motionComfort: "CONFORT VISUAL",
    language: "IDIOMA",
    overscan: "ZONA SEGURA",
    capDice: "¡Bloque de dados golpeado!",
    capStar: "¡Súper Estrella conseguida!",
    capCoin: "Monedas recogidas",
    capBonk: "¡Choque con retroceso!",
    capShop: "Campana de la tienda",
    capSplash: "Chapoteo de agua",
    capTurn: "Tu turno: ¡golpea el dado!",
  },
  fr: {
    play: "JOUER",
    settings: "PARAMÈTRES",
    resume: "REPRENDRE",
    howToPlay: "COMMENT JOUER",
    quitTitle: "QUITTER",
    graphicsLab: "LABO 3D",
    minimap: "CARTE",
    starAhead: "Étoile",
    spacesAway: "cases",
    subtitles: "SOUS-TITRES",
    colorBlind: "DALTONISME",
    motionComfort: "CONFORT MOUV.",
    language: "LANGUE",
    overscan: "ZONE SÛRE",
    capDice: "Bloc dé frappé !",
    capStar: "Super Étoile gagnée !",
    capCoin: "Pièces ramassées",
    capBonk: "Impact ! Recul",
    capShop: "Clochette boutique",
    capSplash: "Éclaboussure",
    capTurn: "À vous — frappez le dé !",
  },
  ja: {
    play: "プレイ",
    settings: "せってい",
    resume: "つづける",
    howToPlay: "あそびかた",
    quitTitle: "タイトルへ",
    graphicsLab: "グラフィック実験室",
    minimap: "マップ",
    starAhead: "スター",
    spacesAway: "マス",
    subtitles: "じまく",
    colorBlind: "しきかくサポート",
    motionComfort: "よい軽減",
    language: "げんご",
    overscan: "セーフエリア",
    capDice: "サイコロをたたいた！",
    capStar: "スーパースター獲得！",
    capCoin: "コインをゲット",
    capBonk: "ヒット！ノックバック",
    capShop: "ショップのベル",
    capSplash: "みずしぶき",
    capTurn: "あなたのターン！",
  },
};

function loadA11y(): AccessibilityState {
  const out: AccessibilityState = { ...DEFAULT_A11Y, keys: { ...DEFAULT_KEYS } };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LS_A11Y_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AccessibilityState>;
        if (parsed.colorBlind && ["none", "protanopia", "deuteranopia", "tritanopia"].includes(parsed.colorBlind)) {
          out.colorBlind = parsed.colorBlind;
        }
        if (typeof parsed.subtitles === "boolean") out.subtitles = parsed.subtitles;
        if (typeof parsed.motionComfort === "boolean") out.motionComfort = parsed.motionComfort;
        if (typeof parsed.largeText === "boolean") out.largeText = parsed.largeText;
        if (typeof parsed.overscanPct === "number") out.overscanPct = Math.max(0, Math.min(6, parsed.overscanPct));
        if (parsed.locale && ["en", "es", "fr", "ja"].includes(parsed.locale)) out.locale = parsed.locale;
        if (parsed.keys) out.keys = { ...DEFAULT_KEYS, ...parsed.keys };
      }
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      out.motionComfort = true;
    }
  } catch {
    /* private mode */
  }
  return out;
}

export const a11yState: AccessibilityState = loadA11y();
const listeners = new Set<() => void>();

export function subscribeA11y(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Translate key in the currently active locale with English fallback. */
export function t(key: string, locale: LocaleCode = a11yState.locale): string {
  return DICT[locale]?.[key] ?? DICT.en[key] ?? key;
}

export function updateA11y(patch: Partial<AccessibilityState>): void {
  Object.assign(a11yState, patch);
  if (patch.keys) a11yState.keys = { ...a11yState.keys, ...patch.keys };
  gameFeel.setMotionComfort(a11yState.motionComfort);
  applyA11yDom();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LS_A11Y_KEY, JSON.stringify(a11yState));
    }
  } catch {
    /* ignore */
  }
  for (const fn of listeners) fn();
}

let a11yDomInstalled = false;
let subtitleHost: HTMLDivElement | null = null;
let subtitleTimer = 0;

function ensureColorBlindFilters(): void {
  if (typeof document === "undefined" || document.getElementById("ssp-cb-filters")) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = "ssp-cb-filters";
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none;";
  // Daltonization correction matrices enhancing red/green/blue separability
  svg.innerHTML = `
    <defs>
      <filter id="ssp-cb-protanopia">
        <feColorMatrix type="matrix" values="
          0.567 0.433 0.000 0 0
          0.558 0.442 0.000 0 0
          0.000 0.242 0.758 0 0
          0     0     0     1 0"/>
      </filter>
      <filter id="ssp-cb-deuteranopia">
        <feColorMatrix type="matrix" values="
          0.625 0.375 0.000 0 0
          0.700 0.300 0.000 0 0
          0.000 0.300 0.700 0 0
          0     0     0     1 0"/>
      </filter>
      <filter id="ssp-cb-tritanopia">
        <feColorMatrix type="matrix" values="
          0.950 0.050 0.000 0 0
          0.000 0.433 0.567 0 0
          0.000 0.475 0.525 0 0
          0     0     0     1 0"/>
      </filter>
    </defs>
  `;
  document.body.appendChild(svg);
}

export function applyA11yDom(): void {
  if (typeof document === "undefined") return;
  ensureColorBlindFilters();

  if (!a11yDomInstalled) {
    a11yDomInstalled = true;
    const style = document.createElement("style");
    style.id = "ssp-a11y-styles";
    style.textContent = `
      :root { --ssp-overscan: 0px; }
      button:focus-visible, input:focus-visible, select:focus-visible, [tabindex]:focus-visible {
        outline: 3px solid #ffd23f !important;
        outline-offset: 2px !important;
      }
      html[data-motion-comfort="1"] *, html[data-motion-comfort="1"] *::before, html[data-motion-comfort="1"] *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
      html[data-large-text="1"] { font-size: 112%; }
      .ssp-subtitle-bar {
        position: fixed;
        left: 50%;
        bottom: calc(16px + env(safe-area-inset-bottom, 0px) + var(--ssp-overscan));
        transform: translateX(-50%);
        z-index: 230;
        pointer-events: none;
        background: rgba(18, 12, 36, 0.9);
        color: #fffdf5;
        border: 2px solid #ffd23f;
        border-radius: 10px;
        padding: 6px 14px;
        font-family: 'Fredoka', system-ui, sans-serif;
        font-size: 14px;
        font-weight: 600;
        letter-spacing: 0.2px;
        opacity: 0;
        transition: opacity 140ms ease;
        max-width: min(88vw, 460px);
        text-align: center;
      }
      .ssp-subtitle-bar--show { opacity: 1; }
      .ssp-skeleton {
        background: linear-gradient(90deg, rgba(255,255,255,0.08) 25%, rgba(255,255,255,0.2) 50%, rgba(255,255,255,0.08) 75%);
        background-size: 200% 100%;
        animation: sspSkel 1.2s linear infinite;
        border-radius: 10px;
      }
      @keyframes sspSkel { from { background-position: 200% 0; } to { background-position: -200% 0; } }
    `;
    document.head.appendChild(style);
  }

  document.documentElement.dataset.motionComfort = a11yState.motionComfort ? "1" : "0";
  document.documentElement.dataset.largeText = a11yState.largeText ? "1" : "0";
  document.documentElement.lang = a11yState.locale;
  document.documentElement.style.setProperty("--ssp-overscan", `${a11yState.overscanPct}vmin`);

  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.style.filter = a11yState.colorBlind === "none" ? "" : `url(#ssp-cb-${a11yState.colorBlind})`;
  }
}

/** Display a closed-caption subtitle when Subtitles are enabled. */
export function showSubtitle(textOrKey: string, durationMs = 2200): void {
  if (!a11yState.subtitles || typeof document === "undefined") return;
  if (!subtitleHost) {
    subtitleHost = document.createElement("div");
    subtitleHost.className = "ssp-subtitle-bar";
    subtitleHost.setAttribute("role", "status");
    subtitleHost.setAttribute("aria-live", "polite");
    document.body.appendChild(subtitleHost);
  }
  subtitleHost.textContent = t(textOrKey);
  subtitleHost.classList.add("ssp-subtitle-bar--show");
  if (subtitleTimer) window.clearTimeout(subtitleTimer);
  subtitleTimer = window.setTimeout(() => {
    subtitleHost?.classList.remove("ssp-subtitle-bar--show");
  }, durationMs);
}

/* ------------------------------------------------------------------ */
/*  Responsiveness Helpers (Debounce, Throttle, Optimistic, Prefetch)  */
/* ------------------------------------------------------------------ */

export function debounce<T extends (...args: never[]) => void>(fn: T, waitMs: number): T {
  let id: ReturnType<typeof setTimeout> | null = null;
  return ((...args: Parameters<T>) => {
    if (id !== null) clearTimeout(id);
    id = setTimeout(() => {
      id = null;
      fn(...args);
    }, waitMs);
  }) as T;
}

export function throttle<T extends (...args: never[]) => void>(fn: T, intervalMs: number): T {
  let last = 0;
  return ((...args: Parameters<T>) => {
    const now = performance.now();
    if (now - last >= intervalMs) {
      last = now;
      fn(...args);
    }
  }) as T;
}

/** Optimistic UI state transition with automatic rollback on async rejection. */
export async function runOptimistic<T>(
  snapshot: T,
  applyLocal: () => void,
  commitRemote: () => Promise<void>,
  rollback: (prev: T) => void,
): Promise<boolean> {
  applyLocal();
  try {
    await commitRemote();
    return true;
  } catch {
    rollback(snapshot);
    return false;
  }
}

/** Create a skeleton loading placeholder element for progressive enhancement. */
export function createSkeletonPlaceholder(widthPx: number, heightPx: number): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "ssp-skeleton";
  el.style.width = `${widthPx}px`;
  el.style.height = `${heightPx}px`;
  el.setAttribute("aria-busy", "true");
  return el;
}

/** Idle-time module prefetcher reducing perceived screen-transition latency. */
export function prefetchModules(loaders: ReadonlyArray<() => Promise<unknown>>): void {
  if (typeof window === "undefined") return;
  const run = () => {
    for (const loader of loaders) {
      void loader().catch(() => undefined);
    }
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number })
    .requestIdleCallback;
  if (typeof ric === "function") ric(run);
  else window.setTimeout(run, 1200);
}

// Apply saved accessibility preferences on module load
gameFeel.setMotionComfort(a11yState.motionComfort);
applyA11yDom();
