import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createAnimController, type AnimName } from "./anims";
import { characterByKey } from "./roster";

function rigFor(key: string) {
  const rig = new THREE.Group();
  const head = new THREE.Object3D();
  rig.add(head);
  const c = createAnimController(rig, { head }, characterByKey(key));
  return { rig, head, c };
}

const run = (c: { update(dt: number): void }, sec: number): void => {
  for (let i = 0; i < Math.round(sec * 60); i++) c.update(1 / 60);
};

describe("anim controller beats", () => {
  it("jump() cuts a land() beat at once", () => {
    const { rig, c } = rigFor("bounce");
    run(c, 0.5); // settle the cross-fade
    c.set("land");
    run(c, 0.1);
    expect(rig.scale.y).toBeLessThan(0.97); // the landing squash shows
    c.set("jump");
    expect(c.current()).toBe("jump");
    c.update(1 / 60);
    expect(c.current()).toBe("jump");
  });

  it("each new beat returns to idle", () => {
    const beats: Array<[AnimName, number]> = [
      ["anticipate", 0.12],
      ["land", 0.3],
      ["shock", 0.6],
      ["laugh", 1.2],
      ["sulkBig", 1.4],
    ];
    for (const [beat, len] of beats) {
      const { c } = rigFor("pip");
      c.set(beat);
      run(c, len * 0.5);
      expect(c.current(), `${beat} mid-beat`).toBe(beat);
      run(c, len * 0.5 + 0.1);
      expect(c.current(), `${beat} after ${len}s`).toBe("idle");
    }
  });

  it("tusk's landing squashes deeper than wisp's", () => {
    const low = (key: string): number => {
      const { rig, c } = rigFor(key);
      run(c, 0.5);
      c.set("land");
      let min = Infinity;
      for (let i = 0; i < 18; i++) {
        c.update(1 / 60);
        min = Math.min(min, rig.scale.y);
      }
      return min;
    };
    expect(low("tusk")).toBeLessThan(low("wisp"));
  });

  it("lookAt turns the head toward a target, clamped, and null lets go", () => {
    const { head, c } = rigFor("bounce");
    c.setFacing(0); // facing +z
    c.lookAt(new THREE.Vector3(10, 0, 0.001)); // hard right: 90° off facing
    run(c, 1);
    expect(head.rotation.y).toBeGreaterThan(0.85);
    expect(head.rotation.y).toBeLessThanOrEqual(0.9 + 1e-6);
    c.lookAt(null);
    run(c, 1);
    expect(Math.abs(head.rotation.y)).toBeLessThan(0.05);
  });
});
