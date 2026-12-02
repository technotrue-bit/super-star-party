/** Small measurement helpers for the S0 spike. */
export function pct(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** JS heap in MB, or null where the browser does not expose it (Safari/iOS). */
export function heapMb(): number | null {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return mem ? round1(mem.usedJSHeapSize / 1048576) : null;
}

export const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

/** Collect `count` frame-to-frame times (ms) from requestAnimationFrame. */
export async function sampleFrames(count: number): Promise<number[]> {
  const out: number[] = [];
  let last = await nextFrame();
  for (let i = 0; i < count; i++) {
    const now = await nextFrame();
    out.push(now - last);
    last = now;
  }
  return out;
}

/** FNV-1a over the raw bytes of a Float64Array, so two devices can compare one short string. */
export function hashFloats(values: readonly number[]): string {
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
