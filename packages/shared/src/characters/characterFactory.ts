import type * as THREE from 'three';
import { characterByKey, type CharacterKind } from './roster';
import { buildModel } from './models';
import { createAnimController, type AnimController, type AnimName } from './anims';

/**
 * A character's animation calls. `size` scales a reaction beat (heft does
 * the rest); `hold` > 0 plays a looping cheer or sad as a reaction that
 * returns to idle after that many seconds.
 */
export interface CharacterAnims {
  idle(): void;
  walk(): void;
  jump(): void;
  cheer(size?: number, hold?: number): void;
  sad(size?: number, hold?: number): void;
  squash(): void;
  /** The crouch before a leap (0.12 s). */
  anticipate(): void;
  /** A landing squash with an elastic overshoot (0.3 s). */
  land(): void;
  shock(size?: number): void;
  laugh(size?: number): void;
  sulkBig(size?: number): void;
  /** Head turn toward a world point; null lets go; `hold` > 0 lets go after that long. */
  lookAt(target: THREE.Vector3 | null, hold?: number): void;
  current(): AnimName;
}

export interface Character {
  group: THREE.Group;
  kind: CharacterKind;
  anim: CharacterAnims;
  setFacing(angle: number): void;
  update(dt: number): void;
  dispose(): void;
}

// Walks the group's meshes and releases per-instance geometries and materials.
// Shared module textures (celGradient, face textures) are intentionally left
// alone; the scene itself is never touched.
function disposeGroup(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      material.dispose();
    }
  });
}

export function createCharacter(key: string): Character {
  const kind = characterByKey(key);
  // `group` is the placement root; the controller only animates the rig inside
  // it, so screens can position, scale and parent the character freely.
  const { group, rig, parts, setExpression } = buildModel(kind);
  const controller: AnimController = createAnimController(rig, parts, kind, setExpression);

  const anim: CharacterAnims = {
    idle: (): void => controller.set('idle'),
    walk: (): void => controller.set('walk'),
    jump: (): void => controller.set('jump'),
    cheer: (size?: number, hold?: number): void => controller.set('cheer', size, hold),
    sad: (size?: number, hold?: number): void => controller.set('sad', size, hold),
    squash: (): void => controller.set('squash'),
    anticipate: (): void => controller.set('anticipate'),
    land: (): void => controller.set('land'),
    shock: (size?: number): void => controller.set('shock', size),
    laugh: (size?: number): void => controller.set('laugh', size),
    sulkBig: (size?: number): void => controller.set('sulkBig', size),
    lookAt: (target: THREE.Vector3 | null, hold?: number): void => controller.lookAt(target, hold),
    current: (): AnimName => controller.current(),
  };

  return {
    group,
    kind,
    anim,
    setFacing: (angle: number): void => controller.setFacing(angle),
    update: (dt: number): void => controller.update(dt),
    dispose: (): void => disposeGroup(group),
  };
}
