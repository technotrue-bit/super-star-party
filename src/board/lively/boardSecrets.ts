/**
 * SUPER STAR PARTY — Discoverable Interactive 3D Board Secrets & Environmental Storytelling.
 *
 * Places 4 charming raycastable secret props on each board (12 total across
 * Fizzy Fairground, Bubble Gum Mall, and The Cruise Ship). Tapping/clicking a
 * secret bounces the prop, bursts confetti, plays a chime, shows a 1-line
 * environmental lore story, and awards local Star Tickets & Stickers.
 *
 * Zero gameplay RNG draws; uses invisible proxy hit spheres for crisp raycasting.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import type { BoardId } from "../registry";
import type { BoardScene } from "../boardScene";
import { recordSecretDiscovery } from "../../game/profile";
import { audio } from "../../audio/audioEngine";
import { ui } from "../../ui/kit";

export interface BoardSecretDef {
  id: string;
  boardId: BoardId;
  name: string;
  icon: string;
  lore: string;
  /** Anchor near a space index + local world offset [dx, dy, dz]. */
  anchorSpace: number;
  offset: readonly [number, number, number];
  kind: "duck" | "gumball" | "bell" | "vane" | "bear" | "arcade" | "ball" | "compass";
}

export const BOARD_SECRETS: readonly BoardSecretDef[] = [
  // Fizzy Fairground (4)
  {
    id: "ff_duck",
    boardId: "fizzy-fairground",
    name: "Lucky Pond Duck",
    icon: "🦆",
    lore: "Squeak! The fairground's founding mascot still guards the fountain.",
    anchorSpace: 3,
    offset: [2.8, 0, -2.1],
    kind: "duck",
  },
  {
    id: "ff_gumball",
    boardId: "fizzy-fairground",
    name: "Winking Gumball Jar",
    icon: "🍬",
    lore: "Fizzy Barker swears the pink ones bring double-six luck.",
    anchorSpace: 10,
    offset: [-2.6, 0, -2.4],
    kind: "gumball",
  },
  {
    id: "ff_bell",
    boardId: "fizzy-fairground",
    name: "Funhouse Brass Bell",
    icon: "🔔",
    lore: "Clang! Ringing it twice is said to wake the cheering Fizzlings.",
    anchorSpace: 22,
    offset: [2.5, 0, 2.3],
    kind: "bell",
  },
  {
    id: "ff_vane",
    boardId: "fizzy-fairground",
    name: "Starlight Weathervane",
    icon: "🌟",
    lore: "Always spins toward whichever lane holds the Grand Prize Balloon.",
    anchorSpace: 34,
    offset: [-2.7, 0, 2.2],
    kind: "vane",
  },

  // Bubble Gum Mall (4)
  {
    id: "mall_bear",
    boardId: "bubble-gum-mall",
    name: "Atrium Gummy Bear",
    icon: "🧸",
    lore: "Hand-sculpted from 400 pounds of strawberry taffy for opening day.",
    anchorSpace: 2,
    offset: [2.4, 0, -2.2],
    kind: "bear",
  },
  {
    id: "mall_arcade",
    boardId: "bubble-gum-mall",
    name: "Retro Star Cabinet",
    icon: "🕹️",
    lore: "The high-score screen still reads PIP — 99,990 points!",
    anchorSpace: 14,
    offset: [-2.5, 0, 2.0],
    kind: "arcade",
  },
  {
    id: "mall_gumball",
    boardId: "bubble-gum-mall",
    name: "VIP Mezzanine Dispenser",
    icon: "🫧",
    lore: "Top-floor shoppers toss spare coins here for sweet luck.",
    anchorSpace: 26,
    offset: [2.4, 0, 2.1],
    kind: "gumball",
  },
  {
    id: "mall_bell",
    boardId: "bubble-gum-mall",
    name: "Flash-Sale Desk Bell",
    icon: "🛎️",
    lore: "Ding! Rumor says the mall announcer hides behind this counter.",
    anchorSpace: 36,
    offset: [-2.4, 0, -2.0],
    kind: "bell",
  },

  // The Cruise Ship (4)
  {
    id: "cruise_bell",
    boardId: "cruise-ship",
    name: "Captain's Brass Bell",
    icon: "⚓",
    lore: "Polished every sunrise before the Sea Report goes out.",
    anchorSpace: 4,
    offset: [2.3, 0, -2.0],
    kind: "bell",
  },
  {
    id: "cruise_ball",
    boardId: "cruise-ship",
    name: "Lido Beach Ball",
    icon: "🏖️",
    lore: "Bounced all the way from Fizzy Fairground on a tailwind!",
    anchorSpace: 15,
    offset: [-2.4, 0, 2.0],
    kind: "ball",
  },
  {
    id: "cruise_duck",
    boardId: "cruise-ship",
    name: "Stowaway Rubber Duck",
    icon: "🛟",
    lore: "Always wears an invisible life vest on choppy-sea rounds.",
    anchorSpace: 26,
    offset: [2.4, 0, 2.0],
    kind: "duck",
  },
  {
    id: "cruise_compass",
    boardId: "cruise-ship",
    name: "Starlight Deck Compass",
    icon: "🧭",
    lore: "Points straight to the next Grand Prize harbor.",
    anchorSpace: 36,
    offset: [-2.3, 0, -2.0],
    kind: "compass",
  },
];

let lazyGradient: THREE.DataTexture | null = null;
function secretGradient(): THREE.DataTexture {
  if (!lazyGradient) {
    const data = new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
    lazyGradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    lazyGradient.minFilter = THREE.NearestFilter;
    lazyGradient.magFilter = THREE.NearestFilter;
    lazyGradient.needsUpdate = true;
  }
  return lazyGradient;
}

function matToon(color: string): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ gradientMap: secretGradient(), color });
}

function buildSecretModel(kind: BoardSecretDef["kind"]): THREE.Group {
  const g = new THREE.Group();
  const gold = matToon(palette.sun);
  const candy = matToon(palette.candy);
  const bubble = matToon(palette.bubble);
  const cream = matToon(palette.cream);
  const ink = matToon(palette.ink);
  const mint = matToon(palette.mint);
  const lava = matToon(palette.lava);

  // Subtle glowing signifier base ring so keen-eyed players spot interactive curiosities
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.82, 20),
    new THREE.MeshBasicMaterial({ color: palette.sun, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.name = "secret-ring";
  g.add(ring);

  if (kind === "duck") {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), gold);
    body.position.set(0, 0.42, 0);
    body.scale.set(1, 0.85, 1.25);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), gold);
    head.position.set(0, 0.82, 0.22);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.26, 8), lava);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.79, 0.52);
    g.add(body, head, beak);
  } else if (kind === "gumball") {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.55, 12), lava);
    base.position.y = 0.28;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), bubble);
    globe.position.y = 0.88;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 12), gold);
    cap.position.y = 1.32;
    const gum = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), candy);
    gum.position.set(0.14, 0.84, 0.24);
    g.add(base, globe, cap, gum);
  } else if (kind === "bell") {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.1, 10), ink);
    post.position.y = 0.55;
    const bell = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.52, 14), gold);
    bell.position.y = 1.02;
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), lava);
    clapper.position.y = 0.72;
    g.add(post, bell, clapper);
  } else if (kind === "vane") {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.25, 10), cream);
    pole.position.y = 0.62;
    const arrow = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.12), candy);
    arrow.position.y = 1.25;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gold);
    star.position.y = 1.52;
    g.add(pole, arrow, star);
  } else if (kind === "bear") {
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), candy);
    torso.position.y = 0.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), candy);
    head.position.y = 0.94;
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), candy);
    earL.position.set(-0.22, 1.2, 0);
    const earR = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), candy);
    earR.position.set(0.22, 1.2, 0);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.12), mint);
    bow.position.set(0, 0.72, 0.34);
    g.add(torso, head, earL, earR, bow);
  } else if (kind === "arcade") {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.15, 0.56), ink);
    cab.position.y = 0.58;
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.4, 0.08), bubble);
    screen.position.set(0, 0.82, 0.27);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.1), gold);
    marquee.position.set(0, 1.1, 0.27);
    const stick = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), candy);
    stick.position.set(-0.14, 0.56, 0.34);
    g.add(cab, screen, marquee, stick);
  } else if (kind === "ball") {
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), cream);
    sphere.position.y = 0.48;
    const stripeA = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.07, 8, 18), candy);
    stripeA.position.y = 0.48;
    const stripeB = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.07, 8, 18), bubble);
    stripeB.position.y = 0.48;
    stripeB.rotation.y = Math.PI / 2;
    g.add(sphere, stripeA, stripeB);
  } else {
    // compass
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 0.72, 12), cream);
    ped.position.y = 0.36;
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16), gold);
    dial.position.y = 0.78;
    const needle = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.62, 4), lava);
    needle.rotation.x = Math.PI / 2;
    needle.position.y = 0.9;
    g.add(ped, dial, needle);
  }

  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name !== "secret-ring") {
      m.castShadow = true;
    }
  });
  return g;
}

export interface BoardSecretsHandle {
  update(dt: number): void;
  dispose(): void;
}

export function createBoardSecrets(
  scene: THREE.Scene,
  camera: THREE.Camera,
  domElement: HTMLElement,
  boardId: BoardId,
  board: BoardScene,
  canInteract: () => boolean,
): BoardSecretsHandle {
  const defs = BOARD_SECRETS.filter((s) => s.boardId === boardId);
  const root = new THREE.Group();
  root.name = "ssp-board-secrets";
  scene.add(root);

  interface SecretActor {
    def: BoardSecretDef;
    group: THREE.Group;
    hitMesh: THREE.Mesh;
    baseY: number;
    bounceT: number;
  }

  const actors: SecretActor[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const hitGeo = new THREE.SphereGeometry(1.1, 8, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  for (const def of defs) {
    const anchor = board.spaceWorldPos(def.anchorSpace);
    const group = buildSecretModel(def.kind);
    const wx = anchor.x + def.offset[0];
    const wy = anchor.y + def.offset[1];
    const wz = anchor.z + def.offset[2];
    group.position.set(wx, wy, wz);
    root.add(group);

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.set(wx, wy + 0.7, wz);
    hitMesh.userData.secretId = def.id;
    root.add(hitMesh);
    hitMeshes.push(hitMesh);

    actors.push({ def, group, hitMesh, baseY: wy, bounceT: 0 });
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let lastMoveCheck = 0;

  const setPointerFromEvent = (e: PointerEvent): boolean => {
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!canInteract()) return;
    const now = performance.now();
    if (now - lastMoveCheck < 75) return;
    lastMoveCheck = now;
    if (!setPointerFromEvent(e)) return;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    domElement.style.cursor = hits.length > 0 ? "pointer" : "";
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (!canInteract() || e.button !== 0) return;
    if (!setPointerFromEvent(e)) return;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    if (hits.length === 0) return;
    const sid = hits[0].object.userData.secretId as string | undefined;
    const actor = actors.find((a) => a.def.id === sid);
    if (!actor) return;

    actor.bounceT = 0.85;
    audio.sfx.play("happening.magic");
    ui.confettiBurst(e.clientX, e.clientY, { count: 28, sound: null });

    const res = recordSecretDiscovery(boardId, actor.def.id);
    if (res.isNew) {
      ui.toast(`${actor.def.icon} Secret Found: ${actor.def.name}! (+8 Tickets) — ${actor.def.lore}`, {
        durationMs: 4200,
      });
      for (const st of res.unlockedStickers) {
        ui.toast(`${st.icon} Sticker Unlocked: ${st.title} (+${st.ticketReward} Tickets!)`, {
          durationMs: 3600,
        });
      }
    } else {
      ui.toast(`${actor.def.icon} ${actor.def.name}: ${actor.def.lore}`, { durationMs: 3000 });
    }
  };

  domElement.addEventListener("pointermove", onPointerMove);
  domElement.addEventListener("pointerdown", onPointerDown);

  let clock = 0;

  const update = (dt: number): void => {
    clock += dt;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.bounceT > 0) {
        a.bounceT = Math.max(0, a.bounceT - dt);
        const u = a.bounceT / 0.85;
        const hop = Math.sin(u * Math.PI * 2) * 0.45 * u;
        a.group.position.y = a.baseY + Math.max(0, hop);
        a.group.rotation.y += dt * 9.5;
        const sc = 1 + Math.sin(u * Math.PI) * 0.24;
        a.group.scale.setScalar(sc);
      } else {
        a.group.position.y = a.baseY + Math.sin(clock * 2.1 + i * 1.4) * 0.06;
        a.group.rotation.y += dt * 0.45;
        a.group.scale.setScalar(1);
      }
    }
  };

  const dispose = (): void => {
    domElement.removeEventListener("pointermove", onPointerMove);
    domElement.removeEventListener("pointerdown", onPointerDown);
    domElement.style.cursor = "";
    const geos = new Set<THREE.BufferGeometry>([hitGeo]);
    const mats = new Set<THREE.Material>([hitMat]);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry) geos.add(m.geometry);
      if (Array.isArray(m.material)) m.material.forEach((mm) => mats.add(mm));
      else if (m.material) mats.add(m.material);
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    root.removeFromParent();
  };

  return { update, dispose };
}
