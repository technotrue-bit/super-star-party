/**
 * @ssp/shared: the leaf kernel both the board and the minigame runtime need.
 * Palette, cel shading, characters (models, anims, faces, roster, portraits),
 * viewport sizing, the page screen lock and seat controllers.
 *
 * Rules (tools/check-boundaries.mjs): never imports src/** (E2). Prefer the
 * subpath imports (`@ssp/shared/palette`, `@ssp/shared/characters/models`) so
 * a consumer only pulls what it uses; this barrel is a convenience.
 */
export * from "./palette";
export * from "./seat";
export * from "./viewport";
export * from "./screenLock";
export * from "./tuning";
export * from "./characters/cel";
export * from "./characters/roster";
export * from "./characters/faces";
export * from "./characters/models";
export * from "./characters/anims";
export * from "./characters/characterFactory";
export * from "./characters/portrait";
