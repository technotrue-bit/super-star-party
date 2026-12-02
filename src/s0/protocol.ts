/** S0 spike: messages between the board page (s0.html) and the minigame frame (s0-mg.html). */
export const S0_TAG = "ssp-s0";

export interface MgStats {
  /** Draw calls / triangles per frame during the round (median and max). */
  drawsP50: number;
  drawsMax: number;
  trisP50: number;
  trisMax: number;
  frameP50: number;
  frameP95: number;
  frames: number;
  /** JS heap in MB inside the frame, or null where the browser hides it (Safari). */
  heapMb: number | null;
  ctxLost: number;
  ctxRestored: number;
  /** True when the game called finish() itself before the harness stopped it. */
  gameFinished: boolean;
  ranking: number[];
}

export type MgMessage =
  | { s0: typeof S0_TAG; type: "ready"; bootMs: number }
  | { s0: typeof S0_TAG; type: "firstFrame"; sinceBootMs: number }
  | { s0: typeof S0_TAG; type: "result"; stats: MgStats }
  | { s0: typeof S0_TAG; type: "error"; message: string };

export function post(msg: MgMessage): void {
  window.parent.postMessage(msg, window.location.origin);
}

export function isMgMessage(data: unknown): data is MgMessage {
  return typeof data === "object" && data !== null && (data as { s0?: string }).s0 === S0_TAG;
}
