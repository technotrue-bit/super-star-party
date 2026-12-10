/**
 * SUPER STAR PARTY — Character Select 3D Starlight Pavilion Stage.
 *
 * Replaces the bare flat circle with a warm, living fairground showcase:
 *   - Painted gradient sky dome with soft sun glow & hero-reactive aura
 *   - Terraced meadow hills, striped star-plaza floor & glowing multi-tier podium
 *   - Golden carnival marquee archway with lit bulbs & rotating beveled keystone star
 *   - Festive catenary bunting garlands flanking the pavilion
 *   - Distant turning Ferris wheel, striped big-top tent, stylized pines & drifting clouds
 *   - Subtle orbiting golden starlight motes (InstancedMesh, zero per-frame allocations)
 *
 * Purely cosmetic presentation — zero gameplay RNG draws, zero external assets.
 */
import * as THREE from "three";
import { palette, hex } from "@ssp/shared/palette";
import { LIGHTING_MOODS, type LightingMoodId } from "../render/lightingDirector";

export const PODIUM_H = 0.28;

export interface CharacterSelectStage {
  readonly group: THREE.Group;
  readonly podium: THREE.Group;
  readonly spot: THREE.SpotLight;
  readonly cone: THREE.Mesh;
  setHeroStyle(heroHex: string, podiumRadius: number): void;
  setLightingMood(mood: LightingMoodId): void;
  pulseCelebration(): void;
  update(dt: number): void;
  dispose(): void;
}

/* ------------------------------------------------------------------ */
/*  Reusable scratch objects (zero per-frame heap allocations)         */
/* ------------------------------------------------------------------ */

const _tmpMatrix = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpColor = new THREE.Color();

/* ------------------------------------------------------------------ */
/*  Procedural textures & shapes                                       */
/* ------------------------------------------------------------------ */

function makePlazaTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  // Base warm cream-sand plaza
  const baseGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
  baseGrad.addColorStop(0, "#fff8e8");
  baseGrad.addColorStop(0.42, "#ffeac4");
  baseGrad.addColorStop(0.75, "#f3d19a");
  baseGrad.addColorStop(1, "#7ed957");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle sunburst wedge stripes
  const wedges = 16;
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < wedges; i++) {
    if (i % 2 === 0) continue;
    const a0 = (i / wedges) * Math.PI * 2;
    const a1 = ((i + 1) / wedges) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, size * 0.44, a0, a1);
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
    ctx.fill();
  }
  ctx.restore();

  // Decorative concentric trim rings
  const rings: Array<[number, string, number]> = [
    [size * 0.16, "rgba(255, 210, 63, 0.72)", 6],
    [size * 0.27, "rgba(255, 79, 154, 0.35)", 5],
    [size * 0.38, "rgba(123, 63, 242, 0.24)", 6],
    [size * 0.445, "#e8c987", 10],
  ];
  for (const [r, stroke, lw] of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // Outer lush lawn ring border
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.strokeStyle = palette.grassA;
  ctx.lineWidth = size * 0.065;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function makeStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function makeLightCone(height: number, radius: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius * 0.12, radius, height, 40, 1, true);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(hex(palette.lampHot)) },
      uBoost: { value: 1.0 },
    },
    vertexShader: `
      varying float vH;
      varying float vRim;
      void main(){
        vH = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uBoost;
      varying float vH;
      varying float vRim;
      void main(){
        float a = 0.24 * uBoost * pow(1.0 - vH, 1.45) * pow(vRim, 1.65);
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const cone = new THREE.Mesh(geo, mat);
  cone.renderOrder = 5;
  return cone;
}

/* ------------------------------------------------------------------ */
/*  Sky dome with warm horizon, sun halo & subtle hero-color bloom     */
/* ------------------------------------------------------------------ */

function makeSkyDome(mood: LightingMoodId): {
  mesh: THREE.Mesh;
  uniforms: {
    uTop: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uHeroTint: { value: THREE.Color };
    uTime: { value: number };
  };
} {
  const m = LIGHTING_MOODS[mood];
  const uniforms = {
    uTop: { value: new THREE.Color(m.skyTop) },
    uMid: { value: new THREE.Color(m.skyTop).lerp(new THREE.Color(m.skyHorizon), 0.48) },
    uHorizon: { value: new THREE.Color(m.skyHorizon) },
    uHeroTint: { value: new THREE.Color(hex(palette.heroPip)) },
    uTime: { value: 0 },
  };
  const geo = new THREE.SphereGeometry(135, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uHeroTint;
      uniform float uTime;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 1.15 + 0.08, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.42, h));
        col = mix(col, uTop, smoothstep(0.32, 0.92, h));

        // Soft warm afternoon sun glow upper-right behind the fairground
        vec3 sunDir = normalize(vec3(0.46, 0.34, -0.82));
        float sunDot = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.93, 0.78) * (pow(sunDot, 10.0) * 0.28 + pow(sunDot, 72.0) * 0.45);

        // Gentle hero-colored stage halo rising softly behind the archway
        vec3 backDir = normalize(vec3(0.0, 0.08, -1.0));
        float stageGlow = pow(max(dot(d, backDir), 0.0), 4.5) * smoothstep(0.55, 0.0, abs(d.y - 0.06));
        col = mix(col, mix(col, uHeroTint, 0.36), stageGlow * 0.55);

        // Whisper-soft sunburst rays slowly turning behind the horizon
        float angle = atan(d.y - 0.04, d.x);
        float rays = 0.5 + 0.5 * sin(angle * 12.0 + uTime * 0.16);
        col += vec3(1.0, 0.96, 0.88) * rays * stageGlow * 0.05;

        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -20;
  return { mesh, uniforms };
}

/* ------------------------------------------------------------------ */
/*  Composite scenic props                                             */
/* ------------------------------------------------------------------ */

function buildCarnivalArch(): {
  group: THREE.Group;
  star: THREE.Mesh;
  bulbMats: THREE.MeshStandardMaterial[];
  accentMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const pillarMat = new THREE.MeshStandardMaterial({
    color: hex(palette.cream),
    roughness: 0.48,
    metalness: 0.04,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: hex(palette.sun),
    roughness: 0.32,
    metalness: 0.36,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: hex(palette.candy),
    roughness: 0.42,
    metalness: 0.12,
  });

  const archSpan = 2.25;
  const pillarH = 1.6;

  // Left & right fluted pedestals + columns
  for (const side of [-1, 1] as const) {
    const x = side * archSpan;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.28, 16), goldMat);
    plinth.position.set(x, 0.14, 0);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, pillarH, 16), pillarMat);
    col.position.set(x, 0.28 + pillarH / 2, 0);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.2, 16), accentMat);
    band.position.set(x, 0.28 + pillarH * 0.52, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.2, 16), goldMat);
    cap.position.set(x, 0.28 + pillarH + 0.1, 0);
    group.add(plinth, col, band, cap);
  }

  // Sweeping golden archway curve
  const archPts: THREE.Vector3[] = [];
  const archSegs = 24;
  for (let i = 0; i <= archSegs; i++) {
    const u = i / archSegs;
    const angle = Math.PI * (1 - u);
    archPts.push(
      new THREE.Vector3(
        Math.cos(angle) * archSpan,
        pillarH + 0.28 + Math.sin(angle) * 1.28,
        0,
      ),
    );
  }
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  const archTube = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 44, 0.14, 12, false), goldMat);
  const innerTube = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 44, 0.085, 10, false), accentMat);
  innerTube.position.z = 0.075;
  group.add(archTube, innerTube);

  // Warm glowing marquee bulbs along the arch front
  const bulbGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const bulbMats: THREE.MeshStandardMaterial[] = [];
  const bulbCount = 13;
  for (let i = 0; i < bulbCount; i++) {
    const u = (i + 0.5) / bulbCount;
    const p = archCurve.getPoint(u);
    const mat = new THREE.MeshStandardMaterial({
      color: hex(palette.lampHot),
      emissive: new THREE.Color(hex(palette.lampWarm)),
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.05,
    });
    bulbMats.push(mat);
    const bulb = new THREE.Mesh(bulbGeo, mat);
    bulb.position.set(p.x, p.y, p.z + 0.16);
    group.add(bulb);
  }

  // Beveled 3D keystone star crowning the arch
  const starGeo = new THREE.ExtrudeGeometry(makeStarShape(0.46, 0.2, 5), {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({
    color: hex(palette.sun),
    emissive: new THREE.Color(hex(palette.sunDeep)),
    emissiveIntensity: 0.25,
    roughness: 0.26,
    metalness: 0.42,
  });
  const star = new THREE.Mesh(starGeo, starMat);
  star.position.set(0, pillarH + 0.28 + 1.48, 0.1);
  group.add(star);

  return { group, star, bulbMats, accentMat };
}

function buildBuntingGarland(
  from: THREE.Vector3,
  to: THREE.Vector3,
  sag: number,
  flagCount: number,
): THREE.Group {
  const g = new THREE.Group();
  const mid = from.clone().lerp(to, 0.5);
  mid.y -= sag;
  const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
  const rope = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 18, 0.025, 6, false),
    new THREE.MeshStandardMaterial({ color: hex(palette.cream), roughness: 0.75 }),
  );
  g.add(rope);

  const flagColors = [palette.candy, palette.sun, palette.bubble, palette.mint, palette.berry];
  const tri = new THREE.Shape();
  tri.moveTo(-0.14, 0);
  tri.lineTo(0.14, 0);
  tri.lineTo(0, -0.34);
  tri.closePath();
  const flagGeo = new THREE.ShapeGeometry(tri);

  for (let i = 0; i < flagCount; i++) {
    const u = (i + 0.5) / flagCount;
    const p = curve.getPoint(u);
    const tangent = curve.getTangent(u);
    const flagMat = new THREE.MeshStandardMaterial({
      color: hex(flagColors[i % flagColors.length]),
      roughness: 0.62,
      side: THREE.DoubleSide,
    });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.copy(p);
    flag.rotation.y = Math.atan2(tangent.x, tangent.z) + Math.PI / 2;
    g.add(flag);
  }
  return g;
}

function buildFerrisWheel(): { group: THREE.Group; wheel: THREE.Group } {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: hex(palette.cream),
    roughness: 0.46,
    metalness: 0.18,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: hex(palette.sun),
    roughness: 0.34,
    metalness: 0.35,
  });

  // A-frame support legs
  const legGeo = new THREE.CylinderGeometry(0.12, 0.18, 6.4, 8);
  for (const sx of [-1, 1]) {
    for (const sz of [-0.5, 0.5]) {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(sx * 1.45, 3.0, sz);
      leg.rotation.z = sx * 0.38;
      group.add(leg);
    }
  }

  const wheel = new THREE.Group();
  wheel.position.set(0, 5.8, 0);
  group.add(wheel);

  const rimRadius = 3.85;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(rimRadius, 0.12, 10, 36), frameMat);
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(rimRadius * 0.62, 0.08, 8, 28), hubMat);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.7, 16), hubMat);
  hub.rotation.x = Math.PI / 2;
  wheel.add(rim, innerRim, hub);

  const gondolaColors = [palette.candy, palette.sun, palette.bubble, palette.mint, palette.berry, palette.lava];
  const spokeGeo = new THREE.CylinderGeometry(0.05, 0.05, rimRadius * 2, 6);
  const cabGeo = new THREE.CapsuleGeometry(0.32, 0.24, 5, 10);
  const gondolas = 10;
  for (let i = 0; i < gondolas; i++) {
    const a = (i / gondolas) * Math.PI * 2;
    if (i < gondolas / 2) {
      const spoke = new THREE.Mesh(spokeGeo, frameMat);
      spoke.rotation.z = a;
      wheel.add(spoke);
    }
    const cabMat = new THREE.MeshStandardMaterial({
      color: hex(gondolaColors[i % gondolaColors.length]),
      roughness: 0.42,
      metalness: 0.08,
    });
    const cab = new THREE.Mesh(cabGeo, cabMat);
    cab.position.set(Math.cos(a) * rimRadius, Math.sin(a) * rimRadius, 0);
    wheel.add(cab);
  }

  return { group, wheel };
}

function buildBigTopTent(): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: hex(palette.tentCream), roughness: 0.68 });
  const roofMat = new THREE.MeshStandardMaterial({ color: hex(palette.tentRed), roughness: 0.56 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: hex(palette.sun), roughness: 0.42 });

  const wall = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.75, 2.2, 16), baseMat);
  wall.position.y = 1.1;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.0, 2.9, 16), roofMat);
  roof.position.y = 3.55;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.72, 0.14, 8, 24), stripeMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 2.2;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.2, 8), stripeMat);
  pole.position.y = 5.3;
  const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 4), stripeMat);
  pennant.rotation.z = -Math.PI / 2;
  pennant.position.set(0.36, 5.75, 0);

  g.add(wall, roof, trim, pole, pennant);
  return g;
}

function buildStylizedTree(scale: number, colorHex: string): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.22, 1.05, 8),
    new THREE.MeshStandardMaterial({ color: hex(palette.bark), roughness: 0.85 }),
  );
  trunk.position.y = 0.52;
  const foliageMat = new THREE.MeshStandardMaterial({ color: hex(colorHex), roughness: 0.72 });
  const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.82, 1), foliageMat);
  c1.position.set(0, 1.48, 0);
  const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 1), foliageMat);
  c2.position.set(0.45, 1.28, 0.2);
  const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.52, 1), foliageMat);
  c3.position.set(-0.42, 1.32, -0.18);
  g.add(trunk, c1, c2, c3);
  g.scale.setScalar(scale);
  return g;
}

function buildCloudCluster(scale: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: hex(palette.white),
    roughness: 0.92,
    metalness: 0.0,
  });
  const puffs: Array<[number, number, number, number]> = [
    [0, 0.12, 0, 1.0],
    [-0.85, -0.05, 0.1, 0.74],
    [0.88, -0.04, -0.08, 0.78],
    [0.25, 0.42, -0.18, 0.65],
    [-0.38, 0.34, 0.14, 0.6],
  ];
  for (const [x, y, z, r] of puffs) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), mat);
    m.scale.set(1.18, 0.74, 0.88);
    m.position.set(x, y, z);
    g.add(m);
  }
  g.scale.setScalar(scale);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Factory                                                            */
/* ------------------------------------------------------------------ */

export function createCharacterSelectStage(
  mood: LightingMoodId,
  renderer: THREE.WebGLRenderer | null,
): CharacterSelectStage {
  const group = new THREE.Group();
  group.name = "select:stage";

  // 1. Sky dome
  const sky = makeSkyDome(mood);
  group.add(sky.mesh);

  // 2. Fairground plaza & rolling grassy horizon meadow
  const maxAniso = renderer?.capabilities.getMaxAnisotropy?.() ?? 4;
  const plazaTex = makePlazaTexture(maxAniso);
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(10.5, 64),
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.78,
      metalness: 0.02,
    }),
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = -PODIUM_H - 0.01;
  plaza.receiveShadow = true;
  group.add(plaza);

  const outerMeadow = new THREE.Mesh(
    new THREE.CircleGeometry(96, 48),
    new THREE.MeshStandardMaterial({
      color: hex(palette.grassB),
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  outerMeadow.rotation.x = -Math.PI / 2;
  outerMeadow.position.y = -PODIUM_H - 0.05;
  group.add(outerMeadow);

  // Soft terraced hills framing the horizon so the stage feels nestled in an island park
  const hillMatA = new THREE.MeshStandardMaterial({ color: hex(palette.grassA), roughness: 0.86 });
  const hillMatB = new THREE.MeshStandardMaterial({ color: hex(palette.leaf), roughness: 0.88 });
  const hillSpecs: Array<[number, number, number, number, number, boolean]> = [
    [-16, -2.5, -24, 15, 5.2, true],
    [17, -2.6, -26, 16, 5.8, true],
    [0, -3.4, -34, 24, 6.4, false],
    [-26, -2.8, -14, 14, 4.6, false],
    [25, -2.8, -15, 14, 4.8, false],
  ];
  for (const [x, y, z, rx, ry, useA] of hillSpecs) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), useA ? hillMatA : hillMatB);
    h.scale.set(rx, ry, rx * 0.72);
    h.position.set(x, y, z);
    group.add(h);
  }

  // 3. Grand Carnival Star Archway framing the hero right behind the podium
  const arch = buildCarnivalArch();
  arch.group.position.set(0, -PODIUM_H, -3.9);
  group.add(arch.group);

  // Flanking wooden posts + festive bunting garlands
  const postMat = new THREE.MeshStandardMaterial({ color: hex(palette.wood), roughness: 0.72 });
  const postCapMat = new THREE.MeshStandardMaterial({ color: hex(palette.sun), roughness: 0.36, metalness: 0.25 });
  for (const side of [-1, 1] as const) {
    const px = side * 4.75;
    const pz = -2.1;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.35, 10), postMat);
    post.position.set(px, -PODIUM_H + 1.18, pz);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), postCapMat);
    ball.position.set(px, -PODIUM_H + 2.42, pz);
    group.add(post, ball);

    const garland = buildBuntingGarland(
      new THREE.Vector3(side * 2.25, -PODIUM_H + 1.95, -3.9),
      new THREE.Vector3(px, -PODIUM_H + 2.28, pz),
      0.42,
      7,
    );
    group.add(garland);
  }

  // 4. Distant fairground skyline (Ferris wheel left, big-top tent right, cozy trees)
  const ferris = buildFerrisWheel();
  ferris.group.scale.setScalar(0.76);
  ferris.group.position.set(-6.4, -PODIUM_H + 0.05, -16.2);
  ferris.group.rotation.y = 0.24;
  group.add(ferris.group);

  const tent = buildBigTopTent();
  tent.scale.setScalar(0.84);
  tent.position.set(6.4, -PODIUM_H - 0.05, -15.6);
  tent.rotation.y = -0.22;
  group.add(tent);

  const treePlacements: Array<[number, number, number, string]> = [
    [-5.6, -9.8, 1.15, palette.leaf],
    [-10.2, -13.2, 1.45, palette.leafDeep],
    [-3.6, -12.6, 0.95, palette.leafPine],
    [5.4, -10.2, 1.12, palette.leaf],
    [10.0, -13.0, 1.42, palette.leafDeep],
    [3.5, -13.2, 0.92, palette.leafPine],
  ];
  for (const [tx, tz, sc, col] of treePlacements) {
    const tree = buildStylizedTree(sc, col);
    tree.position.set(tx, -PODIUM_H - 0.05, tz);
    group.add(tree);
  }

  // 5. Fluffy drifting clouds across the sunlit sky
  const clouds: Array<{ mesh: THREE.Group; baseX: number; speed: number; span: number }> = [];
  const cloudSpecs: Array<[number, number, number, number, number]> = [
    [-11, 5.8, -24, 1.85, 0.34],
    [0.8, 7.2, -28, 2.2, 0.25],
    [11.5, 5.4, -23, 1.75, 0.3],
    [-18, 4.8, -21, 1.55, 0.28],
    [18, 6.8, -27, 2.0, 0.22],
  ];
  for (const [cx, cy, cz, sc, speed] of cloudSpecs) {
    const c = buildCloudCluster(sc);
    c.position.set(cx, cy, cz);
    group.add(c);
    clouds.push({ mesh: c, baseX: cx, speed, span: 28 });
  }

  // 6. Upgraded Multi-Tier Hero Podium (top flush at y = 0)
  const podium = new THREE.Group();
  const cushionMat = new THREE.MeshStandardMaterial({
    color: hex(palette.heroPip),
    roughness: 0.42,
    metalness: 0.08,
  });
  const podiumGoldMat = new THREE.MeshStandardMaterial({
    color: hex(palette.sun),
    roughness: 0.28,
    metalness: 0.45,
  });
  const podiumBaseMat = new THREE.MeshStandardMaterial({
    color: hex(palette.berry),
    roughness: 0.48,
    metalness: 0.12,
  });
  const glowRingMat = new THREE.MeshStandardMaterial({
    color: hex(palette.lampHot),
    emissive: new THREE.Color(hex(palette.sun)),
    emissiveIntensity: 0.58,
    roughness: 0.2,
    metalness: 0.2,
  });

  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.06, PODIUM_H * 0.56, 40), cushionMat);
  top.position.y = -PODIUM_H * 0.28;
  top.receiveShadow = true;

  const goldRim = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.045, 10, 48), podiumGoldMat);
  goldRim.rotation.x = Math.PI / 2;
  goldRim.position.y = -0.02;

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.22, PODIUM_H * 0.44, 40), podiumBaseMat);
  base.position.y = -PODIUM_H * 0.78;
  base.receiveShadow = true;

  const floorGlow = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.035, 8, 48), glowRingMat);
  floorGlow.rotation.x = Math.PI / 2;
  floorGlow.position.y = -PODIUM_H + 0.02;

  podium.add(top, goldRim, base, floorGlow);
  group.add(podium);

  // 7. Soft warm golden showcase spotlight + volumetric beam cone
  const spot = new THREE.SpotLight(0xffe9c6, 5.8, 0, Math.PI / 7, 0.72, 1.4);
  spot.position.set(0, 5.8, 2.3);
  spot.target.position.set(0, 0.4, 0);
  group.add(spot, spot.target);

  const cone = makeLightCone(5.4, 1.25);
  group.add(cone);

  // 8. Orbiting golden starlight motes around the pavilion (InstancedMesh)
  const moteCount = 26;
  const moteGeo = new THREE.OctahedronGeometry(0.065, 0);
  const moteMat = new THREE.MeshStandardMaterial({
    color: hex(palette.lampHot),
    emissive: new THREE.Color(hex(palette.sun)),
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.2,
  });
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  motes.frustumCulled = false;
  const moteSeeds: Array<{ r: number; y: number; speed: number; phase: number; s: number }> = [];
  for (let i = 0; i < moteCount; i++) {
    const u = i / moteCount;
    moteSeeds.push({
      r: 1.55 + (i % 5) * 0.48,
      y: 0.35 + ((i * 7) % 11) * 0.24,
      speed: 0.28 + (i % 4) * 0.11,
      phase: u * Math.PI * 2,
      s: 0.65 + (i % 3) * 0.28,
    });
  }
  group.add(motes);

  // Smooth target colors so switching heroes feels silky & joyful
  const targetHeroColor = new THREE.Color(hex(palette.heroPip));
  const currentHeroColor = new THREE.Color(hex(palette.heroPip));
  let elapsed = 0;
  let celebrateBoost = 0;

  return {
    group,
    podium,
    spot,
    cone,

    setHeroStyle(heroHex: string, podiumRadius: number) {
      targetHeroColor.set(hex(heroHex));
      podium.scale.set(podiumRadius, 1, podiumRadius);
      cone.scale.set(podiumRadius / 1.2 + 0.14, 1, podiumRadius / 1.2 + 0.14);
      celebrateBoost = 1.0;
    },

    setLightingMood(nextMood: LightingMoodId) {
      const m = LIGHTING_MOODS[nextMood];
      sky.uniforms.uTop.value.setHex(m.skyTop);
      sky.uniforms.uHorizon.value.setHex(m.skyHorizon);
      sky.uniforms.uMid.value.setHex(m.skyTop).lerp(_tmpColor.setHex(m.skyHorizon), 0.48);
    },

    pulseCelebration() {
      celebrateBoost = 1.0;
    },

    update(dt: number) {
      elapsed += dt;
      celebrateBoost = Math.max(0, celebrateBoost - dt * 1.9);

      // Smooth hero color cross-fade on podium cushion, arch trim & sky bloom
      const lerpAlpha = 1 - Math.exp(-9 * dt);
      currentHeroColor.lerp(targetHeroColor, lerpAlpha);
      cushionMat.color.copy(currentHeroColor);
      arch.accentMat.color.copy(currentHeroColor);
      sky.uniforms.uHeroTint.value.copy(currentHeroColor);
      sky.uniforms.uTime.value = elapsed;

      // Rotating archway keystone star + gentle chase on marquee bulbs
      arch.star.rotation.y = Math.sin(elapsed * 1.15) * 0.35;
      arch.star.scale.setScalar(1 + Math.sin(elapsed * 2.6) * 0.04 + celebrateBoost * 0.14);
      for (let i = 0; i < arch.bulbMats.length; i++) {
        const wave = 0.5 + 0.5 * Math.sin(elapsed * 3.2 - i * 0.65);
        arch.bulbMats[i].emissiveIntensity = 0.42 + wave * 0.65 + celebrateBoost * 0.35;
      }

      // Ferris wheel turns lazily in the distance
      ferris.wheel.rotation.z = elapsed * 0.16;

      // Clouds drift across the sunlit sky
      for (const c of clouds) {
        c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > c.span) c.mesh.position.x = -c.span;
      }

      // Spotlight & cone breathe gently + pop softly when a hero is picked
      spot.intensity = 5.8 + Math.sin(elapsed * 2.0) * 0.45 + celebrateBoost * 1.6;
      const coneMat = cone.material as THREE.ShaderMaterial;
      if (coneMat.uniforms?.uBoost) {
        coneMat.uniforms.uBoost.value = 1.0 + celebrateBoost * 0.55;
      }
      glowRingMat.emissiveIntensity = 0.52 + Math.sin(elapsed * 2.6) * 0.18 + celebrateBoost * 0.55;

      // Orbiting starlight motes
      for (let i = 0; i < moteCount; i++) {
        const s = moteSeeds[i];
        const a = s.phase + elapsed * s.speed;
        const lift = celebrateBoost * 0.38;
        _tmpPos.set(
          Math.cos(a) * s.r,
          s.y + Math.sin(elapsed * 1.8 + s.phase) * 0.2 + lift,
          Math.sin(a) * s.r * 0.7 - 0.6,
        );
        _tmpEuler.set(elapsed * 1.2 + s.phase, elapsed * 1.6, 0);
        _tmpQuat.setFromEuler(_tmpEuler);
        const pulse = s.s * (0.85 + 0.25 * Math.sin(elapsed * 3.0 + s.phase) + celebrateBoost * 0.35);
        _tmpScale.setScalar(pulse);
        _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
        motes.setMatrixAt(i, _tmpMatrix);
      }
      motes.instanceMatrix.needsUpdate = true;
    },

    dispose() {
      plazaTex.dispose();
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry && !disposedGeos.has(m.geometry)) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!disposedMats.has(mat)) {
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
        const l = obj as THREE.Light;
        if (l.isLight) l.dispose();
      });
    },
  };
}
