/**
 * SUPER STAR PARTY — Unified Stylized PBR Material & Shader Extension Engine.
 *
 * Extends Three.js `MeshPhysicalMaterial` (native GGX microfacet BRDF, Clearcoat,
 * Sheen, Anisotropy, Transmission, Thin-Film Iridescence, Fresnel IOR) via
 * `onBeforeCompile` to inject all advanced surface features while preserving
 * shadows, multi-light rigs, and `RoomEnvironment` IBL reflections:
 *   - Kulla-Conty Multi-Scatter Energy Compensation (toggleable A/B)
 *   - Backlit Thickness-Attenuated Subsurface Scattering (SSS)
 *   - Steep Ray-Marched Parallax Occlusion Mapping (POM)
 *   - Distance-Faded Micro-Detail Normal & Roughness Maps
 *   - World-Space Triplanar Projection
 *   - Stochastic Anti-Tiling Texture Bombing (Voronoi cell UV randomization)
 *   - Height-Based 3-Layer Material Blending (base + recessed mortar/moss + worn substrate)
 *   - Tokuyoshi-Kaplanyan Geometric Specular Anti-Aliasing
 *   - Dynamic Edge Weathering/Wear, Reflective Wetness/Puddles + Animated Rain Ripples,
 *     and Upward-Normal Snow/Dust Accumulation
 *   - Live Diagnostic Overlays (dFdx/dFdy Texel Density Heatmap, Virtual Texture
 *     Page-Table Residency Cache, World Normal, Roughness, Grazing Fresnel)
 */
import * as THREE from "three";
import { isSoftwareGl, sharedSurfaceUniforms } from "./graphicsState";
import { getMicroDetailTexture, getPbrTextureSet, type PbrMaterialPreset } from "./pbrTextures";
import { getSharedVirtualTexture } from "./virtualTexture";

export interface StylizedPbrUniforms {
  uMultiScatter: { value: number };
  uSssStrength: { value: number };
  uSssColor: { value: THREE.Color };
  uPomDepth: { value: number };
  uDetailStrength: { value: number };
  uTriplanar: { value: number };
  uTextureBomb: { value: number };
  uLayerBlend: { value: number };
  uHeightMap: { value: THREE.Texture };
  uThicknessMap: { value: THREE.Texture };
  uDetailMap: { value: THREE.Texture };
  uUvScale: { value: number };
}

export interface StylizedPbrMaterial extends THREE.MeshPhysicalMaterial {
  userData: {
    sspUniforms: StylizedPbrUniforms;
    presetId?: string;
    [key: string]: unknown;
  };
}

let sharedStudioEnv: THREE.Texture | null = null;
let sharedEnvPmremRenderer: THREE.WebGLRenderer | null = null;

/**
 * Builds a lightweight, artistically tuned Golden-Afternoon Sky & Warm Studio
 * Bounce scene for PMREM IBL generation. Replaces clinical pure-white
 * `RoomEnvironment` boxes so brass, glass, balloons, and stars gleam richly
 * while matte grass, paths, and wood decks never wash out.
 */
function createWarmToyboxEnvScene(): THREE.Scene {
  const env = new THREE.Scene();

  // Smooth procedural sky-to-warm-horizon-to-plum-ground dome
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color("#68A6F0") },
      uHorizon: { value: new THREE.Color("#FFE2B8") },
      uGround: { value: new THREE.Color("#4B364C") },
      uSunDir: { value: new THREE.Vector3(0.62, 0.56, 0.54).normalize() },
      uSunCol: { value: new THREE.Color("#FFF2D4") },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        float down = clamp(-d.y, 0.0, 1.0);
        vec3 sky = mix(uHorizon, uZenith, pow(up, 0.62));
        vec3 col = mix(sky, uGround, smoothstep(0.0, 0.42, down));
        // Soft golden sun lobe + gentle opposite sky-peach bounce card
        float sunDot = max(0.0, dot(d, uSunDir));
        col += uSunCol * (pow(sunDot, 22.0) * 1.45 + pow(sunDot, 4.0) * 0.22);
        float rimDot = max(0.0, dot(d, normalize(vec3(-0.65, 0.35, -0.68))));
        col += vec3(0.85, 0.72, 0.96) * pow(rimDot, 6.0) * 0.18;
        gl_FragColor = vec4(col * 0.78, 1.0);
      }
    `,
  });
  env.add(new THREE.Mesh(domeGeo, domeMat));

  // Two subtle overhead warm softbox reflectors for clean toy specular glints
  const panelGeo = new THREE.PlaneGeometry(7, 4);
  const warmKeyCard = new THREE.Mesh(
    panelGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.24, 0.96), side: THREE.DoubleSide }),
  );
  warmKeyCard.position.set(8, 9, 6);
  warmKeyCard.lookAt(0, 0, 0);
  env.add(warmKeyCard);

  const coolFillCard = new THREE.Mesh(
    panelGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.78, 1.05), side: THREE.DoubleSide }),
  );
  coolFillCard.position.set(-9, 6, -7);
  coolFillCard.lookAt(0, 0, 0);
  env.add(coolFillCard);

  return env;
}

/**
 * Generates and caches a zero-dependency procedural Golden-Sky PMREM
 * reflection map so metals, clearcoats, puddles, and glass shine deliciously
 * without white-washing matte terrain.
 */
export async function ensureStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): Promise<THREE.Texture> {
  if (sharedStudioEnv && sharedEnvPmremRenderer === renderer) {
    scene.environment = sharedStudioEnv;
    return sharedStudioEnv;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = createWarmToyboxEnvScene();
  const rt = pmrem.fromScene(envScene, 0.045);
  sharedStudioEnv = rt.texture;
  sharedEnvPmremRenderer = renderer;
  scene.environment = sharedStudioEnv;
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.dispose();
    }
  });
  pmrem.dispose();
  return sharedStudioEnv;
}

/**
 * Attaches the unified Stylized PBR GLSL shader extensions to any
 * `MeshPhysicalMaterial` with zero per-frame allocations.
 */
export function attachStylizedPbrShader(
  mat: THREE.MeshPhysicalMaterial,
  opts: {
    multiScatter?: boolean;
    sssStrength?: number;
    sssColor?: string;
    pomDepth?: number;
    detailStrength?: number;
    triplanar?: boolean;
    textureBombing?: boolean;
    layerBlend?: number;
    heightMap?: THREE.Texture;
    thicknessMap?: THREE.Texture;
    uvScale?: number;
    enableDisplacement?: boolean;
    lightweight?: boolean;
  } = {},
): StylizedPbrMaterial {
  const vt = getSharedVirtualTexture();
  sharedSurfaceUniforms.uVtPageTable.value = vt.pageTableTexture;

  const fallbackWhite = getMicroDetailTexture();
  const isLite = Boolean(opts.lightweight);
  const localUniforms: StylizedPbrUniforms = {
    uMultiScatter: { value: opts.multiScatter === false ? 0.0 : 1.0 },
    uSssStrength: { value: opts.sssStrength ?? 0.0 },
    uSssColor: { value: new THREE.Color(opts.sssColor ?? "#ff88c2") },
    uPomDepth: { value: isLite ? 0.0 : (opts.pomDepth ?? 0.0) },
    uDetailStrength: { value: opts.detailStrength ?? 0.35 },
    uTriplanar: { value: opts.triplanar ? 1.0 : 0.0 },
    uTextureBomb: { value: isLite ? 0.0 : (opts.textureBombing ? 1.0 : 0.0) },
    uLayerBlend: { value: opts.layerBlend ?? 0.0 },
    uHeightMap: { value: opts.heightMap ?? fallbackWhite },
    uThicknessMap: { value: opts.thicknessMap ?? fallbackWhite },
    uDetailMap: { value: getMicroDetailTexture() },
    uUvScale: { value: opts.uvScale ?? 1.0 },
  };

  mat.userData.sspUniforms = localUniforms;
  mat.customProgramCacheKey = () => (isLite ? "ssp-stylized-pbr-board-v1" : "ssp-stylized-pbr-lab-v1");

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedSurfaceUniforms, localUniforms);

    // ---- Vertex Shader: pass world position, world normal & raw UV ----
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSspWorldPos;
        varying vec3 vSspWorldNormal;
        varying vec2 vSspRawUv;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 sspWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          sspWp = instanceMatrix * sspWp;
        #endif
        sspWp = modelMatrix * sspWp;
        vSspWorldPos = sspWp.xyz;
        mat3 sspNMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          sspNMat = sspNMat * mat3(instanceMatrix);
        #endif
        vSspWorldNormal = normalize( sspNMat * objectNormal );
        #ifdef USE_UV
          vSspRawUv = uv;
        #else
          vSspRawUv = sspWp.xz * 0.25;
        #endif`,
      );

    // ---- Fragment Shader: uniforms + helpers + modular injections ----
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uWetness;
        uniform float uSnowDust;
        uniform float uSnowMode;
        uniform float uWear;
        uniform float uSpecularAA;
        uniform int uSurfaceDebug;
        uniform float uTexelScale;
        uniform float uVtGridSize;
        uniform sampler2D uVtPageTable;

        uniform float uMultiScatter;
        uniform float uSssStrength;
        uniform vec3 uSssColor;
        uniform float uPomDepth;
        uniform float uDetailStrength;
        uniform float uTriplanar;
        uniform float uTextureBomb;
        uniform float uLayerBlend;
        uniform sampler2D uHeightMap;
        uniform sampler2D uThicknessMap;
        uniform sampler2D uDetailMap;
        uniform float uUvScale;

        varying vec3 vSspWorldPos;
        varying vec3 vSspWorldNormal;
        varying vec2 vSspRawUv;

        float sspHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float sspNoise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(sspHash21(i), sspHash21(i + vec2(1.0, 0.0)), u.x),
            mix(sspHash21(i + vec2(0.0, 1.0)), sspHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        ${isLite ? "" : `
        // Stochastic anti-tiling texture bombing (Voronoi cell random rotation + offset)
        vec4 sspSampleBombed(sampler2D tex, vec2 uv) {
          vec2 iuv = floor(uv);
          vec2 fuv = fract(uv);
          vec4 acc = vec4(0.0);
          float wSum = 0.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 cell = iuv + vec2(float(x), float(y));
              vec2 jitter = vec2(sspHash21(cell), sspHash21(cell + 17.3));
              vec2 diff = vec2(float(x), float(y)) + jitter - fuv;
              float w = exp(-5.0 * dot(diff, diff));
              float ang = sspHash21(cell + 91.7) * 6.283185;
              float cs = cos(ang), sn = sin(ang);
              vec2 ruv = mat2(cs, -sn, sn, cs) * (uv - cell - 0.5) + jitter;
              acc += texture2D(tex, ruv) * w;
              wSum += w;
            }
          }
          return acc / max(0.0001, wSum);
        }

        // Steep ray-marched Parallax Occlusion Mapping (POM) with binary refinement
        vec2 sspParallaxUv(vec2 uv, vec3 viewDirWorld, vec3 nWorld, float depthScale) {
          if (depthScale <= 0.001) return uv;
          vec3 upRef = abs(nWorld.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 tVec = normalize(cross(upRef, nWorld));
          vec3 bVec = cross(nWorld, tVec);
          vec3 vTan = normalize(vec3(dot(viewDirWorld, tVec), dot(viewDirWorld, bVec), max(0.18, dot(viewDirWorld, nWorld))));
          const int STEPS = ${isSoftwareGl ? 6 : 10};
          float layerDepth = 1.0 / float(STEPS);
          float currLayer = 0.0;
          vec2 deltaUv = (vTan.xy / max(0.25, vTan.z)) * depthScale / float(STEPS);
          vec2 currUv = uv;
          float h = texture2D(uHeightMap, currUv).r;
          for (int i = 0; i < STEPS; i++) {
            if (currLayer >= 1.0 - h) break;
            currUv -= deltaUv;
            h = texture2D(uHeightMap, currUv).r;
            currLayer += layerDepth;
          }
          vec2 prevUv = currUv + deltaUv;
          float afterD = (1.0 - h) - currLayer;
          float beforeD = (1.0 - texture2D(uHeightMap, prevUv).r) - (currLayer - layerDepth);
          float w = clamp(afterD / max(0.0001, afterD - beforeD), 0.0, 1.0);
          return mix(currUv, prevUv, w);
        }`}`,
      )
      // Inject POM, Triplanar, Texture Bombing, Height-Based 3-Layer Blending, Weathering, Puddles & Snow/Dust into diffuseColor
      .replace(
        "#include <map_fragment>",
        `vec3 sspVDir = normalize(cameraPosition - vSspWorldPos);
        vec3 sspWN = normalize(vSspWorldNormal);
        vec2 sspBaseUv = vSspRawUv * uUvScale;
        vec2 sspPomUv = ${isLite ? "sspBaseUv" : "sspParallaxUv(sspBaseUv, sspVDir, sspWN, uPomDepth)"};
        float sspHeightSample = ${isLite ? "sspNoise2(vSspWorldPos.xz * 0.9)" : "texture2D(uHeightMap, sspPomUv).r"};

        #ifdef USE_MAP
          vec4 sampledDiffuseColor;
          if (uTriplanar > 0.5) {
            vec3 blendW = pow(abs(sspWN), vec3(4.0));
            blendW /= max(0.0001, blendW.x + blendW.y + blendW.z);
            vec4 cx = texture2D(map, vSspWorldPos.yz * 0.45 * uUvScale);
            vec4 cy = texture2D(map, vSspWorldPos.xz * 0.45 * uUvScale);
            vec4 cz = texture2D(map, vSspWorldPos.xy * 0.45 * uUvScale);
            sampledDiffuseColor = cx * blendW.x + cy * blendW.y + cz * blendW.z;
          } ${isLite ? "" : `else if (uTextureBomb > 0.5) {
            sampledDiffuseColor = sspSampleBombed(map, sspPomUv);
          } else if (uPomDepth > 0.001) {
            sampledDiffuseColor = texture2D(map, sspPomUv);
          }`} else {
            sampledDiffuseColor = texture2D(map, vMapUv);
          }
          diffuseColor *= sampledDiffuseColor;
        #endif

        // 3-Layer Height-Based Material Blending (moss/sand fills recessed crevices first)
        if (uLayerBlend > 0.01) {
          float layerMask = clamp((uLayerBlend * 1.15 - sspHeightSample) * 4.5 + 0.5, 0.0, 1.0);
          vec3 creviceTint = vec3(0.22, 0.48, 0.28); // stylized moss/verdigris cavity layer
          diffuseColor.rgb = mix(diffuseColor.rgb, creviceTint, layerMask * uLayerBlend * 0.78);
        }

        // Weathering / Edge Wear Mask (curvature approximation via screen derivatives + noise)
        if (uWear > 0.01) {
          float sspCurv = clamp(length(fwidth(sspWN)) * 5.2, 0.0, 1.0);
          float sspWearNoise = sspNoise2(vSspWorldPos.xz * 2.4 + vSspWorldPos.y * 1.9);
          float sspWearMask = clamp((sspCurv * 0.85 + (1.0 - sspHeightSample) * 0.3) * sspWearNoise * 1.8 * uWear, 0.0, 1.0);
          vec3 wornCol = mix(diffuseColor.rgb * 1.26, vec3(0.76, 0.68, 0.58), 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, wornCol, sspWearMask * 0.65);
          float dirt = clamp((1.0 - sspHeightSample) * uWear * 0.42, 0.0, 0.45);
          diffuseColor.rgb *= (1.0 - dirt * 0.45);
        }

        // Dynamic Wetness & Pooled Puddles (darkened porous albedo)
        float sspUp = clamp(sspWN.y, 0.0, 1.0);
        float sspPuddleMask = 0.0;
        float sspWetFilm = 0.0;
        if (uWetness > 0.01) {
          float sspPuddleNoise = sspNoise2(vSspWorldPos.xz * 0.42 + vec2(1.7, -2.3));
          sspPuddleMask = smoothstep(0.68 - uWetness * 0.55, 0.84 - uWetness * 0.45, sspPuddleNoise) * smoothstep(0.65, 0.92, sspUp);
          sspWetFilm = uWetness * (0.45 + 0.55 * sspPuddleMask);
          diffuseColor.rgb *= mix(1.0, 0.56, sspWetFilm * 0.72);
        }

        // Dynamic Snow / Fairground Dust Accumulation on upward-facing surfaces
        float sspSnowMask = 0.0;
        if (uSnowDust > 0.01) {
          float sspAccNoise = sspNoise2(vSspWorldPos.xz * 1.15 + vSspWorldPos.y * 0.7);
          sspSnowMask = smoothstep(0.76 - uSnowDust * 0.62, 0.95 - uSnowDust * 0.42, sspUp * 0.8 + sspAccNoise * 0.26 + sspHeightSample * 0.14);
          vec3 sspSnowColor = mix(vec3(0.78, 0.71, 0.59), vec3(0.96, 0.98, 1.0), uSnowMode);
          diffuseColor.rgb = mix(diffuseColor.rgb, sspSnowColor, sspSnowMask * 0.92);
        }
        // Distance fade factor shared by roughness and normal micro-detail maps
        float sspDistFade = clamp(1.0 - length(cameraPosition - vSspWorldPos) / 28.0, 0.0, 1.0);`,
      )
      // Inject Roughness modulation (puddle mirror gloss, snow softness, micro-detail)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Distance-faded micro-detail roughness variation
        if (uDetailStrength > 0.01 && sspDistFade > 0.01) {
          float detR = texture2D(uDetailMap, vSspRawUv * uUvScale * 8.0).a;
          roughnessFactor = clamp(roughnessFactor + (detR - 0.5) * 0.22 * uDetailStrength * sspDistFade, 0.04, 1.0);
        }
        // Wet puddles crush roughness to mirror-smooth water
        roughnessFactor = mix(roughnessFactor, 0.04, sspPuddleMask * 0.92);
        roughnessFactor = mix(roughnessFactor, max(0.08, roughnessFactor * 0.55), sspWetFilm * 0.65);
        // Snow / dust caps raise diffuse micro-roughness
        roughnessFactor = mix(roughnessFactor, mix(0.88, 0.68, uSnowMode), sspSnowMask * 0.85);`,
      )
      // Inject Micro-Detail Normal, Puddle Raindrop Ripples & Tokuyoshi Specular AA
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        if (uDetailStrength > 0.01 && sspDistFade > 0.01) {
          vec3 detN = texture2D(uDetailMap, vSspRawUv * uUvScale * 8.0).xyz * 2.0 - 1.0;
          normal = normalize(normal + detN * (0.28 * uDetailStrength * sspDistFade * (1.0 - sspPuddleMask)));
        }
        // Animated concentric raindrop ripples inside flat pooled puddles
        if (sspPuddleMask > 0.05) {
          vec2 rpCell = floor(vSspWorldPos.xz * 2.2);
          vec2 rpLocal = fract(vSspWorldPos.xz * 2.2) - 0.5;
          float rpPhase = fract(uTime * 0.85 + sspHash21(rpCell));
          float rpDist = length(rpLocal);
          float rpWave = sin((rpDist - rpPhase * 0.5) * 44.0) * exp(-rpDist * 7.0) * (1.0 - rpPhase) * sspPuddleMask;
          vec3 flatUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(mix(normal, flatUp, sspPuddleMask * 0.82) + vec3(rpLocal.x, 0.0, rpLocal.y) * rpWave * 0.35);
        }
        // Tokuyoshi-Kaplanyan Geometric Specular Anti-Aliasing (normal variance clamping)
        if (uSpecularAA > 0.5) {
          vec3 dndu = dFdx(normal);
          vec3 dndv = dFdy(normal);
          float variance = clamp(dot(dndu, dndu) + dot(dndv, dndv), 0.0, 0.18);
          float kernelRoughness = min(2.0 * variance, 0.22);
          roughnessFactor = sqrt(clamp(roughnessFactor * roughnessFactor + kernelRoughness, 0.002, 1.0));
        }`,
      )
      // Inject Kulla-Conty Multi-Scatter Energy Compensation + Backlit Subsurface Scattering + Surface Diagnostics
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        // Kulla-Conty / Fdez-Aguera Multi-Scatter Energy Compensation
        if (uMultiScatter > 0.5) {
          float ndotv = clamp(dot(normal, geometryViewDir), 0.001, 1.0);
          float a2 = material.roughness * material.roughness;
          float ess = max(0.18, 1.0 - a2 * (0.48 - 0.24 * ndotv));
          float ems = 1.0 - ess;
          float msGain = (ems / max(0.25, ess)) * 0.58;
          vec3 fAvg = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
          reflectedLight.indirectSpecular += reflectedLight.indirectSpecular * fAvg * msGain;
          reflectedLight.directSpecular += reflectedLight.directSpecular * fAvg * (msGain * 0.72);
        }
        // Backlit Thickness-Attenuated Subsurface Scattering (SSS)
        if (uSssStrength > 0.01) {
          float sssThick = texture2D(uThicknessMap, sspPomUv).r;
          vec3 keyDirView = normalize((viewMatrix * vec4(0.35, 0.82, 0.45, 0.0)).xyz);
          vec3 backH = normalize(keyDirView + normal * 0.42);
          float backGlow = pow(clamp(dot(geometryViewDir, -backH), 0.0, 1.0), 3.0);
          float wrapDiff = clamp((dot(normal, keyDirView) + 0.55) / 1.55, 0.0, 1.0);
          reflectedLight.directDiffuse += uSssColor * (backGlow * 0.95 + wrapDiff * 0.28) * sssThick * uSssStrength;
        }`,
      )
      // Surface Diagnostic Visualizations (Texel Density Heatmap, Virtual Texture Page Cache, Normal, Roughness, Fresnel)
      .replace(
        "#include <dithering_fragment>",
        `if (uSurfaceDebug == 1) {
          // Real dFdx/dFdy screen-space Texel Density calibration checkerboard + heat tint
          vec2 tCoord = vSspRawUv * uUvScale * uTexelScale;
          vec2 dx = dFdx(tCoord);
          vec2 dy = dFdy(tCoord);
          float tpp = sqrt(max(dot(dx, dx), dot(dy, dy)));
          vec3 heat = tpp < 0.7
            ? mix(vec3(0.16, 0.44, 0.96), vec3(0.18, 0.90, 0.66), clamp(tpp / 0.7, 0.0, 1.0))
            : mix(vec3(0.18, 0.90, 0.66), vec3(0.98, 0.28, 0.34), clamp((tpp - 0.7) / 1.1, 0.0, 1.0));
          vec2 chk = floor(fract(vSspRawUv * uUvScale) * 16.0);
          float pat = mod(chk.x + chk.y, 2.0);
          vec2 grid = abs(fract(vSspRawUv * uUvScale * 4.0) - 0.5);
          float line = smoothstep(0.46, 0.49, max(grid.x, grid.y));
          gl_FragColor = vec4(mix(heat * (0.72 + 0.28 * pat), vec3(1.0), line * 0.55), 1.0);
        } else if (uSurfaceDebug == 2) {
          // Live Virtual Texture Page-Table Residency & Mip Visualization
          vec2 vtUv = fract(vSspRawUv * uUvScale);
          vec4 page = texture2D(uVtPageTable, vtUv);
          vec2 cellF = fract(vtUv * uVtGridSize);
          float border = smoothstep(0.45, 0.49, max(abs(cellF.x - 0.5), abs(cellF.y - 0.5)));
          float resident = step(0.5, page.a);
          vec3 mipCol = page.b < 0.2
            ? vec3(0.18, 0.90, 0.66)
            : page.b < 0.55
            ? vec3(0.25, 0.84, 1.0)
            : page.b < 0.85
            ? vec3(1.0, 0.82, 0.25)
            : vec3(1.0, 0.30, 0.58);
          vec3 baseCol = mix(gl_FragColor.rgb * 0.35 + vec3(0.22, 0.14, 0.34), mix(gl_FragColor.rgb, mipCol, 0.55), resident);
          gl_FragColor = vec4(mix(baseCol, vec3(1.0, 0.96, 0.88), border * (0.45 + 0.45 * resident)), 1.0);
        } else if (uSurfaceDebug == 3) {
          gl_FragColor = vec4(normalize(vSspWorldNormal) * 0.5 + 0.5, 1.0);
        } else if (uSurfaceDebug == 4) {
          gl_FragColor = vec4(vec3(roughnessFactor), 1.0);
        } else if (uSurfaceDebug == 5) {
          float fr = pow(1.0 - clamp(dot(normalize(vSspWorldNormal), normalize(cameraPosition - vSspWorldPos)), 0.0, 1.0), 4.0);
          gl_FragColor = vec4(mix(vec3(0.08, 0.06, 0.18), vec3(0.25, 0.92, 1.0), fr), 1.0);
        }
        #include <dithering_fragment>`,
      );
  };

  return mat as StylizedPbrMaterial;
}

/** Builds a full Stylized PBR Material from one of the 6 procedural photogrammetry/toybox presets. */
export function createPresetMaterial(preset: PbrMaterialPreset): StylizedPbrMaterial {
  const maps = getPbrTextureSet(preset.id);
  const useTransmission = preset.transmission > 0.01 && !isSoftwareGl;
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(preset.baseColor),
    map: maps.albedo,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: maps.roughness,
    roughness: preset.roughness,
    metalnessMap: maps.metalness,
    metalness: preset.metalness,
    aoMap: maps.ao,
    aoMapIntensity: 0.72,
    displacementMap: maps.height,
    displacementScale: preset.displacementScale,
    displacementBias: -preset.displacementScale * 0.5,
    clearcoat: preset.clearcoat,
    clearcoatRoughness: preset.clearcoatRoughness,
    clearcoatNormalMap: maps.normal,
    clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
    sheen: preset.sheen,
    sheenRoughness: preset.sheenRoughness,
    sheenColor: new THREE.Color(preset.sheenColor),
    anisotropy: preset.anisotropy,
    anisotropyRotation: preset.anisotropyRotation,
    iridescence: preset.iridescence,
    iridescenceIOR: preset.iridescenceIOR,
    iridescenceThicknessRange: [120, 480],
    transmission: useTransmission ? preset.transmission : 0,
    transparent: !useTransmission && preset.transmission > 0.1,
    opacity: !useTransmission && preset.transmission > 0.1 ? Math.max(0.52, 1 - preset.transmission * 0.45) : 1,
    ior: preset.ior,
    thickness: preset.thickness,
    attenuationColor: new THREE.Color(preset.attenuationColor),
    attenuationDistance: 1.8,
    envMapIntensity: 1.15,
  });

  const styled = attachStylizedPbrShader(mat, {
    multiScatter: preset.multiScatter,
    sssStrength: preset.sssStrength,
    sssColor: preset.sssColor,
    pomDepth: preset.pomDepth,
    detailStrength: preset.detailStrength,
    triplanar: preset.triplanar,
    textureBombing: preset.textureBombing,
    layerBlend: preset.layerBlend,
    heightMap: maps.height,
    thicknessMap: maps.thickness,
    uvScale: 1.0,
  });
  styled.userData.presetId = preset.id;
  return styled;
}
