import { describe, expect, it } from 'vitest';
import {
  DFT_PRESETS,
  computeArbitraryDft,
  computeWindowWeights,
  evaluateDft,
  type DftConfig,
} from '../core/signal/dft';
import { decodeDftFromQuery, encodeDftToQuery } from '../core/signal/urlCodec';

function makeDft(overrides: Partial<DftConfig>): DftConfig {
  return {
    ...DFT_PRESETS[0],
    id: 'test-dft',
    name: 'Test DFT',
    params: [],
    ...overrides,
  };
}

function naiveDft(inRe: number[], inIm: number[], m: number): { re: number[]; im: number[] } {
  const re = new Array<number>(m).fill(0);
  const im = new Array<number>(m).fill(0);
  for (let k = 0; k < m; k++) {
    for (let n = 0; n < Math.min(inRe.length, m); n++) {
      const theta = (-2 * Math.PI * k * n) / m;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      re[k] += inRe[n] * c - (inIm[n] ?? 0) * s;
      im[k] += inRe[n] * s + (inIm[n] ?? 0) * c;
    }
  }
  return { re, im };
}

describe('DFT / FFT engine, windows & analytic identities', () => {
  it('matches exact naive DFT for both power-of-2 (Radix-2) and non-power-of-2 (Bluestein) lengths', () => {
    const sampleRe = [1.2, -0.5, 0.8, 2.1, -1.4, 0.3, 0.9, -0.2, 1.5, -0.7, 0.4, 0.1, -0.9, 1.1, 0.6, -0.3, 0.2];
    const sampleIm = [0.1, 0.4, -0.2, 0.0, 0.5, -0.3, 0.2, -0.6, 0.1, 0.3, -0.4, 0.2, 0.0, -0.1, 0.5, 0.2, -0.3];

    // Radix-2 (M = 16)
    const fast16 = computeArbitraryDft(sampleRe.slice(0, 16), sampleIm.slice(0, 16), 16);
    const ref16 = naiveDft(sampleRe.slice(0, 16), sampleIm.slice(0, 16), 16);
    for (let k = 0; k < 16; k++) {
      expect(fast16.re[k]).toBeCloseTo(ref16.re[k], 10);
      expect(fast16.im[k]).toBeCloseTo(ref16.im[k], 10);
    }

    // Prime length Bluestein (M = 17) and composite non-power-of-2 (M = 25 with zero-pad)
    const fast17 = computeArbitraryDft(sampleRe, sampleIm, 17);
    const ref17 = naiveDft(sampleRe, sampleIm, 17);
    for (let k = 0; k < 17; k++) {
      expect(fast17.re[k]).toBeCloseTo(ref17.re[k], 10);
      expect(fast17.im[k]).toBeCloseTo(ref17.im[k], 10);
    }

    const fast25 = computeArbitraryDft(sampleRe, sampleIm, 25);
    const ref25 = naiveDft(sampleRe, sampleIm, 25);
    for (let k = 0; k < 25; k++) {
      expect(fast25.re[k]).toBeCloseTo(ref25.re[k], 10);
      expect(fast25.im[k]).toBeCloseTo(ref25.im[k], 10);
    }
  });

  it('distinguishes coherent bin-aligned sinusoid (zero leakage) from fractional-cycle spectral leakage', () => {
    const coherent = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2 * pi * 5 * t)',
        numSamples: 32,
        sampleRate: 32,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );

    for (let i = 0; i < coherent.binIndices.length; i++) {
      const k = coherent.binIndices[i];
      if (k === 5 || k === -5) {
        expect(coherent.dftMag[i]).toBeCloseTo(16, 8);
      } else {
        expect(coherent.dftMag[i]).toBeLessThan(1e-10);
      }
    }

    const leaking = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2 * pi * 5.5 * t)',
        numSamples: 32,
        sampleRate: 32,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    const nonZeroBins = leaking.dftMag.filter((m) => m > 0.1).length;
    expect(nonZeroBins).toBe(32);
    expect(leaking.windowedTimeEnergy).toBeCloseTo(leaking.dftParsevalEnergy, 8);
  });

  it('transforms Kronecker delta(n - 3) to flat |X[k]| = 1 with linear phase and satisfies Parseval across windows', () => {
    const deltaRes = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: 'delta(n - 3)',
        numSamples: 16,
        nStart: 0,
        window: 'rect',
        zeroPadFactor: 1,
        centered: false,
      })
    );
    for (let k = 0; k < 16; k++) {
      expect(deltaRes.dftMag[k]).toBeCloseTo(1, 10);
      const expectedAngle = (-2 * Math.PI * k * 3) / 16;
      const expectedRe = Math.cos(expectedAngle);
      const expectedIm = Math.sin(expectedAngle);
      expect(deltaRes.dftRe[k]).toBeCloseTo(expectedRe, 10);
      expect(deltaRes.dftIm[k]).toBeCloseTo(expectedIm, 10);
    }

    for (const win of ['rect', 'hann', 'hamming', 'blackman'] as const) {
      const res = evaluateDft(
        makeDft({
          domain: 'ct',
          expression: 'cos(2 * pi * 4.3 * t) + 0.3 * sin(2 * pi * 7.1 * t)',
          numSamples: 45,
          sampleRate: 32,
          window: win,
          zeroPadFactor: 3,
        })
      );
      expect(res.nFft).toBe(135);
      expect(res.windowedTimeEnergy).toBeCloseTo(res.dftParsevalEnergy, 8);
    }
  });

  it('verifies zero-padding samples the invariant DTFT envelope without altering data resolution', () => {
    const base1x = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: 'u(n) - u(n - 6)',
        numSamples: 16,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    const pad4x = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: 'u(n) - u(n - 6)',
        numSamples: 16,
        window: 'rect',
        zeroPadFactor: 4,
        centered: true,
      })
    );

    // Data resolution (2*pi / N) stays identical; bin spacing shrinks 4x
    expect(pad4x.dataResolution).toBeCloseTo(base1x.dataResolution, 10);
    expect(pad4x.binSpacing).toBeCloseTo(base1x.binSpacing / 4, 10);

    // Continuous DTFT envelope matches identically between 1x and 4x zero-padding
    for (let i = 0; i < base1x.dtftMag.length; i++) {
      expect(pad4x.dtftMag[i]).toBeCloseTo(base1x.dtftMag[i], 10);
    }

    // Verify DFT stems match DTFT values at the shared frequency points (k=0 DC = 6)
    const dcIdx = pad4x.binIndices.indexOf(0);
    expect(pad4x.dftMag[dcIdx]).toBeCloseTo(6, 10);
  });

  it('exhibits Nyquist aliasing when f0 > fs/2 and verifies window taper endpoints & sidelobe reduction', () => {
    const aliased = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2 * pi * 11 * t)',
        numSamples: 32,
        sampleRate: 16, // Nyquist = 8 Hz -> 11 Hz folds to |16 - 11| = 5 Hz
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    expect(Math.abs(aliased.peakFreq)).toBeCloseTo(5, 6);

    const hann = computeWindowWeights('hann', 32);
    expect(hann[0]).toBeCloseTo(0, 10);
    expect(hann[31]).toBeCloseTo(0, 10);
    expect(hann[16]).toBeGreaterThan(0.99);

    // Check weak 8.5 Hz tone dynamic range improvement: non-coherent 6.25 Hz Rect vs Blackman sidelobe suppression
    const twoToneRect = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2 * pi * 6.25 * t) + 0.04 * cos(2 * pi * 8.5 * t)',
        numSamples: 64,
        sampleRate: 32,
        window: 'rect',
        zeroPadFactor: 2,
      })
    );
    const twoToneBlackman = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2 * pi * 6.25 * t) + 0.04 * cos(2 * pi * 8.5 * t)',
        numSamples: 64,
        sampleRate: 32,
        window: 'blackman',
        zeroPadFactor: 2,
      })
    );
    // Check noise floor around f = 11 Hz (far from 6 and 8.5 Hz): Blackman is orders of magnitude cleaner
    const idx11 = twoToneRect.freqAxis.findIndex((f) => Math.abs(f - 11) < 0.1);
    expect(twoToneBlackman.dftMag[idx11] / twoToneBlackman.peakMag).toBeLessThan(
      (twoToneRect.dftMag[idx11] / twoToneRect.peakMag) * 0.05
    );
  });

  it('warns when CT expression contains Dirac delta(t) and round-trips ?dft= URL codec', () => {
    const diracCt = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'delta(t) + rect(t)',
        numSamples: 32,
        sampleRate: 16,
      })
    );
    expect(diracCt.hasDiracInCt).toBe(true);
    expect(diracCt.warnings.some((w) => w.includes('cannot be sampled'))).toBe(true);

    const sample = DFT_PRESETS[1];
    const query = encodeDftToQuery(sample, 'mag-phase', 'db', false);
    const decoded = decodeDftFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.config.domain).toBe(sample.domain);
    expect(decoded!.config.expression).toBe(sample.expression);
    expect(decoded!.config.window).toBe(sample.window);
    expect(decoded!.config.zeroPadFactor).toBe(sample.zeroPadFactor);
    expect(decoded!.magScale).toBe('db');
    expect(decoded!.showEnvelope).toBe(false);
  });

  it('verifies odd & even N bin-centered sinusoids, DC & Nyquist bins, fftshift ordering, and scaleByDt Parseval', () => {
    // Odd N = 15 bin-centered cosine k = 3
    const oddRes = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: 'cos(2 * pi * 3 * n / 15)',
        numSamples: 15,
        nStart: 0,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    expect(oddRes.binIndices).toEqual([-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7]);
    const oddNonZero = oddRes.dftMag.filter((m) => m > 1e-8);
    expect(oddNonZero.length).toBe(2);
    expect(oddRes.dftMag[oddRes.binIndices.indexOf(3)]).toBeCloseTo(7.5, 8);
    expect(oddRes.dftMag[oddRes.binIndices.indexOf(-3)]).toBeCloseTo(7.5, 8);

    // Even N = 16 fftshift ordering, DC bin, and Nyquist bin cos(pi*n)
    const dcRes = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: '1',
        numSamples: 16,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    expect(dcRes.binIndices).toEqual([-8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(dcRes.dftMag[dcRes.binIndices.indexOf(0)]).toBeCloseTo(16, 8);
    expect(dcRes.dftMag.filter((m) => m > 1e-8).length).toBe(1);

    const nyqRes = evaluateDft(
      makeDft({
        domain: 'dt',
        expression: 'cos(pi * n)',
        numSamples: 16,
        window: 'rect',
        zeroPadFactor: 1,
        centered: true,
      })
    );
    expect(nyqRes.dftMag[nyqRes.binIndices.indexOf(-8)]).toBeCloseTo(16, 8);
    expect(nyqRes.dftMag.filter((m) => m > 1e-8).length).toBe(1);

    // Parseval with scaleByDt = true in CT mode
    const scaledCt = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'exp(-t^2)',
        numSamples: 32,
        sampleRate: 8,
        window: 'hann',
        zeroPadFactor: 2,
        scaleByDt: true,
      })
    );
    expect(scaledCt.windowedTimeEnergy).toBeCloseTo(scaledCt.dftParsevalEnergy, 8);
  });

  it('handles edge cases: single-sample DFT, empty expression, 1/n, sinc(0), and NaN counts', () => {
    const single = computeArbitraryDft([3], [-2], 1);
    expect(single.re[0]).toBeCloseTo(3, 10);
    expect(single.im[0]).toBeCloseTo(-2, 10);

    const empty = evaluateDft(makeDft({ domain: 'dt', expression: '' }));
    expect(empty.error).toBeDefined();

    const divZero = evaluateDft(
      makeDft({ domain: 'dt', expression: '1/n', numSamples: 16, nStart: -8 })
    );
    expect(divZero.dftMag.every((v) => Number.isFinite(v))).toBe(true);

    const sincZero = evaluateDft(
      makeDft({ domain: 'dt', expression: 'sinc(n)', numSamples: 16, nStart: 0 })
    );
    expect(sincZero.dftMag[0]).toBeCloseTo(1, 8);

    const nanCfg = evaluateDft(
      makeDft({
        domain: 'ct',
        expression: 'cos(2*pi*2*t)',
        numSamples: Number.NaN,
        zeroPadFactor: Number.NaN,
        sampleRate: Number.NaN,
      })
    );
    expect(nanCfg.error).toBeUndefined();
    expect(nanCfg.nFft).toBeGreaterThanOrEqual(4);
    expect(nanCfg.dftMag.every((v) => Number.isFinite(v))).toBe(true);
  });
});
