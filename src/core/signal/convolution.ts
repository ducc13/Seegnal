import { compileSignalExpression, type CompiledSignalExpr, type DiracImpulse, type ParseErrorWithHint, type SignalDomain } from '../math/parser';
import type { SignalMetadata } from './types';

export interface ConvolutionConfig {
  id: string;
  name: string;
  domain: SignalDomain;
  xExpression: string;
  hExpression: string;
  tMin: number;
  tMax: number;
  tauMin: number;
  tauMax: number;
  nMin: number;
  nMax: number;
  kMin: number;
  kMax: number;
  initialCursor: number;
  ctGridSteps?: number;
  ctOutSteps?: number;
  metadata?: SignalMetadata;
}

export interface ConvolutionResult {
  config: ConvolutionConfig;
  /** Integration / summation axis: tau values (CT) or k integers (DT) */
  tauValues: number[];
  xRe: number[];
  xIm: number[];
  xDiscontinuityIndices: number[];
  xDiracs: DiracImpulse[];
  hDiracs: DiracImpulse[];
  /** Output axis: t values (CT) or n integers (DT) */
  outAxis: number[];
  yRe: number[];
  yIm: number[];
  yDiscontinuityIndices: number[];
  yDiracs: DiracImpulse[];
  isComplex: boolean;
  warnings: string[];
  dtau: number;
  xError?: ParseErrorWithHint;
  hError?: ParseErrorWithHint;
  compiledX?: CompiledSignalExpr;
  compiledH?: CompiledSignalExpr;
}

export interface ConvolutionFrame {
  cursor: number;
  hShiftedRe: number[];
  hShiftedIm: number[];
  hDiscontinuityIndices: number[];
  hShiftedDiracs: DiracImpulse[];
  prodRe: number[];
  prodIm: number[];
  prodDiscontinuityIndices: number[];
  yAtCursorRe: number;
  yAtCursorIm: number;
}

function formatDiracLabel(weight: number, pos: number, domain: SignalDomain): string {
  const sym = domain === 'ct' ? 't' : 'n';
  const absW = Math.abs(weight);
  const sign = weight < 0 ? '-' : '';
  const wPrefix = Math.abs(absW - 1) < 1e-6 ? sign : `${Number(weight.toFixed(3))}·`;
  if (Math.abs(pos) < 1e-6) return `${wPrefix}δ(${sym})`;
  const posStr = Number(Math.abs(pos).toFixed(3));
  const op = pos > 0 ? '-' : '+';
  return `${wPrefix}δ(${sym} ${op} ${posStr})`;
}

function detectJumps(values: number[], hasDiscontinuitySource: boolean): number[] {
  if (!hasDiscontinuitySource || values.length <= 3) return [];
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const range = Math.max(1e-6, maxVal - minVal);
  const jumpThreshold = Math.max(0.15 * range, 0.25);
  const breakSet = new Set<number>();

  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    const curr = values[i];
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;

    // 1. Direct single-step jump across adjacent samples
    const diff = Math.abs(curr - prev);
    if (diff >= jumpThreshold) {
      const leftSlope = i >= 2 && Number.isFinite(values[i - 2]) ? Math.abs(prev - values[i - 2]) : 0;
      const rightSlope = i + 1 < values.length && Number.isFinite(values[i + 1]) ? Math.abs(values[i + 1] - curr) : 0;
      if (diff > 3 * Math.max(leftSlope, rightSlope, 1e-4)) {
        breakSet.add(i);
        continue;
      }
    }

    // 2. Exact-midpoint jump (e.g. [0, 0.5, 1] when a sample lands on u(0)=0.5 or rect(±0.5)=0.5)
    if (i + 1 < values.length && Number.isFinite(values[i + 1])) {
      const next = values[i + 1];
      const twoStepDiff = Math.abs(next - prev);
      const sameDirection = (curr - prev) * (next - curr) > 0;
      if (sameDirection && twoStepDiff >= jumpThreshold) {
        const leftOuter = i >= 2 && Number.isFinite(values[i - 2]) ? Math.abs(prev - values[i - 2]) : 0;
        const rightOuter =
          i + 2 < values.length && Number.isFinite(values[i + 2]) ? Math.abs(values[i + 2] - next) : 0;
        if (twoStepDiff > 3 * Math.max(leftOuter, rightOuter, 1e-4)) {
          breakSet.add(i);
          breakSet.add(i + 1);
        }
      }
    }
  }
  return Array.from(breakSet).sort((a, b) => a - b);
}

/**
 * Evaluates full convolution y(t) = (x * h)(t) over a finite integration/summation window
 * using compiled AST-validated Math.js functions and analytical Dirac delta sifting.
 */
export function evaluateConvolution(config: ConvolutionConfig): ConvolutionResult {
  const { domain, xExpression, hExpression } = config;
  const xCompiledRes = compileSignalExpression(xExpression, domain, {});
  const hCompiledRes = compileSignalExpression(hExpression, domain, {});

  if (xCompiledRes.error || hCompiledRes.error || !xCompiledRes.compiled || !hCompiledRes.compiled) {
    return {
      config,
      tauValues: [],
      xRe: [],
      xIm: [],
      xDiscontinuityIndices: [],
      xDiracs: xCompiledRes.compiled?.diracs ?? [],
      hDiracs: hCompiledRes.compiled?.diracs ?? [],
      outAxis: [],
      yRe: [],
      yIm: [],
      yDiscontinuityIndices: [],
      yDiracs: [],
      isComplex: false,
      warnings: [],
      dtau: 1,
      xError: xCompiledRes.error,
      hError: hCompiledRes.error,
    };
  }

  const compiledX = xCompiledRes.compiled;
  const compiledH = hCompiledRes.compiled;
  const warnings = [...compiledX.warnings, ...compiledH.warnings];
  const emptyParams: Record<string, number> = {};

  if (domain === 'ct') {
    const tauStart = Math.min(config.tauMin, config.tauMax);
    const tauEnd = Math.max(config.tauMin, config.tauMax);
    const tStart = Math.min(config.tMin, config.tMax);
    const tEnd = Math.max(config.tMin, config.tMax);

    if (tauEnd <= tauStart || tEnd <= tStart) {
      return {
        config,
        tauValues: [],
        xRe: [],
        xIm: [],
        xDiscontinuityIndices: [],
        xDiracs: compiledX.diracs,
        hDiracs: compiledH.diracs,
        outAxis: [],
        yRe: [],
        yIm: [],
        yDiscontinuityIndices: [],
        yDiracs: [],
        isComplex: false,
        warnings: [...warnings, 'Time and integration windows must have max > min.'],
        dtau: 1,
      };
    }

    const nTauIntervals = Math.max(80, Math.min(1200, Math.floor(config.ctGridSteps ?? 800)));
    const nOutPoints = Math.max(41, Math.min(601, Math.floor(config.ctOutSteps ?? 241)));

    const dtau = (tauEnd - tauStart) / nTauIntervals;
    const tauValues: number[] = [];
    const xRe: number[] = [];
    const xIm: number[] = [];

    for (let i = 0; i <= nTauIntervals; i++) {
      const tau = i === nTauIntervals ? tauEnd : tauStart + i * dtau;
      tauValues.push(tau);
      const val = compiledX.evaluateAt(tau, emptyParams);
      xRe.push(Number.isFinite(val.re) ? val.re : 0);
      xIm.push(Number.isFinite(val.im) ? val.im : 0);
    }

    const outAxis: number[] = [];
    const yRe: number[] = [];
    const yIm: number[] = [];
    const dtOut = (tEnd - tStart) / (nOutPoints - 1);

    for (let m = 0; m < nOutPoints; m++) {
      const t = m === nOutPoints - 1 ? tEnd : tStart + m * dtOut;
      outAxis.push(t);

      let sumRe = 0;
      let sumIm = 0;
      for (let i = 0; i <= nTauIntervals; i++) {
        const tau = tauValues[i];
        const hVal = compiledH.evaluateAt(t - tau, emptyParams);
        const hr = Number.isFinite(hVal.re) ? hVal.re : 0;
        const hi = Number.isFinite(hVal.im) ? hVal.im : 0;
        const weight = i === 0 || i === nTauIntervals ? 0.5 : 1;
        sumRe += weight * (xRe[i] * hr - xIm[i] * hi) * dtau;
        sumIm += weight * (xRe[i] * hi + xIm[i] * hr) * dtau;
      }

      // Sifting property: w * delta(tau - a) * h(t - tau) -> w * h(t - a)
      for (const dx of compiledX.diracs) {
        const hVal = compiledH.evaluateAt(t - dx.position, emptyParams);
        if (Number.isFinite(hVal.re)) sumRe += dx.weight * hVal.re;
        if (Number.isFinite(hVal.im)) sumIm += dx.weight * hVal.im;
      }
      // Commutative sifting: v * x(tau) * delta(t - tau - b) -> v * x(t - b)
      for (const dh of compiledH.diracs) {
        const xVal = compiledX.evaluateAt(t - dh.position, emptyParams);
        if (Number.isFinite(xVal.re)) sumRe += dh.weight * xVal.re;
        if (Number.isFinite(xVal.im)) sumIm += dh.weight * xVal.im;
      }

      yRe.push(sumRe);
      yIm.push(sumIm);
    }

    // Dirac * Dirac impulses appear at sums of impulse locations
    const yDiracs: DiracImpulse[] = [];
    for (const dx of compiledX.diracs) {
      for (const dh of compiledH.diracs) {
        const pos = dx.position + dh.position;
        const w = dx.weight * dh.weight;
        if (Math.abs(w) > 1e-10) {
          yDiracs.push({ position: pos, weight: w, label: formatDiracLabel(w, pos, 'ct') });
        }
      }
    }

    // Tail truncation check when signal edges stay non-zero at tau boundaries
    const edgeEpsilon = 1e-3;
    if (
      Math.hypot(xRe[0], xIm[0]) > edgeEpsilon ||
      Math.hypot(xRe[xRe.length - 1], xIm[xIm.length - 1]) > edgeEpsilon
    ) {
      warnings.push(
        `x(τ) is non-zero at the τ = [${tauStart}, ${tauEnd}] window boundary; the integral ignores contributions outside this finite window.`
      );
    }

    const isComplex =
      xIm.some((v) => Math.abs(v) > 1e-10) || yIm.some((v) => Math.abs(v) > 1e-10);

    const xDiscontinuityIndices = detectJumps(xRe, compiledX.hasDiscontinuitySource);
    const hasOutputJumps =
      (compiledX.diracs.length > 0 && compiledH.hasDiscontinuitySource) ||
      (compiledH.diracs.length > 0 && compiledX.hasDiscontinuitySource);
    const yDiscontinuityIndices = detectJumps(yRe, hasOutputJumps);

    return {
      config,
      tauValues,
      xRe,
      xIm,
      xDiscontinuityIndices,
      xDiracs: compiledX.diracs,
      hDiracs: compiledH.diracs,
      outAxis,
      yRe,
      yIm,
      yDiscontinuityIndices,
      yDiracs,
      isComplex,
      warnings,
      dtau,
      compiledX,
      compiledH,
    };
  }

  // Discrete-Time convolution sum: y[n] = sum_{k=kMin}^{kMax} x[k] * h[n - k]
  const kStart = Math.ceil(Math.min(config.kMin, config.kMax));
  const kEnd = Math.floor(Math.max(config.kMin, config.kMax));
  const nStart = Math.ceil(Math.min(config.nMin, config.nMax));
  const nEnd = Math.floor(Math.max(config.nMin, config.nMax));

  if (kEnd < kStart || nEnd < nStart) {
    return {
      config,
      tauValues: [],
      xRe: [],
      xIm: [],
      xDiscontinuityIndices: [],
      xDiracs: [],
      hDiracs: [],
      outAxis: [],
      yRe: [],
      yIm: [],
      yDiscontinuityIndices: [],
      yDiracs: [],
      isComplex: false,
      warnings: [...warnings, 'Discrete index ranges must have max >= min.'],
      dtau: 1,
    };
  }

  const tauValues: number[] = [];
  const xRe: number[] = [];
  const xIm: number[] = [];
  for (let k = kStart; k <= kEnd; k++) {
    tauValues.push(k);
    const val = compiledX.evaluateAt(k, emptyParams);
    xRe.push(Number.isFinite(val.re) ? val.re : 0);
    xIm.push(Number.isFinite(val.im) ? val.im : 0);
  }

  const outAxis: number[] = [];
  const yRe: number[] = [];
  const yIm: number[] = [];
  for (let n = nStart; n <= nEnd; n++) {
    outAxis.push(n);
    let sumRe = 0;
    let sumIm = 0;
    for (let idx = 0; idx < tauValues.length; idx++) {
      const k = tauValues[idx];
      const hVal = compiledH.evaluateAt(n - k, emptyParams);
      const hr = Number.isFinite(hVal.re) ? hVal.re : 0;
      const hi = Number.isFinite(hVal.im) ? hVal.im : 0;
      sumRe += xRe[idx] * hr - xIm[idx] * hi;
      sumIm += xRe[idx] * hi + xIm[idx] * hr;
    }
    yRe.push(sumRe);
    yIm.push(sumIm);
  }

  const isComplex =
    xIm.some((v) => Math.abs(v) > 1e-10) || yIm.some((v) => Math.abs(v) > 1e-10);

  return {
    config,
    tauValues,
    xRe,
    xIm,
    xDiscontinuityIndices: [],
    xDiracs: [],
    hDiracs: [],
    outAxis,
    yRe,
    yIm,
    yDiscontinuityIndices: [],
    yDiracs: [],
    isComplex,
    warnings,
    dtau: 1,
    compiledX,
    compiledH,
  };
}

/**
 * Computes the instantaneous flip-shift-multiply frame at a single shift t (CT) or n (DT)
 * without re-evaluating the entire output convolution curve.
 */
export function evaluateConvolutionFrame(result: ConvolutionResult, rawCursor: number): ConvolutionFrame {
  const { compiledX, compiledH, tauValues, xRe, xIm, config, hDiracs, xDiracs, dtau } = result;
  const cursor = config.domain === 'dt' ? Math.round(rawCursor) : rawCursor;

  if (!compiledH || !compiledX || tauValues.length === 0) {
    return {
      cursor,
      hShiftedRe: [],
      hShiftedIm: [],
      hDiscontinuityIndices: [],
      hShiftedDiracs: [],
      prodRe: [],
      prodIm: [],
      prodDiscontinuityIndices: [],
      yAtCursorRe: 0,
      yAtCursorIm: 0,
    };
  }

  const emptyParams: Record<string, number> = {};
  const hShiftedRe: number[] = [];
  const hShiftedIm: number[] = [];
  const prodRe: number[] = [];
  const prodIm: number[] = [];

  for (let i = 0; i < tauValues.length; i++) {
    const tau = tauValues[i];
    const hVal = compiledH.evaluateAt(cursor - tau, emptyParams);
    const hr = Number.isFinite(hVal.re) ? hVal.re : 0;
    const hi = Number.isFinite(hVal.im) ? hVal.im : 0;
    hShiftedRe.push(hr);
    hShiftedIm.push(hi);
    prodRe.push(xRe[i] * hr - xIm[i] * hi);
    prodIm.push(xRe[i] * hi + xIm[i] * hr);
  }

  let yAtCursorRe = 0;
  let yAtCursorIm = 0;

  if (config.domain === 'ct') {
    for (let i = 0; i < tauValues.length; i++) {
      const weight = i === 0 || i === tauValues.length - 1 ? 0.5 : 1;
      yAtCursorRe += weight * prodRe[i] * dtau;
      yAtCursorIm += weight * prodIm[i] * dtau;
    }
    for (const dx of xDiracs) {
      const hVal = compiledH.evaluateAt(cursor - dx.position, emptyParams);
      if (Number.isFinite(hVal.re)) yAtCursorRe += dx.weight * hVal.re;
      if (Number.isFinite(hVal.im)) yAtCursorIm += dx.weight * hVal.im;
    }
    for (const dh of hDiracs) {
      const xVal = compiledX.evaluateAt(cursor - dh.position, emptyParams);
      if (Number.isFinite(xVal.re)) yAtCursorRe += dh.weight * xVal.re;
      if (Number.isFinite(xVal.im)) yAtCursorIm += dh.weight * xVal.im;
    }
  } else {
    for (let i = 0; i < tauValues.length; i++) {
      yAtCursorRe += prodRe[i];
      yAtCursorIm += prodIm[i];
    }
  }

  // In h(t - tau), an impulse delta((t - tau) - b) sits at tau = t - b
  const hShiftedDiracs: DiracImpulse[] = hDiracs.map((dh) => {
    const pos = cursor - dh.position;
    return {
      position: pos,
      weight: dh.weight,
      label: dh.label,
    };
  });

  const hDiscontinuityIndices =
    config.domain === 'ct' ? detectJumps(hShiftedRe, compiledH.hasDiscontinuitySource) : [];
  const prodDiscontinuityIndices =
    config.domain === 'ct'
      ? detectJumps(prodRe, compiledX.hasDiscontinuitySource || compiledH.hasDiscontinuitySource)
      : [];

  return {
    cursor,
    hShiftedRe,
    hShiftedIm,
    hDiscontinuityIndices,
    hShiftedDiracs,
    prodRe,
    prodIm,
    prodDiscontinuityIndices,
    yAtCursorRe,
    yAtCursorIm,
  };
}

export const CONVOLUTION_PRESETS: ConvolutionConfig[] = [
  {
    id: 'rect-rect',
    name: 'Box * Box → Triangle',
    domain: 'ct',
    xExpression: 'rect(t)',
    hExpression: 'rect(t)',
    tMin: -2.5,
    tMax: 2.5,
    tauMin: -3,
    tauMax: 3,
    nMin: -5,
    nMax: 15,
    kMin: -5,
    kMax: 15,
    initialCursor: -0.35,
    metadata: {
      title: 'Convolution of Two Unit Rectangles',
      latex: String.raw`\operatorname{rect}(t) * \operatorname{rect}(t) = \operatorname{tri}(t)`,
      whatsHappening:
        'As you slide the flipped pulse h(t − τ) from left to right across x(τ), the shaded overlap rectangle grows linearly in width from t = −1 to t = 0, then shrinks symmetrically back to 0 at t = +1.',
      why: 'Integrating a unit-height overlap of width (1 − |t|) produces a clean triangular tent of peak 1 at t = 0.',
      whatToNotice:
        'Scrub t past −1, 0, and +1: at t = 0 the pulses overlap completely (area = 1); for |t| ≥ 1 they never touch (y(t) = 0).',
      misconception:
        'Output support length adds up: convolving two pulses of width 1 produces a triangle of width 1 + 1 = 2!',
    },
  },
  {
    id: 'step-exp',
    name: 'Step * Exponential (RC)',
    domain: 'ct',
    xExpression: 'u(t)',
    hExpression: 'exp(-t) * u(t)',
    tMin: -2,
    tMax: 5,
    tauMin: -3,
    tauMax: 8,
    nMin: -5,
    nMax: 15,
    kMin: -5,
    kMax: 15,
    initialCursor: 1.2,
    metadata: {
      title: 'Step Response of a Causal RC Exponential',
      latex: String.raw`u(t) * \bigl(e^{-t}u(t)\bigr) = (1 - e^{-t})\,u(t)`,
      whatsHappening:
        'x(τ) = u(τ) turns on for τ ≥ 0, while h(t − τ) = exp(−(t−τ))·u(t − τ) extends backward from τ = t. For t > 0, their overlap covers [0, t] and accumulates area 1 − e^(−t).',
      why: 'Flipping h(τ) → h(−τ) then shifting by +t reverses time so recent inputs (τ close to t) get weight h(0) = 1 while older inputs decay exponentially.',
      whatToNotice:
        'For t < 0 there is zero overlap because both signals are causal; as t → ∞, y(t) rises smoothly toward its DC steady state of 1.',
      misconception:
        'u(τ) does not decay to zero at τ = +∞ — wait for numerical window warnings at τ_max, since integration only sums up to τ_max.',
    },
  },
  {
    id: 'moving-average',
    name: 'Moving-Average Lowpass',
    domain: 'ct',
    xExpression: 'cos(pi*t) + 0.4*cos(6*pi*t)',
    hExpression: '2 * rect(2*t)',
    tMin: -2.5,
    tMax: 2.5,
    tauMin: -4,
    tauMax: 4,
    nMin: -5,
    nMax: 15,
    kMin: -5,
    kMax: 15,
    initialCursor: 0,
    metadata: {
      title: 'Boxcar Moving Average Attenuates High Frequency',
      latex: String.raw`h(t) = 2\operatorname{rect}(2t) \quad (\text{unit area on } [-0.25, 0.25])`,
      whatsHappening:
        'Here h(t) has total area 1 and width 0.5. At every time t, y(t) literally averages x(τ) across the half-second window [t − 0.25, t + 0.25].',
      why: 'Fast 3 Hz ripples complete 1.5 cycles inside the 0.5 s boxcar so positive and negative lobes mostly cancel out, leaving the slower 0.5 Hz wave intact!',
      whatToNotice:
        'Compare the jagged input x(τ) against the smoother output y(t).',
      misconception:
        'Time-domain smoothing IS frequency-domain low-pass filtering — you will see in CTFT that rect(2t) multiplies the spectrum by a narrow sinc!',
    },
  },
  {
    id: 'dirac-sift',
    name: 'Dirac Sifting Shift',
    domain: 'ct',
    xExpression: 'tri(t)',
    hExpression: '1.5 * delta(t - 1.5)',
    tMin: -3,
    tMax: 4,
    tauMin: -4,
    tauMax: 4,
    nMin: -5,
    nMax: 15,
    kMin: -5,
    kMax: 15,
    initialCursor: 1.5,
    metadata: {
      title: 'Impulse Sifting & Delay Property',
      latex: String.raw`x(t) * \bigl(A\,\delta(t - t_0)\bigr) = A\,x(t - t_0)`,
      whatsHappening:
        'Convolving any signal x(t) with a scaled, shifted impulse 1.5·δ(t − 1.5) reproduces x(t) scaled by 1.5 and delayed right by 1.5 units.',
      why: 'Inside the integral ∫ x(τ)·δ(t − 1.5 − τ) dτ, the flipped impulse lands at τ = t − 1.5 and "sifts out" the single value 1.5·x(t − 1.5).',
      whatToNotice:
        'Notice the shifted impulse arrow on Fig. 1 sits at τ = t − 1.5: when t = 1.5, the arrow points directly at τ = 0 where x(0) = 1, giving y(1.5) = 1.5.',
      misconception:
        'Because h(t) is an impulse (not a sampled triangle), y(t) stays exact without broadening x(t).',
    },
  },
  {
    id: 'dt-pulses',
    name: 'DT Finite Pulses',
    domain: 'dt',
    xExpression: 'u(n) - u(n - 4)',
    hExpression: 'u(n) - u(n - 3)',
    tMin: -2,
    tMax: 6,
    tauMin: -3,
    tauMax: 6,
    nMin: -3,
    nMax: 9,
    kMin: -2,
    kMax: 10,
    initialCursor: 2,
    metadata: {
      title: 'Discrete-Time Convolution of Finite Pulses',
      latex: String.raw`y[n] = \sum_{k=-\infty}^{\infty} x[k]\,h[n - k]`,
      whatsHappening:
        'A 4-sample rectangular sequence [1, 1, 1, 1] (n = 0..3) convolved with a 3-sample pulse [1, 1, 1] (n = 0..2) sums overlapping stem products at each integer shift n.',
      why: 'Each output value y[n] simply counts how many overlapping unit stems align when h[−k] slides right by n steps.',
      whatToNotice:
        'Check lengths: 4 samples * 3 samples gives non-zero output for n = 0..5, which has length 4 + 3 − 1 = 6 samples ([1, 2, 3, 3, 2, 1]).',
      misconception:
        'Unlike CT integration, there is no dτ step multiplier here — DT convolution directly sums raw sample products!',
    },
  },
  {
    id: 'dt-geometric',
    name: 'DT Exponential Response',
    domain: 'dt',
    xExpression: 'u(n) - u(n - 3)',
    hExpression: '(0.75^n) * u(n)',
    tMin: -2,
    tMax: 6,
    tauMin: -3,
    tauMax: 6,
    nMin: -3,
    nMax: 14,
    kMin: -3,
    kMax: 16,
    initialCursor: 3,
    metadata: {
      title: 'Discrete Pulse Through Decaying Filter',
      latex: String.raw`x[n] = u[n] - u[n-3], \quad h[n] = 0.75^n u[n]`,
      whatsHappening:
        'A 3-sample burst [1, 1, 1] feeds a causal exponential impulse response h[n] = 0.75ⁿ u[n]. y[n] rises over n = 0, 1, 2, then rings down geometrically for n ≥ 3.',
      why: 'By linearity & time-invariance, y[n] = h[n] + h[n−1] + h[n−2] — three shifted decaying tails added together.',
      whatToNotice:
        'For n ≥ 2, every stem shifts down cleanly by the exact factor 0.75 at each step.',
      misconception:
        'Even though x[n] stops after n = 2, the LTI system output lasts forever because h[n] has infinite duration (IIR)!',
    },
  },
];

export function createDefaultConvolutionConfig(): ConvolutionConfig {
  return structuredClone(CONVOLUTION_PRESETS[0]);
}
