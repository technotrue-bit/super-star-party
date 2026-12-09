/**
 * SUPER STAR PARTY — Projected 3D Surface Decal System (`DecalGeometry`).
 *
 * Projects crisp chalk stars, confetti paint splashes, wear scuffs, and puddle
 * rings directly onto curved 3D geometry with polygonOffset z-fighting guards
 * and automatic pooling/cleanup (capped to prevent runaway draw calls).
 */
import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { getDecalStampTexture, type DecalStampId } from "./pbrTextures";

export interface DecalManager {
  group: THREE.Group;
  stamp(
    targetMesh: THREE.Mesh,
    worldPoint: THREE.Vector3,
    worldNormal: THREE.Vector3,
    stampId: DecalStampId,
    size?: number,
    rotation?: number,
  ): THREE.Mesh | null;
  count(): number;
  clear(): void;
  dispose(): void;
}

const _dummy = new THREE.Object3D();
const _sizeVec = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

export function createDecalManager(maxDecals = 24): DecalManager {
  const group = new THREE.Group();
  group.name = "ssp-projected-decals";
  const decals: THREE.Mesh[] = [];

  const stamp = (
    targetMesh: THREE.Mesh,
    worldPoint: THREE.Vector3,
    worldNormal: THREE.Vector3,
    stampId: DecalStampId,
    size = 0.72,
    rotation = 0,
  ): THREE.Mesh | null => {
    try {
      targetMesh.updateMatrixWorld(true);
      _dummy.position.copy(worldPoint);
      _lookTarget.copy(worldPoint).add(worldNormal);
      _dummy.lookAt(_lookTarget);
      _dummy.rotateZ(rotation);

      _sizeVec.set(size, size, size * 0.9);
      const geo = new DecalGeometry(targetMesh, worldPoint, _dummy.rotation, _sizeVec);
      if (!geo.attributes.position || geo.attributes.position.count === 0) {
        geo.dispose();
        return null;
      }

      const mat = new THREE.MeshStandardMaterial({
        map: getDecalStampTexture(stampId),
        transparent: true,
        depthTest: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        roughness: stampId === "puddle-ring" ? 0.08 : 0.72,
        metalness: stampId === "puddle-ring" ? 0.1 : 0.0,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 2;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      group.add(mesh);
      decals.push(mesh);

      if (decals.length > maxDecals) {
        const oldest = decals.shift();
        if (oldest) {
          group.remove(oldest);
          oldest.geometry.dispose();
          (oldest.material as THREE.Material).dispose();
        }
      }
      return mesh;
    } catch {
      return null;
    }
  };

  const clear = (): void => {
    for (const m of decals) {
      group.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    decals.length = 0;
  };

  return {
    group,
    stamp,
    count: () => decals.length,
    clear,
    dispose: () => {
      clear();
      group.removeFromParent();
    },
  };
}
