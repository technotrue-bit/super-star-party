/**
 * One frame's game time. `pacedDelta` is the real frame time after pacing,
 * already clamped to settings.maxDelta; `feelStep` is the hit-stop step
 * (gameFeel.step), which clamps to 0.05 s and returns 0 while frozen.
 * The feel step runs on real time and ?speed scales its result: stepping
 * the sped-up time let the clamp swallow ?speed on any frame slower than
 * 0.05 / speed (a ?speed=4 match on a CI runner ran at speed 1).
 */
export function frameGameDt(
  pacedDelta: number,
  speed: number,
  fixedStep: boolean,
  feelStep: (dt: number) => number,
): number {
  if (fixedStep) return (1 / 60) * speed;
  return feelStep(pacedDelta) * speed;
}
