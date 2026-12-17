import { compileSignalExpression, type ParseErrorWithHint } from '../math/parser';
import { matchAnalyticCtft } from './ctft';
import type { SignalMetadata, SignalParameter } from './types';

export type ReconstructionKind = 'sinc' | 'zoh' | 'foh';

export interface SamplingConfig {
  id: string;
  name: string;
  expression: string;
  sampleRate: number;
  tMin: number;
  tMax: number;
  fViewMax: number;
  reconstruction: ReconstructionKind;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface SpectralReplicaImpulse {
  positionHz: number;
  re: number;
  im: number;
  mag: number;
  label: string;
}

export type AliasingStatus = 'ok' | 'nyquist-edge' | 'aliased';

export interface SamplingResult {
  config: SamplingConfig;
  /** Dense continuous time axis for plotting x(t) and x_hat(t) */
  tValues: number[];
  xRe: number[];
  xDiscontinuityIndices: number[];
  xHatRe: number[];
  xHatDiscontinuityIndices: number[];
  /** Discrete sample instants inside [tMin, tMax] */
  sampleTimes: number[];
  sampleValues: number[];
  /** Frequency axis in Hz covering [-fViewMax, fViewMax] */
  freqValues: number[];
  basebandMag: number[];
  basebandDiscontinuityIndices: number[];
  replicatedMag: number[];
  replicatedDiscontinuityIndices: number[];
  basebandImpulses: SpectralReplicaImpulse[];
  replicatedImpulses: SpectralReplicaImpulse[];
  isAnalyticSpectrum: boolean;
  nyquistLimitHz: number;
  estimatedBandwidthHz: number | null;
  aliasedToneHz: number | null;
  aliasingStatus: AliasingStatus;
  reconstructionRmse: number;
  xIsComplex: boolean;
  warnings: string[];
  error?: ParseErrorWithHint;
}

export const SAMPLING_PRESETS: SamplingConfig[] = [
  {
    id: 'cosine-aliasing',
    name: 'Cosine & Aliasing',
    expression: 'cos(2 * pi * f0 * t)',
    sampleRate: 4.5,
    tMin: -1.5,
    tMax: 1.5,
    fViewMax: 8,
    reconstruction: 'sinc',
    params: [{ name: 'f0', label: 'Signal freq f₀ (Hz)', value: 3, min: 0.5, max: 6, step: 0.25 }],
    metadata: {
      title: 'Sub-Nyquist Sampling & Aliasing (Wagon-Wheel Effect)',
      latex: String.raw`f_s = 4.5\text{ Hz} < 2 f_0 = 6\text{ Hz} \;\implies\; f_{\text{alias}} = |f_0 - f_s| = 1.5\text{ Hz}`,
      whatsHappening:
        'A 3 Hz cosine is sampled at fs = 4.5 Hz—below its Nyquist rate of 2·f₀ = 6 Hz. Both the true 3 Hz blue wave and a slower 1.5 Hz vermilion wave pass through every blue sample dot!',
      why: 'Sampling replicates X(f) every fs Hz. When fs < 2·f₀, the ±1 spectral replicas at ±(f₀ − fs) = ∓1.5 Hz cross inside the yellow [−fs/2, fs/2] lowpass filter band and become indistinguishable from a real 1.5 Hz tone.',
      whatToNotice:
        'Scrub Sample Rate fs past 6.0 Hz: the k = ±1 spectral impulses step outside the yellow Nyquist band and the vermilion reconstructed curve snaps right onto the blue curve!',
      misconception:
        'Once a high-frequency tone aliases during sampling, NO reconstruction filter (even ideal sinc) can tell the aliased signal apart from the low-frequency masquerade.',
    },
  },
  {
    id: 'nyquist-trap',
    name: 'Exact Nyquist Trap (2f₀)',
    expression: 'sin(2 * pi * f0 * t + phi)',
    sampleRate: 4,
    tMin: -1.5,
    tMax: 1.5,
    fViewMax: 7,
    reconstruction: 'sinc',
    params: [
      { name: 'f0', label: 'Tone freq f₀ (Hz)', value: 2, min: 0.5, max: 4, step: 0.25 },
      { name: 'phi', label: 'Phase φ (rad)', value: 0, min: -1.57, max: 1.57, step: 0.05 },
    ],
    metadata: {
      title: 'Why Strict Inequality fs > 2 f_max Matters',
      latex: String.raw`x[n] = \sin(2\pi f_0 n T_s)\big|_{f_s = 2 f_0} = \sin(\pi n) = 0`,
      whatsHappening:
        'At exact Nyquist fs = 2·f₀ = 4 Hz with φ = 0, every single sample lands right on a zero crossing of sin(2π·2t)—so the sampled signal is identically zero!',
      why: 'In the frequency domain, the +f₀ and −f₀ replicas cancel each other at ±fs/2 when φ = 0. Sampling strictly faster than 2·f_max separates the replicas with safety margin.',
      whatToNotice:
        'Drag φ away from 0 to see amplitude recover (still phase-distorted at fs = 2·f₀), then nudge fs up to 4.4 Hz so any phase reconstructs cleanly.',
      misconception:
        'Sampling at "exactly 2·f_max" is NOT always sufficient—sinusoids at exact half-sample rate depend on sampling phase and fail completely at φ = 0.',
    },
  },
  {
    id: 'bandlimited-sinc',
    name: 'Bandlimited Sinc',
    expression: 'sinc(B * t)',
    sampleRate: 3,
    tMin: -3,
    tMax: 3,
    fViewMax: 6,
    reconstruction: 'sinc',
    params: [{ name: 'B', label: 'Bandwidth B (Hz)', value: 2, min: 0.5, max: 4, step: 0.25 }],
    metadata: {
      title: 'Ideal Whittaker–Shannon Reconstruction of Bandlimited Signals',
      latex: String.raw`\hat{x}(t) = \sum_{n=-\infty}^{\infty} x(nT_s)\,\operatorname{sinc}\!\left(\frac{t - nT_s}{T_s}\right)`,
      whatsHappening:
        'sinc(B·t) has exact brick-wall spectrum rect(f/B) supported on [−B/2, B/2] (f_max = B/2 = 1 Hz, Nyquist rate = B = 2 Hz).',
      why: 'Whenever fs > B, the periodic brick-wall copies rect((f − k·fs)/B) never touch! An ideal lowpass filter over [−fs/2, fs/2] extracts the exact baseband rectangle—corresponding to sinc interpolation in time.',
      whatToNotice:
        'In Fig. 2, drag B up toward 3 Hz (or fs down below 2 Hz): watch the neighboring brick-wall rectangles collide inside the yellow Nyquist band!',
      misconception:
        'Time-domain sinc interpolation is not an approximation—for strictly bandlimited signals sampled above Nyquist, it is mathematically exact.',
    },
  },
  {
    id: 'two-tone-aliasing',
    name: 'Two-Tone Partial Alias',
    expression: 'cos(2 * pi * 1 * t) + 0.6 * cos(2 * pi * 4 * t)',
    sampleRate: 6,
    tMin: -1.5,
    tMax: 1.5,
    fViewMax: 9,
    reconstruction: 'sinc',
    params: [],
    metadata: {
      title: 'One Component Survives, One Component Aliases',
      latex: String.raw`f_s = 6\text{ Hz} \implies f_1 = 1\text{ Hz (safe)},\quad f_2 = 4\text{ Hz} \to |4 - 6| = 2\text{ Hz (aliased)}`,
      whatsHappening:
        'With fs = 6 Hz (Nyquist limit fs/2 = 3 Hz), the 1 Hz term stays faithful while the 4 Hz term folds back into 2 Hz.',
      why: 'Real signals contain multiple frequencies; every component above fs/2 folds across the Nyquist boundary into [−fs/2, fs/2], corrupting the in-band spectrum.',
      whatToNotice:
        'Raise fs past 8.5 Hz to rescue the 4 Hz component and bring reconstruction RMSE close to zero.',
      misconception:
        'An anti-aliasing lowpass filter before the ADC removes the 4 Hz component rather than letting it masquerade at 2 Hz.',
    },
  },
  {
    id: 'gaussian-zoh-compare',
    name: 'Gaussian & DAC Hold',
    expression: 'exp(-a * t^2)',
    sampleRate: 5,
    tMin: -2,
    tMax: 2,
    fViewMax: 7,
    reconstruction: 'zoh',
    params: [{ name: 'a', label: 'Sharpness a', value: 3, min: 0.5, max: 8, step: 0.25 }],
    metadata: {
      title: 'Ideal Sinc vs. Zero-Order Hold (ZOH) & Linear Hold',
      latex: String.raw`\hat{x}_{\text{ZOH}}(t) = x(nT_s), \quad nT_s \le t < (n+1)T_s`,
      whatsHappening:
        'Real digital-to-analog converters (DACs) typically hold each sample flat until the next clock tick (Zero-Order Hold staircase) instead of computing infinite sinc sums.',
      why: 'Holding a sample constant convolves the impulse train with rect((t − Ts/2)/Ts), creating high-frequency staircase ripples and a slight Ts/2 phase delay.',
      whatToNotice:
        'Switch Reconstruction between ZOH, Linear (FOH), and Ideal Sinc to compare staircase error vs smooth sinc recovery.',
      misconception:
        'A Gaussian is time-limited in practice but technically has infinite spectral tails—yet once its tails are tiny beyond fs/2, aliasing error becomes negligible.',
    },
  },
];

export function createDefaultSamplingConfig(): SamplingConfig {
  return structuredClone(SAMPLING_PRESETS[0]);
}

function sincNorm(x: number): number {
  if (Math.abs(x) < 1e-12) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function fmtNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  return Number(v.toFixed(3)).toString();
}

function formatImpulseLabel(re: number, im: number, pos: number): string {
  const mag = Math.hypot(re, im);
  let coeffStr = '';
  if (Math.abs(im) < 1e-6) {
    if (Math.abs(re - 1) < 1e-6) coeffStr = '';
    else if (Math.abs(re + 1) < 1e-6) coeffStr = '-';
    else coeffStr = `${fmtNum(re)}·`;
  } else if (Math.abs(re) < 1e-6) {
    const absIm = Math.abs(im);
    const jPart = Math.abs(absIm - 1) < 1e-6 ? 'j' : `${fmtNum(absIm)}j`;
    coeffStr = `${im < 0 ? '-' : ''}${jPart}·`;
  } else {
    coeffStr = `${fmtNum(mag)}·`;
  }
  if (Math.abs(pos) < 1e-6) return `${coeffStr}δ(f)`;
  const posStr = fmtNum(Math.abs(pos));
  return `${coeffStr}δ(f ${pos > 0 ? '-' : '+'} ${posStr})`;
}

export function evaluateSampling(config: SamplingConfig): SamplingResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) {
    paramMap[p.name] = p.value;
  }

  const { compiled, error } = compileSignalExpression(config.expression, 'ct', paramMap);
  const rawFs = Number.isFinite(config.sampleRate) ? config.sampleRate : 4.5;
  const fs = Math.max(0.25, rawFs);
  const Ts = 1 / fs;
  const nyquistLimitHz = fs / 2;

  if (error || !compiled) {
    return {
      config,
      tValues: [],
      xRe: [],
      xDiscontinuityIndices: [],
      xHatRe: [],
      xHatDiscontinuityIndices: [],
      sampleTimes: [],
      sampleValues: [],
      freqValues: [],
      basebandMag: [],
      basebandDiscontinuityIndices: [],
      replicatedMag: [],
      replicatedDiscontinuityIndices: [],
      basebandImpulses: [],
      replicatedImpulses: [],
      isAnalyticSpectrum: false,
      nyquistLimitHz,
      estimatedBandwidthHz: null,
      aliasedToneHz: null,
      aliasingStatus: 'ok',
      reconstructionRmse: 0,
      xIsComplex: false,
      warnings: [],
      error,
    };
  }

  const warnings = [...compiled.warnings];
  const tStart = Math.min(config.tMin, config.tMax);
  const tEnd = Math.max(config.tMin, config.tMax);
  const rawFView = Number.isFinite(config.fViewMax) ? config.fViewMax : 12;
  const fViewMax = Math.max(1, Math.abs(rawFView));

  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd) || tEnd <= tStart) {
    return {
      config,
      tValues: [],
      xRe: [],
      xDiscontinuityIndices: [],
      xHatRe: [],
      xHatDiscontinuityIndices: [],
      sampleTimes: [],
      sampleValues: [],
      freqValues: [],
      basebandMag: [],
      basebandDiscontinuityIndices: [],
      replicatedMag: [],
      replicatedDiscontinuityIndices: [],
      basebandImpulses: [],
      replicatedImpulses: [],
      isAnalyticSpectrum: false,
      nyquistLimitHz,
      estimatedBandwidthHz: null,
      aliasedToneHz: null,
      aliasingStatus: 'ok',
      reconstructionRmse: 0,
      xIsComplex: false,
      warnings: [...warnings, 'Time range must satisfy tMax > tMin.'],
    };
  }

  if (compiled.diracs.length > 0) {
    warnings.push(
      'Continuous-time Dirac δ(t) impulses cannot be sampled at finite amplitudes and evaluate to 0 on the uniform sampling grid.'
    );
  }

  // 1. Inspect spectral structure up front so dense plot resolution & replica bounds adapt cleanly to kHz rates
  const spanT = tEnd - tStart;
  const matched = matchAnalyticCtft(config.expression, paramMap);
  let fMaxHint = fs;
  if (matched) {
    for (const d of matched.spectralDiracsHz) {
      fMaxHint = Math.max(fMaxHint, Math.abs(d.positionHz));
    }
    for (const dfEdge of matched.discontinuityFreqsHz) {
      fMaxHint = Math.max(fMaxHint, Math.abs(dfEdge));
    }
  }

  // Dense continuous waveform x(t) over [tStart, tEnd], scaling up for fast waves cleanly inside MAX_SAMPLES
  const targetDense = Math.ceil(spanT * Math.max(fMaxHint, fs, 50) * 12) + 1;
  const nDense = Math.max(601, Math.min(4801, targetDense));
  const dtDense = spanT / (nDense - 1);
  const plotSampleRate = (nDense - 1) / spanT;
  const plotNyquist = plotSampleRate / 2;
  if (fMaxHint > plotNyquist * 0.92) {
    warnings.push(
      `Time window [${fmtNum(tStart)}, ${fmtNum(tEnd)}]s spans too many high-frequency cycles for ${nDense.toLocaleString()} plot points (plot Nyquist ≈ ${Math.round(plotNyquist)} Hz). Narrow [t_min, t_max] (e.g. ms scale) to inspect ${Math.round(fMaxHint)} Hz waves clearly.`
    );
  }

  const tValues = new Array<number>(nDense);
  const xRe = new Array<number>(nDense);
  let xIsComplex = false;

  for (let i = 0; i < nDense; i++) {
    const t = i === nDense - 1 ? tEnd : tStart + i * dtDense;
    tValues[i] = t;
    const v = compiled.evaluateAt(t, paramMap);
    xRe[i] = Number.isFinite(v.re) ? v.re : 0;
    if (Number.isFinite(v.im) && Math.abs(v.im) > 1e-8) xIsComplex = true;
  }

  if (xIsComplex) {
    warnings.push('Signal is complex-valued; Fig. 1 displays and reconstructs the real part Re{x(t)}.');
  }

  // Detect jumps on x(t)
  const xDiscontinuityIndices: number[] = [];
  if (compiled.hasDiscontinuitySource) {
    for (let i = 1; i < nDense; i++) {
      const diff = Math.abs(xRe[i] - xRe[i - 1]);
      if (diff > 0.2) {
        const left = i >= 2 ? Math.abs(xRe[i - 1] - xRe[i - 2]) : 0;
        const right = i + 1 < nDense ? Math.abs(xRe[i + 1] - xRe[i]) : 0;
        if (diff > 3 * Math.max(left, right, 1e-4)) xDiscontinuityIndices.push(i);
      }
    }
  }

  // 2. Uniform samples x[n] = x(n * Ts), without cutting off mid-axis at high fs
  const visibleNMin = Math.ceil((tStart - 1e-9) * fs);
  const visibleNMax = Math.floor((tEnd + 1e-9) * fs);
  const totalVisible = visibleNMax >= visibleNMin ? visibleNMax - visibleNMin + 1 : 0;
  const maxDisplayedMarkers = 3600;
  const markerStride = totalVisible > maxDisplayedMarkers ? Math.ceil(totalVisible / maxDisplayedMarkers) : 1;

  if (totalVisible > maxDisplayedMarkers) {
    warnings.push(
      `${totalVisible.toLocaleString()} samples fall inside [${fmtNum(tStart)}, ${fmtNum(tEnd)}]s; displaying every ${markerStride}th marker cleanly. Narrow [t_min, t_max] to inspect individual stems.`
    );
  }

  const sampleTimes: number[] = [];
  const sampleValues: number[] = [];
  for (let n = visibleNMin; n <= visibleNMax; n += markerStride) {
    const tn = n * Ts;
    const v = compiled.evaluateAt(tn, paramMap);
    sampleTimes.push(tn);
    sampleValues.push(Number.isFinite(v.re) ? v.re : 0);
  }

  // Memoized sample evaluator x[n] for O(1) localized reconstruction at any sample rate
  const sampleCache = new Map<number, number>();
  const getSample = (n: number): number => {
    const cached = sampleCache.get(n);
    if (cached !== undefined) return cached;
    const v = compiled.evaluateAt(n * Ts, paramMap);
    const val = Number.isFinite(v.re) ? v.re : 0;
    sampleCache.set(n, val);
    return val;
  };

  // Seed cache for moderate windows or use local ±96 neighborhood for high-rate kHz sampling
  const sincGuard = 96;
  const useFullGuardSum = totalVisible <= 320;
  const extNMin = visibleNMin - sincGuard;
  const extNMax = visibleNMax + sincGuard;
  if (useFullGuardSum && config.reconstruction === 'sinc') {
    for (let n = extNMin; n <= extNMax; n++) {
      getSample(n);
    }
  }

  // 3. Reconstruction x_hat(t) over tValues
  const xHatRe = new Array<number>(nDense);
  const xHatDiscontinuityIndices: number[] = [];

  if (config.reconstruction === 'sinc') {
    for (let i = 0; i < nDense; i++) {
      const t = tValues[i];
      const nCenter = Math.round(t * fs);
      const lo = useFullGuardSum ? extNMin : nCenter - sincGuard;
      const hi = useFullGuardSum ? extNMax : nCenter + sincGuard;
      let sum = 0;
      for (let n = lo; n <= hi; n++) {
        const val = getSample(n);
        if (val === 0) continue;
        sum += val * sincNorm((t - n * Ts) * fs);
      }
      xHatRe[i] = sum;
    }
  } else if (config.reconstruction === 'zoh') {
    let prevHoldIdx = -Infinity;
    for (let i = 0; i < nDense; i++) {
      const t = tValues[i];
      const nHold = Math.floor((t + 1e-12) * fs);
      const val = getSample(nHold);
      xHatRe[i] = val;
      if (i > 0 && nHold !== prevHoldIdx && Math.abs(val - xHatRe[i - 1]) > 1e-4) {
        xHatDiscontinuityIndices.push(i);
      }
      prevHoldIdx = nHold;
    }
  } else {
    // First-Order Hold (piecewise linear between adjacent samples)
    for (let i = 0; i < nDense; i++) {
      const t = tValues[i];
      const u = t * fs;
      const n0 = Math.floor(u);
      const frac = u - n0;
      const v0 = getSample(n0);
      const v1 = getSample(n0 + 1);
      xHatRe[i] = v0 + frac * (v1 - v0);
    }
  }

  // Compute reconstruction RMSE across interior of [tStart, tEnd]
  let sqErrSum = 0;
  for (let i = 0; i < nDense; i++) {
    const diff = xRe[i] - xHatRe[i];
    sqErrSum += diff * diff;
  }
  const reconstructionRmse = Math.sqrt(sqErrSum / nDense);

  // 4. Frequency-domain view: Baseband |X(f)| vs. Sampled Replicas |sum_k X(f - k*fs)|
  const nFreq = 601;
  const df = (2 * fViewMax) / (nFreq - 1);
  const freqValues = new Array<number>(nFreq);
  for (let m = 0; m < nFreq; m++) {
    freqValues[m] = m === nFreq - 1 ? fViewMax : -fViewMax + m * df;
  }

  const basebandMag = new Array<number>(nFreq).fill(0);
  const replicatedMag = new Array<number>(nFreq).fill(0);
  const basebandDiscontinuityIndices: number[] = [];
  const replicatedDiscontinuityIndices: number[] = [];
  const basebandImpulses: SpectralReplicaImpulse[] = [];
  const replicatedImpulses: SpectralReplicaImpulse[] = [];

  let isAnalyticSpectrum = false;
  let estimatedBandwidthHz: number | null = null;
  let aliasedToneHz: number | null = null;
  let aliasingStatus: AliasingStatus = 'ok';

  const kReplicaMax = Math.min(64, Math.ceil((fViewMax + Math.max(fMaxHint, 10)) / fs) + 2);

  if (matched) {
    isAnalyticSpectrum = true;
    const baseRe = new Array<number>(nFreq);
    const baseIm = new Array<number>(nFreq);
    const repRe = new Array<number>(nFreq).fill(0);
    const repIm = new Array<number>(nFreq).fill(0);

    for (let m = 0; m < nFreq; m++) {
      const f = freqValues[m];
      const b = matched.evaluateAtHz(f);
      baseRe[m] = b.re;
      baseIm[m] = b.im;
      basebandMag[m] = Number.isFinite(b.re) && Number.isFinite(b.im) ? Math.hypot(b.re, b.im) : NaN;

      let sr = 0;
      let si = 0;
      for (let k = -kReplicaMax; k <= kReplicaMax; k++) {
        const c = matched.evaluateAtHz(f - k * fs);
        if (Number.isFinite(c.re) && Number.isFinite(c.im)) {
          sr += c.re;
          si += c.im;
        }
      }
      repRe[m] = sr;
      repIm[m] = si;
      replicatedMag[m] = Math.hypot(sr, si);
    }

    // Discontinuities in baseband and replicated spectra (e.g. sinc(B*t) -> rect(f/B))
    for (const dfJump of matched.discontinuityFreqsHz) {
      for (let m = 1; m < nFreq; m++) {
        if (
          (freqValues[m - 1] <= dfJump && freqValues[m] >= dfJump) ||
          (freqValues[m - 1] >= dfJump && freqValues[m] <= dfJump)
        ) {
          if (!Number.isFinite(basebandMag[m]) || Math.abs(basebandMag[m] - basebandMag[m - 1]) > 1e-4) {
            basebandDiscontinuityIndices.push(m);
          }
        }
        for (let k = -kReplicaMax; k <= kReplicaMax; k++) {
          const shiftedJump = dfJump + k * fs;
          if (
            (freqValues[m - 1] <= shiftedJump && freqValues[m] >= shiftedJump) ||
            (freqValues[m - 1] >= shiftedJump && freqValues[m] <= shiftedJump)
          ) {
            if (Math.abs(replicatedMag[m] - replicatedMag[m - 1]) > 1e-4) {
              replicatedDiscontinuityIndices.push(m);
            }
          }
        }
      }
    }

    // Spectral Dirac impulses: baseband vs replicated sum (handles exact cancellations like sin(2*pi*2*t) at fs=4!)
    for (const d of matched.spectralDiracsHz) {
      if (Math.abs(d.positionHz) <= fViewMax + 1e-6) {
        basebandImpulses.push({
          positionHz: d.positionHz,
          re: d.re,
          im: d.im,
          mag: d.mag,
          label: formatImpulseLabel(d.re, d.im, d.positionHz),
        });
      }
      for (let k = -kReplicaMax; k <= kReplicaMax; k++) {
        const pos = d.positionHz + k * fs;
        if (Math.abs(pos) > fViewMax + 1e-6) continue;
        const existing = replicatedImpulses.find((r) => Math.abs(r.positionHz - pos) < 1e-6);
        if (existing) {
          existing.re += d.re;
          existing.im += d.im;
          existing.mag = Math.hypot(existing.re, existing.im);
        } else {
          replicatedImpulses.push({
            positionHz: pos,
            re: d.re,
            im: d.im,
            mag: d.mag,
            label: '',
          });
        }
      }
    }

    // Drop impulses that cancelled to zero (e.g. exact Nyquist sine trap!) and format labels
    for (let idx = replicatedImpulses.length - 1; idx >= 0; idx--) {
      const imp = replicatedImpulses[idx];
      if (imp.mag < 1e-7) {
        replicatedImpulses.splice(idx, 1);
      } else {
        imp.label = formatImpulseLabel(imp.re, imp.im, imp.positionHz);
      }
    }

    // Aliasing analysis
    if (matched.hasSpectralImpulses && matched.spectralDiracsHz.length > 0) {
      let maxTone = 0;
      let hasOutOfBand = false;
      let hasBoundary = false;
      for (const d of matched.spectralDiracsHz) {
        const af = Math.abs(d.positionHz);
        if (af > maxTone) maxTone = af;
        if (af > nyquistLimitHz + 1e-5) {
          hasOutOfBand = true;
          const folded = Math.abs(af - Math.round(af / fs) * fs);
          aliasedToneHz = folded;
        } else if (Math.abs(af - nyquistLimitHz) <= 1e-4) {
          hasBoundary = true;
        }
      }
      estimatedBandwidthHz = maxTone;
      aliasingStatus = hasOutOfBand ? 'aliased' : hasBoundary ? 'nyquist-edge' : 'ok';
    } else {
      // Continuous-spectrum bandwidth & out-of-band energy check
      const fProbeMax = Math.max(fViewMax, nyquistLimitHz * 4, 20);
      const nProbe = 601;
      const dProbe = (2 * fProbeMax) / (nProbe - 1);
      let totalE = 0;
      let inBandE = 0;
      const probeMagSq = new Array<number>(nProbe);
      const probeFreqs = new Array<number>(nProbe);
      for (let i = 0; i < nProbe; i++) {
        const f = -fProbeMax + i * dProbe;
        probeFreqs[i] = f;
        const c = matched.evaluateAtHz(f);
        const mSq = Number.isFinite(c.re) && Number.isFinite(c.im) ? c.re * c.re + c.im * c.im : 0;
        probeMagSq[i] = mSq;
        totalE += mSq * dProbe;
        if (Math.abs(f) <= nyquistLimitHz) inBandE += mSq * dProbe;
      }
      // 99% energy bandwidth
      let cumE = 0;
      const halfCenter = Math.floor(nProbe / 2);
      for (let offset = 0; offset <= halfCenter; offset++) {
        cumE += (offset === 0 ? probeMagSq[halfCenter] : probeMagSq[halfCenter + offset] + probeMagSq[halfCenter - offset]) * dProbe;
        if (totalE > 0 && cumE >= 0.99 * totalE) {
          estimatedBandwidthHz = Math.abs(probeFreqs[halfCenter + offset]);
          break;
        }
      }
      if (matched.discontinuityFreqsHz.length > 0 && matched.discontinuityFreqsHz.every((f) => Math.abs(f) > 1e-6)) {
        // Exact support edge for sinc(B*t) -> rect(f/B)
        estimatedBandwidthHz = Math.max(...matched.discontinuityFreqsHz.map(Math.abs));
      }
      const outBandFrac = totalE > 1e-12 ? (totalE - inBandE) / totalE : 0;
      if (outBandFrac > 0.02 || (estimatedBandwidthHz !== null && estimatedBandwidthHz > nyquistLimitHz + 0.05)) {
        aliasingStatus = 'aliased';
      } else if (estimatedBandwidthHz !== null && Math.abs(estimatedBandwidthHz - nyquistLimitHz) <= 0.05) {
        aliasingStatus = 'nyquist-edge';
      }
    }
  } else {
    // Numerical fallback CTFT over extended window for arbitrary expressions
    const fGridMax = fViewMax + kReplicaMax * fs;
    const nNumT = Math.max(1001, Math.min(4001, Math.ceil(spanT * fViewMax * 2.5) + 1));
    const dtNum = spanT / (nNumT - 1);
    const numTimeRe = new Array<number>(nNumT);
    const numTimeIm = new Array<number>(nNumT);
    const numTs = new Array<number>(nNumT);
    for (let i = 0; i < nNumT; i++) {
      const t = tStart + i * dtNum;
      numTs[i] = t;
      const v = compiled.evaluateAt(t, paramMap);
      numTimeRe[i] = Number.isFinite(v.re) ? v.re : 0;
      numTimeIm[i] = Number.isFinite(v.im) ? v.im : 0;
    }

    const evalNumAtF = (fTarget: number) => {
      let sr = 0;
      let si = 0;
      for (let i = 0; i < nNumT; i++) {
        const w = i === 0 || i === nNumT - 1 ? 0.5 * dtNum : dtNum;
        const theta = -2 * Math.PI * fTarget * numTs[i];
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        sr += w * (numTimeRe[i] * c - numTimeIm[i] * s);
        si += w * (numTimeRe[i] * s + numTimeIm[i] * c);
      }
      return { re: sr, im: si };
    };
    void fGridMax;

    const kNumMax = Math.min(12, Math.max(2, Math.ceil(fViewMax / fs) + 1));
    for (let m = 0; m < nFreq; m++) {
      const f = freqValues[m];
      const b = evalNumAtF(f);
      basebandMag[m] = Math.hypot(b.re, b.im);
      let sr = b.re;
      let si = b.im;
      for (let k = -kNumMax; k <= kNumMax; k++) {
        if (k === 0) continue;
        const c = evalNumAtF(f - k * fs);
        sr += c.re;
        si += c.im;
      }
      replicatedMag[m] = Math.hypot(sr, si);
    }

    // 99% energy check inside visible window
    let totalE = 0;
    let inBandE = 0;
    for (let m = 0; m < nFreq; m++) {
      const mSq = basebandMag[m] * basebandMag[m];
      totalE += mSq * df;
      if (Math.abs(freqValues[m]) <= nyquistLimitHz) inBandE += mSq * df;
    }
    const outBandFrac = totalE > 1e-12 ? (totalE - inBandE) / totalE : 0;
    if (outBandFrac > 0.03) aliasingStatus = 'aliased';
  }

  return {
    config,
    tValues,
    xRe,
    xDiscontinuityIndices,
    xHatRe,
    xHatDiscontinuityIndices,
    sampleTimes,
    sampleValues,
    freqValues,
    basebandMag,
    basebandDiscontinuityIndices,
    replicatedMag,
    replicatedDiscontinuityIndices,
    basebandImpulses,
    replicatedImpulses,
    isAnalyticSpectrum,
    nyquistLimitHz,
    estimatedBandwidthHz,
    aliasedToneHz,
    aliasingStatus,
    reconstructionRmse,
    xIsComplex,
    warnings,
  };
}
