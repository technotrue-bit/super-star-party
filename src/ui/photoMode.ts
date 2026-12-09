/**
 * SUPER STAR PARTY — Live 3D Photo Mode (Free Orbit Camera, Lighting, Filters & Local Save).
 *
 * Launches from the board corner camera button (`P` shortcut), hides match HUD,
 * mounts ONE sleek collapsible bottom Photo Dock (zero viewport occlusion, zero
 * backdrop-filter over WebGL), lets players orbit/zoom freely around the 3D
 * diorama, override Day/Dusk/Night lighting, trigger a group cheer pose, apply
 * color filters, save snapshots to the local Photo Vault, and download PNGs.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { palette } from "@ssp/shared/palette";
import { match } from "../core/game";
import { activeBoard } from "../board/registry";
import { audio } from "../audio/audioEngine";
import { ui } from "./kit";
import type { Character } from "@ssp/shared/characters/characterFactory";
import { savePhoto, downloadPhotoPng } from "../game/photoVault";
import { recordPhotoTaken } from "../game/profile";
import { LUT_PRESETS, type LutPresetId } from "../render/cameraMath";
import { getCameraPipeline } from "../render/cameraPipeline";
import { cameraState, surfaceState, updateCameraState, updateSurfaceState } from "../render/graphicsState";

export type PhotoFilterId = "classic" | "golden" | "retro" | "starlight" | "comic";
export type PhotoLightingOverride = "live" | "day" | "dusk" | "night";

interface FilterSpec {
  id: PhotoFilterId;
  label: string;
  cssFilter: string;
  border: string;
}

export const PHOTO_FILTERS: readonly FilterSpec[] = [
  { id: "classic", label: "Classic", cssFilter: "none", border: palette.cream },
  { id: "golden", label: "Golden", cssFilter: "sepia(0.28) saturate(1.28) brightness(1.05)", border: palette.sun },
  { id: "retro", label: "Retro Toy", cssFilter: "contrast(1.12) saturate(1.35) hue-rotate(-8deg)", border: palette.candy },
  { id: "starlight", label: "Starlight", cssFilter: "contrast(1.1) saturate(1.18) hue-rotate(18deg) brightness(0.95)", border: palette.bubble },
  { id: "comic", label: "Comic Ink", cssFilter: "contrast(1.28) saturate(1.42)", border: palette.ink },
];

const STYLE_ID = "ssp-photo-styles";
function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-photo-trigger{position:fixed;right:calc(env(safe-area-inset-right,0px) + 14px);
      top:calc(env(safe-area-inset-top,0px) + 182px);z-index:76;
      width:46px;height:46px;border-radius:50%;border:3px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-size:20px;line-height:1;
      display:flex;align-items:center;justify-content:center;cursor:pointer;
      box-shadow:0 4px 0 ${palette.ink};touch-action:manipulation;
      transition:transform .14s cubic-bezier(.34,1.56,.64,1),box-shadow .14s ease-out}
    .ssp-photo-trigger:hover{transform:scale(1.07)}
    .ssp-photo-trigger:active{transform:translateY(2px) scale(.95);box-shadow:0 2px 0 ${palette.ink}}
    .ssp-photo-trigger:focus-visible{outline:3px solid ${palette.candy};outline-offset:2px}

    body.ssp-photo-on .ssp-photo-trigger,
    body.ssp-photo-on .ssp-hud,
    body.ssp-photo-on .ssp-item-bar,
    body.ssp-photo-on .ssp-roll-wrap,
    body.ssp-photo-on .ssp-prize-hint,
    body.ssp-photo-on .ssp-tip,
    body.ssp-photo-on .ssp-feedback-root,
    body.ssp-photo-on [aria-label="Pause"],
    body.ssp-photo-on [aria-label="Look around the board"],
    body.ssp-photo-on [aria-label="Roll the dice"],
    body.ssp-maplook-on .ssp-photo-trigger{display:none!important}

    .ssp-photo-notice{position:fixed;right:20px;top:16px;z-index:92;
      padding:7px 14px;border-radius:14px;border:3px solid ${palette.ink};
      background:${palette.sun};color:${palette.ink};font-family:Fredoka,sans-serif;
      font-size:13.5px;font-weight:700;box-shadow:0 4px 0 ${palette.ink};
      opacity:0;transform:translateY(-8px);pointer-events:none;
      transition:opacity .18s ease-out,transform .2s cubic-bezier(.34,1.56,.64,1)}
    .ssp-photo-notice.is-on{opacity:1;transform:translateY(0)}

    .ssp-photo-grid{position:fixed;inset:0;z-index:80;pointer-events:none;display:none}
    .ssp-photo-grid.is-on{display:block}
    .ssp-photo-grid::before,.ssp-photo-grid::after{content:"";position:absolute;inset:0}
    .ssp-photo-grid::before{background:linear-gradient(to right,transparent 33.2%,rgba(255,246,229,.34) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,246,229,.34) 66.6%,transparent 66.8%)}
    .ssp-photo-grid::after{background:linear-gradient(to bottom,transparent 33.2%,rgba(255,246,229,.34) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,246,229,.34) 66.6%,transparent 66.8%)}

    .ssp-photo-shutter{position:fixed;inset:0;z-index:120;background:${palette.white};
      opacity:0;pointer-events:none;transition:opacity .26s ease-out}
    .ssp-photo-shutter.is-flash{opacity:.88;transition:none}

    .ssp-photo-badge{position:fixed;left:20px;top:16px;z-index:86;display:none;
      padding:6px 14px;border-radius:14px;border:3px solid ${palette.ink};
      background:rgba(43,29,78,.88);color:${palette.cream};font-family:Fredoka,sans-serif;
      font-size:14px;font-weight:700;letter-spacing:.3px;align-items:center;gap:10px}
    body.ssp-photo-on .ssp-photo-badge{display:flex}
    .ssp-photo-badge__hint{font-size:12px;font-weight:500;opacity:.85}

    .ssp-photo-dock-wrap{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);
      z-index:90;display:none;flex-direction:column;align-items:center;gap:6px;
      max-width:min(940px,95vw);font-family:Fredoka,sans-serif;
      transition:transform .2s cubic-bezier(.16,1,.3,1)}
    body.ssp-photo-on .ssp-photo-dock-wrap{display:flex}
    .ssp-photo-dock-wrap.is-collapsed .ssp-photo-dock{display:none}

    .ssp-photo-collapse{padding:5px 14px;border-radius:12px;border:2.5px solid ${palette.ink};
      background:rgba(43,29,78,.9);color:${palette.cream};font-family:inherit;
      font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
    .ssp-photo-collapse:hover{background:${palette.berry}}

    .ssp-photo-dock{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;
      padding:10px 14px;border-radius:20px;border:3.5px solid ${palette.ink};
      background:rgba(43,29,78,.92);color:${palette.cream};box-shadow:0 6px 0 ${palette.ink}}
    .ssp-photo-group{display:flex;align-items:center;gap:4px;padding:3px;
      background:rgba(255,246,229,.1);border-radius:12px}
    .ssp-photo-seg{padding:6px 10px;border-radius:9px;border:none;background:transparent;
      color:${palette.cream};font-family:inherit;font-size:12.5px;font-weight:700;
      cursor:pointer;white-space:nowrap;min-height:34px;transition:background .12s ease-out,color .12s ease-out}
    .ssp-photo-seg:hover{background:rgba(255,246,229,.16)}
    .ssp-photo-seg.is-on{background:${palette.sun};color:${palette.ink}}

    .ssp-photo-act{padding:7px 13px;border-radius:12px;border:2.5px solid ${palette.ink};
      background:${palette.cream};color:${palette.ink};font-family:inherit;
      font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;min-height:38px;
      box-shadow:0 3px 0 ${palette.ink};transition:transform .12s ease-out}
    .ssp-photo-act:hover{transform:translateY(-1px)}
    .ssp-photo-act:active{transform:translateY(1px);box-shadow:0 1px 0 ${palette.ink}}
    .ssp-photo-act--snap{background:${palette.sun};padding:7px 18px}
    .ssp-photo-act--exit{background:${palette.candy};color:${palette.cream}}
    .ssp-photo-optics{display:none;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;
      width:100%;padding-top:8px;border-top:1.5px solid rgba(255,246,229,.18)}
    .ssp-photo-optics.is-open{display:flex}
    .ssp-photo-opt-field{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;
      font-variant-numeric:tabular-nums;color:${palette.cream}}
    .ssp-photo-opt-range{width:84px;accent-color:${palette.sun};cursor:pointer}
  `;
  document.head.appendChild(s);
}

export interface PhotoModeDeps {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  chars: Character[];
  getDefaultLook(): THREE.Vector3;
  setLightingOverride(mode: PhotoLightingOverride): void;
  canOpen(): boolean;
  onActiveChange?(active: boolean): void;
}

export interface PhotoModeHandle {
  isActive(): boolean;
  enter(): void;
  exit(): void;
  update(dt: number): void;
  dispose(): void;
}

export function installPhotoMode(deps: PhotoModeDeps): PhotoModeHandle {
  injectStyles();

  let active = false;
  let collapsed = false;
  let gridOn = false;
  let filterId: PhotoFilterId = "classic";
  let lightOverride: PhotoLightingOverride = "live";
  let controls: OrbitControls | null = null;

  const savedCamPos = new THREE.Vector3();
  const savedCamQuat = new THREE.Quaternion();
  const savedFov = { value: 45 };

  // Corner trigger button
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "ssp-photo-trigger";
  trigger.textContent = "📷";
  trigger.title = "Live 3D Photo Mode (P)";
  trigger.setAttribute("aria-label", "Open Live 3D Photo Mode");
  trigger.dataset.sspPhotoBtn = "1";

  // Viewfinder rule-of-thirds grid + shutter flash + minimal corner indicator
  const grid = document.createElement("div");
  grid.className = "ssp-photo-grid";
  const shutter = document.createElement("div");
  shutter.className = "ssp-photo-shutter";
  const badge = document.createElement("div");
  badge.className = "ssp-photo-badge";
  badge.innerHTML = `<span>Photo Mode</span><span class="ssp-photo-badge__hint">Drag to orbit · Scroll to zoom · H hide controls</span>`;

  const notice = document.createElement("div");
  notice.className = "ssp-photo-notice";
  let noticeTimer = 0;
  const flashNotice = (msg: string): void => {
    notice.textContent = msg;
    notice.classList.add("is-on");
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => notice.classList.remove("is-on"), 2600);
  };

  // Collapsible bottom dock
  const wrap = document.createElement("div");
  wrap.className = "ssp-photo-dock-wrap";
  wrap.dataset.sspPhotoDock = "1";

  const collapseBtn = document.createElement("button");
  collapseBtn.type = "button";
  collapseBtn.className = "ssp-photo-collapse";
  collapseBtn.textContent = "▾ Hide Controls";
  collapseBtn.addEventListener("click", () => {
    collapsed = !collapsed;
    wrap.classList.toggle("is-collapsed", collapsed);
    collapseBtn.textContent = collapsed ? "▴ Show Controls" : "▾ Hide Controls";
  });

  const dock = document.createElement("div");
  dock.className = "ssp-photo-dock";

  // Lighting segmented group
  const lightGroup = document.createElement("div");
  lightGroup.className = "ssp-photo-group";
  const lightButtons: Array<{ id: PhotoLightingOverride; el: HTMLButtonElement }> = [];
  const lights: Array<{ id: PhotoLightingOverride; label: string }> = [
    { id: "live", label: "Live" },
    { id: "day", label: "Day" },
    { id: "dusk", label: "Dusk" },
    { id: "night", label: "Night" },
  ];
  for (const l of lights) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ssp-photo-seg${l.id === lightOverride ? " is-on" : ""}`;
    b.textContent = l.label;
    b.addEventListener("click", () => {
      lightOverride = l.id;
      deps.setLightingOverride(l.id);
      lightButtons.forEach((x) => x.el.classList.toggle("is-on", x.id === lightOverride));
      audio.sfx.play("pop");
    });
    lightGroup.appendChild(b);
    lightButtons.push({ id: l.id, el: b });
  }

  // Filter segmented group
  const filterGroup = document.createElement("div");
  filterGroup.className = "ssp-photo-group";
  const filterButtons: Array<{ id: PhotoFilterId; el: HTMLButtonElement }> = [];
  const applyCanvasFilter = (): void => {
    const spec = PHOTO_FILTERS.find((f) => f.id === filterId) ?? PHOTO_FILTERS[0];
    deps.renderer.domElement.style.filter = active ? spec.cssFilter : "";
  };
  for (const f of PHOTO_FILTERS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ssp-photo-seg${f.id === filterId ? " is-on" : ""}`;
    b.textContent = f.label;
    b.addEventListener("click", () => {
      filterId = f.id;
      applyCanvasFilter();
      filterButtons.forEach((x) => x.el.classList.toggle("is-on", x.id === filterId));
      audio.sfx.play("pop");
    });
    filterGroup.appendChild(b);
    filterButtons.push({ id: f.id, el: b });
  }

  // Action buttons: Grid, Pose All, Reset View, Snap Photo, Exit
  const gridBtn = document.createElement("button");
  gridBtn.type = "button";
  gridBtn.className = "ssp-photo-act";
  gridBtn.textContent = "Grid";
  gridBtn.addEventListener("click", () => {
    gridOn = !gridOn;
    grid.classList.toggle("is-on", gridOn);
    gridBtn.style.background = gridOn ? palette.bubble : palette.cream;
    audio.sfx.play("pop");
  });

  const poseBtn = document.createElement("button");
  poseBtn.type = "button";
  poseBtn.className = "ssp-photo-act";
  poseBtn.textContent = "Pose All";
  poseBtn.addEventListener("click", () => {
    deps.chars.forEach((c) => c.anim.cheer());
    audio.sfx.play("fanfare.win");
  });

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "ssp-photo-act";
  resetBtn.textContent = "Reset View";
  resetBtn.addEventListener("click", () => {
    if (!controls) return;
    deps.camera.position.copy(savedCamPos);
    controls.target.copy(deps.getDefaultLook());
    controls.update();
    audio.sfx.play("pop");
  });

  const snapBtn = document.createElement("button");
  snapBtn.type = "button";
  snapBtn.className = "ssp-photo-act ssp-photo-act--snap";
  snapBtn.textContent = "Snap Photo";
  snapBtn.dataset.sspPhotoSnap = "1";

  const exitBtn = document.createElement("button");
  exitBtn.type = "button";
  exitBtn.className = "ssp-photo-act ssp-photo-act--exit";
  exitBtn.textContent = "Done";
  exitBtn.dataset.sspPhotoExit = "1";

  const opticsBtn = document.createElement("button");
  opticsBtn.type = "button";
  opticsBtn.className = "ssp-photo-act";
  opticsBtn.textContent = "Optics";

  const opticsRow = document.createElement("div");
  opticsRow.className = "ssp-photo-optics";
  let opticsOpen = false;
  opticsBtn.addEventListener("click", () => {
    opticsOpen = !opticsOpen;
    opticsRow.classList.toggle("is-open", opticsOpen);
    opticsBtn.style.background = opticsOpen ? palette.sun : palette.cream;
    audio.sfx.play("pop");
  });

  // Bokeh DOF toggle + Aperture
  const dofBtn = document.createElement("button");
  dofBtn.type = "button";
  dofBtn.className = `ssp-photo-seg${cameraState.dofEnabled ? " is-on" : ""}`;
  dofBtn.textContent = "Bokeh DOF";
  dofBtn.addEventListener("click", () => {
    const next = !cameraState.dofEnabled;
    updateCameraState({ dofEnabled: next });
    dofBtn.classList.toggle("is-on", next);
    audio.sfx.play("pop");
  });

  const makeOptSlider = (
    label: string,
    min: number,
    max: number,
    step: number,
    initial: number,
    fmt: (v: number) => string,
    onChange: (v: number) => void,
  ): HTMLDivElement => {
    const f = document.createElement("div");
    f.className = "ssp-photo-opt-field";
    const span = document.createElement("span");
    span.textContent = `${label} ${fmt(initial)}`;
    const inp = document.createElement("input");
    inp.type = "range";
    inp.className = "ssp-photo-opt-range";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(initial);
    inp.addEventListener("input", () => {
      const v = Number(inp.value);
      span.textContent = `${label} ${fmt(v)}`;
      onChange(v);
    });
    f.append(span, inp);
    return f;
  };

  const lutGroup = document.createElement("div");
  lutGroup.className = "ssp-photo-group";
  const lutButtons: Array<{ id: LutPresetId; el: HTMLButtonElement }> = [];
  for (const l of LUT_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ssp-photo-seg${l.id === cameraState.lutPreset ? " is-on" : ""}`;
    b.textContent = l.label;
    b.addEventListener("click", () => {
      updateCameraState({ lutPreset: l.id, lutStrength: l.id === "neutral" ? 0 : 0.85 });
      lutButtons.forEach((x) => x.el.classList.toggle("is-on", x.id === l.id));
      audio.sfx.play("pop");
    });
    lutGroup.appendChild(b);
    lutButtons.push({ id: l.id, el: b });
  }

  opticsRow.append(
    dofBtn,
    makeOptSlider("f/", 1.4, 11, 0.2, cameraState.aperture, (v) => v.toFixed(1), (aperture) =>
      updateCameraState({ aperture }),
    ),
    makeOptSlider("WB", 3200, 8800, 100, cameraState.whiteBalanceK, (v) => `${Math.round(v)}K`, (whiteBalanceK) =>
      updateCameraState({ whiteBalanceK }),
    ),
    makeOptSlider("Wet", 0, 1, 0.05, surfaceState.wetness, (v) => `${Math.round(v * 100)}%`, (wetness) =>
      updateSurfaceState({ wetness }),
    ),
    makeOptSlider("Snow", 0, 1, 0.05, surfaceState.snowDust, (v) => `${Math.round(v * 100)}%`, (snowDust) =>
      updateSurfaceState({ snowDust }),
    ),
    lutGroup,
  );

  dock.append(lightGroup, filterGroup, opticsBtn, gridBtn, poseBtn, resetBtn, snapBtn, exitBtn, opticsRow);
  wrap.append(collapseBtn, dock);
  document.body.append(trigger, grid, shutter, badge, notice, wrap);

  const snapPhoto = async (): Promise<void> => {
    // Shutter flash + audio feedback
    shutter.classList.add("is-flash");
    requestAnimationFrame(() => shutter.classList.remove("is-flash"));
    audio.sfx.play("pop");

    // Render synchronously right before canvas capture so the drawing buffer has full cinematic grading
    const pipe = getCameraPipeline();
    if (pipe && pipe.shouldRun()) {
      pipe.render(deps.scene, deps.camera, 1 / 60);
    } else {
      deps.renderer.render(deps.scene, deps.camera);
    }
    const src = deps.renderer.domElement;
    const w = Math.min(960, src.width || 960);
    const h = Math.round(w * ((src.height || 600) / Math.max(1, src.width || 960)));
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    const spec = PHOTO_FILTERS.find((f) => f.id === filterId) ?? PHOTO_FILTERS[0];
    ctx.filter = spec.cssFilter;
    ctx.drawImage(src, 0, 0, w, h);
    ctx.filter = "none";

    // Crisp postcard frame border + corner stamp
    ctx.strokeStyle = spec.border;
    ctx.lineWidth = Math.max(8, Math.round(w * 0.014));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    const board = activeBoard();
    ctx.fillStyle = "rgba(43, 29, 78, 0.84)";
    const tagH = 32;
    ctx.fillRect(16, h - tagH - 16, 280, tagH);
    ctx.fillStyle = palette.cream;
    ctx.font = "700 15px Fredoka, sans-serif";
    ctx.fillText(`SUPER STAR PARTY · ${board.name} · Turn ${match.turn}`, 26, h - 27);

    const dataUrl = out.toDataURL("image/jpeg", 0.84);
    const saved = await savePhoto({
      boardId: board.id,
      boardName: board.name,
      turn: match.turn,
      timePhase: lightOverride,
      filterId,
      caption: `${board.name} — Turn ${match.turn}`,
      dataUrl,
    });

    const prog = recordPhotoTaken();
    const stickerNote = prog.unlockedStickers.length > 0
      ? ` · +${prog.unlockedStickers[0].title}!`
      : "";
    flashNotice(`📸 Saved to Party Club Photo Album${stickerNote}`);
    for (const st of prog.unlockedStickers) {
      ui.toast(`${st.icon} Sticker Unlocked: ${st.title} (+${st.ticketReward} Tickets!)`, { durationMs: 3400 });
    }
    // Keep reference accessible for quick download if user shifts+clicks snap
    (snapBtn as unknown as { _lastPhoto?: typeof saved })._lastPhoto = saved;
  };

  snapBtn.addEventListener("click", (e) => {
    void snapPhoto().then(() => {
      if (e.shiftKey) {
        const last = (snapBtn as unknown as { _lastPhoto?: Parameters<typeof downloadPhotoPng>[0] })._lastPhoto;
        if (last) downloadPhotoPng(last);
      }
    });
  });

  const enter = (): void => {
    if (active || !deps.canOpen()) return;
    active = true;
    collapsed = false;
    wrap.classList.remove("is-collapsed");
    collapseBtn.textContent = "▾ Hide Controls";

    savedCamPos.copy(deps.camera.position);
    savedCamQuat.copy(deps.camera.quaternion);
    savedFov.value = deps.camera.fov;

    controls = new OrbitControls(deps.camera, deps.renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = 0.18;
    controls.minDistance = 7;
    controls.maxDistance = 44;
    controls.target.copy(deps.getDefaultLook());
    controls.update();

    document.body.classList.add("ssp-photo-on");
    applyCanvasFilter();
    deps.onActiveChange?.(true);
    audio.sfx.play("pop");
  };

  const exit = (): void => {
    if (!active) return;
    active = false;
    controls?.dispose();
    controls = null;

    deps.camera.position.copy(savedCamPos);
    deps.camera.quaternion.copy(savedCamQuat);
    deps.camera.fov = savedFov.value;
    deps.camera.updateProjectionMatrix();

    lightOverride = "live";
    deps.setLightingOverride("live");
    lightButtons.forEach((x) => x.el.classList.toggle("is-on", x.id === "live"));

    deps.renderer.domElement.style.filter = "";
    grid.classList.remove("is-on");
    gridOn = false;
    gridBtn.style.background = palette.cream;
    document.body.classList.remove("ssp-photo-on");
    deps.onActiveChange?.(false);
    audio.sfx.play("ui.back");
  };

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    enter();
  });
  exitBtn.addEventListener("click", () => exit());

  const onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "p" || e.key === "P") {
      e.preventDefault();
      if (active) exit();
      else enter();
    } else if (active && e.key === "Escape") {
      e.preventDefault();
      exit();
    } else if (active && (e.key === "h" || e.key === "H")) {
      e.preventDefault();
      collapsed = !collapsed;
      wrap.classList.toggle("is-collapsed", collapsed);
      collapseBtn.textContent = collapsed ? "▴ Show Controls" : "▾ Hide Controls";
    } else if (active && e.key === " ") {
      e.preventDefault();
      void snapPhoto();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  const update = (_dt: number): void => {
    if (active && controls) {
      controls.update();
    }
  };

  const dispose = (): void => {
    if (active) exit();
    window.clearTimeout(noticeTimer);
    window.removeEventListener("keydown", onKeyDown);
    trigger.remove();
    grid.remove();
    shutter.remove();
    badge.remove();
    notice.remove();
    wrap.remove();
  };

  return {
    isActive: () => active,
    enter,
    exit,
    update,
    dispose,
  };
}
