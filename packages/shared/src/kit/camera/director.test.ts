import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { resetKitGates, setKitGates } from "../gates";
import { addTrauma, resetFeel, setFeelMode } from "../feel/feel";
import { CAM, createDirector, settleFor, smoothDampV } from "./director";

const DT = 1 / 60;

function freshDirector(onExpire = vi.fn()) {
  const d = createDirector({ onExpire });
  d.reset(new Vector3(0, 10, 0), new Vector3(0, 0, 0));
  return { d, onExpire };
}

/** One frame of a plain spring, the way the director's first layer moves. */
function springStep(settle: number): number {
  const cur = new Vector3(0, 0, 0);
  const vel = new Vector3();
  smoothDampV(cur, new Vector3(10, 0, 0), vel, settle, DT);
  return cur.x;
}

beforeEach(() => {
  resetFeel();
  resetKitGates();
});
afterEach(() => {
  resetFeel();
  resetKitGates();
});

describe("camera director", () => {
  it("springs settle without overshoot", () => {
    const cur = new Vector3();
    const vel = new Vector3();
    const target = new Vector3(5, -3, 2);
    for (let i = 0; i < 180; i++) {
      smoothDampV(cur, target, vel, CAM.settle, DT);
      expect(cur.x).toBeLessThanOrEqual(5 + 1e-9);
      expect(cur.y).toBeGreaterThanOrEqual(-3 - 1e-9);
    }
    expect(cur.distanceTo(target)).toBeLessThan(1e-3);
  });

  it("walk uses settleMove, hold uses settleHold", () => {
    const walk = freshDirector().d;
    walk.reset(new Vector3(0, 0, 0), new Vector3(0, 0, 0));
    walk.update(DT, "followWalker", new Vector3(10, 0, 0), new Vector3(10, 0, 0));
    expect(walk.follow.pos.x).toBeCloseTo(springStep(CAM.settleMove), 9);

    const hold = freshDirector().d;
    hold.reset(new Vector3(0, 0, 0), new Vector3(0, 0, 0));
    hold.request("hold", "ceremonyHold", 9);
    hold.update(DT, "ceremonyHold", new Vector3(10, 0, 0), new Vector3(10, 0, 0));
    expect(hold.follow.pos.x).toBeCloseTo(springStep(settleFor(CAM.settleHold, 10)), 9);
  });

  it("no trauma → pose equals output spring exactly", () => {
    const { d } = freshDirector();
    for (let i = 0; i < 30; i++) {
      const p = d.update(DT, "follow", new Vector3(4, 8, 2), new Vector3(4, 0, 2));
      expect(p.pos.equals(d.out.pos)).toBe(true);
      expect(p.look.equals(d.out.look)).toBe(true);
      expect(p.roll).toBe(0);
    }
  });

  it("trauma offsets after the output spring", () => {
    const a = freshDirector().d;
    const b = freshDirector().d;
    const ideal = new Vector3(4, 8, 2);
    const look = new Vector3(4, 0, 2);
    for (let i = 0; i < 10; i++) {
      a.update(DT, "follow", ideal, look);
      b.update(DT, "follow", ideal, look);
    }
    addTrauma(1);
    const pa = a.update(DT, "follow", ideal, look);
    const shaken = pa.pos.clone();
    // The spring state itself is never shaken: b (same inputs) has the same out.pos.
    b.update(DT, "follow", ideal, look);
    expect(a.out.pos.distanceTo(b.out.pos)).toBeLessThan(1e-12);
    const off = shaken.distanceTo(a.out.pos);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(Math.SQRT2 * 0.35 + 1e-9);
  });

  it("minigame mode or reduced motion never shakes", () => {
    const { d } = freshDirector();
    setFeelMode("minigame");
    addTrauma(1);
    let p = d.update(DT, "follow", new Vector3(1, 8, 1), new Vector3(1, 0, 1));
    expect(p.pos.equals(d.out.pos)).toBe(true);
    setFeelMode("board");
    addTrauma(1);
    setKitGates({ reducedMotion: true });
    p = d.update(DT, "follow", new Vector3(1, 8, 1), new Vector3(1, 0, 1));
    expect(p.pos.equals(d.out.pos)).toBe(true);
    expect(p.roll).toBe(0);
  });

  it("watchdog releases a forgotten shot once", () => {
    const { d, onExpire } = freshDirector();
    d.request("hold", "ceremonyHold", 1);
    expect(d.active()).toEqual({ owner: "hold", shot: "ceremonyHold" });
    for (let t = 0; t < 3.01; t += DT) d.update(DT, "ceremonyHold", new Vector3(), new Vector3());
    expect(d.active()).toBe(null);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledWith("hold");
  });

  it("released shot never expires", () => {
    const { d, onExpire } = freshDirector();
    d.request("aim", "aim", 1);
    d.update(DT, "aim", new Vector3(), new Vector3());
    d.release("aim");
    for (let t = 0; t < 5; t += DT) d.update(DT, "follow", new Vector3(), new Vector3());
    expect(onExpire).not.toHaveBeenCalled();
    expect(d.active()).toBe(null);
  });

  it("lead caps at leadMax and resets on a jump", () => {
    const { d } = freshDirector();
    const tok = new Vector3();
    let lead = new Vector3();
    for (let i = 0; i < 120; i++) {
      tok.x += 0.5; // 30 units/s
      lead = d.lead(tok, 0, DT).clone();
    }
    expect(lead.length()).toBeCloseTo(CAM.leadMax, 6);
    tok.x += 50; // teleport
    expect(d.lead(tok, 0, DT).length()).toBe(0);
    expect(d.lead(tok, 1, DT).length()).toBe(0); // new player
  });

  it("lead leans toward the next two spaces", () => {
    const { d } = freshDirector();
    const tok = new Vector3(2, 0, 2);
    d.lead(tok, 0, DT);
    const lead = d.lead(tok, 0, DT, new Vector3(6, 3, 2));
    expect(lead.x).toBeCloseTo(1, 9);
    expect(lead.y).toBe(0);
    expect(lead.z).toBeCloseTo(0, 9);
  });

  it("settleFor stretches long moves only", () => {
    expect(settleFor(CAM.settle, 1)).toBe(CAM.settle);
    expect(settleFor(CAM.settle, 60)).toBeCloseTo(Math.min(1.15, 0.25 + 60 * 0.016), 9);
  });
});

describe("camera director: FOV", () => {
  const P = new Vector3(0, 10, -12);
  const L = new Vector3(0, 0, 0);
  const run = (d: ReturnType<typeof createDirector>, shot: Parameters<ReturnType<typeof createDirector>["update"]>[1], frames: number) => {
    let fov = 0;
    for (let i = 0; i < frames; i++) fov = d.update(DT, shot, P, L).fov;
    return fov;
  };

  it("FOV settles to the shot's", () => {
    const { d } = freshDirector();
    expect(run(d, "follow", 240)).toBeCloseTo(CAM.fov.follow, 3);
    expect(run(d, "followWalker", 240)).toBeCloseTo(46, 3);
    expect(run(d, "aim", 240)).toBeCloseTo(43, 3);
    d.request("peek", "reveal", 30);
    expect(run(d, "reveal", 240)).toBeCloseTo(39.5, 3);
  });

  it("a request's FOV overrides the shot's", () => {
    const { d } = freshDirector();
    d.request("hold", "ceremonyHold", 30, 41.25);
    expect(run(d, "ceremonyHold", 240)).toBeCloseTo(41.25, 3);
  });

  it("no frame changes FOV by more than 1°", () => {
    const { d } = freshDirector();
    let prev = d.update(DT, "followWalker", P, L).fov;
    d.request("hold", "reveal", 30);
    for (let i = 0; i < 240; i++) {
      const f = d.update(DT, "reveal", P, L).fov;
      expect(Math.abs(f - prev)).toBeLessThanOrEqual(1);
      prev = f;
    }
  });

  it("reset snaps FOV", () => {
    const { d } = freshDirector();
    run(d, "followWalker", 240);
    d.reset(P, L, 52);
    expect(d.out.fov).toBe(52);
    d.reset(P, L);
    expect(d.out.fov).toBe(44.5);
  });
});

describe("camera director: ground height", () => {
  it("ground glides to a new height without overshoot", () => {
    const { d } = freshDirector();
    expect(d.ground(0, 0, DT)).toBe(0);
    let prev = 0;
    let y = 0;
    for (let i = 0; i < 180; i++) {
      y = d.ground(2, 0, DT);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(y).toBeLessThanOrEqual(2 + 1e-9);
      prev = y;
    }
    expect(d.ground(2, 0, DT)).toBeCloseTo(2, 3);
    // Not a cut: the first frame after the step moves only a little.
    const g = freshDirector().d;
    g.ground(0, 0, DT);
    expect(g.ground(2, 0, DT)).toBeLessThan(0.2);
  });

  it("a new player or a reset snaps the ground", () => {
    const { d } = freshDirector();
    d.ground(0, 0, DT);
    expect(d.ground(5, 1, DT)).toBe(5);
    d.reset(new Vector3(0, 10, 0), new Vector3());
    expect(d.ground(-3, 1, DT)).toBe(-3);
  });
});

describe("camera director: crane arcs", () => {
  const START = new Vector3(0, 10, 0);
  const far = (x: number, z = 0) => ({ pos: new Vector3(x, 10, z), look: new Vector3(x, 0, z) });
  /** Runs frames toward a pose; returns each frame's camera height above 10 and FOV. */
  const fly = (d: ReturnType<typeof createDirector>, shot: Parameters<ReturnType<typeof createDirector>["update"]>[1], to: { pos: Vector3; look: Vector3 }, frames: number) => {
    const ys: number[] = [];
    const fovs: number[] = [];
    for (let i = 0; i < frames; i++) {
      const p = d.update(DT, shot, to.pos, to.look);
      ys.push(p.pos.y - 10);
      fovs.push(p.fov);
    }
    return { ys, fovs };
  };
  const fresh = () => {
    const d = createDirector({ onExpire: vi.fn() });
    d.reset(START, new Vector3(0, 0, 0));
    return d;
  };

  it("a reveal across the board lifts mid-flight", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    const { ys, fovs } = fly(d, "reveal", far(40), 240);
    const peak = Math.max(...ys);
    expect(peak).toBeGreaterThan(5);
    expect(peak).toBeLessThanOrEqual(40 * CAM.crane.reveal.k + 1e-6);
    expect(ys[0]).toBeLessThan(0.5);
    for (let i = 1; i < fovs.length; i++) expect(Math.abs(fovs[i] - fovs[i - 1])).toBeLessThanOrEqual(1);
  });

  it("the lift ends at zero", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    const { ys } = fly(d, "reveal", far(40), 480);
    expect(Math.abs(ys[ys.length - 1])).toBeLessThan(1e-3);
    expect(d.update(DT, "reveal", far(40).pos, far(40).look).lift).toBe(0);
  });

  it("the pose reports the crane lift while it runs", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    let most = 0;
    for (let i = 0; i < 120; i++) most = Math.max(most, d.update(DT, "reveal", far(40).pos, far(40).look).lift);
    expect(most).toBeGreaterThan(5);
  });

  it("a moving target still ends the lift", () => {
    // A walker keeps moving, so the springs always trail it: the arc must end on time anyway.
    const d = fresh();
    d.request("peek", "reveal", 30);
    let lift = 1;
    for (let i = 0; i < 180; i++) {
      const x = 40 + i * DT * 6;
      lift = d.update(DT, "reveal", new Vector3(x, 10, 0), new Vector3(x, 0, 0)).lift;
    }
    expect(lift).toBe(0);
  });

  it("the lift never feeds the springs", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    for (let i = 0; i < 240; i++) {
      d.update(DT, "reveal", far(40).pos, far(40).look);
      expect(d.follow.pos.y).toBeCloseTo(10, 9);
    }
  });

  it("a move under a unit does not crane", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    const { ys } = fly(d, "reveal", far(0.5), 240);
    expect(Math.max(...ys.map(Math.abs))).toBeLessThan(1e-6);
  });

  it("release cranes back lower", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    fly(d, "reveal", far(40), 480);
    d.release("peek");
    const { ys } = fly(d, "follow", far(0), 480);
    const peak = Math.max(...ys);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(CAM.crane.reveal.back + 1e-6);
    expect(Math.abs(ys[ys.length - 1])).toBeLessThan(1e-3);
  });

  it("a second request mid-arc keeps the lift continuous", () => {
    const d = fresh();
    d.request("peek", "reveal", 30);
    let prev = 0;
    let switched = false;
    for (let i = 0; i < 600; i++) {
      if (prev > 3 && i < 300) {
        d.request("hold", "ceremonyHold", 30);
        switched = true;
        i = 300; // only once
      }
      const to = i >= 300 ? far(40, 30) : far(40);
      const y = d.update(DT, i >= 300 ? "ceremonyHold" : "reveal", to.pos, to.look).pos.y - 10;
      expect(Math.abs(y - prev)).toBeLessThan(0.5);
      prev = y;
    }
    expect(switched).toBe(true);
    expect(Math.abs(prev)).toBeLessThan(1e-3);
  });

  it("reduced motion: no lift", () => {
    setKitGates({ reducedMotion: true });
    const d = fresh();
    d.request("peek", "reveal", 30);
    const { ys } = fly(d, "reveal", far(40), 240);
    expect(Math.max(...ys.map(Math.abs))).toBeLessThan(1e-6);
  });
});
