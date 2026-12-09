/**
 * SUPER STAR PARTY — screen state machine. Screens register here; the main
 * loop drives the active one. Wave agents add screens; never remove the
 * registry itself.
 */
import { bus } from "../core/events";
import { playWipe, peekWipeKind, type WipeKind } from "../ui/transitions";

export type BootPhase = "booting" | "ready" | "playing";

export interface Screen {
  id: string;
  enter(): void;
  exit(): void;
  update(dt: number): void;
  render(): void;
}

class ScreenManager {
  private registry = new Map<string, Screen>();
  private _current: Screen | null = null;
  private _phase: BootPhase = "booting";

  /** True while a wipe is in progress (covering/uncovering). */
  private _wiping = false;

  /** Deferred goto target — set if goto() is called mid-wipe (last wins). */
  private _pendingGoto: string | null = null;

  /** Monotonic navigation counter so stale async lazy loads never hijack a newer goto(). */
  private _navToken = 0;

  /** The screen a goto() is waiting on (its chunk is still loading), or null. */
  private _awaiting: string | null = null;
  /** The boot screen, held while a goto() made during boot waits on its chunk. */
  private _bootFallback: string | null = null;

  /** Loads the screens that arrive after the title (see main.ts). Null when everything loaded at boot. */
  private _deferredLoader: (() => Promise<unknown>) | null = null;
  private _deferredRun: Promise<unknown> | null = null;
  private _deferredSettled = false;

  /** Per-screen on-demand lazy loaders keyed by screen id. */
  private _lazyLoaders = new Map<string, () => Promise<unknown>>();
  private _lazyInFlight = new Map<string, Promise<unknown>>();

  /** Register an on-demand loader for a single screen id (avoids loading all 15 screens at boot). */
  registerLazy(id: string, loader: () => Promise<unknown>): void {
    this._lazyLoaders.set(id, loader);
  }

  /** Preload a single lazy screen id quietly without navigating. */
  prefetch(id: string): Promise<unknown> {
    if (this.registry.has(id)) return Promise.resolve();
    const existing = this._lazyInFlight.get(id);
    if (existing) return existing;
    const loader = this._lazyLoaders.get(id);
    if (!loader) return Promise.resolve();
    const run = loader()
      .catch((err) => {
        console.warn(`[screens] failed to load "${id}"`, err);
      })
      .finally(() => {
        this._lazyInFlight.delete(id);
      });
    this._lazyInFlight.set(id, run);
    return run;
  }

  /**
   * The title shows first and the other screens load behind it. Hand the loader
   * here so a goto() to a screen that has not arrived yet starts the load (once)
   * and waits for it, instead of failing.
   */
  setDeferredLoader(load: () => Promise<unknown>): void {
    this._deferredLoader = load;
  }

  /** Starts loading the deferred screens (once) and resolves when they are all registered. */
  loadDeferred(): Promise<unknown> {
    if (!this._deferredRun) {
      this._deferredRun = (this._deferredLoader ? this._deferredLoader() : Promise.resolve()).finally(() => {
        this._deferredSettled = true;
      });
    }
    return this._deferredRun;
  }

  register(screen: Screen): void {
    this.registry.set(screen.id, screen);
  }

  /**
   * Load every deferred screen, then go to `id` (the debug startMatch hook) —
   * unless a newer goto() came first. Loading all fifteen screen chunks can
   * finish long after a test's next goto; the late jump must not undo it.
   * During boot it waits like any goto(): the boot render steps aside.
   */
  gotoAfterLoad(id: string): void {
    const token = ++this._navToken;
    this._awaiting = id;
    void this.loadDeferred().then(() => {
      if (this._navToken === token) this._settleAwait(id);
    });
  }

  /**
   * Transition to another screen with an MP7-style full-screen wipe.
   *
   * On the FIRST call (boot render from main.ts) the wipe is skipped so the
   * player never stares at a candy curtain before the title even paints.
   * Subsequent calls play a wipe: the old screen is covered, the swap happens
   * at full cover, then the wipe uncovers.
   *
   * Re-entrancy: if goto() is called while a wipe is in flight, the new target
   * is stored and replayed once the current wipe finishes. Last-wins.
   */
  /**
   * The boot render: enter `id` unless something already took the first render.
   */
  bootTo(id: string): void {
    if (this._phase !== "booting") return;
    // A goto() made during boot (a test hook, a deep link) is waiting on its
    // chunk: the boot render must not supersede it as a newer navigation.
    // Keep the boot screen as the fallback should that load fail.
    if (this._awaiting !== null) {
      this._bootFallback = id;
      return;
    }
    this.goto(id);
  }

  /** A waiting goto() finished loading: enter it, or the boot screen if it never registered. */
  private _settleAwait(id: string): void {
    this._awaiting = null;
    if (this.registry.has(id)) this.goto(id);
    else if (this._phase === "booting" && this._bootFallback) this.goto(this._bootFallback);
    else console.warn(`[screens] unknown screen "${id}"`);
  }

  goto(id: string): void {
    const token = ++this._navToken;
    this._awaiting = null;
    const next = this.registry.get(id);
    if (!next) {
      if (this._lazyLoaders.has(id)) {
        this._awaiting = id;
        void this.prefetch(id).then(() => {
          if (this._navToken === token) this._settleAwait(id);
        });
        return;
      }
      if (this._deferredLoader && !this._deferredSettled) {
        this._awaiting = id;
        void this.loadDeferred().then(() => {
          if (this._navToken === token) this._settleAwait(id);
        });
        return;
      }
      console.warn(`[screens] unknown screen "${id}"`);
      return;
    }
    if (this._current === next && this._phase !== "booting") return;

    // Boot render: skip the wipe, just enter immediately.
    if (this._phase === "booting") {
      this._current = next;
      next.enter();
      this._phase = "ready";
      bus.emit("screen:change", { from: "none", to: id });
      return;
    }
    this._phase = "playing";

    // Re-entrancy guard: a goto during a wipe supersedes any earlier pending
    // target but lets the in-flight wipe finish first.
    if (this._wiping) {
      this._pendingGoto = id;
      return;
    }

    this._wiping = true;
    const self = this;
    const fromId = this._current?.id ?? "none";

    // Capture the outgoing + incoming screens so the wipe closure doesn't
    // race with any later synchronous state change.
    const outgoing = this._current;
    const incoming = next;

    playWipe({
      onCover() {
        if (outgoing) outgoing.exit();
        self._current = incoming;
        incoming.enter();
        bus.emit("screen:change", { from: fromId, to: id });
      },
      onDone() {
        self._wiping = false;
        if (self._pendingGoto) {
          const deferred = self._pendingGoto;
          self._pendingGoto = null;
          self.goto(deferred);
        }
      },
    });
  }

  /**
   * The screen on show. "none" until the first goto() has entered one.
   */
  get current(): string {
    return this._phase === "booting" ? "none" : (this._current?.id ?? "none");
  }

  get phase(): BootPhase {
    return this._phase;
  }

  /** The wipe kind that the next goto will use (QA/preview aid). */
  get nextWipe(): WipeKind {
    return peekWipeKind();
  }

  /** True while a wipe is actively covering/uncovering. */
  get isWiping(): boolean {
    return this._wiping;
  }

  /** Test hook: empty the registry and boot/deferred state. */
  resetForTest(): void {
    this.registry.clear();
    this._current = null;
    this._phase = "booting";
    this._wiping = false;
    this._pendingGoto = null;
    this._navToken = 0;
    this._awaiting = null;
    this._bootFallback = null;
    this._deferredLoader = null;
    this._deferredRun = null;
    this._deferredSettled = false;
    this._lazyLoaders.clear();
    this._lazyInFlight.clear();
  }

  update(dt: number): void {
    if (this._phase === "booting") return;
    this._current?.update(dt);
  }

  render(): void {
    if (this._phase === "booting") return;
    this._current?.render();
  }

  /** Screens that exist (debug/QA aid). */
  available(): string[] {
    return [...this.registry.keys()];
  }
}

export const screens = new ScreenManager();
