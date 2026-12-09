import * as THREE from 'three';

const CEL_WIDTH = 64;
const CEL_HEIGHT = 1;

// Velvety Nintendo-style toon ramp: luminous plum-violet shadow, creamy soft
// midtone, and clean lit band with gently feathered transitions so characters
// feel plush and sculptural rather than harsh or chalky.
const BAND_SHADOW = '#746894';
const BAND_MID = '#c8c0da';
const BAND_LIGHT = '#ffffff';

export function makeCelGradient(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = CEL_WIDTH;
  canvas.height = CEL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }

  // three.js samples a toon gradientMap at u = dot(N, L) * 0.5 + 0.5, so the
  // ramp runs dark (u = 0, shadow side) to light (u = 1, key-lit side).
  const grad = ctx.createLinearGradient(0, 0, CEL_WIDTH, 0);
  grad.addColorStop(0.0, BAND_SHADOW);
  grad.addColorStop(0.32, BAND_SHADOW);
  grad.addColorStop(0.39, BAND_MID);
  grad.addColorStop(0.54, BAND_MID);
  grad.addColorStop(0.62, BAND_LIGHT);
  grad.addColorStop(1.0, BAND_LIGHT);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CEL_WIDTH, CEL_HEIGHT);

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  // Lighting data, not a color: sample the band values as-is.
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** Toon ramp for MeshToonMaterial.gradientMap (never a color map). */
export const celGradient: THREE.Texture =
  typeof document !== 'undefined'
    ? makeCelGradient()
    : (() => {
        const tex = new THREE.DataTexture(
          new Uint8Array([116, 104, 148, 255, 200, 192, 218, 255, 255, 255, 255, 255]),
          3,
          1,
          THREE.RGBAFormat,
        );
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        return tex;
      })();
