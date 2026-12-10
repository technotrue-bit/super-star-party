import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

// framework.ts registers every game module on load; the stick math needs none of them.
vi.mock("./index", () => ({ MINIGAME_MODULES: [] }));
vi.mock("../core/debug", () => ({ isAutoplay: () => false }));
vi.mock("../main", () => ({ world: { renderer: null, scene: null, camera: null } }));

describe("framework stick", () => {
  it("stickGround keeps null inside the dead zone and full speed at the rim", async () => {
    const { stickGround } = await import("./framework");
    // A camera looking straight down the -z axis from above and behind.
    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    cam.position.set(0, 10, 10);
    cam.lookAt(0, 0, 0);
    expect(stickGround(cam, 0.1, 0.05)).toBeNull();
    const rim = stickGround(cam, 0.96, 0);
    expect(rim?.mag).toBe(1); // full speed before the stick hits its physical edge
    expect(Math.hypot(rim!.x, rim!.z)).toBeCloseTo(1);
    // Touch aim is linear between the zones (SENSITIVITY.aim.touch is 1); a pad's
    // softer middle is applied where the pad is read, not here.
    const half = stickGround(cam, 0, -0.55);
    expect(half!.mag).toBeCloseTo(0.5, 6);
    expect(half!.z).toBeLessThan(0); // stick up walks away from the camera
  });
});
