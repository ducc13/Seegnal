import { MAX_EXPR_LENGTH } from '../math/conventions';
import { compileSignalExpression, type ParseErrorWithHint } from '../math/parser';
import type { SignalMetadata, SignalParameter } from './types';

export type SpectrumBasisMode = 'complex' | 'trig';

export interface FourierSeriesConfig {
  id: string;
  name: string;
  expression: string;
  period: number;
  tStart: number;
  harmonics: number;
  displayPeriods: number;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface FourierCoefficientRow {
  k: number;
  cRe: number;
  cIm: number;
  cMag: number;
  cPhase: number;
  aK: number;
  bK: number;
}

export interface FourierSeriesResult {
  config: FourierSeriesConfig;
  tValues: number[];
  xRe: number[];
  xDiscontinuityIndices: number[];
  sNRe: number[];
  errorRe: number[];
  xIsComplex: boolean;
  /** Complex harmonics k in [-harmonics..harmonics] */
  kComplex: number[];
  cRe: number[];
  cIm: number[];
  cMag: number[];
  cPhase: number[];
  /** Non-negative trig harmonics k in [0..harmonics] */
  kTrig: number[];
  aK: number[];
  bK: number[];
  rows: FourierCoefficientRow[];
  totalPeriodPower: number;
  capturedPower: number;
  capturedPercent: number;
  rmse: number;
  maxAbsError: number;
  fundamentalOmega0: number;
  warnings: string[];
  error?: ParseErrorWithHint;
}

export const FOURIER_PRESETS: FourierSeriesConfig[] = [
  {
    id: 'square-gibbs',
    name: 'Square Wave (Gibbs)',
    expression: 'sgn(t)',
    period: 2,
    tStart: -1,
    harmonics: 9,
    displayPeriods: 2,
    params: [],
    metadata: {
      title: 'Odd Square Wave ↔ Classic Gibbs Phenomenon',
      latex: String.raw`x(t) = \frac{4}{\pi}\sum_{m=0}^{\infty}\frac{\sin((2m+1)\pi t)}{2m+1}, \qquad \text{overshoot} \approx 8.95\%`,
      whatsHappening:
        'Summing odd sine harmonics (k = 1, 3, 5, …) reconstructs the flat plateaus while ringing spikes stay stubbornly near ±1.18 on both sides of every jump discontinuity.',
      why: 'Because the square wave jumps abruptly from −1 to +1, its coefficients decay slowly as 1/k. Cutting off high harmonics leaves a ringing artifact whose peak overshoot (~9% of the jump) NEVER vanishes even as N → ∞.',
      whatToNotice:
        'Scrub Harmonics N from 3 up to 45: the ripples squeeze closer to t = 0 and ±1 without ever shrinking below ±1.179!',
      misconception:
        'Adding more Fourier terms reduces total MSE energy to zero, yet pointwise maximum error at a jump discontinuity stays nonzero (~8.95%).',
    },
  },
  {
    id: 'pulse-train',
    name: 'Pulse Train (Duty Cycle D)',
    expression: 'rect(t / (D * 2))',
    period: 2,
    tStart: -1,
    harmonics: 15,
    displayPeriods: 2,
    params: [{ name: 'D', label: 'Duty cycle D', value: 0.25, min: 0.05, max: 0.9, step: 0.01 }],
    metadata: {
      title: 'Periodic Rectangular Pulse Train ↔ Sinc Envelope',
      latex: String.raw`c_k = D\,\operatorname{sinc}(k D), \qquad \text{zeros when } k = m / D`,
      whatsHappening:
        'A periodic pulse filling fraction D = 0.25 of each period has real line-spectrum amplitudes |c_k| tracing a D·sinc(kD) envelope—hitting exact zero every 4th harmonic (k = 4, 8, 12)!',
      why: 'Narrower pulses in time (smaller D) spread energy across more harmonics in frequency before the first envelope null at k = 1/D.',
      whatToNotice:
        'Scrub Duty Cycle D toward 0.10: the spectral envelope stretches wider and harmonics stay strong much further out!',
      misconception:
        'For D = 0.5, the average DC component c₀ is 0.5 (not zero!), and all non-zero even harmonics cancel identically.',
    },
  },
  {
    id: 'sawtooth-ramp',
    name: 'Sawtooth Ramp',
    expression: 't',
    period: 2,
    tStart: -1,
    harmonics: 11,
    displayPeriods: 2,
    params: [],
    metadata: {
      title: 'Periodic Sawtooth ↔ All Harmonics (1/k Decay)',
      latex: String.raw`x(t) = \frac{2}{\pi}\sum_{k=1}^{\infty}\frac{(-1)^{k+1}}{k}\sin(k\pi t)`,
      whatsHappening:
        'One period is simply x₀(t) = t on [−1, 1), repeated periodically every 2 s with alternating-sign 1/k sine harmonics across BOTH even and odd k.',
      why: 'Because sawtooth jumps once per full period rather than having half-wave symmetry, both even and odd harmonics appear—decaying as 1/k due to the vertical wrap jump.',
      whatToNotice:
        'Toggle Fig. 2 to Trig a_k / b_k: every cosine coefficient a_k is zero because x₀(t) = t is purely odd.',
      misconception:
        'Only signals with half-wave symmetry (x(t − T₀/2) = −x(t)) drop all even harmonics; sawtooth keeps every harmonic k ≥ 1.',
    },
  },
  {
    id: 'triangle-fast',
    name: 'Triangle Wave (1/k² Decay)',
    expression: '1 - 2 * abs(t)',
    period: 2,
    tStart: -1,
    harmonics: 7,
    displayPeriods: 2,
    params: [],
    metadata: {
      title: 'Continuous Triangle Wave ↔ Rapid 1/k² Convergence',
      latex: String.raw`x(t) = \frac{8}{\pi^2}\sum_{m=0}^{\infty}\frac{\cos((2m+1)\pi t)}{(2m+1)^2}`,
      whatsHappening:
        'Even with just N = 5 or 7 harmonics, S_N(t) hugs the triangle wave almost seamlessly with zero Gibbs overshoot!',
      why: 'A triangle wave is continuous everywhere (only its slope changes sign at corners), forcing its Fourier coefficients to decay rapidly as 1/k² so the first three odd harmonics (harmonic indices k = 1, 3, 5, regardless of the N slider) carry 99.9% of the power.',
      whatToNotice:
        'Compare "Power captured" and "RMSE" against Square Wave at identical N = 5: triangle captures >99.7% vs ~93% for square.',
      misconception:
        'Corner kinks (discontinuous derivative) produce 1/k² decay, whereas amplitude jumps produce slow 1/k decay.',
    },
  },
  {
    id: 'full-wave-rectifier',
    name: 'Full-Wave Rectifier |sin|',
    expression: 'abs(sin(pi * t))',
    period: 1,
    tStart: 0,
    harmonics: 8,
    displayPeriods: 3,
    params: [],
    metadata: {
      title: 'Full-Wave Rectified Sine ↔ DC + Even Harmonics',
      latex: String.raw`|\sin(\pi t)| = \frac{2}{\pi} - \frac{4}{\pi}\sum_{k=1}^{\infty}\frac{\cos(2\pi k t)}{4k^2 - 1}`,
      whatsHappening:
        'Taking |sin(πt)| doubles the repetition rate (period T₀ = 1 s instead of 2 s), leaving a strong DC component 2/π ≈ 0.6366 and fast-decaying cosine harmonics 1/(4k²−1).',
      why: 'Full-wave rectification folds negative half-cycles upward into positive arches, creating an even waveform centered with DC offset 2/π.',
      whatToNotice:
        'Check k = 0 DC stem magnitude in Fig. 2 (≈ 0.637) and fast harmonic decay by k = 4.',
      misconception:
        'Even though |sin(πt)| comes from a 0.5 Hz sine wave, its fundamental period after absolute value is 1 s (1 Hz), not 2 s!',
    },
  },
];

export function createDefaultFourierSeriesConfig(): FourierSeriesConfig {
  return structuredClone(FOURIER_PRESETS[0]);
}

function wrapIntoPeriod(t: number, tStart: number, period: number): number {
  const offset = t - tStart;
  const wrapped = ((offset % period) + period) % period;
  return tStart + wrapped;
}

export function evaluateFourierSeries(config: FourierSeriesConfig): FourierSeriesResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) {
    paramMap[p.name] = p.value;
  }

  const period = Math.max(0.05, Number.isFinite(config.period) ? config.period : 2);
  const tStart = Number.isFinite(config.tStart) ? config.tStart : -period / 2;
  const rawHarmonics = Number.isFinite(config.harmonics) ? config.harmonics : 9;
  const harmonics = Math.max(1, Math.min(60, Math.round(rawHarmonics)));
  const rawDisplayPeriods = Number.isFinite(config.displayPeriods) ? config.displayPeriods : 2;
  const displayPeriods = Math.max(1, Math.min(6, rawDisplayPeriods));
  const fundamentalOmega0 = (2 * Math.PI) / period;

  if (config.expression.length > MAX_EXPR_LENGTH) {
    return {
      config,
      tValues: [],
      xRe: [],
      xDiscontinuityIndices: [],
      sNRe: [],
      errorRe: [],
      xIsComplex: false,
      kComplex: [],
      cRe: [],
      cIm: [],
      cMag: [],
      cPhase: [],
      kTrig: [],
      aK: [],
      bK: [],
      rows: [],
      totalPeriodPower: 0,
      capturedPower: 0,
      capturedPercent: 0,
      rmse: 0,
      maxAbsError: 0,
      fundamentalOmega0,
      warnings: [],
      error: { message: `Expression exceeds ${MAX_EXPR_LENGTH} characters.` },
    };
  }

  const { compiled, error } = compileSignalExpression(config.expression, 'ct', paramMap);
  if (error || !compiled) {
    return {
      config,
      tValues: [],
      xRe: [],
      xDiscontinuityIndices: [],
      sNRe: [],
      errorRe: [],
      xIsComplex: false,
      kComplex: [],
      cRe: [],
      cIm: [],
      cMag: [],
      cPhase: [],
      kTrig: [],
      aK: [],
      bK: [],
      rows: [],
      totalPeriodPower: 0,
      capturedPower: 0,
      capturedPercent: 0,
      rmse: 0,
      maxAbsError: 0,
      fundamentalOmega0,
      warnings: [],
      error,
    };
  }

  const warnings = [...compiled.warnings];
  if (compiled.diracs.length > 0) {
    warnings.push(
      'Continuous-time δ(t) impulses require closed-form periodic Dirac trains; finite-grid integration ignores isolated delta spikes.'
    );
  }

  // 1. High-accuracy midpoint quadrature over one exact fundamental period [tStart, tStart + period)
  const nQuad = 1024;
  const dQuad = period / nQuad;
  const quadT = new Array<number>(nQuad);
  const quadRe = new Array<number>(nQuad);
  const quadIm = new Array<number>(nQuad);
  let xIsComplex = false;
  let totalPeriodPower = 0;

  for (let m = 0; m < nQuad; m++) {
    const t = tStart + (m + 0.5) * dQuad;
    quadT[m] = t;
    const v = compiled.evaluateAt(t, paramMap);
    const re = Number.isFinite(v.re) ? v.re : 0;
    const im = Number.isFinite(v.im) ? v.im : 0;
    quadRe[m] = re;
    quadIm[m] = im;
    if (Math.abs(im) > 1e-8) xIsComplex = true;
    totalPeriodPower += (re * re + im * im) / nQuad;
  }

  if (xIsComplex) {
    warnings.push('Expression is complex-valued; Fig. 1 displays the real part Re{x(t)} and Re{S_N(t)}.');
  }

  // 2. Complex Fourier coefficients c_k for k in [-harmonics..harmonics]
  const kComplex: number[] = [];
  const cRe: number[] = [];
  const cIm: number[] = [];
  const cMag: number[] = [];
  const cPhase: number[] = [];
  let capturedPower = 0;

  for (let k = -harmonics; k <= harmonics; k++) {
    let accRe = 0;
    let accIm = 0;
    for (let m = 0; m < nQuad; m++) {
      const th = -k * fundamentalOmega0 * quadT[m];
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      accRe += quadRe[m] * cosT - quadIm[m] * sinT;
      accIm += quadRe[m] * sinT + quadIm[m] * cosT;
    }
    accRe /= nQuad;
    accIm /= nQuad;
    if (Math.abs(accRe) < 1e-11) accRe = 0;
    if (Math.abs(accIm) < 1e-11) accIm = 0;

    const mag = Math.hypot(accRe, accIm);
    const ph = mag > 1e-7 ? Math.atan2(accIm, accRe) : NaN;
    kComplex.push(k);
    cRe.push(accRe);
    cIm.push(accIm);
    cMag.push(mag);
    cPhase.push(ph);
    capturedPower += mag * mag;
  }

  // 3. Trig coefficients a_k, b_k for k in [0..harmonics]
  const kTrig: number[] = [];
  const aK: number[] = [];
  const bK: number[] = [];
  const rows: FourierCoefficientRow[] = [];

  for (let k = 0; k <= harmonics; k++) {
    const posIdx = harmonics + k; // since kComplex starts at -harmonics
    const negIdx = harmonics - k;
    const r = cRe[posIdx];
    const im = cIm[posIdx];
    const a = k === 0 ? r : r + cRe[negIdx];
    const b = k === 0 ? 0 : cIm[negIdx] - im;
    kTrig.push(k);
    aK.push(Math.abs(a) < 1e-10 ? 0 : a);
    bK.push(Math.abs(b) < 1e-10 ? 0 : b);
    rows.push({
      k,
      cRe: r,
      cIm: im,
      cMag: cMag[posIdx],
      cPhase: cPhase[posIdx],
      aK: aK[k],
      bK: bK[k],
    });
  }

  // 4. Evaluate periodic target x(t) and Fourier partial sum S_N(t) across visible displayPeriods
  const viewHalf = (displayPeriods * period) / 2;
  const viewCenter = tStart + period / 2;
  const tMinView = viewCenter - viewHalf;
  const tMaxView = viewCenter + viewHalf;
  const nPlot = 721;
  const dtPlot = (tMaxView - tMinView) / (nPlot - 1);

  const tValues = new Array<number>(nPlot);
  const xRe = new Array<number>(nPlot);
  const sNRe = new Array<number>(nPlot);
  const errorRe = new Array<number>(nPlot);
  const xDiscontinuityIndices: number[] = [];

  let sqErrSum = 0;
  let maxAbsError = 0;

  let prevWrapped = wrapIntoPeriod(tMinView, tStart, period);
  for (let i = 0; i < nPlot; i++) {
    const t = i === nPlot - 1 ? tMaxView : tMinView + i * dtPlot;
    tValues[i] = t;
    const tMod = wrapIntoPeriod(t, tStart, period);
    const xv = compiled.evaluateAt(tMod, paramMap);
    const xVal = Number.isFinite(xv.re) ? xv.re : 0;
    xRe[i] = xVal;

    // Synthesize S_N(t) directly from c_k * e^{j k w0 t}
    let sRe = 0;
    for (let idx = 0; idx < kComplex.length; idx++) {
      const k = kComplex[idx];
      const th = k * fundamentalOmega0 * t;
      sRe += cRe[idx] * Math.cos(th) - cIm[idx] * Math.sin(th);
    }
    sNRe[i] = sRe;
    const err = xVal - sRe;
    errorRe[i] = err;
    sqErrSum += err * err;
    if (Math.abs(err) > maxAbsError) maxAbsError = Math.abs(err);

    // Detect jump discontinuities cleanly across both period boundaries & internal steps
    if (i > 0) {
      const wrappedCrossed = tMod < prevWrapped - period * 0.5;
      const diff = Math.abs(xVal - xRe[i - 1]);
      if (wrappedCrossed && diff > 1e-2) {
        xDiscontinuityIndices.push(i);
      } else if (diff > 0.25) {
        const left = i >= 2 ? Math.abs(xRe[i - 1] - xRe[i - 2]) : 0;
        const right = i + 1 < nPlot ? Math.abs(xVal - xRe[i - 1]) : 0;
        void right;
        if (diff > 3.5 * Math.max(left, 1e-3)) {
          xDiscontinuityIndices.push(i);
        }
      }
    }
    prevWrapped = tMod;
  }

  const rmse = Math.sqrt(sqErrSum / nPlot);
  const capturedPercent =
    totalPeriodPower > 1e-12 ? Math.min(100, (capturedPower / totalPeriodPower) * 100) : 100;

  return {
    config: { ...config, period, tStart, harmonics, displayPeriods },
    tValues,
    xRe,
    xDiscontinuityIndices,
    sNRe,
    errorRe,
    xIsComplex,
    kComplex,
    cRe,
    cIm,
    cMag,
    cPhase,
    kTrig,
    aK,
    bK,
    rows,
    totalPeriodPower,
    capturedPower,
    capturedPercent,
    rmse,
    maxAbsError,
    fundamentalOmega0,
    warnings,
  };
}
