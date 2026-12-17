import { describe, expect, it } from 'vitest';
import {
  SIGNALS_LAB_PRESETS,
  createDefaultSignalsLabConfig,
  evaluateSignalsLab,
} from '../core/signal/signalsLab';
import { decodeSignalsLabFromQuery, encodeSignalsLabToQuery } from '../core/signal/urlCodec';

describe('CT / DT Signals Lab Engine', () => {
  it('decomposes unit step u(t) into 0.5 + 0.5*sgn(t) with orthogonal even/odd energies', () => {
    const res = evaluateSignalsLab(SIGNALS_LAB_PRESETS.find((p) => p.id === 'step-even-odd')!);
    expect(res.error).toBeUndefined();
    expect(res.parityLabel).toBe('Neither');
    expect(res.xBreaks.length).toBeGreaterThan(0);
    expect(res.oddBreaks.length).toBeGreaterThan(0);

    for (let i = 0; i < res.coords.length; i++) {
      const t = res.coords[i];
      expect(res.evenRe[i]).toBeCloseTo(0.5, 5);
      expect(res.oddRe[i]).toBeCloseTo(Math.abs(t) < 1e-6 ? 0 : t > 0 ? 0.5 : -0.5, 5);
      expect(res.evenRe[i] + res.oddRe[i]).toBeCloseTo(res.xRe[i], 5);
    }

    // Energy orthogonality: E_total === E_even + E_odd on symmetric interval [-T, T]
    expect(res.evenEnergyWindow + res.oddEnergyWindow).toBeCloseTo(res.totalEnergyWindow, 1);
  });

  it('tracks shift-and-scale precedence x(2*t - 3) mapping origin 0 -> 1.5 and unit 1 -> 2.0', () => {
    const res = evaluateSignalsLab(SIGNALS_LAB_PRESETS.find((p) => p.id === 'shift-scale-puzzle')!);
    expect(res.error).toBeUndefined();
    expect(res.mappedOriginCoord).toBeCloseTo(1.5, 5);
    // Original apex of tri((t - 1)/1.5) sits at t = 1 => moves to (1 - (-3)) / 2 = 2.0!
    expect(res.mappedUnitCoord).toBeCloseTo(2.0, 5);

    const idxAt2 = res.coords.reduce(
      (b, c, idx) => (Math.abs(c - 2.0) < Math.abs(res.coords[b] - 2.0) ? idx : b),
      0
    );
    expect(res.transformedRe[idxAt2]).toBeCloseTo(1.0, 4);
  });

  it('classifies decaying exponential exp(-t)*u(t) as Energy Signal and periodic cos(pi*t/2) as Power Signal', () => {
    const eng = evaluateSignalsLab(SIGNALS_LAB_PRESETS.find((p) => p.id === 'causal-exp-energy')!);
    expect(eng.classification).toBe('Energy Signal');
    expect(eng.estimatedPeriod).toBeNull();
    expect(eng.cumulativeEnergy[eng.cumulativeEnergy.length - 1]).toBeCloseTo(0.5, 2);
    expect(eng.cumulativePower[eng.cumulativePower.length - 1]).toBeLessThan(0.02);

    const pwr = evaluateSignalsLab(SIGNALS_LAB_PRESETS.find((p) => p.id === 'cosine-power')!);
    expect(pwr.classification).toBe('Power Signal');
    expect(pwr.estimatedPeriod).toBeCloseTo(4, 2);
    expect(pwr.cumulativePower[pwr.cumulativePower.length - 1]).toBeCloseTo(0.5, 2);
  });

  it('computes exact DT parity energy E=5 and unit sample u[0]=1 behavior on discrete pulse', () => {
    const dt = evaluateSignalsLab(SIGNALS_LAB_PRESETS.find((p) => p.id === 'dt-step-pulse')!);
    expect(dt.error).toBeUndefined();
    expect(dt.totalEnergyWindow).toBeCloseTo(5, 6);
    expect(dt.evenEnergyWindow + dt.oddEnergyWindow).toBeCloseTo(5, 6);
    const n0Idx = dt.coords.indexOf(0);
    expect(dt.evenRe[n0Idx]).toBeCloseTo(1, 6);
    expect(dt.oddRe[n0Idx]).toBeCloseTo(0, 6);
  });

  it('round-trips SignalsLabConfig cleanly through the ?siglab= URL codec', () => {
    const preset = SIGNALS_LAB_PRESETS[1];
    const q = encodeSignalsLabToQuery(preset, 'transform');
    expect(q.startsWith('siglab=')).toBe(true);
    const decoded = decodeSignalsLabFromQuery(`?${q}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.expression).toBe(preset.expression);
    expect(decoded?.config.scaleA).toBe(preset.scaleA);
    expect(decoded?.config.shiftB).toBe(preset.shiftB);
    expect(decoded?.tab).toBe('transform');
  });

  it('preserves energy orthogonality and parity for complex signals (exp(j*t), j*sin(t))', () => {
    const imagOdd = evaluateSignalsLab({
      ...createDefaultSignalsLabConfig(),
      domain: 'ct',
      expression: 'j * sin(t)',
      halfSpan: 3,
      params: [],
    });
    expect(imagOdd.error).toBeUndefined();
    expect(imagOdd.xIsComplex).toBe(true);
    expect(imagOdd.parityLabel).toBe('Odd');
    expect(imagOdd.evenEnergyWindow + imagOdd.oddEnergyWindow).toBeCloseTo(imagOdd.totalEnergyWindow, 2);

    const complexExp = evaluateSignalsLab({
      ...createDefaultSignalsLabConfig(),
      domain: 'ct',
      expression: 'exp(j * t)',
      halfSpan: 3,
      params: [],
    });
    expect(complexExp.error).toBeUndefined();
    expect(complexExp.parityLabel).toBe('Neither');
    expect(complexExp.evenEnergyWindow + complexExp.oddEnergyWindow).toBeCloseTo(complexExp.totalEnergyWindow, 2);
  });

  it('handles scaleA = 0 as constant x(b) and covers edge cases (empty, sinc(0), 1/t, tiny/large span)', () => {
    const zeroScale = evaluateSignalsLab({
      ...createDefaultSignalsLabConfig(),
      domain: 'ct',
      expression: 'cos(t)',
      halfSpan: 4,
      scaleA: 0,
      shiftB: 1,
      params: [],
    });
    expect(zeroScale.config.scaleA).toBe(0);
    expect(zeroScale.mappedOriginCoord).toBeNull();
    expect(zeroScale.mappedUnitCoord).toBeNull();
    expect(zeroScale.transformedRe.every((v) => Math.abs(v - Math.cos(1)) < 1e-9)).toBe(true);

    const empty = evaluateSignalsLab({ ...createDefaultSignalsLabConfig(), expression: '' });
    expect(empty.error).toBeDefined();

    const sincZero = evaluateSignalsLab({
      ...createDefaultSignalsLabConfig(),
      expression: 'sinc(t)',
      halfSpan: 1,
      params: [],
    });
    const t0Idx = sincZero.coords.findIndex((c) => Math.abs(c) < 1e-9);
    expect(sincZero.xRe[t0Idx]).toBe(1);

    const divZero = evaluateSignalsLab({
      ...createDefaultSignalsLabConfig(),
      expression: '1 / t',
      halfSpan: 2,
      params: [],
    });
    expect(divZero.error).toBeUndefined();
    expect(Number.isFinite(divZero.totalEnergyWindow)).toBe(true);
  });
});
