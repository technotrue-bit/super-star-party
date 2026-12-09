/** SUPER STAR PARTY — one press per `ms`: a double tap on a menu button is one click. */
export function createDebounce(ms = 250): (nowMs: number) => boolean {
  let last = -Infinity;
  return (nowMs) => {
    if (nowMs - last < ms) return false;
    last = nowMs;
    return true;
  };
}
