import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BoardCameraDirector, computeFollowPose, smootherstep } from "./cameraDirector";

describe("BoardCameraDirector", () => {
  const overviewPos = new THREE.Vector3(0, 32, -26);
  const overviewLook = new THREE.Vector3(0, 0, 0);

  it("ignores vertical hop-arc spikes while walking and leads smoothly along pathLookAhead", () => {
    const dir = new BoardCameraDirector();
    const startPos = new THREE.Vector3();
    const startLook = new THREE.Vector3();
    computeFollowPose(new THREE.Vector3(0, 0, 0), startPos, startLook, false);
    dir.snapTo(startPos, startLook, 44.5);

    const pathAhead = new THREE.Vector3(2.6, 0, 0);
    let maxYDelta = 0;
    let prevY = dir.pos.y;

    for (let i = 1; i <= 60; i++) {
      const t = i / 60;
      const hopBounce = Math.sin((t * 4) * Math.PI) * 1.45;
      const out = dir.update({
        dt: 1 / 60,
        time: t,
        phase: "moving",
        playerPos: new THREE.Vector3(t * 10, hopBounce, 0),
        isWalking: true,
        groundY: 0,
        pathLookAhead: pathAhead,
        overviewPos,
        overviewLook,
        reducedMotion: false,
        playerId: 0,
      });
      maxYDelta = Math.max(maxYDelta, Math.abs(out.pos.y - prevY));
      prevY = out.pos.y;
    }

    // Smooth climb from idle height (16.0) to walking height (17.2) with zero vertical jitter
    expect(maxYDelta).toBeLessThan(0.12);
    // Camera looks smoothly ahead of the walking character (+X)
    expect(dir.look.x).toBeGreaterThan(8.5);
    // Walking gently widens FOV for road visibility
    expect(dir.fov).toBeGreaterThan(45.2);
  });

  it("flies a parabolic crane arc to the next Star without FOV snaps or hemisphere flips", () => {
    const dir = new BoardCameraDirector();
    const startPos = new THREE.Vector3();
    const startLook = new THREE.Vector3();
    computeFollowPose(new THREE.Vector3(-18, 0, -10), startPos, startLook, false);
    dir.snapTo(startPos, startLook, 44.5);

    const starSpot = new THREE.Vector3(20, 2.0, 14);
    dir.beginHold({ kind: "star-reveal", look: starSpot, fov: 39.5 });

    let peakY = -Infinity;
    let maxFovStep = 0;
    let prevFov = dir.fov;

    for (let i = 1; i <= 120; i++) {
      const out = dir.update({
        dt: 1 / 60,
        time: i / 60,
        phase: "dice",
        playerPos: new THREE.Vector3(-18, 0, -10),
        isWalking: false,
        groundY: 0,
        pathLookAhead: null,
        overviewPos,
        overviewLook,
        reducedMotion: false,
        playerId: 0,
      });
      peakY = Math.max(peakY, out.pos.y);
      maxFovStep = Math.max(maxFovStep, Math.abs(out.fov - prevFov));
      prevFov = out.fov;
    }

    // Mid-flight arc rises gracefully above both start (16) and hero destination (~12.6)
    expect(peakY).toBeGreaterThan(18.5);
    // No abrupt FOV jump on any frame
    expect(maxFovStep).toBeLessThan(0.45);
    // Settled close to hero FOV (~39.5) and stays in north-side hemisphere (z < starSpot.z)
    expect(dir.fov).toBeCloseTo(39.5, 0);
    expect(dir.pos.z).toBeLessThan(starSpot.z);
    expect(dir.look.distanceTo(starSpot)).toBeLessThan(0.5);
  });

  it("auto-releases Star Peek and returns smoothly to the player", () => {
    const dir = new BoardCameraDirector();
    const player = new THREE.Vector3(0, 0, 0);
    const startPos = new THREE.Vector3();
    const startLook = new THREE.Vector3();
    computeFollowPose(player, startPos, startLook, false);
    dir.snapTo(startPos, startLook, 44.5);

    dir.beginHold({
      kind: "star-peek",
      look: new THREE.Vector3(16, 2, 12),
      fov: 39.5,
      autoReleaseAfter: 1.5,
    });
    expect(dir.isPeekingStar()).toBe(true);

    // Advance past auto-release + return arc
    for (let i = 1; i <= 210; i++) {
      dir.update({
        dt: 1 / 60,
        time: i / 60,
        phase: "dice",
        playerPos: player,
        isWalking: false,
        groundY: 0,
        pathLookAhead: null,
        overviewPos,
        overviewLook,
        reducedMotion: false,
        playerId: 0,
      });
    }

    expect(dir.isPeekingStar()).toBe(false);
    expect(dir.isHolding()).toBe(false);
    expect(dir.look.distanceTo(startLook)).toBeLessThan(0.6);
    expect(dir.fov).toBeCloseTo(44.5, 0);
  });

  it("smooths dice anticipation lean and yields immediately when walking starts", () => {
    const dir = new BoardCameraDirector();
    const player = new THREE.Vector3(0, 0, 0);
    const startPos = new THREE.Vector3();
    const startLook = new THREE.Vector3();
    computeFollowPose(player, startPos, startLook, false);
    dir.snapTo(startPos, startLook, 44.5);

    dir.triggerDiceLean(player);
    for (let i = 1; i <= 24; i++) {
      dir.update({
        dt: 1 / 60,
        time: i / 60,
        phase: "dice",
        playerPos: player,
        isWalking: false,
        groundY: 0,
        pathLookAhead: null,
        overviewPos,
        overviewLook,
        reducedMotion: false,
        playerId: 0,
      });
    }
    const leanedFov = dir.fov;
    expect(leanedFov).toBeLessThan(44.0);

    // Start walking: camera must advance forward with player instead of pulling back to x=0
    for (let i = 1; i <= 40; i++) {
      const t = i / 60;
      dir.update({
        dt: 1 / 60,
        time: 0.4 + t,
        phase: "moving",
        playerPos: new THREE.Vector3(t * 12, 0, 0),
        isWalking: true,
        groundY: 0,
        pathLookAhead: new THREE.Vector3(2.6, 0, 0),
        overviewPos,
        overviewLook,
        reducedMotion: false,
        playerId: 0,
      });
    }
    expect(dir.look.x).toBeGreaterThan(6.0);
    expect(dir.fov).toBeGreaterThan(leanedFov);
  });

  it("smootherstep has C2 boundary values", () => {
    expect(smootherstep(-1)).toBe(0);
    expect(smootherstep(0)).toBe(0);
    expect(smootherstep(0.5)).toBe(0.5);
    expect(smootherstep(1)).toBe(1);
    expect(smootherstep(2)).toBe(1);
  });
});
