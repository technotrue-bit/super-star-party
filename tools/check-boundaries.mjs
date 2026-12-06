// Engine-split boundary check (S1). Static import graph rules between the board,
// the minigame side and the contract:
//
//   ENFORCED now (exit 1 on any violation; all pass on today's code):
//     E1  packages/contract imports nothing outside itself (zero dependencies).
//     E2  packages/** never imports src/** (the runtime/engines/games build without the board).
//     E3  the board (src/**) never imports @ssp/mg-runtime, packages/engines/** or packages/minigames/**.
//     E5  packages/shared imports only three, @ssp/contract and itself (leaf kernel, S2).
//     E4  determinism lint in packages/engines/** and packages/minigames/**: no Math.random,
//         Date.now, performance.now, Math.sin/cos/tan/atan/atan2/pow/exp/log/hypot/cbrt (use @ssp/contract dmath).
//     E6  src/** (non-test, except src/core/log.ts) must not call console.log; use sspLog.
//     E7  boot phase (booting|ready|playing) is owned by src/screens/screenManager.ts.
//
//   REPORT ONLY for now (printed, counted, never fail unless --strict). These are
//   today's couplings that S2-S12 remove; the counts should only go down:
//     R1  board code (src/** outside src/minigames) importing minigame code
//         (src/minigames/<game>/** directly, or the shared src/minigames/*.ts framework).
//     R2  minigame code (src/minigames/**) importing board-only code
//         (src/board/**, src/screens/**, src/game/**, src/net/**, src/main.ts).
//     R3  the E4 determinism names inside today's src/minigames/** (non-test files).
//
//   node tools/check-boundaries.mjs            report + enforce E1-E7
//   node tools/check-boundaries.mjs --strict   also fail on R1-R3
//   node tools/check-boundaries.mjs --json out.json
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const STRICT = args.includes("--strict");
const jsonAt = args.indexOf("--json");
const JSON_OUT = jsonAt >= 0 ? args[jsonAt + 1] : null;

const rel = (p) => relative(ROOT, p).replaceAll("\\", "/");
const files = (dir) => {
  const out = [];
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n === "dist") continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|mjs)$/.test(n) && !n.endsWith(".d.ts")) out.push(p);
    }
  };
  walk(resolve(ROOT, dir));
  return out;
};
const isTest = (f) => /\.test\.(ts|js|mjs)$/.test(f) || f.includes("/test/");

const SPEC = /(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/gs;
function importsOf(f) {
  const src = readFileSync(f, "utf8");
  const out = [];
  for (const m of src.matchAll(SPEC)) {
    const spec = m[1] ?? m[2] ?? m[3];
    const line = src.slice(0, m.index).split("\n").length;
    const target = spec.startsWith(".") ? rel(resolve(dirname(f), spec)) : spec;
    out.push({ spec, target, line, typeOnly: /^import\s+type\s/.test(m[0]) || /^export\s+type\s/.test(m[0]) });
  }
  return out;
}

const BANNED = /\b(Math\.(?:random|sin|cos|tan|atan2?|pow|exp|log|hypot|cbrt)|Date\.now|performance\.now)\s*\(/g;
function bannedCalls(f) {
  const lines = readFileSync(f, "utf8").split("\n");
  const out = [];
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "");
    if (/^\s*\*/.test(code)) return; // doc comment line
    for (const m of code.matchAll(BANNED)) out.push({ line: i + 1, call: m[1] });
  });
  return out;
}

const enforced = [];
const report = { R1: [], R2: [], R3: [] };

// E1 + E2
for (const f of files("packages")) {
  const r = rel(f);
  const inContract = r.startsWith("packages/contract/");
  for (const imp of importsOf(f)) {
    const t = imp.target;
    if (t.startsWith("src/") || t === "src") enforced.push(`E2 ${r}:${imp.line} imports board code ${imp.spec}`);
    if (inContract && !isTest(r)) {
      const inside = t.startsWith("packages/contract/");
      if (!inside) enforced.push(`E1 ${r}:${imp.line} contract imports ${imp.spec} (must have zero dependencies)`);
    }
  }
}

// E5: the shared kernel is a leaf: three, the contract, and its own files only.
for (const f of files("packages/shared")) {
  const r = rel(f);
  if (isTest(r)) continue;
  for (const imp of importsOf(f)) {
    const t = imp.target;
    const ok = t.startsWith("packages/shared/") || imp.spec === "three" || imp.spec.startsWith("three/") || imp.spec === "@ssp/contract" || imp.spec.startsWith("@ssp/contract/");
    if (!ok) enforced.push(`E5 ${r}:${imp.line} shared kernel imports ${imp.spec} (allowed: three, @ssp/contract, packages/shared)`);
  }
}

// E3 + R1 + R2
const MG_PACKAGES = /^(?:@ssp\/mg-runtime|@ssp\/engine-|@ssp\/minigame-(?!manifests))|^packages\/(?:mg-runtime|engines|minigames)\//;
const BOARD_ONLY = /^src\/(?:board|screens|game|net)\/|^src\/main(?:\.ts)?$/;
for (const f of files("src")) {
  const r = rel(f);
  if (isTest(r)) continue;
  const inMg = r.startsWith("src/minigames/");
  for (const imp of importsOf(f)) {
    const t = imp.target.replace(/\.(ts|js)$/, "");
    if (MG_PACKAGES.test(t) || MG_PACKAGES.test(imp.spec)) enforced.push(`E3 ${r}:${imp.line} board imports minigame package ${imp.spec}`);
    if (!inMg && t.startsWith("src/minigames/")) {
      const game = /^src\/minigames\/([^/]+)\//.exec(t);
      report.R1.push(`${r}:${imp.line} -> ${t}${game ? ` (game code: ${game[1]})` : " (framework)"}${imp.typeOnly ? " [type only]" : ""}`);
    }
    if (inMg && BOARD_ONLY.test(t)) report.R2.push(`${r}:${imp.line} -> ${t}${imp.typeOnly ? " [type only]" : ""}`);
  }
}

// E4 (new packages) + R3 (today's games)
for (const dir of ["packages/engines", "packages/minigames"]) {
  for (const f of files(dir)) {
    if (isTest(rel(f))) continue;
    for (const b of bannedCalls(f)) enforced.push(`E4 ${rel(f)}:${b.line} ${b.call}() (use @ssp/contract dmath / ctx.rng / ticks)`);
  }
}
for (const f of files("src/minigames")) {
  if (isTest(rel(f))) continue;
  for (const b of bannedCalls(f)) report.R3.push(`${rel(f)}:${b.line} ${b.call}()`);
}

// E6: no leftover console.log in the runtime. Tests and the sspLog helper are exempt.
const CONSOLE_LOG = /\bconsole\.log\s*\(/g;
const LOG_HELPER = "src/core/log.ts";
for (const f of files("src")) {
  const r = rel(f);
  if (isTest(r) || r === LOG_HELPER) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "");
    if (/^\s*\*/.test(code)) return;
    if (CONSOLE_LOG.test(code)) enforced.push(`E6 ${r}:${i + 1} console.log() (use sspLog from src/core/log.ts)`);
    CONSOLE_LOG.lastIndex = 0;
  });
}

// E7: one owner advances boot phase. Screens read screens.phase; they must not
// tick before ready, and must not make the title current on register.
const BOOT_OWNER = "src/screens/screenManager.ts";
const BOOT_WRITE = /_phase\s*=\s*["'](?:booting|ready|playing)["']/;
const BOOT_FLAGS = /\b(?:_bootDone|_entered)\b/;
const TITLE_CURRENT = /id\s*===\s*["']title["']/;
for (const f of files("src")) {
  const r = rel(f);
  if (isTest(r)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "");
    if (/^\s*\*/.test(code)) return;
    if ((r !== BOOT_OWNER && BOOT_WRITE.test(code)) || BOOT_FLAGS.test(code)) {
      enforced.push(`E7 ${r}:${i + 1} boot phase is owned by ${BOOT_OWNER} (advance booting|ready|playing there only; screens must not tick before ready)`);
    }
    if (TITLE_CURRENT.test(code) && /_current/.test(code)) {
      enforced.push(`E7 ${r}:${i + 1} do not make the title current on register; goto() in ${BOOT_OWNER} advances boot phase (booting|ready|playing); screens must not tick before ready`);
    }
  });
}

const byGame = (list) => {
  const m = {};
  for (const l of list) {
    const g = /^src\/minigames\/([^/:]+)/.exec(l)?.[1] ?? "(framework)";
    m[g] = (m[g] ?? 0) + 1;
  }
  return m;
};
const r3Calls = {};
for (const l of report.R3) {
  const c = / (\S+)\(\)$/.exec(l)[1];
  r3Calls[c] = (r3Calls[c] ?? 0) + 1;
}

console.log("Engine-split boundaries");
console.log(`  ENFORCED  E1-E7 violations: ${enforced.length}`);
for (const e of enforced) console.log(`    ${e}`);
console.log(`  REPORT    R1 board -> minigame code: ${report.R1.length}`);
for (const l of report.R1) console.log(`    ${l}`);
console.log(`  REPORT    R2 minigame -> board-only code: ${report.R2.length}`);
for (const l of report.R2) console.log(`    ${l}`);
console.log(`  REPORT    R3 non-deterministic calls in src/minigames: ${report.R3.length} ${JSON.stringify(r3Calls)}`);
console.log(`            by game: ${JSON.stringify(byGame(report.R3))}`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ enforced, report, r3Calls, r3ByGame: byGame(report.R3) }, null, 2) + "\n");

const reportCount = report.R1.length + report.R2.length + report.R3.length;

// Tools Playwright: tools/*.mjs (not tools/lib) must not call chromium.launch.
// Isolated from the engine-split rules above so a boot-phase edit to this file
// can land without merging this block.
const libHint = "tools/lib/browser.mjs";
const toolsLaunchHits = [];
for (const n of readdirSync(resolve(ROOT, "tools"))) {
  if (!n.endsWith(".mjs")) continue;
  const p = join(ROOT, "tools", n);
  if (!statSync(p).isFile()) continue;
  readFileSync(p, "utf8").split("\n").forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "");
    if (/\bchromium\.launch\s*\(/.test(code)) {
      toolsLaunchHits.push(`${rel(p)}:${i + 1} direct Chromium launch (use ${libHint})`);
    }
  });
}
if (toolsLaunchHits.length) {
  console.log(`FAIL: tools/*.mjs must launch via ${libHint}`);
  for (const h of toolsLaunchHits) console.log(`    ${h}`);
}

if (enforced.length) {
  console.log("FAIL: an enforced boundary is broken");
}
if (enforced.length || toolsLaunchHits.length) process.exit(1);
if (STRICT && reportCount) {
  console.log(`FAIL (--strict): ${reportCount} report-mode findings`);
  process.exit(1);
}
console.log(`PASS: enforced rules hold${reportCount ? ` (report mode: ${reportCount} findings to burn down; --strict would fail)` : ""}`);
