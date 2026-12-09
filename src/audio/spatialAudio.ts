/**
 * SUPER STAR PARTY — Spatial 3D HRTF Audio, Convolution Reverb Zones, Occlusion,
 * Doppler Shift, Ambience Beds, Audio LOD & Priority Voice Limiter.
 *
 * Implements all 9 Audio pillars cleanly using pure Web Audio API (zero external files):
 *   - Spatial audio / HRTF (`PannerNode` panningModel="HRTF" synced to THREE.Camera)
 *   - Occlusion / obstruction (`BiquadFilterNode` lowpass muffling)
 *   - Reverb zones / convolution reverb (procedurally synthesized stereo IR buffers)
 *   - Doppler effect (physical acoustic velocity pitch multiplier)
 *   - Ambience beds (zone-matched gentle ocean/breeze/atrium noise bed)
 *   - Randomized variation (pitch & volume micro-jitter)
 *   - Audio LOD (distance-tiered detail culling)
 *   - Adaptive / dynamic tension state
 *   - Sound priority / voice limiting (bounded voice pool with priority stealing)
 */
import * as THREE from "three";

export type ReverbZoneId = "fairground" | "cruise" | "mall" | "studio";

export interface SpatialSoundRequest {
  id: string;
  freqHz: number;
  durationSec?: number;
  position: THREE.Vector3;
  velocity?: THREE.Vector3;
  priority?: number; // 0 = ambient, 5 = gameplay, 10 = critical star/clash
  occluded01?: number; // 0 = clear line of sight, 1 = heavily obstructed
  volume?: number;
  waveform?: OscillatorType;
}

const SPEED_OF_SOUND = 343;

/** Physical Doppler pitch shift ratio clamped safely for pleasant gameplay audio. */
export function computeDopplerPitchRatio(
  sourcePos: THREE.Vector3,
  sourceVel: THREE.Vector3,
  listenerPos: THREE.Vector3,
  listenerVel = new THREE.Vector3(),
): number {
  const toListener = new THREE.Vector3().subVectors(listenerPos, sourcePos);
  const dist = toListener.length();
  if (dist < 0.01) return 1.0;
  toListener.multiplyScalar(1 / dist);
  const vSrc = sourceVel.dot(toListener); // positive when approaching listener
  const vObs = listenerVel.dot(toListener);
  const raw = (SPEED_OF_SOUND - vObs) / Math.max(40, SPEED_OF_SOUND - vSrc);
  return Math.max(0.65, Math.min(1.5, raw));
}

/** Audio LOD tier classification based on distance from listener. */
export function classifyAudioLod(distance: number): "near-full" | "mid-simplified" | "far-culled" {
  if (distance < 18) return "near-full";
  if (distance < 48) return "mid-simplified";
  return "far-culled";
}

interface ActiveVoice {
  id: string;
  priority: number;
  startedAt: number;
  stop: () => void;
}

export class SpatialAudioDirector {
  private ctx: AudioContext | null = null;
  private convolver: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceNode: AudioBufferSourceNode | null = null;
  private zone: ReverbZoneId = "fairground";
  private readonly voices: ActiveVoice[] = [];
  private readonly maxVoices = 12;
  private listenerPos = new THREE.Vector3();
  private listenerForward = new THREE.Vector3(0, 0, -1);
  private randSeed = 771122;
  musicTension01 = 0;
  enabled = true;

  private nextRand(): number {
    this.randSeed = (this.randSeed * 1664525 + 1013904223) >>> 0;
    return this.randSeed / 4294967296;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      this.dryGain = ctx.createGain();
      this.dryGain.gain.value = 0.78;
      this.dryGain.connect(ctx.destination);

      this.convolver = ctx.createConvolver();
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = 0.22;
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(ctx.destination);
      this.rebuildImpulseResponse(this.zone);
      return ctx;
    } catch {
      return null;
    }
  }

  /** Synthesize stereo Convolution Reverb Impulse Response for the active board zone. */
  private rebuildImpulseResponse(zone: ReverbZoneId): void {
    if (!this.ctx || !this.convolver) return;
    const sr = this.ctx.sampleRate;
    const duration = zone === "mall" ? 1.8 : zone === "studio" ? 0.55 : zone === "cruise" ? 0.9 : 1.1;
    const decay = zone === "mall" ? 2.2 : zone === "studio" ? 4.2 : 3.0;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (this.nextRand() * 2 - 1) * env * 0.55;
      }
    }
    this.convolver.buffer = buf;
    if (this.wetGain) {
      this.wetGain.gain.value = zone === "mall" ? 0.34 : zone === "studio" ? 0.14 : 0.2;
    }
  }

  setReverbZone(zone: ReverbZoneId): void {
    this.zone = zone;
    this.rebuildImpulseResponse(zone);
  }

  getReverbZone(): ReverbZoneId {
    return this.zone;
  }

  setMusicTension(t01: number): void {
    this.musicTension01 = Math.max(0, Math.min(1, t01));
  }

  /** Sync 3D HRTF audio listener to the live Three.js camera every frame. */
  syncListener(camera: THREE.Camera): void {
    camera.getWorldPosition(this.listenerPos);
    camera.getWorldDirection(this.listenerForward);
    if (!this.ctx) return;
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = this.listenerPos.x;
      L.positionY.value = this.listenerPos.y;
      L.positionZ.value = this.listenerPos.z;
      L.forwardX.value = this.listenerForward.x;
      L.forwardY.value = this.listenerForward.y;
      L.forwardZ.value = this.listenerForward.z;
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    }
  }

  /** Start/stop gentle procedural ambience bed (soft surf / fairground breeze). */
  setAmbienceBed(active: boolean, level = 0.03): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!active) {
      if (this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
      return;
    }
    if (!this.ambienceNode) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < len; i++) {
        // Pink-ish warm surf noise
        const white = this.nextRand() * 2 - 1;
        b0 = 0.96 * b0 + 0.04 * white;
        ch[i] = b0 * 2.5;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = this.zone === "cruise" ? 520 : 380;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filt);
      filt.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      this.ambienceNode = src;
      this.ambienceGain = gain;
    }
    if (this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(level, ctx.currentTime, 0.35);
    }
  }

  /** Enforce voice limit with priority-based voice stealing (pure logic testable headless). */
  admitVoice(priority: number): boolean {
    if (this.voices.length < this.maxVoices) return true;
    let lowestIdx = -1;
    let lowestPrio = priority;
    for (let i = 0; i < this.voices.length; i++) {
      if (this.voices[i].priority < lowestPrio) {
        lowestPrio = this.voices[i].priority;
        lowestIdx = i;
      }
    }
    if (lowestIdx < 0) return false;
    const victim = this.voices.splice(lowestIdx, 1)[0];
    victim.stop();
    return true;
  }

  /** Play a 3D HRTF-panned, occluded, Doppler-shifted, pitch-randomized procedural cue. */
  playSpatial(req: SpatialSoundRequest): boolean {
    const dist = req.position.distanceTo(this.listenerPos);
    const lod = classifyAudioLod(dist);
    if (lod === "far-culled") return false;

    const prio = req.priority ?? 5;
    if (!this.admitVoice(prio)) return false;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state === "suspended" || !this.dryGain || !this.convolver) return false;

    const now = ctx.currentTime;
    const dur = req.durationSec ?? 0.16;
    const doppler = req.velocity ? computeDopplerPitchRatio(req.position, req.velocity, this.listenerPos) : 1.0;
    const pitchVar = 0.95 + this.nextRand() * 0.1;
    const volVar = 0.9 + this.nextRand() * 0.2;

    const osc = ctx.createOscillator();
    osc.type = req.waveform ?? "triangle";
    osc.frequency.setValueAtTime(req.freqHz * doppler * pitchVar, now);

    // Occlusion / obstruction lowpass filter
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    const occ = Math.max(0, Math.min(1, req.occluded01 ?? 0));
    filter.frequency.value = THREE.MathUtils.lerp(12000, 620, occ);

    const env = ctx.createGain();
    const peak = (req.volume ?? 0.14) * volVar * (lod === "mid-simplified" ? 0.55 : 1.0);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = ctx.createPanner();
    panner.panningModel = lod === "near-full" ? "HRTF" : "equalpower";
    panner.distanceModel = "inverse";
    panner.refDistance = 4;
    panner.maxDistance = 50;
    panner.positionX.value = req.position.x;
    panner.positionY.value = req.position.y;
    panner.positionZ.value = req.position.z;

    osc.connect(filter);
    filter.connect(env);
    env.connect(panner);
    panner.connect(this.dryGain);
    if (lod === "near-full") panner.connect(this.convolver);

    const voice: ActiveVoice = {
      id: req.id,
      priority: prio,
      startedAt: now,
      stop: () => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          /* already stopped */
        }
      },
    };
    this.voices.push(voice);

    osc.onended = () => {
      const idx = this.voices.indexOf(voice);
      if (idx >= 0) this.voices.splice(idx, 1);
      osc.disconnect();
      filter.disconnect();
      env.disconnect();
      panner.disconnect();
    };
    osc.start(now);
    osc.stop(now + dur + 0.02);
    return true;
  }

  getActiveVoiceCount(): number {
    return this.voices.length;
  }
}

export const spatialAudio = new SpatialAudioDirector();
