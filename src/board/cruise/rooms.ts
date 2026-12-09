/**
 * SUPER STAR PARTY — the Cruise Ship's luxury glass rooms and pavilions:
 * - Grand Ballroom: two-storey Art Deco glass hall with brass-ribbed barrel
 *   vault, tiered crystal chandeliers, concert grand piano, velvet-draped
 *   stage, and champagne bistro tables.
 * - Panorama Lounge: raised observation salon forward of the bridge with
 *   mahogany-and-brass helm station, engine-order telegraph, tufted velvet
 *   banquettes, marble cocktail tables, and potted palms.
 * - Lifeboat-deck glass canopies & the gilded Pool Bridge conservatory arch.
 *
 * Every glass pane uses a luminous Fresnel sky-sheen shader that stays crystal
 * clear at close follow-camera distance (so players inside remain completely
 * readable) and reads as gleaming luxury architectural glass from afar.
 * Presentation only: no state, no rng.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import type { BoardDef } from "../boardData";
import { CRUISE_H, CRUISE_SHIP } from "../boards/cruiseData";
import { Parts, type P2, canvasTex, offsetPts, roundRectPts, signedArea, starShape, wall } from "./shipKit";

export interface RoomsCtx {
  def: BoardDef;
  root: THREE.Group;
  /** Glossy yacht-white painted structure. */
  solid: Parts;
  /** Gleaming brushed maritime brass & gold trim. */
  brass: Parts;
  /** Deep reflective marine glazing & chandelier crystal. */
  glazing: Parts;
  /** Rich varnished mahogany & teak cabinetry. */
  wood: Parts;
  /** Plush velvet seating, curtains, linens & planter foliage. */
  plush: Parts;
  textures: THREE.Texture[];
  lamps: { glow: THREE.Mesh; halo: THREE.Mesh }[];
  ground: (x: number, z: number) => number;
  /** Outlines of the Panorama Lounge's raised floor (from the split levels). */
  loungeOutline: P2[][];
  /** Register a glass sky-tint callback so architectural glass reflects dusk/night. */
  onSky?: (cb: (top: number, horizon: number) => void) => void;
}

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Distance from p to segment a-b. */
function distSeg(p: P2, a: P2, b: P2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz || 1;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
  return Math.hypot(a.x + dx * u - p.x, a.z + dz * u - p.z);
}

/** A lane's spaces as points, fork and rejoin included. */
function laneSpaces(def: BoardDef, label: string): P2[] {
  const b = def.branches?.find((x) => x.label === label);
  if (!b) return [];
  return [b.from, ...b.path, b.to].map((i) => ({ x: def.spaces[i].x, z: def.spaces[i].y }));
}

/** Glass panes along a closed outline from y0 up to y1, leaving out segments where `skip` holds. */
function glassWall(pts: P2[], y0: number, y1: number, skip: (m: P2) => boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const l = Math.hypot(q.x - p.x, q.z - p.z);
    if (!skip({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 })) {
      const u0 = acc / 3;
      const u1 = (acc + l) / 3;
      const v1 = (y1 - y0) / 3;
      pos.push(p.x, y0, p.z, q.x, y0, q.z, p.x, y1, p.z, q.x, y0, q.z, q.x, y1, q.z, p.x, y1, p.z);
      uv.push(u0, 0, u1, 0, u0, v1, u1, 0, u1, v1, u0, v1);
    }
    acc += l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Flat glass over a closed outline (with holes) at height y, UVs in world units. */
function glassCap(pts: P2[], y: number, holes: P2[][] = []): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const p = g.getAttribute("position");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / 3;
    uv[i * 2 + 1] = p.getZ(i) / 3;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Frames along a closed outline: a painted sill, a gleaming brass cornice rail
 * and transom molding, and structural mullions with brass finials around doors.
 */
function frame(
  ctx: RoomsCtx,
  pts: P2[],
  y0: number,
  y1: number,
  skip: (m: P2) => boolean,
  o: { spacing: number; post: string; rail: string; sill: string; postR?: number; transom?: number }
): void {
  const { solid, brass } = ctx;
  const sillBands = [{ y0, y1: y0 + 0.16, color: o.sill }];
  const railBands = [{ y0: y1 - 0.14, y1, color: o.rail }];
  wall(solid, pts, sillBands, skip);
  wall(solid, pts, sillBands, skip, true);
  wall(brass, pts, railBands, skip);
  wall(brass, pts, railBands, skip, true);
  if (o.transom) {
    const tb = [{ y0: o.transom - 0.04, y1: o.transom + 0.04, color: o.rail }];
    wall(brass, pts, tb, skip);
    wall(brass, pts, tb, skip, true);
  }
  const r = o.postR ?? 0.055;
  let acc = o.spacing;
  let prevSkip = skip({ x: (pts[pts.length - 1].x + pts[0].x) / 2, z: (pts[pts.length - 1].z + pts[0].z) / 2 });
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const sk = skip({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 });
    acc += Math.hypot(q.x - p.x, q.z - p.z);
    const isJamb = sk !== prevSkip;
    if (isJamb || (!sk && acc >= o.spacing)) {
      if (isJamb) {
        // Ornate brass doorway column + plinth base & cap
        brass.post(r * 1.45, r * 1.25, p.x, y0, y0 + 0.24, p.z, "#F4C44E", 8);
        solid.post(r * 1.15, r * 1.15, p.x, y0 + 0.24, y1 - 0.18, p.z, o.post, 8);
        brass.post(r * 1.45, r * 1.45, p.x, y1 - 0.18, y1 + 0.04, p.z, "#F4C44E", 8);
      } else {
        solid.post(r, r, p.x, y0, y1, p.z, o.post, 6);
        brass.post(r * 1.22, r * 1.22, p.x, y0 + 0.14, y0 + 0.22, p.z, "#E8B647", 6);
      }
      acc = 0;
    }
    prevSkip = sk;
  }
}

/** Luxury navy-lacquer & burnished-gold name plaque, double-faced with a brass frame. */
function nameBoard(ctx: RoomsCtx, text: string, x: number, y: number, z: number, w: number): void {
  const tex = canvasTex(512, 96, (c) => {
    const bg = c.createLinearGradient(0, 0, 0, 96);
    bg.addColorStop(0, "#1C244D");
    bg.addColorStop(0.5, "#111738");
    bg.addColorStop(1, "#0C112B");
    c.fillStyle = bg;
    c.beginPath();
    c.roundRect(2, 2, 508, 92, 22);
    c.fill();
    // Double gold Art Deco pinstripe border
    c.strokeStyle = "#F5CB5C";
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(8, 8, 496, 80, 17);
    c.stroke();
    c.strokeStyle = "rgba(245, 203, 92, 0.55)";
    c.lineWidth = 1.8;
    c.beginPath();
    c.roundRect(15, 15, 482, 66, 12);
    c.stroke();
    // Corner diamond stars
    c.fillStyle = "#FFE07D";
    for (const dx of [34, 478]) {
      c.beginPath();
      c.moveTo(dx, 37);
      c.lineTo(dx + 8, 48);
      c.lineTo(dx, 59);
      c.lineTo(dx - 8, 48);
      c.closePath();
      c.fill();
    }
    // Burnished gold title text
    const txtG = c.createLinearGradient(0, 24, 0, 72);
    txtG.addColorStop(0, "#FFF1B8");
    txtG.addColorStop(0.5, "#FFD25A");
    txtG.addColorStop(1, "#D89A2B");
    c.fillStyle = txtG;
    c.font = "700 40px Georgia, 'Playfair Display', serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 256, 50);
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  ctx.textures.push(tex);
  const h = (w * 96) / 512;
  // Subtle brass backing bezel gives the plaque real 3D thickness
  ctx.brass.box(w + 0.12, h + 0.1, 0.06, x, y, z, "#E6B44C");
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const geo = new THREE.PlaneGeometry(w, h);
  for (const face of [-1, 1]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z + face * 0.036);
    m.rotation.y = face < 0 ? Math.PI : 0;
    m.name = "cruise:sign";
    ctx.root.add(m);
  }
}

/** A warm architectural lamp globe + soft halo registered with the night rig. */
function lamp(ctx: RoomsCtx, x: number, y: number, z: number, r = 0.2): void {
  const glow = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color: palette.lampHot }));
  glow.position.set(x, y, z);
  glow.name = "lamp-glow";
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(r * 2.0, 10, 8),
    new THREE.MeshBasicMaterial({ color: palette.lampWarm, transparent: true, opacity: 0.24, depthWrite: false })
  );
  halo.position.copy(glow.position);
  halo.name = "lamp-halo";
  ctx.root.add(glow, halo);
  ctx.lamps.push({ glow, halo });
}

/** Small luxury Mediterranean palm in a brass-banded terracotta/ivory planter. */
function pottedPalm(ctx: RoomsCtx, x: number, y: number, z: number, scale = 1): void {
  const s = scale;
  // Tapered ivory ceramic planter with gleaming brass collar bands
  ctx.solid.post(0.24 * s, 0.34 * s, x, y, y + 0.56 * s, z, "#F6EFE2", 12);
  ctx.brass.post(0.35 * s, 0.35 * s, x, y + 0.48 * s, y + 0.57 * s, z, "#EAB84E", 12);
  ctx.brass.post(0.26 * s, 0.26 * s, x, y + 0.02 * s, y + 0.09 * s, z, "#D8A238", 12);
  // Soil + short sculpted palm trunk
  ctx.wood.post(0.29 * s, 0.29 * s, x, y + 0.52 * s, y + 0.55 * s, z, "#5C3E2A", 10);
  ctx.wood.post(0.08 * s, 0.06 * s, x, y + 0.54 * s, y + 1.15 * s, z, "#8D613A", 7);
  // Arched lush palm fronds
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    const fx = x + Math.cos(a) * 0.42 * s;
    const fz = z + Math.sin(a) * 0.42 * s;
    const m = new THREE.Matrix4()
      .makeTranslation(fx, y + 1.18 * s, fz)
      .multiply(new THREE.Matrix4().makeRotationY(-a))
      .multiply(new THREE.Matrix4().makeRotationZ(-0.42))
      .multiply(new THREE.Matrix4().makeScale(0.75 * s, 0.1 * s, 0.28 * s));
    ctx.plush.add(new THREE.SphereGeometry(0.55, 7, 5), k % 2 ? "#359E52" : "#44B860", m);
  }
}

const ARCH_GLASS_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ARCH_GLASS_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uSheen;
  uniform vec3 uTint;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform float uOpacity;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(vec3(0.58, 0.62, 0.48));
    vec3 H = normalize(V + L);

    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.6);
    float spec = pow(max(0.0, dot(N, H)), 72.0);
    float streak = texture2D(uSheen, vUv).r;

    vec3 skyRefl = mix(uSkyHorizon, uSkyTop, 0.45);
    vec3 col = mix(uTint, skyRefl, 0.35 + fresnel * 0.55);
    col += vec3(1.0, 0.96, 0.88) * (spec * 0.95 + streak * 0.18);

    float alpha = clamp(uOpacity * (0.72 + fresnel * 0.85 + streak * 0.28) + spec * 0.35, 0.04, 0.56);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function buildRooms(ctx: RoomsCtx): void {
  // ---- luminous Fresnel architectural glass --------------------------------------------
  const sheen = canvasTex(128, 128, (c) => {
    c.fillStyle = "rgba(0,0,0,1)";
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = "rgba(255,255,255,0.75)";
    for (const [x, w] of [[18, 9], [36, 3], [84, 12], [104, 4]] as const) {
      c.beginPath();
      c.moveTo(x, 128);
      c.lineTo(x + w, 128);
      c.lineTo(x + w + 42, 0);
      c.lineTo(x + 42, 0);
      c.fill();
    }
  });
  ctx.textures.push(sheen);

  const skyTopU = new THREE.Color(palette.skyTop);
  const skyHorU = new THREE.Color(palette.skyHorizon);
  const glassUniforms: Array<{ uSkyTop: { value: THREE.Color }; uSkyHorizon: { value: THREE.Color } }> = [];
  ctx.onSky?.((top, horizon) => {
    skyTopU.setHex(top);
    skyHorU.setHex(horizon);
    for (const u of glassUniforms) {
      u.uSkyTop.value.copy(skyTopU);
      u.uSkyHorizon.value.copy(skyHorU);
    }
  });

  const glass = (geo: THREE.BufferGeometry, centre: THREE.Vector3, near: number, far: number, name: string): THREE.Mesh => {
    const uniforms = {
      uSheen: { value: sheen },
      uTint: { value: new THREE.Color("#7CD2F4") },
      uSkyTop: { value: skyTopU.clone() },
      uSkyHorizon: { value: skyHorU.clone() },
      uOpacity: { value: far },
    };
    glassUniforms.push(uniforms);
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: ARCH_GLASS_VERT,
      fragmentShader: ARCH_GLASS_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.userData.sspKeepMaterial = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.renderOrder = 4;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.onBeforeRender = (_r, _s, cam) => {
      uniforms.uOpacity.value = near + (far - near) * smooth(24, 70, cam.position.distanceTo(centre));
    };
    ctx.root.add(mesh);
    return mesh;
  };

  ballroomHall(ctx, glass);
  panoramaLounge(ctx, glass);
  lifeboatCanopies(ctx, glass);
  poolArch(ctx, glass);
}

type Glass = (geo: THREE.BufferGeometry, centre: THREE.Vector3, near: number, far: number, name: string) => THREE.Mesh;

// ---- Grand Ballroom ---------------------------------------------------------------------
function ballroomHall(ctx: RoomsCtx, glass: Glass): void {
  const { solid, brass, glazing, wood, plush, def, ground } = ctx;
  const B = CRUISE_SHIP.ballroom;
  const WALL = 3.1;
  const outline = offsetPts(roundRectPts(B, 0.45), 0.2);
  const lane = laneSpaces(def, "Grand Ballroom");
  const doors: Array<[P2, P2]> = lane.length >= 4 ? [[lane[1], lane[2]], [lane[lane.length - 3], lane[lane.length - 2]]] : [];
  const door = (m: P2): boolean => doors.some(([a, b]) => distSeg(m, a, b) < 1.6) || ground(m.x, m.z) < -1e-4;
  const centre = new THREE.Vector3(B.x, 0.5, B.z);

  glass(glassWall(outline, 0, WALL, door), centre, 0.11, 0.30, "cruise:ballroom-glass");
  frame(ctx, outline, 0, WALL, door, {
    spacing: 1.5,
    post: "#FFFDF7",
    rail: "#F3C350",
    sill: "#FFFDF7",
    postR: 0.065,
    transom: 2.35,
  });

  // Roof: flat conservatory glass ceiling surrounding a raised Art Deco barrel vault.
  const VX = 7.6;
  const VW = 2.55;
  const RISE = 1.45;
  const R = (VW * VW + RISE * RISE) / (2 * RISE);
  const cy = WALL + RISE - R;
  const half = Math.asin(VW / R);
  const vaultHole: P2[] = [
    { x: -VX, z: B.z - VW },
    { x: -VX, z: B.z + VW },
    { x: VX, z: B.z + VW },
    { x: VX, z: B.z - VW },
  ];
  glass(glassCap(outline, WALL, [vaultHole]), centre, 0.08, 0.25, "cruise:ballroom-ceiling");
  const vault = new THREE.CylinderGeometry(R, R, VX * 2, 32, 1, true, Math.PI / 2 - half, half * 2);
  vault.rotateZ(Math.PI / 2);
  vault.translate(0, cy, B.z);
  glass(vault, centre, 0.08, 0.26, "cruise:ballroom-vault");

  const arc = (x: number): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) {
      const th = Math.PI / 2 - half + (half * 2 * k) / 16;
      out.push(new THREE.Vector3(x, cy + R * Math.sin(th), B.z + R * Math.cos(th)));
    }
    return out;
  };
  // Gable ends with radial Art Deco brass sunburst mullions
  for (const x of [-VX, VX]) {
    const shape = new THREE.Shape();
    const pts = arc(0);
    shape.moveTo(pts[0].z - B.z, pts[0].y);
    for (const p of pts.slice(1)) shape.lineTo(p.z - B.z, p.y);
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateY(-Math.PI / 2);
    g.translate(x, 0, B.z);
    g.computeVertexNormals();
    const p = g.getAttribute("position");
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      uv[i * 2] = p.getZ(i) / 3;
      uv[i * 2 + 1] = p.getY(i) / 3;
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    glass(g, centre, 0.08, 0.26, "cruise:ballroom-gable");
    // Radial Art Deco brass sunbeams across the gable arch
    const origin = new THREE.Vector3(x, WALL, B.z);
    for (const k of [3, 6, 8, 10, 13]) {
      const tp = pts[k];
      brass.bar(origin, new THREE.Vector3(x, tp.y, tp.z), 0.032, "#F2C14E");
    }
  }
  // Gleaming brass vault ribs, ridge beam, and white-framed skylight curbs
  for (let x = -VX; x <= VX + 1e-6; x += VX / 3) {
    brass.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc(x)), 22, 0.06, 6, false), "#F4C44E");
  }
  brass.bar(new THREE.Vector3(-VX, WALL + RISE, B.z), new THREE.Vector3(VX, WALL + RISE, B.z), 0.085, "#F6CA5E");
  for (const z of [B.z - VW, B.z + VW]) solid.bar(new THREE.Vector3(-VX, WALL, z), new THREE.Vector3(VX, WALL, z), 0.08, "#FFFDF7");
  for (const x of [-VX, VX]) solid.bar(new THREE.Vector3(x, WALL, B.z - VW), new THREE.Vector3(x, WALL, B.z + VW), 0.08, "#FFFDF7");

  // Ornate triple-tier crystal chandeliers hanging from the vault
  for (const side of [-1, 1]) {
    const x = side * 4.6;
    const z = B.z + 1.15;
    const y = 2.55;
    const top = cy + Math.sqrt(Math.max(0.01, R * R - (z - B.z) * (z - B.z)));
    brass.post(0.035, 0.035, x, y - 0.12, top, z, "#E5AE3C", 6);
    brass.add(new THREE.SphereGeometry(0.11, 10, 8), "#F4C44E", new THREE.Matrix4().makeTranslation(x, top - 0.08, z));
    // Lower wide ring, mid ring, upper crown ring
    brass.add(new THREE.TorusGeometry(0.52, 0.055, 7, 20), "#F6C856", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z));
    brass.add(new THREE.TorusGeometry(0.32, 0.045, 7, 16), "#F6C856", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y + 0.24, z));
    brass.add(new THREE.TorusGeometry(0.16, 0.03, 6, 12), "#E8B647", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y - 0.22, z));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const cx = x + Math.cos(a) * 0.52;
      const cz = z + Math.sin(a) * 0.52;
      // Ivory candle taper + brass bobeche + sparkling hanging crystal prism
      solid.post(0.03, 0.028, cx, y + 0.03, y + 0.2, cz, "#FFF8E8", 6);
      glazing.add(new THREE.OctahedronGeometry(0.085), "#D4F4FF", new THREE.Matrix4().makeTranslation(x + Math.cos(a) * 0.44, y - 0.16, z + Math.sin(a) * 0.44));
    }
    glazing.add(new THREE.OctahedronGeometry(0.13), "#E0F7FF", new THREE.Matrix4().makeTranslation(x, y - 0.34, z));
    lamp(ctx, x, y + 0.05, z, 0.18);
  }

  // Velvet-draped grand stage along the stern wall (replaces blocky props with luxury detail)
  const floorH = CRUISE_H.ballroom;
  const stageZ = B.z + B.hz - 0.92;
  // Curved plush crimson drapery wings behind the stage
  for (const side of [-1, 1]) {
    plush.box(0.55, 2.35, 0.22, side * 3.05, floorH + 1.55, stageZ + 0.65, "#7A1D3E");
    plush.box(0.35, 2.35, 0.26, side * 2.65, floorH + 1.55, stageZ + 0.62, "#98244E");
    brass.post(0.08, 0.08, side * 3.32, floorH + 0.45, floorH + 2.85, stageZ + 0.55, "#F2C04C", 8);
  }
  plush.box(6.4, 0.35, 0.24, 0, floorH + 2.62, stageZ + 0.62, "#8B2046");
  brass.bar(new THREE.Vector3(-3.32, floorH + 2.85, stageZ + 0.55), new THREE.Vector3(3.32, floorH + 2.85, stageZ + 0.55), 0.06, "#F4C44E");

  // Luxury Concert Grand Piano (stage left) with propped black-lacquer lid & ivory keys
  const px = -1.75;
  const pz = stageZ + 0.05;
  const py = floorH + 0.48;
  // Legs
  for (const [lx, lz] of [[-0.55, -0.35], [0.55, -0.35], [0.0, 0.42]] as const) {
    wood.post(0.05, 0.04, px + lx, py, py + 0.44, pz + lz, "#1A1624", 6);
    brass.post(0.055, 0.055, px + lx, py, py + 0.07, pz + lz, "#E8B647", 6);
  }
  // Curved grand rim + glossy top + propped open lid
  glazing.box(1.32, 0.22, 0.98, px, py + 0.54, pz, "#191524");
  const lidM = new THREE.Matrix4()
    .makeTranslation(px, py + 0.78, pz + 0.14)
    .multiply(new THREE.Matrix4().makeRotationX(-0.36));
  glazing.add(new THREE.BoxGeometry(1.3, 0.04, 0.94), "#1E192C", lidM);
  brass.bar(new THREE.Vector3(px + 0.45, py + 0.62, pz - 0.28), new THREE.Vector3(px + 0.45, py + 0.92, pz - 0.15), 0.02, "#F4C44E");
  // Ivory keyboard strip + piano bench
  solid.box(1.02, 0.05, 0.22, px, py + 0.52, pz - 0.54, "#FFFDF5");
  wood.box(0.55, 0.07, 0.26, px, py + 0.32, pz - 0.78, "#2C1D1B");

  // Jazz brass drum kit & double bass silhouette (stage right)
  const dx = 1.65;
  const dz = stageZ + 0.1;
  wood.post(0.36, 0.36, dx, py, py + 0.44, dz, "#8E224A", 14);
  brass.post(0.38, 0.38, dx, py + 0.42, py + 0.47, dz, "#F3C350", 14);
  solid.post(0.35, 0.35, dx, py + 0.47, py + 0.49, dz, "#FFF9EB", 14);
  // Gleaming brass cymbals on thin stands
  for (const cx of [-0.52, 0.55]) {
    brass.post(0.02, 0.02, dx + cx, py, py + 0.88, dz - 0.1, "#E5AE3C", 5);
    brass.post(0.24, 0.04, dx + cx, py + 0.87, py + 0.91, dz - 0.1, "#FFD45E", 12);
  }

  // Brass & ivory linen bistro tables with hurricane lamps along the ballroom front
  for (const x of [-5.2, -2.6, 2.6, 5.2]) {
    const z = B.z - B.hz + 0.95;
    if (def.spaces.some((sp) => Math.hypot(sp.x - x, sp.y - z) < 1.85)) continue;
    brass.post(0.28, 0.16, x, floorH, floorH + 0.08, z, "#E5AE3C", 12);
    brass.post(0.06, 0.06, x, floorH + 0.08, floorH + 0.52, z, "#F2C04C", 8);
    plush.post(0.52, 0.54, x, floorH + 0.24, floorH + 0.56, z, "#FFF8EE", 16);
    brass.post(0.55, 0.55, x, floorH + 0.54, floorH + 0.58, z, "#F2C04C", 16);
    // Warm table hurricane lamp + brass champagne cooler
    brass.post(0.06, 0.08, x, floorH + 0.58, floorH + 0.72, z, "#E8B647", 8);
    lamp(ctx, x, floorH + 0.82, z, 0.11);
  }

  nameBoard(ctx, "GRAND BALLROOM", 0, WALL - 0.4, B.z + B.hz + 0.26, 4.6);
}

// ---- Panorama Lounge ----------------------------------------------------------------------
function panoramaLounge(ctx: RoomsCtx, glass: Glass): void {
  const { solid, brass, wood, plush, def } = ctx;
  const floor = CRUISE_H.lounge;
  const outer = ctx.loungeOutline.filter((l) => signedArea(l) > 0).sort((a, b) => signedArea(b) - signedArea(a))[0];
  if (!outer) return;
  const TOP = floor + 2.4;
  const outline = offsetPts(outer, 0.06);
  const walk = laneSpaces(def, "Captain's Walk");
  const doors: Array<[P2, P2]> = walk.length >= 4 ? [[walk[2], walk[3]], [walk[walk.length - 4], walk[walk.length - 3]]] : [];
  const door = (m: P2): boolean => doors.some(([a, b]) => distSeg(m, a, b) < 1.45);
  const L = CRUISE_SHIP.lounge;
  const centre = new THREE.Vector3(L.x, floor + 1, L.z);

  glass(glassWall(outline, floor, TOP, door), centre, 0.11, 0.30, "cruise:lounge-glass");
  frame(ctx, outline, floor, TOP, door, {
    spacing: 1.35,
    post: "#FFFDF7",
    rail: "#F3C350",
    sill: "#FFFDF7",
    transom: floor + 1.85,
  });
  glass(glassCap(outline, TOP), centre, 0.08, 0.25, "cruise:lounge-roof");

  // Sculpted brass roof beams across the lounge skylight
  const span = (x: number): [number, number] | null => {
    const zs: number[] = [];
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i];
      const q = outline[(i + 1) % outline.length];
      if ((p.x - x) * (q.x - x) < 0) zs.push(p.z + ((q.z - p.z) * (x - p.x)) / (q.x - p.x));
    }
    return zs.length >= 2 ? [Math.min(...zs), Math.max(...zs)] : null;
  };
  for (const x of [-4.8, -1.6, 1.6, 4.8]) {
    const s = span(x);
    if (s) brass.bar(new THREE.Vector3(x, TOP, s[0]), new THREE.Vector3(x, TOP, s[1]), 0.055, "#F2C14E");
  }

  // Varnished mahogany & brass captain's helm station, compass binnacle, and engine-order telegraph
  const back = L.z + L.hz - 0.42;
  wood.box(3.4, 0.14, 0.72, 0, floor + 0.07, back, "#6A3A20");
  wood.post(0.14, 0.19, 0, floor + 0.1, floor + 0.9, back, "#7A4224", 12);
  brass.post(0.21, 0.21, 0, floor + 0.1, floor + 0.18, back, "#EAB84E", 12);
  const wheelY = floor + 1.24;
  wood.add(new THREE.TorusGeometry(0.44, 0.055, 8, 22), "#844827", new THREE.Matrix4().makeTranslation(0, wheelY, back - 0.12));
  brass.add(new THREE.TorusGeometry(0.37, 0.025, 6, 20), "#F4C44E", new THREE.Matrix4().makeTranslation(0, wheelY, back - 0.12));
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const tip = new THREE.Vector3(Math.cos(a) * 0.58, wheelY + Math.sin(a) * 0.58, back - 0.12);
    wood.bar(new THREE.Vector3(0, wheelY, back - 0.12), tip, 0.026, "#844827");
    brass.add(new THREE.SphereGeometry(0.055, 7, 5), "#F6CA5E", new THREE.Matrix4().makeTranslation(tip.x, tip.y, tip.z));
  }
  brass.post(0.09, 0.09, 0, wheelY - 0.06, wheelY + 0.06, back - 0.12, "#F6CA5E", 10);

  // Brass compass binnacle (starboard of wheel)
  wood.post(0.11, 0.14, 1.18, floor + 0.1, floor + 0.78, back, "#7A4224", 10);
  brass.add(new THREE.SphereGeometry(0.22, 12, 10), "#F2C04C", new THREE.Matrix4().makeTranslation(1.18, floor + 0.94, back));
  // Brass engine-order telegraph (port of wheel)
  brass.post(0.09, 0.12, -1.18, floor + 0.1, floor + 0.84, back, "#E8B647", 10);
  brass.add(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14), "#F5C855", new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(-1.18, floor + 1.0, back));
  brass.bar(new THREE.Vector3(-1.18, floor + 1.0, back), new THREE.Vector3(-1.18, floor + 1.24, back - 0.18), 0.025, "#FFF4D2");

  // Tufted royal-velvet lounge banquettes + marble side tables + potted palms
  for (const side of [-1, 1]) {
    const sx = side * 3.7;
    wood.box(1.85, 0.12, 0.68, sx, floor + 0.06, back, "#6A3A20");
    plush.box(1.75, 0.3, 0.6, sx, floor + 0.25, back, "#9B2552");
    plush.box(1.75, 0.52, 0.18, sx, floor + 0.56, back + 0.24, "#851D44");
    for (const ex of [-0.88, 0.88]) plush.box(0.16, 0.44, 0.62, sx + ex, floor + 0.34, back, "#73173A");
    // Cream accent pillows on each sofa
    plush.box(0.32, 0.26, 0.14, sx - 0.52, floor + 0.48, back + 0.1, "#FFF5E2", 0.15);
    plush.box(0.32, 0.26, 0.14, sx + 0.52, floor + 0.48, back + 0.1, "#FFD46B", -0.15);

    // Brass standing globe lamp + potted palm at clear back corners
    const lx = side * 6.55;
    const lz = L.z + L.hz - 0.55;
    if (!def.spaces.some((sp) => Math.hypot(sp.x - lx, sp.y - lz) < 1.33)) {
      brass.post(0.18, 0.08, lx, floor, floor + 0.08, lz, "#E8B647", 10);
      brass.post(0.04, 0.045, lx, floor + 0.08, floor + 1.62, lz, "#F2C04C", 8);
      lamp(ctx, lx, floor + 1.76, lz, 0.18);
    }
    const px = side * 5.45;
    if (!def.spaces.some((sp) => Math.hypot(sp.x - px, sp.y - (back - 0.05)) < 1.45)) {
      pottedPalm(ctx, px, floor, back - 0.05, 0.88);
    }
  }

  nameBoard(ctx, "PANORAMA LOUNGE", 0, TOP - 0.36, Math.max(...outline.map((p) => p.z)) + 0.08, 4.4);
}

// ---- lifeboat-deck canopies -------------------------------------------------------------
function lifeboatCanopies(ctx: RoomsCtx, glass: Glass): void {
  const { solid, brass, def } = ctx;
  const sp = CRUISE_SHIP.sponson;
  const clearOfSpaces = (x: number, z: number, r: number): boolean => !def.spaces.some((s) => Math.hypot(s.x - x, s.y - z) < r);
  for (const [side, zr] of [[1, sp.starboard], [-1, sp.port]] as const) {
    const xi = side * 16.3;
    const xo = side * 21.55;
    const yi = 3.2;
    const yo = 2.88;
    const z0 = zr[0] + 0.15;
    const z1 = zr[1] - 0.15;
    const roof = new THREE.BufferGeometry();
    const P = [
      [xi, yi, z0],
      [xo, yo, z0],
      [xo, yo, z1],
      [xi, yi, z1],
    ];
    roof.setAttribute("position", new THREE.Float32BufferAttribute([...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]], 3));
    const U = P.map(([x, , z]) => [x / 3, z / 3]);
    roof.setAttribute("uv", new THREE.Float32BufferAttribute([...U[0], ...U[1], ...U[2], ...U[0], ...U[2], ...U[3]], 2));
    roof.computeVertexNormals();
    glass(roof, new THREE.Vector3((xi + xo) / 2, 1, (z0 + z1) / 2), 0.08, 0.28, "cruise:canopy");

    const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    solid.bar(v(xi, yi, z0), v(xi, yi, z1), 0.075, "#FFFDF7");
    solid.bar(v(xo, yo, z0), v(xo, yo, z1), 0.075, "#FFFDF7");
    brass.bar(v(xo + side * 0.05, yo + 0.02, z0), v(xo + side * 0.05, yo + 0.02, z1), 0.032, "#F2C04C");
    const n = Math.max(2, Math.round((z1 - z0) / 2.5));
    for (let k = 0; k <= n; k++) {
      const z = z0 + ((z1 - z0) * k) / n;
      if (k === 0 || k === n) solid.bar(v(xi, yi, z), v(xo, yo, z), 0.06, "#FFFDF7");
      else brass.bar(v(xi, yi, z), v(xo, yo, z), 0.055, "#F2C04C");
    }
    const boats = [0, 1, 2, 3].map((k) => zr[0] + 1.9 + ((zr[1] - zr[0] - 3.8) * k) / 3);
    const davits = boats.flatMap((z) => [z - 1.1, z + 1.1]);
    const outerZ = [z0 + 0.1, ...boats.slice(0, -1).map((z, k) => (z + boats[k + 1]) / 2), z1 - 0.1];
    for (const z of outerZ) {
      if (davits.some((d) => Math.abs(d - z) < 0.35)) continue;
      const topY = yo + ((yi - yo) * (21.55 - 21.35)) / (21.55 - 16.3);
      solid.post(0.065, 0.065, side * 21.35, 0, topY, z, "#FFFDF7", 8);
      brass.post(0.085, 0.085, side * 21.35, 0, 0.16, z, "#E8B647", 8);
    }
    for (let z = z0 + 0.1; z <= z1 - 0.05; z += 0.5) {
      if (!clearOfSpaces(side * 16.35, z, 1.45)) continue;
      solid.post(0.065, 0.065, side * 16.35, 0, yi - 0.01, z, "#FFFDF7", 8);
      brass.post(0.085, 0.085, side * 16.35, 0, 0.16, z, "#E8B647", 8);
      z += 2.6;
    }
  }
}

// ---- pool bridge arch ---------------------------------------------------------------------
function poolArch(ctx: RoomsCtx, glass: Glass): void {
  const { solid, brass } = ctx;
  const y = CRUISE_H.lido;
  const z = CRUISE_SHIP.poolBridge.z;
  const R = 1.28;
  const X = 3.28;
  const tube = new THREE.CylinderGeometry(R, R, X * 2, 24, 1, true, 0, Math.PI);
  tube.rotateZ(Math.PI / 2);
  tube.translate(0, y, z);
  glass(tube, new THREE.Vector3(0, y + 0.6, z), 0.08, 0.28, "cruise:pool-arch");
  for (let x = -X; x <= X + 1e-6; x += 1.312) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 14; k++) {
      const th = (k / 14) * Math.PI;
      pts.push(new THREE.Vector3(x, y + R * Math.sin(th), z + R * Math.cos(th)));
    }
    const isEnd = Math.abs(Math.abs(x) - X) < 0.05;
    const target = isEnd ? solid : brass;
    target.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, isEnd ? 0.06 : 0.05, 6, false), isEnd ? "#FFFDF7" : "#F4C44E");
  }
  brass.bar(new THREE.Vector3(-X, y + R, z), new THREE.Vector3(X, y + R, z), 0.06, "#F4C44E");
  // Gilded star crest on each end of the arch crown
  for (const x of [-X, X]) {
    const starGeo = new THREE.ExtrudeGeometry(starShape(0.24), { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    brass.add(starGeo, "#FFD55C", new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x + Math.sign(x) * 0.04, y + R + 0.06, z));
  }
}
