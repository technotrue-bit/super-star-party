import { describe, expect, it } from "vitest";
import { fizzyFairground } from "./boardData";
import { titleOrbitNear, titleOrbitPose, TITLE_ORBIT_PERIOD } from "./titleOrbit";

describe("titleOrbitPose", () => {
  const center = (() => {
    const xs = fizzyFairground.spaces.map((s) => s.x);
    const zs = fizzyFairground.spaces.map((s) => s.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  })();

  it("frames the board centre from a pleasant scenic 3/4 angle", () => {
    const p = titleOrbitPose(fizzyFairground, 0, 1280 / 800, 45);
    expect(p.look.x).toBeCloseTo(center.x);
    expect(p.look.z).toBeCloseTo(center.z);
    // Above the island, looking across its landmarks rather than straight down.
    expect(p.pos.y).toBeGreaterThan(p.look.y + 10);
    expect(p.pos.y).toBeLessThan(Math.hypot(p.pos.x - center.x, p.pos.z - center.z));
  });

  it("uses a graceful low-angle vista (22-40 deg), not a steep top-down map", () => {
    for (const aspect of [1280 / 800, 390 / 844]) {
      const p = titleOrbitPose(fizzyFairground, 13, aspect, 45);
      const flat = Math.hypot(p.pos.x - center.x, p.pos.z - center.z);
      const elev = Math.atan2(p.pos.y - p.look.y, flat) * (180 / Math.PI);
      expect(elev).toBeGreaterThanOrEqual(22);
      expect(elev).toBeLessThanOrEqual(40);
    }
  });

  it("pulls the near plane out for depth precision without clipping the island", () => {
    for (const aspect of [1280 / 800, 390 / 844]) {
      const p = titleOrbitPose(fizzyFairground, 21, aspect, 45);
      const near = titleOrbitNear(p);
      // Far more precise than the 0.1 close-up near plane...
      expect(near).toBeGreaterThan(5);
      // ...and nothing on the board (spaces plus ~10u of tall scenery) gets near it.
      let closest = Infinity;
      for (const s of fizzyFairground.spaces) {
        closest = Math.min(closest, Math.hypot(p.pos.x - s.x, p.pos.y - 10, p.pos.z - s.y));
      }
      expect(near).toBeLessThan(closest * 0.5);
    }
  });

  it("keeps a smooth constant orbit distance with gentle breathing, and loops seamlessly", () => {
    const a = titleOrbitPose(fizzyFairground, 0, 1.6, 45);
    const d0 = a.pos.distanceTo(a.look);
    for (const t of [7, 31, 60, 95]) {
      const p = titleOrbitPose(fizzyFairground, t, 1.6, 45);
      expect(p.pos.distanceTo(p.look)).toBeCloseTo(d0, 5);
    }
    const full = titleOrbitPose(fizzyFairground, TITLE_ORBIT_PERIOD, 1.6, 45);
    expect(full.pos.x).toBeCloseTo(a.pos.x);
    expect(full.pos.y).toBeCloseTo(a.pos.y);
    expect(full.pos.z).toBeCloseTo(a.pos.z);
  });

  it("moves slowly and gracefully: under 4 degrees per second", () => {
    const a = titleOrbitPose(fizzyFairground, 0, 1.6, 45);
    const ax = a.pos.x - center.x;
    const az = a.pos.z - center.z;
    const b = titleOrbitPose(fizzyFairground, 1, 1.6, 45);
    const deg = Math.abs(Math.atan2(b.pos.x - center.x, b.pos.z - center.z) - Math.atan2(ax, az)) * (180 / Math.PI);
    expect(deg).toBeGreaterThan(0);
    expect(deg).toBeLessThan(4);
  });

  it("pulls back on a portrait phone so the island spans the width", () => {
    const desk = titleOrbitPose(fizzyFairground, 0, 1280 / 800, 45);
    const phone = titleOrbitPose(fizzyFairground, 0, 390 / 844, 45);
    expect(phone.pos.distanceTo(phone.look)).toBeGreaterThan(desk.pos.distanceTo(desk.look));
  });
});
