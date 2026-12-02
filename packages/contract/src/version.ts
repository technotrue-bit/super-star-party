/**
 * Contract version, an integer. Any breaking change to a message shape bumps it.
 * The board and the runtime refuse a mismatch (the runtime answers with
 * `crash{phase:"contract"}` and the board shows "Refresh the game", no replay).
 */
export const MG_CONTRACT_VERSION = 1;

/** Fixed simulation step. The runtime owns the accumulator; games never see a variable dt. */
export const FIXED_HZ = 60;
export const FIXED_DT = 1 / FIXED_HZ;

/** Runtime heartbeat period, and how long the board waits before it calls the runtime dead. */
export const HEARTBEAT_MS = 500;
export const HEARTBEAT_TIMEOUT_MS = 4000;
/** Board waits this long for `ready` after mounting the frame before it counts a `load` crash. */
export const READY_TIMEOUT_MS = 10000;
/** Online: hash sample period in ticks, and the default input delay. */
export const HASH_EVERY_TICKS = 30;
export const DEFAULT_INPUT_DELAY_TICKS = 6;
/** Most fixed steps the runtime runs in one animation frame (bounded catch-up). */
export const MAX_STEPS_PER_FRAME = 5;

/** Payload limits, in UTF-16 code units of the JSON text. */
export const MAX_AVATAR_PNG_CHARS = 11 * 1024; // an 8 KB PNG as a base64 data URL, plus the prefix
export const MAX_START_CHARS = 64 * 1024;
export const MAX_MESSAGE_CHARS = 16 * 1024;
export const MAX_FRAME_INPUTS = 512;
export const MAX_ROUND_ID_CHARS = 64;
