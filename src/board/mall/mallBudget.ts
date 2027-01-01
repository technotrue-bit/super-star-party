/**
 * Triangle / draw-call walk for the mall diorama (tests + phone budget).
 * Instanced meshes count once per draw, triangles times instance count.
 */
import type { BufferGeometry, Material, Object3D } from "three";
import { InstancedMesh, Mesh } from "three";

export interface MallMeshBudget {
  drawCalls: number;
  triangles: number;
  transparentDrawCalls: number;
  meshes: string[];
}

function trianglesOf(geo: BufferGeometry): number {
  const idx = geo.getIndex();
  if (idx) return idx.count / 3;
  const pos = geo.getAttribute("position");
  return pos ? pos.count / 3 : 0;
}

function isTransparent(mat: Material | Material[]): boolean {
  const list = Array.isArray(mat) ? mat : [mat];
  return list.some((m) => !!m && m.transparent && (m.opacity < 1 || m.depthWrite === false));
}

export function mallObjectBudget(root: Object3D): MallMeshBudget {
  let drawCalls = 0;
  let triangles = 0;
  let transparentDrawCalls = 0;
  const meshes: string[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const inst = obj instanceof InstancedMesh ? Math.max(1, obj.count) : 1;
    const groups = Array.isArray(obj.material) ? Math.max(1, obj.geometry.groups.length) : 1;
    const calls = groups;
    drawCalls += calls;
    triangles += trianglesOf(obj.geometry) * inst;
    if (isTransparent(obj.material)) transparentDrawCalls += calls;
    meshes.push(obj.name || obj.type);
  });
  return { drawCalls, triangles, transparentDrawCalls, meshes };
}
