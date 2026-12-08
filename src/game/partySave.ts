/**
 * SUPER STAR PARTY — Solo Party Resume (3-slot localStorage persistence).
 *
 * Uses its OWN storage key (`ssp.partySaves.v1`) so existing settings keys
 * (`ssp.musicVolume`, `ssp.sfxVolume`, `ssp.speed`, `ssp.board`, `ssp.turns`,
 * `ssp.tipsSeen`, etc.) are NEVER modified or collided with.
 *
 * Online matches are never auto-saved here (multiplayer stays parked).
 * Snapshot capture is purely visual (canvas readback, zero gameplay RNG draws).
 */
import type * as THREE from "three";
import { match, restoreMatchState, type MatchState } from "../core/game";
import { rng } from "../core/rng";
import { BOARDS, type BoardId } from "../board/registry";

export const PARTY_SAVES_KEY = "ssp.partySaves.v1";
export const MAX_SAVE_SLOTS = 3;

export interface PartySavePlayerSummary {
  id: number;
  name: string;
  kind: string;
  stars: number;
  coins: number;
  you: boolean;
}

export interface PartySaveSlot {
  version: 1;
  slotId: 0 | 1 | 2;
  savedAt: number;
  boardId: BoardId;
  boardName: string;
  turn: number;
  totalTurns: number;
  seed: number;
  rngDraws: number;
  match: MatchState;
  /** Compact JPEG data URL of the board when the player quit (or null in headless/node). */
  snapshotDataUrl: string | null;
  summary: PartySavePlayerSummary[];
}

interface PartySaveStore {
  version: 1;
  slots: Array<PartySaveSlot | null>;
}

/** Remember which save slot the currently active solo party is bound to (in-session). */
let activeSaveSlotId: 0 | 1 | 2 | null = null;

export function getActiveSaveSlot(): 0 | 1 | 2 | null {
  return activeSaveSlotId;
}

export function setActiveSaveSlot(slotId: 0 | 1 | 2 | null): void {
  activeSaveSlotId = slotId;
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function emptySlots(): Array<PartySaveSlot | null> {
  return [null, null, null];
}

function cloneMatchState(src: MatchState): MatchState {
  const copy = JSON.parse(JSON.stringify(src)) as MatchState;
  delete copy.resumedFromSave;
  return copy;
}

function readStore(): PartySaveStore {
  const ls = safeStorage();
  if (!ls) return { version: 1, slots: emptySlots() };
  try {
    const raw = ls.getItem(PARTY_SAVES_KEY);
    if (!raw) return { version: 1, slots: emptySlots() };
    const parsed = JSON.parse(raw) as Partial<PartySaveStore>;
    const out = emptySlots();
    if (Array.isArray(parsed.slots)) {
      for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
        const s = parsed.slots[i];
        if (s && s.version === 1 && s.match && Array.isArray(s.match.players) && s.match.players.length > 0) {
          out[i] = { ...s, slotId: i as 0 | 1 | 2 };
        }
      }
    }
    return { version: 1, slots: out };
  } catch {
    return { version: 1, slots: emptySlots() };
  }
}

function writeStore(store: PartySaveStore): boolean {
  const ls = safeStorage();
  if (!ls) return false;
  try {
    ls.setItem(PARTY_SAVES_KEY, JSON.stringify(store));
    return true;
  } catch {
    // Quota exceeded — retry without thumbnails so the save data itself succeeds.
    try {
      const slim: PartySaveStore = {
        version: 1,
        slots: store.slots.map((s) => (s ? { ...s, snapshotDataUrl: null } : null)),
      };
      ls.setItem(PARTY_SAVES_KEY, JSON.stringify(slim));
      return true;
    } catch {
      return false;
    }
  }
}

/** Return all 3 slots (null for empty slots). */
export function listPartySaves(): Array<PartySaveSlot | null> {
  return readStore().slots;
}

/** True when at least one saved solo party exists. */
export function hasAnyPartySave(): boolean {
  return listPartySaves().some((s) => s !== null);
}

/** Return the first free slot index (0..2), or null if all 3 slots are full. */
export function findFreeSaveSlot(): 0 | 1 | 2 | null {
  const slots = listPartySaves();
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    if (slots[i] === null) return i as 0 | 1 | 2;
  }
  return null;
}

/**
 * Determine which slot an automatic save should target:
 * - If this match is already bound to a slot, reuse that slot.
 * - Otherwise pick the first empty slot (0..2).
 * - If all 3 slots are occupied by OTHER parties, return null so the UI
 *   asks the user which slot to overwrite instead of silently erasing one!
 */
export function resolveAutoSaveSlot(boundSlot: 0 | 1 | 2 | null = activeSaveSlotId): 0 | 1 | 2 | null {
  if (boundSlot !== null && boundSlot >= 0 && boundSlot < MAX_SAVE_SLOTS) {
    return boundSlot;
  }
  return findFreeSaveSlot();
}

/**
 * Capture a compact 320x200 JPEG snapshot of the live Three.js board canvas.
 * Purely visual — zero gameplay RNG draws, safe to return null in headless tests.
 */
export function captureBoardSnapshotDataUrl(
  renderer?: THREE.WebGLRenderer | null,
  scene?: THREE.Scene | null,
  camera?: THREE.Camera | null,
): string | null {
  if (!renderer || typeof document === "undefined") return null;
  try {
    if (scene && camera) {
      renderer.render(scene, camera);
    }
    const src = renderer.domElement;
    if (!src || src.width === 0 || src.height === 0) return null;
    const thumb = document.createElement("canvas");
    thumb.width = 320;
    thumb.height = 200;
    const ctx = thumb.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL("image/jpeg", 0.68);
  } catch {
    return null;
  }
}

/** Save the current in-progress match into `slotId` (0..2). */
export function saveCurrentPartyToSlot(
  slotId: 0 | 1 | 2,
  snapshotDataUrl: string | null = null,
  now = Date.now(),
): PartySaveSlot | null {
  if (match.players.length === 0 || match.phase === "ended" || match.phase === "results") {
    return null;
  }
  const store = readStore();
  const snap = cloneMatchState(match);
  // Resume cleanly at the current player's dice/turn boundary if saved mid-hop or mid-effect.
  if (snap.phase === "moving" || snap.phase === "space-effect") {
    snap.phase = "dice";
  }
  const boardDef = BOARDS[snap.boardId];
  const slot: PartySaveSlot = {
    version: 1,
    slotId,
    savedAt: now,
    boardId: snap.boardId,
    boardName: boardDef?.name ?? snap.boardId,
    turn: snap.turn,
    totalTurns: snap.totalTurns,
    seed: rng.seed,
    rngDraws: rng.draws,
    match: snap,
    snapshotDataUrl,
    summary: snap.players.map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      stars: p.stars,
      coins: p.coins,
      you: p.controller === "local",
    })),
  };
  store.slots[slotId] = slot;
  if (!writeStore(store)) return null;
  activeSaveSlotId = slotId;
  return slot;
}

/** Delete a saved slot (e.g. from the Party Resume picker or when a saved match finishes). */
export function deletePartySave(slotId: 0 | 1 | 2): void {
  const store = readStore();
  store.slots[slotId] = null;
  writeStore(store);
  if (activeSaveSlotId === slotId) activeSaveSlotId = null;
}

/**
 * Load a saved slot, restore the exact deterministic RNG stream (`seed` + `draws`),
 * and hydrate `match` (with `resumedFromSave = true`).
 */
export function loadAndRestorePartySave(slotId: 0 | 1 | 2): PartySaveSlot | null {
  const store = readStore();
  const slot = store.slots[slotId];
  if (!slot) return null;
  rng.restore(slot.seed, slot.rngDraws);
  restoreMatchState(cloneMatchState(slot.match));
  activeSaveSlotId = slotId;
  return slot;
}
