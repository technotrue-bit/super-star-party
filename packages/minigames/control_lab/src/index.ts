/**
 * CONTROL LAB on the isolated runtime (engine split S3). Same rig as
 * src/minigames/control_lab (which stays for the default, in-page path):
 * reached with `?minigame=control_lab&mgIsolate=1&pad=<hold|swipe|twin|dial|draw>`
 * (default hold; `&steer=1` keeps the MOVE stick; the board forwards both
 * params to the iframe URL). It records every input call as a short string in
 * `ctx.probe.inputs` (window.__MG__.inputs in the iframe) and finishes after
 * 30 s with the ranking [0, 1, 2, 3].
 *
 *   hold:1:0.00   hold:0:0.80      press, release (seconds held)
 *   swipe:0.00:-1.00:0.50          dx, dy, power
 *   button:a:1    button:b:0       which, down
 *   dial:+  dial:-                 sign of one turn step
 *   draw:start  draw:move  draw:end
 *
 * Determinism: draws no rng; the clock is the fixed dt it is handed.
 */
import * as THREE from "three";
import type { MinigamePad } from "@ssp/shared/minigame/types";
import { box as frameBox, frameMinigame } from "@ssp/shared/minigame/framing";
import type { IsoContext, IsoMinigame } from "@ssp/mg-runtime";
import { LAB_PADS, LAB_SECONDS, manifest } from "./manifest";

interface LabTelemetry {
  /** Sum of every dial() delta this round, in radians. */
  dialSum: number;
}

function padFromUrl(): MinigamePad {
  const asked = new URLSearchParams(window.location.search).get("pad");
  return LAB_PADS.find((p) => p === asked) ?? "hold";
}

function steerFromUrl(): boolean {
  return new URLSearchParams(window.location.search).get("steer") === "1";
}

export function createControlLab(): IsoMinigame {
  let time = 0;
  let done = false;
  let ctxRef: IsoContext | null = null;
  const two = (n: number): string => n.toFixed(2);

  return {
    ...manifest,
    rules: { ...manifest.rules, touch: [...manifest.rules.touch], keys: [...manifest.rules.keys] },
    padLabels: { ...manifest.padLabels },
    pad: padFromUrl(),
    steer: steerFromUrl(),

    setup(ctx: IsoContext): void {
      ctxRef = ctx;
      const log = (line: string): void => {
        ctx.probe.inputs.push(line);
      };
      frameMinigame(ctx.camera, {
        box: frameBox([-6, 0, -4], [6, 3, 6.5]),
        dir: new THREE.Vector3(0, 6, 10),
        fov: 50,
      });
      time = 0;
      done = false;
      ctx.probe.inputs.length = 0;
      const telemetry: LabTelemetry = { dialSum: 0 };
      (window as unknown as { __CONTROL_LAB__?: LabTelemetry }).__CONTROL_LAB__ = telemetry;
      ctx.input.hold = (down, heldSec) => log(`hold:${down ? 1 : 0}:${two(heldSec)}`);
      ctx.input.swipe = (dx, dy, power) => log(`swipe:${two(dx)}:${two(dy)}:${two(power)}`);
      ctx.input.button = (which, down) => log(`button:${which}:${down ? 1 : 0}`);
      ctx.input.dial = (deltaRad) => {
        telemetry.dialSum += deltaRad;
        log(`dial:${deltaRad < 0 ? "-" : "+"}`);
      };
      ctx.input.draw = (phase) => log(`draw:${phase}`);
    },

    update(dt: number): void {
      if (done || !ctxRef) return;
      time += dt;
      if (time >= LAB_SECONDS) {
        done = true;
        ctxRef.finish([0, 1, 2, 3]);
      }
    },

    teardown(): void {
      ctxRef = null;
      delete (window as unknown as { __CONTROL_LAB__?: LabTelemetry }).__CONTROL_LAB__;
    },
  };
}
