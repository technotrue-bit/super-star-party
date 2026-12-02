/**
 * The host (and the contract validators it pulls in) is only downloaded when
 * an isolated round actually happens (`?mgIsolate=1` + a ported game), so the
 * default path's start-up bundle stays as it was.
 */
type Host = typeof import("./host");

let loaded: Host | null = null;
let pending: Promise<Host> | null = null;

export function loadHost(): Promise<Host> {
  pending ??= import("./host").then((m) => (loaded = m));
  return pending;
}

/** The host if it was loaded already (cleanup paths never trigger a download). */
export function loadedHost(): Host | null {
  return loaded;
}
