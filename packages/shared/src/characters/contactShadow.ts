/**
 * SUPER STAR PARTY — the capsule contact shadow: a soft disc under a
 * character's feet (and board props), from one cached radial texture.
 */
import * as THREE from "three";

let cachedCapsuleTex: THREE.Texture | null = null;

function getCapsuleShadowTex(): THREE.Texture {
  if (cachedCapsuleTex) return cachedCapsuleTex;
  if (typeof document === "undefined") {
    const tex = new THREE.DataTexture(new Uint8Array([32, 20, 56, 128]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    cachedCapsuleTex = tex;
    return tex;
  }
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
    g.addColorStop(0, "rgba(32, 20, 56, 0.46)");
    g.addColorStop(0.45, "rgba(38, 24, 66, 0.24)");
    g.addColorStop(0.78, "rgba(44, 28, 74, 0.07)");
    g.addColorStop(1, "rgba(44, 28, 74, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cachedCapsuleTex = tex;
  return tex;
}

/** Grounded directional Capsule Shadow disc for board characters & props. */
export function createCapsuleShadowMesh(radius = 0.75): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getCapsuleShadowTex(),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "capsule-shadow";
  mesh.renderOrder = 2;
  return mesh;
}

