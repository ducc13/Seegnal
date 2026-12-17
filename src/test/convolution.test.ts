import { describe, expect, it } from 'vitest';
import {
  CONVOLUTION_PRESETS,
  evaluateConvolution,
  evaluateConvolutionFrame,
  suggestConvolutionWindows,
  type ConvolutionConfig,
} from '../core/signal/convolution';
import { decodeConvolutionFromQuery, encodeConvolutionToQuery } from '../core/signal/urlCodec';

function makeConv(overrides: Partial<ConvolutionConfig>): ConvolutionConfig {
  return {
    ...CONVOLUTION_PRESETS[0],
    id: 'test-conv',
    name: 'Test Convolution',
    ...overrides,
  };
}

describe('Convolution engine analytic identities', () => {
  it('convolves rect(t) * rect(t) = tri(t)', () => {
    const res = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: 'rect(t)',
        hExpression: 'rect(t)',
        tMin: -2,
        tMax: 2,
        tauMin: -3,
        tauMax: 3,
        ctGridSteps: 800,
        ctOutSteps: 41,
      })
    );

    // t = -2, ..., 2 with 41 points -> step = 0.1
    const findAt = (tTarget: number) => {
      const idx = res.outAxis.findIndex((t) => Math.abs(t - tTarget) < 1e-6);
      return res.yRe[idx];
    };

    expect(findAt(-1.5)).toBeCloseTo(0, 2);
    expect(findAt(-1)).toBeCloseTo(0, 2);
    expect(findAt(-0.5)).toBeCloseTo(0.5, 2);
    expect(findAt(0)).toBeCloseTo(1, 2);
    expect(findAt(0.5)).toBeCloseTo(0.5, 2);
    expect(findAt(1)).toBeCloseTo(0, 2);
    expect(findAt(1.5)).toBeCloseTo(0, 2);
  });

  it('computes causal RC step response u(t) * (exp(-t) * u(t)) = (1 - exp(-t)) * u(t)', () => {
    const res = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: 'u(t)',
        hExpression: 'exp(-t) * u(t)',
        tMin: -1,
        tMax: 3,
        tauMin: -2,
        tauMax: 6,
        ctGridSteps: 800,
        ctOutSteps: 41,
      })
    );

    const findAt = (tTarget: number) => {
      const idx = res.outAxis.findIndex((t) => Math.abs(t - tTarget) < 1e-6);
      return res.yRe[idx];
    };

    expect(findAt(-0.5)).toBeCloseTo(0, 2);
    expect(findAt(1)).toBeCloseTo(1 - Math.exp(-1), 2);
    expect(findAt(2)).toBeCloseTo(1 - Math.exp(-2), 2);
    expect(res.warnings.some((w) => w.includes('non-zero'))).toBe(true);
  });

  it('applies exact Dirac sifting for tri(t) * (1.5 * delta(t - 1.5)) and delta * delta', () => {
    const res = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: 'tri(t)',
        hExpression: '1.5 * delta(t - 1.5)',
        tMin: -1,
        tMax: 4,
        tauMin: -3,
        tauMax: 3,
        ctOutSteps: 51,
      })
    );

    const findAt = (tTarget: number) => {
      const idx = res.outAxis.findIndex((t) => Math.abs(t - tTarget) < 1e-6);
      return res.yRe[idx];
    };

    expect(findAt(0.5)).toBeCloseTo(0, 8);
    expect(findAt(1.0)).toBeCloseTo(0.75, 8);
    expect(findAt(1.5)).toBeCloseTo(1.5, 8);
    expect(findAt(2.0)).toBeCloseTo(0.75, 8);
    expect(findAt(2.5)).toBeCloseTo(0, 8);

    const impulseConv = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: '2 * delta(t - 1)',
        hExpression: '-0.5 * delta(t + 0.5)',
        tMin: -2,
        tMax: 2,
        tauMin: -3,
        tauMax: 3,
      })
    );
    expect(impulseConv.yDiracs).toHaveLength(1);
    expect(impulseConv.yDiracs[0].position).toBeCloseTo(0.5, 10);
    expect(impulseConv.yDiracs[0].weight).toBeCloseTo(-1, 10);
  });

  it('computes exact discrete-time convolution sum and obeys commutativity', () => {
    const aFirst = evaluateConvolution(
      makeConv({
        domain: 'dt',
        xExpression: 'u(n) - u(n - 3)',
        hExpression: 'u(n) - u(n - 3)',
        nMin: -1,
        nMax: 5,
        kMin: -2,
        kMax: 8,
      })
    );
    // n = [-1, 0, 1, 2, 3, 4, 5] -> [0, 1, 2, 3, 2, 1, 0]
    expect(aFirst.yRe).toEqual([0, 1, 2, 3, 2, 1, 0]);

    const xThenH = evaluateConvolution(
      makeConv({
        domain: 'dt',
        xExpression: 'u(n) - u(n - 4)',
        hExpression: '(0.5^n) * u(n)',
        nMin: -1,
        nMax: 8,
        kMin: -5,
        kMax: 15,
      })
    );
    const hThenX = evaluateConvolution(
      makeConv({
        domain: 'dt',
        xExpression: '(0.5^n) * u(n)',
        hExpression: 'u(n) - u(n - 4)',
        nMin: -1,
        nMax: 8,
        kMin: -5,
        kMax: 15,
      })
    );

    xThenH.yRe.forEach((val, i) => {
      expect(val).toBeCloseTo(hThenX.yRe[i], 10);
    });
  });

  it('breaks both jump edges cleanly even when h(t - tau) lands directly on rect midpoint 0.5', () => {
    const res = evaluateConvolution(CONVOLUTION_PRESETS[0]);
    // At t = -0.35 on tau ∈ [-3, 3] with dtau = 0.0075, tau = 0.15 lands exactly on h = rect(-0.5) = 0.5
    const frame = evaluateConvolutionFrame(res, -0.35);
    const midIdx = res.tauValues.findIndex((tau) => Math.abs(tau - 0.15) < 1e-9);
    expect(midIdx).toBeGreaterThan(1);
    expect(frame.hShiftedRe[midIdx]).toBe(0.5);
    // Both sides of the midpoint must break with null (indices midIdx and midIdx + 1)
    expect(frame.hDiscontinuityIndices).toContain(midIdx);
    expect(frame.hDiscontinuityIndices).toContain(midIdx + 1);
  });

  it('matches instantaneous frame evaluation against the full convolution curve', () => {
    const res = evaluateConvolution(CONVOLUTION_PRESETS[0]);
    const tProbe = 0;
    const idx = res.outAxis.findIndex((t) => Math.abs(t - tProbe) < 1e-6);
    const frame = evaluateConvolutionFrame(res, tProbe);
    expect(frame.yAtCursorRe).toBeCloseTo(res.yRe[idx], 8);

    const dtRes = evaluateConvolution(CONVOLUTION_PRESETS[4]);
    const dtFrame = evaluateConvolutionFrame(dtRes, 2);
    const dtIdx = dtRes.outAxis.indexOf(2);
    expect(dtFrame.yAtCursorRe).toBeCloseTo(dtRes.yRe[dtIdx], 10);
  });

  it('auto-fits windows for far-shifted pulses, delayed Dirac impulses, causal tails, and DT shifts', () => {
    // Shifted rect(t - 8) * rect(t): output lives on [7, 9]
    const shiftedBox = suggestConvolutionWindows('ct', 'rect(t - 8)', 'rect(t)');
    expect(shiftedBox).not.toBeNull();
    expect(shiftedBox!.tauMin).toBeLessThanOrEqual(7);
    expect(shiftedBox!.tauMax).toBeGreaterThanOrEqual(9);
    expect(shiftedBox!.tMin).toBeLessThanOrEqual(7);
    expect(shiftedBox!.tMax).toBeGreaterThanOrEqual(9);
    expect(shiftedBox!.suggestedCursor).toBeCloseTo(8, 1);

    // Delayed Dirac: rect(t) * delta(t - 10) -> output centered at t = 10
    const delayedDirac = suggestConvolutionWindows('ct', 'rect(t)', 'delta(t - 10)');
    expect(delayedDirac).not.toBeNull();
    expect(delayedDirac!.tMin).toBeLessThanOrEqual(9.5);
    expect(delayedDirac!.tMax).toBeGreaterThanOrEqual(10.5);
    expect(delayedDirac!.suggestedCursor).toBeCloseTo(10, 1);

    // Delayed DT pulse: (u(n - 10) - u(n - 13)) * (u(n) - u(n - 2)) -> output on [10, 13]
    const shiftedDt = suggestConvolutionWindows('dt', 'u(n - 10) - u(n - 13)', 'u(n) - u(n - 2)');
    expect(shiftedDt).not.toBeNull();
    expect(shiftedDt!.kMin).toBeLessThanOrEqual(10);
    expect(shiftedDt!.kMax).toBeGreaterThanOrEqual(12);
    expect(shiftedDt!.nMin).toBeLessThanOrEqual(10);
    expect(shiftedDt!.nMax).toBeGreaterThanOrEqual(13);
  });

  it('round-trips ConvolutionConfig and cursor through URL query encoding', () => {
    const sample = CONVOLUTION_PRESETS[1];
    const query = encodeConvolutionToQuery(sample, 0.75);
    const decoded = decodeConvolutionFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.config.domain).toBe(sample.domain);
    expect(decoded!.config.xExpression).toBe(sample.xExpression);
    expect(decoded!.config.hExpression).toBe(sample.hExpression);
    expect(decoded!.config.tauMin).toBe(sample.tauMin);
    expect(decoded!.config.tauMax).toBe(sample.tauMax);
    expect(decoded!.cursor).toBeCloseTo(0.75, 4);
  });

  it('satisfies commutativity, associativity, delta identity, and N+M-1 support length', () => {
    // CT commutativity: rect(t) * tri(t - 0.5) === tri(t - 0.5) * rect(t)
    const ctA = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: 'rect(t)',
        hExpression: 'tri(t - 0.5)',
        tMin: -2,
        tMax: 3,
        tauMin: -3,
        tauMax: 3,
        ctGridSteps: 600,
        ctOutSteps: 51,
      })
    );
    const ctB = evaluateConvolution(
      makeConv({
        domain: 'ct',
        xExpression: 'tri(t - 0.5)',
        hExpression: 'rect(t)',
        tMin: -2,
        tMax: 3,
        tauMin: -3,
        tauMax: 3,
        ctGridSteps: 600,
        ctOutSteps: 51,
      })
    );
    for (let i = 0; i < ctA.outAxis.length; i++) {
      expect(ctA.yRe[i]).toBeCloseTo(ctB.yRe[i], 2);
    }

    // DT commutativity, delta identity, and support length N + M - 1
    // x[n] of length N = 3 on [0, 2], h[n] of length M = 4 on [1, 4]
    const dtDelta = evaluateConvolution(
      makeConv({
        domain: 'dt',
        xExpression: 'delta(n) + 2*delta(n-1) - delta(n-2)',
        hExpression: 'delta(n)',
        nMin: -2,
        nMax: 6,
        kMin: -2,
        kMax: 6,
      })
    );
    expect(dtDelta.yRe[dtDelta.outAxis.indexOf(0)]).toBe(1);
    expect(dtDelta.yRe[dtDelta.outAxis.indexOf(1)]).toBe(2);
    expect(dtDelta.yRe[dtDelta.outAxis.indexOf(2)]).toBe(-1);
    expect(dtDelta.yRe[dtDelta.outAxis.indexOf(3)]).toBe(0);

    const xExpr = 'u(n) - u(n - 3)'; // N = 3 (n = 0, 1, 2)
    const hExpr = 'u(n - 1) - u(n - 5)'; // M = 4 (n = 1, 2, 3, 4)
    const dtFwd = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: xExpr, hExpression: hExpr, nMin: -1, nMax: 8, kMin: -1, kMax: 8 })
    );
    const dtRev = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: hExpr, hExpression: xExpr, nMin: -1, nMax: 8, kMin: -1, kMax: 8 })
    );
    expect(dtFwd.yRe).toEqual(dtRev.yRe);
    const nonZeroSupport = dtFwd.yRe.filter((v) => Math.abs(v) > 1e-12);
    expect(nonZeroSupport.length).toBe(3 + 4 - 1); // N + M - 1 = 6

    // DT associativity: (x * h1) * h2 === x * (h1 * h2)
    // x = [1, 2], h1 = [1, -1, 1], h2 = [2, 1]
    const h1Expr = 'delta(n) - delta(n-1) + delta(n-2)';
    const h2Expr = '2*delta(n) + delta(n-1)';
    const xh1 = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: 'delta(n) + 2*delta(n-1)', hExpression: h1Expr, nMin: 0, nMax: 5, kMin: 0, kMax: 5 })
    );
    const h1h2 = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: h1Expr, hExpression: h2Expr, nMin: 0, nMax: 5, kMin: 0, kMax: 5 })
    );
    const xh1Expr = xh1.outAxis
      .map((n, i) => `(${xh1.yRe[i]})*delta(n-${n})`)
      .join(' + ');
    const h1h2Expr = h1h2.outAxis
      .map((n, i) => `(${h1h2.yRe[i]})*delta(n-${n})`)
      .join(' + ');
    const leftAssoc = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: xh1Expr, hExpression: h2Expr, nMin: 0, nMax: 5, kMin: 0, kMax: 5 })
    );
    const rightAssoc = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: 'delta(n) + 2*delta(n-1)', hExpression: h1h2Expr, nMin: 0, nMax: 5, kMin: 0, kMax: 5 })
    );
    expect(leftAssoc.yRe).toEqual(rightAssoc.yRe);

    // CT associativity: (rect * rect) * rect === rect * (rect * rect) -> tri * rect
    const triConvRect = evaluateConvolution(
      makeConv({ domain: 'ct', xExpression: 'tri(t)', hExpression: 'rect(t)', tMin: -2, tMax: 2, tauMin: -3, tauMax: 3, ctGridSteps: 600, ctOutSteps: 41 })
    );
    const rectConvTri = evaluateConvolution(
      makeConv({ domain: 'ct', xExpression: 'rect(t)', hExpression: 'tri(t)', tMin: -2, tMax: 2, tauMin: -3, tauMax: 3, ctGridSteps: 600, ctOutSteps: 41 })
    );
    for (let i = 0; i < triConvRect.outAxis.length; i++) {
      expect(triConvRect.yRe[i]).toBeCloseTo(rectConvTri.yRe[i], 2);
    }
  });

  it('handles edge cases: empty expression, 1/t, sinc(0), single DT sample, and NaN grid counts', () => {
    const empty = evaluateConvolution(makeConv({ domain: 'ct', xExpression: '' }));
    expect(empty.xError).toBeDefined();

    const divZero = evaluateConvolution(
      makeConv({ domain: 'ct', xExpression: '1/t', hExpression: 'rect(t)', tMin: -1, tMax: 1, tauMin: -1, tauMax: 1, ctGridSteps: 100, ctOutSteps: 41 })
    );
    expect(divZero.yRe.every((v) => Number.isFinite(v))).toBe(true);

    const sincAtZero = evaluateConvolution(
      makeConv({ domain: 'ct', xExpression: 'sinc(t)', hExpression: 'delta(t)', tMin: -1, tMax: 1, tauMin: -2, tauMax: 2, ctOutSteps: 41 })
    );
    expect(sincAtZero.yRe[sincAtZero.outAxis.findIndex((t) => Math.abs(t) < 1e-6)]).toBeCloseTo(1, 6);

    const singleDt = evaluateConvolution(
      makeConv({ domain: 'dt', xExpression: '3*delta(n)', hExpression: '2*delta(n)', nMin: 0, nMax: 0, kMin: 0, kMax: 0 })
    );
    expect(singleDt.outAxis).toEqual([0]);
    expect(singleDt.yRe).toEqual([6]);

    const nanGrid = evaluateConvolution(
      makeConv({ domain: 'ct', xExpression: 'rect(t)', hExpression: 'rect(t)', ctGridSteps: Number.NaN, ctOutSteps: Number.NaN })
    );
    expect(nanGrid.xError).toBeUndefined();
    expect(nanGrid.outAxis.length).toBeGreaterThanOrEqual(41);
    expect(nanGrid.yRe.every((v) => Number.isFinite(v))).toBe(true);
  });
});
