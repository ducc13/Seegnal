import { describe, expect, it } from 'vitest';
import {
  CTFT_PRESETS,
  evaluateCtft,
  matchAnalyticCtft,
  type CtftConfig,
} from '../core/signal/ctft';
import { decodeCtftFromQuery, encodeCtftToQuery } from '../core/signal/urlCodec';

function makeCtft(overrides: Partial<CtftConfig>): CtftConfig {
  return {
    ...CTFT_PRESETS[0],
    id: 'test-ctft',
    name: 'Test CTFT',
    params: [],
    ...overrides,
  };
}

describe('CTFT engine & analytic Fourier transform pairs', () => {
  it('verifies rect(t/W) ↔ W*sinc(W*f) for numerical quadrature and analytic match', () => {
    const res = evaluateCtft(
      makeCtft({
        expression: 'rect(t / W)',
        tMin: -5,
        tMax: 5,
        numSamples: 2001,
        freqUnit: 'hz',
        fMin: -4,
        fMax: 4,
        numFreqPoints: 321,
        params: [{ name: 'W', value: 2, min: 0.25, max: 4, step: 0.05 }],
      })
    );

    expect(res.analytic).toBeDefined();
    expect(res.isTruncatedWarning).toBe(false);
    expect(res.isAliasedWarning).toBe(false);

    const atFreq = (fTarget: number) => {
      const idx = res.freqHzValues.findIndex((f) => Math.abs(f - fTarget) < 1e-6);
      return {
        numRe: res.numRe[idx],
        numIm: res.numIm[idx],
        numMag: res.numMag[idx],
        anaRe: res.analytic!.re[idx],
        anaIm: res.analytic!.im[idx],
      };
    };

    // At f = 0: W * sinc(0) = 2
    const dc = atFreq(0);
    expect(dc.anaRe).toBeCloseTo(2, 6);
    expect(dc.numRe).toBeCloseTo(2, 2);
    expect(dc.numIm).toBeCloseTo(0, 6);

    // Zero crossings at f = ±0.5, ±1.0 Hz when W = 2
    const z1 = atFreq(0.5);
    expect(z1.anaRe).toBeCloseTo(0, 6);
    expect(z1.numMag).toBeLessThan(0.01);

    const z2 = atFreq(1.0);
    expect(z2.anaRe).toBeCloseTo(0, 6);
    expect(z2.numMag).toBeLessThan(0.01);

    // Negative first sidelobe around f = 0.75 Hz: 2 * sinc(1.5) = -4 / (3*pi)
    const lobe = atFreq(0.75);
    const expectedLobe = -4 / (3 * Math.PI);
    expect(lobe.anaRe).toBeCloseTo(expectedLobe, 6);
    expect(lobe.numRe).toBeCloseTo(expectedLobe, 2);
  });

  it('obeys time-shift invariance for |X(f)| and linear phase shift e^(-j 2pi f t0)', () => {
    const centered = evaluateCtft(
      makeCtft({
        expression: 'rect(t / 2)',
        tMin: -5,
        tMax: 5,
        numSamples: 2001,
        fMin: -3,
        fMax: 3,
        numFreqPoints: 301,
      })
    );
    const shifted = evaluateCtft(
      makeCtft({
        expression: 'rect((t - 1.25) / 2)',
        tMin: -5,
        tMax: 5,
        numSamples: 2001,
        fMin: -3,
        fMax: 3,
        numFreqPoints: 301,
      })
    );

    expect(shifted.analytic).toBeDefined();
    // |X(f)| unchanged across the entire frequency window
    for (let k = 0; k < centered.numMag.length; k++) {
      expect(shifted.numMag[k]).toBeCloseTo(centered.numMag[k], 2);
      expect(shifted.analytic!.mag[k]).toBeCloseTo(centered.analytic!.mag[k], 10);
    }

    // Check phase at f = 0.2 Hz: rect(t/2) is positive real (phase 0), delayed by 1.25s => -2*pi*0.2*1.25 = -pi/2
    const idx = shifted.freqHzValues.findIndex((f) => Math.abs(f - 0.2) < 1e-6);
    expect(shifted.analytic!.phase[idx]).toBeCloseTo(-Math.PI / 2, 6);
    expect(shifted.numPhase[idx]).toBeCloseTo(-Math.PI / 2, 2);
  });

  it('matches tri(t) ↔ sinc(f)^2 and sinc(B*t) ↔ (1/|B|)*rect(f/B) with discontinuity breaks', () => {
    const triRes = evaluateCtft(
      makeCtft({
        expression: 'tri(t)',
        tMin: -4,
        tMax: 4,
        numSamples: 1601,
        fMin: -3,
        fMax: 3,
        numFreqPoints: 301,
      })
    );
    const tri05 = triRes.freqHzValues.findIndex((f) => Math.abs(f - 0.5) < 1e-6);
    const expectedTri05 = (Math.sin(Math.PI * 0.5) / (Math.PI * 0.5)) ** 2;
    expect(triRes.analytic!.re[tri05]).toBeCloseTo(expectedTri05, 6);
    expect(triRes.numRe[tri05]).toBeCloseTo(expectedTri05, 3);

    const sincRes = evaluateCtft(
      makeCtft({
        expression: 'sinc(2 * t)',
        tMin: -6,
        tMax: 6,
        numSamples: 1601,
        fMin: -3,
        fMax: 3,
        numFreqPoints: 301,
      })
    );
    expect(sincRes.analytic).toBeDefined();
    // Analytic brick-wall: 0.5 inside |f| < 1, 0 outside |f| > 1, breaks around ±1 Hz
    const fIn = sincRes.freqHzValues.findIndex((f) => Math.abs(f - 0.5) < 1e-6);
    const fOut = sincRes.freqHzValues.findIndex((f) => Math.abs(f - 1.5) < 1e-6);
    expect(sincRes.analytic!.re[fIn]).toBeCloseTo(0.5, 6);
    expect(sincRes.analytic!.re[fOut]).toBeCloseTo(0, 6);
    expect(sincRes.analytic!.magDiscontinuityIndices.length).toBeGreaterThanOrEqual(2);
    expect(sincRes.isTruncatedWarning).toBe(true);
  });

  it('computes causal exponential 1/(a + jω) and Playground damped cosine in ω and Hz', () => {
    const expOmega = evaluateCtft(
      makeCtft({
        expression: 'exp(-a * t) * u(t)',
        tMin: -1,
        tMax: 12,
        numSamples: 2001,
        freqUnit: 'omega',
        fMin: -2,
        fMax: 2,
        numFreqPoints: 401,
        params: [{ name: 'a', value: 2, min: 0.2, max: 5, step: 0.1 }],
      })
    );

    expect(expOmega.analytic).toBeDefined();
    // Probe at ω ≈ 2 rad/s (corner frequency ω = a): |X| = 1 / (2*sqrt(2)), phase = -pi/4
    const fAtW2 = 2 / (2 * Math.PI);
    let bestIdx = 0;
    let bestDiff = Infinity;
    expOmega.freqHzValues.forEach((f, i) => {
      const d = Math.abs(f - fAtW2);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    });
    const wVal = expOmega.freqValues[bestIdx];
    const expectedRe = 2 / (4 + wVal * wVal);
    const expectedIm = -wVal / (4 + wVal * wVal);
    expect(expOmega.analytic!.re[bestIdx]).toBeCloseTo(expectedRe, 6);
    expect(expOmega.analytic!.im[bestIdx]).toBeCloseTo(expectedIm, 6);
    expect(expOmega.numRe[bestIdx]).toBeCloseTo(expectedRe, 2);
    expect(expOmega.numIm[bestIdx]).toBeCloseTo(expectedIm, 2);

    // Playground default: exp(-a*t) * cos(2*pi*f*t) * u(t)
    const damped = evaluateCtft(
      makeCtft({
        expression: 'exp(-a*t) * cos(2*pi*f*t) * u(t)',
        tMin: -1,
        tMax: 10,
        numSamples: 2001,
        freqUnit: 'hz',
        fMin: -4,
        fMax: 4,
        numFreqPoints: 401,
        params: [
          { name: 'a', value: 1.2, min: 0.1, max: 4, step: 0.1 },
          { name: 'f', value: 1.5, min: 0.2, max: 4, step: 0.1 },
        ],
      })
    );
    expect(damped.analytic).toBeDefined();
    const peakIdx = damped.freqHzValues.findIndex((f) => Math.abs(f - 1.5) < 1e-6);
    expect(damped.numRe[peakIdx]).toBeCloseTo(damped.analytic!.re[peakIdx], 2);
    expect(damped.numIm[peakIdx]).toBeCloseTo(damped.analytic!.im[peakIdx], 2);
  });

  it('matches Gaussian and two-sided exponential pairs and preserves Parseval energy', () => {
    const gauss = evaluateCtft(
      makeCtft({
        expression: 'exp(-2 * t^2)',
        tMin: -5,
        tMax: 5,
        numSamples: 1501,
        freqUnit: 'hz',
        fMin: -4,
        fMax: 4,
        numFreqPoints: 401,
      })
    );
    expect(gauss.analytic).toBeDefined();
    const dcIdx = gauss.freqHzValues.findIndex((f) => Math.abs(f) < 1e-6);
    expect(gauss.analytic!.re[dcIdx]).toBeCloseTo(Math.sqrt(Math.PI / 2), 6);
    expect(gauss.numRe[dcIdx]).toBeCloseTo(Math.sqrt(Math.PI / 2), 4);
    // Parseval's theorem: time energy == spectral energy
    expect(gauss.freqWindowEnergy).toBeCloseTo(gauss.timeRegularEnergy, 3);

    const twoSided = evaluateCtft(
      makeCtft({
        expression: 'exp(-2 * abs(t))',
        tMin: -8,
        tMax: 8,
        numSamples: 2001,
        freqUnit: 'hz',
        fMin: -4,
        fMax: 4,
        numFreqPoints: 401,
      })
    );
    expect(twoSided.analytic).toBeDefined();
    const f1Idx = twoSided.freqHzValues.findIndex((f) => Math.abs(f - 1) < 1e-6);
    const expectedTwoSided = 4 / (4 + (2 * Math.PI) ** 2);
    expect(twoSided.analytic!.re[f1Idx]).toBeCloseTo(expectedTwoSided, 6);
    expect(twoSided.numRe[f1Idx]).toBeCloseTo(expectedTwoSided, 3);
  });

  it('transforms time-domain Dirac impulses analytically and handles spectral Dirac scaling in Hz vs ω', () => {
    const timeDirac = evaluateCtft(
      makeCtft({
        expression: '2 * delta(t - 1.5)',
        tMin: -4,
        tMax: 4,
        numSamples: 500,
        fMin: -2,
        fMax: 2,
        numFreqPoints: 201,
      })
    );
    expect(timeDirac.xDiracs).toHaveLength(1);
    expect(timeDirac.analytic).toBeDefined();
    for (let k = 0; k < timeDirac.numMag.length; k++) {
      expect(timeDirac.numMag[k]).toBeCloseTo(2, 6);
      expect(timeDirac.analytic!.mag[k]).toBeCloseTo(2, 6);
    }

    const cosHz = matchAnalyticCtft('cos(2 * pi * 2 * t)', {});
    expect(cosHz).not.toBeNull();
    expect(cosHz!.hasSpectralImpulses).toBe(true);
    expect(cosHz!.spectralDiracsHz).toHaveLength(2);
    expect(cosHz!.spectralDiracsHz.map((d) => d.positionHz).sort((a, b) => a - b)).toEqual([-2, 2]);
    expect(cosHz!.spectralDiracsHz[0].re).toBeCloseTo(0.5, 8);

    const cosOmega = evaluateCtft(
      makeCtft({
        expression: 'cos(2 * pi * 2 * t)',
        tMin: -4,
        tMax: 4,
        freqUnit: 'omega',
        fMin: -4,
        fMax: 4,
      })
    );
    expect(cosOmega.analytic!.spectralDiracs[0].mag).toBeCloseTo(Math.PI, 6);

    const sinHz = matchAnalyticCtft('sin(2 * pi * 2 * t)', {});
    expect(sinHz).not.toBeNull();
    const posTone = sinHz!.spectralDiracsHz.find((d) => d.positionHz > 0)!;
    const negTone = sinHz!.spectralDiracsHz.find((d) => d.positionHz < 0)!;
    expect(posTone.im).toBeCloseTo(-0.5, 8);
    expect(negTone.im).toBeCloseTo(0.5, 8);

    const combined = matchAnalyticCtft('rect(t - 1) + 2*delta(t)', {});
    expect(combined).not.toBeNull();
    expect(combined!.latexHz).toContain('+ 2');
    expect(combined!.latexHz).not.toContain('2\\cdot 1');
  });

  it('triggers Nyquist aliasing warning when fMax > fs/2 and preserves ?ft= URL round-trip', () => {
    const aliased = evaluateCtft(
      makeCtft({
        expression: 'rect(t)',
        tMin: -5,
        tMax: 5,
        numSamples: 101, // dt = 0.1 -> fs = 10 Hz -> Nyquist = 5 Hz
        fMin: -12,
        fMax: 12,
      })
    );
    expect(aliased.nyquistHz).toBeCloseTo(5, 4);
    expect(aliased.isAliasedWarning).toBe(true);
    expect(aliased.warnings.some((w) => w.includes('Nyquist'))).toBe(true);

    const sample = CTFT_PRESETS[3];
    const query = encodeCtftToQuery(sample, 're-im', false);
    const decoded = decodeCtftFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.config.expression).toBe(sample.expression);
    expect(decoded!.config.freqUnit).toBe('omega');
    expect(decoded!.config.params).toHaveLength(1);
    expect(decoded!.displayMode).toBe('re-im');
    expect(decoded!.showAnalytic).toBe(false);
  });
});
