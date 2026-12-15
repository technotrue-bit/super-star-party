/**
 * SUPER STAR PARTY — player avatar.
 * A cute 48px DOM avatar: colored circle with the hero's face, subtle
 * top-light gradient, ink ring and a little shine. The face is a ready-made
 * picture in public/portraits/<key>.png, rendered from the real 3D model by
 * tools/capture-hero-portraits.mjs (characters/portrait.ts), so a phone never
 * stops to draw and read back a portrait while a menu opens. An unknown kind
 * shows the character's initial instead.
 * kind -> character color map; unknown kinds fall back deterministically.
 */
import { palette } from "@ssp/shared/palette";
import { injectStyles } from "./styles";

const KIND_COLORS: Record<string, string> = {
  pip: palette.heroPip,
  bounce: palette.heroBounce,
  glimmer: palette.heroGlimmer,
  tusk: palette.heroTusk,
  mallow: palette.heroMallow,
  rumble: palette.heroRumble,
  jack: palette.heroJack,
  wisp: palette.heroWisp,
  rattle: palette.heroRattle,
  pops: palette.heroPops,
};

const FALLBACKS = [
  palette.heroPip,
  palette.heroBounce,
  palette.heroGlimmer,
  palette.heroTusk,
  palette.candy,
  palette.mint,
  palette.bubble,
  palette.berry,
];

/** Where `key`'s ready-made face picture is served. */
export function heroPortraitUrl(key: string): string {
  return `${import.meta.env.BASE_URL}portraits/${key}.png`;
}

/**
 * Fetch every hero's face picture ahead of time (idle, after the first
 * screen), so an avatar shows its face the moment its menu opens.
 */
export function preloadHeroPortraits(): void {
  if (typeof Image === "undefined") return;
  for (const key of Object.keys(KIND_COLORS)) {
    const img = new Image();
    img.decoding = "async";
    img.src = heroPortraitUrl(key);
  }
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function playerAvatar(kind: string, color?: string): HTMLDivElement {
  injectStyles();
  const el = document.createElement("div");
  el.className = "ssp-avatar";
  el.setAttribute("aria-hidden", "true");

  const key = kind.trim().toLowerCase();
  const c =
    color ??
    KIND_COLORS[key] ??
    FALLBACKS[hashStr(key || "?") % FALLBACKS.length];

  const glow =
    `radial-gradient(circle at 32% 28%, rgba(255,255,255,.5) 0%, rgba(255,255,255,0) 45%), ` +
    `linear-gradient(180deg, ${c} 0%, ${c} 100%)`;
  const face = KIND_COLORS[key] ? heroPortraitUrl(key) : null;
  if (face) {
    // The hero's face on top of their color.
    el.classList.add("ssp-avatar--face");
    el.style.background = `url("${face}") center / 100% 100% no-repeat, ${glow}`;
    el.dataset.sspFace = key;
  } else {
    el.style.background = glow;
    el.textContent = (kind.trim()[0] ?? "?").toUpperCase();
  }
  return el;
}
