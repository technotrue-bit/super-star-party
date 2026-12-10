import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { SpatialAudioDirector } from "./spatialAudio";

/** The smallest Web Audio stand-in the director's graph needs, counting convolvers. */
function fakeAudio(): { made: { convolvers: number; panners: number }; AC: new () => unknown } {
  const made = { convolvers: 0, panners: 0 };
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const param = (value = 0) => ({
    value,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  class FakeContext {
    sampleRate = 48000;
    currentTime = 0;
    state = "running";
    destination = node();
    listener = {};
    createGain() {
      return { ...node(), gain: param(1) };
    }
    createConvolver() {
      made.convolvers += 1;
      return { ...node(), buffer: null };
    }
    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }
    createOscillator() {
      return { ...node(), type: "sine", frequency: param(440), start: vi.fn(), stop: vi.fn(), onended: null };
    }
    createBiquadFilter() {
      return { ...node(), type: "lowpass", frequency: param(1000) };
    }
    createPanner() {
      made.panners += 1;
      return { ...node(), positionX: param(), positionY: param(), positionZ: param() };
    }
  }
  return { made, AC: FakeContext };
}

describe("spatial audio: pan, occlusion and Doppler, no room of its own", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds no convolver: W1's mix owns the one reverb", () => {
    const { made, AC } = fakeAudio();
    vi.stubGlobal("window", { AudioContext: AC });
    const dir = new SpatialAudioDirector();
    dir.setReverbZone("mall");
    const played = dir.playSpatial({ id: "dice-smash", freqHz: 520, position: new THREE.Vector3(1, 0, 1) });
    expect(played).toBe(true);
    expect(made.panners).toBe(1);
    expect(made.convolvers).toBe(0);
    // The graphics lab still reads and sets the zone (it tints the ambience bed).
    expect(dir.getReverbZone()).toBe("mall");
  });
});
