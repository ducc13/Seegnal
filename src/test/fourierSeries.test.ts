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
});
