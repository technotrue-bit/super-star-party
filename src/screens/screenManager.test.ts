import { beforeEach, describe, expect, it } from "vitest";
import { bus } from "../core/events";
import { screens, type Screen } from "./screenManager";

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

describe("screen manager", () => {
  beforeEach(() => screens.resetForTest());

  it("drives no screen until the boot goto has entered one", () => {
    // The title is pre-registered as current while the other screen chunks
    // load. Ticking it then moved the shared camera's near plane out to its
    // far orbit, and Pick a Hero later drew nothing (a blank hero preview).
    const title = fakeScreen("title");
    const select = fakeScreen("select");
    screens.register(title.screen);
    screens.update(1 / 60);
    screens.render();
    expect(title.calls).toEqual([]);
    expect(screens.phase).toBe("booting");

    screens.register(select.screen);
    screens.goto("select");
    expect(screens.phase).toBe("ready");
    screens.update(1 / 60);
    screens.render();
    expect(title.calls).toEqual([]);
    expect(select.calls).toEqual(["enter", "update", "render"]);
  });

  it("goes to a screen that is still loading, once it has registered", async () => {
    const title = fakeScreen("title");
    const later = fakeScreen("later");
    screens.register(title.screen);
    screens.setDeferredLoader(() => {
      screens.register(later.screen);
      return Promise.resolve();
    });
    screens.goto("later");
    expect(later.calls).toEqual([]);
    await screens.loadDeferred();
    await Promise.resolve();
    expect(later.calls).toEqual(["enter"]);
  });

  it("a goto made while the boot screen loads is not dropped by the boot render", async () => {
    // A test or deep link can navigate before the title chunk has arrived
    // (CI's pad probe: __SSP__.goto("minigames") right after __SSP__ exists).
    // The boot render must not supersede it as a newer navigation.
    const title = fakeScreen("title");
    const menu = fakeScreen("minigames");
    let releaseMenu: () => void = () => {};
    screens.registerLazy("title", () => {
      screens.register(title.screen);
      return Promise.resolve();
    });
    screens.registerLazy(
      "minigames",
      () =>
        new Promise<void>((done) => {
          releaseMenu = () => {
            screens.register(menu.screen);
            done();
          };
        }),
    );
    screens.goto("minigames"); // waits on the menu chunk
    await screens.prefetch("title");
    screens.bootTo("title"); // the title chunk arrived first
    releaseMenu();
    await new Promise((r) => setTimeout(r, 0));
    expect(screens.current).toBe("minigames");
    expect(menu.calls[0]).toBe("enter");
  });

  it("enters the boot screen after all if the goto it waited on never loads", async () => {
    const title = fakeScreen("title");
    screens.registerLazy("title", () => {
      screens.register(title.screen);
      return Promise.resolve();
    });
    screens.registerLazy("broken", () => Promise.reject(new Error("chunk 404")));
    const warn = console.warn;
    console.warn = () => {};
    try {
      screens.goto("broken");
      await screens.prefetch("title");
      screens.bootTo("title");
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      console.warn = warn;
    }
    expect(screens.current).toBe("title");
    expect(title.calls[0]).toBe("enter");
  });

  it("emits from: 'none' on the initial boot screen:change event", () => {
    const title = fakeScreen("title");
    screens.register(title.screen);
    const events: Array<{ from: string; to: string }> = [];
    const off = bus.on("screen:change", (e) => events.push(e));
    try {
      screens.goto("title");
      expect(events).toEqual([{ from: "none", to: "title" }]);
    } finally {
      off();
    }
  });

  it("ignores stale lazy goto completions superseded by a newer navigation", async () => {
    const slow = fakeScreen("slow");
    const fast = fakeScreen("fast");
    let resolveSlow!: () => void;
    const slowPromise = new Promise<void>((resolve) => {
      resolveSlow = () => {
        screens.register(slow.screen);
        resolve();
      };
    });

    screens.registerLazy("slow", () => slowPromise);
    screens.register(fast.screen);

    screens.goto("slow");
    screens.goto("fast");
    expect(screens.current).toBe("fast");
    expect(fast.calls).toEqual(["enter"]);

    resolveSlow();
    await slowPromise;
    await Promise.resolve();
    await Promise.resolve();

    expect(screens.current).toBe("fast");
    expect(slow.calls).toEqual([]);
  });
});
