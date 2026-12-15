import { describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { warmShaders } from "./warmShaders";

function fakeRenderer(programs: Map<object, { isReady?: () => boolean } | undefined>, materials: object[]) {
  return {
    compile: vi.fn(() => new Set(materials)),
    properties: { get: (m: object) => ({ currentProgram: programs.get(m) }) },
  } as unknown as THREE.WebGLRenderer;
}

const obj = {} as THREE.Object3D;
const cam = {} as THREE.Camera;

describe("warmShaders", () => {
  it("settles once every program reports ready", async () => {
    vi.useFakeTimers();
    const a = {};
    let ready = false;
    const r = fakeRenderer(new Map([[a, { isReady: () => ready }]]), [a]);
    let done = false;
    void warmShaders(r, obj, cam).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(50);
    expect(done).toBe(false);
    ready = true;
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toBe(true);
    vi.useRealTimers();
  });

  it("does not throw when a material's program is gone (thrown away mid-compile)", async () => {
    const a = {};
    const r = fakeRenderer(new Map([[a, undefined]]), [a]);
    await expect(warmShaders(r, obj, cam)).resolves.toBeUndefined();
  });

  it("gives up after the time limit", async () => {
    vi.useFakeTimers();
    const a = {};
    const r = fakeRenderer(new Map([[a, { isReady: () => false }]]), [a]);
    let done = false;
    void warmShaders(r, obj, cam, null, 100).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(140);
    expect(done).toBe(true);
    vi.useRealTimers();
  });

  it("resolves when compile itself throws", async () => {
    const r = { compile: () => { throw new Error("lost context"); }, properties: { get: () => undefined } } as unknown as THREE.WebGLRenderer;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(warmShaders(r, obj, cam)).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
