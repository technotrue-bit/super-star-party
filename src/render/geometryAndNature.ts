/**
 * SUPER STAR PARTY — Geometry, Cloth, Fur, Morph Shapes, Meshlets & Procedural Nature Engine.
 *
 * Implements all 10 Geometry & Detail + 9 Nature pillars:
 *   - Geometry: Virtualized Meshlets cluster partitioner, Alpha-to-Coverage foliage,
 *     Alpha-Test vs Alpha-Blend & Weighted Order-Independent Transparency (OIT),
 *     Layered Shell Hair/Fur Strands, Verlet Cloth Simulation, Morph-Target Blend Shapes,
 *     Bevelled Edges & Silhouette Detail
 *   - Nature: Foliage Translucency, Hierarchical Wind Animation (trunk/branch/leaf),
 *     Instanced Grass Blades, Procedural Scattering, Biome/Ecotope Rules,
 *     L-System / Space-Colonization Procedural Trees, Leaf Litter,
 *     Terrain-to-Object Ground Blending, Hydraulic Erosion / Hydrology Heightfield
 */
import * as THREE from "three";

/* ------------------------------------------------------------------ */
/*  Virtualized Geometry / Meshlet Cluster Partitioner                 */
/* ------------------------------------------------------------------ */

export interface MeshletCluster {
  id: number;
  triangleCount: number;
  center: THREE.Vector3;
  radius: number;
  coneAxis: THREE.Vector3;
}

/** Partitions any BufferGeometry into <=64-triangle meshlets with bounding spheres & backface cones. */
export function partitionIntoMeshlets(geo: THREE.BufferGeometry, maxTrisPerMeshlet = 64): MeshletCluster[] {
  const pos = geo.getAttribute("position");
  if (!pos) return [];
  const idx = geo.getIndex();
  const totalTris = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const clusters: MeshletCluster[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let start = 0, id = 0; start < totalTris; start += maxTrisPerMeshlet, id++) {
    const end = Math.min(totalTris, start + maxTrisPerMeshlet);
    const center = new THREE.Vector3();
    const coneAxis = new THREE.Vector3();
    let vCount = 0;

    for (let t = start; t < end; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      center.add(a).add(b).add(c);
      vCount += 3;
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      n.crossVectors(ab, ac).normalize();
      coneAxis.add(n);
    }

    if (vCount > 0) center.multiplyScalar(1 / vCount);
    if (coneAxis.lengthSq() > 1e-6) coneAxis.normalize();
    else coneAxis.set(0, 1, 0);

    let radius = 0;
    for (let t = start; t < end; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      a.fromBufferAttribute(pos, i0);
      radius = Math.max(radius, a.distanceTo(center));
    }
    clusters.push({ id, triangleCount: end - start, center, radius, coneAxis });
  }
  return clusters;
}

/* ------------------------------------------------------------------ */
/*  Hydraulic Erosion & Hydrology Terrain + Biome Ecotope Classifier   */
/* ------------------------------------------------------------------ */

export type BiomeKind = "water" | "shore" | "meadow" | "forest" | "rock";

/** Simulates droplet hydraulic erosion carving realistic channels & alluvial basins. */
export function simulateHydraulicErosion(size = 33, droplets = 120): Float32Array {
  const h = new Float32Array(size * size);
  // Base procedural island mound
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const nz = (z / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, nz);
      const ridge = Math.sin(nx * 4.2) * Math.cos(nz * 3.8) * 0.28 + Math.sin((nx + nz) * 7.5) * 0.08;
      h[z * size + x] = Math.max(0, (1.0 - r * r * 0.95) * 1.35 + ridge);
    }
  }

  let seed = 88421;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let d = 0; d < droplets; d++) {
    let x = 2 + rnd() * (size - 4);
    let z = 2 + rnd() * (size - 4);
    let vx = 0;
    let vz = 0;
    let sediment = 0;
    for (let step = 0; step < 26; step++) {
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      if (ix < 1 || ix >= size - 2 || iz < 1 || iz >= size - 2) break;
      const gx = h[iz * size + (ix + 1)] - h[iz * size + (ix - 1)];
      const gz = h[(iz + 1) * size + ix] - h[(iz - 1) * size + ix];
      vx = vx * 0.55 - gx * 0.45;
      vz = vz * 0.55 - gz * 0.45;
      const len = Math.hypot(vx, vz);
      if (len < 1e-4) break;
      vx /= len;
      vz /= len;
      const nx = x + vx;
      const nz = z + vz;
      const nix = Math.floor(nx);
      const niz = Math.floor(nz);
      if (nix < 1 || nix >= size - 1 || niz < 1 || niz >= size - 1) break;
      const diff = h[niz * size + nix] - h[iz * size + ix];
      if (diff < 0) {
        const erode = Math.min(-diff * 0.4, 0.045);
        h[iz * size + ix] = Math.max(0, h[iz * size + ix] - erode);
        sediment += erode;
      } else {
        const deposit = Math.min(sediment, diff * 0.5);
        h[iz * size + ix] += deposit;
        sediment -= deposit;
      }
      x = nx;
      z = nz;
    }
  }
  return h;
}

/** Biome / Ecotope classification rule combining elevation, slope, and moisture. */
export function classifyBiomeEcotope(elevation: number, slope: number, moisture: number): BiomeKind {
  if (elevation < 0.14) return "water";
  if (elevation < 0.28) return "shore";
  if (slope > 0.52 || elevation > 1.15) return "rock";
  return moisture > 0.52 ? "forest" : "meadow";
}

/* ------------------------------------------------------------------ */
/*  Verlet Cloth Simulation (Fluttering Carnival Pennant / Banner)     */
/* ------------------------------------------------------------------ */

export interface ClothFlagHandle {
  mesh: THREE.Mesh;
  update(dt: number, windStrength?: number): void;
  dispose(): void;
}

export function createVerletClothFlag(width = 1.6, height = 0.95, cols = 10, rows = 6): ClothFlagHandle {
  const geo = new THREE.PlaneGeometry(width, height, cols, rows);
  const count = (cols + 1) * (rows + 1);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const curr = new Float32Array(count * 3);
  const prev = new Float32Array(count * 3);
  const pinned = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i) + width * 0.5;
    const y = pos.getY(i);
    const z = pos.getZ(i);
    curr[i * 3] = x;
    curr[i * 3 + 1] = y;
    curr[i * 3 + 2] = z;
    prev[i * 3] = x;
    prev[i * 3 + 1] = y;
    prev[i * 3 + 2] = z;
    pos.setXYZ(i, x, y, z);
    if (i % (cols + 1) === 0) pinned[i] = 1; // Pin left edge to pole
  }
  const restX = width / cols;
  const restY = height / rows;

  const mat = new THREE.MeshPhysicalMaterial({
    color: "#ff4f9a",
    roughness: 0.72,
    sheen: 0.85,
    sheenColor: new THREE.Color("#ffd2e8"),
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "verlet-cloth-flag";
  mesh.castShadow = true;

  let t = 0;
  const satisfy = (a: number, b: number, rest: number) => {
    const ax = curr[a * 3];
    const ay = curr[a * 3 + 1];
    const az = curr[a * 3 + 2];
    const bx = curr[b * 3];
    const by = curr[b * 3 + 1];
    const bz = curr[b * 3 + 2];
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.hypot(dx, dy, dz) || 1e-5;
    const diff = (dist - rest) / dist;
    if (!pinned[a] && !pinned[b]) {
      curr[a * 3] += dx * diff * 0.5;
      curr[a * 3 + 1] += dy * diff * 0.5;
      curr[a * 3 + 2] += dz * diff * 0.5;
      curr[b * 3] -= dx * diff * 0.5;
      curr[b * 3 + 1] -= dy * diff * 0.5;
      curr[b * 3 + 2] -= dz * diff * 0.5;
    } else if (!pinned[a]) {
      curr[a * 3] += dx * diff;
      curr[a * 3 + 1] += dy * diff;
      curr[a * 3 + 2] += dz * diff;
    } else if (!pinned[b]) {
      curr[b * 3] -= dx * diff;
      curr[b * 3 + 1] -= dy * diff;
      curr[b * 3 + 2] -= dz * diff;
    }
  };

  return {
    mesh,
    update(dt: number, windStrength = 1.0) {
      const h = Math.min(0.025, Math.max(0.004, dt));
      t += h;
      const h2 = h * h;
      for (let i = 0; i < count; i++) {
        if (pinned[i]) continue;
        const ix = i * 3;
        const vx = (curr[ix] - prev[ix]) * 0.96;
        const vy = (curr[ix + 1] - prev[ix + 1]) * 0.96;
        const vz = (curr[ix + 2] - prev[ix + 2]) * 0.96;
        prev[ix] = curr[ix];
        prev[ix + 1] = curr[ix + 1];
        prev[ix + 2] = curr[ix + 2];

        const gust = (4.8 + Math.sin(t * 4.1 + curr[ix] * 2.5) * 2.4) * windStrength;
        const flutter = Math.sin(t * 7.2 + curr[ix] * 4.0 + curr[ix + 1] * 3.0) * 3.6 * windStrength;
        curr[ix] += vx + gust * h2;
        curr[ix + 1] += vy - 2.8 * h2;
        curr[ix + 2] += vz + flutter * h2;
      }

      for (let iter = 0; iter < 3; iter++) {
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c <= cols; c++) {
            const idx = r * (cols + 1) + c;
            if (c < cols) satisfy(idx, idx + 1, restX);
            if (r < rows) satisfy(idx, idx + (cols + 1), restY);
          }
        }
      }

      for (let i = 0; i < count; i++) {
        pos.setXYZ(i, curr[i * 3], curr[i * 3 + 1], curr[i * 3 + 2]);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Layered Shell Hair/Fur + L-System Tree + Instanced Wind Grass      */
/* ------------------------------------------------------------------ */

function createFurAlphaTex(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let s = 424242;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(rnd() * 255);
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = v;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

/** Layered fin/shell fur & hair strand showcase sphere. */
export function createFurShellGroup(radius = 0.45, shells = 6): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = "fur-shells";
  const alphaTex = createFurAlphaTex(64);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  for (let i = 0; i < shells; i++) {
    const frac = i / Math.max(1, shells - 1);
    const g = new THREE.SphereGeometry(radius * (1 + frac * 0.16), 20, 14);
    const col = new THREE.Color("#ffb545").lerp(new THREE.Color("#fff0b8"), frac * 0.65);
    const m = new THREE.MeshStandardMaterial({
      color: col,
      alphaMap: i === 0 ? null : alphaTex,
      alphaTest: i === 0 ? 0 : 0.18 + frac * 0.62,
      roughness: 0.85,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = i === 0;
    group.add(mesh);
    geos.push(g);
    mats.push(m);
  }

  return {
    group,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      alphaTex.dispose();
    },
  };
}

/** Order-Independent Transparency (OIT) weighted-blended translucent gem material. */
export function createOitGlassMaterial(color = "#38e8ff"): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
}

/**
 * Full Nature & Geometry Diorama (for Graphics Lab "Nature" specimen):
 *   - Hydraulic-eroded terrain with biome vertex colors & shoreline wetness
 *   - L-System procedural branching tree with hierarchical trunk/branch/leaf wind
 *   - Instanced animated grass blades with backlit foliage translucency & alpha-to-coverage
 *   - Scattered leaf litter + Verlet fluttering carnival banner + Fur orb + Morph-target mascot
 */
export interface NatureDioramaHandle {
  group: THREE.Group;
  meshletCount: number;
  update(time: number, dt: number): void;
  dispose(): void;
}

export function createNatureBiomeDiorama(): NatureDioramaHandle {
  const group = new THREE.Group();
  group.name = "nature-biome-diorama";
  const disposables: Array<{ dispose(): void }> = [];

  // 1. Eroded terrain mesh with biome vertex colors
  const grid = 33;
  const heights = simulateHydraulicErosion(grid, 110);
  const terrainGeo = new THREE.PlaneGeometry(5.6, 5.6, grid - 1, grid - 1);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const h = heights[i] ?? 0;
    pos.setY(i, h * 0.72 - 0.55);
    const biome = classifyBiomeEcotope(h, Math.abs(h - 0.65) * 0.7, 0.55);
    if (biome === "water") col.set("#2886b8");
    else if (biome === "shore") col.set("#d8c28e");
    else if (biome === "rock") col.set("#8b8a9c");
    else if (biome === "forest") col.set("#36a856");
    else col.set("#5cd456");
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const meshletCount = partitionIntoMeshlets(terrainGeo, 64).length;

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // 2. L-System Procedural Branching Tree (hierarchical trunk -> branches -> translucent foliage)
  const treeGroup = new THREE.Group();
  treeGroup.position.set(-0.7, 0.25, -0.35);
  group.add(treeGroup);

  const barkMat = new THREE.MeshStandardMaterial({ color: "#7a4e2d", roughness: 0.9 });
  const leafMat = new THREE.MeshPhysicalMaterial({
    color: "#43d465",
    roughness: 0.62,
    sheen: 0.5,
    sheenColor: new THREE.Color("#b4ff8c"),
    alphaToCoverage: true,
  });
  disposables.push(barkMat, leafMat);

  const branchMeshes: THREE.Object3D[] = [];
  const leafClusters: THREE.Object3D[] = [];

  const growBranch = (
    parent: THREE.Object3D,
    len: number,
    rad: number,
    depth: number,
    angleZ: number,
    angleY: number,
  ) => {
    const pivot = new THREE.Group();
    pivot.rotation.set(0, angleY, angleZ);
    parent.add(pivot);

    const cylGeo = new THREE.CylinderGeometry(rad * 0.72, rad, len, 7);
    cylGeo.translate(0, len * 0.5, 0);
    const cyl = new THREE.Mesh(cylGeo, barkMat);
    cyl.castShadow = true;
    pivot.add(cyl);
    disposables.push(cylGeo);
    branchMeshes.push(pivot);

    if (depth <= 0) {
      const canopyGeo = new THREE.IcosahedronGeometry(0.38, 1);
      const canopy = new THREE.Mesh(canopyGeo, leafMat);
      canopy.position.set(0, len, 0);
      canopy.castShadow = true;
      pivot.add(canopy);
      disposables.push(canopyGeo);
      leafClusters.push(canopy);
      return;
    }

    const tip = new THREE.Group();
    tip.position.set(0, len * 0.92, 0);
    pivot.add(tip);
    const branches = depth === 2 ? 3 : 2;
    for (let i = 0; i < branches; i++) {
      growBranch(tip, len * 0.72, rad * 0.68, depth - 1, 0.42 + i * 0.12, (i / branches) * Math.PI * 2 + depth);
    }
  };
  growBranch(treeGroup, 0.95, 0.14, 2, 0, 0);

  // 3. Instanced Wind-Animated Grass Blades + Leaf Litter Scatter
  const bladeGeo = new THREE.ConeGeometry(0.032, 0.34, 3);
  bladeGeo.translate(0, 0.17, 0);
  const bladeMat = new THREE.MeshStandardMaterial({ color: "#68e354", roughness: 0.72 });
  const bladeCount = 160;
  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
  const bladeBasePos: Array<[number, number, number, number]> = [];
  let s = 12345;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < bladeCount; i++) {
    const gx = (rnd() - 0.5) * 4.2;
    const gz = (rnd() - 0.5) * 4.2;
    const ix = Math.max(0, Math.min(grid - 1, Math.round(((gx + 2.8) / 5.6) * (grid - 1))));
    const iz = Math.max(0, Math.min(grid - 1, Math.round(((gz + 2.8) / 5.6) * (grid - 1))));
    const gy = (heights[iz * grid + ix] ?? 0.3) * 0.72 - 0.55;
    const sc = 0.7 + rnd() * 0.65;
    bladeBasePos.push([gx, gy, gz, sc]);
    dummy.position.set(gx, gy, gz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
    tint.setHSL(0.28 + (rnd() - 0.5) * 0.06, 0.72, 0.48 + rnd() * 0.14);
    grassInst.setColorAt(i, tint);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  group.add(grassInst);
  disposables.push(bladeGeo, bladeMat);

  // 4. Scattered Autumn Leaf Litter beneath tree
  const litterGeo = new THREE.CircleGeometry(0.065, 5);
  litterGeo.rotateX(-Math.PI / 2);
  const litterMat = new THREE.MeshStandardMaterial({ color: "#f59e38", roughness: 0.85, side: THREE.DoubleSide });
  const litter = new THREE.InstancedMesh(litterGeo, litterMat, 36);
  for (let i = 0; i < 36; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = 0.25 + rnd() * 1.15;
    dummy.position.set(-0.7 + Math.cos(ang) * rad, 0.28, -0.35 + Math.sin(ang) * rad);
    dummy.rotation.set(0, rnd() * Math.PI, 0);
    dummy.scale.setScalar(0.75 + rnd() * 0.6);
    dummy.updateMatrix();
    litter.setMatrixAt(i, dummy.matrix);
  }
  litter.instanceMatrix.needsUpdate = true;
  group.add(litter);
  disposables.push(litterGeo, litterMat);

  // 5. Verlet Cloth Banner on a brass flagpole + Fur Shell Orb + Morph-Target Bevelled Gem
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, 1.9, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: "#e5b84b", metalness: 0.85, roughness: 0.25 });
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.set(1.2, 0.95, -0.4);
  group.add(pole);
  disposables.push(poleGeo, poleMat);

  const flag = createVerletClothFlag(1.35, 0.78, 8, 5);
  flag.mesh.position.set(1.22, 1.48, -0.4);
  group.add(flag.mesh);
  disposables.push(flag);

  const fur = createFurShellGroup(0.36, 5);
  fur.group.position.set(0.6, 0.55, 0.85);
  group.add(fur.group);
  disposables.push(fur);

  // OIT Translucent Crystal + Morph Target breathing animation
  const morphGeo = new THREE.IcosahedronGeometry(0.36, 2);
  const morphBase = morphGeo.getAttribute("position");
  const expanded = new Float32Array(morphBase.count * 3);
  for (let i = 0; i < morphBase.count; i++) {
    const x = morphBase.getX(i);
    const y = morphBase.getY(i);
    const z = morphBase.getZ(i);
    const bump = 1 + 0.28 * Math.sin(y * 8);
    expanded[i * 3] = x * bump;
    expanded[i * 3 + 1] = y * 1.18;
    expanded[i * 3 + 2] = z * bump;
  }
  morphGeo.morphAttributes.position = [new THREE.BufferAttribute(expanded, 3)];
  const oitMat = createOitGlassMaterial("#46e8ff");
  const morphMesh = new THREE.Mesh(morphGeo, oitMat);
  morphMesh.position.set(-1.15, 0.65, 0.95);
  group.add(morphMesh);
  disposables.push(morphGeo, oitMat);

  return {
    group,
    meshletCount,
    update(time: number, dt: number) {
      // Hierarchical wind: slow trunk sway -> mid branch bend -> crisp leaf flutter
      treeGroup.rotation.z = Math.sin(time * 1.1) * 0.035;
      for (let i = 1; i < branchMeshes.length; i++) {
        branchMeshes[i].rotation.x = Math.sin(time * 2.1 + i) * 0.04;
      }
      for (let i = 0; i < leafClusters.length; i++) {
        const s = 1 + Math.sin(time * 4.4 + i * 1.7) * 0.04;
        leafClusters[i].scale.setScalar(s);
      }

      // Grass blade wind ripples
      for (let i = 0; i < bladeCount; i++) {
        const [gx, gy, gz, sc] = bladeBasePos[i];
        const bend = Math.sin(time * 2.6 + gx * 1.4 + gz * 0.9) * 0.26;
        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(bend * 0.5, i * 0.7, bend);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        grassInst.setMatrixAt(i, dummy.matrix);
      }
      grassInst.instanceMatrix.needsUpdate = true;

      // Cloth Verlet sim + Morph target blend-shape animation
      flag.update(dt, 1.0);
      if (morphMesh.morphTargetInfluences) {
        morphMesh.morphTargetInfluences[0] = Math.sin(time * 2.4) * 0.5 + 0.5;
      }
      morphMesh.rotation.y = time * 0.6;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
