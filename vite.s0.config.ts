import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { defineConfig, type Plugin } from "vite";

/**
 * S0 phone-test spike. Two separate builds into the same dist/, run after the normal game build
 * (npm run build). The main game's config and bundle are not touched.
 *   --mode s0board  ->  dist/s0.html     the board page (real board scene)
 *   --mode s0mg     ->  dist/s0-mg.html  the minigame frame (one real minigame)
 * They are separate builds on purpose: each page gets its own three.js copy, like the planned
 * board + runtime split, so heap and load numbers are not understated by sharing a chunk.
 * Inside these builds only, a few game modules that boot or drag in the whole game are replaced
 * by the small stand-ins in src/s0/.
 */
const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url)).replaceAll("\\", "/");

function swap(map: Record<string, string>): Plugin {
  return {
    name: "s0-swap",
    enforce: "pre",
    load(id) {
      const clean = id.split("?")[0].replaceAll("\\", "/");
      for (const [from, to] of Object.entries(map)) if (clean === from) return `export * from ${JSON.stringify(to)};`;
      return null;
    },
  };
}

function buildId(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

export default defineConfig(({ mode }) => {
  const mg = mode === "s0mg";
  const map: Record<string, string> = { [here("./src/main.ts")]: here("./src/s0/worldStub.ts") };
  if (mg) {
    map[here("./src/core/debug.ts")] = here("./src/s0/debugStub.ts");
    map[here("./src/minigames/index.ts")] = here("./src/s0/mgList.ts");
  }
  return {
    base: "./",
    publicDir: false,
    define: { __BUILD_ID__: JSON.stringify(buildId()) },
    plugins: [swap(map)],
    build: {
      outDir: "dist",
      emptyOutDir: false,
      assetsDir: mg ? "s0-assets-mg" : "s0-assets-board",
      rollupOptions: { input: here(mg ? "./s0-mg.html" : "./s0.html") },
    },
  };
});
