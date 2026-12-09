import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { boardDef, boardIds } from "./registry";
import { BOARD_SECRETS } from "./lively/boardSecrets";
import {
  buildBoardShowcaseStops,
  createBoardShowcaseIntro,
  secretWorldPos,
} from "./boardShowcaseIntro";
import { boardGuide } from "./boardGuide";

const ALL_BOARDS = boardIds().map((id) => boardDef(id));

describe("boardShowcaseIntro", () => {
  it("builds board intro, hotspot, secret hint, and star spot stops for every board", () => {
    for (const def of ALL_BOARDS) {
      const endLook = new THREE.Vector3(0, 0, 0);
      const starIdx = def.prizeSpots[0] ?? def.prizeStart;
      const stops = buildBoardShowcaseStops(def, starIdx, endLook);

      expect(stops.length).toBeGreaterThanOrEqual(4);
      expect(stops[0].tag).toBe("BOARD INTRO");
      expect(stops.some((s) => s.tag === "HOTSPOT")).toBe(true);
      expect(stops.some((s) => s.tag === "SECRET HINT")).toBe(true);
      expect(stops[stops.length - 1].tag).toBe("STAR SPOT");

      const secretStop = stops.find((s) => s.tag === "SECRET HINT")!;
      expect(secretStop.hint && secretStop.hint.length > 10).toBe(true);
      expect(secretStop.beacon).toBe(true);

      // Boards with 3D secrets should aim straight at the first secret's world position
      const secrets = BOARD_SECRETS.filter((s) => s.boardId === def.id);
      if (secrets.length > 0) {
        const expected = secretWorldPos(def, secrets[0]);
        expect(secretStop.look.distanceTo(expected)).toBeLessThan(0.01);
      }
    }
  });

  it("glides smoothly across all stops with finite poses and lands cleanly on overview", () => {
    const def = ALL_BOARDS[0];
    const endPos = new THREE.Vector3(0, 38, -52);
    const endLook = new THREE.Vector3(0, 0, 2);
    const endFov = 44.5;
    const handle = createBoardShowcaseIntro({
      def,
      starSpaceIndex: def.prizeSpots[0] ?? def.prizeStart,
      startNow: 1000,
      endPos,
      endLook,
      endFov,
      mountUi: false,
    });

    let t = 1000;
    let lastPose: { pos: THREE.Vector3; look: THREE.Vector3; fov: number } | null = null;
    let frames = 0;
    while (frames < 1200) {
      const p = handle.update(t);
      if (!p) break;
      expect(Number.isFinite(p.pos.x)).toBe(true);
      expect(Number.isFinite(p.pos.y)).toBe(true);
      expect(Number.isFinite(p.pos.z)).toBe(true);
      expect(Number.isFinite(p.look.x)).toBe(true);
      expect(Number.isFinite(p.look.y)).toBe(true);
      expect(Number.isFinite(p.look.z)).toBe(true);
      expect(p.fov).toBeGreaterThan(30);
      expect(p.fov).toBeLessThan(60);
      lastPose = { pos: p.pos.clone(), look: p.look.clone(), fov: p.fov };
      t += 50;
      frames++;
    }

    expect(frames).toBeGreaterThan(40);
    expect(frames).toBeLessThan(1200);
    expect(lastPose).not.toBeNull();
    // Should finish right next to the target overview pose & FOV before exiting
    expect(lastPose!.pos.distanceTo(endPos)).toBeLessThan(3.5);
    expect(lastPose!.look.distanceTo(endLook)).toBeLessThan(3.5);
    expect(Math.abs(lastPose!.fov - endFov)).toBeLessThan(1.5);
    expect(handle.update(t + 100)).toBeNull();
  });

  it("supports advancing via next() and smooth outro via skip()", () => {
    const def = ALL_BOARDS[1] ?? ALL_BOARDS[0];
    const endPos = new THREE.Vector3(0, 42, -58);
    const endLook = new THREE.Vector3(0, 1, 0);
    const handle = createBoardShowcaseIntro({
      def,
      starSpaceIndex: def.prizeSpots[0] ?? def.prizeStart,
      startNow: 5000,
      endPos,
      endLook,
      endFov: 44.5,
      mountUi: false,
    });

    expect(handle.currentStop()).toBe(0);
    handle.update(5200);
    handle.next(5250);
    expect(handle.currentStop()).toBe(1);

    handle.update(5400);
    handle.skip(5450);
    // Mid-outro still returns a valid blending pose
    const mid = handle.update(5850);
    expect(mid).not.toBeNull();
    // After outro duration (0.88s), showcase completes cleanly
    expect(handle.update(6450)).toBeNull();
  });

  it("enriches boardGuide with Bubble Gum Mall stops and secret hints on boards with secrets", () => {
    for (const def of ALL_BOARDS) {
      const guide = boardGuide(def);
      const secrets = BOARD_SECRETS.filter((s) => s.boardId === def.id);
      if (secrets.length > 0) {
        const secretStop = guide.find((s) => s.focus.kind === "secret");
        expect(secretStop).toBeDefined();
        expect(secretStop?.hint && secretStop.hint.length > 10).toBe(true);
      }
      if (def.id === "bubble-gum-mall") {
        expect(guide.some((s) => s.title.includes("Escalators"))).toBe(true);
        expect(guide.some((s) => s.title.includes("Flash Sales"))).toBe(true);
      }
    }
  });
});
