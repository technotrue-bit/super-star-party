/**
 * SUPER STAR PARTY — Interactive 3D Graphics, Material & Camera Lab Screen.
 *
 * Full-viewport 3D studio stage showcasing all 25 Materials & Surfaces and all
 * 27 Camera & Image Pipeline techniques live on multi-part toybox specimens,
 * with a single collapsible bottom dock (zero mid-viewport clutter, zero
 * backdrop-filter over WebGL, tabular numerals, and full GPU disposal).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { palette } from "@ssp/shared/palette";
import { world } from "../main";
import { LUT_PRESETS, type LutPresetId } from "../render/cameraMath";
import { getCameraPipeline } from "../render/cameraPipeline";
import { createDecalManager, type DecalManager } from "../render/decalSystem";
import {
  cameraState,
  isSoftwareGl,
  resetGraphicsDefaults,
  subscribeGraphics,
  surfaceState,
  updateCameraState,
  updateSurfaceState,
  type AntiAliasMode,
  type CameraDebugMode,
  type SurfaceDebugMode,
  type ToneMapMode,
} from "../render/graphicsState";
import {
  PBR_PRESETS,
  type DecalStampId,
  type PbrMaterialPreset,
} from "../render/pbrTextures";
import { resetCameraHistory } from "../render/postFx";
import {
  createPresetMaterial,
  ensureStudioEnvironment,
  type StylizedPbrMaterial,
} from "../render/stylizedPbr";
import { getSharedVirtualTexture } from "../render/virtualTexture";
import { spatialAudio, type ReverbZoneId } from "../audio/spatialAudio";
import {
  applyLookDevPreset,
  computeReferenceDeltaE,
  createAbReviewOverlay,
  featureFlags,
  qualityMonitor,
  setFeatureFlag,
  type LookDevPresetId,
} from "../core/productionStudio";
import { gameFeel } from "../game/gameFeel";
import { createNatureBiomeDiorama, type NatureDioramaHandle } from "../render/geometryAndNature";
import {
  BvhPathTracer,
  lightingState,
  physicalSunSkyIntensity,
  resetLightingDefaults,
  updateLightingState,
} from "../render/lightingAndGi";
import { perfEngine, runAsyncComputeJob } from "../render/performanceEngine";
import {
  createAtmosphericSkyDome,
  createFftOceanSurface,
  createRainWeatherSystem,
  type AtmosphericSkyHandle,
  type FftOceanHandle,
  type RainSystemHandle,
} from "../render/skyWaterWeather";
import { showSubtitle } from "../ui/accessibilityAndLocale";
import { ui as uiKit } from "../ui/kit";
import { screens, type Screen } from "./screenManager";

type SpecimenId = "orb" | "terrain" | "crown" | "tile" | "nature" | "ocean";
type DockMode = "materials" | "camera" | "world";
type MatTab = "presets" | "optics" | "relief" | "weather" | "debug";
type CamTab = "exposure" | "lens" | "aa" | "temporal" | "debug";
type WorldTab = "light" | "audio" | "perf" | "studio";

function ensureUv2AndTangents(geo: THREE.BufferGeometry): void {
  const uv = geo.getAttribute("uv");
  if (uv && !geo.getAttribute("uv2")) {
    geo.setAttribute("uv2", uv);
  }
  if (geo.index && geo.getAttribute("normal") && uv) {
    try {
      geo.computeTangents();
    } catch {
      /* non-indexed or degenerate fallback */
    }
  }
}

export const graphicsLabScreen: Screen = {
  id: "lab",

  enter() {
    const scene = world.scene;
    const camera = world.camera;
    const renderer = world.renderer;
    if (!scene || !camera || !renderer) return;

    const prevBg = scene.background;
    const prevFog = scene.fog;
    scene.background = new THREE.Color("#161029");
    scene.fog = new THREE.Fog("#161029", 18, 48);

    // Dim global boot lights so studio 3-point rig shines cleanly
    const worldHemi = scene.getObjectByName("world:hemi");
    const worldKey = scene.getObjectByName("world:key");
    const worldRim = scene.getObjectByName("world:rim");
    const prevHemiVis = worldHemi?.visible ?? true;
    const prevKeyVis = worldKey?.visible ?? true;
    const prevRimVis = worldRim?.visible ?? true;
    if (worldHemi) worldHemi.visible = false;
    if (worldKey) worldKey.visible = false;
    if (worldRim) worldRim.visible = false;

    void ensureStudioEnvironment(renderer, scene);

    const root = new THREE.Group();
    root.name = "graphics-lab:root";
    scene.add(root);

    // ---- 3-Point Studio Lighting Rig ----
    const hemi = new THREE.HemisphereLight("#dbe6ff", "#1c1233", 0.52);
    root.add(hemi);

    const keyLight = new THREE.DirectionalLight("#fff4e0", 1.85);
    keyLight.position.set(4.8, 7.6, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 512 : 1024, isSoftwareGl ? 512 : 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    root.add(keyLight);

    const rimLight = new THREE.DirectionalLight("#5ce4ff", 1.15);
    rimLight.position.set(-5.2, 4.0, -4.8);
    root.add(rimLight);

    const warmFill = new THREE.PointLight("#ff6cb8", 0.95, 16, 1.5);
    warmFill.position.set(-3.4, 2.2, 3.8);
    root.add(warmFill);

    // ---- Studio Turntable Pedestal + Studio Floor ----
    const floorGeo = new THREE.CircleGeometry(14, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: "#17102a",
      roughness: 0.85,
      metalness: 0.08,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = -1.65;
    floorMesh.receiveShadow = true;
    root.add(floorMesh);

    const pedestalGeo = new THREE.CylinderGeometry(2.1, 2.35, 0.34, 48);
    const pedestalMat = new THREE.MeshPhysicalMaterial({
      color: "#22183d",
      roughness: 0.38,
      metalness: 0.45,
      clearcoat: 0.45,
      clearcoatRoughness: 0.2,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -1.48;
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    root.add(pedestal);

    const trimRingGeo = new THREE.TorusGeometry(2.14, 0.04, 14, 64);
    trimRingGeo.rotateX(Math.PI / 2);
    ensureUv2AndTangents(trimRingGeo);
    const trimRingMat = new THREE.MeshStandardMaterial({
      color: palette.sun,
      emissive: palette.sun,
      emissiveIntensity: 0.28,
      roughness: 0.28,
      metalness: 0.85,
    });
    const trimRing = new THREE.Mesh(trimRingGeo, trimRingMat);
    trimRing.position.y = -1.31;
    root.add(trimRing);

    // ---- Orbiting Motion Rig (for TAA / TAAU / Motion Blur / Disocclusion / SVGF testing) ----
    const motionGroup = new THREE.Group();
    root.add(motionGroup);
    const orbiterGeo = new THREE.IcosahedronGeometry(0.24, 2);
    const orbiterColors = ["#ffd23f", "#ff4f9a", "#38e8ff", "#5bf59c"];
    const orbiters: THREE.Mesh[] = orbiterColors.map((hex, idx) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.55,
        roughness: 0.22,
        metalness: 0.35,
        clearcoat: 1.0,
      });
      const mesh = new THREE.Mesh(orbiterGeo, m);
      mesh.userData.phase = (idx / orbiterColors.length) * Math.PI * 2;
      mesh.castShadow = true;
      motionGroup.add(mesh);
      return mesh;
    });
    let motionEnabled = true;

    // ---- Hero Specimen Container & Active Stylized PBR Material ----
    const specimenHolder = new THREE.Group();
    root.add(specimenHolder);

    const decals: DecalManager = createDecalManager(24);
    specimenHolder.add(decals.group);

    let activePreset: PbrMaterialPreset = PBR_PRESETS[0];
    let heroMat: StylizedPbrMaterial = createPresetMaterial(activePreset);
    let classicMat = new THREE.MeshToonMaterial({
      color: activePreset.baseColor,
      map: heroMat.map,
    });

    const accentMetalMat = new THREE.MeshPhysicalMaterial({
      color: "#ffd059",
      roughness: 0.24,
      metalness: 0.88,
      clearcoat: 0.55,
      clearcoatRoughness: 0.14,
    });
    const innerCoreMat = new THREE.MeshStandardMaterial({
      color: "#ff5ca8",
      emissive: "#ff4499",
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });
    const velvetPadMat = new THREE.MeshPhysicalMaterial({
      color: "#8f1d58",
      roughness: 0.88,
      metalness: 0,
      sheen: 1.0,
      sheenRoughness: 0.32,
      sheenColor: new THREE.Color("#ffb5dc"),
    });

    let activeSpecimen: SpecimenId = "orb";
    let tessSegments = isSoftwareGl ? 32 : 64;
    let heroMesh: THREE.Mesh | null = null;
    const specimenGeos: THREE.BufferGeometry[] = [];
    const specimenMeshes: THREE.Object3D[] = [];
    let activeNature: NatureDioramaHandle | null = null;
    let activeOcean: FftOceanHandle | null = null;
    let activeSky: AtmosphericSkyHandle | null = null;
    let lastMeshletCount = 0;

    const rainSystem: RainSystemHandle = createRainWeatherSystem(120, 12);
    root.add(rainSystem.group);
    const bvhPathTracer = new BvhPathTracer();
    const abReview = createAbReviewOverlay();

    // Local per-specimen material tweak state (syncs directly to heroMat + uniforms)
    const matControls = {
      roughness: activePreset.roughness,
      metalness: activePreset.metalness,
      multiScatter: activePreset.multiScatter,
      clearcoat: activePreset.clearcoat,
      sheen: activePreset.sheen,
      anisotropy: activePreset.anisotropy,
      sssStrength: activePreset.sssStrength,
      transmission: activePreset.transmission,
      iridescence: activePreset.iridescence,
      ior: activePreset.ior,
      normalScale: 1.0,
      pomDepth: activePreset.pomDepth,
      displacementScale: activePreset.displacementScale,
      detailStrength: activePreset.detailStrength,
      triplanar: activePreset.triplanar,
      textureBombing: activePreset.textureBombing,
      layerBlend: activePreset.layerBlend,
    };

    function applyMatControls(): void {
      const u = heroMat.userData.sspUniforms;
      heroMat.roughness = matControls.roughness;
      heroMat.metalness = matControls.metalness;
      heroMat.clearcoat = matControls.clearcoat;
      heroMat.sheen = matControls.sheen;
      heroMat.anisotropy = matControls.anisotropy;
      heroMat.iridescence = matControls.iridescence;
      heroMat.ior = matControls.ior;
      heroMat.normalScale.set(matControls.normalScale, matControls.normalScale);
      heroMat.displacementScale = matControls.displacementScale;
      heroMat.displacementBias = -matControls.displacementScale * 0.5;
      if (!isSoftwareGl) {
        heroMat.transmission = matControls.transmission;
        heroMat.transparent = false;
        heroMat.opacity = 1;
      } else {
        heroMat.transmission = 0;
        heroMat.transparent = matControls.transmission > 0.1;
        heroMat.opacity = matControls.transmission > 0.1 ? Math.max(0.55, 1 - matControls.transmission * 0.42) : 1;
      }
      u.uMultiScatter.value = matControls.multiScatter ? 1.0 : 0.0;
      u.uSssStrength.value = matControls.sssStrength;
      u.uPomDepth.value = matControls.pomDepth;
      u.uDetailStrength.value = matControls.detailStrength;
      u.uTriplanar.value = matControls.triplanar ? 1.0 : 0.0;
      u.uTextureBomb.value = matControls.textureBombing ? 1.0 : 0.0;
      u.uLayerBlend.value = matControls.layerBlend;
      if (heroMesh) {
        heroMesh.material = surfaceState.style === "pbr" ? heroMat : classicMat;
      }
    }

    function loadPreset(presetId: string): void {
      const found = PBR_PRESETS.find((p) => p.id === presetId) ?? PBR_PRESETS[0];
      activePreset = found;
      const oldHero = heroMat;
      const oldClassic = classicMat;
      heroMat = createPresetMaterial(found);
      classicMat = new THREE.MeshToonMaterial({
        color: found.baseColor,
        map: heroMat.map,
      });
      matControls.roughness = found.roughness;
      matControls.metalness = found.metalness;
      matControls.multiScatter = found.multiScatter;
      matControls.clearcoat = found.clearcoat;
      matControls.sheen = found.sheen;
      matControls.anisotropy = found.anisotropy;
      matControls.sssStrength = found.sssStrength;
      matControls.transmission = found.transmission;
      matControls.iridescence = found.iridescence;
      matControls.ior = found.ior;
      matControls.normalScale = 1.0;
      matControls.pomDepth = found.pomDepth;
      matControls.displacementScale = found.displacementScale;
      matControls.detailStrength = found.detailStrength;
      matControls.triplanar = found.triplanar;
      matControls.textureBombing = found.textureBombing;
      matControls.layerBlend = found.layerBlend;
      applyMatControls();
      oldHero.dispose();
      oldClassic.dispose();
    }

    function clearSpecimen(): void {
      decals.clear();
      if (activeNature) {
        specimenHolder.remove(activeNature.group);
        activeNature.dispose();
        activeNature = null;
      }
      if (activeOcean) {
        specimenHolder.remove(activeOcean.mesh);
        activeOcean.dispose();
        activeOcean = null;
      }
      if (activeSky) {
        root.remove(activeSky.mesh);
        activeSky.dispose();
        activeSky = null;
      }
      for (const obj of specimenMeshes) {
        const ownMat = obj.userData.ownMat as THREE.Material | undefined;
        ownMat?.dispose();
        specimenHolder.remove(obj);
      }
      specimenMeshes.length = 0;
      for (const g of specimenGeos) g.dispose();
      specimenGeos.length = 0;
      heroMesh = null;
    }

    function buildSpecimen(kind: SpecimenId): void {
      clearSpecimen();
      activeSpecimen = kind;
      const segs = tessSegments;
      const activeMat = surfaceState.style === "pbr" ? heroMat : classicMat;

      if (kind === "orb") {
        const sphereGeo = new THREE.SphereGeometry(1.18, segs, Math.max(16, Math.floor(segs * 0.75)));
        ensureUv2AndTangents(sphereGeo);
        specimenGeos.push(sphereGeo);
        heroMesh = new THREE.Mesh(sphereGeo, activeMat);
        heroMesh.position.y = 0.08;
        heroMesh.castShadow = true;
        heroMesh.receiveShadow = true;
        specimenHolder.add(heroMesh);
        specimenMeshes.push(heroMesh);

        const coreGeo = new THREE.OctahedronGeometry(0.42, 1);
        specimenGeos.push(coreGeo);
        const core = new THREE.Mesh(coreGeo, innerCoreMat);
        core.position.y = 0.08;
        specimenHolder.add(core);
        specimenMeshes.push(core);

        const bandGeo = new THREE.TorusGeometry(1.48, 0.075, 16, 64);
        ensureUv2AndTangents(bandGeo);
        specimenGeos.push(bandGeo);
        const band = new THREE.Mesh(bandGeo, accentMetalMat);
        band.position.y = 0.08;
        band.rotation.x = Math.PI * 0.36;
        band.castShadow = true;
        specimenHolder.add(band);
        specimenMeshes.push(band);
      } else if (kind === "terrain") {
        const slabGeo = new THREE.PlaneGeometry(3.2, 3.2, segs, segs);
        slabGeo.rotateX(-Math.PI / 2);
        ensureUv2AndTangents(slabGeo);
        specimenGeos.push(slabGeo);
        heroMesh = new THREE.Mesh(slabGeo, activeMat);
        heroMesh.position.y = -0.35;
        heroMesh.castShadow = true;
        heroMesh.receiveShadow = true;
        specimenHolder.add(heroMesh);
        specimenMeshes.push(heroMesh);

        const frameGeo = new THREE.BoxGeometry(3.45, 0.28, 3.45);
        specimenGeos.push(frameGeo);
        const frame = new THREE.Mesh(frameGeo, pedestalMat);
        frame.position.y = -0.56;
        frame.receiveShadow = true;
        frame.castShadow = true;
        specimenHolder.add(frame);
        specimenMeshes.push(frame);
      } else if (kind === "crown") {
        const baseGeo = new THREE.CylinderGeometry(1.12, 0.92, 0.78, segs, Math.max(8, Math.floor(segs / 4)), true);
        ensureUv2AndTangents(baseGeo);
        specimenGeos.push(baseGeo);
        heroMesh = new THREE.Mesh(baseGeo, activeMat);
        heroMesh.position.y = -0.05;
        heroMesh.castShadow = true;
        heroMesh.receiveShadow = true;
        specimenHolder.add(heroMesh);
        specimenMeshes.push(heroMesh);

        const cushionGeo = new THREE.SphereGeometry(0.95, 32, 20);
        cushionGeo.scale(1, 0.62, 1);
        specimenGeos.push(cushionGeo);
        const cushion = new THREE.Mesh(cushionGeo, velvetPadMat);
        cushion.position.y = 0.16;
        cushion.castShadow = true;
        specimenHolder.add(cushion);
        specimenMeshes.push(cushion);

        const rimGeo = new THREE.TorusGeometry(0.96, 0.08, 16, 48);
        rimGeo.rotateX(Math.PI / 2);
        specimenGeos.push(rimGeo);
        const rim = new THREE.Mesh(rimGeo, accentMetalMat);
        rim.position.y = -0.44;
        specimenHolder.add(rim);
        specimenMeshes.push(rim);

        const spireGeo = new THREE.ConeGeometry(0.22, 0.56, 12);
        const gemGeo = new THREE.SphereGeometry(0.13, 16, 16);
        specimenGeos.push(spireGeo, gemGeo);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const spire = new THREE.Mesh(spireGeo, accentMetalMat);
          spire.position.set(Math.cos(a) * 1.06, 0.54, Math.sin(a) * 1.06);
          spire.castShadow = true;
          specimenHolder.add(spire);
          specimenMeshes.push(spire);

          const gem = new THREE.Mesh(gemGeo, innerCoreMat);
          gem.position.set(Math.cos(a) * 1.06, 0.84, Math.sin(a) * 1.06);
          specimenHolder.add(gem);
          specimenMeshes.push(gem);
        }
      } else if (kind === "tile") {
        const diskGeo = new THREE.CylinderGeometry(1.42, 1.5, 0.42, segs, Math.max(4, Math.floor(segs / 8)));
        ensureUv2AndTangents(diskGeo);
        specimenGeos.push(diskGeo);
        heroMesh = new THREE.Mesh(diskGeo, activeMat);
        heroMesh.position.y = -0.4;
        heroMesh.castShadow = true;
        heroMesh.receiveShadow = true;
        specimenHolder.add(heroMesh);
        specimenMeshes.push(heroMesh);

        const bezelGeo = new THREE.TorusGeometry(1.52, 0.09, 16, 64);
        bezelGeo.rotateX(Math.PI / 2);
        specimenGeos.push(bezelGeo);
        const bezel = new THREE.Mesh(bezelGeo, accentMetalMat);
        bezel.position.y = -0.35;
        bezel.castShadow = true;
        specimenHolder.add(bezel);
        specimenMeshes.push(bezel);

        const domeGeo = new THREE.SphereGeometry(0.72, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.5);
        specimenGeos.push(domeGeo);
        const domeMat = new THREE.MeshPhysicalMaterial({
          color: "#a8f0ff",
          roughness: 0.06,
          metalness: 0,
          clearcoat: 1.0,
          iridescence: 0.85,
          transmission: isSoftwareGl ? 0 : 0.82,
          transparent: isSoftwareGl,
          opacity: isSoftwareGl ? 0.52 : 1,
          ior: 1.48,
          thickness: 0.8,
        });
        const dome = new THREE.Mesh(domeGeo, domeMat);
        dome.position.y = -0.2;
        specimenHolder.add(dome);
        specimenMeshes.push(dome);
        dome.userData.ownMat = domeMat;
      } else if (kind === "nature") {
        activeNature = createNatureBiomeDiorama();
        activeNature.group.scale.setScalar(0.68);
        activeNature.group.position.y = -0.15;
        specimenHolder.add(activeNature.group);
        lastMeshletCount = activeNature.meshletCount;
        activeSky = createAtmosphericSkyDome(62);
        root.add(activeSky.mesh);
      } else {
        // Ocean + Rayleigh/Mie Atmospheric Sky Dome
        activeOcean = createFftOceanSurface(4.2);
        activeOcean.mesh.position.y = -0.25;
        specimenHolder.add(activeOcean.mesh);
        activeSky = createAtmosphericSkyDome(65);
        root.add(activeSky.mesh);

        const buoyGeo = new THREE.SphereGeometry(0.38, 24, 18);
        specimenGeos.push(buoyGeo);
        const buoy = new THREE.Mesh(buoyGeo, accentMetalMat);
        buoy.position.set(0, 0.12, 0);
        buoy.castShadow = true;
        specimenHolder.add(buoy);
        specimenMeshes.push(buoy);
      }

      heroMat.userData.sspUniforms.uUvScale.value = kind === "terrain" ? 2.0 : 1.0;
    }

    buildSpecimen("orb");

    // ---- Camera + OrbitControls ----
    camera.fov = 42;
    camera.position.set(0.2, 1.45, 5.15);
    camera.lookAt(0, -0.1, 0);
    camera.updateProjectionMatrix();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, -0.1, 0);
    controls.minDistance = 2.1;
    controls.maxDistance = 12.5;
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.update();
    resetCameraHistory();

    // ---- Raycaster: Click-to-Stamp Decals OR Click-to-Focus Bokeh DOF ----
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let activeStamp: DecalStampId | "focus" = "focus";
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 7) return;
      if (!heroMesh) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) {
        return;
      }
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(heroMesh, false);
      if (hits.length === 0) return;
      const hit = hits[0];
      if (activeStamp === "focus") {
        const dist = Number(hit.distance.toFixed(2));
        updateCameraState({ focusDistance: Math.max(1.5, Math.min(28, dist)) });
        renderDockBody();
      } else if (hit.face) {
        const worldNormal = hit.face.normal
          .clone()
          .transformDirection(heroMesh.matrixWorld)
          .normalize();
        decals.stamp(heroMesh, hit.point, worldNormal, activeStamp, 0.58, (decals.count() * 0.85) % (Math.PI * 2));
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // ---- Minimal Top Bar + Collapsible Bottom Dock UI ----
    uiKit.clearScreen();
    const ui = document.createElement("div");
    ui.style.cssText = "position:fixed;inset:0;z-index:45;pointer-events:none;";
    document.body.appendChild(ui);
    let dockMode: DockMode = "materials";
    let matTab: MatTab = "presets";
    let camTab: CamTab = "exposure";
    let worldTab: WorldTab = "light";
    let dockCollapsed = false;
    let vtCanvas: HTMLCanvasElement | null = null;
    let perfMetaEl: HTMLDivElement | null = null;
    let heatmapCanvas: HTMLCanvasElement | null = null;
    let workerStatusText = "Idle (click to run Web Worker job)";
    let lastPtStats = "Click 'Render BVH Path Trace' to run multi-bounce NEE + Russian Roulette";
    let ptDataUrl: string | null = null;
    let ambienceOn = false;

    const styleEl = document.createElement("style");
    styleEl.textContent = `
      .glab-root {
        position: absolute; inset: 0; pointer-events: none;
        display: flex; flex-direction: column; justify-content: space-between;
        padding: 12px 14px; font-family: 'Fredoka', system-ui, sans-serif; color: #f6f3ff;
        user-select: none;
      }
      .glab-top {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        flex-wrap: wrap; pointer-events: none;
      }
      .glab-top-group {
        display: flex; align-items: center; gap: 6px; pointer-events: auto;
        background: rgba(18, 13, 36, 0.92); border: 1.5px solid rgba(255, 255, 255, 0.16);
        border-radius: 12px; padding: 5px 8px;
      }
      .glab-title {
        font-size: 13px; font-weight: 700; letter-spacing: 0.06em; color: #ffd84d;
        padding: 0 6px;
      }
      .glab-telemetry {
        font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums;
        color: #c7e7ff; padding: 0 6px;
      }
      .glab-btn {
        appearance: none; border: 1.5px solid rgba(255,255,255,0.16);
        background: #251c45; color: #f3f0ff; border-radius: 8px;
        padding: 5px 10px; font: 600 12px/1 'Fredoka', system-ui, sans-serif;
        cursor: pointer; transition: background 0.12s, border-color 0.12s, transform 0.08s;
      }
      .glab-btn:hover { background: #342861; border-color: rgba(255,255,255,0.34); }
      .glab-btn:active { transform: translateY(1px); }
      .glab-btn.active {
        background: #ffd84d; color: #19102e; border-color: #fff3b8;
      }
      .glab-btn.accent {
        background: #ff4f9a; color: #ffffff; border-color: #ff94c2;
      }
      .glab-dock-wrap {
        display: flex; flex-direction: column; align-items: center; width: 100%;
        pointer-events: none;
      }
      .glab-dock {
        width: min(1040px, 100%); pointer-events: auto;
        background: rgba(18, 13, 36, 0.94); border: 1.5px solid rgba(255,255,255,0.18);
        border-radius: 14px; overflow: hidden;
      }
      .glab-dock-bar {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 7px 10px; border-bottom: 1px solid rgba(255,255,255,0.12);
        flex-wrap: wrap;
      }
      .glab-seg { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
      .glab-body {
        padding: 10px 12px; display: grid;
        grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
        gap: 8px 14px; max-height: 215px; overflow-y: auto;
      }
      .glab-body.collapsed { display: none; }
      .glab-field {
        display: flex; flex-direction: column; gap: 4px;
      }
      .glab-field-head {
        display: flex; justify-content: space-between; align-items: center;
        font-size: 11.5px; font-weight: 600; color: #d8d1f2;
        font-variant-numeric: tabular-nums;
      }
      .glab-field-val { color: #ffd84d; font-variant-numeric: tabular-nums; }
      .glab-range {
        width: 100%; accent-color: #ffd84d; cursor: pointer; height: 16px;
      }
      .glab-row {
        display: flex; flex-wrap: wrap; gap: 5px; align-items: center;
      }
      .glab-span-full { grid-column: 1 / -1; }
      .glab-vt-box {
        display: flex; align-items: center; gap: 10px;
        background: #120d26; border: 1px solid rgba(255,255,255,0.14);
        border-radius: 8px; padding: 6px 10px;
      }
      .glab-vt-meta {
        font-size: 11.5px; line-height: 1.35; color: #cfd5ff;
        font-variant-numeric: tabular-nums;
      }
      .glab-hint {
        font-size: 11px; color: #9fa7d8;
      }
    `;
    ui.appendChild(styleEl);

    const rootEl = document.createElement("div");
    rootEl.className = "glab-root";
    ui.appendChild(rootEl);

    // ---- Top Bar ----
    const topBar = document.createElement("div");
    topBar.className = "glab-top";
    rootEl.appendChild(topBar);

    const leftGroup = document.createElement("div");
    leftGroup.className = "glab-top-group";
    topBar.appendChild(leftGroup);

    const backBtn = document.createElement("button");
    backBtn.className = "glab-btn";
    backBtn.textContent = "◀ BACK";
    backBtn.onclick = () => screens.goto("mode");
    leftGroup.appendChild(backBtn);

    const titleEl = document.createElement("span");
    titleEl.className = "glab-title";
    titleEl.textContent = "GRAPHICS LAB";
    leftGroup.appendChild(titleEl);

    const specButtons = new Map<SpecimenId, HTMLButtonElement>();
    const specs: Array<[SpecimenId, string]> = [
      ["orb", "Orb"],
      ["terrain", "Terrain"],
      ["crown", "Crown"],
      ["tile", "Board Tile"],
      ["nature", "Nature"],
      ["ocean", "Ocean"],
    ];
    for (const [id, label] of specs) {
      const b = document.createElement("button");
      b.className = `glab-btn${id === activeSpecimen ? " active" : ""}`;
      b.textContent = label;
      b.onclick = () => {
        buildSpecimen(id);
        for (const [sid, btn] of specButtons) btn.classList.toggle("active", sid === id);
      };
      specButtons.set(id, b);
      leftGroup.appendChild(b);
    }

    const motionBtn = document.createElement("button");
    motionBtn.className = "glab-btn active";
    motionBtn.textContent = "Motion Rig";
    motionBtn.onclick = () => {
      motionEnabled = !motionEnabled;
      motionGroup.visible = motionEnabled;
      motionBtn.classList.toggle("active", motionEnabled);
    };
    leftGroup.appendChild(motionBtn);

    const rightGroup = document.createElement("div");
    rightGroup.className = "glab-top-group";
    topBar.appendChild(rightGroup);

    const telemetryEl = document.createElement("span");
    telemetryEl.className = "glab-telemetry";
    telemetryEl.textContent = "AgX · f/2.8 · 1/125 · ISO 200";
    rightGroup.appendChild(telemetryEl);

    // ---- Bottom Collapsible Dock ----
    const dockWrap = document.createElement("div");
    dockWrap.className = "glab-dock-wrap";
    rootEl.appendChild(dockWrap);

    const dock = document.createElement("div");
    dock.className = "glab-dock";
    dockWrap.appendChild(dock);

    const dockBar = document.createElement("div");
    dockBar.className = "glab-dock-bar";
    dock.appendChild(dockBar);

    const modeSeg = document.createElement("div");
    modeSeg.className = "glab-seg";
    dockBar.appendChild(modeSeg);

    const tabSeg = document.createElement("div");
    tabSeg.className = "glab-seg";
    dockBar.appendChild(tabSeg);

    const actionSeg = document.createElement("div");
    actionSeg.className = "glab-seg";
    dockBar.appendChild(actionSeg);

    const matModeBtn = document.createElement("button");
    matModeBtn.className = "glab-btn accent";
    matModeBtn.textContent = "Materials & Surfaces";
    matModeBtn.onclick = () => {
      dockMode = "materials";
      dockCollapsed = false;
      renderDockChrome();
      renderDockBody();
    };
    modeSeg.appendChild(matModeBtn);

    const camModeBtn = document.createElement("button");
    camModeBtn.className = "glab-btn";
    camModeBtn.textContent = "Camera & Post-FX";
    camModeBtn.onclick = () => {
      dockMode = "camera";
      dockCollapsed = false;
      renderDockChrome();
      renderDockBody();
    };
    modeSeg.appendChild(camModeBtn);

    const worldModeBtn = document.createElement("button");
    worldModeBtn.className = "glab-btn";
    worldModeBtn.textContent = "World & Studio";
    worldModeBtn.onclick = () => {
      dockMode = "world";
      dockCollapsed = false;
      renderDockChrome();
      renderDockBody();
    };
    modeSeg.appendChild(worldModeBtn);

    const resetBtn = document.createElement("button");
    resetBtn.className = "glab-btn";
    resetBtn.textContent = "Reset";
    resetBtn.onclick = () => {
      resetGraphicsDefaults();
      resetLightingDefaults();
      loadPreset(activePreset.id);
      decals.clear();
      renderDockBody();
    };
    actionSeg.appendChild(resetBtn);

    const collapseBtn = document.createElement("button");
    collapseBtn.className = "glab-btn";
    collapseBtn.textContent = "▾ Hide (H)";
    collapseBtn.onclick = () => {
      dockCollapsed = !dockCollapsed;
      dockBody.classList.toggle("collapsed", dockCollapsed);
      collapseBtn.textContent = dockCollapsed ? "▴ Controls (H)" : "▾ Hide (H)";
    };
    actionSeg.appendChild(collapseBtn);

    const dockBody = document.createElement("div");
    dockBody.className = "glab-body";
    dock.appendChild(dockBody);

    // ---- UI Builders ----
    function addSlider(
      label: string,
      min: number,
      max: number,
      step: number,
      value: number,
      format: (v: number) => string,
      onChange: (v: number) => void,
    ): void {
      const wrap = document.createElement("div");
      wrap.className = "glab-field";
      const head = document.createElement("div");
      head.className = "glab-field-head";
      const lbl = document.createElement("span");
      lbl.textContent = label;
      const valEl = document.createElement("span");
      valEl.className = "glab-field-val";
      valEl.textContent = format(value);
      head.append(lbl, valEl);
      const inp = document.createElement("input");
      inp.type = "range";
      inp.className = "glab-range";
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(value);
      inp.oninput = () => {
        const v = Number(inp.value);
        valEl.textContent = format(v);
        onChange(v);
      };
      wrap.append(head, inp);
      dockBody.appendChild(wrap);
    }

    function addToggle(label: string, on: boolean, onToggle: (next: boolean) => void): void {
      const wrap = document.createElement("div");
      wrap.className = "glab-field";
      const head = document.createElement("div");
      head.className = "glab-field-head";
      const lbl = document.createElement("span");
      lbl.textContent = label;
      head.appendChild(lbl);
      const btn = document.createElement("button");
      btn.className = `glab-btn${on ? " active" : ""}`;
      btn.textContent = on ? "ON" : "OFF";
      btn.onclick = () => {
        onToggle(!on);
        renderDockBody();
      };
      wrap.append(head, btn);
      dockBody.appendChild(wrap);
    }

    function addChoiceRow<T extends string | number>(
      label: string,
      options: ReadonlyArray<[T, string]>,
      current: T,
      onPick: (val: T) => void,
      spanFull = false,
    ): void {
      const wrap = document.createElement("div");
      wrap.className = `glab-field${spanFull ? " glab-span-full" : ""}`;
      const head = document.createElement("div");
      head.className = "glab-field-head";
      const lbl = document.createElement("span");
      lbl.textContent = label;
      head.appendChild(lbl);
      const row = document.createElement("div");
      row.className = "glab-row";
      for (const [val, text] of options) {
        const b = document.createElement("button");
        b.className = `glab-btn${val === current ? " active" : ""}`;
        b.textContent = text;
        b.onclick = () => {
          onPick(val);
          renderDockBody();
        };
        row.appendChild(b);
      }
      wrap.append(head, row);
      dockBody.appendChild(wrap);
    }

    function renderDockChrome(): void {
      matModeBtn.className = `glab-btn${dockMode === "materials" ? " accent" : ""}`;
      camModeBtn.className = `glab-btn${dockMode === "camera" ? " accent" : ""}`;
      worldModeBtn.className = `glab-btn${dockMode === "world" ? " accent" : ""}`;
      dockBody.classList.toggle("collapsed", dockCollapsed);
      collapseBtn.textContent = dockCollapsed ? "▴ Controls (H)" : "▾ Hide (H)";

      tabSeg.innerHTML = "";
      if (dockMode === "materials") {
        const tabs: Array<[MatTab, string]> = [
          ["presets", "Presets & Blend"],
          ["optics", "Optics & BRDF"],
          ["relief", "Relief & Map"],
          ["weather", "Weather & Decals"],
          ["debug", "Surface Debug"],
        ];
        for (const [id, label] of tabs) {
          const b = document.createElement("button");
          b.className = `glab-btn${id === matTab ? " active" : ""}`;
          b.textContent = label;
          b.onclick = () => {
            matTab = id;
            renderDockChrome();
            renderDockBody();
          };
          tabSeg.appendChild(b);
        }
      } else if (dockMode === "camera") {
        const tabs: Array<[CamTab, string]> = [
          ["exposure", "Exposure & Color"],
          ["lens", "Lens & Optics"],
          ["aa", "AA & Upscale"],
          ["temporal", "Temporal & Denoise"],
          ["debug", "Camera Debug"],
        ];
        for (const [id, label] of tabs) {
          const b = document.createElement("button");
          b.className = `glab-btn${id === camTab ? " active" : ""}`;
          b.textContent = label;
          b.onclick = () => {
            camTab = id;
            renderDockChrome();
            renderDockBody();
          };
          tabSeg.appendChild(b);
        }
      } else {
        const tabs: Array<[WorldTab, string]> = [
          ["light", "Light & Sky"],
          ["audio", "Audio & Feel"],
          ["perf", "Perf & Net"],
          ["studio", "Studio QA"],
        ];
        for (const [id, label] of tabs) {
          const b = document.createElement("button");
          b.className = `glab-btn${id === worldTab ? " active" : ""}`;
          b.textContent = label;
          b.onclick = () => {
            worldTab = id;
            renderDockChrome();
            renderDockBody();
          };
          tabSeg.appendChild(b);
        }
      }
    }

    let vtMetaEl: HTMLDivElement | null = null;

    function renderDockBody(): void {
      dockBody.innerHTML = "";
      vtCanvas = null;
      vtMetaEl = null;
      perfMetaEl = null;
      heatmapCanvas = null;

      if (dockMode === "materials") {
        if (matTab === "presets") {
          addChoiceRow(
            "Photogrammetry & Optical Presets",
            PBR_PRESETS.map((p) => [p.id, p.name] as [string, string]),
            activePreset.id,
            (id) => loadPreset(id),
            true,
          );
          addChoiceRow(
            "Visual Style",
            [
              ["pbr", "Stylized PBR Toybox"],
              ["cel", "Classic Cel"],
            ],
            surfaceState.style,
            (style) => {
              updateSurfaceState({ style });
              applyMatControls();
            },
          );
          addSlider("3-Layer Height Blend", 0, 1, 0.02, matControls.layerBlend, (v) => `${Math.round(v * 100)}%`, (v) => {
            matControls.layerBlend = v;
            applyMatControls();
          });
          addSlider("Roughness", 0.04, 1, 0.02, matControls.roughness, (v) => v.toFixed(2), (v) => {
            matControls.roughness = v;
            applyMatControls();
          });
          addSlider("Metalness", 0, 1, 0.02, matControls.metalness, (v) => v.toFixed(2), (v) => {
            matControls.metalness = v;
            applyMatControls();
          });
        } else if (matTab === "optics") {
          addSlider("Roughness (GGX)", 0.04, 1, 0.02, matControls.roughness, (v) => v.toFixed(2), (v) => {
            matControls.roughness = v;
            applyMatControls();
          });
          addSlider("Metalness", 0, 1, 0.02, matControls.metalness, (v) => v.toFixed(2), (v) => {
            matControls.metalness = v;
            applyMatControls();
          });
          addToggle("Multi-Scatter Energy", matControls.multiScatter, (on) => {
            matControls.multiScatter = on;
            applyMatControls();
          });
          addSlider("Clearcoat", 0, 1, 0.02, matControls.clearcoat, (v) => v.toFixed(2), (v) => {
            matControls.clearcoat = v;
            applyMatControls();
          });
          addSlider("Velvet Sheen", 0, 1, 0.02, matControls.sheen, (v) => v.toFixed(2), (v) => {
            matControls.sheen = v;
            applyMatControls();
          });
          addSlider("Anisotropy", 0, 1, 0.02, matControls.anisotropy, (v) => v.toFixed(2), (v) => {
            matControls.anisotropy = v;
            applyMatControls();
          });
          addSlider("Subsurface (SSS)", 0, 1.4, 0.04, matControls.sssStrength, (v) => v.toFixed(2), (v) => {
            matControls.sssStrength = v;
            applyMatControls();
          });
          addSlider("Transmission", 0, 0.95, 0.03, matControls.transmission, (v) => v.toFixed(2), (v) => {
            matControls.transmission = v;
            applyMatControls();
          });
          addSlider("Thin-Film Iridescence", 0, 1, 0.02, matControls.iridescence, (v) => v.toFixed(2), (v) => {
            matControls.iridescence = v;
            applyMatControls();
          });
          addSlider("Fresnel IOR", 1.05, 2.33, 0.02, matControls.ior, (v) => v.toFixed(2), (v) => {
            matControls.ior = v;
            applyMatControls();
          });
        } else if (matTab === "relief") {
          addSlider("Normal Map Depth", 0, 2.0, 0.05, matControls.normalScale, (v) => v.toFixed(2), (v) => {
            matControls.normalScale = v;
            applyMatControls();
          });
          addSlider("Parallax Occlusion (POM)", 0, 0.09, 0.004, matControls.pomDepth, (v) => v.toFixed(3), (v) => {
            matControls.pomDepth = v;
            applyMatControls();
          });
          addSlider("Vertex Displacement", 0, 0.25, 0.01, matControls.displacementScale, (v) => v.toFixed(2), (v) => {
            matControls.displacementScale = v;
            applyMatControls();
          });
          addChoiceRow(
            "Mesh Tessellation",
            [
              [16, "16"],
              [32, "32"],
              [64, "64"],
              [96, "96"],
            ],
            tessSegments,
            (seg) => {
              tessSegments = seg;
              buildSpecimen(activeSpecimen);
            },
          );
          addSlider("Micro-Detail Map", 0, 1, 0.04, matControls.detailStrength, (v) => `${Math.round(v * 100)}%`, (v) => {
            matControls.detailStrength = v;
            applyMatControls();
          });
          addToggle("Triplanar Projection", matControls.triplanar, (on) => {
            matControls.triplanar = on;
            applyMatControls();
          });
          addToggle("Anti-Tiling Bombing", matControls.textureBombing, (on) => {
            matControls.textureBombing = on;
            applyMatControls();
          });
        } else if (matTab === "weather") {
          addSlider("Wetness & Puddles", 0, 1, 0.02, surfaceState.wetness, (v) => `${Math.round(v * 100)}%`, (v) => {
            updateSurfaceState({ wetness: v });
          });
          addSlider("Snow / Dust Cover", 0, 1, 0.02, surfaceState.snowDust, (v) => `${Math.round(v * 100)}%`, (v) => {
            updateSurfaceState({ snowDust: v });
          });
          addChoiceRow(
            "Accumulation Type",
            [
              ["snow", "Snow"],
              ["dust", "Fairground Dust"],
            ],
            surfaceState.snowKind,
            (snowKind) => updateSurfaceState({ snowKind }),
          );
          addSlider("Edge Wear & Weathering", 0, 1, 0.02, surfaceState.wear, (v) => `${Math.round(v * 100)}%`, (v) => {
            updateSurfaceState({ wear: v });
          });
          addChoiceRow<DecalStampId | "focus">(
            "Click-on-Specimen Action (Decal Projection vs Focus)",
            [
              ["focus", "Click-to-Focus"],
              ["star-chalk", "Star Chalk"],
              ["paint-splash", "Paint Splash"],
              ["scuff-wear", "Scuff Wear"],
              ["puddle-ring", "Puddle Ring"],
            ],
            activeStamp,
            (st) => {
              activeStamp = st;
            },
            true,
          );
          const clearWrap = document.createElement("div");
          clearWrap.className = "glab-field";
          const clearBtn = document.createElement("button");
          clearBtn.className = "glab-btn";
          clearBtn.textContent = `Clear Decals (${decals.count()})`;
          clearBtn.onclick = () => {
            decals.clear();
            renderDockBody();
          };
          clearWrap.appendChild(clearBtn);
          dockBody.appendChild(clearWrap);
        } else {
          // Surface Debug tab
          addChoiceRow<SurfaceDebugMode>(
            "Surface Diagnostic View",
            [
              ["none", "Shaded"],
              ["texel", "Texel Density"],
              ["vt", "Virtual Texture"],
              ["normal", "World Normal"],
              ["roughness", "Roughness"],
              ["fresnel", "Fresnel"],
            ],
            surfaceState.surfaceDebug,
            (surfaceDebug) => updateSurfaceState({ surfaceDebug }),
            true,
          );
          addToggle("Specular AA", surfaceState.specularAA, (specularAA) => updateSurfaceState({ specularAA }));
          addToggle("Mip-Mapping", surfaceState.mipMapping, (mipMapping) => updateSurfaceState({ mipMapping }));
          addChoiceRow<1 | 4 | 8 | 16>(
            "Anisotropic Filter",
            [
              [1, "1×"],
              [4, "4×"],
              [8, "8×"],
              [16, "16×"],
            ],
            surfaceState.anisotropy === 2 ? 4 : surfaceState.anisotropy,
            (anisotropy) => updateSurfaceState({ anisotropy }),
          );

          // Live 8x8 Virtual Texture Physical Cache visualizer
          const vtBox = document.createElement("div");
          vtBox.className = "glab-vt-box glab-span-full";
          const c = document.createElement("canvas");
          c.width = 64;
          c.height = 64;
          c.style.width = "56px";
          c.style.height = "56px";
          c.style.borderRadius = "6px";
          c.style.border = "1px solid rgba(255,255,255,0.2)";
          vtCanvas = c;
          const meta = document.createElement("div");
          meta.className = "glab-vt-meta";
          vtMetaEl = meta;
          vtBox.append(c, meta);
          dockBody.appendChild(vtBox);
        }
      } else if (dockMode === "camera") {
        // ---- Camera & Post-FX Tabs ----
        if (camTab === "exposure") {
          addChoiceRow<ToneMapMode>(
            "Tone Mapping",
            [
              ["agx", "AgX"],
              ["aces", "ACES"],
              ["neutral", "Neutral"],
              ["off", "Off"],
            ],
            cameraState.toneMap,
            (toneMap) => updateCameraState({ toneMap }),
          );
          addToggle("Auto Eye Adaptation", cameraState.autoExposure, (autoExposure) =>
            updateCameraState({ autoExposure }),
          );
          addSlider("Aperture", 1.4, 16, 0.2, cameraState.aperture, (v) => `f/${v.toFixed(1)}`, (aperture) =>
            updateCameraState({ aperture }),
          );
          addSlider(
            "Shutter Speed",
            30,
            2000,
            10,
            cameraState.shutterDenominator,
            (v) => `1/${Math.round(v)}s`,
            (shutterDenominator) => updateCameraState({ shutterDenominator }),
          );
          addSlider("Sensor ISO", 100, 3200, 50, cameraState.iso, (v) => `ISO ${Math.round(v)}`, (iso) =>
            updateCameraState({ iso }),
          );
          addSlider(
            "EV Bias",
            -2,
            2,
            0.1,
            cameraState.evBias,
            (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)} EV`,
            (evBias) => updateCameraState({ evBias }),
          );
          addSlider(
            "White Balance",
            2800,
            9500,
            100,
            cameraState.whiteBalanceK,
            (v) => `${Math.round(v)}K`,
            (whiteBalanceK) => updateCameraState({ whiteBalanceK }),
          );
          addSlider(
            "WB Tint",
            -1,
            1,
            0.05,
            cameraState.whiteBalanceTint,
            (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`,
            (whiteBalanceTint) => updateCameraState({ whiteBalanceTint }),
          );
          addChoiceRow<LutPresetId>(
            "3D Color Grading LUT",
            LUT_PRESETS.map((l) => [l.id, l.label] as [LutPresetId, string]),
            cameraState.lutPreset,
            (lutPreset) => updateCameraState({ lutPreset }),
            true,
          );
          addSlider("LUT Strength", 0, 1, 0.05, cameraState.lutStrength, (v) => `${Math.round(v * 100)}%`, (lutStrength) =>
            updateCameraState({ lutStrength }),
          );
        } else if (camTab === "lens") {
          addToggle("Bokeh Depth of Field", cameraState.dofEnabled, (dofEnabled) => updateCameraState({ dofEnabled }));
          addSlider(
            "Focus Distance (or Click Mesh)",
            1.5,
            18,
            0.1,
            cameraState.focusDistance,
            (v) => `${v.toFixed(1)}m`,
            (focusDistance) => updateCameraState({ focusDistance }),
          );
          addToggle("Velocity Motion Blur", cameraState.motionBlurEnabled, (motionBlurEnabled) =>
            updateCameraState({ motionBlurEnabled }),
          );
          addSlider(
            "Motion Blur Gain",
            0,
            1.4,
            0.05,
            cameraState.motionBlurStrength,
            (v) => `${Math.round(v * 100)}%`,
            (motionBlurStrength) => updateCameraState({ motionBlurStrength }),
          );
          addSlider("Bloom Strength", 0, 1.2, 0.04, cameraState.bloomStrength, (v) => v.toFixed(2), (bloomStrength) =>
            updateCameraState({ bloomStrength }),
          );
          addSlider("Anamorphic Glare", 0, 1.2, 0.04, cameraState.anamorphicGlare, (v) => v.toFixed(2), (anamorphicGlare) =>
            updateCameraState({ anamorphicGlare }),
          );
          addSlider("Lens Flare", 0, 1.0, 0.04, cameraState.lensFlareStrength, (v) => v.toFixed(2), (lensFlareStrength) =>
            updateCameraState({ lensFlareStrength }),
          );
          addSlider("Film Halation", 0, 1.0, 0.04, cameraState.halationStrength, (v) => v.toFixed(2), (halationStrength) =>
            updateCameraState({ halationStrength }),
          );
          addSlider(
            "Chromatic Aberration",
            0,
            1.0,
            0.04,
            cameraState.chromaticAberration,
            (v) => v.toFixed(2),
            (chromaticAberration) => updateCameraState({ chromaticAberration }),
          );
          addSlider(
            "Lens Distortion",
            -0.5,
            0.5,
            0.02,
            cameraState.lensDistortion,
            (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`,
            (lensDistortion) => updateCameraState({ lensDistortion }),
          );
          addSlider("Cos⁴ Vignette", 0, 1.0, 0.04, cameraState.vignetteStrength, (v) => v.toFixed(2), (vignetteStrength) =>
            updateCameraState({ vignetteStrength }),
          );
          addSlider("ISO Film Grain", 0, 1.0, 0.04, cameraState.filmGrainStrength, (v) => v.toFixed(2), (filmGrainStrength) =>
            updateCameraState({ filmGrainStrength }),
          );
        } else if (camTab === "aa") {
          addChoiceRow<AntiAliasMode>(
            "Anti-Aliasing & Upscaling Mode",
            [
              ["taa", "TAA"],
              ["taau", "TAAU Upscale"],
              ["fxaa", "FXAA"],
              ["smaa", "SMAA"],
              ["msaa", "MSAA 4×"],
              ["off", "Off"],
            ],
            cameraState.aaMode,
            (aaMode) => updateCameraState({ aaMode }),
            true,
          );
          addChoiceRow<number>(
            "TAAU Internal Render Scale",
            [
              [0.5, "50% (Perf)"],
              [0.67, "67% (Balanced)"],
              [0.75, "75% (Quality)"],
              [1.0, "100% (Native)"],
            ],
            cameraState.taauScale,
            (taauScale) => updateCameraState({ taauScale, aaMode: "taau" }),
            true,
          );
        } else if (camTab === "temporal") {
          addSlider(
            "Anti-Ghosting Clamp",
            0.6,
            2.5,
            0.05,
            cameraState.ghostingClamp,
            (v) => `${v.toFixed(2)}σ`,
            (ghostingClamp) => updateCameraState({ ghostingClamp }),
          );
          addSlider(
            "Disocclusion Reject",
            0.1,
            1.0,
            0.05,
            cameraState.disocclusionSensitivity,
            (v) => v.toFixed(2),
            (disocclusionSensitivity) => updateCameraState({ disocclusionSensitivity }),
          );
          addSlider(
            "Temporal Stability (Karis)",
            0,
            1.0,
            0.05,
            cameraState.temporalStability,
            (v) => `${Math.round(v * 100)}%`,
            (temporalStability) => updateCameraState({ temporalStability }),
          );
          addChoiceRow(
            "Image Stabilization",
            [
              ["on", "Gimbal Stabilized"],
              ["off", "Handheld Micro-Shake"],
            ],
            cameraState.imageStabilization ? "on" : "off",
            (m) => updateCameraState({ imageStabilization: m === "on" }),
          );
          addToggle("SVGF À-Trous Denoiser", cameraState.svgfDenoise, (svgfDenoise) =>
            updateCameraState({ svgfDenoise }),
          );
          addSlider(
            "Denoiser Strength",
            0,
            1.0,
            0.05,
            cameraState.svgfStrength,
            (v) => `${Math.round(v * 100)}%`,
            (svgfStrength) => updateCameraState({ svgfStrength }),
          );
          addToggle("Blue-Noise Dithering", cameraState.blueNoiseDithering, (blueNoiseDithering) =>
            updateCameraState({ blueNoiseDithering }),
          );
        } else {
          // Camera Debug tab
          addChoiceRow<CameraDebugMode>(
            "Camera & Temporal Diagnostic View",
            [
              ["none", "Final Graded"],
              ["motion", "Motion Vectors"],
              ["disocclusion", "Disocclusion Mask"],
              ["depth", "Linear Depth"],
              ["bluenoise", "Blue Noise Pattern"],
            ],
            cameraState.cameraDebug,
            (cameraDebug) => updateCameraState({ cameraDebug }),
            true,
          );
          const hint = document.createElement("div");
          hint.className = "glab-hint glab-span-full";
          hint.textContent =
            "Tip: Keep Motion Rig ON and orbit the camera to inspect live depth-reprojected Motion Vectors and Disocclusion masks.";
          dockBody.appendChild(hint);
        }
      } else {
        // ---- World & Studio Mode (Light/Sky/BVH, Audio/Feel, Perf/Net, Studio QA) ----
        if (worldTab === "light") {
          addSlider("Sun Elevation", 6, 84, 1, lightingState.sunElevationDeg, (v) => `${Math.round(v)}°`, (sunElevationDeg) =>
            updateLightingState({ sunElevationDeg }),
          );
          addSlider("GTAO / SSAO", 0, 1, 0.05, lightingState.gtaoStrength, (v) => `${Math.round(v * 100)}%`, (gtaoStrength) =>
            updateLightingState({ gtaoStrength }),
          );
          addSlider("Screen-Space GI", 0, 1, 0.05, lightingState.ssgiStrength, (v) => `${Math.round(v * 100)}%`, (ssgiStrength) =>
            updateLightingState({ ssgiStrength }),
          );
          addSlider("Screen-Space Refl", 0, 1, 0.05, lightingState.ssrStrength, (v) => `${Math.round(v * 100)}%`, (ssrStrength) =>
            updateLightingState({ ssrStrength }),
          );
          addSlider("Contact Shadows", 0, 1, 0.05, lightingState.contactShadows, (v) => `${Math.round(v * 100)}%`, (contactShadows) =>
            updateLightingState({ contactShadows }),
          );
          addSlider("Volumetric God Rays", 0, 1, 0.05, lightingState.godRaysStrength, (v) => `${Math.round(v * 100)}%`, (godRaysStrength) =>
            updateLightingState({ godRaysStrength }),
          );
          addSlider("DDGI Probe Bounce", 0, 1, 0.05, lightingState.ddgiBounce, (v) => `${Math.round(v * 100)}%`, (ddgiBounce) =>
            updateLightingState({ ddgiBounce }),
          );
          addSlider("Water Caustics", 0, 1, 0.05, lightingState.causticsStrength, (v) => `${Math.round(v * 100)}%`, (causticsStrength) =>
            updateLightingState({ causticsStrength }),
          );
          addSlider("Height Fog", 0, 1, 0.05, lightingState.heightFogDensity, (v) => `${Math.round(v * 100)}%`, (heightFogDensity) =>
            updateLightingState({ heightFogDensity }),
          );
          addSlider("Rain Streaks", 0, 1, 0.05, lightingState.rainIntensity, (v) => `${Math.round(v * 100)}%`, (rainIntensity) =>
            updateLightingState({ rainIntensity }),
          );
          addToggle("Volumetric Clouds", lightingState.volumetricClouds, (volumetricClouds) =>
            updateLightingState({ volumetricClouds }),
          );

          // Interactive BVH Path Tracer preview card
          const ptBox = document.createElement("div");
          ptBox.className = "glab-vt-box glab-span-full";
          const ptCanvas = document.createElement("canvas");
          ptCanvas.width = 144;
          ptCanvas.height = 90;
          ptCanvas.style.cssText = "width:144px;height:90px;border-radius:8px;border:1.5px solid rgba(255,210,63,0.45);background:#100b1e;";
          if (ptDataUrl) {
            const img = new Image();
            img.onload = () => ptCanvas.getContext("2d")?.drawImage(img, 0, 0);
            img.src = ptDataUrl;
          }
          const ptMeta = document.createElement("div");
          ptMeta.className = "glab-vt-meta";
          ptMeta.innerHTML = `<strong>Interactive BVH Path Tracer (BLAS/TLAS · NEE · Russian Roulette)</strong><br/>${lastPtStats}`;
          const ptBtn = document.createElement("button");
          ptBtn.className = "glab-btn accent";
          ptBtn.textContent = "Render BVH Path Trace";
          ptBtn.onclick = () => {
            const res = bvhPathTracer.renderToCanvas(ptCanvas, 4);
            ptDataUrl = ptCanvas.toDataURL();
            lastPtStats = `Rays: ${res.raysCast.toLocaleString()} · Avg Lum: ${res.avgLuminance.toFixed(3)} · 4 spp multi-bounce`;
            ptMeta.innerHTML = `<strong>Interactive BVH Path Tracer (BLAS/TLAS · NEE · Russian Roulette)</strong><br/>${lastPtStats}`;
          };
          ptBox.append(ptCanvas, ptMeta, ptBtn);
          dockBody.appendChild(ptBox);
        } else if (worldTab === "audio") {
          addChoiceRow<ReverbZoneId>(
            "Convolution Reverb Zone",
            [
              ["fairground", "Fairground"],
              ["cruise", "Ocean Cruise"],
              ["mall", "Atrium Mall"],
              ["studio", "Dry Studio"],
            ],
            spatialAudio.getReverbZone(),
            (z) => spatialAudio.setReverbZone(z),
            true,
          );
          addToggle("Ambience Bed (Surf / Breeze)", ambienceOn, (on) => {
            ambienceOn = on;
            spatialAudio.setAmbienceBed(on, 0.035);
          });
          const feelWrap = document.createElement("div");
          feelWrap.className = "glab-field glab-span-full";
          const head = document.createElement("div");
          head.className = "glab-field-head";
          head.innerHTML = "<span>Layered Game Feel (Hitstop · Trauma Shake · Haptics · HRTF + Doppler · Subtitles)</span>";
          const row = document.createElement("div");
          row.className = "glab-row";
          const mkAct = (label: string, fn: () => void) => {
            const b = document.createElement("button");
            b.className = "glab-btn";
            b.textContent = label;
            b.onclick = fn;
            return b;
          };
          row.append(
            mkAct("Spatial HRTF + Doppler Pass", () => {
              spatialAudio.playSpatial({
                id: "lab-doppler",
                freqHz: 520,
                durationSec: 0.28,
                position: new THREE.Vector3(-2.6, 0.8, 0.6),
                velocity: new THREE.Vector3(24, 0, 0),
                priority: 8,
              });
              showSubtitle("Spatial HRTF Doppler fly-by chime");
            }),
            mkAct("Dice Hitstop + Shake", () => {
              gameFeel.triggerFeedback("dice-hit");
              showSubtitle("Dice hit! (Hitstop + Trauma Shake + Rumble)");
            }),
            mkAct("Star Grab Feedback", () => {
              gameFeel.triggerFeedback("star-grab");
              showSubtitle("Star collected! (Impact Frame + Celebration)");
            }),
            mkAct("Rival Clash Burst", () => {
              gameFeel.triggerFeedback("clash");
              showSubtitle("Rival Clash! (Heavy Hitstop + Shake)");
            }),
          );
          feelWrap.append(head, row);
          dockBody.appendChild(feelWrap);
        } else if (worldTab === "perf") {
          addToggle("Dynamic Resolution (DRS)", perfEngine.drsEnabled, (on) => {
            perfEngine.drsEnabled = on;
            setFeatureFlag("dynamicResolution", on);
          });
          addChoiceRow<"1x1" | "2x1" | "2x2">(
            "Variable Rate Shading (VRS)",
            [
              ["1x1", "1×1 (Full)"],
              ["2x1", "2×1 (Balanced)"],
              ["2x2", "2×2 (Fast)"],
            ],
            perfEngine.vrsRate,
            (r) => {
              perfEngine.vrsRate = r;
            },
          );
          const perfBox = document.createElement("div");
          perfBox.className = "glab-vt-box glab-span-full";
          perfMetaEl = document.createElement("div");
          perfMetaEl.className = "glab-vt-meta";
          const snap = perfEngine.getSnapshot();
          perfMetaEl.innerHTML =
            `<strong>Frame Budget (16.6ms) · p99 & 1% Lows · Meshlets: ${lastMeshletCount}</strong><br/>` +
            `${snap.fps} FPS · Avg ${snap.frameMs}ms · p99 ${snap.p99Ms}ms (1% low ${snap.onePercentLowFps} FPS) · ` +
            `Draws ${snap.drawCalls} · Tris ${snap.triangles.toLocaleString()} · ${snap.bottleneck.toUpperCase()} · DRS ${Math.round(snap.drsScale * 100)}%`;
          const workerBtn = document.createElement("button");
          workerBtn.className = "glab-btn";
          workerBtn.textContent = "Run Async Worker Job";
          workerBtn.onclick = () => {
            workerStatusText = "Running Web Worker...";
            renderDockBody();
            void runAsyncComputeJob(
              24000,
              (n) => {
                let s = 0;
                for (let i = 1; i <= n; i++) s += Math.sqrt(i) * 0.001;
                return Math.round(s * 100) / 100;
              },
            ).then((res) => {
              workerStatusText = `Worker done (checksum ${res})`;
              renderDockBody();
            });
          };
          perfBox.append(perfMetaEl, workerBtn);
          dockBody.appendChild(perfBox);
          const hint = document.createElement("div");
          hint.className = "glab-hint glab-span-full";
          hint.textContent = `Async Compute Job Status: ${workerStatusText}`;
          dockBody.appendChild(hint);
        } else {
          // Studio QA: Look Dev Presets, Kill Switches, A/B Split & Blind Review, Heatmap
          addChoiceRow<LookDevPresetId>(
            "Look Development Presets",
            [
              ["fairground-day", "Fairground Day"],
              ["golden-hour", "Golden Hour"],
              ["studio-neutral", "Studio Neutral"],
              ["midnight-neon", "Midnight Neon"],
            ],
            "fairground-day",
            (preset) => {
              applyLookDevPreset(preset);
              applyMatControls();
            },
            true,
          );
          addToggle("Flag: PBR Materials", featureFlags.pbrMaterials, (v) => setFeatureFlag("pbrMaterials", v));
          addToggle("Flag: Camera Post-FX", featureFlags.cameraPipeline, (v) => setFeatureFlag("cameraPipeline", v));
          addToggle("Flag: Capsule Shadows", featureFlags.capsuleShadows, (v) => setFeatureFlag("capsuleShadows", v));
          addToggle("Flag: Board Minimap", featureFlags.minimap, (v) => setFeatureFlag("minimap", v));

          const qaBox = document.createElement("div");
          qaBox.className = "glab-vt-box glab-span-full";
          heatmapCanvas = document.createElement("canvas");
          heatmapCanvas.width = 96;
          heatmapCanvas.height = 96;
          heatmapCanvas.style.cssText = "width:72px;height:72px;border-radius:8px;border:1.5px solid rgba(255,210,63,0.4);";
          qualityMonitor.heatmap.drawToCanvas(heatmapCanvas);

          const qaMeta = document.createElement("div");
          qaMeta.className = "glab-vt-meta";
          const refDeltaE = computeReferenceDeltaE([0.96, 0.82, 0.25], [1.0, 0.82, 0.25]);
          qaMeta.innerHTML =
            `<strong>Studio QA · Reference ΔE: ${refDeltaE} · Heatmap Samples: ${qualityMonitor.heatmap.totalSamples} · Crashes: ${qualityMonitor.crashes.length}</strong><br/>` +
            `Slot A: ${abReview.state.shotA ? abReview.state.labelA : "Empty"} · Slot B: ${abReview.state.shotB ? abReview.state.labelB : "Empty"}`;

          const qaBtns = document.createElement("div");
          qaBtns.className = "glab-row";
          const mkQa = (txt: string, fn: () => void, accent = false) => {
            const b = document.createElement("button");
            b.className = `glab-btn${accent ? " accent" : ""}`;
            b.textContent = txt;
            b.onclick = fn;
            return b;
          };
          qaBtns.append(
            mkQa("Capture A", () => {
              if (!renderer) return;
              abReview.captureSlot("A", renderer.domElement, `${surfaceState.style.toUpperCase()} · ${cameraState.toneMap.toUpperCase()}`);
              renderDockBody();
            }),
            mkQa("Capture B", () => {
              if (!renderer) return;
              abReview.captureSlot("B", renderer.domElement, `${surfaceState.style.toUpperCase()} · ${cameraState.toneMap.toUpperCase()}`);
              renderDockBody();
            }),
            mkQa("A/B Split", () => abReview.showSplit(false), true),
            mkQa("Blind Review", () => abReview.showSplit(true)),
          );
          qaBox.append(heatmapCanvas, qaMeta, qaBtns);
          dockBody.appendChild(qaBox);
        }
      }
    }

    renderDockChrome();
    renderDockBody();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "h" || ev.key === "H") {
        dockCollapsed = !dockCollapsed;
        renderDockChrome();
      } else if (ev.key === "Escape") {
        screens.goto("mode");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const unsubGraphics = subscribeGraphics(() => {
      applyMatControls();
    });

    // ---- Per-frame update & cleanup handles ----
    let elapsed = 0;
    let uiTick = 0;

    const cleanup = () => {
      window.removeEventListener("keydown", onKeyDown);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      unsubGraphics();
      controls.dispose();
      // Dispose any ownMat created on specimen sub-meshes (e.g., tile glass dome)
      for (const obj of specimenMeshes) {
        const m = obj.userData.ownMat as THREE.Material | undefined;
        m?.dispose();
      }
      clearSpecimen();
      rainSystem.dispose();
      root.remove(rainSystem.group);
      abReview.dispose();
      spatialAudio.setAmbienceBed(false);
      decals.dispose();
      heroMat.dispose();
      classicMat.dispose();
      accentMetalMat.dispose();
      innerCoreMat.dispose();
      velvetPadMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      pedestalGeo.dispose();
      pedestalMat.dispose();
      trimRingGeo.dispose();
      trimRingMat.dispose();
      orbiterGeo.dispose();
      for (const orb of orbiters) (orb.material as THREE.Material).dispose();
      scene.remove(root);
      scene.background = prevBg;
      scene.fog = prevFog;
      if (worldHemi) worldHemi.visible = prevHemiVis;
      if (worldKey) worldKey.visible = prevKeyVis;
      if (worldRim) worldRim.visible = prevRimVis;
      ui.remove();
      uiKit.clearScreen();
      resetCameraHistory();
    };

    const tick = (dt: number) => {
      elapsed += dt;
      controls.update();

      // Sync physical sun elevation lighting + animated world specimens
      const sunPhys = physicalSunSkyIntensity(lightingState.sunElevationDeg);
      keyLight.intensity = sunPhys.sunIntensity;
      keyLight.color.copy(sunPhys.sunColor);
      const sunEl = THREE.MathUtils.degToRad(lightingState.sunElevationDeg);
      const sunAz = THREE.MathUtils.degToRad(lightingState.sunAzimuthDeg);
      keyLight.position.set(
        Math.cos(sunEl) * Math.sin(sunAz) * 9.5,
        Math.max(1.5, Math.sin(sunEl) * 9.5),
        Math.cos(sunEl) * Math.cos(sunAz) * 9.5,
      );

      activeNature?.update(elapsed, dt);
      activeOcean?.update(elapsed);
      activeSky?.update(elapsed);
      rainSystem.update(dt);

      if (motionEnabled) {
        specimenHolder.rotation.y += dt * (activeSpecimen === "nature" || activeSpecimen === "ocean" ? 0.14 : 0.34);
        for (const orb of orbiters) {
          const ph = (orb.userData.phase as number) + elapsed * 1.45;
          orb.position.set(
            Math.cos(ph) * 2.15,
            0.15 + Math.sin(ph * 1.7) * 0.55,
            Math.sin(ph) * 2.15,
          );
          orb.rotation.x += dt * 1.6;
          orb.rotation.y += dt * 1.2;
        }
      }

      // Feed live camera distance into Virtual Texture streaming page cache
      const camDist = camera.position.distanceTo(controls.target);
      const vt = getSharedVirtualTexture();
      vt.updateFeedback(elapsed * 0.12, Math.cos(elapsed * 0.25) * 0.25, camDist);

      uiTick += dt;
      if (uiTick >= 0.16) {
        uiTick = 0;
        const pipe = getCameraPipeline();
        const tel = pipe?.getTelemetry();
        const stats = vt.getStats();
        const totalReq = Math.max(1, stats.cacheHits + stats.cacheMisses);
        const hitRate = stats.cacheHits / totalReq;
        if (dockMode === "camera" && tel) {
          telemetryEl.textContent = `${cameraState.toneMap.toUpperCase()} · ${cameraState.aaMode.toUpperCase()} · f/${cameraState.aperture.toFixed(1)} · 1/${cameraState.shutterDenominator} · ISO ${cameraState.iso} · EV ${tel.ev100.toFixed(1)}`;
        } else if (dockMode === "world") {
          const snap = perfEngine.getSnapshot();
          telemetryEl.textContent = `${snap.fps} FPS · p99 ${snap.p99Ms}ms · Sun ${Math.round(lightingState.sunElevationDeg)}° · ${spatialAudio.getReverbZone().toUpperCase()}`;
        } else {
          telemetryEl.textContent = `${surfaceState.style === "pbr" ? "PBR" : "CEL"} · VT ${stats.residentCount}/${stats.physicalSlots} (${Math.round(hitRate * 100)}% hit) · ${surfaceState.anisotropy}× AF`;
        }
        if (vtCanvas && vtMetaEl) {
          vt.drawCachePreview(vtCanvas);
          vtMetaEl.innerHTML =
            `<strong>Virtual Texture Physical Cache (8×8 slots / 16×16 virtual pages)</strong><br/>` +
            `Resident: ${stats.residentCount}/${stats.physicalSlots} · Hits: ${stats.cacheHits} · Misses: ${stats.cacheMisses} · Evictions: ${stats.evictions}`;
        }
        if (perfMetaEl) {
          const snap = perfEngine.getSnapshot();
          perfMetaEl.innerHTML =
            `<strong>Frame Budget (16.6ms) · p99 & 1% Lows · Meshlets: ${lastMeshletCount}</strong><br/>` +
            `${snap.fps} FPS · Avg ${snap.frameMs}ms · p99 ${snap.p99Ms}ms (1% low ${snap.onePercentLowFps} FPS) · ` +
            `Draws ${snap.drawCalls} · Tris ${snap.triangles.toLocaleString()} · ${snap.bottleneck.toUpperCase()} · DRS ${Math.round(snap.drsScale * 100)}%`;
        }
        if (heatmapCanvas) {
          qualityMonitor.heatmap.drawToCanvas(heatmapCanvas);
        }
      }
    };

    (this as unknown as { _cleanup?: () => void; _tick?: (dt: number) => void })._cleanup = cleanup;
    (this as unknown as { _cleanup?: () => void; _tick?: (dt: number) => void })._tick = tick;
  },

  update(dt: number) {
    const fn = (this as unknown as { _tick?: (dt: number) => void })._tick;
    fn?.(dt);
  },

  render() {},

  exit() {
    const fn = (this as unknown as { _cleanup?: () => void })._cleanup;
    fn?.();
    (this as unknown as { _cleanup?: () => void; _tick?: (dt: number) => void })._cleanup = undefined;
    (this as unknown as { _cleanup?: () => void; _tick?: (dt: number) => void })._tick = undefined;
  },
};
