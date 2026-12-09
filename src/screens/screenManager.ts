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

  /** Loads the screens that arrive after the title (see main.ts). Null when everything loaded at boot. */
  private _deferredLoader: (() => Promise<unknown>) | null = null;
  private _deferredRun: Promise<unknown> | null = null;
  private _deferredSettled = false;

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
  goto(id: string): void {
    const next = this.registry.get(id);
    if (!next) {
      if (this._deferredLoader && !this._deferredSettled) {
        void this.loadDeferred().then(() => this.goto(id));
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
      bus.emit("screen:change", { from: this._current?.id ?? "none", to: id });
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
    this._deferredLoader = null;
    this._deferredRun = null;
    this._deferredSettled = false;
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
