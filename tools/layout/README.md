# Phone layout probe (copy me)

Reusable WebKit / iPhone layout checks. Super Star Party uses them in
`tools/probe-iphone-layout.mjs`. Flag Pop (and anyone else) can copy
`phone-layout.mjs` and this note.

## What it guarantees

For a named control, on a real-touch WebKit iPhone context:

1. The control’s box is fully inside the viewport (not clipped).
2. `document.elementFromPoint` at the center hits that control, not a
   sticky footer or overlay.
3. A **touch tap** (`locator.tap()`), not a mouse click or `el.click()`.

## iPhone XS sizes

| | CSS pixels | DPR |
|---|---|---|
| portrait | 375×812 | 3 |
| landscape | 812×375 | 3 |

`iphoneXsContext("portrait" | "landscape")` builds the Playwright context
options (`isMobile`, `hasTouch`, iPhone UA).

## Minimal probe

```js
import { webkit } from "@playwright/test";
import { iphoneXsContext, assertTappable, assertUncovered, assertNotCoveredBy } from "./phone-layout.mjs";

const browser = await webkit.launch();
const ctx = await browser.newContext(iphoneXsContext("landscape"));
const page = await ctx.newPage();
await page.goto(url);
const settings = page.getByRole("button", { name: /^SETTINGS$/i });
await assertTappable(page, settings, { text: "SETTINGS", within: ".my-title" }, "landscape SETTINGS");
```

Do not use `page.click` or `locator.click` in the probe: those are mouse
events and will not catch iPhone tap/hit issues.
