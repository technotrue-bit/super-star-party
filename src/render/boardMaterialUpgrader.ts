/**
 * SUPER STAR PARTY — Non-Destructive Live Board Stylized PBR Upgrader.
 *
 * Traverses any built BoardScene group, classifies every procedural toon mesh
 * into a tactile toybox material archetype (candy lacquer tiles, velvet tents,
 * brushed brass lamps, translucent gumball glass, iridescent prize balloons,
 * anti-tiled meadows/paths, weathered masonry), builds paired Stylized PBR
 * `MeshPhysicalMaterial`s with shared live weather/wear/debug uniforms, keeps
 * original Classic Cel materials cached for instant zero-reload switching, and
 * projects tasteful 3D surface decals onto board landmarks.
 */
import * as THREE from "three";
import { createDecalManager, type DecalManager } from "./decalSystem";
import { isSoftwareGl, subscribeGraphics, surfaceState } from "./graphicsState";
import { getBoardPbrTextureSet } from "./pbrTextures";
import { attachStylizedPbrShader } from "./stylizedPbr";

export interface BoardMaterialUpgradeHandle {
  applyStyle(): void;
  dispose(): void;
}

interface SwappableSlot {
  mesh: THREE.Mesh;
  original: THREE.Material | THREE.Material[];
  upgraded: THREE.Material | THREE.Material[];
}

function isGoldish(c: THREE.Color): boolean {
  return c.r > 0.72 && c.g > 0.52 && c.b < 0.35;
}

function isGlassLike(m: THREE.Material): boolean {
  const anyM = m as THREE.MeshToonMaterial;
  return Boolean(anyM.transparent && anyM.opacity < 0.85 && anyM.opacity > 0.15);
}

function isVelvetHue(c: THREE.Color): boolean {
  return (c.r > 0.4 && c.b > 0.45 && c.g < 0.42) || (c.r > 0.78 && c.g < 0.35 && c.b > 0.35);
}

function upgradeSingleMaterial(
  src: THREE.Material,
  meshName: string,
  cache: Map<THREE.Material, THREE.Material>,
): THREE.Material {
  // Never replace unlit ink outline shells, sprites, sky domes, custom ShaderMaterials,
  // or bespoke PBR materials that explicitly opt out of generic upgrading.
  if (
    meshName === "ink-shell" ||
    src.userData?.sspKeepMaterial ||
    src instanceof THREE.ShaderMaterial ||
    src instanceof THREE.MeshBasicMaterial
  ) {
    return src;
  }
  const hit = cache.get(src);
  if (hit) return hit;

  const toon = src as THREE.MeshToonMaterial;
  if (!(src instanceof THREE.MeshToonMaterial) && !(src instanceof THREE.MeshStandardMaterial)) {
    return src;
  }

  const col = toon.color ? toon.color.clone() : new THREE.Color(0xffffff);
  const nameLower = meshName.toLowerCase();

  let roughness = 0.48;
  let metalness = 0.04;
  let clearcoat = 0.0;
  let clearcoatRoughness = 0.2;
  let sheen = 0.0;
  let sheenColor = new THREE.Color("#ffffff");
  let anisotropy = 0.0;
  let iridescence = 0.0;
  let sssStrength = 0.0;
  let sssColor = "#ff88c2";
  let triplanar = false;
  let layerBlend = 0.0;
  let normalMap: THREE.Texture | null = null;
  let normalScale = new THREE.Vector2(0.35, 0.35);
  let heightMap: THREE.Texture | undefined;
  let needsPhysical = false;

  if (isGlassLike(src) || nameLower.includes("glass") || nameLower.includes("dome")) {
    // Glossy clearcoat + iridescence glass without expensive double-scene transmission pass on live boards
    roughness = 0.08;
    clearcoat = 1.0;
    clearcoatRoughness = 0.05;
    iridescence = 0.45;
    needsPhysical = true;
  } else if (nameLower.includes("balloon") || nameLower.includes("pearl") || nameLower.includes("star")) {
    roughness = 0.2;
    metalness = isGoldish(col) ? 0.84 : 0.14;
    clearcoat = 0.92;
    clearcoatRoughness = 0.08;
    iridescence = isGoldish(col) ? 0.25 : 0.72;
    sssStrength = isGoldish(col) ? 0.0 : 0.35;
    sssColor = `#${col.getHexString()}`;
    needsPhysical = true;
  } else if (isGoldish(col) || nameLower.includes("lamp") || nameLower.includes("brass") || nameLower.includes("metal")) {
    const brass = getBoardPbrTextureSet("brushed-brass");
    roughness = 0.28;
    metalness = 0.82;
    anisotropy = 0.75;
    clearcoat = 0.3;
    normalMap = brass.normal;
    normalScale = new THREE.Vector2(0.3, 0.3);
    heightMap = brass.height;
    needsPhysical = true;
  } else if (isVelvetHue(col) || nameLower.includes("tent") || nameLower.includes("canopy") || nameLower.includes("awning")) {
    const velvet = getBoardPbrTextureSet("velvet-bigtop");
    roughness = 0.84;
    metalness = 0.0;
    sheen = 0.92;
    sheenColor = col.clone().lerp(new THREE.Color("#ffffff"), 0.45);
    normalMap = velvet.normal;
    normalScale = new THREE.Vector2(0.28, 0.28);
    heightMap = velvet.height;
    needsPhysical = true;
  } else if (nameLower.includes("ground") || nameLower.includes("island") || nameLower.includes("meadow") || nameLower.includes("grass")) {
    const cobble = getBoardPbrTextureSet("fairground-cobble");
    roughness = 0.78;
    layerBlend = 0.12;
    normalMap = cobble.normal;
    normalScale = new THREE.Vector2(0.22, 0.22);
    heightMap = cobble.height;
  } else if (nameLower.includes("teak")) {
    const wood = getBoardPbrTextureSet("boardwalk-planks");
    roughness = 0.44;
    clearcoat = 0.34;
    clearcoatRoughness = 0.24;
    normalMap = wood.normal;
    normalScale = new THREE.Vector2(0.22, 0.22);
    heightMap = wood.height;
    needsPhysical = true;
  } else if (nameLower.includes("lido")) {
    const cobble = getBoardPbrTextureSet("fairground-cobble");
    roughness = 0.52;
    clearcoat = 0.14;
    clearcoatRoughness = 0.32;
    normalMap = cobble.normal;
    normalScale = new THREE.Vector2(0.14, 0.14);
    heightMap = cobble.height;
    needsPhysical = true;
  } else if (nameLower.includes("carpet")) {
    const velvet = getBoardPbrTextureSet("velvet-bigtop");
    roughness = 0.88;
    metalness = 0.0;
    sheen = 0.88;
    sheenColor = new THREE.Color("#f3d29c");
    normalMap = velvet.normal;
    normalScale = new THREE.Vector2(0.22, 0.22);
    heightMap = velvet.height;
    needsPhysical = true;
  } else if (nameLower.includes("pool-floor")) {
    roughness = 0.24;
    clearcoat = 0.55;
    clearcoatRoughness = 0.12;
    needsPhysical = true;
  } else if (nameLower.includes("wood") || nameLower.includes("pier") || nameLower.includes("deck") || nameLower.includes("fence")) {
    const wood = getBoardPbrTextureSet("boardwalk-planks");
    roughness = 0.66;
    normalMap = wood.normal;
    normalScale = new THREE.Vector2(0.45, 0.45);
    heightMap = wood.height;
  } else if (nameLower.includes("rock") || nameLower.includes("cliff") || nameLower.includes("stone") || nameLower.includes("road")) {
    const cobble = getBoardPbrTextureSet("fairground-cobble");
    roughness = 0.72;
    triplanar = true;
    layerBlend = 0.24;
    normalMap = cobble.normal;
    normalScale = new THREE.Vector2(0.5, 0.5);
    heightMap = cobble.height;
  }

  const envIntensity = metalness > 0.4 || clearcoat > 0.7 ? 0.78 : 0.16;

  // Use lean MeshStandardMaterial for general scenery and MeshPhysicalMaterial only for true optical hero surfaces
  const phys =
    isSoftwareGl || !needsPhysical
      ? new THREE.MeshStandardMaterial({
          color: col,
          map: toon.map ?? null,
          normalMap: isSoftwareGl ? null : normalMap,
          normalScale,
          roughness,
          metalness,
          transparent: toon.transparent || isGlassLike(src),
          opacity: toon.opacity,
          side: toon.side,
          vertexColors: toon.vertexColors,
          alphaTest: toon.alphaTest,
          envMapIntensity: envIntensity,
        })
      : new THREE.MeshPhysicalMaterial({
          color: col,
          map: toon.map ?? null,
          normalMap,
          normalScale,
          roughness,
          metalness,
          clearcoat,
          clearcoatRoughness,
          sheen,
          sheenRoughness: 0.42,
          sheenColor,
          anisotropy,
          iridescence,
          iridescenceIOR: 1.38,
          iridescenceThicknessRange: [140, 440],
          transparent: toon.transparent || isGlassLike(src),
          opacity: toon.opacity,
          side: toon.side,
          vertexColors: toon.vertexColors,
          alphaTest: toon.alphaTest,
          envMapIntensity: envIntensity,
        });

  phys.userData.sspLazyShaderOpts = {
    multiScatter: true,
    sssStrength,
    sssColor,
    pomDepth: 0,
    detailStrength: 0.26,
    triplanar,
    textureBombing: false,
    layerBlend,
    heightMap,
    uvScale: 1.0,
    lightweight: true,
  };

  cache.set(src, phys);
  return phys;
}

function needsCustomBoardShader(): boolean {
  return (
    surfaceState.wetness > 0.01 ||
    surfaceState.snowDust > 0.01 ||
    surfaceState.wear > 0.01 ||
    surfaceState.surfaceDebug !== "none"
  );
}

export function upgradeBoardMaterials(
  boardGroup: THREE.Group,
  spacePositions: readonly THREE.Vector3[] = [],
): BoardMaterialUpgradeHandle {
  const slots: SwappableSlot[] = [];
  const matCache = new Map<THREE.Material, THREE.Material>();
  const createdMaterials: THREE.Material[] = [];
  let customShaderAttached = false;

  let groundCandidate: THREE.Mesh | null = null;
  let largestArea = 0;
  let isCruiseBoard = boardGroup.name.toLowerCase().includes("cruise");

  boardGroup.traverse((obj) => {
    if (obj.name.startsWith("cruise:")) isCruiseBoard = true;
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.name === "ink-shell" || obj.name.includes("sky") || obj.name.includes("water")) return;

    // Identify large horizontal ground mesh for subtle projected chalk decals
    if (obj.geometry && !(obj instanceof THREE.InstancedMesh)) {
      obj.geometry.computeBoundingBox();
      const bb = obj.geometry.boundingBox;
      if (bb) {
        const spanX = bb.max.x - bb.min.x;
        const spanZ = bb.max.z - bb.min.z;
        const spanY = bb.max.y - bb.min.y;
        const area = spanX * spanZ;
        if (area > largestArea && spanX > 12 && spanZ > 12 && spanY < 10) {
          largestArea = area;
          groundCandidate = obj;
        }
      }
    }

    const orig = obj.material;
    if (Array.isArray(orig)) {
      let changed = false;
      const up = orig.map((m) => {
        const next = upgradeSingleMaterial(m, obj.name, matCache);
        if (next !== m) changed = true;
        return next;
      });
      if (changed) slots.push({ mesh: obj, original: orig, upgraded: up });
    } else if (orig) {
      const next = upgradeSingleMaterial(orig, obj.name, matCache);
      if (next !== orig) slots.push({ mesh: obj, original: orig, upgraded: next });
    }
  });

  for (const m of matCache.values()) {
    createdMaterials.push(m);
  }

  // Project tasteful fairground chalk-star & wear decals onto the board surface
  const decals: DecalManager = createDecalManager(8);
  boardGroup.add(decals.group);
  if (!isCruiseBoard && groundCandidate && spacePositions.length > 4) {
    const up = new THREE.Vector3(0, 1, 0);
    const pickIndices = [0, Math.floor(spacePositions.length * 0.25), Math.floor(spacePositions.length * 0.55)];
    const stamps = ["star-chalk", "paint-splash", "scuff-wear"] as const;
    pickIndices.forEach((spIdx, k) => {
      const p = spacePositions[spIdx];
      if (p) {
        const offsetPt = p.clone().add(new THREE.Vector3(1.8 * (k % 2 === 0 ? 1 : -1), 0.05, 1.5));
        decals.stamp(groundCandidate!, offsetPt, up, stamps[k % stamps.length], 1.85, k * 0.7);
      }
    });
  }

  const ensureCustomShaders = (): void => {
    if (customShaderAttached || !needsCustomBoardShader()) return;
    customShaderAttached = true;
    for (const m of createdMaterials) {
      const opts = m.userData?.sspLazyShaderOpts as Parameters<typeof attachStylizedPbrShader>[1] | undefined;
      if (opts) {
        attachStylizedPbrShader(m as THREE.MeshPhysicalMaterial, opts);
        m.needsUpdate = true;
      }
    }
  };

  const applyStyle = (): void => {
    const usePbr = surfaceState.style === "pbr";
    if (usePbr) ensureCustomShaders();
    for (const s of slots) {
      s.mesh.material = usePbr ? s.upgraded : s.original;
    }
    decals.group.visible = usePbr;
  };

  applyStyle();
  const unsub = subscribeGraphics(applyStyle);

  return {
    applyStyle,
    dispose() {
      unsub();
      for (const s of slots) {
        s.mesh.material = s.original;
      }
      slots.length = 0;
      for (const m of createdMaterials) {
        m.dispose();
      }
      createdMaterials.length = 0;
      decals.dispose();
    },
  };
}
