/**
 * Start-up timing for TrueAIGaming's play page. When the first screen can be used, the game tells the page that framed it
 * ("tag:game-ready"), and the page turns it into one analytics event so real start times show up per game and device.
 * Only a number leaves the game: ms since this frame's page started, and whether the game's code came from the cache.
 * Opened on its own, nothing is sent.
 */
import { trackEvent } from "./analytics";

/** True when every script this page loaded came from the browser's cache (an immutable hit sends no bytes). */
export function scriptsWereCached(entries: PerformanceEntryList = performance.getEntriesByType("resource")): boolean {
  const scripts = (entries as PerformanceResourceTiming[]).filter((e) => /\.js(\?|$)/.test(e.name));
  return scripts.length > 0 && scripts.every((e) => e.transferSize < 1000);
}

let sent = false;

/**
 * The first screen is up. Tells a framing page (TrueAIGaming's play page) via reportReady, sends the same timing to
 * this game's own analytics as one "game_ready" event, and lets the deferred gtag.js start downloading.
 */
let marked = false;
export function markGameReady(game: string): void {
  if (marked) return;
  marked = true;
  const ms = Math.round(performance.now());
  const warm = scriptsWereCached();
  reportReady(game, undefined, ms);
  trackEvent("game_ready", { ms, warm, framed: window.parent !== window });
  (window as unknown as { __sspLoadGtag?: () => void }).__sspLoadGtag?.();
}

/** Tells the framing page the game is ready. Safe to call more than once: it sends once. */
export function reportReady(game: string, parent: { postMessage(message: unknown, target: string): void } | null = window.parent === window ? null : window.parent, now: number = performance.now()): boolean {
  if (sent || !parent) return false;
  sent = true;
  try {
    parent.postMessage({ type: "tag:game-ready", game, v: 1, ms: Math.round(now), warm: scriptsWereCached() }, "*");
  } catch {
    // A page that cannot hear us is not our business.
  }
  return true;
}

/** Test hook: lets a test send again. */
export function resetReadyForTest(): void {
  sent = false;
  marked = false;
}
