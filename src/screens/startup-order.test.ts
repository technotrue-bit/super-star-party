/**
 * Boot is one phase (booting | ready | playing) owned by screenManager.
 * A registered title must not tick before goto() advances the phase to ready.
 * 8058359^ pre-registered title as current and the main loop ticked it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { screens, type Screen } from "./screenManager";

const SCREEN_MANAGER = fileURLToPath(new URL("./screenManager.ts", import.meta.url));

function fakeScreen(id: string) {
  const calls: string[] = [];
  const screen: Screen = {
    id,
    enter: () => calls.push("enter"),
    exit: () => calls.push("exit"),
    update: () => calls.push("update"),
    render: () => calls.push("render"),
  };
  return { screen, calls };
}

function methodBody(src: string, name: string): string {
  const start = src.search(new RegExp(`\\n  ${name}\\([^\\n]*\\{`));
  if (start < 0) throw new Error(`${name}() not found`);
  const brace = src.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  throw new Error(`${name}() is unclosed`);
}

describe("start-up order", () => {
  beforeEach(() => screens.resetForTest());

  it("does not tick a registered title before boot is ready", () => {
    const title = fakeScreen("title");
    screens.register(title.screen);
    expect(screens.phase).toBe("booting");
    expect(screens.current).toBe("none");
    screens.update(1 / 60);
    screens.render();
    expect(title.calls).toEqual([]);

    screens.goto("title");
    expect(screens.phase).toBe("ready");
    expect(screens.current).toBe("title");
    screens.update(1 / 60);
    screens.render();
    expect(title.calls).toEqual(["enter", "update", "render"]);
  });

  it("register() does not make the title current (8058359^)", () => {
    const src = readFileSync(SCREEN_MANAGER, "utf8");
    const body = methodBody(src, "register");
    expect(body, "register() must only add to the registry; goto() owns current and phase").not.toMatch(/_current\s*=/);
    expect(body).not.toMatch(/_phase\s*=/);
    expect(body).not.toMatch(/id\s*===\s*["']title["']/);
  });

  it("update and render do not drive a screen while phase is booting", () => {
    const src = readFileSync(SCREEN_MANAGER, "utf8");
    for (const name of ["update", "render"] as const) {
      const body = methodBody(src, name);
      expect(body, `${name}() must refuse to tick before ready`).toMatch(/phase\s*===\s*["']booting["']/);
    }
  });
});
