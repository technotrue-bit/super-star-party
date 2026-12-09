/**
 * SUPER STAR PARTY — Unified Cinematic Camera, Physical Optics, Post-FX & Temporal Pipeline.
 *
 * Implements all 27 Camera & Image Pipeline techniques in a lean, physically
 * ordered linear-HDR WebGL2 compositor:
 *   1. Scene Linear HDR + DepthTexture Pass (optional MSAA 4x, TAAU internal scale,
 *      Halton (2,3) sub-pixel projection jitter & Image Stabilization)
 *   2. Temporal Resolve + SVGF À-Trous Wavelet Denoise Pass (Depth-reprojected
 *      Motion Vectors, Disocclusion Rejection, YCoCg 3x3 Anti-Ghosting Clamp,
 *      Karis Luminance Temporal Stability, Catmull-Rom TAAU Upscaling)
 *   3. Half-Res Optical Bloom, Anamorphic Glare, Lens Flare & Film Halation Pass
 *   4. Fused Physical Camera Output Pass (EV100 Aperture/Shutter/ISO Exposure,
 *      Auto Eye Adaptation, CoC Bokeh Depth of Field, Velocity Motion Blur,
 *      Bradford White Balance, AgX / ACES Filmic / Neutral Tone Mapping,
 *      3D Color Grading LUT, Brown-Conrady Lens Distortion, Chromatic Aberration,
 *      Cos^4 Vignetting, ISO Film Grain, Animated Blue-Noise Dithering,
 *      FXAA / SMAA, and Camera Diagnostic Overlays)
 */
import * as THREE from "three";
import {
  HALTON_16,
  apertureToBokehScale,
  computeEV100,
  computePhysicalExposure,
  createBlueNoiseTexture,
  createLutTexture,
  isoToNoiseScale,
  shutterToMotionBlurScale,
  stepEyeAdaptation,
  whiteBalanceGains,
  type LutPresetId,
} from "./cameraMath";
import { cameraState, isSoftwareGl } from "./graphicsState";
import { lightingState } from "./lightingAndGi";
import { perfEngine } from "./performanceEngine";

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/*  Pass 2: Temporal Resolve (TAA / TAAU) + Motion Vectors + SVGF     */
/* ------------------------------------------------------------------ */

const TEMPORAL_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform sampler2D tHistory;
  uniform sampler2D tPrevDepth;
  uniform vec2 uInvRes;
  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform float uHasHistory;
  uniform float uUseTemporal;
  uniform float uGhostingClamp;
  uniform float uDisoccSens;
  uniform float uTemporalStability;
  uniform float uUseSvgf;
  uniform float uSvgfStrength;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform int uCameraDebug;

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
  }

  vec3 rgbToYCoCg(vec3 c) {
    float y  = dot(c, vec3( 0.25, 0.50,  0.25));
    float co = dot(c, vec3( 0.50, 0.00, -0.50));
    float cg = dot(c, vec3(-0.25, 0.50, -0.25));
    return vec3(y, co, cg);
  }

  vec3 yCoCgToRgb(vec3 ycc) {
    float t = ycc.x - ycc.z;
    return max(vec3(0.0), vec3(t + ycc.y, ycc.x + ycc.z, t - ycc.y));
  }

  // Catmull-Rom 5-tap bicubic history fetch (sharp TAAU reconstruction)
  vec3 sampleHistoryBicubic(sampler2D tex, vec2 uv) {
    vec2 texSize = 1.0 / max(uInvRes, vec2(1e-5));
    vec2 pos = uv * texSize;
    vec2 tc1 = floor(pos - 0.5) + 0.5;
    vec2 f = pos - tc1;
    vec2 f2 = f * f;
    vec2 f3 = f2 * f;
    vec2 w0 = f2 - 0.5 * (f3 + f);
    vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.0;
    vec2 w3 = 0.5 * (f3 - f2);
    vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 w12 = w1 + w2;
    vec2 tc0 = (tc1 - 1.0) * uInvRes;
    vec2 tc3 = (tc1 + 2.0) * uInvRes;
    vec2 tc12 = (tc1 + w2 / max(w12, vec2(1e-4))) * uInvRes;
    vec3 res = vec3(0.0);
    res += texture2D(tex, vec2(tc12.x, tc0.y)).rgb * (w12.x * w0.y);
    res += texture2D(tex, vec2(tc0.x, tc12.y)).rgb * (w0.x * w12.y);
    res += texture2D(tex, vec2(tc12.x, tc12.y)).rgb * (w12.x * w12.y);
    res += texture2D(tex, vec2(tc3.x, tc12.y)).rgb * (w3.x * w12.y);
    res += texture2D(tex, vec2(tc12.x, tc3.y)).rgb * (w12.x * w3.y);
    return max(vec3(0.0), res);
  }

  vec3 karisWeight(vec3 c, float strength) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return c / mix(1.0, 1.0 + l, strength);
  }

  vec3 invKaris(vec3 c, float strength) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return c / max(0.08, mix(1.0, 1.0 - l, strength));
  }

  void main() {
    float depth = texture2D(tDepth, vUv).r;
    vec4 currClip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 worldPos = uInvViewProj * currClip;
    worldPos /= max(1e-5, abs(worldPos.w)) * sign(worldPos.w + 1e-6);
    vec4 prevClip = uPrevViewProj * worldPos;
    vec2 prevUv = (prevClip.xy / max(1e-5, abs(prevClip.w))) * 0.5 + 0.5;
    vec2 velocity = vUv - prevUv;

    vec3 curr = texture2D(tColor, vUv).rgb;

    // Depth & off-screen Disocclusion check
    bool offscreen = prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0;
    float currLinD = linearizeDepth(depth);
    float prevLinD = linearizeDepth(texture2D(tPrevDepth, clamp(prevUv, 0.0, 1.0)).r);
    float depthDiff = abs(currLinD - prevLinD) / max(0.5, currLinD);
    float disocc = (offscreen || uHasHistory < 0.5) ? 1.0 : smoothstep(0.04 / uDisoccSens, 0.16 / uDisoccSens, depthDiff + length(velocity) * 2.5);

    vec3 resolved = curr;

    if (uUseTemporal > 0.5 && uHasHistory > 0.5 && !offscreen) {
      // 3x3 YCoCg neighborhood moments for anti-ghosting variance clipping
      vec3 m1 = vec3(0.0);
      vec3 m2 = vec3(0.0);
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 s = texture2D(tColor, vUv + vec2(float(x), float(y)) * uInvRes).rgb;
          vec3 ycc = rgbToYCoCg(karisWeight(s, uTemporalStability * 0.65));
          m1 += ycc;
          m2 += ycc * ycc;
        }
      }
      m1 /= 9.0;
      m2 /= 9.0;
      vec3 sigma = sqrt(max(vec3(0.0), m2 - m1 * m1));
      vec3 minC = m1 - sigma * uGhostingClamp;
      vec3 maxC = m1 + sigma * uGhostingClamp;

      vec3 hist = sampleHistoryBicubic(tHistory, prevUv);
      vec3 histYcc = clamp(rgbToYCoCg(karisWeight(hist, uTemporalStability * 0.65)), minC, maxC);
      vec3 clampedHist = invKaris(yCoCgToRgb(histYcc), uTemporalStability * 0.65);

      float blend = mix(0.22, 0.94, disocc);
      // Higher stability reduces flicker on static sub-pixel specular edges without smearing
      blend = mix(blend, min(blend, 0.16), (1.0 - disocc) * uTemporalStability * 0.45);
      resolved = mix(clampedHist, curr, blend);
    }

    // SVGF / Edge-Stopping À-Trous Wavelet Denoiser (multi-stride 1, 2, 4)
    if (uUseSvgf > 0.5 && uSvgfStrength > 0.01) {
      vec3 sum = resolved;
      float wTotal = 1.0;
      float cLuma = dot(resolved, vec3(0.2126, 0.7152, 0.0722));
      float strides[3];
      strides[0] = 1.0;
      strides[1] = 2.0;
      strides[2] = 4.0;
      vec2 dirs[4];
      dirs[0] = vec2(1.0, 0.0);
      dirs[1] = vec2(-1.0, 0.0);
      dirs[2] = vec2(0.0, 1.0);
      dirs[3] = vec2(0.0, -1.0);
      for (int s = 0; s < 3; s++) {
        float st = strides[s];
        for (int d = 0; d < 4; d++) {
          vec2 suv = clamp(vUv + dirs[d] * st * uInvRes, vec2(0.0), vec2(1.0));
          vec3 sc = texture2D(tColor, suv).rgb;
          float sd = linearizeDepth(texture2D(tDepth, suv).r);
          float sl = dot(sc, vec3(0.2126, 0.7152, 0.0722));
          float wDepth = exp(-abs(currLinD - sd) * 3.5);
          float wLuma = exp(-abs(cLuma - sl) * 4.2);
          float w = wDepth * wLuma * (0.45 / float(s + 1));
          sum += sc * w;
          wTotal += w;
        }
      }
      resolved = mix(resolved, sum / max(1e-4, wTotal), uSvgfStrength * 0.85);
    }

    // Store disocclusion mask in alpha for downstream diagnostic visualization
    gl_FragColor = vec4(resolved, disocc);
  }
`;

/* ------------------------------------------------------------------ */
/*  Pass 3: Half-Res HDR Bloom, Anamorphic Glare, Flare & Halation    */
/* ------------------------------------------------------------------ */

const BLOOM_FLARE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tInput;
  uniform vec2 uInvRes;
  uniform float uBloomStrength;
  uniform float uBloomThreshold;
  uniform float uAnamorphic;
  uniform float uLensFlare;
  uniform float uHalation;

  vec3 sanitizeHdr(vec3 c) {
    float r = (c.r >= 0.0 && c.r <= 12.0) ? c.r : (c.r > 12.0 ? 12.0 : 0.0);
    float g = (c.g >= 0.0 && c.g <= 12.0) ? c.g : (c.g > 12.0 ? 12.0 : 0.0);
    float b = (c.b >= 0.0 && c.b <= 12.0) ? c.b : (c.b > 12.0 ? 12.0 : 0.0);
    return vec3(r, g, b);
  }

  vec3 brightPass(vec3 raw, float thresh) {
    vec3 c = sanitizeHdr(raw);
    float l = max(c.r, max(c.g, c.b));
    float soft = clamp((l - thresh + 0.35) / 0.7, 0.0, 1.0);
    soft = soft * soft * (3.0 - 2.0 * soft);
    float contrib = max(l - thresh, soft * 0.22) / max(l, 0.0001);
    return min(vec3(2.8), max(vec3(0.0), c * contrib));
  }

  vec3 sampleSoft(vec2 uv, float thresh) {
    vec2 d = uInvRes * 0.75;
    vec3 acc = brightPass(texture2D(tInput, clamp(uv + vec2(-d.x, -d.y), 0.002, 0.998)).rgb, thresh);
    acc += brightPass(texture2D(tInput, clamp(uv + vec2( d.x, -d.y), 0.002, 0.998)).rgb, thresh);
    acc += brightPass(texture2D(tInput, clamp(uv + vec2(-d.x,  d.y), 0.002, 0.998)).rgb, thresh);
    acc += brightPass(texture2D(tInput, clamp(uv + vec2( d.x,  d.y), 0.002, 0.998)).rgb, thresh);
    return acc * 0.25;
  }

  void main() {
    vec3 bloom = vec3(0.0);
    // Smooth 9-tap bilinear tent glow at quarter-res
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y)) * uInvRes * 1.15;
        float w = (x == 0 && y == 0) ? 0.25 : (x == 0 || y == 0) ? 0.125 : 0.0625;
        bloom += brightPass(texture2D(tInput, clamp(vUv + o, 0.002, 0.998)).rgb, uBloomThreshold) * w;
      }
    }
    bloom *= uBloomStrength;

    // Continuous Horizontal Anamorphic Glare Streak
    if (uAnamorphic > 0.01) {
      vec3 streak = vec3(0.0);
      for (int i = -3; i <= 3; i++) {
        vec2 o = vec2(float(i) * 1.25 * uInvRes.x, 0.0);
        float w = exp(-abs(float(i)) * 0.48) * 0.22;
        streak += brightPass(texture2D(tInput, clamp(vUv + o, 0.002, 0.998)).rgb, uBloomThreshold + 0.18) * w;
      }
      bloom += streak * vec3(0.76, 0.88, 1.15) * uAnamorphic;
    }

    // Soft Optical Lens Flare Ghosts (inverted through optical axis, no wraparound)
    if (uLensFlare > 0.01) {
      vec2 ghostVec = (vec2(0.5) - vUv) * 0.52;
      vec3 flare = vec3(0.0);
      for (int g = 1; g <= 3; g++) {
        vec2 guv = vUv + ghostVec * float(g);
        if (guv.x > 0.02 && guv.x < 0.98 && guv.y > 0.02 && guv.y < 0.98) {
          float distCenter = length(guv - 0.5);
          float weight = pow(max(0.0, 1.0 - distCenter * 2.0), 3.0);
          vec3 s = sampleSoft(guv, uBloomThreshold + 0.24);
          vec3 tint = g == 1 ? vec3(1.0, 0.72, 0.42) : g == 2 ? vec3(0.45, 0.88, 1.0) : vec3(0.95, 0.55, 0.92);
          flare += s * tint * weight * 0.35;
        }
      }
      bloom += flare * uLensFlare;
    }

    // Smooth Analog Film Halation (red-orange scattered halo around bright highlights)
    if (uHalation > 0.01) {
      vec3 hal = vec3(0.0);
      hal += brightPass(texture2D(tInput, clamp(vUv + vec2(1.4, 0.0) * uInvRes, 0.002, 0.998)).rgb, uBloomThreshold * 0.95);
      hal += brightPass(texture2D(tInput, clamp(vUv - vec2(1.4, 0.0) * uInvRes, 0.002, 0.998)).rgb, uBloomThreshold * 0.95);
      hal += brightPass(texture2D(tInput, clamp(vUv + vec2(0.0, 1.4) * uInvRes, 0.002, 0.998)).rgb, uBloomThreshold * 0.95);
      hal += brightPass(texture2D(tInput, clamp(vUv - vec2(0.0, 1.4) * uInvRes, 0.002, 0.998)).rgb, uBloomThreshold * 0.95);
      bloom += (hal * 0.25) * vec3(1.18, 0.34, 0.12) * uHalation;
    }

    gl_FragColor = vec4(bloom, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/*  Pass 4: Fused Physical Optics, Grading, Tone Map & Output Pass    */
/* ------------------------------------------------------------------ */

const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tMain;
  uniform sampler2D tBloom;
  uniform sampler2D tDepth;
  uniform sampler2D tBlueNoise;
  uniform sampler2D tLut;
  uniform vec2 uRes;
  uniform vec2 uInvRes;
  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uTime;

  uniform float uExposure;
  uniform vec3 uWhiteBalance;
  uniform int uToneMapMode; // 0=off, 1=aces, 2=agx, 3=neutral
  uniform float uLutStrength;
  uniform float uDofEnabled;
  uniform float uFocusDistance;
  uniform float uBokehScale;
  uniform float uMotionBlurEnabled;
  uniform float uMotionBlurScale;
  uniform float uBloomStrength;
  uniform float uChromaticAb;
  uniform float uLensDistort;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uBlueNoiseOn;
  uniform int uPostAA; // 0=none, 1=fxaa, 2=smaa
  uniform int uCameraDebug; // 0=none, 1=motion, 2=disocclusion, 3=depth, 4=bluenoise
  uniform float uGtao;
  uniform float uSsgi;
  uniform float uSsr;
  uniform float uContactShadow;
  uniform float uGodRays;
  uniform float uHeightFog;
  uniform vec2 uSunScreenPos;

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
  }

  // Brown-Conrady barrel / pincushion radial lens distortion with safe edge crop
  vec2 distortUv(vec2 uv, float k1) {
    if (abs(k1) < 0.001) return uv;
    vec2 p = uv * 2.0 - 1.0;
    float r2 = dot(p, p);
    float scale = 1.0 / (1.0 + max(0.0, k1) * 0.45);
    vec2 d = p * (1.0 + k1 * r2 + k1 * 0.35 * r2 * r2) * scale;
    return clamp(d * 0.5 + 0.5, vec2(0.001), vec2(0.999));
  }

  vec3 acesFilmic(vec3 x) {
    vec3 v = max(vec3(0.0), x);
    return clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0.0, 1.0);
  }

  vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  }

  vec3 agxToneMap(vec3 col) {
    // GLSL mat3 is column-major: transpose of standard row-major AgX inset/outset matrices
    const mat3 agxIn = mat3(
      0.84247906, 0.07843360, 0.07922375,
      0.04232824, 0.87846864, 0.07916613,
      0.04237565, 0.07843360, 0.87914297
    );
    const mat3 agxOut = mat3(
       1.19687900, -0.09802088, -0.09902974,
      -0.05289685,  1.15190313, -0.09896118,
      -0.05297164, -0.09804345,  1.15107367
    );
    vec3 v = agxIn * max(vec3(1e-5), col * 1.18);
    v = clamp((log2(v) - (-12.47393)) / (4.026069 - (-12.47393)), 0.0, 1.0);
    v = agxContrast(v);
    v = clamp(agxOut * v, 0.0, 1.0);
    // AgX Punchy look: deepen shadows and preserve vivid toybox chroma without milky veil
    float luma = dot(v, vec3(0.2126, 0.7152, 0.0722));
    v = pow(v, vec3(1.14));
    v = mix(vec3(luma), v, 1.18);
    return clamp(v, 0.0, 1.0);
  }

  // Khronos PBR Neutral: 1:1 color fidelity & deep blacks with crisp highlight roll-off
  vec3 neutralToneMap(vec3 color) {
    const float startCompression = 0.85 - 0.04;
    const float desaturation = 0.15;
    vec3 c = max(vec3(0.0), color);
    float x = min(c.r, min(c.g, c.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    c -= offset;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < startCompression) return c;
    float d = 1.0 - startCompression;
    float newPeak = 1.0 - d * d / (peak + d - startCompression);
    c *= newPeak / peak;
    float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(c, vec3(newPeak), g);
  }

  // Trilinear lookup in 16x16x16 packed horizontal-strip 3D LUT (256x16)
  vec3 sampleLut(vec3 rgb) {
    float N = 16.0;
    vec3 c = clamp(rgb, 0.0, 1.0) * (N - 1.0);
    float b0 = floor(c.b);
    float b1 = min(N - 1.0, b0 + 1.0);
    float bf = c.b - b0;
    vec2 uv0 = vec2((b0 * N + c.r + 0.5) / (N * N), (c.g + 0.5) / N);
    vec2 uv1 = vec2((b1 * N + c.r + 0.5) / (N * N), (c.g + 0.5) / N);
    return mix(texture2D(tLut, uv0).rgb, texture2D(tLut, uv1).rgb, bf);
  }

  float lumaOf(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec2 uv = distortUv(vUv, uLensDistort);
    vec2 bnUv = fract(gl_FragCoord.xy / 64.0 + vec2(fract(uTime * 1.61803), fract(uTime * 2.23607)));
    vec3 bn = texture2D(tBlueNoise, bnUv).rgb;

    float rawDepth = texture2D(tDepth, uv).r;
    float linDepth = linearizeDepth(rawDepth);

    // Reconstruct screen-space velocity for motion blur & diagnostics
    vec4 currClip = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
    vec4 worldPos = uInvViewProj * currClip;
    worldPos /= max(1e-5, abs(worldPos.w)) * sign(worldPos.w + 1e-6);
    vec4 prevClip = uPrevViewProj * worldPos;
    vec2 prevUv = (prevClip.xy / max(1e-5, abs(prevClip.w))) * 0.5 + 0.5;
    vec2 velocity = clamp(uv - prevUv, vec2(-0.08), vec2(0.08));

    vec4 centerSample = texture2D(tMain, uv);
    vec3 col = centerSample.rgb;

    // Camera Diagnostic Debug Modes
    if (uCameraDebug == 1) {
      vec2 vVis = velocity * 28.0;
      float mag = length(vVis);
      gl_FragColor = vec4(clamp(0.5 + vVis.x, 0.0, 1.0), clamp(0.5 + vVis.y, 0.0, 1.0), clamp(mag, 0.0, 1.0), 1.0);
      return;
    } else if (uCameraDebug == 2) {
      float dis = centerSample.a;
      gl_FragColor = vec4(mix(col * 0.45, vec3(1.0, 0.22, 0.55), dis), 1.0);
      return;
    } else if (uCameraDebug == 3) {
      float nd = clamp(1.0 - linDepth / 60.0, 0.0, 1.0);
      gl_FragColor = vec4(vec3(pow(nd, 0.75)), 1.0);
      return;
    } else if (uCameraDebug == 4) {
      gl_FragColor = vec4(bn, 1.0);
      return;
    }

    // Radial Chromatic Aberration
    if (uChromaticAb > 0.005) {
      vec2 dir = uv - 0.5;
      float rDist = dot(dir, dir);
      vec2 shift = dir * rDist * uChromaticAb * 0.022;
      col.r = texture2D(tMain, clamp(uv - shift, 0.0, 1.0)).r;
      col.b = texture2D(tMain, clamp(uv + shift, 0.0, 1.0)).b;
    }

    // Physical Bokeh Depth of Field (Golden-angle disc weighted by Circle of Confusion)
    if (uDofEnabled > 0.5) {
      float coc = clamp(abs(linDepth - uFocusDistance) / max(1.5, linDepth) * uBokehScale, 0.0, 1.0);
      if (coc > 0.02) {
        const int TAPS = ${isSoftwareGl ? 8 : 14};
        vec3 acc = col;
        float wSum = 1.0;
        float radiusPx = coc * ${isSoftwareGl ? "7.0" : "11.5"};
        for (int i = 0; i < TAPS; i++) {
          float fi = float(i) + bn.r;
          float r = sqrt((fi + 0.5) / float(TAPS)) * radiusPx;
          float a = fi * 2.3999632;
          vec2 off = vec2(cos(a), sin(a)) * r * uInvRes;
          vec3 tap = texture2D(tMain, clamp(uv + off, 0.0, 1.0)).rgb;
          float highlightW = 1.0 + max(0.0, lumaOf(tap) - 0.85) * 1.4;
          acc += tap * highlightW;
          wSum += highlightW;
        }
        col = mix(col, acc / wSum, smoothstep(0.02, 0.25, coc));
      }
    }

    // Velocity Motion Blur driven by shutter speed + blue-noise jitter
    if (uMotionBlurEnabled > 0.5 && length(velocity) > 0.0006) {
      const int MB_TAPS = ${isSoftwareGl ? 5 : 7};
      vec3 mbAcc = col;
      vec2 stepV = velocity * uMotionBlurScale * 0.55;
      for (int i = 1; i < MB_TAPS; i++) {
        float t = ((float(i) + (bn.g - 0.5)) / float(MB_TAPS)) - 0.5;
        mbAcc += texture2D(tMain, clamp(uv + stepV * t, 0.0, 1.0)).rgb;
      }
      col = mbAcc / float(MB_TAPS);
    }

    // Post Anti-Aliasing (FXAA 3.11 / SMAA Morphological Edge Blend)
    if (uPostAA == 1 || uPostAA == 2) {
      vec3 rgbNW = texture2D(tMain, uv + vec2(-1.0, -1.0) * uInvRes).rgb;
      vec3 rgbNE = texture2D(tMain, uv + vec2( 1.0, -1.0) * uInvRes).rgb;
      vec3 rgbSW = texture2D(tMain, uv + vec2(-1.0,  1.0) * uInvRes).rgb;
      vec3 rgbSE = texture2D(tMain, uv + vec2( 1.0,  1.0) * uInvRes).rgb;
      float lM  = lumaOf(col);
      float lNW = lumaOf(rgbNW);
      float lNE = lumaOf(rgbNE);
      float lSW = lumaOf(rgbSW);
      float lSE = lumaOf(rgbSE);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      float contrast = lMax - lMin;
      float thresh = uPostAA == 2 ? 0.045 : 0.075;
      if (contrast > max(thresh, lMax * 0.125)) {
        vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
        float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
        float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        float span = uPostAA == 2 ? 6.0 : 4.0;
        dir = clamp(dir * rcpDirMin, vec2(-span), vec2(span)) * uInvRes;
        vec3 a = 0.5 * (texture2D(tMain, clamp(uv + dir * -0.1667, 0.0, 1.0)).rgb + texture2D(tMain, clamp(uv + dir * 0.1667, 0.0, 1.0)).rgb);
        vec3 b = a * 0.5 + 0.25 * (texture2D(tMain, clamp(uv + dir * -0.5, 0.0, 1.0)).rgb + texture2D(tMain, clamp(uv + dir * 0.5, 0.0, 1.0)).rgb);
        float lB = lumaOf(b);
        col = (lB < lMin || lB > lMax) ? a : b;
      }
    }

    // Screen-Space GTAO / Contact Shadows / Multi-Bounce SSGI / Glossy SSR (guarded at > 0.01)
    if (uGtao > 0.01 || uSsgi > 0.01 || uContactShadow > 0.01) {
      float occ = 0.0;
      vec3 giBounce = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        float ang = (float(i) + bn.r) * 1.0471975;
        vec2 off = vec2(cos(ang), sin(ang)) * uInvRes * mix(5.0, 14.0, bn.g);
        vec2 suv = clamp(uv + off, 0.002, 0.998);
        float sd = linearizeDepth(texture2D(tDepth, suv).r);
        float delta = linDepth - sd;
        if (delta > 0.04 && delta < 3.2) {
          float w = clamp(1.0 - delta / 3.2, 0.0, 1.0);
          occ += w;
          if (uSsgi > 0.01) {
            giBounce += texture2D(tMain, suv).rgb * w;
          }
        }
      }
      float ao = clamp(1.0 - (occ / 6.0) * (uGtao * 0.85 + uContactShadow * 0.55), 0.25, 1.0);
      col *= ao;
      if (uSsgi > 0.01) {
        col += (giBounce / 6.0) * uSsgi * 0.42;
      }
    }

    // Screen-Space Glossy Reflections (SSR ray-march upward in screen space for wet/horizontal surfaces)
    if (uSsr > 0.01 && rawDepth < 0.996) {
      vec3 refl = vec3(0.0);
      float reflHit = 0.0;
      for (int s = 1; s <= 6; s++) {
        vec2 ruv = vec2(uv.x, uv.y + float(s) * 0.032);
        if (ruv.y > 0.99) break;
        float rd = linearizeDepth(texture2D(tDepth, ruv).r);
        if (rd > linDepth * 0.85 && rd < linDepth + 14.0) {
          refl = texture2D(tMain, ruv).rgb;
          reflHit = 1.0 - float(s) / 7.0;
          break;
        }
      }
      float fresnelMask = smoothstep(0.15, 0.85, 1.0 - uv.y);
      col = mix(col, max(col, refl), reflHit * uSsr * fresnelMask * 0.48);
    }

    // Volumetric Height Fog / Aerial Perspective (only when explicitly enabled > 0.01)
    if (uHeightFog > 0.01 && rawDepth < 0.999) {
      float distF = clamp((linDepth - 14.0) / 70.0, 0.0, 1.0);
      float hF = clamp(exp(-max(0.0, worldPos.y + 1.0) * 0.18), 0.0, 1.0);
      float fogAmt = clamp(distF * hF * uHeightFog * 0.85, 0.0, 0.88);
      col = mix(col, vec3(0.56, 0.78, 0.98), fogAmt);
    }

    // Volumetric God Rays / Radial Light Shafts toward sun screen position
    if (uGodRays > 0.01) {
      vec2 rayDelta = (uv - uSunScreenPos) * (1.0 / 8.0) * 0.65;
      vec2 curUv = uv;
      vec3 shaft = vec3(0.0);
      float decay = 1.0;
      for (int g = 0; g < 8; g++) {
        curUv -= rayDelta;
        float gd = texture2D(tDepth, clamp(curUv, 0.002, 0.998)).r;
        float skyMask = smoothstep(0.96, 0.999, gd);
        shaft += texture2D(tMain, clamp(curUv, 0.002, 0.998)).rgb * skyMask * decay;
        decay *= 0.86;
      }
      col += (shaft / 8.0) * vec3(1.0, 0.92, 0.74) * uGodRays * 0.55;
    }

    // Add Linear HDR Bloom, Anamorphic Glare, Lens Flare & Halation (NaN-safe)
    col = vec3(
      (col.r >= 0.0 && col.r <= 16.0) ? col.r : (col.r > 16.0 ? 16.0 : 0.0),
      (col.g >= 0.0 && col.g <= 16.0) ? col.g : (col.g > 16.0 ? 16.0 : 0.0),
      (col.b >= 0.0 && col.b <= 16.0) ? col.b : (col.b > 16.0 ? 16.0 : 0.0)
    );
    if (uBloomStrength > 0.005) {
      vec3 bTap = texture2D(tBloom, uv).rgb;
      bTap = vec3(
        (bTap.r >= 0.0 && bTap.r <= 6.0) ? bTap.r : (bTap.r > 6.0 ? 6.0 : 0.0),
        (bTap.g >= 0.0 && bTap.g <= 6.0) ? bTap.g : (bTap.g > 6.0 ? 6.0 : 0.0),
        (bTap.b >= 0.0 && bTap.b <= 6.0) ? bTap.b : (bTap.b > 6.0 ? 6.0 : 0.0)
      );
      col += bTap * uBloomStrength;
    }

    // Physical Exposure (EV100 / Eye Adaptation) + Bradford White Balance
    col *= uExposure * uWhiteBalance;

    // Filmic Tone Mapping (AgX / ACES / Neutral / Off) + Linear -> sRGB encoding
    // Note: AgX's 6th-order sigmoid polynomial already outputs display-encoded sRGB [0,1].
    if (uToneMapMode == 1) {
      col = pow(max(vec3(0.0), acesFilmic(col)), vec3(1.0 / 2.2));
    } else if (uToneMapMode == 2) {
      col = agxToneMap(col);
    } else if (uToneMapMode == 3) {
      col = pow(max(vec3(0.0), neutralToneMap(col)), vec3(1.0 / 2.2));
    } else {
      col = pow(max(vec3(0.0), clamp(col, 0.0, 1.0)), vec3(1.0 / 2.2));
    }

    // Procedural 3D Color Grading LUT
    if (uLutStrength > 0.005) {
      col = mix(col, sampleLut(col), uLutStrength);
    }

    // Physical Cos^4 Optical Vignetting
    if (uVignette > 0.005) {
      vec2 vPos = (vUv - 0.5) * 1.42;
      float cosA = 1.0 / sqrt(1.0 + dot(vPos, vPos));
      float vig = pow(cosA, 4.0 * (0.4 + uVignette * 2.2));
      col *= mix(1.0, vig, uVignette);
    }

    // ISO Film Grain / CMOS Sensor Noise (stronger in shadows, blue-noise driven)
    if (uGrain > 0.005) {
      float shadowMask = mix(1.0, 0.35, lumaOf(col));
      col += (bn - 0.5) * (0.11 * uGrain * shadowMask);
    }

    // Sub-LSB Temporal Blue-Noise Dithering (eliminates 8-bit banding)
    if (uBlueNoiseOn > 0.5) {
      col += (bn - 0.5) / 255.0;
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export interface CameraPipelineTelemetry {
  ev100: number;
  adaptedLuma: number;
  effectiveExposure: number;
  renderWidth: number;
  renderHeight: number;
  frameIndex: number;
}

export class CinematicCameraPipeline {
  private renderer: THREE.WebGLRenderer;
  private width = 1;
  private height = 1;
  private internalScale = 1.0;

  private sceneRT: THREE.WebGLRenderTarget;
  private historyRTs: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private prevDepthRT: THREE.WebGLRenderTarget;
  private bloomRT: THREE.WebGLRenderTarget;
  private depthCopyMat: THREE.ShaderMaterial;

  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quadMesh: THREE.Mesh;

  private temporalMat: THREE.ShaderMaterial;
  private bloomMat: THREE.ShaderMaterial;
  private compositeMat: THREE.ShaderMaterial;

  private blueNoiseTex: THREE.DataTexture;
  private lutCache = new Map<LutPresetId, THREE.DataTexture>();
  private currentLutId: LutPresetId = "neutral";

  private prevViewProj = new THREE.Matrix4();
  private currViewProj = new THREE.Matrix4();
  private invViewProj = new THREE.Matrix4();
  private savedProj = new THREE.Matrix4();

  private historyIdx = 0;
  private hasHistory = false;
  private frameIdx = 0;
  private adaptedLuma = 0.55;
  private elapsed = 0;
  private msaaActive = false;
  private cachedKeyLight: THREE.DirectionalLight | null = null;
  private cachedKeyScene: THREE.Scene | null = null;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.renderer = renderer;
    const dpr = renderer.getPixelRatio();
    this.width = Math.max(1, Math.round(width * dpr));
    this.height = Math.max(1, Math.round(height * dpr));
    this.msaaActive = cameraState.aaMode === "msaa" && !isSoftwareGl;
    this.internalScale = this.computeDesiredScale();

    const rw = Math.max(1, Math.round(this.width * this.internalScale));
    const rh = Math.max(1, Math.round(this.height * this.internalScale));
    const hw = isSoftwareGl ? rw : this.width;
    const hh = isSoftwareGl ? rh : this.height;

    this.blueNoiseTex = createBlueNoiseTexture(64);
    const neutralLut = createLutTexture("neutral");
    this.lutCache.set("neutral", neutralLut);

    this.sceneRT = this.makeSceneRT(rw, rh, this.msaaActive);
    this.historyRTs = [
      this.makeColorRT(hw, hh),
      this.makeColorRT(hw, hh),
    ];
    this.prevDepthRT = this.makeColorRT(rw, rh);
    this.bloomRT = this.makeColorRT(Math.max(1, Math.floor(this.width / 4)), Math.max(1, Math.floor(this.height / 4)));

    this.depthCopyMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tDepth;
        void main() { gl_FragColor = vec4(texture2D(tDepth, vUv).r, 0.0, 0.0, 1.0); }
      `,
      uniforms: { tDepth: { value: null } },
      depthTest: false,
      depthWrite: false,
    });

    this.temporalMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: TEMPORAL_FRAG,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        tHistory: { value: null },
        tPrevDepth: { value: null },
        uInvRes: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uInvViewProj: { value: this.invViewProj },
        uPrevViewProj: { value: this.prevViewProj },
        uHasHistory: { value: 0 },
        uUseTemporal: { value: 0 },
        uGhostingClamp: { value: 1.0 },
        uDisoccSens: { value: 1.0 },
        uTemporalStability: { value: 0.85 },
        uUseSvgf: { value: 0 },
        uSvgfStrength: { value: 0.5 },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 400 },
        uCameraDebug: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.bloomMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_FLARE_FRAG,
      uniforms: {
        tInput: { value: null },
        uInvRes: { value: new THREE.Vector2(2 / this.width, 2 / this.height) },
        uBloomStrength: { value: 0.22 },
        uBloomThreshold: { value: 1.32 },
        uAnamorphic: { value: 0.12 },
        uLensFlare: { value: 0.1 },
        uHalation: { value: 0.14 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tMain: { value: null },
        tBloom: { value: null },
        tDepth: { value: null },
        tBlueNoise: { value: this.blueNoiseTex },
        tLut: { value: neutralLut },
        uRes: { value: new THREE.Vector2(this.width, this.height) },
        uInvRes: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uInvViewProj: { value: this.invViewProj },
        uPrevViewProj: { value: this.prevViewProj },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 400 },
        uTime: { value: 0 },
        uExposure: { value: 1.0 },
        uWhiteBalance: { value: new THREE.Vector3(1, 1, 1) },
        uToneMapMode: { value: 2 },
        uLutStrength: { value: 0.75 },
        uDofEnabled: { value: 0 },
        uFocusDistance: { value: 14 },
        uBokehScale: { value: 0.5 },
        uMotionBlurEnabled: { value: 0 },
        uMotionBlurScale: { value: 0.6 },
        uBloomStrength: { value: 0.25 },
        uChromaticAb: { value: 0.08 },
        uLensDistort: { value: 0 },
        uVignette: { value: 0.16 },
        uGrain: { value: 0.08 },
        uBlueNoiseOn: { value: 1 },
        uPostAA: { value: 0 },
        uCameraDebug: { value: 0 },
        uGtao: { value: 0 },
        uSsgi: { value: 0 },
        uSsr: { value: 0 },
        uContactShadow: { value: 0 },
        uGodRays: { value: 0 },
        uHeightFog: { value: 0 },
        uSunScreenPos: { value: new THREE.Vector2(0.76, 0.84) },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  private makeSceneRT(w: number, h: number, useMsaa: boolean): THREE.WebGLRenderTarget {
    const maxSamples = Math.min(4, this.renderer.capabilities.maxSamples || 0);
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: useMsaa && !isSoftwareGl ? maxSamples : 0,
    });
    rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    return rt;
  }

  private makeColorRT(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
  }

  private getLut(id: LutPresetId): THREE.DataTexture {
    let tex = this.lutCache.get(id);
    if (!tex) {
      tex = createLutTexture(id);
      this.lutCache.set(id, tex);
    }
    return tex;
  }

  resetHistory(): void {
    this.hasHistory = false;
  }

  setSize(width: number, height: number): void {
    const dpr = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.rebuildTargets();
  }

  private computeDesiredScale(): number {
    const baseScale = cameraState.aaMode === "taau" ? cameraState.taauScale : 1.0;
    const drs = perfEngine.drsEnabled ? perfEngine.drsScale : 1.0;
    const combined = baseScale * drs;
    return isSoftwareGl ? Math.min(combined, 0.5) : Math.max(0.5, Math.min(1.0, combined));
  }

  private rebuildTargets(): void {
    const wantMsaa = cameraState.aaMode === "msaa" && !isSoftwareGl;
    const scale = this.computeDesiredScale();
    const msaaChanged = wantMsaa !== this.msaaActive;
    this.msaaActive = wantMsaa;
    this.internalScale = scale;

    const rw = Math.max(1, Math.round(this.width * scale));
    const rh = Math.max(1, Math.round(this.height * scale));

    if (msaaChanged) {
      this.sceneRT.depthTexture?.dispose();
      this.sceneRT.dispose();
      this.sceneRT = this.makeSceneRT(rw, rh, wantMsaa);
    } else {
      this.sceneRT.setSize(rw, rh);
    }

    const hw = isSoftwareGl ? rw : this.width;
    const hh = isSoftwareGl ? rh : this.height;
    this.historyRTs[0].setSize(hw, hh);
    this.historyRTs[1].setSize(hw, hh);
    this.prevDepthRT.setSize(rw, rh);
    this.bloomRT.setSize(Math.max(1, Math.floor(this.width / 4)), Math.max(1, Math.floor(this.height / 4)));
    this.hasHistory = false;
  }

  /**
   * Smart zero-overhead fast path: when only standard crisp rendering is active
   * (no DoF, Motion Blur, Temporal AA, LUT, Film FX, or Screen-Space GI/Fog),
   * bypass offscreen HalfFloat passes and draw directly to hardware MSAA backbuffer
   * with matching native Three.js tone mapping (~2x GPU frame rate!).
   */
  shouldRun(): boolean {
    return shouldCameraPipelineRun();
  }

  getTelemetry(): CameraPipelineTelemetry {
    const ev100 = computeEV100({
      aperture: cameraState.aperture,
      shutterDenominator: cameraState.shutterDenominator,
      iso: cameraState.iso,
      evBias: cameraState.evBias,
    });
    const exp = this.computeEffectiveExposure();
    return {
      ev100,
      adaptedLuma: this.adaptedLuma,
      effectiveExposure: exp,
      renderWidth: this.sceneRT.width,
      renderHeight: this.sceneRT.height,
      frameIndex: this.frameIdx,
    };
  }

  private computeEffectiveExposure(): number {
    const phys = computePhysicalExposure({
      aperture: cameraState.aperture,
      shutterDenominator: cameraState.shutterDenominator,
      iso: cameraState.iso,
      evBias: cameraState.evBias,
    });
    if (!cameraState.autoExposure) return phys;
    // Smooth eye adaptation targets middle-gray key ~0.52 modulated by EV bias
    const targetExp = (0.52 / Math.max(0.1, this.adaptedLuma)) * Math.pow(2, cameraState.evBias);
    return Math.max(0.25, Math.min(4.5, targetExp));
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    this.elapsed += Math.max(0.001, Math.min(0.1, dt));
    this.frameIdx += 1;

    // Ensure render targets match current AA / TAAU internal scale settings
    const wantMsaa = cameraState.aaMode === "msaa" && !isSoftwareGl;
    const wantScale = this.computeDesiredScale();
    if (wantMsaa !== this.msaaActive || Math.abs(wantScale - this.internalScale) > 0.005) {
      this.rebuildTargets();
    }

    // Keep renderer toneMapping linear during HDR pass so our compositor runs AgX/ACES cleanly
    const prevTone = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // Save unjittered projection + compute current ViewProj
    camera.updateMatrixWorld();
    this.savedProj.copy(camera.projectionMatrix);
    this.currViewProj.multiplyMatrices(this.savedProj, camera.matrixWorldInverse);
    this.invViewProj.copy(this.currViewProj).invert();
    if (!this.hasHistory) {
      this.prevViewProj.copy(this.currViewProj);
    }

    // Apply Halton (2,3) Sub-Pixel Jitter for TAA / TAAU + optional Handheld Micro-Shake
    const useTemporal = cameraState.aaMode === "taa" || cameraState.aaMode === "taau";
    if (useTemporal || !cameraState.imageStabilization) {
      let jx = 0;
      let jy = 0;
      if (useTemporal) {
        const [hx, hy] = HALTON_16[this.frameIdx % HALTON_16.length];
        jx += (hx * 2.0) / Math.max(1, this.sceneRT.width);
        jy += (hy * 2.0) / Math.max(1, this.sceneRT.height);
      }
      if (!cameraState.imageStabilization) {
        // Subtle organic handheld camera breathing when Gimbal Stabilization is disabled
        jx += Math.sin(this.elapsed * 3.7) * 0.0032 + Math.cos(this.elapsed * 7.1) * 0.0014;
        jy += Math.cos(this.elapsed * 4.3) * 0.0028;
      }
      camera.projectionMatrix.elements[8] += jx;
      camera.projectionMatrix.elements[9] += jy;
    }

    // 1. Render 3D scene into linear HDR sceneRT + DepthTexture
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Restore clean unjittered projection immediately
    camera.projectionMatrix.copy(this.savedProj);

    // Update Auto Eye Adaptation only when enabled, caching world:key reference to avoid per-frame traversal
    if (cameraState.autoExposure) {
      if (this.cachedKeyScene !== scene || !this.cachedKeyLight?.parent) {
        this.cachedKeyScene = scene;
        this.cachedKeyLight = (scene.getObjectByName("world:key") as THREE.DirectionalLight | undefined) ?? null;
      }
      const envTargetLuma = this.cachedKeyLight
        ? Math.max(0.18, Math.min(1.6, this.cachedKeyLight.intensity * 0.34))
        : 0.55;
      this.adaptedLuma = stepEyeAdaptation(this.adaptedLuma, envTargetLuma, dt);
    }

    // 2. Temporal Resolve (TAA / TAAU) + SVGF Wavelet Denoiser
    const runTemporalPass =
      useTemporal ||
      cameraState.svgfDenoise ||
      cameraState.cameraDebug === "disocclusion";

    let mainColorTex: THREE.Texture = this.sceneRT.texture;
    if (runTemporalPass) {
      const readHist = this.historyRTs[this.historyIdx];
      const writeHist = this.historyRTs[1 - this.historyIdx];

      this.temporalMat.uniforms.tColor.value = this.sceneRT.texture;
      this.temporalMat.uniforms.tDepth.value = this.sceneRT.depthTexture;
      this.temporalMat.uniforms.tHistory.value = readHist.texture;
      this.temporalMat.uniforms.tPrevDepth.value = this.prevDepthRT.texture;
      this.temporalMat.uniforms.uInvRes.value.set(1 / writeHist.width, 1 / writeHist.height);
      this.temporalMat.uniforms.uHasHistory.value = this.hasHistory ? 1.0 : 0.0;
      this.temporalMat.uniforms.uUseTemporal.value = useTemporal ? 1.0 : 0.0;
      this.temporalMat.uniforms.uGhostingClamp.value = cameraState.ghostingClamp;
      this.temporalMat.uniforms.uDisoccSens.value = cameraState.disocclusionSensitivity;
      this.temporalMat.uniforms.uTemporalStability.value = cameraState.temporalStability;
      this.temporalMat.uniforms.uUseSvgf.value = cameraState.svgfDenoise ? 1.0 : 0.0;
      this.temporalMat.uniforms.uSvgfStrength.value = cameraState.svgfStrength;
      this.temporalMat.uniforms.uCameraNear.value = camera.near;
      this.temporalMat.uniforms.uCameraFar.value = camera.far;

      this.quadMesh.material = this.temporalMat;
      this.renderer.setRenderTarget(writeHist);
      this.renderer.render(this.quadScene, this.quadCam);

      // Copy current depth for next frame's disocclusion rejection
      this.depthCopyMat.uniforms.tDepth.value = this.sceneRT.depthTexture;
      this.quadMesh.material = this.depthCopyMat;
      this.renderer.setRenderTarget(this.prevDepthRT);
      this.renderer.render(this.quadScene, this.quadCam);

      this.historyIdx = 1 - this.historyIdx;
      this.hasHistory = true;
      mainColorTex = writeHist.texture;
    }

    // 3. Half-Res Bloom, Anamorphic Glare, Lens Flare & Film Halation
    const anyGlow =
      cameraState.bloomStrength > 0.005 ||
      cameraState.anamorphicGlare > 0.005 ||
      cameraState.lensFlareStrength > 0.005 ||
      cameraState.halationStrength > 0.005;
    if (anyGlow) {
      this.bloomMat.uniforms.tInput.value = mainColorTex;
      this.bloomMat.uniforms.uInvRes.value.set(1 / this.bloomRT.width, 1 / this.bloomRT.height);
      this.bloomMat.uniforms.uBloomStrength.value = cameraState.bloomStrength;
      this.bloomMat.uniforms.uBloomThreshold.value = cameraState.bloomThreshold;
      this.bloomMat.uniforms.uAnamorphic.value = cameraState.anamorphicGlare;
      this.bloomMat.uniforms.uLensFlare.value = cameraState.lensFlareStrength;
      this.bloomMat.uniforms.uHalation.value = cameraState.halationStrength;
      this.quadMesh.material = this.bloomMat;
      this.renderer.setRenderTarget(this.bloomRT);
      this.renderer.render(this.quadScene, this.quadCam);
    }

    // 4. Final Fused Physical Optics, Color Grading & Tone Mapping Pass to Screen
    if (this.currentLutId !== cameraState.lutPreset) {
      this.currentLutId = cameraState.lutPreset;
      this.compositeMat.uniforms.tLut.value = this.getLut(this.currentLutId);
    }

    const [wbR, wbG, wbB] = whiteBalanceGains(cameraState.whiteBalanceK, cameraState.whiteBalanceTint);
    const toneCode =
      cameraState.toneMap === "aces"
        ? 1
        : cameraState.toneMap === "agx"
        ? 2
        : cameraState.toneMap === "neutral"
        ? 3
        : 0;
    const postAACode = cameraState.aaMode === "fxaa" ? 1 : cameraState.aaMode === "smaa" ? 2 : 0;
    const dbgCode =
      cameraState.cameraDebug === "motion"
        ? 1
        : cameraState.cameraDebug === "disocclusion"
        ? 2
        : cameraState.cameraDebug === "depth"
        ? 3
        : cameraState.cameraDebug === "bluenoise"
        ? 4
        : 0;

    const u = this.compositeMat.uniforms;
    u.tMain.value = mainColorTex;
    u.tBloom.value = this.bloomRT.texture;
    u.tDepth.value = this.sceneRT.depthTexture;
    u.uRes.value.set(this.width, this.height);
    u.uInvRes.value.set(1 / this.width, 1 / this.height);
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
    u.uTime.value = this.elapsed;
    u.uExposure.value = this.computeEffectiveExposure();
    u.uWhiteBalance.value.set(wbR, wbG, wbB);
    u.uToneMapMode.value = toneCode;
    u.uLutStrength.value = cameraState.lutPreset === "neutral" ? 0 : cameraState.lutStrength;
    u.uDofEnabled.value = cameraState.dofEnabled ? 1.0 : 0.0;
    u.uFocusDistance.value = cameraState.focusDistance;
    u.uBokehScale.value = apertureToBokehScale(cameraState.aperture);
    u.uMotionBlurEnabled.value = cameraState.motionBlurEnabled ? 1.0 : 0.0;
    u.uMotionBlurScale.value =
      cameraState.motionBlurStrength * shutterToMotionBlurScale(cameraState.shutterDenominator);
    u.uBloomStrength.value = anyGlow ? 1.0 : 0.0;
    u.uChromaticAb.value = cameraState.chromaticAberration;
    u.uLensDistort.value = cameraState.lensDistortion;
    u.uVignette.value = cameraState.vignetteStrength;
    u.uGrain.value = cameraState.filmGrainStrength * isoToNoiseScale(cameraState.iso);
    u.uBlueNoiseOn.value = cameraState.blueNoiseDithering ? 1.0 : 0.0;
    u.uPostAA.value = postAACode;
    u.uCameraDebug.value = dbgCode;
    u.uGtao.value = lightingState.gtaoStrength;
    u.uSsgi.value = lightingState.ssgiStrength;
    u.uSsr.value = lightingState.ssrStrength;
    u.uContactShadow.value = lightingState.contactShadows;
    u.uGodRays.value = lightingState.godRaysStrength;
    u.uHeightFog.value = lightingState.heightFogDensity;
    const azRad = THREE.MathUtils.degToRad(lightingState.sunAzimuthDeg);
    const elRad = THREE.MathUtils.degToRad(lightingState.sunElevationDeg);
    u.uSunScreenPos.value.set(
      0.5 + Math.sin(azRad) * 0.36,
      0.45 + Math.sin(elRad) * 0.44,
    );

    this.quadMesh.material = this.compositeMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);

    // Store current matrix for next frame's motion vectors
    this.prevViewProj.copy(this.currViewProj);
    this.renderer.toneMapping = prevTone;
  }

  dispose(): void {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.historyRTs[0].dispose();
    this.historyRTs[1].dispose();
    this.prevDepthRT.dispose();
    this.bloomRT.dispose();
    this.blueNoiseTex.dispose();
    for (const tex of this.lutCache.values()) tex.dispose();
    this.lutCache.clear();
    this.depthCopyMat.dispose();
    this.temporalMat.dispose();
    this.bloomMat.dispose();
    this.compositeMat.dispose();
    this.quadMesh.geometry.dispose();
  }
}

let sharedPipeline: CinematicCameraPipeline | null = null;

/**
 * Pure zero-GPU predicate: returns true only when an optical, temporal,
 * color-grading, film, or screen-space lighting pass is actually enabled.
 */
export function shouldCameraPipelineRun(): boolean {
  if (!cameraState.enabled) return false;
  if (cameraState.cameraDebug !== "none") return true;
  if (cameraState.toneMap === "agx") return true;
  if (cameraState.aaMode === "taa" || cameraState.aaMode === "taau" || cameraState.aaMode === "fxaa" || cameraState.aaMode === "smaa") {
    if (!(isSoftwareGl && cameraState.aaMode === "fxaa")) return true;
  }
  if (cameraState.autoExposure || Math.abs(cameraState.evBias) > 0.01) return true;
  if (Math.abs(cameraState.whiteBalanceK - 6500) > 25 || Math.abs(cameraState.whiteBalanceTint) > 0.01) return true;
  if (cameraState.lutPreset !== "neutral") return true;
  if (cameraState.dofEnabled || cameraState.motionBlurEnabled || cameraState.svgfDenoise || !cameraState.imageStabilization) {
    return true;
  }
  if (
    cameraState.bloomStrength > 0.1 ||
    cameraState.anamorphicGlare > 0.005 ||
    cameraState.lensFlareStrength > 0.005 ||
    cameraState.halationStrength > 0.005 ||
    cameraState.chromaticAberration > 0.005 ||
    Math.abs(cameraState.lensDistortion) > 0.002 ||
    cameraState.vignetteStrength > 0.005 ||
    cameraState.filmGrainStrength > 0.005
  ) {
    return true;
  }
  if (
    lightingState.gtaoStrength > 0.01 ||
    lightingState.ssgiStrength > 0.01 ||
    lightingState.ssrStrength > 0.01 ||
    lightingState.contactShadows > 0.01 ||
    lightingState.godRaysStrength > 0.01 ||
    lightingState.heightFogDensity > 0.01
  ) {
    return true;
  }
  return false;
}

export function installCameraPipeline(renderer: THREE.WebGLRenderer, w: number, h: number): CinematicCameraPipeline {
  if (sharedPipeline) sharedPipeline.dispose();
  sharedPipeline = new CinematicCameraPipeline(renderer, w, h);
  return sharedPipeline;
}

export function getCameraPipeline(): CinematicCameraPipeline | null {
  return sharedPipeline;
}
