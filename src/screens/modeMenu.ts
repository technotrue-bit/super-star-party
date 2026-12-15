/**
 * SUPER STAR PARTY — mode menu ('mode'). Title PLAY lands here.
 *
 * Two big picture cards: PARTY (the full board game) and MINIGAMES (free
 * play). Both go on to character select; PARTY then picks a board and lines
 * the heroes up in front of it, MINIGAMES opens the minigame menu. BACK
 * returns to the title. Arrows move, Enter picks, Escape goes back.
 */
import { palette } from "@ssp/shared/palette";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { setFreeplay } from "../game/freeplay";
import { setPartySetup } from "../game/partySetup";
import { screens, type Screen } from "./screenManager";
import {
  deletePartySave,
  hasAnyPartySave,
  listPartySaves,
  loadAndRestorePartySave,
  setActiveSaveSlot,
  type PartySaveSlot,
} from "../game/partySave";
import { setOnlineMatch } from "../net/mode";
import { resetActiveToybox } from "../game/toybox";
import type { PopupHandle } from "../ui/popup";

const STYLE_ID = "ssp-mode-styles";

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-mode{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;
      overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;box-sizing:border-box;
      padding:calc(12px + env(safe-area-inset-top,0px)) calc(16px + env(safe-area-inset-right,0px))
        calc(20px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));
      background:
        radial-gradient(circle at 20% 15%, rgba(255,210,63,.22) 0 9%, transparent 10%),
        radial-gradient(circle at 85% 80%, rgba(63,214,255,.20) 0 12%, transparent 13%),
        radial-gradient(circle at 50% 0%, ${palette.berry} 0%, ${palette.ink} 72%);
      font-family:Fredoka,'Comic Sans MS',sans-serif;color:${palette.cream}}
    .ssp-mode__top{width:100%;max-width:820px;display:flex;align-items:center;justify-content:space-between;gap:10px}
    .ssp-mode__title{font-size:clamp(24px,6vw,40px);font-weight:700;letter-spacing:1px;text-align:center;
      text-shadow:3px 3px 0 ${palette.ink},-2px -2px 0 ${palette.ink},2px -2px 0 ${palette.ink},-2px 2px 0 ${palette.ink}}
    .ssp-mode__cards{flex:1 0 auto;width:100%;max-width:920px;display:grid;grid-template-columns:1fr;align-content:center;
      gap:clamp(12px,2.4vh,20px);padding:clamp(10px,2.4vh,22px) 0}
    @media (orientation:landscape){.ssp-mode__cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
    .ssp-mode-card{font-family:inherit;min-height:clamp(132px,26vh,230px);position:relative;overflow:hidden;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:16px 16px;
      border:5px solid ${palette.ink};border-radius:26px;box-shadow:0 8px 0 ${palette.ink};cursor:pointer;
      color:${palette.ink};text-align:center;touch-action:manipulation;
      transition:transform .14s cubic-bezier(.34,1.56,.64,1),box-shadow .14s ease-out}
    .ssp-mode-card--party{background:linear-gradient(160deg,${palette.sun} 0%,${palette.sunDeep} 100%)}
    .ssp-mode-card--games{background:linear-gradient(160deg,${palette.bubble} 0%,${palette.bubbleDeep} 100%)}
    .ssp-mode-card--toybox{background:linear-gradient(160deg,${palette.mint} 0%,${palette.mintDeep} 100%)}
    .ssp-mode-card--club{background:linear-gradient(160deg,${palette.candy} 0%,${palette.candyDeep} 100%)}
    .ssp-mode-card:hover{transform:scale(1.03)}
    .ssp-mode-card:active{transform:scale(.97) translateY(4px);box-shadow:0 3px 0 ${palette.ink}}
    .ssp-mode-card.is-sel{transform:scale(1.04);box-shadow:0 8px 0 ${palette.ink},0 0 0 5px ${palette.cream},0 0 28px rgba(255,210,63,.7)}
    .ssp-mode-card__icon{font-size:clamp(36px,7.5vw,60px);line-height:1;filter:drop-shadow(3px 4px 0 rgba(43,29,78,.55));
      animation:sspModeBob 2.2s ease-in-out infinite}
    .ssp-mode-card--games .ssp-mode-card__icon{animation-delay:-0.55s}
    .ssp-mode-card--toybox .ssp-mode-card__icon{animation-delay:-1.1s}
    .ssp-mode-card--club .ssp-mode-card__icon{animation-delay:-1.65s}
    .ssp-mode-card__name{font-size:clamp(22px,4.8vw,34px);font-weight:700;letter-spacing:1.5px;color:${palette.cream};
      text-shadow:3px 3px 0 ${palette.ink},-2px -2px 0 ${palette.ink},2px -2px 0 ${palette.ink},-2px 2px 0 ${palette.ink}}
    .ssp-mode-card__blurb{font-size:clamp(13px,2.4vw,15px);font-weight:600;max-width:30ch;line-height:1.25}
    .ssp-mode-card::before{content:"";position:absolute;inset:-40%;pointer-events:none;
      background:repeating-conic-gradient(from 0deg, rgba(255,255,255,.16) 0 10deg, transparent 10deg 20deg);
      animation:sspModeSpin 26s linear infinite}
    .ssp-mode-card > *{position:relative}
    @keyframes sspModeBob{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-8px) rotate(4deg)}}
    @keyframes sspModeSpin{to{transform:rotate(360deg)}}
    @media (prefers-reduced-motion:reduce){.ssp-mode-card__icon,.ssp-mode-card::before{animation:none}}
    .ssp-resume-list{display:flex;flex-direction:column;gap:10px;width:100%;max-width:100%;box-sizing:border-box;max-height:56vh;overflow-y:auto;text-align:left;padding:2px 0}
    .ssp-resume-slot{display:flex;flex-direction:column;gap:8px;width:100%;box-sizing:border-box;background:${palette.white};border:3px solid ${palette.ink};
      border-radius:16px;padding:10px;box-shadow:0 4px 0 ${palette.ink}}
    .ssp-resume-slot--empty{opacity:.65;align-items:center;justify-content:center;padding:10px;font-weight:700;color:${palette.inkSoft}}
    .ssp-resume-top{display:flex;gap:10px;align-items:center;width:100%;min-width:0}
    .ssp-resume-thumb{width:84px;height:52px;flex:none;border-radius:10px;border:2.5px solid ${palette.ink};
      object-fit:cover;background:linear-gradient(135deg,${palette.bubble} 0%,${palette.candy} 100%);
      display:flex;align-items:center;justify-content:center;font-size:24px;overflow:hidden}
    .ssp-resume-info{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:2px}
    .ssp-resume-board{font-weight:700;font-size:15px;color:${palette.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ssp-resume-turn{font-weight:700;font-size:12px;color:${palette.candyDeep}}
    .ssp-resume-scores{font-size:11px;font-weight:600;color:${palette.inkSoft};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ssp-resume-actions{display:flex;gap:8px;width:100%}
    .ssp-resume-actions > button{flex:1 1 0;min-width:0}
  `;
  document.head.appendChild(s);
}

interface ModeState {
  _root?: HTMLElement;
  _back?: ReturnType<typeof ui.button>;
  _lab?: ReturnType<typeof ui.button>;
  _cards?: HTMLButtonElement[];
  _sel?: number;
  _onKey?: (e: KeyboardEvent) => void;
  _resumePopup?: PopupHandle;
  _highlight(): void;
  _pick(mode: "party" | "minigames" | "toybox" | "club"): void;
  _openPartyResume(): void;
}

/** Remembered for the session, so BACK from character select lands on the card you chose. */
let lastMode = 0;

function card(kind: "party" | "games" | "toybox" | "club", icon: string, name: string, blurb: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `ssp-mode-card ssp-mode-card--${kind}`;
  b.dataset.sspMode = kind === "games" ? "minigames" : kind;
  const i = document.createElement("div");
  i.className = "ssp-mode-card__icon";
  i.textContent = icon;
  i.setAttribute("aria-hidden", "true");
  const n = document.createElement("div");
  n.className = "ssp-mode-card__name";
  n.textContent = name;
  const t = document.createElement("div");
  t.className = "ssp-mode-card__blurb";
  t.textContent = blurb;
  b.append(i, n, t);
  b.setAttribute("aria-label", `${name}: ${blurb}`);
  return b;
}

const modeImpl: ModeState & Screen = {
  id: "mode",
  // An opaque page over the whole canvas: the 3D scene is not drawn under it.
  coversCanvas: true,

  enter() {
    injectStyles();
    ui.clearScreen();
    // Nothing is chosen until a card is tapped.
    setFreeplay(false);
    setPartySetup(null);

    const root = document.createElement("div");
    root.className = "ssp-mode";
    root.dataset.sspScreen = "mode";

    const top = document.createElement("div");
    top.className = "ssp-mode__top";
    const back = ui.button({
      label: "◀ BACK",
      kind: "ghost",
      size: "sm",
      sound: "ui.back",
      onClick: () => screens.goto("title"),
      ariaLabel: "Back to the title",
    });
    const title = document.createElement("div");
    title.className = "ssp-mode__title";
    title.textContent = "HOW DO YOU WANT TO PLAY?";
    const labBtn = ui.button({
      label: "GRAPHICS LAB",
      kind: "primary",
      size: "sm",
      sound: "pop",
      onClick: () => screens.goto("lab"),
      ariaLabel: "Open 3D Graphics & Material Lab",
    });
    top.append(back.el, title, labBtn.el);

    const cards = document.createElement("div");
    cards.className = "ssp-mode__cards";
    const party = card("party", "🎲", "PARTY", "Race around a board for stars. 10 turns, a minigame every round.");
    const games = card("games", "🎮", "MINIGAMES", "Skip the board and play any minigame you like.");
    const toybox = card("toybox", "🧰", "TOYBOX", "Build wild custom matches with presets, mutators & physics twists.");
    const club = card("club", "🏆", "PARTY CLUB", "Equip hats, hop trails & dice skins, browse stickers and saved photos.");
    const modes: Array<"party" | "minigames" | "toybox" | "club"> = ["party", "minigames", "toybox", "club"];
    const cardEls = [party, games, toybox, club];
    cardEls.forEach((el, idx) => {
      el.addEventListener("click", () => this._pick(modes[idx]));
      el.addEventListener("pointerenter", () => {
        this._sel = idx;
        this._highlight();
      });
    });
    cards.append(party, games, toybox, club);

    root.append(top, cards);
    document.body.appendChild(root);
    this._root = root;
    this._back = back;
    this._lab = labBtn;
    this._cards = cardEls;
    this._sel = Math.min(lastMode, cardEls.length - 1);
    this._highlight();

    this._onKey = (e: KeyboardEvent) => {
      if (this._resumePopup) {
        if (e.key === "Escape") {
          e.preventDefault();
          this._resumePopup.destroy();
          this._resumePopup = undefined;
        }
        return;
      }
      const total = this._cards?.length ?? 4;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        this._sel = ((this._sel ?? 0) + 1) % total;
        this._highlight();
        audio.sfx.play("pop");
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        this._sel = ((this._sel ?? 0) - 1 + total) % total;
        this._highlight();
        audio.sfx.play("pop");
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this._pick(modes[this._sel ?? 0] ?? "party");
      } else if (e.key === "Escape") {
        e.preventDefault();
        audio.sfx.play("ui.back");
        screens.goto("title");
      }
    };
    window.addEventListener("keydown", this._onKey);
  },

  _highlight() {
    this._cards?.forEach((c, i) => c.classList.toggle("is-sel", i === this._sel));
  },

  _pick(mode) {
    lastMode = mode === "party" ? 0 : mode === "minigames" ? 1 : mode === "toybox" ? 2 : 3;
    if (mode === "toybox") {
      setFreeplay(false);
      audio.sfx.play("pop");
      screens.goto("toybox");
      return;
    }
    if (mode === "club") {
      setFreeplay(false);
      audio.sfx.play("pop");
      screens.goto("club");
      return;
    }
    setFreeplay(mode === "minigames");
    if (mode === "party") {
      resetActiveToybox(true);
    }
    if (mode === "party" && hasAnyPartySave()) {
      audio.sfx.play("pop");
      this._openPartyResume();
      return;
    }
    setActiveSaveSlot(null);
    audio.sfx.play(mode === "party" ? "fanfare.win" : "pop");
    if (mode === "party") {
      ui.confettiBurst(window.innerWidth / 2, window.innerHeight * 0.4, { sound: null, count: 60 });
    }
    screens.goto("select");
  },

  _openPartyResume() {
    this._resumePopup?.destroy();
    const list = document.createElement("div");
    list.className = "ssp-resume-list";

    const renderSlots = (): void => {
      list.innerHTML = "";
      const saves = listPartySaves();
      saves.forEach((slot: PartySaveSlot | null, idx: number) => {
        const row = document.createElement("div");
        row.className = "ssp-resume-slot";
        row.dataset.saveSlot = String(idx);

        if (!slot) {
          row.classList.add("ssp-resume-slot--empty");
          row.textContent = `Slot ${idx + 1} — Empty`;
          list.appendChild(row);
          return;
        }

        const top = document.createElement("div");
        top.className = "ssp-resume-top";

        if (slot.snapshotDataUrl) {
          const img = document.createElement("img");
          img.className = "ssp-resume-thumb";
          img.src = slot.snapshotDataUrl;
          img.alt = `${slot.boardName} board snapshot`;
          top.appendChild(img);
        } else {
          const fallback = document.createElement("div");
          fallback.className = "ssp-resume-thumb";
          fallback.textContent = "🎲";
          top.appendChild(fallback);
        }

        const info = document.createElement("div");
        info.className = "ssp-resume-info";
        const board = document.createElement("div");
        board.className = "ssp-resume-board";
        board.textContent = `Slot ${idx + 1} · ${slot.boardName}`;
        const turn = document.createElement("div");
        turn.className = "ssp-resume-turn";
        turn.textContent = `Turn ${slot.turn} / ${slot.totalTurns}`;
        const scores = document.createElement("div");
        scores.className = "ssp-resume-scores";
        scores.textContent = slot.summary
          .map((p) => `${p.name}: ★${p.stars} 🪙${p.coins}`)
          .join(" · ");
        info.append(board, turn, scores);
        top.appendChild(info);

        const actions = document.createElement("div");
        actions.className = "ssp-resume-actions";
        const contBtn = ui.button({
          label: "CONTINUE",
          kind: "gold",
          size: "sm",
          ariaLabel: `Continue saved party in slot ${idx + 1}`,
          onClick: () => {
            const restored = loadAndRestorePartySave(idx as 0 | 1 | 2);
            if (!restored) return;
            setOnlineMatch(false);
            this._resumePopup?.destroy();
            this._resumePopup = undefined;
            audio.sfx.play("fanfare.win");
            screens.goto("board");
          },
        });
        const delBtn = ui.button({
          label: "DELETE",
          kind: "ghost",
          size: "sm",
          ariaLabel: `Delete saved party in slot ${idx + 1}`,
          onClick: () => {
            deletePartySave(idx as 0 | 1 | 2);
            audio.sfx.play("ui.back");
            if (!hasAnyPartySave()) {
              this._resumePopup?.destroy();
              this._resumePopup = undefined;
            } else {
              renderSlots();
            }
          },
        });
        actions.append(contBtn.el, delBtn.el);
        row.append(top, actions);
        list.appendChild(row);
      });
    };

    renderSlots();

    this._resumePopup = ui.popup({
      title: "PARTY RESUME",
      body: "Continue a saved party or start a brand-new game!",
      content: list,
      closeOnEsc: true,
      sound: null,
      buttons: [
        {
          label: "START NEW PARTY",
          kind: "primary",
          onClick: () => {
            this._resumePopup?.destroy();
            this._resumePopup = undefined;
            setActiveSaveSlot(null);
            audio.sfx.play("fanfare.win");
            ui.confettiBurst(window.innerWidth / 2, window.innerHeight * 0.4, { sound: null, count: 60 });
            screens.goto("select");
          },
        },
        {
          label: "BACK",
          kind: "ghost",
          onClick: () => {
            this._resumePopup?.destroy();
            this._resumePopup = undefined;
          },
        },
      ],
    });
  },

  exit() {
    this._resumePopup?.destroy();
    this._resumePopup = undefined;
    if (this._onKey) window.removeEventListener("keydown", this._onKey);
    this._onKey = undefined;
    this._back?.destroy();
    this._back = undefined;
    this._lab?.destroy();
    this._lab = undefined;
    this._root?.remove();
    this._root = undefined;
    this._cards = undefined;
    ui.clearScreen();
  },

  update() {},
  render() {},
};

export const modeMenuScreen: Screen = modeImpl;
