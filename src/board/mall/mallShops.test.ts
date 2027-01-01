// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { BoardTextures } from "../boardTextures";
import { MALL_ROOMS } from "../boards/mallData";
import {
  PREV_SHOP_DRAW_CALLS,
  PREV_SHOP_TRIANGLES,
  buildMallShops,
} from "./mallShops";

describe("Bubble Gum Mall shops", () => {
  it("opens 64 named storefronts cheaper than the old closed boxes", () => {
    HTMLCanvasElement.prototype.getContext = (() =>
      ({
        fillRect() {},
        fill() {},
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
      })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    const kit = { grad: null } as unknown as BoardTextures;
    const shops = buildMallShops(kit, MALL_ROOMS);
    expect(MALL_ROOMS).toHaveLength(64);
    expect(new Set(MALL_ROOMS.map((r) => r.name)).size).toBe(64);
    expect(MALL_ROOMS.some((r) => r.name === "Gumball Grove")).toBe(true);
    expect(MALL_ROOMS.some((r) => r.name === "Sneaker Peak")).toBe(true);
    expect(MALL_ROOMS.some((r) => r.name === "Pixel Arcade")).toBe(true);
    expect(shops.drawCalls).toBeLessThan(PREV_SHOP_DRAW_CALLS);
    expect(shops.drawCalls).toBe(2);
    expect(shops.triangles).toBeLessThan(PREV_SHOP_TRIANGLES);
    expect(shops.triangles).toBeLessThanOrEqual(7300);
    expect(shops.group.children.map((c) => c.name).sort()).toEqual([
      "mall:rooms-shell",
      "mall:rooms-signs",
    ]);
    const image = shops.textures[0].image as { width: number; height: number };
    expect(image.width).toBe(2048);
    expect(image.height).toBe(512);
    for (const t of shops.textures) t.dispose();
  });
});
