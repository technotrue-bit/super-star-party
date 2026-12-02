/**
 * happy-dom has no canvas. Games and characters only paint textures with it
 * (no game reads pixels back), so a no-op 2D context is enough for a headless
 * run. measureText uses a fixed 0.55em advance so text-fitting loops terminate
 * the same way every run. WebGL contexts stay unavailable (no renderer here).
 */
type Ctx2D = Record<string | symbol, unknown>;

function fontPx(font: unknown): number {
  const m = /(\d+(?:\.\d+)?)px/.exec(String(font ?? ""));
  return m ? Number(m[1]) : 10;
}

function make2d(canvas: { width: number; height: number }): Ctx2D {
  const state: Ctx2D = { font: "10px sans-serif", canvas };
  const fns: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (t: unknown) => {
      const px = fontPx(state.font);
      const width = String(t ?? "").length * px * 0.55;
      return { width, actualBoundingBoxAscent: px * 0.8, actualBoundingBoxDescent: px * 0.2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width };
    },
    getImageData: (_x: unknown, _y: unknown, w: unknown, h: unknown) => ({ width: w, height: h, data: new Uint8ClampedArray(Number(w) * Number(h) * 4) }),
    createImageData: (w: unknown, h: unknown) => ({ width: w, height: h, data: new Uint8ClampedArray(Number(w) * Number(h) * 4) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createConicGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({ setTransform() {} }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => false,
    getLineDash: () => [],
  };
  return new Proxy(state, {
    get(target, key) {
      if (key in fns) return fns[key as string];
      if (key in target) return target[key];
      return () => undefined;
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

export function installCanvasStub(): void {
  const proto = (globalThis as unknown as { HTMLCanvasElement?: { prototype: Record<string, unknown> } }).HTMLCanvasElement?.prototype;
  if (!proto || (proto as { __sspStub?: boolean }).__sspStub) return;
  const cache = new WeakMap<object, Ctx2D>();
  proto.getContext = function (this: { width: number; height: number }, kind: string) {
    if (kind !== "2d") return null;
    let c = cache.get(this);
    if (!c) cache.set(this, (c = make2d(this)));
    return c;
  };
  proto.toDataURL = () => "data:image/png;base64,";
  (proto as { __sspStub?: boolean }).__sspStub = true;
}

installCanvasStub();
