/**
 * @ssp/contract: the one versioned interface between the board and the minigame
 * runtime. Zero dependencies; runs in a browser page, an iframe, a worker or Node.
 * The board and the runtime may each change freely as long as both keep to this.
 */
export * from "./version";
export * from "./types";
export * from "./validate";
export * from "./crash";
export * from "./simHash";
export * from "./rng";
export * as dmath from "./dmath";
export { dsin, dcos, dtan, datan, datan2, dhypot, dexp, dlog, dpow, dcbrt } from "./dmath";
