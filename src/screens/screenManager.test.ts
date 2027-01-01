import { beforeEach, describe, expect, it, vi } from "vitest";
import { bus } from "../core/events";
import { screens, type Screen } from "./screenManager";

// The wipe is DOM animation; a test of where navigation lands covers and uncovers at once.
vi.mock("../ui/transitions", () => ({
  playWipe: (opts: { onCover: () => void; onDone: () => void }) => {
    opts.onCover();
    opts.onDone();
  },
  peekWipeKind: () => "iris",
}));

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

  it("a goto made while startMatch's screens load is not undone by its board goto", async () => {
    // __SSP__.startMatch loads every deferred screen, then goes to the board.
    // With main's per-screen chunks that load can finish long after a test's
    // next goto (CI's pad probe: goto("minigames") 700 ms later): the late
    // board goto then replaced the menu.
    const title = fakeScreen("title");
    const menu = fakeScreen("minigames");
    const board = fakeScreen("board");
    screens.register(title.screen);
    screens.register(menu.screen);
    let finishLoad: () => void = () => {};
    screens.setDeferredLoader(
      () =>
        new Promise<void>((done) => {
          finishLoad = () => {
            screens.register(board.screen);
            done();
          };
        }),
    );
    screens.goto("title");
    screens.gotoAfterLoad("board");
    screens.goto("minigames");
    finishLoad();
    await new Promise((r) => setTimeout(r, 0));
    expect(board.calls).toEqual([]);
  });

  it("startMatch during boot still reaches the board once its screens load", async () => {
    const title = fakeScreen("title");
    const board = fakeScreen("board");
    screens.register(title.screen);
    let finishLoad: () => void = () => {};
    screens.setDeferredLoader(
      () =>
        new Promise<void>((done) => {
          finishLoad = () => {
            screens.register(board.screen);
            done();
          };
        }),
    );
    screens.gotoAfterLoad("board");
    screens.bootTo("title");
    finishLoad();
    await new Promise((r) => setTimeout(r, 0));
    expect(board.calls[0]).toBe("enter");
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
  it("runs the cover warm-up for each screen entered under a wipe, not for the boot screen", () => {
    const title = fakeScreen("title");
    const select = fakeScreen("select");
    screens.register(title.screen);
    screens.register(select.screen);
    const warmed: string[] = [];
    screens.setCoverWarmup((id) => {
      warmed.push(id);
      return Promise.resolve();
    });
    screens.goto("title");
    expect(warmed).toEqual([]);
    screens.goto("select");
    expect(warmed).toEqual(["select"]);
  });

  it("reports an opaque menu page so the scene under it is not drawn", () => {
    const title = fakeScreen("title");
    const menu = fakeScreen("mode");
    menu.screen.coversCanvas = true;
    screens.register(title.screen);
    screens.register(menu.screen);
    expect(screens.coversCanvas).toBe(false);
    screens.goto("title");
    expect(screens.coversCanvas).toBe(false);
    screens.goto("mode");
    expect(screens.coversCanvas).toBe(true);
    expect(screens.currentCoversCanvas).toBe(true);
    screens.goto("title");
    expect(screens.coversCanvas).toBe(false);
  });
});

describe("a boot screen built ahead", () => {
  const boot = () => {
    screens.resetForTest();
    const did: string[] = [];
    const make = (id: string, steps = 0): Screen => ({
      id,
      enter: () => void did.push(`${id} enter`),
      exit: () => void did.push(`${id} exit`),
      update: () => undefined,
      render: () => undefined,
      ...(steps
        ? {
            *prepare() {
              for (let i = 1; i <= steps; i++) {
                did.push(`${id} ${i}`);
                yield;
              }
            },
            unprepare: () => void did.push(`${id} thrown away`),
          }
        : {}),
    });
    screens.register(make("title", 3));
    screens.register(make("board"));
    return did;
  };

  it("is built before it's entered", async () => {
    const did = boot();
    await screens.prepareBoot("title");
    screens.bootTo("title");
    expect(did).toEqual(["title 1", "title 2", "title 3", "title enter"]);
  });

  it("is finished and thrown away when another screen is entered first", () => {
    const did = boot();
    void screens.prepareBoot("title");
    screens.goto("board");
    screens.bootTo("title");
    expect(did).toEqual(["title 1", "title 2", "title 3", "title thrown away", "board enter"]);
  });
});
