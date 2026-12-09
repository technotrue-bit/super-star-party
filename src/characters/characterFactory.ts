import * as THREE from 'three';
import { characterByKey, type CharacterKind } from './roster';
import { buildModel } from './models';
import { createAnimController, type AnimController } from './anims';

import { buildHatMesh, disposeHatMesh } from './cosmetics';
import type { HatId } from '../game/profile';
import { createCapsuleShadowMesh } from '../render/lightingAndGi';

export interface CharacterAnims {
  idle(): void;
  walk(): void;
  jump(): void;
  cheer(): void;
  sad(): void;
  squash(): void;
}

export interface Character {
  group: THREE.Group;
  kind: CharacterKind;
  anim: CharacterAnims;
  setFacing(angle: number): void;
  setHat(hatId: HatId): void;
  update(dt: number): void;
  dispose(): void;
}

// Walks the group's meshes and releases per-instance geometries and materials.
// Shared module textures (celGradient, face textures, capsule shadow) are
// intentionally left alone; the scene itself is never touched.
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

  // Measure true crown height from the bare rig once so every hero wears hats flush
  rig.updateMatrixWorld(true);
  const rigBounds = new THREE.Box3().setFromObject(rig);
  const crownY = Number.isFinite(rigBounds.max.y) ? Math.max(0.75, rigBounds.max.y - 0.14) : 1.08;
  const footSpan =
    Number.isFinite(rigBounds.max.x) && Number.isFinite(rigBounds.min.x)
      ? Math.max(0.46, Math.min(0.78, (rigBounds.max.x - rigBounds.min.x) * 0.56))
      : 0.56;

  // Grounded height-reactive contact shadow disc beneath every character's feet
  const contactShadow = createCapsuleShadowMesh(footSpan);
  contactShadow.position.set(0, 0.018, 0);
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;
  group.add(contactShadow);
  const contactShadowMat = contactShadow.material as THREE.MeshBasicMaterial;

  let currentHat: THREE.Group | null = null;
  let currentHatId: HatId = 'hat_none';

  const setHat = (hatId: HatId): void => {
    if (hatId === currentHatId) return;
    if (currentHat) {
      rig.remove(currentHat);
      disposeHatMesh(currentHat);
      currentHat = null;
    }
    currentHatId = hatId;
    const next = buildHatMesh(hatId, kind.key, crownY);
    if (next) {
      rig.add(next);
      currentHat = next;
    }
  };

  const anim: CharacterAnims = {
    idle: (): void => controller.set('idle'),
    walk: (): void => controller.set('walk'),
    jump: (): void => controller.set('jump'),
    cheer: (): void => controller.set('cheer'),
    sad: (): void => controller.set('sad'),
    squash: (): void => controller.set('squash'),
  };

  return {
    group,
    kind,
    anim,
    setFacing: (angle: number): void => controller.setFacing(angle),
    setHat,
    update: (dt: number): void => {
      controller.update(dt);
      // Soften and widen the contact shade as the character hops above the floor
      const lift = Math.max(0, rig.position.y);
      const scale = 1 + lift * 0.24;
      contactShadow.scale.set(scale, 1, scale);
      contactShadowMat.opacity = Math.max(0.18, 0.92 / (1 + lift * 1.15));
    },
    dispose: (): void => {
      if (currentHat) {
        rig.remove(currentHat);
        disposeHatMesh(currentHat);
        currentHat = null;
      }
      disposeGroup(group);
    },
  };
}
