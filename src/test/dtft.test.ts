import { describe, expect, it } from 'vitest';
import {
  DTFT_PRESETS,
  createDefaultDtftConfig,
  evaluateDtft,
  matchAnalyticDtft,
  type DtftConfig,
} from '../core/signal/dtft';
import { decodeDtftFromQuery, encodeDtftToQuery } from '../core/signal/urlCodec';

describe('DTFT Engine & Analytic Identities', () => {
  it('matches analytic geometric sequence a^n*u[n], verifies 2π-periodicity and Parseval energy', () => {
    const cfg: DtftConfig = {
      ...createDefaultDtftConfig(),
      expression: '0.7^n * u(n)',
      nMin: 0,
      nMax: 80,
      omegaMin: -2 * Math.PI,
      omegaMax: 2 * Math.PI,
      numFreqPoints: 401,
      params: [],
    };
    const res = evaluateDtft(cfg);
    expect(res.error).toBeUndefined();
    expect(res.analytic).toBeDefined();
    expect(res.analytic?.divergesOnUnitCircle).toBeFalsy();

    // DC value 1 / (1 - 0.7) = 10/3 and Nyquist value at pi is 1 / 1.7
    const dcIdx = res.omegaValues.findIndex((w) => Math.abs(w) < 1e-6);
    const piIdx = res.omegaValues.reduce(
      (best, w, i) => (Math.abs(w - Math.PI) < Math.abs(res.omegaValues[best] - Math.PI) ? i : best),
      0
    );
    const negPiIdx = res.omegaValues.reduce(
      (best, w, i) => (Math.abs(w + Math.PI) < Math.abs(res.omegaValues[best] + Math.PI) ? i : best),
      0
    );

    expect(res.analytic!.mag[dcIdx]).toBeCloseTo(1 / 0.3, 4);
    expect(res.analytic!.mag[piIdx]).toBeCloseTo(1 / 1.7, 3);
    // 2π-periodicity: |X(e^{-jπ})| === |X(e^{jπ})| and |X(e^{-j2π})| === |X(e^{j0})|
    expect(res.analytic!.mag[negPiIdx]).toBeCloseTo(res.analytic!.mag[piIdx], 5);
    expect(res.analytic!.mag[0]).toBeCloseTo(res.analytic!.mag[dcIdx], 4);

    // Parseval: activeTimeEnergy ≈ (1/2π) ∫_{-π}^{π} |X(e^{jω̂})|² dω̂
    expect(res.parsevalPeriodEnergy).toBeCloseTo(res.activeTimeEnergy, 3);
  });

  it('matches causal boxcar Dirichlet kernel identically and confirms DFT bins sample the DTFT', () => {
    const cfg: DtftConfig = {
      ...DTFT_PRESETS.find((p) => p.id === 'causal-boxcar')!,
      nMin: 0,
      nMax: 15,
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      numFreqPoints: 401,
    };
    const res = evaluateDtft(cfg);
    expect(res.error).toBeUndefined();
    expect(res.analytic).toBeDefined();

    for (let i = 0; i < res.omegaValues.length; i++) {
      expect(res.numRe[i]).toBeCloseTo(res.analytic!.re[i], 6);
      expect(res.numIm[i]).toBeCloseTo(res.analytic!.im[i], 6);
    }

    // DC peak equals L = 7
    const dcIdx = res.omegaValues.findIndex((w) => Math.abs(w) < 1e-6);
    expect(res.numMag[dcIdx]).toBeCloseTo(7, 6);

    // Overlaid DFT bins must lie right on the continuous analytic DTFT
    expect(res.dftFreqValues.length).toBeGreaterThan(8);
    for (let j = 0; j < res.dftFreqValues.length; j++) {
      const w = res.dftFreqValues[j];
      const nearest = res.omegaValues.reduce(
        (b, ow, idx) => (Math.abs(ow - w) < Math.abs(res.omegaValues[b] - w) ? idx : b),
        0
      );
      if (Math.abs(res.omegaValues[nearest] - w) < 1e-3) {
        expect(res.dftMag[j]).toBeCloseTo(res.numMag[nearest], 2);
      }
    }
  });

  it('transforms discrete normalized sinc B*sinc(B*n) into a 2π-periodic brick-wall lowpass', () => {
    const cfg: DtftConfig = {
      ...DTFT_PRESETS.find((p) => p.id === 'dt-sinc-lowpass')!,
      nMin: -40,
      nMax: 40,
      omegaMin: -2 * Math.PI,
      omegaMax: 2 * Math.PI,
      numFreqPoints: 401,
    };
    const res = evaluateDtft(cfg);
    expect(res.error).toBeUndefined();
    expect(res.analytic).toBeDefined();

    // Passband B = 0.4 -> |ω̂| < 0.4*pi = 1.2566 rad has analytic gain 1, stopband has gain 0, repeating at ±2π
    const passIdx = res.omegaValues.findIndex((w) => Math.abs(w - 0.5) < 0.05);
    const stopIdx = res.omegaValues.findIndex((w) => Math.abs(w - 2.2) < 0.05);
    const copyPassIdx = res.omegaValues.findIndex((w) => Math.abs(w - (2 * Math.PI - 0.4)) < 0.05);

    expect(res.analytic!.mag[passIdx]).toBeCloseTo(1, 5);
    expect(res.numMag[passIdx]).toBeCloseTo(1, 1);
    expect(res.analytic!.mag[stopIdx]).toBeCloseTo(0, 5);
    expect(res.analytic!.mag[copyPassIdx]).toBeCloseTo(1, 5);
  });

  it('produces purely real positive spectra for even two-sided geometric decay a^|n|', () => {
    const cfg: DtftConfig = {
      id: 'even-exp',
      name: 'Two-sided decay',
      expression: '0.6^abs(n)',
      nMin: -35,
      nMax: 35,
      freqUnit: 'rad',
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      params: [],
    };
    const res = evaluateDtft(cfg);
    expect(res.error).toBeUndefined();
    expect(res.analytic).toBeDefined();

    for (let i = 0; i < res.omegaValues.length; i++) {
      expect(Math.abs(res.analytic!.im[i])).toBeLessThan(1e-8);
      expect(res.analytic!.re[i]).toBeGreaterThan(0);
    }

    const dcIdx = res.omegaValues.findIndex((w) => Math.abs(w) < 1e-6);
    expect(res.analytic!.re[dcIdx]).toBeCloseTo((1 + 0.6) / (1 - 0.6), 5);
    expect(res.analytic!.re[0]).toBeCloseTo((1 - 0.6) / (1 + 0.6), 5);
  });

  it('generates 2π-periodic spectral Dirac trains for cosines and warns when |a| >= 1 diverges', () => {
    const cosRes = evaluateDtft(DTFT_PRESETS.find((p) => p.id === 'dt-cosine')!);
    expect(cosRes.analytic?.hasSpectralImpulses).toBe(true);
    // For w0 = 1.2 inside [-2pi, 2pi], impulses sit at -2pi+1.2, -1.2, 1.2, 2pi-1.2
    expect(cosRes.analytic!.spectralDiracs.length).toBe(4);
    expect(cosRes.analytic!.spectralDiracs[1].positionRad).toBeCloseTo(-1.2, 5);
    expect(cosRes.analytic!.spectralDiracs[2].positionRad).toBeCloseTo(1.2, 5);
    expect(cosRes.analytic!.spectralDiracs[3].positionRad).toBeCloseTo(2 * Math.PI - 1.2, 5);

    const divRes = evaluateDtft({
      ...createDefaultDtftConfig(),
      expression: '1.1^n * u(n)',
      nMin: 0,
      nMax: 15,
      params: [],
    });
    expect(divRes.error).toBeUndefined();
    expect(divRes.analytic?.divergesOnUnitCircle).toBe(true);
    expect(divRes.warnings.some((w) => /unit circle|ROC/i.test(w))).toBe(true);
  });

  it('round-trips DtftConfig and view toggles through the ?dtft= URL codec', () => {
    const preset = DTFT_PRESETS[1];
    const query = encodeDtftToQuery(preset, 're-im', false, true);
    expect(query.startsWith('dtft=')).toBe(true);

    const decoded = decodeDtftFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.expression).toBe(preset.expression);
    expect(decoded?.config.nMin).toBe(preset.nMin);
    expect(decoded?.config.nMax).toBe(preset.nMax);
    expect(decoded?.displayMode).toBe('re-im');
    expect(decoded?.showAnalytic).toBe(false);
    expect(decoded?.showDftOverlay).toBe(true);
  });

  it('obeys conjugate symmetry for real signals, 2π periodicity, and shifted sinc phase sign', () => {
    // Real signal Hermitian symmetry: X(-w) = conj(X(w))
    const realSig = evaluateDtft({
      id: 'hermitian-test',
      name: 'Hermitian Test',
      expression: '0.7^n * u(n) + 0.5*delta(n - 2)',
      nMin: 0,
      nMax: 30,
      freqUnit: 'rad',
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      params: [],
    });
    expect(realSig.error).toBeUndefined();
    const len = realSig.omegaValues.length;
    for (let i = 0; i < Math.floor(len / 2); i++) {
      const j = len - 1 - i;
      expect(realSig.omegaValues[i]).toBeCloseTo(-realSig.omegaValues[j], 6);
      expect(realSig.analytic!.re[i]).toBeCloseTo(realSig.analytic!.re[j], 6);
      expect(realSig.analytic!.im[i]).toBeCloseTo(-realSig.analytic!.im[j], 6);
      expect(realSig.numRe[i]).toBeCloseTo(realSig.numRe[j], 6);
      expect(realSig.numIm[i]).toBeCloseTo(-realSig.numIm[j], 6);
    }

    // Shifted discrete sinc: x[n] = sinc(0.4*(n - 2)) -> X(w) = 2.5 * exp(-j*2*w) in passband
    const shiftedSinc = matchAnalyticDtft('sinc(0.4 * (n - 2))', {});
    expect(shiftedSinc).not.toBeNull();
    const vPos = shiftedSinc!.evaluateAtRad(0.4);
    expect(vPos.re).toBeCloseTo(2.5 * Math.cos(-0.8), 6);
    expect(vPos.im).toBeCloseTo(2.5 * Math.sin(-0.8), 6); // negative at w=0.4!
    // Exact 2*pi periodicity even with fractional shift
    const fracSinc = matchAnalyticDtft('sinc(0.4 * (n - 0.5))', {});
    expect(fracSinc).not.toBeNull();
    const f1 = fracSinc!.evaluateAtRad(0.3);
    const f2 = fracSinc!.evaluateAtRad(0.3 + 2 * Math.PI);
    expect(f1.re).toBeCloseTo(f2.re, 6);
    expect(f1.im).toBeCloseTo(f2.im, 6);
  });

  it('produces accurate analytic LaTeX with scalars, shifts, and anti-causal factors', () => {
    const sincScaled = matchAnalyticDtft('0.4 * sinc(0.4 * n)', {});
    expect(sincScaled).not.toBeNull();
    expect(sincScaled!.latexRad).not.toContain('\\frac{1}{0.4}');

    const expScaled = matchAnalyticDtft('3 * 0.7^n * u(n)', {});
    expect(expScaled).not.toBeNull();
    expect(expScaled!.latexRad).toContain('3');

    const negDelta = matchAnalyticDtft('-2 * delta(n - 3)', {});
    expect(negDelta).not.toBeNull();
    expect(negDelta!.latexRad.trim().startsWith('-2')).toBe(true);

    const antiCausal = matchAnalyticDtft('2^n * u(-n - 1)', {});
    expect(antiCausal).not.toBeNull();
    // Sum for n <= -1: 2^(-1)*e^{jw} / (1 - 0.5*e^{jw}) = 0.5 * e^{jw} / (1 - 0.5*e^{jw})
    expect(antiCausal!.evaluateAtRad(0).re).toBeCloseTo(1, 6); // 0.5 / (1 - 0.5) = 1
    expect(antiCausal!.latexRad).toContain('0.5');
    expect(antiCausal!.latexRad).toContain('e^{j');
  });

  it('handles edge cases: empty expression, 1/n, sinc(0), single sample nMin=nMax=0, and NaN bounds', () => {
    const empty = evaluateDtft({ ...createDefaultDtftConfig(), expression: '' });
    expect(empty.error).toBeDefined();

    const divZero = evaluateDtft({
      ...createDefaultDtftConfig(),
      expression: '1/n',
      nMin: -2,
      nMax: 2,
      params: [],
    });
    expect(divZero.numMag.every((v) => Number.isFinite(v))).toBe(true);

    const singleSample = evaluateDtft({
      ...createDefaultDtftConfig(),
      expression: '5 * sinc(n)',
      nMin: 0,
      nMax: 0,
      params: [],
    });
    expect(singleSample.nValues).toEqual([0]);
    expect(singleSample.xRe).toEqual([5]);
    expect(singleSample.numRe.every((v) => Math.abs(v - 5) < 1e-6)).toBe(true);

    const nanBounds = evaluateDtft({
      ...createDefaultDtftConfig(),
      nMin: Number.NaN,
      nMax: Number.NaN,
      omegaMin: Number.NaN,
      omegaMax: Number.NaN,
    });
    expect(nanBounds.error).toBeUndefined();
    expect(nanBounds.nValues).toEqual([]);
  });

  it('verifies cos((2*pi - w0)*n) === cos(w0*n) and folding across pi for dt-cosine', () => {
    const preset = DTFT_PRESETS.find((p) => p.id === 'dt-cosine')!;
    const w0Slider = preset.params.find((p) => p.name === 'w0')!;
    expect(w0Slider.max).toBeGreaterThanOrEqual(6.2);

    const wHigh = 4.2; // > pi, folds back to 2*pi - 4.2 ≈ 2.083185
    const wFold = 2 * Math.PI - wHigh;
    const highRes = evaluateDtft({
      ...preset,
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      params: [{ ...w0Slider, value: wHigh }],
    });
    const foldRes = evaluateDtft({
      ...preset,
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      params: [{ ...w0Slider, value: wFold }],
    });

    for (let i = 0; i < highRes.nValues.length; i++) {
      expect(highRes.xRe[i]).toBeCloseTo(foldRes.xRe[i], 10);
    }
    for (let i = 0; i < highRes.numRe.length; i++) {
      expect(highRes.numRe[i]).toBeCloseTo(foldRes.numRe[i], 10);
      expect(highRes.numIm[i]).toBeCloseTo(foldRes.numIm[i], 10);
    }
    expect(highRes.analytic!.spectralDiracs.map((d) => d.positionRad).sort((a, b) => a - b)).toEqual([
      expect.closeTo(-wFold, 5),
      expect.closeTo(wFold, 5),
    ]);
  });
});
