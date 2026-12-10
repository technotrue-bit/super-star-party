/**
 * SUPER STAR PARTY — Grand Prize Balloon distance hint.
 * Pill under the corner cards: how many spaces to the balloon.
 * During a local player's pre-roll beat, tapping the pill smoothly glides the
 * camera over to peek at the next Star and back. Display only.
 */
import { palette } from "@ssp/shared/palette";

const STYLE_ID = "ssp-prize-hint-style";
const PRIZE = "Grand Prize Balloon";

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
.ssp-prize-hint { position:fixed; top:calc(env(safe-area-inset-top, 0px) + 84px); left:50%; transform:translateX(-50%);
  max-width:calc(100vw - 148px); box-sizing:border-box; z-index:60; pointer-events:none;
  display:flex; align-items:center; gap:6px; padding:4px 12px; border-radius:999px;
  background:${palette.ink}d9; border:2px solid ${palette.cream}; color:${palette.cream};
  font:700 13px/1.2 Fredoka, 'Comic Sans MS', sans-serif; text-align:center; text-wrap:balance;
  transition:transform .16s cubic-bezier(.22,1,.36,1), border-color .16s ease, box-shadow .16s ease; }
.ssp-prize-hint--peek { pointer-events:auto; cursor:pointer; }
.ssp-prize-hint--peek:hover { transform:translateX(-50%) scale(1.04); border-color:${palette.sun}; box-shadow:0 3px 12px rgba(255,210,63,0.32); }
.ssp-prize-hint--peek:active { transform:translateX(-50%) scale(0.97); }
.ssp-prize-hint--peeking { border-color:${palette.sun}; box-shadow:0 0 0 2px rgba(255,210,63,0.35); }
.ssp-prize-hint[hidden] { display:none; }
.ssp-prize-hint__text { overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
.ssp-prize-hint__peek { flex:none; font-size:11px; color:${palette.sun}; opacity:0.92; white-space:nowrap; }
.ssp-prize-hint__peek[hidden] { display:none; }
/* The LAST 5 marquee sits at y 122: keep the hint to one line above it. */
body:has(.ssp-last5) .ssp-prize-hint { font-size:12px; padding-top:3px; padding-bottom:3px; }
body:has(.ssp-last5) .ssp-prize-hint__text { display:block; white-space:nowrap; text-overflow:ellipsis; }
body:has(.ssp-shop) .ssp-prize-hint { visibility:hidden !important; }
.ssp-prize-hint__note { flex:none; padding:1px 7px; border-radius:999px; background:${palette.cream}; color:${palette.ink};
  font-size:11px; white-space:nowrap; }
.ssp-prize-hint__note[hidden] { display:none; }
`;
  document.head.appendChild(s);
}

export interface PrizeHint {
  update(dist: number | null): void;
  /** Toggle whether tapping the pill peeks at the next Star. */
  setPeekable(canPeek: boolean, peeking?: boolean): void;
  /** A small badge after the text (the Cruise Ship's Sea Report); null hides it. */
  setNote(note: string | null): void;
  text(): string | null;
  rect(): DOMRect | null;
  destroy(): void;
}

function words(dist: number): string {
  if (dist === 0) return `On the ${PRIZE}!`;
  return `${dist} ${dist === 1 ? "space" : "spaces"} to the ${PRIZE}`;
}

export function createPrizeHint(opts?: { onPeek?: () => void }): PrizeHint {
  injectStyle();
  const el = document.createElement("div");
  el.className = "ssp-prize-hint";
  el.setAttribute("role", "status");
  el.hidden = true;
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "\u{1F388}";
  const label = document.createElement("span");
  label.className = "ssp-prize-hint__text";
  const peekTag = document.createElement("span");
  peekTag.className = "ssp-prize-hint__peek";
  peekTag.textContent = "· Look";
  peekTag.hidden = true;
  const note = document.createElement("span");
  note.className = "ssp-prize-hint__note";
  note.hidden = true;
  el.append(icon, label, peekTag, note);
  document.body.appendChild(el);
  let shown: string | null = null;
  let peekable = false;

  const onClick = (): void => {
    if (!peekable) return;
    opts?.onPeek?.();
  };
  el.addEventListener("click", onClick);

  return {
    update(dist) {
      const next = dist === null ? null : words(dist);
      if (next === shown) return;
      shown = next;
      el.hidden = next === null;
      if (next !== null) label.textContent = next;
    },
    setPeekable(canPeek, peeking = false) {
      const allow = canPeek && Boolean(opts?.onPeek);
      peekable = allow;
      el.classList.toggle("ssp-prize-hint--peek", allow);
      el.classList.toggle("ssp-prize-hint--peeking", allow && peeking);
      peekTag.hidden = !allow;
      peekTag.textContent = peeking ? "· Back" : "· Look";
      if (allow) el.title = peeking ? "Return camera to player" : "Glide camera to peek at the next Star";
      else el.removeAttribute("title");
    },
    setNote(text) {
      note.hidden = text === null;
      note.textContent = text ?? "";
    },
    text() {
      return shown;
    },
    rect() {
      return shown === null ? null : el.getBoundingClientRect();
    },
    destroy() {
      el.removeEventListener("click", onClick);
      el.remove();
    },
  };
}
