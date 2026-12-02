/**
 * Message shapes between the board (host page) and the minigame runtime (iframe).
 * Plain JSON-able data only, so the same shapes travel over postMessage today and
 * over the party socket later (online).
 */

/** local = this device's human, remote = another phone's human, cpu = computer player. */
export type MgControl = "local" | "remote" | "cpu";

export type MgFormat = "ffa" | "1v3" | "2v2" | "1v1";

export type MgEffects = "off" | "low" | "high";

export interface MgSeat {
  /** Seat id, 0..3. The four ids are distinct. */
  id: number;
  /** Character key (pip, bounce, ...). */
  kind: string;
  name: string;
  /** CSS colour, for HUD chips. */
  color: string;
  control: MgControl;
  /** Portrait as a data URL, at most about 8 KB. */
  avatarPng?: string;
}

export interface MgView {
  w: number;
  h: number;
  dpr: number;
  touch: boolean;
  effects: MgEffects;
}

/** board -> runtime, once per attempt. */
export interface MgStart {
  type: "start";
  v: number;
  /** `${turn}:${indexInTurn}`. Idempotency key for the payout. */
  roundId: string;
  /** 2 = the one replay after a crash. */
  attempt: 1 | 2;
  minigameId: string;
  /** uint32 gameplay seed for THIS attempt (see attemptSeed in crash.ts). */
  seed: number;
  /** Always 4 seats. */
  seats: MgSeat[];
  format: MgFormat;
  cpuSkill: number;
  online: boolean;
  /** Solo practice beat before GO. Never online. */
  practice: boolean;
  timeLimitSec: number;
  /** Online only. */
  inputDelayTicks: number;
  view: MgView;
  /** Dev/CI builds only; a production runtime ignores it. */
  testFlags?: { freezeCpu?: boolean };
}

/** One input event. Mirrors MinigameInput (src/minigames/framework.ts), one entry per handler. */
export type MgInput =
  | { k: "pointer"; x: number; y: number; down: boolean }
  | { k: "drag"; x: number; y: number }
  | { k: "key"; action: MgKeyAction }
  | { k: "stick"; x: number; y: number }
  | { k: "hold"; down: boolean; heldSec: number }
  | { k: "swipe"; dx: number; dy: number; power: number }
  | { k: "button"; which: "a" | "b"; down: boolean }
  | { k: "dial"; deltaRad: number }
  | { k: "draw"; phase: "start" | "move" | "end"; x: number; y: number }
  /** A dropped phone becomes a CPU at a tick, the same tick on every peer. */
  | { k: "takeover"; control: "cpu" };

export type MgKeyAction = "up" | "down" | "left" | "right" | "confirm";

export type MgInputKind = MgInput["k"];

/** An input tagged with the seat that made it and the sim tick it applies on. */
export interface MgStamped {
  tick: number;
  seat: number;
  ev: MgInput;
}

export type MgPhase = "load" | "setup" | "sim" | "render" | "gl" | "watchdog" | "net" | "contract";

/** runtime -> board: the runtime loaded and speaks contract `v`. */
export interface MgReady {
  type: "ready";
  v: number;
  /** Minigame id the runtime is holding (empty before `start`). */
  id: string;
  rapier?: boolean;
}

/** runtime -> board, every HEARTBEAT_MS while the frame is visible. */
export interface MgHeartbeat {
  type: "hb";
  tick: number;
  fps: number;
}

/** runtime -> board, online only: a local human input for the host to sequence. */
export interface MgUpInput {
  type: "input";
  roundId: string;
  tick: number;
  seat: number;
  ev: MgInput;
}

/** runtime -> board: play a one-shot sound (the board owns the only AudioContext). */
export interface MgSfx {
  type: "sfx";
  name: string;
  volume?: number;
  pitch?: number;
  rate?: number;
}

/** runtime -> board: music cue (intensity 0..1 and/or a theme name). */
export interface MgMusic {
  type: "music";
  intensity?: number;
  theme?: string;
}

/** runtime -> board, every HASH_EVERY_TICKS while online. */
export interface MgHash {
  type: "hash";
  roundId: string;
  tick: number;
  hash: string;
}

/** runtime -> board, once: the round ended. */
export interface MgResult {
  type: "result";
  roundId: string;
  attempt: number;
  endTick: number;
  /** Seat ids, best first. A permutation of the four seat ids. */
  ranking: number[];
  /** Team result: every seat that earns the pot. Omitted for free-for-all. */
  coinWinners?: number[];
  scores?: Record<string, number | string>;
  simHash: string;
  /** True when the time-limit safety net ended the round. */
  forced?: boolean;
}

/** runtime -> board: this attempt failed. The board decides replay or fallback. */
export interface MgCrash {
  type: "crash";
  roundId: string;
  attempt: number;
  phase: MgPhase;
  message: string;
  tick?: number;
}

export type MgUp = MgReady | MgHeartbeat | MgUpInput | MgSfx | MgMusic | MgHash | MgResult | MgCrash;

/** board -> runtime, online: host-sequenced input log; the sim may run up to `toTick`. */
export interface MgFrame {
  type: "frame";
  roundId: string;
  toTick: number;
  inputs: MgStamped[];
}

/** board -> runtime: the viewport changed. */
export interface MgViewMsg {
  type: "view";
  w: number;
  h: number;
  dpr: number;
}

/** board -> runtime: stop now (pause-menu quit, room closed). */
export interface MgAbort {
  type: "abort";
  roundId: string;
}

export type MgDown = MgStart | MgFrame | MgViewMsg | MgAbort;

export type MgUpType = MgUp["type"];
export type MgDownType = MgDown["type"];
