import { DEFAULT_CT_SAMPLES, MAX_SAMPLES } from '../math/conventions';
import { compileSignalExpression } from '../math/parser';
import type { EvaluatedSignal, SignalDefinition } from './types';

/**
 * Evaluates a SignalDefinition into sampled arrays, discontinuity markers,
 * and symbolic Dirac impulses. Compiles the expression once before sampling.
 */
export function evaluateSignal(definition: SignalDefinition): EvaluatedSignal {
  const { domain, expression, tMin, tMax, numSamples, nMin, nMax, params } = definition;

  const paramMap: Record<string, number> = {};
  for (const p of params) {
    paramMap[p.name] = p.value;
  }

  const { compiled, error } = compileSignalExpression(expression, domain, paramMap);
  if (error || !compiled) {
    return {
      definition,
      xValues: [],
      re: [],
      im: [],
      diracs: [],
      discontinuityIndices: [],
      isComplex: false,
      warnings: [],
      cappedSampleCount: false,
      error,
    };
  }

  const warnings = [...compiled.warnings];
  let cappedSampleCount = false;
  const xValues: number[] = [];
  const re: number[] = [];
  const im: number[] = [];

  if (domain === 'ct') {
    if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) {
      return {
        definition,
        xValues: [],
        re: [],
        im: [],
        diracs: compiled.diracs,
        discontinuityIndices: [],
        isComplex: false,
        warnings: [...warnings, 'Time range bounds must be finite numbers.'],
        cappedSampleCount: false,
      };
    }
    const start = Math.min(tMin, tMax);
    const end = Math.max(tMin, tMax);
    const span = end - start;
    if (span <= 0) {
      return {
        definition,
        xValues: [],
        re: [],
        im: [],
        diracs: compiled.diracs,
        discontinuityIndices: [],
        isComplex: false,
        warnings: [...warnings, 'Time range must have tMax > tMin.'],
        cappedSampleCount: false,
      };
    }

    const rawCount = Number.isFinite(numSamples) ? Math.floor(numSamples) : DEFAULT_CT_SAMPLES;
    let count = Math.max(2, rawCount);
    if (count > MAX_SAMPLES) {
      count = MAX_SAMPLES;
      cappedSampleCount = true;
      warnings.push(
        `Sample count capped at ${MAX_SAMPLES.toLocaleString()} points to keep the browser responsive.`
      );
    }

    const dt = span / (count - 1);
    for (let i = 0; i < count; i++) {
      const t = i === count - 1 ? end : start + i * dt;
      xValues.push(t);
      const val = compiled.evaluateAt(t, paramMap);
      re.push(val.re);
      im.push(val.im);
    }
  } else {
    if (!Number.isFinite(nMin) || !Number.isFinite(nMax)) {
      return {
        definition,
        xValues: [],
        re: [],
        im: [],
        diracs: [],
        discontinuityIndices: [],
        isComplex: false,
        warnings: [...warnings, 'Discrete index bounds must be finite integers.'],
        cappedSampleCount: false,
      };
    }
    const startN = Math.ceil(Math.min(nMin, nMax));
    const endN = Math.floor(Math.max(nMin, nMax));
    let count = endN - startN + 1;
    if (count < 1) {
      return {
        definition,
        xValues: [],
        re: [],
        im: [],
        diracs: [],
        discontinuityIndices: [],
        isComplex: false,
        warnings: [...warnings, 'Discrete index range must have nMax >= nMin.'],
        cappedSampleCount: false,
      };
    }
    if (count > MAX_SAMPLES) {
      count = MAX_SAMPLES;
      cappedSampleCount = true;
      warnings.push(
        `Discrete sample count capped at ${MAX_SAMPLES.toLocaleString()} points to keep the browser responsive.`
      );
    }
    for (let i = 0; i < count; i++) {
      const n = startN + i;
      xValues.push(n);
      const val = compiled.evaluateAt(n, paramMap);
      re.push(val.re);
      im.push(val.im);
    }
  }

  let isComplex = false;
  let minRe = Infinity;
  let maxRe = -Infinity;
  let hasNonFinite = false;

  for (let i = 0; i < re.length; i++) {
    if (!Number.isFinite(re[i]) || !Number.isFinite(im[i])) {
      hasNonFinite = true;
    } else {
      if (re[i] < minRe) minRe = re[i];
      if (re[i] > maxRe) maxRe = re[i];
    }
    if (Math.abs(im[i]) > 1e-10) {
      isComplex = true;
    }
  }

  if (hasNonFinite) {
    warnings.push('Some samples evaluated to NaN or Infinity (e.g. division by zero) and are omitted from the curve.');
  }

  // Detect jump discontinuities in CT signals with step/piecewise sources
  const breakSet = new Set<number>();
  if (domain === 'ct' && compiled.hasDiscontinuitySource && re.length > 3) {
    const range = Math.max(1e-6, maxRe - minRe);
    const jumpThreshold = Math.max(0.15 * range, 0.25);
    for (let i = 1; i < re.length; i++) {
      const prev = re[i - 1];
      const curr = re[i];
      if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;
      const diff = Math.abs(curr - prev);
      if (diff >= jumpThreshold) {
        // Compare against local slope on both sides to distinguish steep smooth curves from jumps
        const leftSlope = i >= 2 && Number.isFinite(re[i - 2]) ? Math.abs(prev - re[i - 2]) : 0;
        const rightSlope = i + 1 < re.length && Number.isFinite(re[i + 1]) ? Math.abs(re[i + 1] - curr) : 0;
        if (diff > 3 * Math.max(leftSlope, rightSlope, 1e-4)) {
          breakSet.add(i);
          continue;
        }
      }
      if (i + 1 < re.length && Number.isFinite(re[i + 1])) {
        const next = re[i + 1];
        const twoStepDiff = Math.abs(next - prev);
        const sameDirection = (curr - prev) * (next - curr) > 0;
        if (sameDirection && twoStepDiff >= jumpThreshold) {
          const leftOuter = i >= 2 && Number.isFinite(re[i - 2]) ? Math.abs(prev - re[i - 2]) : 0;
          const rightOuter = i + 2 < re.length && Number.isFinite(re[i + 2]) ? Math.abs(re[i + 2] - next) : 0;
          if (twoStepDiff > 3 * Math.max(leftOuter, rightOuter, 1e-4)) {
            breakSet.add(i);
            breakSet.add(i + 1);
          }
        }
      }
    }
  }
  const discontinuityIndices = Array.from(breakSet).sort((a, b) => a - b);

  const effectiveSampleRate =
    domain === 'ct' && xValues.length > 1
      ? (xValues.length - 1) / (xValues[xValues.length - 1] - xValues[0])
      : undefined;

  return {
    definition,
    xValues,
    re,
    im,
    diracs: compiled.diracs,
    discontinuityIndices,
    isComplex,
    warnings,
    cappedSampleCount,
    effectiveSampleRate,
  };
}

/**
 * Inserts `null` at discontinuity indices so Plotly breaks the line
 * instead of drawing a fake sloped segment across a step jump.
 */
export function splitAtDiscontinuities(
  xValues: number[],
  yValues: number[],
  discontinuityIndices: number[]
): { x: Array<number | null>; y: Array<number | null> } {
  if (discontinuityIndices.length === 0) {
    return {
      x: xValues,
      y: yValues.map((v) => (Number.isFinite(v) ? v : null)),
    };
  }

  const breakSet = new Set(discontinuityIndices);
  const x: Array<number | null> = [];
  const y: Array<number | null> = [];

  for (let i = 0; i < xValues.length; i++) {
    if (breakSet.has(i)) {
      x.push(null);
      y.push(null);
    }
    x.push(xValues[i]);
    y.push(Number.isFinite(yValues[i]) ? yValues[i] : null);
  }

  return { x, y };
}
