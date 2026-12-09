/**
 * SUPER STAR PARTY — Quick-React Emote Wheel & Lively Rival Social Presence.
 *
 * Lets the player express reactions in real time (`E` key or corner button),
 * floats comic speech bubbles over 3D heroes on the board, and makes nearby
 * rivals react to both your emotes and major match moments (stars, hugs).
 *
 * Pure presentation layer: zero gameplay `rng.ts` draws, zero backdrop-filter.
 */
import * as THREE from "three";
import { palette } from "@ssp/shared/palette";
import { bus } from "../core/events";
import { match } from "../core/game";
import { isAutoplay } from "../core/debug";
import { audio } from "../audio/audioEngine";
import { ui } from "./kit";
import type { Character } from "@ssp/shared/characters/characterFactory";
import { recordEmoteSent } from "../game/profile";

export interface EmoteDef {
  id: string;
  icon: string;
  label: string;
  bubble: string;
  anim: "cheer" | "jump" | "squash" | "sad";
  rivalReplies: readonly string[];
}

export const EMOTE_DEFS: readonly EmoteDef[] = [
  { id: "cheer", icon: "🎉", label: "Cheer", bubble: "🎉 Woohoo!", anim: "cheer", rivalReplies: ["👏 Nice!", "✨ Let's go!"] },
  { id: "gg", icon: "🤝", label: "Good Game", bubble: "🤝 Good game!", anim: "cheer", rivalReplies: ["😄 You too!", "⭐ Fair play!"] },
  { id: "taunt", icon: "😎", label: "Watch Out", bubble: "😎 Catch me!", anim: "jump", rivalReplies: ["😤 Oh it's on!", "👀 Watch out!"] },
  { id: "gasp", icon: "😮", label: "Whoa!", bubble: "😮 Whoa!!", anim: "jump", rivalReplies: ["😱 Wild!", "🤯 No way!"] },
  { id: "heart", icon: "💖", label: "Party Love", bubble: "💖 Love this!", anim: "cheer", rivalReplies: ["💛 Best party!", "🎵 Party time!"] },
  { id: "dizzy", icon: "😵", label: "Oops!", bubble: "😵 Uh-oh!", anim: "sad", rivalReplies: ["😅 Shake it off!", "🍀 Next turn!"] },
];

const STYLE_ID = "ssp-emote-styles";
function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-emote-btn{position:fixed;right:calc(env(safe-area-inset-right,0px) + 14px);
      top:calc(env(safe-area-inset-top,0px) + 128px);z-index:76;
      width:46px;height:46px;border-radius:50%;border:3px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-size:21px;line-height:1;
      display:flex;align-items:center;justify-content:center;cursor:pointer;
      box-shadow:0 4px 0 ${palette.ink};touch-action:manipulation;
      transition:transform .14s cubic-bezier(.34,1.56,.64,1),box-shadow .14s ease-out}
    .ssp-emote-btn:hover{transform:scale(1.07)}
    .ssp-emote-btn:active{transform:translateY(2px) scale(.95);box-shadow:0 2px 0 ${palette.ink}}
    .ssp-emote-btn.is-open{background:${palette.sun}}
    .ssp-emote-btn:focus-visible{outline:3px solid ${palette.candy};outline-offset:2px}

    .ssp-emote-tray{position:fixed;right:calc(env(safe-area-inset-right,0px) + 68px);
      top:calc(env(safe-area-inset-top,0px) + 114px);z-index:88;
      display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:10px;
      background:${palette.cream};border:4px solid ${palette.ink};border-radius:20px;
      box-shadow:0 6px 0 ${palette.ink};font-family:Fredoka,sans-serif;
      opacity:0;transform:scale(.88) translateX(12px);pointer-events:none;
      transition:opacity .16s ease-out,transform .18s cubic-bezier(.34,1.56,.64,1)}
    .ssp-emote-tray.is-open{opacity:1;transform:scale(1) translateX(0);pointer-events:auto}
    .ssp-emote-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
      min-width:68px;min-height:54px;padding:6px 8px;border-radius:14px;
      border:2.5px solid ${palette.ink};background:${palette.white};color:${palette.ink};
      font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;
      box-shadow:0 3px 0 ${palette.ink};transition:transform .12s ease-out,background .12s ease-out}
    .ssp-emote-item:hover{background:${palette.sun};transform:translateY(-2px)}
    .ssp-emote-item:active{transform:translateY(1px);box-shadow:0 1px 0 ${palette.ink}}
    .ssp-emote-item__ic{font-size:21px;line-height:1}

    .ssp-emote-bubble{position:fixed;left:0;top:0;z-index:74;pointer-events:none;
      padding:6px 12px;border-radius:16px;border:3px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-family:Fredoka,sans-serif;
      font-size:14px;font-weight:700;white-space:nowrap;
      box-shadow:0 4px 0 ${palette.ink};transform:translate(-50%,-100%) scale(.75);opacity:0;
      transition:opacity .18s ease-out,transform .22s cubic-bezier(.34,1.56,.64,1)}
    .ssp-emote-bubble.is-in{opacity:1;transform:translate(-50%,-100%) scale(1)}
    .ssp-emote-bubble--rival{background:${palette.white};font-size:13px}
    .ssp-emote-bubble::after{content:"";position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);
      border-width:9px 7px 0 7px;border-style:solid;border-color:${palette.ink} transparent transparent transparent}

    body.ssp-photo-on .ssp-emote-btn,
    body.ssp-photo-on .ssp-emote-tray,
    body.ssp-photo-on .ssp-emote-bubble,
    body.ssp-maplook-on .ssp-emote-btn,
    body.ssp-maplook-on .ssp-emote-tray{display:none!important}
  `;
  document.head.appendChild(s);
}

export interface EmoteWheelDeps {
  chars: Character[];
  getPlayerPos(pid: number): THREE.Vector3;
  projectToScreen(pos: THREE.Vector3): { x: number; y: number } | null;
  isBlocked(): boolean;
}

export interface EmoteWheelHandle {
  update(dt: number): void;
  showBubble(pid: number, text: string, rival?: boolean): void;
  dispose(): void;
}

interface ActiveBubble {
  pid: number;
  el: HTMLElement;
  t: number;
  maxT: number;
}

const _tmpVec = new THREE.Vector3();

export function installEmoteWheel(deps: EmoteWheelDeps): EmoteWheelHandle {
  injectStyles();

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ssp-emote-btn";
  btn.textContent = "💬";
  btn.title = "Quick-React Emotes (E)";
  btn.setAttribute("aria-label", "Open Emote Wheel");
  btn.dataset.sspEmoteBtn = "1";

  const tray = document.createElement("div");
  tray.className = "ssp-emote-tray";
  tray.setAttribute("role", "menu");
  tray.setAttribute("aria-label", "Quick-React Emotes");
  tray.dataset.sspEmoteTray = "1";

  let open = false;
  let replyTick = 0;
  let lastRivalTime = 0;
  const bubbles: ActiveBubble[] = [];

  const setOpen = (next: boolean): void => {
    open = next;
    btn.classList.toggle("is-open", open);
    tray.classList.toggle("is-open", open);
    btn.setAttribute("aria-expanded", String(open));
  };

  const showBubble = (pid: number, text: string, rival = false): void => {
    // Replace any existing bubble on this player cleanly
    for (let i = bubbles.length - 1; i >= 0; i--) {
      if (bubbles[i].pid === pid) {
        bubbles[i].el.remove();
        bubbles.splice(i, 1);
      }
    }
    const el = document.createElement("div");
    el.className = `ssp-emote-bubble${rival ? " ssp-emote-bubble--rival" : ""}`;
    el.textContent = text;
    document.body.appendChild(el);
    const entry: ActiveBubble = { pid, el, t: 0, maxT: rival ? 2.1 : 2.5 };
    bubbles.push(entry);
    positionBubble(entry, bubbles.length - 1);
    requestAnimationFrame(() => el.classList.add("is-in"));
  };

  const positionBubble = (b: ActiveBubble, idx: number): void => {
    const base = deps.getPlayerPos(b.pid);
    _tmpVec.set(base.x, base.y + 2.35, base.z);
    const sc = deps.projectToScreen(_tmpVec);
    if (!sc) {
      b.el.style.visibility = "hidden";
      return;
    }
    const x = Math.max(76, Math.min(window.innerWidth - 76, sc.x));
    let y = Math.max(70, Math.min(window.innerHeight - 60, sc.y));
    for (let j = 0; j < idx; j++) {
      const other = bubbles[j];
      const ox = Number(other.el.dataset.bx ?? -999);
      const oy = Number(other.el.dataset.by ?? -999);
      if (Math.abs(x - ox) < 118 && Math.abs(y - oy) < 40) {
        y = Math.max(54, oy - 44);
      }
    }
    b.el.dataset.bx = String(Math.round(x));
    b.el.dataset.by = String(Math.round(y));
    b.el.style.visibility = "visible";
    b.el.style.left = `${x}px`;
    b.el.style.top = `${y}px`;
  };

  const triggerEmote = (def: EmoteDef): void => {
    setOpen(false);
    const localPid = match.players.findIndex((p) => p.controller === "local");
    const pid = localPid >= 0 ? localPid : match.currentPlayer;
    showBubble(pid, def.bubble, false);
    const ch = deps.chars[pid];
    if (ch) {
      if (def.anim === "cheer") ch.anim.cheer();
      else if (def.anim === "jump") ch.anim.jump();
      else if (def.anim === "sad") ch.anim.sad();
      else ch.anim.squash();
    }
    audio.sfx.play("pop");

    const res = recordEmoteSent();
    if (res.newlyUnlocked) {
      ui.toast(`${res.newlyUnlocked.icon} Sticker Unlocked: ${res.newlyUnlocked.title} (+${res.newlyUnlocked.ticketReward} Tickets!)`, {
        durationMs: 3200,
      });
    }

    // Lively rival reaction (rate-limited so rivals feel playful, never spammy)
    const now = performance.now();
    if (now - lastRivalTime > 2600 && match.players.length > 1) {
      lastRivalTime = now;
      const rivals = match.players.filter((p) => p.id !== pid);
      const responder = rivals[replyTick % rivals.length];
      const line = def.rivalReplies[replyTick % def.rivalReplies.length];
      replyTick += 1;
      if (responder && line) {
        window.setTimeout(() => {
          showBubble(responder.id, line, true);
          deps.chars[responder.id]?.anim.jump();
        }, 520);
      }
    }
  };

  for (const def of EMOTE_DEFS) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "ssp-emote-item";
    item.setAttribute("role", "menuitem");
    item.dataset.sspEmote = def.id;
    item.innerHTML = `<span class="ssp-emote-item__ic" aria-hidden="true"></span><span></span>`;
    (item.children[0] as HTMLElement).textContent = def.icon;
    (item.children[1] as HTMLElement).textContent = def.label;
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerEmote(def);
    });
    tray.appendChild(item);
  }

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (deps.isBlocked()) return;
    audio.sfx.play("pop");
    setOpen(!open);
  });

  const onDocDown = (e: PointerEvent): void => {
    if (!open) return;
    const t = e.target as Node | null;
    if (t && (tray.contains(t) || btn.contains(t))) return;
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (deps.isBlocked()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "e" || e.key === "E") {
      e.preventDefault();
      setOpen(!open);
      audio.sfx.play("pop");
    } else if (open && e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (open && e.key >= "1" && e.key <= String(EMOTE_DEFS.length)) {
      const idx = Number(e.key) - 1;
      if (EMOTE_DEFS[idx]) triggerEmote(EMOTE_DEFS[idx]);
    }
  };

  document.body.append(btn, tray);
  document.addEventListener("pointerdown", onDocDown);
  window.addEventListener("keydown", onKeyDown);

  // Automatic contextual rival reactions during exciting board events
  const unsubs = [
    bus.on("star:buy", ({ player }) => {
      if (isAutoplay()) return;
      const others = match.players.filter((p) => p.id !== player);
      const reactor = others[replyTick % Math.max(1, others.length)];
      replyTick += 1;
      if (reactor) {
        window.setTimeout(() => showBubble(reactor.id, "😮 Star get!!", true), 450);
      }
    }),
    bus.on("squeeze:hug", ({ players }) => {
      if (isAutoplay() || players.length < 2) return;
      showBubble(players[0], "🤗 Group hug!", true);
    }),
  ];

  const update = (dt: number): void => {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.t += dt;
      if (b.t >= b.maxT) {
        b.el.classList.remove("is-in");
        const el = b.el;
        window.setTimeout(() => el.remove(), 200);
        bubbles.splice(i, 1);
      } else {
        positionBubble(b, i);
      }
    }
  };

  const dispose = (): void => {
    for (const off of unsubs) off();
    document.removeEventListener("pointerdown", onDocDown);
    window.removeEventListener("keydown", onKeyDown);
    btn.remove();
    tray.remove();
    for (const b of bubbles) b.el.remove();
    bubbles.length = 0;
  };

  return { update, showBubble, dispose };
}
