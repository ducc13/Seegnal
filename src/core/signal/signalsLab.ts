import { MAX_EXPR_LENGTH } from '../math/conventions';
import { compileSignalExpression, type ParseErrorWithHint, type SignalDomain } from '../math/parser';
import type { SignalMetadata, SignalParameter } from './types';

export type SignalsLabTab = 'even-odd' | 'transform' | 'energy-power';

export interface SignalsLabConfig {
  id: string;
  name: string;
  domain: SignalDomain;
  expression: string;
  halfSpan: number; // symmetric range [-halfSpan, halfSpan]
  scaleA: number;
  shiftB: number;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface SignalsLabResult {
  config: SignalsLabConfig;
  coords: number[];
  xRe: number[];
  xIm: number[];
  xBreaks: number[];
  xIsComplex: boolean;
  // Tab 1: Even / Odd conjugate decomposition
  evenRe: number[];
  oddRe: number[];
  evenBreaks: number[];
  oddBreaks: number[];
  parityLabel: 'Even' | 'Odd' | 'Neither';
  totalEnergyWindow: number;
  evenEnergyWindow: number;
  oddEnergyWindow: number;
  // Tab 2: Transformation y = x(a*t + b)
  intermediateCoords: number[];
  shiftedRe: number[]; // x(coord + b)
  transformedRe: number[]; // x(a*coord + b)
  transformedBreaks: number[];
  mappedOriginCoord: number | null; // where original coordinate 0 moves: -b / a
  mappedUnitCoord: number | null; // where original coordinate 1 moves: (1 - b) / a
  // Tab 3: Energy vs Power over expanding horizon
  horizonCoords: number[];
  cumulativeEnergy: number[];
  cumulativePower: number[];
  classification: 'Energy Signal' | 'Power Signal' | 'Unbounded / Neither' | 'Zero Signal';
  estimatedPeriod: number | null;
  warnings: string[];
  error?: ParseErrorWithHint;
}

export const SIGNALS_LAB_PRESETS: SignalsLabConfig[] = [
  {
    id: 'step-even-odd',
    name: 'Step u(t) Parity',
    domain: 'ct',
    expression: 'u(t)',
    halfSpan: 5,
    scaleA: -1,
    shiftB: 2,
    params: [],
    metadata: {
      title: 'Even / Odd Decomposition of the Unit Step u(t)',
      latex: String.raw`u(t) = \underbrace{\tfrac{1}{2}}_{x_e(t)} + \underbrace{\tfrac{1}{2}\operatorname{sgn}(t)}_{x_o(t)}, \qquad E = E_e + E_o`,
      whatsHappening:
        'A causal unit step u(t) splits cleanly into a flat DC even half x_e(t) = ½ and an antisymmetric odd step x_o(t) = ½·sgn(t)!',
      why: 'Every signal decomposes uniquely into x_e(t) = ½(x(t)+x(−t)) and x_o(t) = ½(x(t)−x(−t)), and those two components are always energy-orthogonal on symmetric intervals [−T, T].',
      whatToNotice:
        'Verify at t = 0: using u(0) = 0.5, x_e(0) = 0.5 and x_o(0) = 0 — matching exact energy orthogonality E_total = E_even + E_odd!',
      misconception:
        'Only signals with x(−t) = x(t) or x(−t) = −x(t) are pure even or odd; most causal signals (like u(t) and e^{-t}u(t)) mix both!',
    },
  },
  {
    id: 'shift-scale-puzzle',
    name: 'Shift-Scale-Flip x(at+b)',
    domain: 'ct',
    expression: 'tri((t - 1) / 1.5)',
    halfSpan: 6,
    scaleA: 2,
    shiftB: -3,
    params: [],
    metadata: {
      title: 'Precedence of Time Shifting, Scaling & Reversal x(at + b)',
      latex: String.raw`x(a t + b) = x\!\left(a\left(t + \tfrac{b}{a}\right)\right): \quad t_{\text{new}} = \frac{t_{\text{old}} - b}{a}`,
      whatsHappening:
        'Transforming x(t) = tri((t−1)/1.5) into x(2t − 3) shifts by +3 first (or +1.5 after factoring 2), compressing its width by 2 and centering its apex cleanly!',
      why: 'Writing at + b = a(t + b/a) reveals both ways to arrive at the exact same graph: shift by −b first then scale by a, OR scale by a first then shift by −b/a.',
      whatToNotice:
        'Open the "Time Transform" tab and watch the origin landmark dot (originally at 0) jump straight to −b/a = 1.5!',
      misconception:
        'x(2t − 3) does NOT shift right by 3 units—because factor 2 compresses the axis afterward, the true horizontal shift on t is 3/2 = 1.5!',
    },
  },
  {
    id: 'causal-exp-energy',
    name: 'Causal Exp (Energy Signal)',
    domain: 'ct',
    expression: 'exp(-a * t) * u(t)',
    halfSpan: 6,
    scaleA: -1,
    shiftB: 1,
    params: [{ name: 'a', label: 'Decay a', value: 1, min: 0.3, max: 3, step: 0.1 }],
    metadata: {
      title: 'Decaying Exponential ↔ Finite-Energy Signal (E < ∞, P = 0)',
      latex: String.raw`E = \int_{-\infty}^{\infty} e^{-2at}u(t)\,dt = \frac{1}{2a} < \infty \implies P = \lim_{T\to\infty}\frac{E}{2T} = 0`,
      whatsHappening:
        'As window half-width T expands from 1 to 20 s, cumulative energy E(T) levels off smoothly to 1/(2a) (= 0.500 for a = 1) while average power P(T) sinks toward 0.',
      why: 'Square-integrable decaying pulses carry finite total energy across all eternity, so dividing finite E by an infinite duration 2T gives zero average power.',
      whatToNotice:
        'Open the "Energy vs. Power" tab: look how cumulative energy plateaus flat while average power decays as 1/T.',
      misconception:
        'P = 0 does NOT mean the waveform is zero—it means its finite energy is spread over an infinite horizon.',
    },
  },
  {
    id: 'cosine-power',
    name: 'Cosine (Periodic Power Signal)',
    domain: 'ct',
    expression: 'cos(pi * t / 2)',
    halfSpan: 6,
    scaleA: 2,
    shiftB: 0,
    params: [],
    metadata: {
      title: 'Eternal Sinusoid ↔ Periodic Power Signal (E = ∞, 0 < P < ∞)',
      latex: String.raw`T_0 = 4\text{ s}, \qquad P = \frac{1}{T_0}\int_0^{T_0}\cos^2\!\left(\frac{\pi t}{2}\right)dt = \frac{1}{2}`,
      whatsHappening:
        'An eternal 4-second periodic cosine adds equal energy every cycle, so E(T) climbs linearly forever while average power stabilizes at P = 0.500!',
      why: 'Periodic and steady-amplitude waveforms oscillate endlessly without decaying—yielding infinite total energy yet well-defined finite power per cycle.',
      whatToNotice:
        'In the "Energy vs. Power" tab, watch cumulative energy rise endlessly while P(T) converges right to 0.5!',
      misconception:
        'Signals cannot be both finite-energy (E < ∞) and finite-nonzero-power (0 < P < ∞) at the same time.',
    },
  },
  {
    id: 'dt-step-pulse',
    name: 'DT Causal Pulse u[n]−u[n−5]',
    domain: 'dt',
    expression: 'u(n) - u(n - 5)',
    halfSpan: 8,
    scaleA: -1,
    shiftB: 2,
    params: [],
    metadata: {
      title: 'Discrete-Time Parity & Energy: Causal 5-Sample Pulse',
      latex: String.raw`x_e[n] = \tfrac{1}{2}(x[n] + x[-n]), \qquad x_o[n] = \tfrac{1}{2}(x[n] - x[-n]), \qquad E = \sum |x[n]|^2 = 5`,
      whatsHappening:
        'A 5-sample discrete causal pulse splits into a 9-sample symmetric even envelope centered at n = 0 (note x_e[0] = 1!) and an odd sequence vanishing at n = 0.',
      why: 'In discrete time u[0] = 1 (never 0.5!), so causal pulses active at n = 0 put full height 1 into x_e[0] and 0 into x_o[0].',
      whatToNotice:
        'Switch between Even/Odd and Time Transform tabs with scaleA = −1 (time reversal) to flip causal sequences anti-causal!',
      misconception:
        'Time-scaling DT signals by integer |a| > 1 (decimation x[2n]) drops odd samples permanently—unlike continuous time!',
    },
  },
];

export function createDefaultSignalsLabConfig(): SignalsLabConfig {
  return structuredClone(SIGNALS_LAB_PRESETS[0]);
}

function detectJumps(ys: number[], hasDisc: boolean): number[] {
  if (!hasDisc || ys.length < 4) return [];
  const breakSet = new Set<number>();
  for (let i = 1; i < ys.length; i++) {
    const prev = ys[i - 1];
    const curr = ys[i];
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;
    const diff = Math.abs(curr - prev);
    if (diff > 0.18) {
      const left = i >= 2 && Number.isFinite(ys[i - 2]) ? Math.abs(prev - ys[i - 2]) : 0;
      const right = i + 1 < ys.length && Number.isFinite(ys[i + 1]) ? Math.abs(ys[i + 1] - curr) : 0;
      if (diff > 3 * Math.max(left, right, 1e-4)) {
        breakSet.add(i);
        continue;
      }
    }
    if (i + 1 < ys.length && Number.isFinite(ys[i + 1])) {
      const next = ys[i + 1];
      const twoStepDiff = Math.abs(next - prev);
      const sameDirection = (curr - prev) * (next - curr) > 0;
      if (sameDirection && twoStepDiff > 0.18) {
        const leftOuter = i >= 2 && Number.isFinite(ys[i - 2]) ? Math.abs(prev - ys[i - 2]) : 0;
        const rightOuter = i + 2 < ys.length && Number.isFinite(ys[i + 2]) ? Math.abs(ys[i + 2] - next) : 0;
        if (twoStepDiff > 3 * Math.max(leftOuter, rightOuter, 1e-4)) {
          breakSet.add(i);
          breakSet.add(i + 1);
        }
      }
    }
  }
  return Array.from(breakSet).sort((a, b) => a - b);
}

export function evaluateSignalsLab(config: SignalsLabConfig): SignalsLabResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) paramMap[p.name] = p.value;

  const empty = (error?: ParseErrorWithHint): SignalsLabResult => ({
    config,
    coords: [],
    xRe: [],
    xIm: [],
    xBreaks: [],
    xIsComplex: false,
    evenRe: [],
    oddRe: [],
    evenBreaks: [],
    oddBreaks: [],
    parityLabel: 'Neither',
    totalEnergyWindow: 0,
    evenEnergyWindow: 0,
    oddEnergyWindow: 0,
    intermediateCoords: [],
    shiftedRe: [],
    transformedRe: [],
    transformedBreaks: [],
    mappedOriginCoord: null,
    mappedUnitCoord: null,
    horizonCoords: [],
    cumulativeEnergy: [],
    cumulativePower: [],
    classification: 'Zero Signal',
    estimatedPeriod: null,
    warnings: [],
    error,
  });

  if (config.expression.length > MAX_EXPR_LENGTH) {
    return empty({ message: `Expression exceeds ${MAX_EXPR_LENGTH} characters.` });
  }

  const { compiled, error } = compileSignalExpression(config.expression, config.domain, paramMap);
  if (error || !compiled) return empty(error);

  const warnings = [...compiled.warnings];
  const isDt = config.domain === 'dt';
  const rawHalfSpan = Number.isFinite(config.halfSpan) ? Math.abs(config.halfSpan) : (isDt ? 8 : 5);
  const halfSpan = isDt
    ? Math.max(4, Math.min(60, Math.round(rawHalfSpan)))
    : Math.max(1, Math.min(40, rawHalfSpan));

  const scaleA = Number.isFinite(config.scaleA) ? config.scaleA : 1;
  const shiftB = Number.isFinite(config.shiftB) ? config.shiftB : 0;

  if (isDt && Math.abs(scaleA) > 1e-6 && Math.abs(Math.abs(scaleA) - 1) > 1e-6) {
    warnings.push(
      `In discrete time, x[${scaleA}·n + ${shiftB}] evaluates only at integer indices matching Math.round(${scaleA}·n + ${shiftB}) when rounding non-integer arguments.`
    );
  }

  const coords: number[] = isDt
    ? Array.from({ length: 2 * halfSpan + 1 }, (_, i) => -halfSpan + i)
    : Array.from({ length: 481 }, (_, i) => (i === 480 ? halfSpan : -halfSpan + (2 * halfSpan * i) / 480));

  const nPts = coords.length;
  const xRe = new Array<number>(nPts);
  const xIm = new Array<number>(nPts);
  const evenRe = new Array<number>(nPts);
  const oddRe = new Array<number>(nPts);
  const shiftedRe = new Array<number>(nPts);
  const transformedRe = new Array<number>(nPts);
  let xIsComplex = false;

  const evalSafe = (c: number) => {
    const coord = isDt ? Math.round(c) : c;
    const v = compiled.evaluateAt(coord, paramMap);
    return {
      re: Number.isFinite(v.re) ? v.re : 0,
      im: Number.isFinite(v.im) ? v.im : 0,
    };
  };

  let totalEnergyWindow = 0;
  let evenEnergyWindow = 0;
  let oddEnergyWindow = 0;
  let maxEvenDiff = 0;
  let maxOddDiff = 0;
  const dt = isDt ? 1 : (2 * halfSpan) / (nPts - 1);

  for (let i = 0; i < nPts; i++) {
    const c = coords[i];
    const pos = evalSafe(c);
    const neg = evalSafe(-c);
    if (Math.abs(pos.im) > 1e-8) xIsComplex = true;

    xRe[i] = pos.re;
    xIm[i] = pos.im;
    // Standard Even / Odd decomposition: x_e = 0.5*(x(t)+x(-t)), x_o = 0.5*(x(t)-x(-t))
    const eRe = 0.5 * (pos.re + neg.re);
    const eIm = 0.5 * (pos.im + neg.im);
    const oRe = 0.5 * (pos.re - neg.re);
    const oIm = 0.5 * (pos.im - neg.im);
    evenRe[i] = eRe;
    oddRe[i] = oRe;

    maxEvenDiff = Math.max(maxEvenDiff, Math.abs(pos.re - neg.re), Math.abs(pos.im - neg.im));
    maxOddDiff = Math.max(maxOddDiff, Math.abs(pos.re + neg.re), Math.abs(pos.im + neg.im));

    const w = isDt ? 1 : (i === 0 || i === nPts - 1 ? 0.5 * dt : dt);
    totalEnergyWindow += (pos.re * pos.re + pos.im * pos.im) * w;
    evenEnergyWindow += (eRe * eRe + eIm * eIm) * w;
    oddEnergyWindow += (oRe * oRe + oIm * oIm) * w;

    // For Time Transformation:
    // Notice x(c + b) intermediate shift vs x(a*c + b) final
    if (isDt) {
      const argShift = c + Math.round(shiftB);
      const argTrans = scaleA * c + shiftB;
      shiftedRe[i] = evalSafe(argShift).re;
      transformedRe[i] =
        Math.abs(argTrans - Math.round(argTrans)) < 1e-6 ? evalSafe(Math.round(argTrans)).re : 0;
    } else {
      shiftedRe[i] = evalSafe(c + shiftB).re;
      transformedRe[i] = evalSafe(scaleA * c + shiftB).re;
    }
  }

  const parityLabel: 'Even' | 'Odd' | 'Neither' =
    maxEvenDiff < 1e-4 ? 'Even' : maxOddDiff < 1e-4 ? 'Odd' : 'Neither';

  // ---- Expanding Horizon Energy & Power Classification ----
  const horizons = isDt
    ? [2, 4, 8, 12, 18, 26, 36, 50, 70, 100]
    : [1, 2, 4, 7, 11, 16, 22, 30, 40, 55];
  const cumulativeEnergy = new Array<number>(horizons.length);
  const cumulativePower = new Array<number>(horizons.length);

  for (let hIdx = 0; hIdx < horizons.length; hIdx++) {
    const H = horizons[hIdx];
    if (isDt) {
      let eSum = 0;
      for (let n = -H; n <= H; n++) {
        const v = evalSafe(n);
        eSum += v.re * v.re + v.im * v.im;
      }
      cumulativeEnergy[hIdx] = eSum;
      cumulativePower[hIdx] = eSum / (2 * H + 1);
    } else {
      const steps = Math.min(2400, Math.max(320, Math.round(H * 40)));
      const dH = (2 * H) / steps;
      let eInt = 0;
      for (let m = 0; m < steps; m++) {
        const t = -H + (m + 0.5) * dH;
        const v = evalSafe(t);
        eInt += (v.re * v.re + v.im * v.im) * dH;
      }
      cumulativeEnergy[hIdx] = eInt;
      cumulativePower[hIdx] = eInt / (2 * H);
    }
  }

  const eMid = cumulativeEnergy[Math.floor(horizons.length * 0.5)];
  const eLast = cumulativeEnergy[horizons.length - 1];
  const pMid = cumulativePower[Math.floor(horizons.length * 0.5)];
  const pLast = cumulativePower[horizons.length - 1];

  let classification: SignalsLabResult['classification'] = 'Power Signal';
  if (eLast < 1e-9 && totalEnergyWindow < 1e-9) {
    classification = 'Zero Signal';
  } else if (!Number.isFinite(eLast) || pLast > Math.max(50, pMid * 1.85)) {
    classification = 'Unbounded / Neither';
  } else if (eLast < 1e6 && (eLast - eMid) <= Math.max(1e-3, 0.04 * eLast) && pLast < pMid * 0.85) {
    classification = 'Energy Signal';
  } else {
    classification = 'Power Signal';
  }

  // Empirical Periodicity Check for candidate fundamental period T0 / N0
  let estimatedPeriod: number | null = null;
  if (classification === 'Power Signal') {
    if (isDt) {
      for (let cand = 1; cand <= 32; cand++) {
        let maxDiff = 0;
        for (let k = -10; k <= 10; k++) {
          const a = evalSafe(k);
          const b = evalSafe(k + cand);
          maxDiff = Math.max(maxDiff, Math.hypot(a.re - b.re, a.im - b.im));
        }
        if (maxDiff < 1e-4) {
          estimatedPeriod = cand;
          break;
        }
      }
    } else {
      // Sample candidate periods smoothly across [0.25..12]
      const probeCoords = [-2.3, -1.1, 0, 0.7, 1.9, 3.1];
      for (let pStep = 25; pStep <= 1200; pStep += 5) {
        const cand = pStep / 100;
        let maxDiff = 0;
        for (const t of probeCoords) {
          const a = evalSafe(t);
          const b = evalSafe(t + cand);
          maxDiff = Math.max(maxDiff, Math.hypot(a.re - b.re, a.im - b.im));
          if (maxDiff > 1e-3) break;
        }
        if (maxDiff < 1e-3) {
          estimatedPeriod = cand;
          break;
        }
      }
    }
  }

  const mappedOriginCoord = Math.abs(scaleA) > 1e-12 ? -shiftB / scaleA : null;
  const mappedUnitCoord = Math.abs(scaleA) > 1e-12 ? (1 - shiftB) / scaleA : null;

  return {
    config: { ...config, halfSpan, scaleA, shiftB },
    coords,
    xRe,
    xIm,
    xBreaks: isDt ? [] : detectJumps(xRe, compiled.hasDiscontinuitySource),
    xIsComplex,
    evenRe,
    oddRe,
    evenBreaks: isDt ? [] : detectJumps(evenRe, compiled.hasDiscontinuitySource),
    oddBreaks: isDt ? [] : detectJumps(oddRe, compiled.hasDiscontinuitySource),
    parityLabel,
    totalEnergyWindow,
    evenEnergyWindow,
    oddEnergyWindow,
    intermediateCoords: coords,
    shiftedRe,
    transformedRe,
    transformedBreaks: isDt ? [] : detectJumps(transformedRe, compiled.hasDiscontinuitySource),
    mappedOriginCoord,
    mappedUnitCoord,
    horizonCoords: horizons,
    cumulativeEnergy,
    cumulativePower,
    classification,
    estimatedPeriod,
    warnings,
  };
}
