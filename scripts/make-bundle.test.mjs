import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { crc32, findHosts, findOfflineProblems, leavesBundle, makeBundle, makeZip, stripForApp } from "./make-bundle.mjs";

/** Reads a zip made by makeZip back into name -> contents. */
function unzip(buf) {
  const out = new Map();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const crc = buf.readUInt32LE(p + 14);
    const csize = buf.readUInt32LE(p + 18);
    const nlen = buf.readUInt16LE(p + 26);
    const xlen = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nlen).toString("utf8");
    const body = buf.subarray(p + 30 + nlen + xlen, p + 30 + nlen + xlen + csize);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    expect(crc32(data)).toBe(crc);
    out.set(name, data);
    p += 30 + nlen + xlen + csize;
  }
  expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50);
  expect(buf.readUInt16LE(buf.length - 12)).toBe(out.size);
  return out;
}

describe("game bundle", () => {
  test("crc32 matches the standard check value", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  test("zip round trip keeps names and bytes", () => {
    const files = [
      ["index.html", Buffer.from("<!doctype html><p>hi</p>".repeat(50))],
      ["assets/a.bin", Buffer.from([0, 1, 2, 3])],
      ["fonts/é.txt", Buffer.from("x")],
    ];
    const back = unzip(makeZip(files));
    expect([...back.keys()]).toEqual(files.map(([n]) => n));
    for (const [n, b] of files) expect(back.get(n).equals(b)).toBe(true);
  });

  test("references inside the bundle are fine, others are not", () => {
    for (const ok of ["./assets/x.js", "assets/x.js", "fonts/a.woff2", "data:image/png;base64,AA", "#top", ""]) expect(leavesBundle(ok)).toBe(false);
    for (const bad of ["/manifest.webmanifest", "https://fonts.googleapis.com/css", "//cdn.example.com/x.js", "http://x.y/z"]) expect(leavesBundle(bad)).toBe(true);
  });

  test("finds web fonts, root paths and inline loaders, skips links and hints", () => {
    const html = `<!doctype html><head>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
      <link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet" />
      <link rel="manifest" href="/manifest.webmanifest" />
      <link rel="icon" href="data:image/svg+xml,%3Csvg%3E" />
      <script type="module" crossorigin src="./assets/index-abc.js"></script>
      <script>var s=document.createElement('script');s.src='https://www.googletagmanager.com/gtag/js?id=G';</script>
      <style>body{background:url(/bg.png)}</style>
      <meta property="og:url" content="https://example.com/" />
      </head><body><a href="https://trueaigaming.com/">Home</a></body>`;
    const refs = findOfflineProblems(new Map([["index.html", html], ["assets/a.css", "@font-face{src:url(./f.woff2)} .x{background:url('https://x.y/a.png')}"]])).map((p) => p.ref);
    expect(refs).toEqual([
      "https://fonts.googleapis.com/css2?family=X",
      "/manifest.webmanifest",
      "https://www.googletagmanager.com/gtag/js?id=G",
      "/bg.png",
      "https://x.y/a.png",
    ]);
  });

  test("app-bundle:remove blocks leave the bundled page only", () => {
    const html = `<head>\n<!-- app-bundle:remove -->\n<script>load('https://www.googletagmanager.com/gtag/js')</script>\n<!-- /app-bundle:remove -->\n<title>x</title></head>`;
    const out = stripForApp(html);
    expect(out).toContain("<title>x</title>");
    expect(out).not.toContain("googletagmanager");
    expect(findOfflineProblems(new Map([["index.html", out]]))).toEqual([]);
    const noted = `<head>\n<!-- app-bundle:remove (website only, see BUNDLE.md) -->\n<script>load('https://www.googletagmanager.com/gtag/js')</script>\n<!-- /app-bundle:remove -->\n<title>x</title></head>`;
    expect(stripForApp(noted)).not.toContain("googletagmanager");
    expect(stripForApp(noted)).toContain("<title>x</title>");
  });

  test("lists other sites the code talks to", () => {
    const js = `const a="https://abc.supabase.co/rest",b='https://trueaigaming.com/',c="https://www.w3.org/2000/svg"`;
    expect(findHosts(new Map([["assets/x.js", js]]), ["w3.org"])).toEqual(["abc.supabase.co", "trueaigaming.com"]);
  });

  test("makeBundle writes the zip and its manifest, and fails on an outside load", () => {
    const root = mkdtempSync(join(tmpdir(), "bundle-"));
    mkdirSync(join(root, "dist/assets"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.2.3" }));
    writeFileSync(join(root, "bundle.config.json"), JSON.stringify({ id: "demo", title: "Demo", ageRating: "4+", orientation: "portrait", hostMessages: ["tag:game-ready"] }));
    writeFileSync(join(root, "dist/index.html"), `<script type="module" src="./assets/a.js"></script><!-- app-bundle:remove --><script>x('https://g.example/t.js')</script><!-- /app-bundle:remove -->`);
    writeFileSync(join(root, "dist/assets/a.js"), `fetch("https://abc.supabase.co/x")`);
    const now = new Date("2026-12-14T03:00:00Z");
    const m = makeBundle({ root, env: { VERCEL_GIT_COMMIT_SHA: "abcdef1234", VERCEL_ENV: "preview" }, now });
    expect(m).toMatchObject({ id: "demo", version: "1.2.3", build: "abcdef1", channel: "preview", entry: "index.html", ageRating: "4+", file: "demo-1.2.3-abcdef1.zip", files: 3, hosts: ["abc.supabase.co"] });
    const zip = readFileSync(join(root, "dist/bundle", m.file));
    expect(m.zipSize).toBe(zip.length);
    expect(m.sha256).toBe(createHash("sha256").update(zip).digest("hex"));
    const inside = unzip(zip);
    expect([...inside.keys()]).toEqual(["manifest.json", "assets/a.js", "index.html"]);
    expect(inside.get("index.html").toString()).not.toContain("g.example");
    expect(JSON.parse(inside.get("manifest.json").toString()).id).toBe("demo");
    expect(JSON.parse(readFileSync(join(root, "dist/bundle/manifest.json"), "utf8")).sha256).toBe(m.sha256);

    // A second run replaces the bundle rather than packing the old zip into the new one.
    const again = makeBundle({ root, env: { VERCEL_GIT_COMMIT_SHA: "abcdef1234", VERCEL_ENV: "preview" }, now });
    expect(again.files).toBe(3);

    writeFileSync(join(root, "dist/index.html"), `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">`);
    expect(() => makeBundle({ root, env: {}, now })).toThrow(/fonts\.googleapis\.com/);
    expect(existsSync(join(root, "dist/bundle/manifest.json"))).toBe(false);
  });
});
