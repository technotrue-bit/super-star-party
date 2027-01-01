/**
 * Reusable phone-layout checks for Playwright WebKit.
 *
 * Copy this file into another repo (Flag Pop will). It has no game-specific
 * selectors. Pair it with a probe that opens screens and names the controls.
 *
 * For each control it checks:
 *   1. the box is fully inside the layout viewport
 *   2. elementFromPoint at the center hits that control (not something on top)
 *   3. optional: a real touch tap (locator.tap), never page.click / JS click
 *
 * Typical iPhone XS context:
 *   { ...IPHONE_XS.portrait, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }
 */
export const IPHONE_XS = {
  ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.7 Mobile/15E148 Safari/604.1",
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  portrait: { width: 375, height: 812 },
  landscape: { width: 812, height: 375 },
};

export function iphoneXsContext(orientation) {
  const size = orientation === "landscape" ? IPHONE_XS.landscape : IPHONE_XS.portrait;
  return {
    viewport: size,
    userAgent: IPHONE_XS.ua,
    isMobile: IPHONE_XS.isMobile,
    hasTouch: IPHONE_XS.hasTouch,
    deviceScaleFactor: IPHONE_XS.deviceScaleFactor,
  };
}

/**
 * True when `hit` is `el` or a node inside it.
 */
export function hitIsControl(el, hit) {
  if (!el || !hit) return false;
  return el === hit || el.contains(hit);
}

/**
 * Measure one element: in-viewport, uncovered at center, box.
 * Runs in the page. `sel` is a CSS selector, or { text, within } for a
 * button whose label is unique inside `within` (CSS).
 */
export async function inspectControl(page, sel) {
  return page.evaluate((query) => {
    const byText = (root, text) => {
      const want = String(text).trim().toLowerCase();
      const nodes = root.querySelectorAll("button, [role='button'], a");
      for (const n of nodes) {
        const label = (n.getAttribute("aria-label") || n.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (label === want || label.includes(want)) return n;
      }
      return null;
    };
    let el = null;
    if (typeof query === "string") el = document.querySelector(query);
    else if (query && query.text) {
      const root = query.within ? document.querySelector(query.within) : document;
      el = root ? byText(root, query.text) : null;
    }
    if (!el) return { ok: false, reason: "missing", sel: query };
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 1;
    const inView =
      r.width >= 8 &&
      r.height >= 8 &&
      r.left >= -pad &&
      r.top >= -pad &&
      r.right <= vw + pad &&
      r.bottom <= vh + pad;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const inset = Math.min(10, Math.max(4, Math.min(r.width, r.height) * 0.2));
    const samples = [
      [cx, cy],
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
    ];
    let uncovered = true;
    let hit = null;
    for (const [x, y] of samples) {
      const at = document.elementFromPoint(x, y);
      if (!at || !(el === at || el.contains(at))) {
        uncovered = false;
        hit = at;
        break;
      }
      hit = at;
    }
    const hitLabel = hit
      ? (hit.getAttribute?.("aria-label") || hit.textContent || hit.className || hit.tagName || "")
          .toString()
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80)
      : "none";
    return {
      ok: inView && uncovered,
      inView,
      uncovered,
      reason: !inView ? "clipped" : uncovered ? "ok" : "covered",
      box: { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom },
      viewport: { w: vw, h: vh },
      hit: hitLabel,
      center: { x: cx, y: cy },
    };
  }, sel);
}

/**
 * Fail unless the control is fully on screen and the center pixel belongs to it.
 * Returns the inspect payload. Does not tap.
 */
export async function assertUncovered(page, sel, label) {
  const info = await inspectControl(page, sel);
  if (!info.ok) {
    const box = info.box
      ? `box ${info.box.x.toFixed(1)},${info.box.y.toFixed(1)} ${info.box.w.toFixed(1)}x${info.box.h.toFixed(1)} vh ${info.viewport.w}x${info.viewport.h}`
      : "no box";
    throw new Error(`${label}: ${info.reason} (${box}; hit="${info.hit ?? ""}")`);
  }
  return info;
}

/**
 * Real touch tap. Callers must use a hasTouch context. Never use page.click
 * or locator.click — those are mouse clicks and skip the iPhone path.
 */
export async function tapControl(locator, timeout = 8000) {
  await locator.tap({ timeout, trial: false, force: false });
}

/**
 * Uncovered + tappable. `locator` is the Playwright locator used for the tap;
 * `sel` is the in-page query for the hit-test (string or { text, within }).
 */
export async function assertTappable(page, locator, sel, label) {
  await locator.waitFor({ state: "visible", timeout: 15000 });
  const info = await assertUncovered(page, sel, label);
  await tapControl(locator);
  return info;
}

/**
 * Assert that `coverSel` does not sit on top of `sel` (center of sel).
 * Used when a sticky footer must not hide a grid or pack row.
 */
export async function assertNotCoveredBy(page, sel, coverSel, label) {
  const info = await page.evaluate(([target, cover]) => {
    const el = typeof target === "string" ? document.querySelector(target) : null;
    const blocker = document.querySelector(cover);
    if (!el) return { ok: false, reason: "missing-target" };
    if (!blocker) return { ok: true, reason: "no-blocker" };
    const r = el.getBoundingClientRect();
    const b = blocker.getBoundingClientRect();
    const overlap = r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const hitCovered = !!(hit && (blocker === hit || blocker.contains(hit)));
    const inView = r.top >= -1 && r.left >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1 && r.width >= 8 && r.height >= 8;
    const covered = overlap || hitCovered;
    return { ok: !covered && inView, covered, overlap, hitCovered, inView, reason: !inView ? "clipped" : covered ? "covered" : "ok" };
  }, [sel, coverSel]);
  if (!info.ok) throw new Error(`${label}: ${info.reason}`);
  return info;
}

/** Bounding boxes of two elements must not intersect (1px slop). */
export async function assertNoOverlap(page, selA, selB, label) {
  const info = await page.evaluate(([a, b]) => {
    const elA = document.querySelector(a);
    const elB = document.querySelector(b);
    if (!elA) return { ok: false, reason: "missing-a" };
    if (!elB) return { ok: true, reason: "missing-b" };
    const ra = elA.getBoundingClientRect();
    const rb = elB.getBoundingClientRect();
    const overlap = ra.left < rb.right - 1 && ra.right > rb.left + 1 && ra.top < rb.bottom - 1 && ra.bottom > rb.top + 1;
    return { ok: !overlap, overlap, reason: overlap ? "overlap" : "ok" };
  }, [selA, selB]);
  if (!info.ok) throw new Error(`${label}: ${info.reason}`);
  return info;
}
