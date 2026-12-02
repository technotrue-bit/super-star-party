import { execSync } from "node:child_process";
import { defineConfig } from "vite";

/**
 * Second build: the isolated minigame runtime page (engine split S3).
 * Its own entry (mg/index.html -> packages/mg-runtime/src/page/main.ts) and
 * its own copy of three.js, so the board's bundle is not re-chunked around a
 * shared module (plan 8.2). Writes into the same dist/ the board build made
 * (emptyOutDir false): dist/mg/index.html plus hashed files in dist/assets/,
 * which vercel.json already caches as immutable. Vercel config does not change.
 * In dev, the board's Vite server serves /mg/index.html directly.
 */
function buildId(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

export default defineConfig({
  base: "./",
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    rollupOptions: {
      input: { mg: "mg/index.html" },
    },
  },
});
