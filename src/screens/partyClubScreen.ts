/**
 * SUPER STAR PARTY — Party Club Hub ('club').
 *
 * The unified local meta-progression home:
 *  - Locker: Live 3D hero + spinning 3D die preview for unlocking & equipping
 *    3D Hats, Hop Trails, and Dice Skins with earned Star Tickets.
 *  - Album: 16 Collectible Stickers + 12 Interactive Board Secrets tracker.
 *  - Photos: Local IndexedDB Photo Vault gallery with Favorite, Download PNG, Delete.
 *  - Mastery: Party Rank XP progress, career stats, and per-board Mastery Grades.
 */
import * as THREE from "three";
import { palette } from "@ssp/shared/palette";
import { world } from "../main";
import { ui } from "../ui/kit";
import { audio } from "../audio/audioEngine";
import { screens, type Screen } from "./screenManager";
import { createCharacter, type Character } from "@ssp/shared/characters/characterFactory";
import { createDiceFaceTexture } from "../ui/die3d";
import { BOARDS } from "../board/registry";
import { BOARD_SECRETS } from "../board/lively/boardSecrets";
import {
  ALL_COSMETICS,
  DICE_SKIN_DEFS,
  HAT_DEFS,
  STICKER_DEFS,
  TRAIL_DEFS,
  equipCosmetic,
  getProfile,
  partyRankOf,
  profileCompletionStats,
  unlockCosmetic,
  type CosmeticDef,
  type CosmeticSlot,
  type DiceSkinId,
  type StickerCategory,
} from "../game/profile";
import {
  deletePhoto,
  downloadPhotoPng,
  listPhotos,
  toggleFavoritePhoto,
  type PhotoRecord,
} from "../game/photoVault";

const STYLE_ID = "ssp-club-styles";
function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-club{position:fixed;inset:0;z-index:25;display:flex;flex-direction:column;
      font-family:Fredoka,'Comic Sans MS',sans-serif;color:${palette.ink};
      background:linear-gradient(160deg,rgba(43,29,78,.82) 0%,rgba(123,63,242,.52) 100%);
      padding:calc(12px + env(safe-area-inset-top,0px)) calc(18px + env(safe-area-inset-right,0px))
        calc(18px + env(safe-area-inset-bottom,0px)) calc(18px + env(safe-area-inset-left,0px));
      box-sizing:border-box;overflow:hidden}
    .ssp-club--locker{background:linear-gradient(90deg,rgba(43,29,78,.18) 0%,rgba(43,29,78,.18) 38%,rgba(43,29,78,.86) 50%,rgba(43,29,78,.92) 100%)}
    .ssp-club__top{width:100%;max-width:1180px;margin:0 auto;display:flex;align-items:center;
      justify-content:space-between;gap:14px;flex:none}
    .ssp-club__title{font-size:clamp(22px,3.6vw,34px);font-weight:700;color:${palette.cream};
      text-shadow:3px 3px 0 ${palette.ink};white-space:nowrap}
    .ssp-club__meta{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:700;
      color:${palette.cream};font-variant-numeric:tabular-nums;white-space:nowrap}
    .ssp-club__meta-sep{opacity:.55}

    .ssp-club__tabs{width:100%;max-width:1180px;margin:12px auto 14px;display:flex;gap:8px;
      flex-wrap:wrap;flex:none}
    .ssp-club__tab{padding:9px 18px;border-radius:14px;border:3px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-family:inherit;font-size:15px;
      font-weight:700;cursor:pointer;white-space:nowrap;box-shadow:0 4px 0 ${palette.ink};
      transition:transform .12s ease-out,background .12s ease-out}
    .ssp-club__tab:hover{transform:translateY(-2px)}
    .ssp-club__tab.is-on{background:${palette.sun}}

    .ssp-club__body{width:100%;max-width:1180px;margin:0 auto;flex:1 1 0;min-height:0;
      display:flex;gap:20px;overflow:hidden}
    .ssp-club__stage-gap{flex:0 0 38%;min-width:240px;display:flex;flex-direction:column;
      justify-content:flex-end;align-items:center;padding-bottom:14px;pointer-events:none}
    .ssp-club__stage-cap{color:${palette.cream};font-size:14px;font-weight:700;
      text-shadow:2px 2px 0 ${palette.ink};background:rgba(43,29,78,.72);
      padding:6px 14px;border-radius:12px;border:2px solid ${palette.ink}}

    .ssp-club__panel{flex:1 1 0;min-width:0;min-height:0;background:${palette.cream};
      border:4px solid ${palette.ink};border-radius:24px;box-shadow:0 7px 0 ${palette.ink};
      padding:18px 20px;display:flex;flex-direction:column;gap:14px;overflow-y:auto}

    .ssp-club__subbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
      padding-bottom:10px;border-bottom:2px solid rgba(43,29,78,.12)}
    .ssp-club__subtabs{display:flex;gap:6px;flex-wrap:wrap}
    .ssp-club__subtab{padding:6px 14px;border-radius:10px;border:2.5px solid ${palette.ink};
      background:${palette.white};color:${palette.ink};font-family:inherit;font-size:13.5px;
      font-weight:700;cursor:pointer;white-space:nowrap}
    .ssp-club__subtab.is-on{background:${palette.candy};color:${palette.cream}}

    .ssp-club__grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
    .ssp-club__item{display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:16px;
      background:${palette.white};border:3px solid ${palette.ink};box-shadow:0 4px 0 ${palette.ink}}
    .ssp-club__item--locked{opacity:.86}
    .ssp-club__item-head{display:flex;align-items:center;gap:10px}
    .ssp-club__swatch{width:34px;height:34px;border-radius:10px;border:2.5px solid ${palette.ink};flex:none;
      display:flex;align-items:center;justify-content:center;font-size:18px}
    .ssp-club__item-name{font-size:16px;font-weight:700;line-height:1.15}
    .ssp-club__item-meta{font-size:12px;font-weight:600;color:${palette.inkSoft};font-variant-numeric:tabular-nums}
    .ssp-club__item-blurb{font-size:13px;font-weight:500;line-height:1.35;color:${palette.inkSoft};flex:1 1 auto}
    .ssp-club__item-btn{width:100%;padding:8px 12px;border-radius:12px;border:2.5px solid ${palette.ink};
      font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;
      box-shadow:0 3px 0 ${palette.ink};background:${palette.sun};color:${palette.ink}}
    .ssp-club__item-btn--eq{background:${palette.mint};color:${palette.ink}}
    .ssp-club__item-btn--buy{background:${palette.bubble};color:${palette.ink}}
    .ssp-club__item-btn:disabled{opacity:.55;cursor:not-allowed;box-shadow:none}

    .ssp-club__sec-title{font-size:17px;font-weight:700;margin-top:6px;display:flex;justify-content:space-between;align-items:baseline}
    .ssp-club__sec-sub{font-size:13px;font-weight:600;color:${palette.inkSoft};font-variant-numeric:tabular-nums}

    .ssp-club__photo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
    .ssp-club__photo{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:16px;
      background:${palette.white};border:3px solid ${palette.ink};box-shadow:0 4px 0 ${palette.ink}}
    .ssp-club__photo img{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:10px;border:2px solid ${palette.ink}}
    .ssp-club__photo-acts{display:flex;gap:6px}
    .ssp-club__photo-acts button{flex:1 1 0;padding:6px 8px;border-radius:10px;border:2px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
    .ssp-club__photo-acts button.is-fav{background:${palette.sun}}

    .ssp-club__stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
    .ssp-club__stat{padding:14px;border-radius:16px;background:${palette.white};border:3px solid ${palette.ink}}
    .ssp-club__stat-val{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;color:${palette.ink}}
    .ssp-club__stat-lbl{font-size:12.5px;font-weight:600;color:${palette.inkSoft}}

    .ssp-club__xpbar{height:14px;border-radius:999px;background:rgba(43,29,78,.14);overflow:hidden;border:2px solid ${palette.ink}}
    .ssp-club__xpfill{height:100%;background:linear-gradient(90deg,${palette.mint},${palette.sun});transition:width .25s ease-out}

    .ssp-club__empty{padding:36px 20px;text-align:center;color:${palette.inkSoft};font-size:15px;font-weight:600;line-height:1.5}

    @media (max-width: 820px){
      .ssp-club--locker{background:linear-gradient(160deg,rgba(43,29,78,.86),rgba(123,63,242,.68))}
      .ssp-club__stage-gap{display:none}
    }
  `;
  document.head.appendChild(s);
}

type ClubTab = "locker" | "album" | "photos" | "mastery";

const GROUP_FACE = [3, 4, 1, 6, 2, 5] as const;

interface ClubState {
  _root?: HTMLElement;
  _tab: ClubTab;
  _slot: CosmeticSlot;
  _stickerCat: "all" | StickerCategory;
  _photos: PhotoRecord[];
  _previewGroup?: THREE.Group;
  _previewChar?: Character;
  _previewDie?: THREE.Mesh;
  _previewDieMats?: THREE.MeshBasicMaterial[];
  _previewDieSkin?: DiceSkinId;
  _savedBg?: THREE.Color | THREE.Texture | null;
  _onKey?: (e: KeyboardEvent) => void;
  _renderUI(): void;
  _renderLocker(panel: HTMLElement): void;
  _renderAlbum(panel: HTMLElement): void;
  _renderPhotos(panel: HTMLElement): void;
  _renderMastery(panel: HTMLElement): void;
  _syncPreview(): void;
  _cleanupPreview(): void;
}

const clubImpl: ClubState & Screen = {
  id: "club",
  _tab: "locker",
  _slot: "hat",
  _stickerCat: "all",
  _photos: [],

  enter() {
    injectStyles();
    ui.clearScreen();
    this._tab = "locker";
    this._slot = "hat";
    this._stickerCat = "all";

    // Build live 3D showcase stage (hero + spinning skinned die) on the left side
    const scene = world.scene;
    const cam = world.camera;
    if (scene && cam) {
      this._savedBg = scene.background;
      scene.background = new THREE.Color(palette.ink);
      cam.fov = 42;
      cam.position.set(1.45, 2.35, 6.9);
      cam.lookAt(1.45, 0.95, 0);
      cam.updateProjectionMatrix();

      const group = new THREE.Group();
      group.name = "ssp-club-preview";
      group.position.set(-0.25, -0.05, 0);

      // Pedestal disk
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(1.38, 1.54, 0.34, 24),
        new THREE.MeshToonMaterial({ color: palette.sun }),
      );
      ped.position.y = -0.17;
      group.add(ped);

      const ch = createCharacter("pip");
      ch.group.position.set(0.15, 0, 0);
      ch.anim.idle();
      group.add(ch.group);

      // Preview 3D die floating cleanly to the upper-left of hero
      const p = getProfile();
      const dieMats = GROUP_FACE.map(
        (f) =>
          new THREE.MeshBasicMaterial({
            color: palette.white,
            map: createDiceFaceTexture(f, p.equipped.diceSkinId),
            toneMapped: false,
          }),
      );
      const die = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.76, 0.76), dieMats);
      die.position.set(-1.12, 1.62, 0.25);
      group.add(die);

      scene.add(group);
      this._previewGroup = group;
      this._previewChar = ch;
      this._previewDie = die;
      this._previewDieMats = dieMats;
      this._previewDieSkin = p.equipped.diceSkinId;
      this._syncPreview();
    }

    const root = document.createElement("div");
    root.className = "ssp-club ssp-club--locker";
    root.dataset.sspScreen = "club";
    document.body.appendChild(root);
    this._root = root;

    void listPhotos().then((rows) => {
      this._photos = rows;
      if (this._root) this._renderUI();
    });

    this._renderUI();

    this._onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        audio.sfx.play("ui.back");
        screens.goto("mode");
      }
    };
    window.addEventListener("keydown", this._onKey);
  },

  _syncPreview() {
    const p = getProfile();
    this._previewChar?.setHat(p.equipped.hatId);
    if (this._previewDieMats && this._previewDieSkin !== p.equipped.diceSkinId) {
      this._previewDieSkin = p.equipped.diceSkinId;
      GROUP_FACE.forEach((f, idx) => {
        const m = this._previewDieMats?.[idx];
        if (!m) return;
        const old = m.map;
        m.map = createDiceFaceTexture(f, p.equipped.diceSkinId);
        m.needsUpdate = true;
        old?.dispose();
      });
    }
    if (this._previewGroup) {
      this._previewGroup.visible = this._tab === "locker";
    }
  },

  _renderUI() {
    const root = this._root;
    if (!root) return;
    root.className = `ssp-club${this._tab === "locker" ? " ssp-club--locker" : ""}`;
    root.innerHTML = "";

    const p = getProfile();
    const rank = partyRankOf(p.xp);
    const comp = profileCompletionStats(BOARD_SECRETS.length);

    // Top bar
    const top = document.createElement("div");
    top.className = "ssp-club__top";
    const back = ui.button({
      label: "◀ BACK",
      kind: "ghost",
      size: "sm",
      sound: "ui.back",
      onClick: () => screens.goto("mode"),
      ariaLabel: "Back to Mode Menu",
    });
    const title = document.createElement("div");
    title.className = "ssp-club__title";
    title.textContent = "PARTY CLUB";
    const meta = document.createElement("div");
    meta.className = "ssp-club__meta";
    meta.innerHTML = `<span>Rank ${rank.rank}</span><span class="ssp-club__meta-sep">·</span><span>🎟️ ${p.tickets} Tickets</span><span class="ssp-club__meta-sep">·</span><span>${comp.overallPct}% Complete</span>`;
    top.append(back.el, title, meta);

    // Primary tabs
    const tabs = document.createElement("div");
    tabs.className = "ssp-club__tabs";
    const tabList: Array<{ id: ClubTab; label: string }> = [
      { id: "locker", label: "Style Locker" },
      { id: "album", label: `Sticker Album (${comp.stickersFound}/${comp.stickersTotal})` },
      { id: "photos", label: `Photo Album (${this._photos.length})` },
      { id: "mastery", label: "Mastery & Stats" },
    ];
    for (const t of tabList) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ssp-club__tab${this._tab === t.id ? " is-on" : ""}`;
      b.textContent = t.label;
      b.dataset.sspClubTab = t.id;
      b.addEventListener("click", () => {
        this._tab = t.id;
        audio.sfx.play("pop");
        if (t.id === "photos") {
          void listPhotos().then((rows) => {
            this._photos = rows;
            this._renderUI();
          });
        }
        this._syncPreview();
        this._renderUI();
      });
      tabs.appendChild(b);
    }

    // Main body
    const body = document.createElement("div");
    body.className = "ssp-club__body";

    if (this._tab === "locker") {
      const gap = document.createElement("div");
      gap.className = "ssp-club__stage-gap";
      const cap = document.createElement("div");
      cap.className = "ssp-club__stage-cap";
      const eqHat = ALL_COSMETICS.find((c) => c.id === p.equipped.hatId)?.name ?? "Classic Bare";
      const eqDice = ALL_COSMETICS.find((c) => c.id === p.equipped.diceSkinId)?.name ?? "Classic Lava";
      cap.textContent = `${eqHat} · ${eqDice}`;
      gap.appendChild(cap);
      body.appendChild(gap);
    }

    const panel = document.createElement("div");
    panel.className = "ssp-club__panel";

    if (this._tab === "locker") {
      this._renderLocker(panel);
    } else if (this._tab === "album") {
      this._renderAlbum(panel);
    } else if (this._tab === "photos") {
      this._renderPhotos(panel);
    } else {
      this._renderMastery(panel);
    }

    body.appendChild(panel);
    root.append(top, tabs, body);
  },

  _renderLocker(panel: HTMLElement) {
    const p = getProfile();
    const sub = document.createElement("div");
    sub.className = "ssp-club__subbar";
    const subtabs = document.createElement("div");
    subtabs.className = "ssp-club__subtabs";
    const slots: Array<{ id: CosmeticSlot; label: string }> = [
      { id: "hat", label: "3D Hats" },
      { id: "trail", label: "Hop Trails" },
      { id: "dice", label: "Dice Skins" },
    ];
    for (const s of slots) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ssp-club__subtab${this._slot === s.id ? " is-on" : ""}`;
      b.textContent = s.label;
      b.addEventListener("click", () => {
        this._slot = s.id;
        audio.sfx.play("pop");
        this._renderUI();
      });
      subtabs.appendChild(b);
    }
    const hint = document.createElement("div");
    hint.className = "ssp-club__sec-sub";
    hint.textContent = "Earn Star Tickets from matches, stickers & board secrets";
    sub.append(subtabs, hint);
    panel.appendChild(sub);

    const list: readonly CosmeticDef[] =
      this._slot === "hat" ? HAT_DEFS : this._slot === "trail" ? TRAIL_DEFS : DICE_SKIN_DEFS;
    const equippedId =
      this._slot === "hat"
        ? p.equipped.hatId
        : this._slot === "trail"
          ? p.equipped.trailId
          : p.equipped.diceSkinId;

    const grid = document.createElement("div");
    grid.className = "ssp-club__grid";

    for (const item of list) {
      const unlocked = p.unlockedCosmetics.includes(item.id);
      const equipped = equippedId === item.id;
      const card = document.createElement("div");
      card.className = `ssp-club__item${unlocked ? "" : " ssp-club__item--locked"}`;

      const head = document.createElement("div");
      head.className = "ssp-club__item-head";
      const sw = document.createElement("div");
      sw.className = "ssp-club__swatch";
      sw.style.background = `linear-gradient(135deg, ${item.swatch} 55%, ${item.accent} 100%)`;
      const titles = document.createElement("div");
      const name = document.createElement("div");
      name.className = "ssp-club__item-name";
      name.textContent = item.name;
      const meta = document.createElement("div");
      meta.className = "ssp-club__item-meta";
      meta.textContent = equipped ? "Equipped" : unlocked ? "Unlocked" : `${item.cost} Tickets`;
      titles.append(name, meta);
      head.append(sw, titles);

      const blurb = document.createElement("div");
      blurb.className = "ssp-club__item-blurb";
      blurb.textContent = item.blurb;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ssp-club__item-btn ${equipped ? "ssp-club__item-btn--eq" : unlocked ? "" : "ssp-club__item-btn--buy"}`;
      if (equipped) {
        btn.textContent = "Equipped";
        btn.disabled = true;
      } else if (unlocked) {
        btn.textContent = "Equip";
        btn.addEventListener("click", () => {
          equipCosmetic(item.id);
          audio.sfx.play("pop");
          this._previewChar?.anim.cheer();
          this._syncPreview();
          this._renderUI();
        });
      } else {
        btn.textContent = `Unlock (${item.cost} Tickets)`;
        btn.disabled = p.tickets < item.cost;
        btn.addEventListener("click", () => {
          const res = unlockCosmetic(item.id);
          if (res.ok) {
            equipCosmetic(item.id);
            audio.sfx.play("fanfare.win");
            ui.confettiBurst(window.innerWidth * 0.3, window.innerHeight * 0.45, { count: 40, sound: null });
            this._previewChar?.anim.cheer();
            this._syncPreview();
            this._renderUI();
          } else if (res.reason) {
            ui.toast(res.reason, { durationMs: 2200 });
          }
        });
      }

      card.append(head, blurb, btn);
      grid.appendChild(card);
    }

    panel.appendChild(grid);
  },

  _renderAlbum(panel: HTMLElement) {
    const p = getProfile();
    const sub = document.createElement("div");
    sub.className = "ssp-club__subbar";
    const subtabs = document.createElement("div");
    subtabs.className = "ssp-club__subtabs";
    const cats: Array<{ id: "all" | StickerCategory; label: string }> = [
      { id: "all", label: "All Stickers" },
      { id: "gameplay", label: "Gameplay" },
      { id: "secrets", label: "Secrets" },
      { id: "social", label: "Social & Photo" },
      { id: "mastery", label: "Mastery" },
    ];
    for (const c of cats) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ssp-club__subtab${this._stickerCat === c.id ? " is-on" : ""}`;
      b.textContent = c.label;
      b.addEventListener("click", () => {
        this._stickerCat = c.id;
        audio.sfx.play("pop");
        this._renderUI();
      });
      subtabs.appendChild(b);
    }
    sub.appendChild(subtabs);
    panel.appendChild(sub);

    const filtered =
      this._stickerCat === "all"
        ? STICKER_DEFS
        : STICKER_DEFS.filter((s) => s.category === this._stickerCat);

    const grid = document.createElement("div");
    grid.className = "ssp-club__grid";
    for (const st of filtered) {
      const earned = Boolean(p.stickers[st.id]);
      const card = document.createElement("div");
      card.className = `ssp-club__item${earned ? "" : " ssp-club__item--locked"}`;
      const head = document.createElement("div");
      head.className = "ssp-club__item-head";
      const sw = document.createElement("div");
      sw.className = "ssp-club__swatch";
      sw.style.background = earned ? palette.sun : palette.creamShadow;
      sw.textContent = earned ? st.icon : "?";
      const titles = document.createElement("div");
      const name = document.createElement("div");
      name.className = "ssp-club__item-name";
      name.textContent = st.title;
      const meta = document.createElement("div");
      meta.className = "ssp-club__item-meta";
      meta.textContent = earned ? `Collected · +${st.ticketReward} Tickets` : `Reward +${st.ticketReward} Tickets`;
      titles.append(name, meta);
      head.append(sw, titles);

      const blurb = document.createElement("div");
      blurb.className = "ssp-club__item-blurb";
      blurb.textContent = st.description;

      card.append(head, blurb);
      grid.appendChild(card);
    }
    panel.appendChild(grid);

    // Interactive Board Secrets checklist
    const secHead = document.createElement("div");
    secHead.className = "ssp-club__sec-title";
    const totalFound = Object.values(p.discoveredSecrets).reduce((sum, arr) => sum + arr.length, 0);
    secHead.innerHTML = `<span>Hidden Diorama Secrets</span><span class="ssp-club__sec-sub">${totalFound} / ${BOARD_SECRETS.length} Discovered</span>`;
    panel.appendChild(secHead);

    const sGrid = document.createElement("div");
    sGrid.className = "ssp-club__grid";
    for (const sec of BOARD_SECRETS) {
      const found = (p.discoveredSecrets[sec.boardId] ?? []).includes(sec.id);
      const bName = BOARDS[sec.boardId]?.name ?? sec.boardId;
      const card = document.createElement("div");
      card.className = `ssp-club__item${found ? "" : " ssp-club__item--locked"}`;
      const head = document.createElement("div");
      head.className = "ssp-club__item-head";
      const sw = document.createElement("div");
      sw.className = "ssp-club__swatch";
      sw.style.background = found ? palette.mint : palette.creamShadow;
      sw.textContent = found ? sec.icon : "🔍";
      const titles = document.createElement("div");
      const name = document.createElement("div");
      name.className = "ssp-club__item-name";
      name.textContent = found ? sec.name : "Hidden Curiosity";
      const meta = document.createElement("div");
      meta.className = "ssp-club__item-meta";
      meta.textContent = `${bName} · ${found ? "Discovered" : "Tap prop on board"}`;
      titles.append(name, meta);
      head.append(sw, titles);

      const blurb = document.createElement("div");
      blurb.className = "ssp-club__item-blurb";
      blurb.textContent = found ? sec.lore : "Look for a glowing gold ring beside a scenic prop during a match.";
      card.append(head, blurb);
      sGrid.appendChild(card);
    }
    panel.appendChild(sGrid);
  },

  _renderPhotos(panel: HTMLElement) {
    if (this._photos.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ssp-club__empty";
      empty.textContent =
        "No photos yet! Tap the camera button (or press P) on any 3D board to orbit freely, pose your heroes, apply filters, and save snapshots here.";
      panel.appendChild(empty);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "ssp-club__photo-grid";
    for (const ph of this._photos) {
      const card = document.createElement("div");
      card.className = "ssp-club__photo";

      const img = document.createElement("img");
      img.src = ph.dataUrl;
      img.alt = ph.caption;

      const meta = document.createElement("div");
      meta.className = "ssp-club__item-meta";
      meta.textContent = `${ph.boardName} · Turn ${ph.turn} · ${ph.filterId}`;

      const acts = document.createElement("div");
      acts.className = "ssp-club__photo-acts";

      const fav = document.createElement("button");
      fav.type = "button";
      fav.className = ph.favorite ? "is-fav" : "";
      fav.textContent = ph.favorite ? "★ Favorited" : "☆ Favorite";
      fav.addEventListener("click", () => {
        void toggleFavoritePhoto(ph.id).then((isFav) => {
          ph.favorite = isFav;
          audio.sfx.play("pop");
          this._renderUI();
        });
      });

      const dl = document.createElement("button");
      dl.type = "button";
      dl.textContent = "Download PNG";
      dl.addEventListener("click", () => {
        downloadPhotoPng(ph);
        audio.sfx.play("pop");
      });

      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Delete";
      del.addEventListener("click", () => {
        void deletePhoto(ph.id).then(() => {
          this._photos = this._photos.filter((x) => x.id !== ph.id);
          audio.sfx.play("ui.back");
          this._renderUI();
        });
      });

      acts.append(fav, dl, del);
      card.append(img, meta, acts);
      grid.appendChild(card);
    }
    panel.appendChild(grid);
  },

  _renderMastery(panel: HTMLElement) {
    const p = getProfile();
    const rank = partyRankOf(p.xp);

    const head = document.createElement("div");
    head.className = "ssp-club__sec-title";
    head.innerHTML = `<span>Party Rank ${rank.rank}</span><span class="ssp-club__sec-sub">${rank.intoRank} / ${rank.needForNext} XP to next rank</span>`;
    const bar = document.createElement("div");
    bar.className = "ssp-club__xpbar";
    const fill = document.createElement("div");
    fill.className = "ssp-club__xpfill";
    fill.style.width = `${Math.round((rank.intoRank / rank.needForNext) * 100)}%`;
    bar.appendChild(fill);
    panel.append(head, bar);

    const stats = document.createElement("div");
    stats.className = "ssp-club__stats";
    const rows: Array<[string, string | number]> = [
      ["Matches Played", p.matchesPlayed],
      ["Party Wins", p.matchesWon],
      ["Lifetime Stars", p.starsCollected],
      ["Minigame Wins", p.minigamesWon],
      ["Emotes Sent", p.emotesSent],
      ["Photos Snapped", p.photosTaken],
    ];
    for (const [label, val] of rows) {
      const box = document.createElement("div");
      box.className = "ssp-club__stat";
      box.innerHTML = `<div class="ssp-club__stat-val"></div><div class="ssp-club__stat-lbl"></div>`;
      (box.children[0] as HTMLElement).textContent = String(val);
      (box.children[1] as HTMLElement).textContent = label;
      stats.appendChild(box);
    }
    panel.appendChild(stats);

    const bHead = document.createElement("div");
    bHead.className = "ssp-club__sec-title";
    bHead.innerHTML = `<span>Board Mastery Grades</span><span class="ssp-club__sec-sub">Win matches & collect stars to reach S-Rank</span>`;
    panel.appendChild(bHead);

    const bGrid = document.createElement("div");
    bGrid.className = "ssp-club__grid";
    for (const [boardId, b] of Object.entries(BOARDS)) {
      const m = p.mastery.boards[boardId] ?? { plays: 0, wins: 0, bestStars: 0, grade: "—" };
      const secCount = (p.discoveredSecrets[boardId] ?? []).length;
      const card = document.createElement("div");
      card.className = "ssp-club__item";
      card.innerHTML = `
        <div class="ssp-club__item-head">
          <div class="ssp-club__swatch" style="background:${m.grade === "S" ? palette.sun : palette.cream}">${m.grade}</div>
          <div>
            <div class="ssp-club__item-name">${b.name}</div>
            <div class="ssp-club__item-meta">${m.plays} Plays · ${m.wins} Wins · Best ${m.bestStars} Stars</div>
          </div>
        </div>
        <div class="ssp-club__item-blurb">Board Secrets found: ${secCount} / 4</div>
      `;
      bGrid.appendChild(card);
    }
    panel.appendChild(bGrid);
  },

  _cleanupPreview() {
    if (this._previewChar) {
      this._previewChar.dispose();
      this._previewChar = undefined;
    }
    if (this._previewDieMats) {
      for (const m of this._previewDieMats) {
        m.map?.dispose();
        m.dispose();
      }
      this._previewDieMats = undefined;
    }
    if (this._previewGroup) {
      this._previewGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      this._previewGroup.removeFromParent();
      this._previewGroup = undefined;
    }
    if (world.scene && this._savedBg !== undefined) {
      world.scene.background = this._savedBg;
    }
  },

  exit() {
    if (this._onKey) {
      window.removeEventListener("keydown", this._onKey);
      this._onKey = undefined;
    }
    this._cleanupPreview();
    this._root?.remove();
    this._root = undefined;
  },

  update(dt: number) {
    if (this._previewChar) {
      this._previewChar.group.rotation.y += dt * 0.7;
      this._previewChar.update(dt);
    }
    if (this._previewDie) {
      this._previewDie.rotation.y += dt * 1.3;
      this._previewDie.rotation.x += dt * 0.85;
      this._previewDie.position.y = 1.35 + Math.sin(performance.now() * 0.003) * 0.14;
    }
  },

  render() {
    if (world.renderer && world.scene && world.camera) {
      world.renderer.render(world.scene, world.camera);
    }
  },
};

export const partyClubScreen: Screen = clubImpl;
