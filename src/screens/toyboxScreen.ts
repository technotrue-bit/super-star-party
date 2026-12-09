/**
 * SUPER STAR PARTY — Sandbox Toybox Screen ('toybox').
 *
 * Lets players pick curated chaos presets or dial in custom match mutators
 * (Starting Coins, Star Price, Turns, Dice Style, Comeback Mode, Time of Day,
 * Bonus Items Every Turn, Trap Frenzy, Low-Gravity Hops) and jump right in.
 */
import { palette } from "@ssp/shared/palette";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { screens, type Screen } from "./screenManager";
import { setFreeplay } from "../game/freeplay";
import { setActiveSaveSlot } from "../game/partySave";
import { setPartySetup } from "../game/partySetup";
import {
  TOYBOX_PRESETS,
  readStoredToybox,
  setActiveToybox,
  writeStoredToybox,
  type ComebackMode,
  type TimeOfDayLock,
  type ToyboxConfig,
  type ToyboxDiceRule,
} from "../game/toybox";

const STYLE_ID = "ssp-toybox-styles";
function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-toy{position:fixed;inset:0;z-index:25;display:flex;flex-direction:column;align-items:center;
      overflow-y:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;
      padding:calc(14px + env(safe-area-inset-top,0px)) calc(18px + env(safe-area-inset-right,0px))
        calc(22px + env(safe-area-inset-bottom,0px)) calc(18px + env(safe-area-inset-left,0px));
      background:
        radial-gradient(circle at 18% 12%, rgba(255,210,63,.22) 0 10%, transparent 11%),
        radial-gradient(circle at 86% 84%, rgba(46,230,168,.18) 0 12%, transparent 13%),
        radial-gradient(circle at 50% 0%, ${palette.berry} 0%, ${palette.ink} 75%);
      font-family:Fredoka,'Comic Sans MS',sans-serif;color:${palette.cream}}
    .ssp-toy__top{width:100%;max-width:1060px;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .ssp-toy__title{font-size:clamp(22px,4.5vw,38px);font-weight:700;text-shadow:3px 3px 0 ${palette.ink};text-align:center}
    .ssp-toy__sub{font-size:14px;font-weight:600;color:rgba(255,246,229,.88);text-align:center;margin:4px 0 16px}

    .ssp-toy__wrap{width:100%;max-width:1060px;display:flex;flex-direction:column;gap:16px}
    .ssp-toy__presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
    .ssp-toy__preset{text-align:left;padding:14px 16px;border-radius:18px;border:3.5px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-family:inherit;cursor:pointer;
      box-shadow:0 5px 0 ${palette.ink};transition:transform .12s ease-out,background .12s ease-out}
    .ssp-toy__preset:hover{transform:translateY(-2px)}
    .ssp-toy__preset.is-on{background:${palette.sun}}
    .ssp-toy__preset-name{font-size:17px;font-weight:700;display:flex;align-items:center;gap:8px}
    .ssp-toy__preset-blurb{font-size:13px;font-weight:500;color:${palette.inkSoft};margin-top:4px;line-height:1.3}

    .ssp-toy__card{background:${palette.cream};color:${palette.ink};border:4px solid ${palette.ink};
      border-radius:24px;box-shadow:0 7px 0 ${palette.ink};padding:18px 20px;
      display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
    .ssp-toy__row{display:flex;flex-direction:column;gap:6px}
    .ssp-toy__lbl{font-size:14px;font-weight:700;color:${palette.ink}}
    .ssp-toy__segs{display:flex;gap:6px;flex-wrap:wrap}
    .ssp-toy__seg{flex:1 1 auto;padding:8px 10px;border-radius:11px;border:2.5px solid ${palette.ink};
      background:${palette.white};color:${palette.ink};font-family:inherit;font-size:13px;font-weight:700;
      cursor:pointer;white-space:nowrap;min-height:40px;font-variant-numeric:tabular-nums}
    .ssp-toy__seg.is-on{background:${palette.candy};color:${palette.cream}}
    .ssp-toy__seg--mint.is-on{background:${palette.mint};color:${palette.ink}}

    .ssp-toy__footer{display:flex;align-items:center;justify-content:center;gap:14px;padding:6px 0 8px}
  `;
  document.head.appendChild(s);
}

interface ToyboxScreenState {
  _root?: HTMLElement;
  _cfg: ToyboxConfig;
  _onKey?: (e: KeyboardEvent) => void;
  _render(): void;
}

const toyboxImpl: ToyboxScreenState & Screen = {
  id: "toybox",
  _cfg: readStoredToybox(),

  enter() {
    injectStyles();
    ui.clearScreen();
    this._cfg = { ...readStoredToybox(), isToyboxMatch: true };

    const root = document.createElement("div");
    root.className = "ssp-toy";
    root.dataset.sspScreen = "toybox";
    document.body.appendChild(root);
    this._root = root;
    this._render();

    this._onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        audio.sfx.play("ui.back");
        screens.goto("mode");
      }
    };
    window.addEventListener("keydown", this._onKey);
  },

  _render() {
    const root = this._root;
    if (!root) return;
    root.innerHTML = "";
    const cfg = this._cfg;

    const top = document.createElement("div");
    top.className = "ssp-toy__top";
    const back = ui.button({
      label: "◀ BACK",
      kind: "ghost",
      size: "sm",
      sound: "ui.back",
      onClick: () => screens.goto("mode"),
      ariaLabel: "Back to Mode Menu",
    });
    const title = document.createElement("div");
    title.className = "ssp-toy__title";
    title.textContent = "SANDBOX TOYBOX";
    top.append(back.el, title, document.createElement("span"));

    const sub = document.createElement("div");
    sub.className = "ssp-toy__sub";
    sub.textContent = "Pick a wild preset or remix coins, stars, dice, traps, lighting, and Comeback Mode.";

    const wrap = document.createElement("div");
    wrap.className = "ssp-toy__wrap";

    // Presets
    const presets = document.createElement("div");
    presets.className = "ssp-toy__presets";
    for (const pr of TOYBOX_PRESETS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ssp-toy__preset${cfg.presetId === pr.id ? " is-on" : ""}`;
      b.dataset.sspToyboxPreset = pr.id;
      b.innerHTML = `<div class="ssp-toy__preset-name"><span>${pr.icon}</span><span>${pr.name}</span></div><div class="ssp-toy__preset-blurb">${pr.blurb}</div>`;
      b.addEventListener("click", () => {
        this._cfg = { ...pr.config, isToyboxMatch: true };
        audio.sfx.play("pop");
        this._render();
      });
      presets.appendChild(b);
    }

    // Custom Mutator Deck
    const card = document.createElement("div");
    card.className = "ssp-toy__card";

    const addSegRow = <T,>(
      label: string,
      options: Array<{ value: T; text: string }>,
      current: T,
      onPick: (val: T) => void,
      mint = false,
    ): void => {
      const row = document.createElement("div");
      row.className = "ssp-toy__row";
      const lbl = document.createElement("div");
      lbl.className = "ssp-toy__lbl";
      lbl.textContent = label;
      const segs = document.createElement("div");
      segs.className = "ssp-toy__segs";
      for (const opt of options) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ssp-toy__seg${mint ? " ssp-toy__seg--mint" : ""}${opt.value === current ? " is-on" : ""}`;
        btn.textContent = opt.text;
        btn.addEventListener("click", () => {
          onPick(opt.value);
          this._cfg.presetId = "custom";
          audio.sfx.play("pop");
          this._render();
        });
        segs.appendChild(btn);
      }
      row.append(lbl, segs);
      card.appendChild(row);
    };

    addSegRow<10 | 25 | 50>(
      "Starting Coins",
      [
        { value: 10, text: "10" },
        { value: 25, text: "25" },
        { value: 50, text: "50" },
      ],
      cfg.startingCoins,
      (v) => (cfg.startingCoins = v),
    );

    addSegRow<5 | 10 | 20>(
      "Star Price",
      [
        { value: 5, text: "5 Coins" },
        { value: 10, text: "10 Coins" },
        { value: 20, text: "20 Coins" },
      ],
      cfg.starCost,
      (v) => (cfg.starCost = v),
    );

    addSegRow<5 | 10 | 15 | 20>(
      "Match Length",
      [
        { value: 5, text: "5 Turns" },
        { value: 10, text: "10 Turns" },
        { value: 15, text: "15 Turns" },
        { value: 20, text: "20 Turns" },
      ],
      cfg.turns,
      (v) => (cfg.turns = v),
    );

    addSegRow<ToyboxDiceRule>(
      "Dice Style",
      [
        { value: "standard-3", text: "Standard 3" },
        { value: "turbo-4", text: "Turbo 4" },
        { value: "chaos-mix", text: "Chaos Mix" },
      ],
      cfg.diceRule,
      (v) => (cfg.diceRule = v),
    );

    addSegRow<ComebackMode>(
      "Comeback Mode",
      [
        { value: "gentle", text: "Gentle" },
        { value: "off", text: "Off (Classic)" },
        { value: "wild", text: "Wild" },
      ],
      cfg.comebackMode,
      (v) => (cfg.comebackMode = v),
      true,
    );

    addSegRow<TimeOfDayLock>(
      "Time of Day",
      [
        { value: "auto", text: "Auto Cycle" },
        { value: "day", text: "Day" },
        { value: "dusk", text: "Dusk" },
        { value: "night", text: "Night" },
      ],
      cfg.timeOfDayLock,
      (v) => (cfg.timeOfDayLock = v),
    );

    addSegRow<0 | 1>(
      "Bonus Item Every Turn",
      [
        { value: 0, text: "Off" },
        { value: 1, text: "On (+1 Free Item)" },
      ],
      cfg.bonusItemsPerTurn,
      (v) => (cfg.bonusItemsPerTurn = v),
      true,
    );

    addSegRow<boolean>(
      "Trap Frenzy Shops",
      [
        { value: false, text: "Off" },
        { value: true, text: "On (2.4x Orbs)" },
      ],
      cfg.trapFrenzy,
      (v) => (cfg.trapFrenzy = v),
      true,
    );

    addSegRow<boolean>(
      "Low-Gravity Hops",
      [
        { value: false, text: "Standard" },
        { value: true, text: "Moon Bounce" },
      ],
      cfg.lowGravityHops,
      (v) => (cfg.lowGravityHops = v),
      true,
    );

    // Launch CTA
    const footer = document.createElement("div");
    footer.className = "ssp-toy__footer";
    const play = ui.button({
      label: "PLAY TOYBOX MATCH",
      kind: "gold",
      size: "lg",
      sound: "fanfare.win",
      onClick: () => {
        const finalCfg: ToyboxConfig = { ...this._cfg, isToyboxMatch: true };
        writeStoredToybox(finalCfg);
        setActiveToybox(finalCfg);
        setFreeplay(false);
        setActiveSaveSlot(null);
        setPartySetup(null);
        ui.confettiBurst(window.innerWidth / 2, window.innerHeight * 0.45, { count: 55, sound: null });
        screens.goto("select");
      },
      ariaLabel: "Launch Sandbox Toybox Match",
    });
    play.el.dataset.sspToyboxLaunch = "1";
    footer.appendChild(play.el);

    wrap.append(presets, card, footer);
    root.append(top, sub, wrap);
  },

  exit() {
    if (this._onKey) {
      window.removeEventListener("keydown", this._onKey);
      this._onKey = undefined;
    }
    this._root?.remove();
    this._root = undefined;
  },

  update() {},
  render() {},
};

export const toyboxScreen: Screen = toyboxImpl;
