import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { inSlices } from "../core/slices";
import { firstLookSteps } from "./firstLook";

const box = new THREE.BoxGeometry();

function scene() {
  const s = new THREE.Scene();
  s.add(new THREE.DirectionalLight());
  const group = new THREE.Group();
  s.add(group);
  for (let i = 0; i < 30; i++) group.add(new THREE.Mesh(box, new THREE.MeshToonMaterial()));
  for (let i = 0; i < 5; i++) group.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial()));
  for (const side of [THREE.BackSide, THREE.DoubleSide] as const) {
    group.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ side })), new THREE.Mesh(box, new THREE.MeshToonMaterial({ side })));
  }
  const hidden = new THREE.Mesh(box, new THREE.MeshNormalMaterial());
  hidden.visible = false;
  group.add(hidden);
  return s;
}

/** What a camera would draw: things that show and whose layers meet its own. */
function seen(s: THREE.Scene): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const camera = new THREE.Camera();
  s.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh && o.layers.test(camera.layers)) out.push(o);
  });
  return out;
}

describe("the first picture, a bit at a time", () => {
  it("draws every thing once, only a few new kinds in one draw, with the lights kept", async () => {
    const s = scene();
    const draws: THREE.Object3D[][] = [];
    const lights: number[] = [];
    const warmed: THREE.Object3D[] = [];
    await inSlices(
      firstLookSteps({
        scene: s,
        draw: () => {
          draws.push(seen(s));
          lights.push(s.children.filter((o) => (o as THREE.Light).isLight && o.layers.mask !== 0).length);
        },
        warm: async (o) => void warmed.push(o),
        over: () => false,
      }),
    );
    expect(warmed).toHaveLength(6);
    const all = draws.flat();
    expect(all).toHaveLength(39);
    expect(new Set(all).size).toBe(39);
    for (const d of draws) expect(d.filter((o) => warmed.includes(o)).length).toBeLessThanOrEqual(3);
    expect(Math.max(...draws.map((d) => d.length))).toBeLessThanOrEqual(12);
    expect(new Set(lights)).toEqual(new Set([1]));
  });

  it("waits for the shaders before the first draw", async () => {
    const s = scene();
    let built = 0;
    let atFirstDraw = -1;
    await inSlices(
      firstLookSteps({
        scene: s,
        draw: () => {
          if (atFirstDraw < 0) atFirstDraw = built;
        },
        warm: () => new Promise<void>((ok) => setTimeout(() => (built++, ok()), 5)),
        over: () => false,
      }),
    );
    expect(atFirstDraw).toBe(6);
  });

  it("puts everything back, also when the screen goes away half way", async () => {
    const s = scene();
    const before = seen(s).length;
    let draws = 0;
    await inSlices(firstLookSteps({ scene: s, draw: () => void draws++, warm: async () => {}, over: () => draws === 1 }));
    expect(draws).toBe(1);
    expect(seen(s)).toHaveLength(before);
  });
});
