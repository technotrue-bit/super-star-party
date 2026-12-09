/**
 * SUPER STAR PARTY — Real-Time Virtual Texture Page-Table & LRU Tile Cache.
 *
 * Implements a functioning megatexture virtual-texturing simulator:
 *  - Virtual texture space: 16×16 pages (256 virtual tiles) across 4 mip levels.
 *  - Physical tile cache: 8×8 physical atlas slots (64 resident slots at a time)
 *    managed by a real Least-Recently-Used (LRU) eviction policy.
 *  - Page-table indirection DataTexture (16×16 RGBA):
 *      R = physical slot X / 8
 *      G = physical slot Y / 8
 *      B = resident mip level / 3
 *      A = residency flag (255 = resident hit, 80 = pending/fallback)
 *  - Driven every frame by camera distance & focal UV coordinates so zooming in
 *    or orbiting actively streams higher-res tiles and evicts cold pages.
 */
import * as THREE from "three";

export interface VtCacheStats {
  virtualPages: number;
  physicalSlots: number;
  residentCount: number;
  cacheHits: number;
  cacheMisses: number;
  evictions: number;
  activeMip: number;
}

interface ResidentEntry {
  key: string;
  vx: number;
  vy: number;
  mip: number;
  slotX: number;
  slotY: number;
  lastUsedFrame: number;
}

export class VirtualTextureSystem {
  readonly gridSize: number;
  readonly cacheGrid: number;
  readonly pageTableData: Uint8Array;
  readonly pageTableTexture: THREE.DataTexture;

  private frame = 0;
  private resident = new Map<string, ResidentEntry>();
  private freeSlots: Array<[number, number]> = [];
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private activeMip = 0;

  constructor(gridSize = 16, cacheGrid = 8) {
    this.gridSize = gridSize;
    this.cacheGrid = cacheGrid;
    this.pageTableData = new Uint8Array(gridSize * gridSize * 4);
    for (let y = 0; y < cacheGrid; y++) {
      for (let x = 0; x < cacheGrid; x++) {
        this.freeSlots.push([x, y]);
      }
    }

    this.pageTableTexture = new THREE.DataTexture(
      this.pageTableData,
      gridSize,
      gridSize,
      THREE.RGBAFormat,
    );
    this.pageTableTexture.minFilter = THREE.NearestFilter;
    this.pageTableTexture.magFilter = THREE.NearestFilter;
    this.pageTableTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.pageTableTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.pageTableTexture.generateMipmaps = false;

    // Warm the center 4x4 pages at mip 1 so initial view has clean residency
    this.updateFeedback(0.5, 0.5, 8.0, 2);
  }

  private lastCenterU = -1;
  private lastCenterV = -1;
  private lastMip = -1;

  /**
   * Simulates GPU virtual-texture feedback pass: determines visible virtual
   * pages around focal UV (u, v) at mip derived from camera distance, promotes
   * hits, streams misses into free or LRU-evicted physical slots, and uploads
   * the indirection page table DataTexture only when residency actually changed.
   */
  updateFeedback(centerU: number, centerV: number, cameraDistance: number, radiusPages = 2): void {
    this.frame += 1;
    // Choose mip level 0 (closest/highest detail) .. 3 (far)
    const mip = cameraDistance < 5.5 ? 0 : cameraDistance < 11 ? 1 : cameraDistance < 22 ? 2 : 3;
    this.activeMip = mip;

    const cu = Math.floor((((centerU % 1) + 1) % 1) * this.gridSize);
    const cv = Math.floor((((centerV % 1) + 1) % 1) * this.gridSize);

    // Fast path: if focal tile & mip are unchanged, count steady cache hits with zero GPU upload
    if (cu === this.lastCenterU && cv === this.lastCenterV && mip === this.lastMip) {
      this.hits += (radiusPages * 2 + 1) * (radiusPages * 2 + 1);
      return;
    }
    this.lastCenterU = cu;
    this.lastCenterV = cv;
    this.lastMip = mip;

    let changed = false;
    for (let dy = -radiusPages; dy <= radiusPages; dy++) {
      for (let dx = -radiusPages; dx <= radiusPages; dx++) {
        const vx = ((cu + dx) % this.gridSize + this.gridSize) % this.gridSize;
        const vy = ((cv + dy) % this.gridSize + this.gridSize) % this.gridSize;
        const dist = Math.hypot(dx, dy);
        const pageMip = Math.min(3, mip + (dist > radiusPages * 0.72 ? 1 : 0));
        if (!this.requestPage(vx, vy, pageMip)) changed = true;
      }
    }

    if (changed) this.rebuildPageTable();
  }

  requestPage(vx: number, vy: number, mip: number): boolean {
    const x = ((vx % this.gridSize) + this.gridSize) % this.gridSize;
    const y = ((vy % this.gridSize) + this.gridSize) % this.gridSize;
    const m = Math.max(0, Math.min(3, Math.floor(mip)));
    const key = `${x},${y}`;
    const existing = this.resident.get(key);
    if (existing && existing.mip === m) {
      existing.lastUsedFrame = this.frame;
      this.hits += 1;
      return true;
    }

    this.misses += 1;
    if (existing) {
      // Upgrade/downgrade resident mip in place
      existing.mip = m;
      existing.lastUsedFrame = this.frame;
      return false;
    }

    let slot: [number, number] | undefined = this.freeSlots.pop();
    if (!slot) {
      // Evict Least-Recently-Used physical slot
      let lruKey: string | null = null;
      let lruFrame = Infinity;
      for (const [k, entry] of this.resident.entries()) {
        if (entry.lastUsedFrame < lruFrame) {
          lruFrame = entry.lastUsedFrame;
          lruKey = k;
        }
      }
      if (lruKey) {
        const evicted = this.resident.get(lruKey)!;
        slot = [evicted.slotX, evicted.slotY];
        this.resident.delete(lruKey);
        this.evictions += 1;
      } else {
        slot = [0, 0];
      }
    }

    this.resident.set(key, {
      key,
      vx: x,
      vy: y,
      mip: m,
      slotX: slot[0],
      slotY: slot[1],
      lastUsedFrame: this.frame,
    });
    return false;
  }

  private rebuildPageTable(): void {
    const g = this.gridSize;
    const c = this.cacheGrid;
    // Clear to non-resident fallback (alpha = 72)
    for (let i = 0; i < g * g; i++) {
      const o = i * 4;
      this.pageTableData[o] = 0;
      this.pageTableData[o + 1] = 0;
      this.pageTableData[o + 2] = 255;
      this.pageTableData[o + 3] = 72;
    }
    for (const entry of this.resident.values()) {
      const o = (entry.vy * g + entry.vx) * 4;
      this.pageTableData[o] = Math.round(((entry.slotX + 0.5) / c) * 255);
      this.pageTableData[o + 1] = Math.round(((entry.slotY + 0.5) / c) * 255);
      this.pageTableData[o + 2] = Math.round((entry.mip / 3) * 255);
      this.pageTableData[o + 3] = 255;
    }
    this.pageTableTexture.needsUpdate = true;
  }

  getStats(): VtCacheStats {
    return {
      virtualPages: this.gridSize * this.gridSize,
      physicalSlots: this.cacheGrid * this.cacheGrid,
      residentCount: this.resident.size,
      cacheHits: this.hits,
      cacheMisses: this.misses,
      evictions: this.evictions,
      activeMip: this.activeMip,
    };
  }

  /** Renders a crisp live miniature grid of the physical tile cache onto a 2D canvas. */
  drawCachePreview(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#1b1233";
    ctx.fillRect(0, 0, w, h);

    const cellW = w / this.cacheGrid;
    const cellH = h / this.cacheGrid;
    const mipColors = ["#2ee6a8", "#3fd6ff", "#ffd23f", "#ff4d94"];

    for (const entry of this.resident.values()) {
      const age = Math.max(0, this.frame - entry.lastUsedFrame);
      const alpha = Math.max(0.35, 1 - age * 0.03);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = mipColors[entry.mip] ?? "#ffffff";
      ctx.fillRect(
        entry.slotX * cellW + 1.5,
        entry.slotY * cellH + 1.5,
        cellW - 3,
        cellH - 3,
      );
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(255,246,229,0.22)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= this.cacheGrid; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cellW, 0);
      ctx.lineTo(i * cellW, h);
      ctx.moveTo(0, i * cellH);
      ctx.lineTo(w, i * cellH);
      ctx.stroke();
    }
  }

  dispose(): void {
    this.pageTableTexture.dispose();
  }
}

let sharedVt: VirtualTextureSystem | null = null;
export function getSharedVirtualTexture(): VirtualTextureSystem {
  if (!sharedVt) sharedVt = new VirtualTextureSystem(16, 8);
  return sharedVt;
}
