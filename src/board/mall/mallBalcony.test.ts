// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { BoardTextures } from "../boardTextures";
import { bubbleGumMall } from "../boards/mallData";
import { mallObjectBudget } from "./mallBudget";
import { MALL_FOLLOW_OFFSET, mallLineupLift, mallOverviewElev } from "./mallCamera";
import { buildMallScene } from "./mallScene";

/** Step-1 mall diorama (opaque Floor 2 slabs + 12 glass panes). */
const PREV_TRIANGLES = 11220;
const PREV_TRANSPARENT = 12;
const PREV_DRAWS = 96;

function stubCanvas(): void {
  HTMLCanvasElement.prototype.getContext = (() =>
    ({
      fillRect() {},
      strokeRect() {},
      fill() {},
      stroke() {},
      fillText() {},
      strokeText() {},
      strokeStyle: "",
      lineWidth: 0,
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arcTo() {},
      closePath() {},
      fillStyle: "",
      font: "",
      textAlign: "center",
      textBaseline: "middle",
      save() {},
      restore() {},
      clip() {},
      arc() {},
      measureText: () => ({ width: 40 }),
      createLinearGradient: () => ({ addColorStop() {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

describe("Bubble Gum Mall glass balcony", () => {
  it("merges static glass, finishes the soffit, and stays within the old mesh budget", () => {
    stubCanvas();
    const kit = { grad: null } as unknown as BoardTextures;
    const scene = buildMallScene(bubbleGumMall, kit);
    const glass = scene.root.getObjectByName("mall:glass") as THREE.Mesh | undefined;
    const soffit = scene.root.getObjectByName("mall:floor2-soffit") as THREE.Mesh | undefined;
    const deck = scene.root.getObjectByName("mall:floor2-deck") as THREE.Mesh | undefined;
    const cabGlass = scene.root.getObjectByName("mall:elevator-glass") as THREE.InstancedMesh | undefined;
    expect(glass).toBeInstanceOf(THREE.Mesh);
    expect(soffit).toBeInstanceOf(THREE.Mesh);
    expect(deck).toBeInstanceOf(THREE.Mesh);
    expect(cabGlass).toBeInstanceOf(THREE.InstancedMesh);
    const glassMat = glass!.material as THREE.MeshBasicMaterial;
    expect(glassMat.transparent).toBe(true);
    expect(glassMat.depthWrite).toBe(false);
    expect(glassMat.opacity).toBeGreaterThan(0.3);
    expect(glassMat.opacity).toBeLessThan(0.55);
    expect(glassMat.map).toBeTruthy();

    const b = mallObjectBudget(scene.root);
    expect(b.transparentDrawCalls).toBeLessThanOrEqual(2);
    expect(b.transparentDrawCalls).toBeLessThan(PREV_TRANSPARENT);
    expect(b.triangles).toBeLessThanOrEqual(PREV_TRIANGLES + 1000);
    expect(b.drawCalls).toBeLessThan(PREV_DRAWS);
    expect(b.triangles).toBeGreaterThan(PREV_TRIANGLES);
    expect(b.meshes.filter((n) => n === "mall:glass")).toHaveLength(1);

    const soffitColors = soffit!.geometry.getAttribute("color");
    expect(soffitColors).toBeTruthy();
    expect(soffitColors.count).toBeGreaterThan(24);
    scene.dispose();
  });
});

describe("Bubble Gum Mall cameras", () => {
  it("lifts the lineup and overview above the balcony slab", () => {
    const dist = 9;
    const oldLift = 2.2 + dist * 0.18;
    expect(mallLineupLift(dist)).toBeGreaterThan(oldLift + 4);
    expect(1.9 + mallLineupLift(dist)).toBeGreaterThan(11);
    expect(mallOverviewElev(false)).toBeGreaterThan(0.995);
    expect(mallOverviewElev(true)).toBeGreaterThan(1.3963);
    expect(MALL_FOLLOW_OFFSET.y).toBeGreaterThan(18);
  });
});
