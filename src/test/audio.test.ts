import { describe, expect, it } from 'vitest';
import {
  computeRecommendedTimeScale,
  estimateDominantHz,
  synthesizeAudioSamples,
} from '../core/audio/synthPlayback';

describe('Web Audio Waveform Synthesis', () => {
  it('estimates oscillation frequency and chooses a shared audible time scale for low-Hz cosines', () => {
    const num = 1000;
    const tMin = -1.5;
    const tMax = 1.5;
    const xValues = Array.from({ length: num }, (_, i) => tMin + (i / (num - 1)) * (tMax - tMin));
    const samples3Hz = xValues.map((t) => Math.cos(2 * Math.PI * 3 * t));
    const samples15HzAlias = xValues.map((t) => Math.cos(2 * Math.PI * 1.5 * t));

    const hz3 = estimateDominantHz(xValues, samples3Hz, 'ct');
    expect(hz3).toBeCloseTo(3, 0);

    const scale = computeRecommendedTimeScale(hz3, 4.5);
    expect(scale).toBeGreaterThanOrEqual(50);

    // Audible frequency (e.g. 440 Hz) stays at 1x real time
    expect(computeRecommendedTimeScale(440, 2000)).toBe(1);

    const bufOrig = synthesizeAudioSamples({
      xValues,
      samples: samples3Hz,
      domain: 'ct',
      forcedTimeScale: scale,
      durationSec: 0.5,
      audioRate: 8000,
    });
    const bufAlias = synthesizeAudioSamples({
      xValues,
      samples: samples15HzAlias,
      domain: 'ct',
      forcedTimeScale: scale,
      durationSec: 0.5,
      audioRate: 8000,
    });

    expect(bufOrig.buffer.length).toBe(4000);
    expect(bufAlias.buffer.length).toBe(4000);
    expect(bufOrig.timeScale).toBe(bufAlias.timeScale);

    // Peak normalized safely <= 0.221 and fades smoothly to 0 at edges
    let maxVal = 0;
    for (const v of bufOrig.buffer) maxVal = Math.max(maxVal, Math.abs(v));
    expect(maxVal).toBeGreaterThan(0.18);
    expect(maxVal).toBeLessThanOrEqual(0.221);
    expect(Math.abs(bufOrig.buffer[0])).toBeLessThan(1e-5);
    expect(Math.abs(bufOrig.buffer[bufOrig.buffer.length - 1])).toBeLessThan(1e-5);
  });

  it('returns an empty buffer when signal amplitude is identically zero', () => {
    const res = synthesizeAudioSamples({
      xValues: [-1, 0, 1],
      samples: [0, 0, 0],
      domain: 'ct',
    });
    expect(res.buffer.length).toBe(0);
    expect(res.peak).toBe(0);
  });

  it('generates clean wavetable audio for discrete-time sequences', () => {
    const nVals = Array.from({ length: 16 }, (_, n) => n);
    const seq = nVals.map((n) => Math.pow(0.8, n) * Math.cos(0.6 * n));
    const res = synthesizeAudioSamples({
      xValues: nVals,
      samples: seq,
      domain: 'dt',
      durationSec: 0.25,
      audioRate: 8000,
    });
    expect(res.buffer.length).toBe(2000);
    let maxVal = 0;
    for (const v of res.buffer) maxVal = Math.max(maxVal, Math.abs(v));
    expect(maxVal).toBeLessThanOrEqual(0.221);
    expect(maxVal).toBeGreaterThan(0.15);
  });
});
