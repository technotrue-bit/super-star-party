import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { classifyAudioLod, computeDopplerPitchRatio, SpatialAudioDirector } from "../audio/spatialAudio";
import {
  ActiveRagdollLimb,
  applyAimAssist,
  canCancelAnimation,
  computeTurnRate,
  Ease,
  FeelMotor,
  gameFeel,
  InputBuffer,
  matchLocomotionClip,
  sampleAnticipationEnvelope,
  shapeStickInput,
  solveTwoBoneIK,
  squashStretchScale,
} from "../game/gameFeel";
import {
  AuthoritativeLedger,
  applyDeltaSnapshot,
  detRound,
  encodeDeltaSnapshot,
  filterRelevantEntities,
  FixedTimestepClock,
  mergeLwwRegister,
  NetworkMetricsController,
  PredictedActor,
  RollbackEngine,
  SnapshotTimeline,
  stepDeterministicEntity,
  verifyStateInvariants,
  WorldOriginRebaser,
  type NetEntityState,
} from "../net/netcodeEngine";
import { classifyBiomeEcotope, partitionIntoMeshlets, simulateHydraulicErosion } from "../render/geometryAndNature";
import {
  BvhPathTracer,
  ClusteredLightGrid,
  computeCsmSplits,
  computeSpecularOcclusion,
  DdgiProbeGrid,
  estimatePcssPenumbra,
  physicalSunSkyIntensity,
} from "../render/lightingAndGi";
import {
  AllocationFreePool,
  HierarchicalZBuffer,
  PerformanceEngine,
  SoATransformBuffer,
  TimeSlicedScheduler,
} from "../render/performanceEngine";
import { evaluateFroxelScatter } from "../render/skyWaterWeather";
import { debounce, runOptimistic, t, throttle, updateA11y } from "../ui/accessibilityAndLocale";
import { computeReferenceDeltaE, computeVisualDiff, SpatialHeatmapTracker } from "./productionStudio";
import { rng } from "./rng";

describe("Game Feel Engine (37 Pillars)", () => {
  it("supports coyote time, jump buffering, variable jump height, apex hang & fast fall", () => {
    const motor = new FeelMotor();
    // Walk off ledge into air
    motor.step(0.016, { moveX: 1, moveZ: 0, jumpPressed: false, jumpHeld: false, fastFall: false, groundHeight: -5 });
    expect(motor.grounded).toBe(false);
    expect(motor.coyoteTimer).toBeGreaterThan(0);

    // Jump during coyote window succeeds!
    motor.step(0.016, { moveX: 1, moveZ: 0, jumpPressed: true, jumpHeld: true, fastFall: false, groundHeight: -5 });
    expect(motor.vel.y).toBeGreaterThan(8);
    const fullJumpVy = motor.vel.y;

    // Early jump release cuts upward velocity (variable jump height)
    const shortMotor = new FeelMotor();
    shortMotor.step(0.016, { moveX: 0, moveZ: 0, jumpPressed: true, jumpHeld: true, fastFall: false, groundHeight: 0 });
    shortMotor.step(0.016, { moveX: 0, moveZ: 0, jumpPressed: false, jumpHeld: false, fastFall: false, groundHeight: 0 });
    expect(shortMotor.vel.y).toBeLessThan(fullJumpVy * 0.9);

    // Fast fall accelerates downward faster than normal gravity
    const mNorm = new FeelMotor();
    const mFast = new FeelMotor();
    mNorm.grounded = false;
    mFast.grounded = false;
    mNorm.pos.y = 10;
    mFast.pos.y = 10;
    mNorm.vel.y = -3;
    mFast.vel.y = -3;
    mNorm.step(0.016, { moveX: 0, moveZ: 0, jumpPressed: false, jumpHeld: false, fastFall: false, groundHeight: 0 });
    mFast.step(0.016, { moveX: 0, moveZ: 0, jumpPressed: false, jumpHeld: false, fastFall: true, groundHeight: 0 });
    expect(mFast.vel.y).toBeLessThan(mNorm.vel.y);
  });

  it("handles corner correction, step-up offset, volume-preserving squash & 2-bone IK", () => {
    const motor = new FeelMotor();
    motor.grounded = false;
    motor.vel.y = 6;
    motor.step(0.016, {
      moveX: 0,
      moveZ: 0,
      jumpPressed: false,
      jumpHeld: true,
      fastFall: false,
      groundHeight: -4,
      ceilingHit: true,
      overhangClearOffset: new THREE.Vector2(0.15, 0),
    });
    expect(motor.cornerCorrected).toBe(true);
    expect(motor.pos.x).toBeGreaterThan(0.1);

    // Volume-preserving squash & stretch (sx * sy * sz === 1)
    const sc = squashStretchScale(1.35);
    expect(sc.x * sc.y * sc.z).toBeCloseTo(1.0, 5);

    // 2-bone analytic IK preserves upper & lower segment lengths
    const hip = new THREE.Vector3(0, 1.2, 0);
    const target = new THREE.Vector3(0.2, 0.25, 0.1);
    const ik = solveTwoBoneIK(hip, target, 0.6, 0.55, new THREE.Vector3(0, 0, 1));
    expect(ik.knee.distanceTo(hip)).toBeCloseTo(0.6, 4);
    expect(ik.foot.distanceTo(ik.knee)).toBeCloseTo(0.55, 4);
  });

  it("handles input dead-zones, aim assist, animation cancelling, buffers, ragdoll & hitstop", () => {
    expect(shapeStickInput(0.05, 0.05).magnitude).toBe(0);
    expect(shapeStickInput(0.95, 0).x).toBeGreaterThan(0.8);
    expect(computeTurnRate(0.95, 0.016)).toBeGreaterThan(0);

    const aim = applyAimAssist(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1),
      [new THREE.Vector3(0.12, 0, -1)],
    );
    expect(aim.lockedIndex).toBe(0);
    expect(aim.magnetism).toBeGreaterThan(0);

    expect(canCancelAnimation("walk", "dash", 0.1)).toBe(true);
    expect(canCancelAnimation("hit", "walk", 0.2)).toBe(false);
    expect(canCancelAnimation("hit", "walk", 0.8)).toBe(true);

    const buf = new InputBuffer();
    buf.push("jump", 0.15);
    buf.advance(0.05);
    expect(buf.consume("jump")).toBe(true);
    expect(buf.consume("jump")).toBe(false);

    const rag = new ActiveRagdollLimb();
    rag.impulse(12);
    const a1 = rag.step(0, 0.016);
    expect(Math.abs(a1)).toBeGreaterThan(0.05);

    expect(matchLocomotionClip(6, 0, true, 0).clip).toBe("run");
    expect(sampleAnticipationEnvelope(0.1).phase).toBe("anticipation");
    expect(Ease.outBack(0.7)).toBeGreaterThan(0.9);

    gameFeel.triggerFeedback("dice-hit");
    const simDt = gameFeel.step(0.016);
    expect(simDt).toBe(0); // hitstop active!
  });
});

describe("Accessibility, Localization & Responsiveness", () => {
  it("switches locales cleanly and handles debounce, throttle & optimistic rollback", async () => {
    updateA11y({ locale: "es" });
    expect(t("play")).toBe("JUGAR");
    updateA11y({ locale: "ja" });
    expect(t("play")).toBe("プレイ");
    updateA11y({ locale: "en" });
    expect(t("play")).toBe("PLAY");

    let count = 0;
    const th = throttle(() => {
      count += 1;
    }, 100);
    th();
    th();
    expect(count).toBe(1);

    const db = debounce(() => {
      count += 10;
    }, 10);
    db();
    expect(count).toBe(1);

    let rolledBack = false;
    const ok = await runOptimistic(
      0,
      () => {},
      () => Promise.reject(new Error("fail")),
      () => {
        rolledBack = true;
      },
    );
    expect(ok).toBe(false);
    expect(rolledBack).toBe(true);
  });
});

describe("Multiplayer Netcode, Determinism, Fuzzing & Golden Snapshots", () => {
  const baseEntity: NetEntityState = {
    id: "p0",
    tick: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    coins: 20,
    stars: 0,
  };

  it("reconciles prediction, interpolates, rewinds lag-comp, rolls back & compresses deltas", () => {
    const actor = new PredictedActor(baseEntity);
    actor.predict({ seq: 1, tick: 0, dx: 1, dz: 0, action: false });
    actor.predict({ seq: 2, tick: 1, dx: 1, dz: 0, action: false });
    const serverAfter1 = stepDeterministicEntity(baseEntity, { seq: 1, tick: 0, dx: 1, dz: 0, action: false });
    const rec = actor.reconcile(serverAfter1, 1);
    expect(rec.errorDist).toBeCloseTo(0, 4);

    const timeline = new SnapshotTimeline();
    timeline.push({ serverTimeMs: 100, x: 0, y: 0, z: 0, vx: 10, vz: 0 });
    timeline.push({ serverTimeMs: 200, x: 1, y: 0, z: 0, vx: 10, vz: 0 });
    expect(timeline.sample(150).x).toBeCloseTo(0.5, 4);
    expect(timeline.sample(250).extrapolated).toBe(true);
    expect(timeline.rewind(150).x).toBeCloseTo(0.5, 4);

    const rb = new RollbackEngine(baseEntity);
    rb.advance({ seq: 1, tick: 0, dx: 1, dz: 0, action: false });
    rb.advance({ seq: 2, tick: 1, dx: 1, dz: 0, action: false });
    const res = rb.rollbackAndResimulate(0, { seq: 1, tick: 0, dx: 0, dz: 1, action: false });
    expect(res?.z).toBeGreaterThan(0);

    const pkt = encodeDeltaSnapshot(baseEntity, { ...baseEntity, x: 2.34, coins: 25 });
    expect(pkt.mask).toBe(1 | 8);
    const applied = applyDeltaSnapshot(baseEntity, pkt);
    expect(applied.x).toBeCloseTo(2.34, 2);
    expect(applied.coins).toBe(25);
  });

  it("enforces cheat resistance, idempotency, epoch fencing, fairness, non-vacuous invariants & origin rebasing", () => {
    const ledger = new AuthoritativeLedger();
    // Speed hack rejected
    const cheat = ledger.commitAtomic(baseEntity, {
      commandId: "c-hack",
      epoch: 1,
      playerId: "p0",
      coinDelta: 0,
      starDelta: 0,
      dx: 10,
      dz: 0,
    });
    expect(cheat.applied).toBe(false);
    expect(cheat.reason).toBe("speed-hack-rejected");

    // Valid commit applied once; replay is idempotent
    const ok = ledger.commitAtomic(baseEntity, {
      commandId: "c-1",
      epoch: 2,
      playerId: "p0",
      coinDelta: 5,
      starDelta: 1,
      dx: 0.4,
      dz: 0,
    });
    expect(ok.applied).toBe(true);
    expect(ok.state.coins).toBe(25);
    expect(ok.state.stars).toBe(1);
    const dup = ledger.commitAtomic(ok.state, {
      commandId: "c-1",
      epoch: 2,
      playerId: "p0",
      coinDelta: 5,
      starDelta: 1,
      dx: 0.4,
      dz: 0,
    });
    expect(dup.applied).toBe(false);
    expect(dup.reason).toBe("idempotent-duplicate");

    // Stale epoch rejected
    const stale = ledger.commitAtomic(ok.state, {
      commandId: "c-stale",
      epoch: 1,
      playerId: "p0",
      coinDelta: 1,
      starDelta: 0,
      dx: 0,
      dz: 0,
    });
    expect(stale.reason).toBe("stale-epoch");

    // Starvation-free scheduler visits every player in 4 picks
    const visited = new Set<string>();
    const ids = ["p0", "p1", "p2", "p3"];
    for (let i = 0; i < 4; i++) visited.add(ledger.pickNextFairPlayer(ids));
    expect(visited.size).toBe(4);

    // Non-vacuous invariant check catches empty array
    expect(verifyStateInvariants([]).nonVacuous).toBe(false);
    expect(verifyStateInvariants([ok.state]).valid).toBe(true);

    // LWW eventual consistency + Interest management + NTP clock + Bandwidth + Rebaser
    const merged = mergeLwwRegister({ value: "A", timestamp: 10, nodeId: "n1" }, { value: "B", timestamp: 20, nodeId: "n2" });
    expect(merged.value).toBe("B");
    expect(filterRelevantEntities(0, 0, [baseEntity, { ...baseEntity, id: "far", x: 999 }], 50).length).toBe(1);

    const net = new NetworkMetricsController(2048);
    net.recordClockSync(100, 130, 132, 162);
    expect(net.rttMs).toBe(60);
    net.recordPacketJitter(12);
    expect(net.playoutDelayMs).toBeGreaterThanOrEqual(25);
    expect(net.tryConsumeBandwidth(1000, 0)).toBe(true);

    const rebaser = new WorldOriginRebaser(1000);
    expect(rebaser.rebaseIfNeeded(1200, 0, 0).rebased).toBe(true);
    expect(rebaser.originX).toBe(1200);
  });

  it("passes 200-step property-based fuzzing & golden deterministic snapshot regression gate", () => {
    const ledger = new AuthoritativeLedger();
    let cur = { ...baseEntity };
    let seed = 424242;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 200; i++) {
      const dx = (rnd() - 0.5) * 4;
      const dz = (rnd() - 0.5) * 4;
      const coinDelta = Math.floor((rnd() - 0.5) * 300);
      const starDelta = Math.floor((rnd() - 0.5) * 8);
      const r = ledger.commitAtomic(cur, {
        commandId: `fuzz-${i}`,
        epoch: i + 1,
        playerId: "p0",
        coinDelta,
        starDelta,
        dx,
        dz,
      });
      cur = r.state;
      // Property invariant must ALWAYS hold after every arbitrary fuzzed input
      expect(verifyStateInvariants([cur]).valid).toBe(true);
    }

    // Golden snapshot determinism check over fixed 60 Hz clock + spiral-of-death clamp
    const capClock = new FixedTimestepClock();
    capClock.step(0.5, () => {}, 5);
    expect(capClock.totalTicks).toBe(5); // capped against spiral-of-death / livelock

    const clock = new FixedTimestepClock();
    let goldenState = { ...baseEntity };
    const advance = () => {
      goldenState = stepDeterministicEntity(goldenState, {
        seq: goldenState.tick,
        tick: goldenState.tick,
        dx: 0.8,
        dz: 0.6,
        action: false,
      });
    };
    clock.step(0.051, advance);
    clock.step(0.051, advance);
    expect(clock.totalTicks).toBe(6);
    expect(goldenState.x).toBe(detRound(0.72));
    expect(goldenState.z).toBe(detRound(0.54));
  });
});

describe("Performance, Lighting/GI/BVH, Sky/Nature, Spatial Audio & Production QA", () => {
  it("verifies Performance Engine (SoA culling, HZB occlusion, Time-slicing, p99, DRS)", () => {
    const pool = new AllocationFreePool(2, () => new THREE.Vector3());
    const a = pool.acquire();
    const b = pool.acquire();
    expect(a).not.toBe(b);
    pool.resetFrame();

    const soa = new SoATransformBuffer(2);
    soa.posX[0] = 0;
    soa.posY[0] = 0;
    soa.posZ[0] = -5;
    soa.radius[0] = 1;
    soa.posX[1] = 0;
    soa.posY[1] = 0;
    soa.posZ[1] = 50; // behind camera
    soa.radius[1] = 1;
    const cam = new THREE.PerspectiveCamera(50, 1.6, 0.5, 100);
    cam.position.set(0, 0, 0);
    cam.lookAt(0, 0, -1);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    const visibleCount = soa.buildIndirectDrawList(cam.position, frustum);
    expect(visibleCount).toBe(1);
    expect(soa.visibleMask[0]).toBe(1);
    expect(soa.visibleMask[1]).toBe(0);

    const hzb = new HierarchicalZBuffer(16, 16);
    hzb.clear();
    hzb.rasterizeOccluder(0, 0, 1, 1, 0.25);
    hzb.buildHierarchy();
    expect(hzb.isOccluded(0.5, 0.5, 0.6)).toBe(true);
    expect(hzb.isOccluded(0.5, 0.5, 0.1)).toBe(false);

    const sched = new TimeSlicedScheduler();
    let ran = 0;
    sched.enqueue(() => {
      ran += 1;
      return true;
    });
    sched.runBudget(5);
    expect(ran).toBe(1);

    const perf = new PerformanceEngine();
    for (let i = 0; i < 15; i++) {
      perf.beginFrame();
      perf.endFrame(null, 0.016);
    }
    const snap = perf.getSnapshot();
    expect(snap.fps).toBeGreaterThanOrEqual(55);
    expect(snap.p99Ms).toBeLessThan(20);
  });

  it("verifies Lighting, DDGI, Clustered Lights, BVH Path Tracer, Sky, Erosion & Meshlets", () => {
    const sun = physicalSunSkyIntensity(45);
    expect(sun.sunIntensity).toBeGreaterThan(0.5);
    expect(computeCsmSplits(0.5, 120, 3)).toHaveLength(3);
    expect(estimatePcssPenumbra(10, 2)).toBeGreaterThan(0.5);
    expect(computeSpecularOcclusion(0.6, 0.5, 0.2)).toBeLessThanOrEqual(1);

    const grid = new ClusteredLightGrid(4, 2, 4);
    const links = grid.assign([{ x: 0, y: 0, z: -20, radius: 15, color: [1, 1, 1], intensity: 2 }]);
    expect(links).toBeGreaterThan(0);

    const ddgi = new DdgiProbeGrid(2, 2, 2);
    ddgi.bakeBounce(new THREE.Color("#88ccff"), new THREE.Color("#553322"), new THREE.Color("#fff5dc"));
    expect(ddgi.sampleIrradiance(new THREE.Vector3(0, 0, 0)).r).toBeGreaterThan(0);

    const pt = new BvhPathTracer();
    const hit = pt.traceRay(0, 0.4, 4, 0, 0, -1);
    expect(hit.idx).toBeGreaterThanOrEqual(0);
    const fakeCanvas = { width: 16, height: 10, getContext: () => null } as unknown as HTMLCanvasElement;
    const renderRes = pt.renderToCanvas(fakeCanvas, 2);
    expect(renderRes.raysCast).toBeGreaterThan(300);
    expect(renderRes.avgLuminance).toBeGreaterThan(0.05);

    expect(evaluateFroxelScatter(0, 20, 0.5)).toBeGreaterThan(0);
    const heights = simulateHydraulicErosion(17, 40);
    expect(heights.length).toBe(17 * 17);
    expect(classifyBiomeEcotope(0.5, 0.1, 0.3)).toBe("meadow");

    const box = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
    const meshlets = partitionIntoMeshlets(box, 32);
    expect(meshlets.length).toBeGreaterThan(1);
    box.dispose();
  });

  it("verifies Spatial Audio Doppler/LOD/Voice Priority, Production Diff/Delta-E/Heatmap & Zero RNG Draws", () => {
    const approaching = computeDopplerPitchRatio(
      new THREE.Vector3(0, 0, -10),
      new THREE.Vector3(0, 0, 25),
      new THREE.Vector3(0, 0, 0),
    );
    expect(approaching).toBeGreaterThan(1.05);
    expect(classifyAudioLod(10)).toBe("near-full");
    expect(classifyAudioLod(60)).toBe("far-culled");

    const dir = new SpatialAudioDirector();
    expect(dir.admitVoice(5)).toBe(true);

    expect(computeReferenceDeltaE([1, 1, 1], [1, 1, 1])).toBe(0);
    const imgA = new Uint8ClampedArray([100, 120, 140, 255, 50, 60, 70, 255]);
    const imgB = new Uint8ClampedArray([100, 120, 140, 255, 52, 60, 70, 255]);
    expect(computeVisualDiff(imgA, imgB).passed).toBe(true);

    const hm = new SpatialHeatmapTracker(8);
    hm.recordWorldPos(0, 0);
    expect(hm.totalSamples).toBe(1);

    // Zero-draw isolation check on core gameplay RNG
    rng.reset(777);
    const before = rng.draws;
    simulateHydraulicErosion(9, 10);
    new BvhPathTracer().traceRay(0, 0, 3, 0, 0, -1);
    expect(rng.draws).toBe(before);
  });
});
