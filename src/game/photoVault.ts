/**
 * SUPER STAR PARTY — Local Photo Vault (IndexedDB with localStorage fallback).
 *
 * Stores up to 18 Live 3D Photo Mode snapshots completely locally in the user's
 * browser — zero sign-in, zero network uploads, instant PNG export.
 */

export interface PhotoRecord {
  id: string;
  createdAt: number;
  boardId: string;
  boardName: string;
  turn: number;
  timePhase: string;
  filterId: string;
  caption: string;
  favorite: boolean;
  dataUrl: string;
}

const DB_NAME = "ssp_photo_vault_v1";
const STORE_NAME = "photos";
const LS_FALLBACK_KEY = "ssp.photoVault.fallback.v1";
export const MAX_PHOTOS = 18;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallback(): PhotoRecord[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PhotoRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(list: PhotoRecord[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    /* ignore quota */
  }
}

export async function listPhotos(): Promise<PhotoRecord[]> {
  const db = await openDb();
  if (!db) {
    return readFallback().sort((a, b) => b.createdAt - a.createdAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as PhotoRecord[]) ?? [];
        rows.sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => resolve(readFallback());
    } catch {
      resolve(readFallback());
    }
  });
}

export async function savePhoto(
  input: Omit<PhotoRecord, "id" | "createdAt" | "favorite">,
): Promise<PhotoRecord> {
  const rec: PhotoRecord = {
    ...input,
    id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    favorite: false,
  };
  const existing = await listPhotos();
  const db = await openDb();
  if (!db) {
    const next = [rec, ...existing].slice(0, 8);
    writeFallback(next);
    return rec;
  }
  // Keep vault bounded cleanly (prefer keeping favorites when trimming)
  const toTrim: string[] = [];
  if (existing.length >= MAX_PHOTOS) {
    const nonFav = existing.filter((p) => !p.favorite);
    const victim = nonFav[nonFav.length - 1] ?? existing[existing.length - 1];
    if (victim) toTrim.push(victim.id);
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const id of toTrim) store.delete(id);
      store.put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return rec;
}

export async function deletePhoto(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    writeFallback(readFallback().filter((p) => p.id !== id));
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function toggleFavoritePhoto(id: string): Promise<boolean> {
  const all = await listPhotos();
  const target = all.find((p) => p.id === id);
  if (!target) return false;
  target.favorite = !target.favorite;
  const db = await openDb();
  if (!db) {
    writeFallback(all);
    return target.favorite;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(target);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return target.favorite;
}

export function downloadPhotoPng(photo: Pick<PhotoRecord, "dataUrl" | "boardId" | "turn">): void {
  try {
    const a = document.createElement("a");
    a.href = photo.dataUrl;
    a.download = `super-star-party-${photo.boardId}-turn${photo.turn}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    /* ignore in headless */
  }
}
