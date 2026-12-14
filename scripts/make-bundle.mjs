#!/usr/bin/env node
/**
 * Game bundle: packs the finished build (dist/) into one zip a TrueAIGaming app can download, save on the phone and
 * play offline, the way a ROM app keeps its games. Runs at the end of `npm run build`, so every deploy also serves:
 *
 *   /bundle/manifest.json        what the bundle is (id, version, title, age rating, size, entry file, checksum)
 *   /bundle/<id>-<version>.zip   the whole game, with the same manifest.json at its root
 *
 * The live site is unchanged: the zip is a copy of the same files. Two things differ inside the zip only:
 * - index.html loses any block wrapped in <!-- app-bundle:remove (an optional note) --> ... <!-- /app-bundle:remove --> (web-only
 *   extras such as an analytics tag), and
 * - the build is checked first. Anything index.html or a stylesheet loads from another address, or from the root of
 *   the server ("/x" in place of "./x"), would break once the game runs from a folder on the phone, so no bundle is
 *   written and the step names it (the website deploy still goes ahead; `--strict` makes it an error).
 *
 * Settings live in bundle.config.json next to package.json (see BUNDLE.md). Node built-ins only, no dependencies.
 */
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export const BUNDLE_DIR = "bundle";
const REMOVE_BLOCK = /<!--\s*app-bundle:remove\b[\s\S]*?-->[\s\S]*?<!--\s*\/app-bundle:remove\s*-->\s*/g;

/** index.html as the bundle ships it: web-only blocks taken out. */
export function stripForApp(html) {
  return html.replace(REMOVE_BLOCK, "");
}

/** True for a reference that leaves the bundle's own folder: another site, or the root of the server. */
export function leavesBundle(ref) {
  const v = ref.trim();
  if (v === "" || v.startsWith("#") || /^(data|blob|about|javascript|mailto|tel):/i.test(v)) return false;
  return /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("//") || v.startsWith("/");
}

/** Link types that only hint (no file is needed for the page to work). */
const HINT_RELS = new Set(["preconnect", "dns-prefetch", "prerender", "canonical", "alternate", "author", "license"]);

/**
 * Everything a page or stylesheet loads that would not come from inside the bundle. `files` maps a path inside
 * dist/ (with "/") to its text. Links people tap (<a href>) and page metadata (<meta>) are not loads.
 */
export function findOfflineProblems(files) {
  const problems = [];
  for (const [path, text] of files) {
    if (path.endsWith(".html")) {
      const tagRe = /<(script|link|img|audio|video|source|iframe|embed|object|track)\b([^>]*)>/gi;
      for (const m of text.matchAll(tagRe)) {
        const tag = m[1].toLowerCase();
        const attrs = m[2];
        if (tag === "link") {
          const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(attrs)?.[1]?.toLowerCase().split(/\s+/) ?? [];
          if (rel.length > 0 && rel.every((r) => HINT_RELS.has(r))) continue;
        }
        for (const a of attrs.matchAll(/\b(src|href|data|poster)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
          const ref = a[3] ?? a[4] ?? a[5] ?? "";
          if (leavesBundle(ref)) problems.push({ file: path, ref, why: `<${tag} ${a[1]}> loads it from outside the bundle` });
        }
      }
      for (const m of text.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
        for (const u of m[1].matchAll(/["'`](https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^"'`\s]*["'`]/gi)) {
          problems.push({ file: path, ref: u[0].slice(1, -1), why: "an inline script loads it from another site" });
        }
      }
      for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) problems.push(...cssProblems(path, m[1]));
    } else if (path.endsWith(".css")) {
      problems.push(...cssProblems(path, text));
    }
  }
  return problems;
}

function cssProblems(path, css) {
  const out = [];
  for (const m of css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)) {
    if (leavesBundle(m[2])) out.push({ file: path, ref: m[2], why: "a stylesheet loads it from outside the bundle" });
  }
  for (const m of css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/gi)) {
    if (leavesBundle(m[1])) out.push({ file: path, ref: m[1], why: "a stylesheet imports it from outside the bundle" });
  }
  return out;
}

/** Other sites the game's code talks to (online play, links). Listed in the manifest so the app knows; not errors. */
export function findHosts(files, ignore = []) {
  const hosts = new Set();
  for (const [path, text] of files) {
    if (!path.endsWith(".js")) continue;
    for (const m of text.matchAll(/["'`]https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) {
      const h = m[1].toLowerCase();
      if (!ignore.some((i) => h === i || h.endsWith(`.${i}`))) hosts.add(h);
    }
  }
  return [...hosts].sort();
}

/** Thrown when the build loads something from outside the bundle. */
export class OfflineProblems extends Error {
  constructor(message, problems) {
    super(message);
    this.problems = problems;
  }
}

/* ---------------------------------------------------------------- zip ---- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A standard zip (deflate, UTF-8 names). `entries` is [name, Buffer][]; `date` sets every file's time. */
export function makeZip(entries, date = new Date()) {
  const dosTime = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() >> 1) & 31);
  const dosDate = (((date.getFullYear() - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    if (body.length > 0xfffffffe || offset > 0xfffffffe) throw new Error("bundle: a file is too large for a plain zip");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cenBuf = Buffer.concat(central);
  if (entries.length > 0xffff) throw new Error("bundle: too many files for a plain zip");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBuf, end]);
}

/* --------------------------------------------------------------- build ---- */

function listFiles(dir, skip) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const rel = relative(dir, full).split(sep).join("/");
      if (skip(rel)) continue;
      if (statSync(full).isDirectory()) walk(full);
      else out.push(rel);
    }
  };
  walk(dir);
  return out;
}

function commitId(env) {
  if (env.VERCEL_GIT_COMMIT_SHA) return env.VERCEL_GIT_COMMIT_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "local";
  }
}

const TEXT = /\.(html|css|js|mjs|json|webmanifest|txt|svg)$/i;

/** Builds dist/bundle/ from dist/. Returns the sidecar manifest. Throws (naming every problem) if a load leaves the bundle. */
export function makeBundle({ root = process.cwd(), dist = "dist", env = process.env, now = new Date() } = {}) {
  const distDir = resolve(root, dist);
  const cfg = JSON.parse(readFileSync(resolve(root, "bundle.config.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  for (const k of ["id", "title", "ageRating", "orientation"]) {
    if (typeof cfg[k] !== "string" || cfg[k] === "") throw new Error(`bundle.config.json needs "${k}"`);
  }
  if (!/^[a-z0-9-]+$/.test(cfg.id)) throw new Error("bundle.config.json: id must be a-z, 0-9 and -");
  const entry = cfg.entry ?? "index.html";
  if (!existsSync(join(distDir, entry))) throw new Error(`bundle: ${dist}/${entry} is missing; build first`);

  const outDir = join(distDir, BUNDLE_DIR);
  rmSync(outDir, { recursive: true, force: true });
  const names = listFiles(distDir, (rel) => rel === BUNDLE_DIR || rel.startsWith(`${BUNDLE_DIR}/`));
  const data = new Map();
  for (const rel of names) {
    let buf = readFileSync(join(distDir, rel));
    if (rel.endsWith(".html")) buf = Buffer.from(stripForApp(buf.toString("utf8")), "utf8");
    data.set(rel, buf);
  }
  const texts = new Map([...data].filter(([rel]) => TEXT.test(rel)).map(([rel, b]) => [rel, b.toString("utf8")]));
  const problems = findOfflineProblems(texts);
  if (problems.length > 0) {
    const lines = problems.map((p) => `  ${p.file}: ${p.ref} (${p.why})`).join("\n");
    throw new OfflineProblems(`bundle: no bundle written. These would break when the game runs offline from the app:\n${lines}`, problems);
  }

  const build = commitId(env);
  const size = [...data.values()].reduce((n, b) => n + b.length, 0);
  const manifest = {
    format: 1,
    id: cfg.id,
    title: cfg.title,
    version: pkg.version,
    build,
    channel: env.VERCEL_ENV ?? "local",
    builtAt: now.toISOString(),
    entry,
    orientation: cfg.orientation,
    ageRating: cfg.ageRating,
    size,
    files: data.size + 1,
    online: cfg.online ?? [],
    hosts: findHosts(texts, cfg.ignoreHosts ?? []),
    hostMessages: cfg.hostMessages ?? [],
  };
  const zipName = `${cfg.id}-${pkg.version}-${build}.zip`;
  const zip = makeZip(
    [["manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)], ...[...data].sort(([a], [b]) => (a < b ? -1 : 1))],
    now,
  );
  const sidecar = { ...manifest, file: zipName, zipSize: zip.length, sha256: createHash("sha256").update(zip).digest("hex") };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, zipName), zip);
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(sidecar, null, 2)}\n`);
  return sidecar;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.env.APP_BUNDLE === "off") {
      console.log("bundle: skipped (APP_BUNDLE=off)");
      process.exit(0);
    }
    const m = makeBundle();
    const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
    console.log(`bundle: ${m.file} (${mb(m.zipSize)} download, ${mb(m.size)} on the phone, ${m.files} files)`);
  } catch (err) {
    // A load from outside the bundle leaves the website deploy alone (it still works on the web); --strict fails it.
    if (err instanceof OfflineProblems && !process.argv.includes("--strict")) {
      console.warn(err.message);
    } else {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    }
  }
}
