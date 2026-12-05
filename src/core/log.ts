/**
 * Debug log for the board runtime. Use sspLog instead of console.log in src/.
 * Prints in vite DEV and when VITE_SSP_TEST is on; silent in production builds.
 * This file is the only src/ module allowed to call console.log (see E6).
 */
export function sspLog(...args: unknown[]): void {
  const test = import.meta.env.VITE_SSP_TEST;
  if (import.meta.env.DEV || test === "1" || test === "true") {
    console.log(...args);
  }
}
