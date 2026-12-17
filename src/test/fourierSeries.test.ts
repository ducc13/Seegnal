import { describe, expect, it } from 'vitest';
import {
  FOURIER_PRESETS,
  createDefaultFourierSeriesConfig,
  evaluateFourierSeries,
} from '../core/signal/fourierSeries';
import { decodeFourierSeriesFromQuery, encodeFourierSeriesToQuery } from '../core/signal/urlCodec';

describe('Fourier Series Engine & Analytic Harmonics', () => {
  it('computes exact odd square-wave harmonics and Gibbs ~8.95% peak overshoot', () => {
    const sq = {
      ...FOURIER_PRESETS.find((p) => p.id === 'square-gibbs')!,
      harmonics: 25,
    };
    const res = evaluateFourierSeries(sq);
    expect(res.error).toBeUndefined();

    // DC & even sine/cosine terms must vanish; b_k = 4/(pi * k) for odd k
    expect(Math.abs(res.aK[0])).toBeLessThan(1e-4);
    expect(Math.abs(res.bK[2])).toBeLessThan(1e-4);
    expect(res.bK[1]).toBeCloseTo(4 / Math.PI, 2);
    expect(res.bK[3]).toBeCloseTo(4 / (3 * Math.PI), 2);
    expect(res.bK[5]).toBeCloseTo(4 / (5 * Math.PI), 2);

    // Classic Gibbs peak ~1.179 near jump edges => max overshoot > 0.14
    const peak = Math.max(...res.sNRe);
    expect(peak).toBeGreaterThan(1.14);
    expect(peak).toBeLessThan(1.22);

    // Parseval energy conservation across [-N..N]
    expect(res.capturedPercent).toBeGreaterThan(96);
    expect(res.capturedPower).toBeLessThanOrEqual(res.totalPeriodPower + 1e-4);
  });

  it('matches analytic D*sinc(k*D) line spectrum for periodic rectangular pulse train', () => {
    const pulse = FOURIER_PRESETS.find((p) => p.id === 'pulse-train')!; // D = 0.25, T0 = 2
    const res = evaluateFourierSeries(pulse);
    expect(res.error).toBeUndefined();

    // c_0 = D = 0.25, c_k = D * sinc(k * D), vanishing at k = 4, 8, 12
    const zeroIdx = res.kComplex.indexOf(0);
    expect(res.cRe[zeroIdx]).toBeCloseTo(0.25, 2);
    expect(res.cMag[res.kComplex.indexOf(4)]).toBeLessThan(0.01);
    expect(res.cMag[res.kComplex.indexOf(8)]).toBeLessThan(0.01);
    expect(res.cMag[res.kComplex.indexOf(1)]).toBeCloseTo(0.25 * (Math.sin(Math.PI * 0.25) / (Math.PI * 0.25)), 2);
  });

  it('matches triangle wave fast 1/k^2 cosine convergence (> 99.7% power in 7 harmonics)', () => {
    const tri = FOURIER_PRESETS.find((p) => p.id === 'triangle-fast')!;
    const res = evaluateFourierSeries(tri);
    expect(res.error).toBeUndefined();

    // Exact: a_1 = 8 / pi^2, a_3 = 8 / (9 * pi^2), all b_k = 0
    expect(res.aK[1]).toBeCloseTo(8 / (Math.PI * Math.PI), 2);
    expect(res.aK[3]).toBeCloseTo(8 / (9 * Math.PI * Math.PI), 2);
    expect(Math.abs(res.bK[1])).toBeLessThan(1e-4);
    expect(res.capturedPercent).toBeGreaterThan(99.7);
    expect(res.rmse).toBeLessThan(0.03);
  });

  it('handles full-wave rectifier |sin(pi*t)| exact DC 2/pi and even cosine terms', () => {
    const fw = FOURIER_PRESETS.find((p) => p.id === 'full-wave-rectifier')!;
    const res = evaluateFourierSeries(fw);
    expect(res.error).toBeUndefined();
    expect(res.aK[0]).toBeCloseTo(2 / Math.PI, 3);
    expect(res.aK[1]).toBeCloseTo(-4 / (3 * Math.PI), 3);
    expect(res.aK[2]).toBeCloseTo(-4 / (15 * Math.PI), 3);
  });

  it('round-trips FourierSeriesConfig cleanly through the ?fser= URL codec', () => {
    const cfg = createDefaultFourierSeriesConfig();
    cfg.harmonics = 19;
    const q = encodeFourierSeriesToQuery(cfg, 'trig');
    expect(q.startsWith('fser=')).toBe(true);

    const decoded = decodeFourierSeriesFromQuery(`?${q}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.expression).toBe(cfg.expression);
    expect(decoded?.config.harmonics).toBe(19);
    expect(decoded?.basisMode).toBe('trig');
  });

  it('computes exact trig coefficients for complex signals Re{S_N(t)} = a0 + sum(a_k cos + b_k sin)', () => {
    const cfg = {
      ...createDefaultFourierSeriesConfig(),
      expression: 'exp(j*pi*t)',
      period: 2,
      tStart: -1,
      harmonics: 5,
    };
    const res = evaluateFourierSeries(cfg);
    expect(res.error).toBeUndefined();
    // exp(j*pi*t) = c_1 e^{j pi t} with c_1 = 1, c_{-1} = 0
    const idxPos1 = res.kComplex.indexOf(1);
    const idxNeg1 = res.kComplex.indexOf(-1);
    expect(res.cRe[idxPos1]).toBeCloseTo(1, 3);
    expect(res.cRe[idxNeg1]).toBeCloseTo(0, 3);
    // Real part is cos(pi*t), so a_1 = Re(c_1 + c_{-1}) = 1 (NOT 2*Re(c_1) = 2), b_1 = 0
    expect(res.aK[1]).toBeCloseTo(1, 3);
    expect(Math.abs(res.bK[1])).toBeLessThan(1e-3);

    // Purely imaginary j*sin(pi*t) has zero real part => all trig aK, bK for Re{x(t)} must be 0
    const imagRes = evaluateFourierSeries({
      ...cfg,
      expression: 'j*sin(pi*t)',
    });
    expect(imagRes.aK.every((v) => Math.abs(v) < 1e-3)).toBe(true);
    expect(imagRes.bK.every((v) => Math.abs(v) < 1e-3)).toBe(true);
  });

  it('maintains ~9% Gibbs overshoot across increasing N near square jump', () => {
    for (const N of [15, 25, 45]) {
      const sq = {
        ...FOURIER_PRESETS.find((p) => p.id === 'square-gibbs')!,
        harmonics: N,
      };
      const res = evaluateFourierSeries(sq);
      const peak = Math.max(...res.sNRe);
      const overshootFraction = (peak - 1) / 2; // jump is from -1 to +1 (height 2), Wilbraham-Gibbs ~ 0.0895 of jump (17.9% of step 1 -> ~0.179 peak above +1)
      expect(overshootFraction).toBeGreaterThan(0.08);
      expect(overshootFraction).toBeLessThan(0.105);
    }
  });

  it('handles edge cases: empty expression, 1/t, sinc(t), harmonics=1, and NaN period/harmonics', () => {
    const empty = evaluateFourierSeries({ ...createDefaultFourierSeriesConfig(), expression: '' });
    expect(empty.error).toBeDefined();

    const divZero = evaluateFourierSeries({ ...createDefaultFourierSeriesConfig(), expression: '1/t', period: 2, tStart: -1, harmonics: 5 });
    expect(divZero.sNRe.every((v) => Number.isFinite(v))).toBe(true);

    const sincWave = evaluateFourierSeries({ ...createDefaultFourierSeriesConfig(), expression: 'sinc(t)', period: 2, tStart: -1, harmonics: 5 });
    expect(sincWave.error).toBeUndefined();
    expect(sincWave.xRe[sincWave.tValues.findIndex((t) => Math.abs(t) < 1e-2)]).toBeGreaterThan(0.99);

    const minHarm = evaluateFourierSeries({ ...createDefaultFourierSeriesConfig(), harmonics: 1 });
    expect(minHarm.error).toBeUndefined();
    expect(minHarm.kComplex).toEqual([-1, 0, 1]);

    const nanCfg = evaluateFourierSeries({
      ...createDefaultFourierSeriesConfig(),
      period: Number.NaN,
      tStart: Number.NaN,
      harmonics: Number.NaN,
    });
    expect(nanCfg.error).toBeUndefined();
    expect(nanCfg.kComplex.length).toBeGreaterThanOrEqual(3);
    expect(nanCfg.tValues.length).toBeGreaterThan(0);
    expect(nanCfg.sNRe.every((v) => Number.isFinite(v))).toBe(true);
  });
});
