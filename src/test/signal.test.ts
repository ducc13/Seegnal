import { describe, expect, it } from 'vitest';
import { MAX_SAMPLES } from '../core/math/conventions';
import { evaluateSignal, splitAtDiscontinuities } from '../core/signal/evaluate';
import { computeSignalProperties } from '../core/signal/properties';
import { combineExpressions, transformExpression } from '../core/signal/operations';
import { createDefaultSignal } from '../core/signal/presets';
import type { SignalDefinition } from '../core/signal/types';
import { decodeSignalFromQuery, encodeSignalToQuery } from '../core/signal/urlCodec';

function makeSig(overrides: Partial<SignalDefinition>): SignalDefinition {
  return {
    ...createDefaultSignal(),
    id: 'test',
    name: 'Test',
    params: [],
    ...overrides,
  };
}

describe('Signal built-ins and analytic properties', () => {
  it('evaluates normalized sinc(t) = sin(pi*t)/(pi*t)', () => {
    const res = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'sinc(t)', tMin: -1, tMax: 1, numSamples: 5 })
    );
    // t = [-1, -0.5, 0, 0.5, 1]
    expect(res.re[0]).toBeCloseTo(0, 10);
    expect(res.re[1]).toBeCloseTo(2 / Math.PI, 10);
    expect(res.re[2]).toBe(1);
    expect(res.re[3]).toBeCloseTo(2 / Math.PI, 10);
    expect(res.re[4]).toBeCloseTo(0, 10);
  });

  it('evaluates rect(t), tri(t), sgn(t), ramp(t), and CT vs DT unit step u', () => {
    const rectRes = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'rect(t)', tMin: -1, tMax: 1, numSamples: 5 })
    );
    // t = [-1, -0.5, 0, 0.5, 1]
    expect(rectRes.re).toEqual([0, 0.5, 1, 0.5, 0]);

    const triRes = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'tri(t)', tMin: -1, tMax: 1, numSamples: 5 })
    );
    expect(triRes.re[0]).toBeCloseTo(0, 10);
    expect(triRes.re[1]).toBeCloseTo(0.5, 10);
    expect(triRes.re[2]).toBeCloseTo(1, 10);

    const ctStep = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'u(t)', tMin: -1, tMax: 1, numSamples: 3 })
    );
    expect(ctStep.re).toEqual([0, 0.5, 1]);

    const dtStep = evaluateSignal(
      makeSig({ domain: 'dt', expression: 'u(n)', nMin: -1, nMax: 1 })
    );
    expect(dtStep.re).toEqual([0, 1, 1]);

    const sgnRamp = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'sgn(t) + ramp(t)', tMin: -1, tMax: 1, numSamples: 3 })
    );
    expect(sgnRamp.re).toEqual([-1, 0, 2]);
  });

  it('evaluates DT Kronecker delta(n) and symbolic CT Dirac delta(t)', () => {
    const dtDelta = evaluateSignal(
      makeSig({ domain: 'dt', expression: '3*delta(n - 2)', nMin: 0, nMax: 4 })
    );
    expect(dtDelta.re).toEqual([0, 0, 3, 0, 0]);

    const ctDirac = evaluateSignal(
      makeSig({
        domain: 'ct',
        expression: '2*delta(t - 1.5) + delta(2*t - 2)',
        tMin: -1,
        tMax: 3,
        numSamples: 101,
      })
    );
    expect(ctDirac.diracs).toHaveLength(2);
    expect(ctDirac.diracs[0].position).toBeCloseTo(1.5, 10);
    expect(ctDirac.diracs[0].weight).toBeCloseTo(2, 10);
    // Scaling property: delta(2t - 2) = (1/2) delta(t - 1)
    expect(ctDirac.diracs[1].position).toBeCloseTo(1, 10);
    expect(ctDirac.diracs[1].weight).toBeCloseTo(0.5, 10);
    // Sampled curve does not blow up to Infinity
    expect(ctDirac.re.every((v) => v === 0)).toBe(true);
  });

  it('detects jump discontinuities and splits traces with null', () => {
    const res = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'u(t)', tMin: -1, tMax: 1, numSamples: 100 })
    );
    expect(res.discontinuityIndices.length).toBeGreaterThan(0);
    const split = splitAtDiscontinuities(res.xValues, res.re, res.discontinuityIndices);
    expect(split.y).toContain(null);
  });

  it('supports complex-valued signals', () => {
    const res = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'exp(j*2*pi*t)', tMin: 0, tMax: 1, numSamples: 5 })
    );
    expect(res.isComplex).toBe(true);
    // At t = 0.25 (index 1): exp(j*pi/2) = j
    expect(res.re[1]).toBeCloseTo(0, 10);
    expect(res.im[1]).toBeCloseTo(1, 10);
  });

  it('caps excessive sample counts and warns the user', () => {
    const res = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'sin(t)', tMin: 0, tMax: 10, numSamples: 50000 })
    );
    expect(res.cappedSampleCount).toBe(true);
    expect(res.xValues.length).toBe(MAX_SAMPLES);
    expect(res.warnings.some((w) => w.includes('capped'))).toBe(true);
  });
});

describe('Signal operations and URL codec', () => {
  it('combines and transforms expressions accurately', () => {
    expect(combineExpressions('u(t)', 'cos(t)', 'multiply')).toBe('(u(t)) * (cos(t))');
    expect(combineExpressions('u(t)', 'sin(t)', 'add')).toBe('(u(t)) + (sin(t))');

    const tf = transformExpression('rect(t)', 'ct', {
      amplitudeScale: 2,
      timeScale: 3,
      timeShift: 1,
      timeReverse: true,
    });
    expect(tf).toBe('2*(rect((-3*t - 1)))');
  });

  it('round-trips a SignalDefinition through URL query encoding', () => {
    const original = createDefaultSignal();
    const query = encodeSignalToQuery(original);
    const decoded = decodeSignalFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.domain).toBe(original.domain);
    expect(decoded!.expression).toBe(original.expression);
    expect(decoded!.tMin).toBe(original.tMin);
    expect(decoded!.tMax).toBe(original.tMax);
    expect(decoded!.params).toEqual(original.params);
  });

  it('computes analytic energy, power, symmetry, and causality over the visible window', () => {
    // Unit rect(t) on [-2, 2]: exact energy = 1, power = 0.25, even symmetry
    const rectSig = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'rect(t)', tMin: -2, tMax: 2, numSamples: 2001 })
    );
    const rectProps = computeSignalProperties(rectSig)!;
    expect(rectProps.energy).toBeCloseTo(1, 2);
    expect(rectProps.power).toBeCloseTo(0.25, 2);
    expect(rectProps.symmetry).toBe('even');
    expect(rectProps.isCausal).toBe(false);

    // Pure sine over [-1, 1]: odd symmetry
    const sineSig = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'sin(2*pi*t)', tMin: -1, tMax: 1, numSamples: 401 })
    );
    expect(computeSignalProperties(sineSig)!.symmetry).toBe('odd');

    // Discrete geometric decay (0.5^n)*u(n) on [-3, 30]: causal, energy sum -> 4/3
    const dtGeom = evaluateSignal(
      makeSig({ domain: 'dt', expression: '(0.5^n)*u(n)', nMin: -3, nMax: 30 })
    );
    const dtProps = computeSignalProperties(dtGeom)!;
    expect(dtProps.isCausal).toBe(true);
    expect(dtProps.energy).toBeCloseTo(4 / 3, 6);

    // Dirac signal flags idealized infinite impulse energy while keeping finite regular energy
    const diracSig = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'delta(t)', tMin: -1, tMax: 1, numSamples: 101 })
    );
    const diracProps = computeSignalProperties(diracSig)!;
    expect(diracProps.hasImpulseEnergy).toBe(true);
    expect(diracProps.symmetry).toBe('even');
  });

  it('handles edge cases: empty expression, t=0 in sinc, division by zero, NaN/Infinity, single sample, and NaN numSamples', () => {
    const emptyRes = evaluateSignal(makeSig({ domain: 'ct', expression: '   ' }));
    expect(emptyRes.error).toBeDefined();
    expect(emptyRes.xValues).toEqual([]);

    const divZero = evaluateSignal(
      makeSig({ domain: 'ct', expression: '1 / t', tMin: -1, tMax: 1, numSamples: 3 })
    );
    expect(divZero.re[1]).toBeNaN();
    expect(divZero.warnings.some((w) => /NaN or Infinity/i.test(w))).toBe(true);

    const singleDt = evaluateSignal(
      makeSig({ domain: 'dt', expression: 'sinc(n)', nMin: 0, nMax: 0 })
    );
    expect(singleDt.xValues).toEqual([0]);
    expect(singleDt.re).toEqual([1]);
    expect(computeSignalProperties(singleDt)?.energy).toBe(1);

    const nanSamples = evaluateSignal(
      makeSig({ domain: 'ct', expression: 'sinc(t)', tMin: -1, tMax: 1, numSamples: Number.NaN })
    );
    expect(nanSamples.error).toBeUndefined();
    expect(nanSamples.xValues.length).toBeGreaterThanOrEqual(2);
    expect(nanSamples.re.every((v) => Number.isFinite(v))).toBe(true);
  });
});
