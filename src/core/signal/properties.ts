import type { EvaluatedSignal } from './types';

export interface SignalProperties {
  minRe: number;
  maxRe: number;
  peakMag: number;
  meanRe: number;
  energy: number;
  power: number;
  symmetry: 'even' | 'odd' | 'neither' | 'n/a';
  isCausal: boolean;
  hasImpulseEnergy: boolean;
  windowLabel: string;
}

/**
 * Computes bounds, symmetry, causality, and visible-window energy/power
 * from an evaluated signal. Window energy is always scoped to the plotted bounds.
 */
export function computeSignalProperties(evaluated: EvaluatedSignal): SignalProperties | null {
  const { definition, xValues, re, im, diracs } = evaluated;
  if (evaluated.error || xValues.length === 0) return null;

  let minRe = Infinity;
  let maxRe = -Infinity;
  let peakMag = 0;
  let finiteCount = 0;

  for (let i = 0; i < xValues.length; i++) {
    const r = re[i];
    const imVal = im[i];
    if (!Number.isFinite(r) || !Number.isFinite(imVal)) continue;
    finiteCount++;
    if (r < minRe) minRe = r;
    if (r > maxRe) maxRe = r;
    const mag = Math.hypot(r, imVal);
    if (mag > peakMag) peakMag = mag;
  }

  if (finiteCount === 0) return null;

  let energy = 0;
  let power = 0;
  let meanRe = 0;

  if (definition.domain === 'ct') {
    let reIntegral = 0;
    let validSpan = 0;
    for (let i = 1; i < xValues.length; i++) {
      const r0 = re[i - 1];
      const i0 = im[i - 1];
      const r1 = re[i];
      const i1 = im[i];
      if (!Number.isFinite(r0) || !Number.isFinite(i0) || !Number.isFinite(r1) || !Number.isFinite(i1)) {
        continue;
      }
      const dx = xValues[i] - xValues[i - 1];
      if (dx <= 0) continue;
      validSpan += dx;
      const m0Sq = r0 * r0 + i0 * i0;
      const m1Sq = r1 * r1 + i1 * i1;
      energy += 0.5 * (m0Sq + m1Sq) * dx;
      reIntegral += 0.5 * (r0 + r1) * dx;
    }
    meanRe = validSpan > 0 ? reIntegral / validSpan : 0;
    power = validSpan > 0 ? energy / validSpan : 0;
  } else {
    let reSum = 0;
    for (let i = 0; i < xValues.length; i++) {
      const r = re[i];
      const imVal = im[i];
      if (!Number.isFinite(r) || !Number.isFinite(imVal)) continue;
      energy += r * r + imVal * imVal;
      reSum += r;
    }
    meanRe = reSum / finiteCount;
    power = energy / finiteCount;
  }

  // Symmetry check over symmetric bounds around 0
  let symmetry: SignalProperties['symmetry'] = 'n/a';
  const startX = xValues[0];
  const endX = xValues[xValues.length - 1];
  const span = endX - startX;
  const boundTol = definition.domain === 'ct' ? Math.max(1e-6, span * 1e-4) : 1e-9;

  if (span > 0 && Math.abs(startX + endX) <= boundTol) {
    const valTol = Math.max(1e-4, peakMag * 1e-3);
    let canBeEven = true;
    let canBeOdd = true;

    for (let i = 0; i < Math.ceil(xValues.length / 2); i++) {
      const j = xValues.length - 1 - i;
      const r0 = re[i];
      const r1 = re[j];
      const i0 = im[i];
      const i1 = im[j];
      if (!Number.isFinite(r0) || !Number.isFinite(r1) || !Number.isFinite(i0) || !Number.isFinite(i1)) {
        canBeEven = false;
        canBeOdd = false;
        break;
      }
      if (Math.abs(r0 - r1) > valTol || Math.abs(i0 - i1) > valTol) {
        canBeEven = false;
      }
      if (Math.abs(r0 + r1) > valTol || Math.abs(i0 + i1) > valTol) {
        canBeOdd = false;
      }
      if (!canBeEven && !canBeOdd) break;
    }

    // Include Dirac impulses in symmetry checks when present
    if ((canBeEven || canBeOdd) && diracs.length > 0) {
      for (const d of diracs) {
        if (Math.abs(d.position) <= 1e-6) {
          if (Math.abs(d.weight) > 1e-6) canBeOdd = false;
        } else {
          const mirror = diracs.find((m) => Math.abs(m.position + d.position) <= 1e-5);
          if (!mirror) {
            canBeEven = false;
            canBeOdd = false;
          } else {
            if (Math.abs(mirror.weight - d.weight) > 1e-4) canBeEven = false;
            if (Math.abs(mirror.weight + d.weight) > 1e-4) canBeOdd = false;
          }
        }
      }
    }

    if (peakMag < 1e-9 && diracs.length === 0) {
      symmetry = 'even';
    } else if (canBeEven && !canBeOdd) {
      symmetry = 'even';
    } else if (canBeOdd && !canBeEven) {
      symmetry = 'odd';
    } else {
      symmetry = 'neither';
    }
  }

  // Causality check: requires pre-origin samples present and identically ~0
  let hasPreOrigin = false;
  let preOriginZero = true;
  let hasNonZeroActivity = diracs.some((d) => d.position >= -1e-6 && Math.abs(d.weight) > 1e-9);
  for (let i = 0; i < xValues.length; i++) {
    const xv = xValues[i];
    const r = re[i];
    const imVal = im[i];
    if (!Number.isFinite(r) || !Number.isFinite(imVal)) continue;
    const mag = Math.hypot(r, imVal);
    if (xv < -1e-6) {
      hasPreOrigin = true;
      if (mag > 1e-6) preOriginZero = false;
    } else if (mag > 1e-6) {
      hasNonZeroActivity = true;
    }
  }
  const diracsCausal = diracs.every((d) => d.position >= -1e-6);
  const isCausal = hasPreOrigin && preOriginZero && diracsCausal && hasNonZeroActivity;

  const fmtBound = (v: number) => (definition.domain === 'ct' ? Number(v.toFixed(2)).toString() : String(v));
  const windowLabel =
    definition.domain === 'ct'
      ? `t ∈ [${fmtBound(startX)}, ${fmtBound(endX)}]`
      : `n ∈ [${fmtBound(startX)}, ${fmtBound(endX)}]`;

  return {
    minRe,
    maxRe,
    peakMag,
    meanRe,
    energy,
    power,
    symmetry,
    isCausal,
    hasImpulseEnergy: diracs.length > 0,
    windowLabel,
  };
}
