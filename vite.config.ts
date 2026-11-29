import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { defineConfig, type Plugin } from "vite";

/**
 * three-mesh-bvh reads Line, Points, and BatchedMesh at init. A Mesh never
 * uses those paths. Redirect the package's `three` import so those classes
 * stay out of the shared Three module (that module lives in the boot bundle).
 *
 * fileURLToPath, not URL.pathname: on Windows pathname is `/C:/...`, which
 * the loader cannot open.
 */
function bvhThreeFacade(): Plugin {
  const facade = fileURLToPath(new URL("./src/render/bvhThreeFacade.ts", import.meta.url));
  return {
    name: "bvh-three-facade",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "three" || !importer) return null;
      if (!importer.replaceAll("\\", "/").includes("/three-mesh-bvh/")) return null;
      return facade;
    },
  };
}

/**
 * Start-up preload. Without it the browser finds the title's chunks one hop at a
 * time (index.html -> main chunk -> import("titleScreen") -> its imports). This
 * lists them in index.html so they download in parallel with the main chunk:
 * the title screen, everything it imports at load, and the post-FX chunk main
 * loads at boot. The two Fredoka weights the title draws with are preloaded too.
 * Everything else (the other screens, the board, minigames, rapier) stays lazy.
 */
function bootPreload(): Plugin {
  const roots = ["/src/screens/titleScreen.ts", "/src/render/postFxLazy.ts"];
  const fonts = [/fredoka-latin-600-normal-[\w-]+\.woff2$/, /fredoka-latin-700-normal-[\w-]+\.woff2$/];
  return {
    name: "ssp-boot-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        const chunks = Object.values(bundle).filter((o) => o.type === "chunk");
        const byFile = new Map(chunks.map((c) => [c.fileName, c]));
        const entry = chunks.find((c) => c.isEntry);
        const wanted = new Set<string>();
        const visit = (file: string) => {
          if (wanted.has(file) || file === entry?.fileName) return;
          const chunk = byFile.get(file);
          if (!chunk) return;
          wanted.add(file);
          chunk.imports.forEach(visit);
        };
        for (const root of roots) {
          const chunk = chunks.find((c) => c.facadeModuleId?.replaceAll("\\", "/").endsWith(root));
          if (chunk) visit(chunk.fileName);
        }
        const tags: string[] = [];
        for (const file of wanted) tags.push(`<link rel="modulepreload" crossorigin href="./${file}">`);
        for (const re of fonts) {
          const font = Object.keys(bundle).find((f) => re.test(f));
          if (font) tags.push(`<link rel="preload" as="font" type="font/woff2" crossorigin href="./${font}">`);
        }
        if (tags.length === 0) return html;
        return html.replace("</head>", `    ${tags.join("\n    ")}\n  </head>`);
      },
    },
  };
}

/** Short commit id for the on-screen build tag (Vercel sets the env var; local builds ask git). */
function buildId(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

// SUPER STAR PARTY — dev server config.
// Port 5177 (strict) so it never collides with other local projects.
export default defineConfig({
  base: "./",
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  plugins: [bvhThreeFacade(), bootPreload()],
  optimizeDeps: {
    // Serve the package as source so the facade alias applies in dev too.
    exclude: ["three-mesh-bvh", "@dimforge/rapier3d-compat"],
  },
  server: {
    host: true, // reachable over LAN/Tailscale for phone testing
    port: 5177,
    strictPort: true,
  },
  preview: {
    host: true,
    port: 5177,
    strictPort: true,
  },
});
