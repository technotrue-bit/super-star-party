/**
 * Tuning numbers the shared kernel needs. The board's `settings` reads these
 * back (src/config/settings.ts), so there is one source of truth and the
 * shared code never imports board config.
 */

/** Seconds per board-tile hop. Character hop animation and the board walk both use it. */
export const HOP_DURATION = 0.34;
