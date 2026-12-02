/**
 * Stands in for src/main.ts inside the S0 builds only (see vite.s0.config.ts).
 * The real main.ts boots the whole game when imported. Board and minigame code only
 * read `world.scene` / `world.camera` from it, so the spike pages fill those in.
 */
import * as THREE from "three";

export const world = {
  renderer: null as THREE.WebGLRenderer | null,
  scene: null as THREE.Scene | null,
  camera: null as THREE.PerspectiveCamera | null,
  clock: new THREE.Clock(),
};
