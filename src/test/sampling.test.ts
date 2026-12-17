import { describe, expect, it } from 'vitest';
import {
  SAMPLING_PRESETS,
  createDefaultSamplingConfig,
  evaluateSampling,
  type SamplingConfig,
} from '../core/signal/sampling';
import { decodeSamplingFromQuery, encodeSamplingToQuery } from '../core/signal/urlCodec';

describe('Sampling & Aliasing Engine', () => {
  it('reconstructs a bandlimited cosine accurately above the Nyquist rate with ideal sinc', () => {
    const cfg: SamplingConfig = {
      ...createDefaultSamplingConfig(),
      expression: 'cos(2 * pi * f0 * t)',
      sampleRate: 10,
      tMin: -1.5,
      tMax: 1.5,
      fViewMax: 12,
      reconstruction: 'sinc',
      params: [{ name: 'f0', value: 2, min: 0.5, max: 6, step: 0.25 }],
    };

    const res = evaluateSampling(cfg);
    expect(res.error).toBeUndefined();
    expect(res.isAnalyticSpectrum).toBe(true);
    expect(res.aliasingStatus).toBe('ok');
    expect(res.aliasedToneHz).toBeNull();
    expect(res.nyquistLimitHz).toBe(5);
    expect(res.reconstructionRmse).toBeLessThan(0.03);

    // Every integer-multiple sample matches cos(2*pi*2*n/10)
    const zeroIdx = res.sampleTimes.findIndex((t) => Math.abs(t) < 1e-6);
    expect(zeroIdx).toBeGreaterThanOrEqual(0);
    expect(res.sampleValues[zeroIdx]).toBeCloseTo(1, 5);
  });

  it('reconstructs normalized sinc(2*t) (BW = 1 Hz) accurately above Nyquist', () => {
    const cfg: SamplingConfig = {
      id: 'sinc-test',
      name: 'Bandlimited Sinc',
      expression: 'sinc(2 * t)',
      sampleRate: 5,
      tMin: -2,
      tMax: 2,
      fViewMax: 8,
      reconstruction: 'sinc',
      params: [],
    };

    const res = evaluateSampling(cfg);
    expect(res.error).toBeUndefined();
    expect(res.isAnalyticSpectrum).toBe(true);
    expect(res.aliasingStatus).toBe('ok');
    expect(res.estimatedBandwidthHz).toBeCloseTo(1, 2);
    expect(res.reconstructionRmse).toBeLessThan(0.02);
  });

  it('demonstrates sub-Nyquist aliasing: 3 Hz sampled at 4.5 Hz reconstructs 1.5 Hz', () => {
    const preset = SAMPLING_PRESETS.find((p) => p.id === 'cosine-aliasing')!;
    const res = evaluateSampling(preset);

    expect(res.error).toBeUndefined();
    expect(res.aliasingStatus).toBe('aliased');
    expect(res.aliasedToneHz).toBeCloseTo(1.5, 4);

    // Reconstructed signal x_hat(t) must follow cos(2*pi*1.5*t), NOT cos(2*pi*3*t)
    let errVsAlias = 0;
    let count = 0;
    for (let i = 0; i < res.tValues.length; i++) {
      const t = res.tValues[i];
      if (Math.abs(t) > 0.9) continue; // avoid window truncation edges
      const expectedAlias = Math.cos(2 * Math.PI * 1.5 * t);
      errVsAlias += (res.xHatRe[i] - expectedAlias) ** 2;
      count++;
    }
    const rmseVsAlias = Math.sqrt(errVsAlias / Math.max(1, count));
    expect(rmseVsAlias).toBeLessThan(0.05);
    expect(res.reconstructionRmse).toBeGreaterThan(0.8);
  });

  it('captures the Exact Nyquist Trap: sin(2*pi*2*t) sampled at 4 Hz hits zero crossings', () => {
    const trap = SAMPLING_PRESETS.find((p) => p.id === 'nyquist-trap')!;
    const res = evaluateSampling(trap);

    expect(res.error).toBeUndefined();
    expect(res.aliasingStatus).toBe('nyquist-edge');

    // Every sample value x[n] is zero within floating-point tolerance
    for (const v of res.sampleValues) {
      expect(Math.abs(v)).toBeLessThan(1e-6);
    }
    // Reconstructed output collapses identically to 0
    for (const v of res.xHatRe) {
      expect(Math.abs(v)).toBeLessThan(1e-6);
    }

    // Spectral replicas ±1 cancel the imaginary sine impulses at ±2 Hz when sampled at 4 Hz
    const impulseAt2Hz = res.replicatedImpulses.find((d) => Math.abs(d.positionHz - 2) < 1e-4);
    expect(impulseAt2Hz).toBeUndefined();
  });

  it('produces piecewise-constant ZOH jumps with discontinuity markers and piecewise-linear FOH', () => {
    const baseCfg: SamplingConfig = {
      id: 'hold-test',
      name: 'Hold Test',
      expression: 'cos(2 * pi * 1 * t)',
      sampleRate: 4,
      tMin: -1,
      tMax: 1,
      fViewMax: 6,
      reconstruction: 'zoh',
      params: [],
    };

    const zohRes = evaluateSampling(baseCfg);
    expect(zohRes.error).toBeUndefined();
    expect(zohRes.xHatDiscontinuityIndices.length).toBeGreaterThan(0);

    // Inside open interval (0.05, 0.2), ZOH holds sample x(0) = 1.0 constantly
    for (let i = 0; i < zohRes.tValues.length; i++) {
      const t = zohRes.tValues[i];
      if (t > 0.02 && t < 0.23) {
        expect(zohRes.xHatRe[i]).toBeCloseTo(1, 5);
      }
    }

    const fohRes = evaluateSampling({ ...baseCfg, reconstruction: 'foh' });
    expect(fohRes.error).toBeUndefined();
    expect(fohRes.xHatDiscontinuityIndices).toHaveLength(0);
    // Verify exact piecewise-linear chord y = 1 - 4*t on [0, 0.25]
    const midIdx = fohRes.tValues.reduce(
      (best, t, idx) => (Math.abs(t - 0.125) < Math.abs(fohRes.tValues[best] - 0.125) ? idx : best),
      0
    );
    const tAtMid = fohRes.tValues[midIdx];
    expect(fohRes.xHatRe[midIdx]).toBeCloseTo(1 - 4 * tAtMid, 5);
  });

  it('computes finite-window numerical baseband + replica spectra for general expressions', () => {
    const cfg: SamplingConfig = {
      id: 'num-spec',
      name: 'Numerical Fallback',
      expression: 'cos(2 * pi * 1.5 * t) / (1 + t^4)',
      sampleRate: 8,
      tMin: -1.5,
      tMax: 1.5,
      fViewMax: 12,
      reconstruction: 'sinc',
      params: [],
    };

    const res = evaluateSampling(cfg);
    expect(res.error).toBeUndefined();
    expect(res.isAnalyticSpectrum).toBe(false);
    expect(res.basebandMag.length).toBe(res.freqValues.length);
    expect(res.replicatedMag.length).toBe(res.freqValues.length);
    // Peak near +1.5 Hz and replica near fs - 1.5 = 6.5 Hz
    const at15 = res.basebandMag.reduce((m, v, idx) =>
      Math.abs(res.freqValues[idx] - 1.5) < 0.2 ? Math.max(m, v) : m, 0
    );
    const repAt65 = res.replicatedMag.reduce((m, v, idx) =>
      Math.abs(res.freqValues[idx] - 6.5) < 0.2 ? Math.max(m, v) : m, 0
    );
    expect(at15).toBeGreaterThan(0.1);
    expect(repAt65).toBeGreaterThan(0.1);
  });

  it('round-trips SamplingConfig cleanly through the ?smp= URL codec', () => {
    const preset = SAMPLING_PRESETS[4];
    const query = encodeSamplingToQuery(preset, false, true, false);
    expect(query.startsWith('smp=')).toBe(true);

    const decoded = decodeSamplingFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.expression).toBe(preset.expression);
    expect(decoded?.config.sampleRate).toBe(preset.sampleRate);
    expect(decoded?.config.reconstruction).toBe(preset.reconstruction);
    expect(decoded?.config.fViewMax).toBe(preset.fViewMax);
    expect(decoded?.showOriginal).toBe(false);
    expect(decoded?.showReconstructed).toBe(true);
    expect(decoded?.showReplicas).toBe(false);
  });

  it('handles kHz signals (> 900 Hz) accurately in ms windows and avoids half-axis sample cutoffs in wide windows', () => {
    const msCfg: SamplingConfig = {
      id: 'khz-ms',
      name: '950 Hz at 2400 Hz',
      expression: 'cos(2 * pi * 950 * t)',
      sampleRate: 2400,
      tMin: -0.005,
      tMax: 0.005,
      fViewMax: 3000,
      reconstruction: 'sinc',
      params: [],
    };
    const msRes = evaluateSampling(msCfg);
    expect(msRes.error).toBeUndefined();
    expect(msRes.aliasingStatus).toBe('ok');
    expect(msRes.estimatedBandwidthHz).toBeCloseTo(950, 2);
    expect(msRes.reconstructionRmse).toBeLessThan(0.05);
    expect(msRes.sampleTimes[msRes.sampleTimes.length - 1]).toBeGreaterThan(0.004);

    // Wide 3s window at 950 Hz must span the entire [-1.5, 1.5] window without cutting off dots mid-axis
    const wideRes = evaluateSampling({
      ...msCfg,
      sampleRate: 950,
      tMin: -1.5,
      tMax: 1.5,
    });
    expect(wideRes.error).toBeUndefined();
    expect(wideRes.sampleTimes[0]).toBeCloseTo(-1.5, 2);
    expect(wideRes.sampleTimes[wideRes.sampleTimes.length - 1]).toBeGreaterThan(1.45);
    expect(wideRes.warnings.some((w) => /plot Nyquist|Narrow/i.test(w))).toBe(true);
  });

  it('folds multi-fold aliased tones (7 Hz @ fs=4 -> 1 Hz), handles Nyquist cos(2pi*2*t) @ fs=4, and NaN/edge inputs', () => {
    // 7 Hz sampled at fs = 4 Hz: k = -2 replica -> |7 - 8| = 1 Hz alias
    const folded = evaluateSampling({
      ...createDefaultSamplingConfig(),
      expression: 'cos(2*pi*7*t)',
      sampleRate: 4,
      tMin: -1,
      tMax: 1,
      fViewMax: 10,
      params: [],
    });
    expect(folded.aliasingStatus).toBe('aliased');
    expect(folded.estimatedBandwidthHz).toBeCloseTo(7, 2);

    // Nyquist boundary: cos(2*pi*2*t) sampled at fs = 4 Hz (sample period Ts = 0.25 -> values 1, 0, -1, 0...)
    const nyquistCos = evaluateSampling({
      ...createDefaultSamplingConfig(),
      expression: 'cos(2*pi*2*t)',
      sampleRate: 4,
      tMin: -1,
      tMax: 1,
      fViewMax: 8,
      params: [],
    });
    expect(nyquistCos.aliasingStatus).toBe('nyquist-edge');
    expect(nyquistCos.nyquistLimitHz).toBeCloseTo(2, 6);

    // Edge cases: empty, 1/t, sinc(0), NaN sampleRate/tMin/tMax/fViewMax
    const empty = evaluateSampling({ ...createDefaultSamplingConfig(), expression: '', params: [] });
    expect(empty.error).toBeDefined();

    const divZero = evaluateSampling({
      ...createDefaultSamplingConfig(),
      expression: '1/t',
      sampleRate: 4,
      tMin: -1,
      tMax: 1,
      fViewMax: 6,
      params: [],
    });
    expect(divZero.xRe.every((v) => Number.isFinite(v))).toBe(true);
    expect(divZero.xHatRe.every((v) => Number.isFinite(v))).toBe(true);

    const sincZero = evaluateSampling({
      ...createDefaultSamplingConfig(),
      expression: 'sinc(t)',
      sampleRate: 4,
      tMin: -2,
      tMax: 2,
      fViewMax: 6,
      params: [],
    });
    const zeroSampleIdx = sincZero.sampleTimes.findIndex((t) => Math.abs(t) < 1e-6);
    expect(sincZero.sampleValues[zeroSampleIdx]).toBeCloseTo(1, 6);

    const nanCfg = evaluateSampling({
      ...createDefaultSamplingConfig(),
      sampleRate: Number.NaN,
      fViewMax: Number.NaN,
    });
    expect(nanCfg.error).toBeUndefined();
    expect(nanCfg.nyquistLimitHz).toBeGreaterThan(0);
    expect(nanCfg.xHatRe.length).toBeGreaterThan(0);
    expect(nanCfg.xHatRe.every((v) => Number.isFinite(v))).toBe(true);
  });
});
