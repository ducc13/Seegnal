import { describe, expect, it } from 'vitest';
import { bakeSignalParams } from '../core/signal/params';
import { SIGNAL_PRESETS } from '../core/signal/presets';
import { decodeZTransformFromQuery, encodeZTransformToQuery } from '../core/signal/urlCodec';
import {
  Z_PRESETS,
  createDefaultZTransformConfig,
  evaluateZTransform,
  findPolynomialRoots,
  polyCoeffsToZTransform,
  trySignalToZTransform,
  zTransformToSignalExpr,
  type ZTransformConfig,
} from '../core/signal/ztransform';

describe('Z-Transform Engine & ROC Identities', () => {
  it('evaluates 1st-order causal lowpass h[n] and unit-circle BIBO stability', () => {
    const cfg: ZTransformConfig = {
      ...createDefaultZTransformConfig(),
      gain: 1,
      zeros: [],
      poles: [{ id: 'p1', re: 0.75, im: 0, conjugatePair: false }],
      rocMode: 'causal',
      nMin: -3,
      nMax: 10,
    };
    const res = evaluateZTransform(cfg);
    expect(res.isCausal).toBe(true);
    expect(res.isBiboStable).toBe(true);
    expect(res.rocInner).toBeCloseTo(0.75, 5);
    expect(res.rocOuter).toBe(Infinity);

    for (let i = 0; i < res.nValues.length; i++) {
      const n = res.nValues[i];
      const expected = n >= 0 ? Math.pow(0.75, n) : 0;
      expect(res.hRe[i]).toBeCloseTo(expected, 6);
      expect(Math.abs(res.hIm[i])).toBeLessThan(1e-8);
    }

    // |H(1)| = 1 / 0.25 = 4, |H(-1)| = 1 / 1.75
    const dcIdx = res.omegaValues.findIndex((w) => Math.abs(w) < 1e-6);
    expect(res.freqMag[dcIdx]).toBeCloseTo(4, 5);
    expect(res.freqMag[0]).toBeCloseTo(1 / 1.75, 5);
  });

  it('switches the exact same pole p = 1.15 from unstable causal to stable anti-causal left-sided h[n]', () => {
    const base = Z_PRESETS.find((p) => p.id === 'causal-vs-anticausal')!;
    const causalRes = evaluateZTransform(base);
    expect(causalRes.isBiboStable).toBe(false);
    expect(causalRes.isCausal).toBe(true);
    const n4Idx = causalRes.nValues.indexOf(4);
    expect(causalRes.hRe[n4Idx]).toBeCloseTo(Math.pow(1.15, 4), 5);

    const antiRes = evaluateZTransform({ ...base, rocMode: 'anticausal' });
    expect(antiRes.isBiboStable).toBe(true);
    expect(antiRes.isCausal).toBe(false);
    expect(antiRes.rocOuter).toBeCloseTo(1.15, 5);
    for (let i = 0; i < antiRes.nValues.length; i++) {
      const n = antiRes.nValues[i];
      const expected = n <= -1 ? -Math.pow(1.15, n) : 0;
      expect(antiRes.hRe[i]).toBeCloseTo(expected, 5);
    }
  });

  it('computes exact two-sided annular ROC impulse response matching Laurent series sum H(z)', () => {
    const twoSided: ZTransformConfig = {
      ...Z_PRESETS.find((p) => p.id === 'two-sided-annulus')!,
      nMin: -40,
      nMax: 40,
    };
    const res = evaluateZTransform(twoSided);
    expect(res.isCausal).toBe(false);
    expect(res.isBiboStable).toBe(true);
    expect(res.rocInner).toBeCloseTo(0.55, 5);
    expect(res.rocOuter).toBeCloseTo(1.6, 5);

    // Verify sum_{n=-40}^{40} h[n] z^{-n} matches algebraic H(z) at z = 1.0 (inside 0.55 < |z| < 1.6)
    let laurentSum = 0;
    for (let i = 0; i < res.nValues.length; i++) {
      laurentSum += res.hRe[i] * Math.pow(1.0, -res.nValues[i]);
    }
    // H(z) = (1 - 0*z^-1) / ((1 - 0.55 z^-1)(1 - 1.6 z^-1)); at z = 1 => 1 / (0.45 * -0.6)
    const exactH1 = 1 / ((1 - 0.55) * (1 - 1.6));
    expect(laurentSum).toBeCloseTo(exactH1, 5);
  });

  it('handles repeated multiplicity poles for both causal and anti-causal ROCs', () => {
    const doubleCausal: ZTransformConfig = {
      id: 'double-p',
      name: 'Double Pole',
      gain: 1,
      zeros: [],
      poles: [
        { id: 'p1', re: 0.5, im: 0, conjugatePair: false },
        { id: 'p2', re: 0.5, im: 0, conjugatePair: false },
      ],
      rocMode: 'causal',
      rocRingIndex: 0,
      nMin: -2,
      nMax: 8,
    };
    const resC = evaluateZTransform(doubleCausal);
    for (let i = 0; i < resC.nValues.length; i++) {
      const n = resC.nValues[i];
      const expected = n >= 0 ? (n + 1) * Math.pow(0.5, n) : 0;
      expect(resC.hRe[i]).toBeCloseTo(expected, 5);
    }

    const doubleAnti: ZTransformConfig = {
      ...doubleCausal,
      poles: [
        { id: 'p1', re: 2.0, im: 0, conjugatePair: false },
        { id: 'p2', re: 2.0, im: 0, conjugatePair: false },
      ],
      rocMode: 'anticausal',
      nMin: -8,
      nMax: 2,
    };
    const resA = evaluateZTransform(doubleAnti);
    expect(resA.isBiboStable).toBe(true);
    for (let i = 0; i < resA.nValues.length; i++) {
      const n = resA.nValues[i];
      // Anti-causal double pole (1 - p z^-1)^-2 => +(-n - 1) p^n for n <= -2, 0 for n >= -1
      const expected = n <= -2 ? (-n - 1) * Math.pow(2.0, n) : 0;
      expect(resA.hRe[i]).toBeCloseTo(expected, 5);
    }
  });

  it('evaluates FIR Moving Average zeros cleanly with exact finite taps and unit-circle nulls', () => {
    const fir = Z_PRESETS.find((p) => p.id === 'fir-moving-avg')!;
    const res = evaluateZTransform(fir);
    expect(res.isFir).toBe(true);
    expect(res.isBiboStable).toBe(true);
    for (let i = 0; i < res.nValues.length; i++) {
      const n = res.nValues[i];
      const expected = n >= 0 && n <= 3 ? 0.25 : 0;
      expect(res.hRe[i]).toBeCloseTo(expected, 6);
    }
    const piOver2Idx = res.omegaValues.reduce(
      (b, w, idx) => (Math.abs(w - Math.PI / 2) < Math.abs(res.omegaValues[b] - Math.PI / 2) ? idx : b),
      0
    );
    expect(res.freqMag[piOver2Idx]).toBeLessThan(0.02);
  });

  it('round-trips ZTransformConfig cleanly through the ?zt= URL codec', () => {
    const preset = Z_PRESETS[1];
    const query = encodeZTransformToQuery(preset, true);
    expect(query.startsWith('zt=')).toBe(true);

    const decoded = decodeZTransformFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.gain).toBe(preset.gain);
    expect(decoded?.config.poles?.length).toBe(preset.poles.length);
    expect(decoded?.config.zeros?.length).toBe(preset.zeros.length);
    expect(decoded?.config.rocMode).toBe(preset.rocMode);
    expect(decoded?.showDb).toBe(true);
  });

  it('maps causal 1st/2nd-order and anti-causal Playground signals to exact pole–zero models', () => {
    // Default Playground damped cosine with non-degenerate frequency f = 0.2 Hz -> conjugate poles
    const base = {
      ...SIGNAL_PRESETS[0],
      params: [
        { ...SIGNAL_PRESETS[0].params[0], value: 0.25 },
        { ...SIGNAL_PRESETS[0].params[1], value: 0.2 },
      ],
    };
    const match2 = trySignalToZTransform(base);
    expect(match2).not.toBeNull();
    expect(match2?.config.poles).toHaveLength(1);
    expect(match2?.config.poles[0].conjugatePair).toBe(true);
    const eval2 = evaluateZTransform(match2!.config);
    const n3 = eval2.nValues.indexOf(3);
    expect(eval2.hRe[n3]).toBeCloseTo(Math.exp(-0.25 * 3) * Math.cos(2 * Math.PI * 0.2 * 3), 3);

    // 1st-order causal pole 0.75^n * u(n)
    const expDt = {
      ...SIGNAL_PRESETS[0],
      domain: 'dt' as const,
      expression: '2 * 0.75^n * u(n)',
      params: [],
    };
    const match1 = trySignalToZTransform(expDt);
    expect(match1).not.toBeNull();
    expect(match1?.config.gain).toBeCloseTo(2, 4);
    expect(match1?.config.poles[0].re).toBeCloseTo(0.75, 4);

    // Anti-causal left-sided pole -1.2^n * u(-n - 1)
    const antiDt = {
      ...SIGNAL_PRESETS[0],
      domain: 'dt' as const,
      expression: '-1.2^n * u(-n - 1)',
      params: [],
    };
    const matchAnti = trySignalToZTransform(antiDt);
    expect(matchAnti?.config.rocMode).toBe('anticausal');
    expect(matchAnti?.config.poles[0].re).toBeCloseTo(1.2, 4);

    // Normalized sinc(n) crosses zero at all nonzero integers -> exact Kronecker impulse delta[n]
    expect(trySignalToZTransform(SIGNAL_PRESETS[1])?.config.poles).toHaveLength(0);

    // Non-integer-rate sinc(0.3 * t) is non-rational and returns null instead of forcing a bad pole–zero fit
    const nonRationalSinc = {
      ...SIGNAL_PRESETS[1],
      expression: 'sinc(0.3 * t)',
      params: [],
    };
    expect(trySignalToZTransform(nonRationalSinc)).toBeNull();

    // Reverse conversion produces closed-form 0.75^n * u(n) expression & bakes params cleanly
    const back = zTransformToSignalExpr(evaluateZTransform({
      ...createDefaultZTransformConfig(),
      zeros: [],
    }));
    expect(back.isExact).toBe(true);
    expect(back.expression).toBe('0.75^n * u(n)');
    expect(bakeSignalParams('exp(-a*t) * cos(2*pi*f*t)', base.params)).toBe('exp(-0.25*t) * cos(2*pi*0.2*t)');
  });

  it('solves arbitrary difference-equation B(z)/A(z) polynomials into exact poles, zeros, and impulse response', () => {
    // 2nd-order IIR bandpass/resonator: H(z) = (1 - z^-2) / (1 - 1.2 z^-1 + 0.72 z^-2)
    const parsed = polyCoeffsToZTransform({
      bRaw: '1, 0, -1',
      aRaw: '1, -1.2, 0.72',
      rocMode: 'causal',
      rocRingIndex: 0,
      nMin: 0,
      nMax: 8,
    });
    expect(parsed.error).toBeUndefined();
    expect(parsed.config).toBeDefined();

    const evalRes = evaluateZTransform(parsed.config!);
    expect(evalRes.numCoeffs[0]).toBeCloseTo(1, 3);
    expect(evalRes.numCoeffs[1]).toBeCloseTo(0, 3);
    expect(evalRes.numCoeffs[2]).toBeCloseTo(-1, 3);
    expect(evalRes.denCoeffs[0]).toBeCloseTo(1, 3);
    expect(evalRes.denCoeffs[1]).toBeCloseTo(-1.2, 3);
    expect(evalRes.denCoeffs[2]).toBeCloseTo(0.72, 3);

    // Check recurrence h[0] = 1, h[1] = 1.2, h[2] = 1.2*1.2 - 0.72*1 - 1 = -0.28
    expect(evalRes.hRe[0]).toBeCloseTo(1, 3);
    expect(evalRes.hRe[1]).toBeCloseTo(1.2, 3);
    expect(evalRes.hRe[2]).toBeCloseTo(-0.28, 3);

    // Rejects leading zero denominator
    const bad = polyCoeffsToZTransform({
      bRaw: '1, 0',
      aRaw: '0, 1',
      rocMode: 'causal',
      rocRingIndex: 0,
      nMin: 0,
      nMax: 4,
    });
    expect(bad.config).toBeUndefined();
    expect(bad.error).toContain('a[0]');
  });

  it('treats FIR systems as causal regardless of rocMode, gives Entire z-plane for H(z)=K, and warns on unpaired complex roots', () => {
    const firAnti = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      zeros: [{ id: 'z1', re: 0.5, im: 0, conjugatePair: false }],
      poles: [],
      rocMode: 'anticausal',
    });
    expect(firAnti.isCausal).toBe(true);
    expect(firAnti.isBiboStable).toBe(true);
    expect(firAnti.rocLabel).toContain('|z| > 0');

    const pureGain = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      zeros: [],
      poles: [],
      gain: 2.5,
      rocMode: 'causal',
    });
    expect(pureGain.rocLabel).toBe('Entire z-plane');
    expect(pureGain.isCausal).toBe(true);
    expect(pureGain.isBiboStable).toBe(true);

    const unpaired = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      zeros: [],
      poles: [{ id: 'p1', re: 0, im: 0.5, conjugatePair: false }],
      rocMode: 'causal',
    });
    expect(unpaired.warnings.some((w) => /conjugate|complex/i.test(w))).toBe(true);
  });

  it('computes improper anti-causal inverse Z-transform, repeated polynomial roots, and edge cases', () => {
    // H(z) = (1 + 0.9 z^-1) / (1 - 0.75 z^-1) = -1.2 + 2.2 / (1 - 0.75 z^-1)
    // Anti-causal ROC |z| < 0.75: h[0] = -1.2, h[n] = -2.2 * 0.75^n for n <= -1, 0 for n >= 1
    const improperAnti = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      zeros: [{ id: 'z1', re: -0.9, im: 0, conjugatePair: false }],
      poles: [{ id: 'p1', re: 0.75, im: 0, conjugatePair: false }],
      rocMode: 'anticausal',
      nMin: -3,
      nMax: 2,
    });
    expect(improperAnti.hRe[improperAnti.nValues.indexOf(-2)]).toBeCloseTo(-2.2 / (0.75 * 0.75), 4);
    expect(improperAnti.hRe[improperAnti.nValues.indexOf(-1)]).toBeCloseTo(-2.2 / 0.75, 4);
    expect(improperAnti.hRe[improperAnti.nValues.indexOf(0)]).toBeCloseTo(-1.2, 4);
    expect(improperAnti.hRe[improperAnti.nValues.indexOf(1)]).toBeCloseTo(0, 6);

    // Repeated root solver check: (1 - 0.5 w)^2 = 1 - w + 0.25 w^2
    const repeatedRoots = findPolynomialRoots([1, -1, 0.25], 'pole');
    expect(repeatedRoots).toHaveLength(2);
    expect(repeatedRoots[0].re).toBeCloseTo(0.5, 4);
    expect(repeatedRoots[1].re).toBeCloseTo(0.5, 4);

    // Edge cases: gain = 0, single-sample [0, 0], large nMax = 2000
    const zeroGain = evaluateZTransform({ ...createDefaultZTransformConfig(), gain: 0 });
    expect(zeroGain.freqMag.every((v) => v === 0)).toBe(true);
    expect(zeroGain.hRe.every((v) => v === 0)).toBe(true);

    const single = evaluateZTransform({ ...createDefaultZTransformConfig(), nMin: 0, nMax: 0 });
    expect(single.nValues).toEqual([0]);
    expect(single.hRe).toHaveLength(1);

    const largeRange = evaluateZTransform({ ...createDefaultZTransformConfig(), nMin: 0, nMax: 2000 });
    expect(largeRange.nValues.length).toBeGreaterThan(0);
    expect(largeRange.hRe.every((v) => Number.isFinite(v))).toBe(true);

    const nanBounds = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      nMin: Number.NaN,
      nMax: Number.NaN,
      gain: Number.NaN,
    });
    expect(nanBounds.nValues.length).toBeGreaterThan(0);
    expect(nanBounds.hRe.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('computes implicit origin zeros and poles at z = 0 when converting negative powers z^-1 to positive z', () => {
    // H(z) = 1 / (1 - 0.5 z^-1) = z / (z - 0.5) => pole at 0.5 AND 1 zero at z = 0
    const singlePole = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      gain: 1,
      zeros: [],
      poles: [{ id: 'p1', re: 0.5, im: 0, conjugatePair: false }],
      rocMode: 'causal',
    });
    expect(singlePole.originZeroCount).toBe(1);
    expect(singlePole.originPoleCount).toBe(0);

    // H(z) = 1 + 0.5 z^-1 = (z + 0.5) / z => zero at -0.5 AND 1 pole at z = 0
    const singleZero = evaluateZTransform({
      ...createDefaultZTransformConfig(),
      gain: 1,
      zeros: [{ id: 'z1', re: -0.5, im: 0, conjugatePair: false }],
      poles: [],
      rocMode: 'causal',
    });
    expect(singleZero.originZeroCount).toBe(0);
    expect(singleZero.originPoleCount).toBe(1);

    // Balanced numerator & denominator degrees (1st-order lowpass): no origin poles or zeros
    const balanced = evaluateZTransform(Z_PRESETS[0]);
    expect(balanced.originZeroCount).toBe(0);
    expect(balanced.originPoleCount).toBe(0);

    // 4-point FIR moving avg (3 non-zero zeros, 0 non-zero poles) => 3 poles at z = 0
    const fir = evaluateZTransform(Z_PRESETS.find((p) => p.id === 'fir-moving-avg')!);
    expect(fir.originPoleCount).toBe(3);
    expect(fir.originZeroCount).toBe(0);
  });
});
