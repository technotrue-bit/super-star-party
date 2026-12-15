/**
 * SUPER STAR PARTY — the board overview pictures the board menu and the
 * party line-up show.
 *
 * They are ready-made files (public/boards/<id>.webp, recorded by
 * tools/capture-board-pictures.mjs with boardSnapshot.ts), so showing one
 * never builds a 3D board on the player's device: a board build is the
 * biggest freeze a phone feels in the menus. Re-run the tool after changing
 * how a board looks; a board without a file shows its name instead.
 */
import type { BoardId } from "./registry";

/** Where a board's picture is served (16:10, 640x400). */
export function boardPictureUrl(id: BoardId): string {
  const base = import.meta.env.BASE_URL ?? "/";
  return `${base}boards/${id}.webp`;
}

const images = new Map<BoardId, HTMLImageElement>();
const ready = new Map<BoardId, Promise<HTMLImageElement | null>>();

/** One shared, decoded image per board; starts loading on first ask. */
export function loadBoardPicture(id: BoardId): Promise<HTMLImageElement | null> {
  const known = ready.get(id);
  if (known) return known;
  if (typeof Image === "undefined") return Promise.resolve(null);
  const img = new Image();
  img.decoding = "async";
  img.src = boardPictureUrl(id);
  images.set(id, img);
  const run = img
    .decode()
    .then(() => img)
    .catch(() => null);
  ready.set(id, run);
  return run;
}

/** The decoded picture when it has loaded already, else null (never waits). */
export function loadedBoardPicture(id: BoardId): HTMLImageElement | null {
  const img = images.get(id);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}
