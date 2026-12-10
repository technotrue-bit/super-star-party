/**
 * SUPER STAR PARTY — rumble where the device has it.
 *
 * Android Chrome: navigator.vibrate. Gamepads: vibrationActuator (Chrome and
 * Edge today). iPhones expose neither, so this does nothing there; that is
 * why every moment also has sound and picture.
 */

interface RumbleActuator {
  playEffect?(type: string, params: { duration: number; strongMagnitude: number; weakMagnitude: number }): Promise<unknown>;
}

export function deviceHaptic(ms: number, strength: number): void {
  if (typeof navigator === "undefined" || strength <= 0 || ms <= 0) return;
  const s = Math.min(1, strength);
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(Math.round(ms));
  } catch {
    /* blocked before the first gesture */
  }
  try {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    for (const pad of pads) {
      const act = (pad as unknown as { vibrationActuator?: RumbleActuator } | null)?.vibrationActuator;
      if (act?.playEffect) {
        void act
          .playEffect("dual-rumble", { duration: Math.round(ms), strongMagnitude: s, weakMagnitude: s * 0.6 })
          .catch(() => undefined);
      }
    }
  } catch {
    /* no gamepad API */
  }
}
