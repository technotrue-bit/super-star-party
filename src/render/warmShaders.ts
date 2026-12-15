/**
 * SUPER STAR PARTY — compile an object's shaders ahead of its first draw.
 *
 * Like three's `renderer.compileAsync`, but safe when the object is thrown
 * away before its shaders finish: three's own version then reads a program
 * that no longer exists and throws from a timer, where nothing can catch it.
 * Here a material whose program is gone just counts as done. Gives up after
 * `maxMs` so a stuck driver never keeps a promise open for ever.
 */
import type * as THREE from "three";

interface ProgramLike {
  isReady?: () => boolean;
}

export function warmShaders(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene | null = null,
  maxMs = 4000,
): Promise<void> {
  let materials: Set<THREE.Material>;
  try {
    const compiled = (renderer.compile as unknown as (
      o: THREE.Object3D,
      c: THREE.Camera,
      t?: THREE.Scene | null,
    ) => Set<THREE.Material> | void)(object, camera, scene);
    materials = compiled instanceof Set ? compiled : new Set();
  } catch (err) {
    console.warn("[SSP] shader warm-up skipped:", err);
    return Promise.resolve();
  }
  const started = performance.now();
  return new Promise((resolve) => {
    const check = (): void => {
      try {
        for (const material of materials) {
          const program = (renderer.properties.get(material) as { currentProgram?: ProgramLike } | undefined)
            ?.currentProgram;
          if (!program || typeof program.isReady !== "function" || program.isReady()) materials.delete(material);
        }
      } catch {
        materials.clear();
      }
      if (materials.size === 0 || performance.now() - started > maxMs) {
        resolve();
        return;
      }
      setTimeout(check, 16);
    };
    check();
  });
}
