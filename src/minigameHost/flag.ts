/**
 * Engine split S3: the isolated minigame path is OFF unless the page URL has
 * `?mgIsolate=1`, and then only for the games already ported to the runtime.
 * Offline only: an online room never takes this path (S11 adds online).
 */
export const ISOLATED_MINIGAMES: ReadonlySet<string> = new Set(["control_lab"]);

export function mgIsolateFlag(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mgIsolate") === "1";
}

/** True when this round should run in the sandboxed iframe. */
export function isolatedFor(id: string, online: boolean): boolean {
  return !online && mgIsolateFlag() && ISOLATED_MINIGAMES.has(id);
}
