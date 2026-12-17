import { MAX_SAMPLES } from '../math/conventions';
import {
  compileSignalExpression,
  type ParseErrorWithHint,
  type SignalDomain,
} from '../math/parser';
import type { SignalMetadata, SignalParameter } from './types';

export type WindowKind = 'rect' | 'hann' | 'hamming' | 'blackman';
export type DftDisplayMode = 'mag-phase' | 're-im';
export type MagScaleMode = 'linear' | 'db';

export const MAX_DFT_FFT_SIZE = 4096;

export interface DftConfig {
  id: string;
  name: string;
  domain: SignalDomain;
  expression: string;
  /** Number of active signal samples N before zero-padding */
  numSamples: number;
  /** Sampling rate fs (Hz) when domain === 'ct' */
  sampleRate: number;
  /** Start time t0 (s) when domain === 'ct' */
  tStart: number;
  /** Start index n0 when domain === 'dt' */
  nStart: number;
  window: WindowKind;
  /** Zero-padding multiplier (1 = no zero-padding, 2, 4, 8) */
  zeroPadFactor: number;
  centered: boolean;
  /** When domain === 'ct', multiply DFT by dt = 1/fs to compare against CTFT amplitude */
  scaleByDt: boolean;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface DftResult {
  config: DftConfig;
  /** Sample index axis [0..N-1] (CT) or [nStart..nStart+N-1] (DT) */
  sampleIndices: number[];
  /** Physical time axis (s) for CT, or sample indices for DT */
  timeAxis: number[];
  rawRe: number[];
  rawIm: number[];
  windowWeights: number[];
  windowedRe: number[];
  windowedIm: number[];
  xIsComplex: boolean;
  nFft: number;
  /** Ordered bin indices (shifted to [-N/2..N/2-1] when centered, else [0..N-1]) */
  binIndices: number[];
  /** Frequency axis: Hz when domain === 'ct', normalized rad/sample when domain === 'dt' */
  freqAxis: number[];
  dftRe: number[];
  dftIm: number[];
  dftMag: number[];
  dftMagDb: number[];
  dftPhase: number[];
  /** Continuous DTFT envelope of the N-sample windowed sequence (verifies zero-padding!) */
  dtftFreqAxis: number[];
  dtftRe: number[];
  dtftIm: number[];
  dtftMag: number[];
  dtftMagDb: number[];
  dtftPhase: number[];
  dtftPhaseBreaks: number[];
  windowedTimeEnergy: number;
  dftParsevalEnergy: number;
  coherentGain: number;
  dataResolution: number;
  binSpacing: number;
  peakMag: number;
  peakFreq: number;
  hasDiracInCt: boolean;
  warnings: string[];
  error?: ParseErrorWithHint;
}

export const DFT_PRESETS: DftConfig[] = [
  {
    id: 'coherent-vs-leakage',
    name: 'Coherent vs. Leakage',
    domain: 'ct',
    expression: 'cos(2 * pi * f0 * t)',
    numSamples: 32,
    sampleRate: 32,
    tStart: 0,
    nStart: 0,
    window: 'rect',
    zeroPadFactor: 1,
    centered: true,
    scaleByDt: false,
    params: [{ name: 'f0', label: 'Tone freq f₀ (Hz)', value: 5.5, min: 1, max: 15, step: 0.25 }],
    metadata: {
      title: 'Coherent Sampling vs. Spectral Leakage',
      latex: String.raw`X[k] = \sum_{n=0}^{N-1} x[n]\,w[n]\,e^{-j \frac{2\pi}{N_{\text{FFT}}} k n}`,
      whatsHappening:
        'At fs = 32 Hz and N = 32 samples, DFT bins sit every Δf = fs/N = 1 Hz. At f₀ = 5.5 Hz, the tone falls halfway between bins 5 and 6, spreading energy across every bin!',
      why: 'The DFT implicitly assumes the N-sample block repeats periodically. When f₀ is not an integer multiple of fs/N, periodic repetition creates an artificial discontinuity at the edges, causing spectral leakage.',
      whatToNotice:
        'Scrub f₀ from 5.5 Hz down to 5.0 Hz: every single sidelobe drops to zero and only bins ±5 remain nonzero!',
      misconception:
        'Spectral leakage is NOT caused by sampling too slowly—it happens even well below Nyquist whenever the window duration does not contain an exact integer number of cycles.',
    },
  },
  {
    id: 'two-tone-windowing',
    name: 'Two-Tone Windowing',
    domain: 'ct',
    expression: 'cos(2 * pi * 6.25 * t) + A2 * cos(2 * pi * 8.5 * t)',
    numSamples: 64,
    sampleRate: 32,
    tStart: 0,
    nStart: 0,
    window: 'rect',
    zeroPadFactor: 2,
    centered: true,
    scaleByDt: false,
    params: [{ name: 'A2', label: 'Weak tone A₂', value: 0.04, min: 0.01, max: 0.5, step: 0.01 }],
    metadata: {
      title: 'Dynamic Range & Taper Windows (Hann, Hamming, Blackman)',
      latex: String.raw`x_w[n] = x[n]\cdot w[n], \qquad w_{\text{Hann}}[n] = \tfrac{1}{2}\!\left(1 - \cos\tfrac{2\pi n}{N-1}\right)`,
      whatsHappening:
        'A strong 6.25 Hz tone (halfway between DFT bins, amplitude 1.0) sits near a weak 8.5 Hz tone (amplitude 0.04 = −28 dB). Under a Rectangular window, 6.25 Hz leakage sidelobes bury the weak peak.',
      why: 'Tapering both ends of the N-sample block smoothly toward zero eliminates the abrupt periodic boundary jump—trading a slightly wider main lobe for dramatically lower sidelobes (−31 dB Hann, −43 dB Hamming, −58 dB Blackman).',
      whatToNotice:
        'Switch Fig. 2 to dB scale and cycle Windows from Rectangular → Hann → Blackman: watch the −13 dB leakage floor plunge while the weak 8.5 Hz peak stands cleanly above it.',
      misconception:
        'Windowing CANNOT sharpen frequency resolution—it always widens the main lobe slightly in exchange for suppressing sidelobe leakage.',
    },
  },
  {
    id: 'zero-padding-dtft',
    name: 'Zero-Padding (DTFT)',
    domain: 'dt',
    expression: 'u(n) - u(n - L)',
    numSamples: 16,
    sampleRate: 32,
    tStart: 0,
    nStart: 0,
    window: 'rect',
    zeroPadFactor: 4,
    centered: true,
    scaleByDt: false,
    params: [{ name: 'L', label: 'Pulse length L', value: 7, min: 2, max: 14, step: 1 }],
    metadata: {
      title: 'Zero-Padding Samples the Continuous DTFT More Finely',
      latex: String.raw`X[k] = \left. X_w(e^{j\hat{\omega}})\right|_{\hat{\omega} = \frac{2\pi k}{N_{\text{FFT}}}}`,
      whatsHappening:
        'Appending zeros after sample n = N − 1 gives N_FFT = 4·N = 64 DFT bins while keeping the exact same L-sample rectangular pulse.',
      why: 'Adding zeros adds zero new energy or time information—it only evaluates the underlying continuous DTFT X(e^{jω̂}) at a denser grid of frequencies 2πk/N_FFT.',
      whatToNotice:
        'Toggle Zero-Pad between 1×, 2×, 4×, and 8× with "DTFT envelope" enabled: the dashed continuous DTFT curve stays completely frozen while DFT stems fill in along it!',
      misconception:
        'Zero-padding does NOT increase true frequency resolution (two close tones stay merged unless you record more actual samples N).',
    },
  },
  {
    id: 'nyquist-aliasing-dft',
    name: 'Aliased Tone (> fs/2)',
    domain: 'ct',
    expression: 'cos(2 * pi * f0 * t)',
    numSamples: 32,
    sampleRate: 16,
    tStart: 0,
    nStart: 0,
    window: 'rect',
    zeroPadFactor: 1,
    centered: true,
    scaleByDt: false,
    params: [{ name: 'f0', label: 'True freq f₀ (Hz)', value: 11, min: 1, max: 15, step: 0.5 }],
    metadata: {
      title: 'Sampling Aliasing Inside the DFT',
      latex: String.raw`f_{\text{alias}} = \left|f_0 - m f_s\right| \le \frac{f_s}{2}`,
      whatsHappening:
        'With fs = 16 Hz (Nyquist = 8 Hz), a true 11 Hz cosine takes identical sample values x[n] as a 5 Hz cosine—so the DFT shows peaks at ±5 Hz instead of ±11 Hz!',
      why: 'Sampling at intervals Δt = 1/fs makes frequencies separated by integer multiples of fs indistinguishable, folding everything above fs/2 back into [−fs/2, fs/2).',
      whatToNotice:
        'Scrub f₀ smoothly from 7 Hz through 8 Hz up to 12 Hz: once f₀ crosses Nyquist (8 Hz), the positive/negative DFT peaks bounce back toward 0 Hz!',
      misconception:
        'Increasing N or zero-padding N_FFT CANNOT fix aliasing—only raising the physical sample rate fs (or lowpass filtering before sampling) prevents it.',
    },
  },
  {
    id: 'dt-complex-phasor',
    name: 'DT Complex Phasor',
    domain: 'dt',
    expression: 'exp(j * omega0 * n)',
    numSamples: 24,
    sampleRate: 24,
    tStart: 0,
    nStart: 0,
    window: 'hann',
    zeroPadFactor: 4,
    centered: true,
    scaleByDt: false,
    params: [{ name: 'omega0', label: 'Digital freq ω₀ (rad)', value: 1.2, min: -3.14, max: 3.14, step: 0.05 }],
    metadata: {
      title: 'Single-Sided Spectrum of a Complex Exponential',
      latex: String.raw`e^{j\omega_0 n} \;\longrightarrow\; \text{single main lobe at } \hat{\omega} = \omega_0`,
      whatsHappening:
        'Unlike real cosines (which split evenly across +ω₀ and −ω₀), a complex phasor e^{jω₀n} has a single-sided spectrum peaking only at +ω₀.',
      why: 'Real signals always exhibit Hermitian symmetry X[−k] = X*[k], whereas complex I/Q signals distinguish positive and negative frequencies cleanly.',
      whatToNotice:
        'Switch Fig. 2 to Re / Im mode or drag ω₀ negative: only one peak moves across [−π, π) without a conjugate mirror!',
      misconception:
        'Negative frequencies are not unphysical—they represent clockwise phasor rotation needed whenever I and Q channels differ.',
    },
  },
  {
    id: 'ctft-approx-exp',
    name: 'DFT vs. CTFT (Δt·X[k])',
    domain: 'ct',
    expression: 'exp(-a * t) * u(t)',
    numSamples: 64,
    sampleRate: 20,
    tStart: 0,
    nStart: 0,
    window: 'rect',
    zeroPadFactor: 2,
    centered: true,
    scaleByDt: true,
    params: [{ name: 'a', label: 'Decay rate a', value: 1.5, min: 0.4, max: 4, step: 0.1 }],
    metadata: {
      title: 'When Does Δt·FFT(x) Approximate the CTFT?',
      latex: String.raw`X_{\text{CTFT}}(f_k) \approx \Delta t \sum_{n=0}^{N-1} x(n\Delta t)\,e^{-j 2\pi k n / N_{\text{FFT}}}`,
      whatsHappening:
        'Scaling the DFT by Δt = 1/fs = 0.05 turns the discrete sum into a Riemann rectangle approximation of the CTFT integral ∫x(t)e^{-j2πft}dt over [0, N·Δt).',
      why: 'Without multiplying by Δt, raw DFT values scale proportionally with sample rate fs. Even with Δt scaling, DFT remains periodic (aliasing tails above fs/2) and finite-windowed!',
      whatToNotice:
        'At f = 0, Δt·X[0] ≈ 1/a (here 1/1.5 ≈ 0.667), matching the continuous CTFT DC value—toggle "Scale by Δt (1/fs)" off to see the raw N-dependent DFT sum instead.',
      misconception:
        'Calling fft(x) without Δt = 1/fs scaling gives values ~fs times larger than the true CTFT.',
    },
  },
];

export function createDefaultDftConfig(): DftConfig {
  return structuredClone(DFT_PRESETS[0]);
}

export function computeWindowWeights(kind: WindowKind, length: number): number[] {
  if (length <= 0) return [];
  if (length === 1 || kind === 'rect') return new Array(length).fill(1);
  const w = new Array<number>(length);
  const denom = length - 1;
  for (let n = 0; n < length; n++) {
    const ratio = (2 * Math.PI * n) / denom;
    if (kind === 'hann') {
      w[n] = 0.5 * (1 - Math.cos(ratio));
    } else if (kind === 'hamming') {
      w[n] = 0.54 - 0.46 * Math.cos(ratio);
    } else {
      w[n] = 0.42 - 0.5 * Math.cos(ratio) + 0.08 * Math.cos(2 * ratio);
    }
  }
  return w;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT. Length must be a power of 2.
 */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const stepAngle = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(stepAngle);
    const wStepIm = Math.sin(stepAngle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uIdx = i + j;
        const vIdx = uIdx + half;
        const vRe = re[vIdx] * wRe - im[vIdx] * wIm;
        const vIm = re[vIdx] * wIm + im[vIdx] * wRe;

        re[vIdx] = re[uIdx] - vRe;
        im[vIdx] = im[uIdx] - vIm;
        re[uIdx] += vRe;
        im[uIdx] += vIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Exact O(M log M) DFT for arbitrary length M via Radix-2 FFT (power-of-2)
 * or Bluestein's chirp-z convolution (non-power-of-2).
 */
export function computeArbitraryDft(
  inRe: number[],
  inIm: number[],
  nFft: number
): { re: number[]; im: number[] } {
  const m = Math.max(1, Math.floor(nFft));
  if (m === 1) {
    return {
      re: [inRe[0] ?? 0],
      im: [inIm[0] ?? 0],
    };
  }

  // Fast path: power of two
  if ((m & (m - 1)) === 0) {
    const re = new Float64Array(m);
    const im = new Float64Array(m);
    const copyLen = Math.min(inRe.length, m);
    for (let i = 0; i < copyLen; i++) {
      re[i] = inRe[i];
      im[i] = inIm[i];
    }
    fftRadix2(re, im, false);
    return { re: Array.from(re), im: Array.from(im) };
  }

  // General path: Bluestein's algorithm
  let p = 1;
  while (p < 2 * m - 1) p <<= 1;

  const aRe = new Float64Array(p);
  const aIm = new Float64Array(p);
  const bRe = new Float64Array(p);
  const bIm = new Float64Array(p);
  const twoM = 2 * m;

  for (let n = 0; n < m; n++) {
    const modSq = (n * n) % twoM;
    const angle = (Math.PI * modSq) / m;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const xr = n < inRe.length ? inRe[n] : 0;
    const xi = n < inIm.length ? inIm[n] : 0;
    // a[n] = x[n] * exp(-j pi n^2 / m)
    aRe[n] = xr * cosA + xi * sinA;
    aIm[n] = xi * cosA - xr * sinA;

    bRe[n] = cosA;
    bIm[n] = sinA;
    if (n > 0) {
      bRe[p - n] = cosA;
      bIm[p - n] = sinA;
    }
  }

  fftRadix2(aRe, aIm, false);
  fftRadix2(bRe, bIm, false);

  for (let i = 0; i < p; i++) {
    const ar = aRe[i];
    const ai = aIm[i];
    aRe[i] = ar * bRe[i] - ai * bIm[i];
    aIm[i] = ar * bIm[i] + ai * bRe[i];
  }

  fftRadix2(aRe, aIm, true);

  const outRe = new Array<number>(m);
  const outIm = new Array<number>(m);
  for (let k = 0; k < m; k++) {
    const modSq = (k * k) % twoM;
    const angle = (Math.PI * modSq) / m;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    // X[k] = exp(-j pi k^2 / m) * conv[k]
    outRe[k] = aRe[k] * cosA + aIm[k] * sinA;
    outIm[k] = aIm[k] * cosA - aRe[k] * sinA;
  }

  return { re: outRe, im: outIm };
}

function computePhaseArray(re: number[], im: number[]): { phase: number[]; breaks: number[] } {
  let maxMag = 0;
  for (let i = 0; i < re.length; i++) {
    if (Number.isFinite(re[i]) && Number.isFinite(im[i])) {
      maxMag = Math.max(maxMag, Math.hypot(re[i], im[i]));
    }
  }
  const floor = Math.max(1e-6, maxMag * 5e-4);
  const phase = new Array<number>(re.length);
  const breaks: number[] = [];

  for (let i = 0; i < re.length; i++) {
    const r = re[i];
    const imV = im[i];
    if (!Number.isFinite(r) || !Number.isFinite(imV)) {
      phase[i] = NaN;
      continue;
    }
    const mag = Math.hypot(r, imV);
    if (mag < floor) {
      phase[i] = NaN;
      continue;
    }
    const cleanIm = Math.abs(imV) <= Math.max(1e-9, mag * 1e-6) ? 0 : imV;
    const cleanRe = Math.abs(r) <= Math.max(1e-9, mag * 1e-6) ? 0 : r;
    const ph = Math.atan2(cleanIm, cleanRe);
    phase[i] = ph;
    if (i > 0 && Number.isFinite(phase[i - 1]) && Math.abs(ph - phase[i - 1]) > 1.45 * Math.PI) {
      breaks.push(i);
    }
  }
  return { phase, breaks };
}

function toDecibels(mag: number[]): number[] {
  let maxMag = 0;
  for (const m of mag) {
    if (Number.isFinite(m) && m > maxMag) maxMag = m;
  }
  const refFloor = Math.max(1e-12, maxMag * 1e-5); // -100 dB relative floor
  return mag.map((m) => (Number.isFinite(m) ? 20 * Math.log10(Math.max(m, refFloor)) : NaN));
}

export function evaluateDft(config: DftConfig): DftResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) {
    paramMap[p.name] = p.value;
  }

  const { compiled, error } = compileSignalExpression(config.expression, config.domain, paramMap);
  if (error || !compiled) {
    return {
      config,
      sampleIndices: [],
      timeAxis: [],
      rawRe: [],
      rawIm: [],
      windowWeights: [],
      windowedRe: [],
      windowedIm: [],
      xIsComplex: false,
      nFft: 0,
      binIndices: [],
      freqAxis: [],
      dftRe: [],
      dftIm: [],
      dftMag: [],
      dftMagDb: [],
      dftPhase: [],
      dtftFreqAxis: [],
      dtftRe: [],
      dtftIm: [],
      dtftMag: [],
      dtftMagDb: [],
      dtftPhase: [],
      dtftPhaseBreaks: [],
      windowedTimeEnergy: 0,
      dftParsevalEnergy: 0,
      coherentGain: 1,
      dataResolution: 0,
      binSpacing: 0,
      peakMag: 0,
      peakFreq: 0,
      hasDiracInCt: false,
      warnings: [],
      error,
    };
  }

  const warnings: string[] = [];
  const hasDiracInCt = config.domain === 'ct' && compiled.diracs.length > 0;
  if (hasDiracInCt) {
    warnings.push(
      'Continuous-time Dirac δ(t) impulses cannot be sampled uniformly on a discrete grid and evaluate to 0 in the DFT. Use DT delta(n) for unit-sample transforms.'
    );
  } else {
    warnings.push(...compiled.warnings);
  }

  const rawSampleRate = Number.isFinite(config.sampleRate) ? config.sampleRate : 32;
  const fs = config.domain === 'ct' ? Math.max(1e-3, rawSampleRate) : 1;
  const dt = 1 / fs;
  const rawNumSamples = Number.isFinite(config.numSamples) ? config.numSamples : 32;
  let nSamples = Math.max(4, Math.floor(rawNumSamples));
  const maxActiveSamples = Math.min(MAX_SAMPLES, MAX_DFT_FFT_SIZE);
  if (nSamples > maxActiveSamples) {
    nSamples = maxActiveSamples;
    warnings.push(`Active sample count N capped at ${maxActiveSamples.toLocaleString()} for responsive FFT evaluation.`);
  }

  const rawPad = Number.isFinite(config.zeroPadFactor) ? config.zeroPadFactor : 1;
  const padMult = Math.max(1, Math.floor(rawPad));
  let nFft = nSamples * padMult;
  if (nFft > MAX_DFT_FFT_SIZE) {
    nFft = MAX_DFT_FFT_SIZE;
    warnings.push(`FFT size N_FFT capped at ${MAX_DFT_FFT_SIZE.toLocaleString()} points.`);
  }

  const sampleIndices = new Array<number>(nSamples);
  const timeAxis = new Array<number>(nSamples);
  const rawRe = new Array<number>(nSamples);
  const rawIm = new Array<number>(nSamples);
  let xIsComplex = false;
  let hasNonFinite = false;
  const nStart = Number.isFinite(config.nStart) ? Math.round(config.nStart) : 0;
  const tStart = Number.isFinite(config.tStart) ? config.tStart : 0;

  for (let i = 0; i < nSamples; i++) {
    const sampleIdx = config.domain === 'ct' ? i : nStart + i;
    const evalCoord = config.domain === 'ct' ? tStart + i * dt : sampleIdx;
    sampleIndices[i] = sampleIdx;
    timeAxis[i] = evalCoord;
    const val = compiled.evaluateAt(evalCoord, paramMap);
    if (!Number.isFinite(val.re) || !Number.isFinite(val.im)) {
      hasNonFinite = true;
      rawRe[i] = 0;
      rawIm[i] = 0;
    } else {
      rawRe[i] = val.re;
      rawIm[i] = val.im;
      if (Math.abs(val.im) > 1e-10) xIsComplex = true;
    }
  }
  if (hasNonFinite) {
    warnings.push('Some samples evaluated to NaN or Infinity and were replaced with 0 before FFT.');
  }

  const windowWeights = computeWindowWeights(config.window, nSamples);
  const windowedRe = new Array<number>(nSamples);
  const windowedIm = new Array<number>(nSamples);
  let windowedTimeEnergy = 0;
  let weightSum = 0;

  for (let i = 0; i < nSamples; i++) {
    const w = windowWeights[i];
    weightSum += w;
    const wr = rawRe[i] * w;
    const wi = rawIm[i] * w;
    windowedRe[i] = wr;
    windowedIm[i] = wi;
    windowedTimeEnergy += wr * wr + wi * wi;
  }
  const coherentGain = weightSum / nSamples;

  const rawDft = computeArbitraryDft(windowedRe, windowedIm, nFft);

  // Raw Parseval energy invariant before optional dt scaling: (1/N_FFT) * sum |X[k]|^2 === sum |x_w[n]|^2
  let rawSqSum = 0;
  for (let k = 0; k < nFft; k++) {
    rawSqSum += rawDft.re[k] * rawDft.re[k] + rawDft.im[k] * rawDft.im[k];
  }
  const dftParsevalEnergy = rawSqSum / nFft;

  const ampScale = config.domain === 'ct' && config.scaleByDt ? dt : 1;

  // Order bins (fftshift centered vs [0..N_FFT-1])
  const binIndices = new Array<number>(nFft);
  const freqAxis = new Array<number>(nFft);
  const dftRe = new Array<number>(nFft);
  const dftIm = new Array<number>(nFft);
  const dftMag = new Array<number>(nFft);

  const shiftStart = config.centered ? Math.ceil(nFft / 2) : 0;
  let peakMag = -1;
  let peakFreq = 0;

  for (let idx = 0; idx < nFft; idx++) {
    const rawK = (idx + shiftStart) % nFft;
    const signedK = config.centered && rawK >= shiftStart ? rawK - nFft : rawK;
    binIndices[idx] = signedK;
    const fVal =
      config.domain === 'ct' ? (signedK * fs) / nFft : (signedK * 2 * Math.PI) / nFft;
    freqAxis[idx] = fVal;
    const reV = rawDft.re[rawK] * ampScale;
    const imV = rawDft.im[rawK] * ampScale;
    dftRe[idx] = reV;
    dftIm[idx] = imV;
    const mag = Math.hypot(reV, imV);
    dftMag[idx] = mag;
    if (mag > peakMag) {
      peakMag = mag;
      peakFreq = fVal;
    }
  }

  const dftMagDb = toDecibels(dftMag);
  const { phase: dftPhase } = computePhaseArray(dftRe, dftIm);

  // Continuous DTFT envelope of the N-sample windowed sequence over the same axis span
  const dtftPoints = 401;
  const fEnvMin = config.domain === 'ct' ? (config.centered ? -fs / 2 : 0) : (config.centered ? -Math.PI : 0);
  const fEnvMax = config.domain === 'ct' ? (config.centered ? fs / 2 : fs) : (config.centered ? Math.PI : 2 * Math.PI);
  const dtftFreqAxis = new Array<number>(dtftPoints);
  const dtftRe = new Array<number>(dtftPoints).fill(0);
  const dtftIm = new Array<number>(dtftPoints).fill(0);
  const dfEnv = (fEnvMax - fEnvMin) / (dtftPoints - 1);

  for (let m = 0; m < dtftPoints; m++) {
    dtftFreqAxis[m] = m === dtftPoints - 1 ? fEnvMax : fEnvMin + m * dfEnv;
  }

  for (let n = 0; n < nSamples; n++) {
    const xr = windowedRe[n] * ampScale;
    const xi = windowedIm[n] * ampScale;
    if (Math.abs(xr) + Math.abs(xi) < 1e-18) continue;
    const omegaStart = config.domain === 'ct' ? (2 * Math.PI * fEnvMin) / fs : fEnvMin;
    const dOmega = config.domain === 'ct' ? (2 * Math.PI * dfEnv) / fs : dfEnv;
    const dc = Math.cos(-dOmega * n);
    const ds = Math.sin(-dOmega * n);
    let c = 1;
    let s = 0;

    for (let m = 0; m < dtftPoints; m++) {
      if ((m & 63) === 0) {
        const theta = -(omegaStart + m * dOmega) * n;
        c = Math.cos(theta);
        s = Math.sin(theta);
      }
      dtftRe[m] += xr * c - xi * s;
      dtftIm[m] += xr * s + xi * c;
      const nextC = c * dc - s * ds;
      const nextS = s * dc + c * ds;
      c = nextC;
      s = nextS;
    }
  }

  const dtftMag = dtftRe.map((r, i) => Math.hypot(r, dtftIm[i]));
  const dtftMagDb = toDecibels(dtftMag);
  const { phase: dtftPhase, breaks: dtftPhaseBreaks } = computePhaseArray(dtftRe, dtftIm);

  const dataResolution = config.domain === 'ct' ? fs / nSamples : (2 * Math.PI) / nSamples;
  const binSpacing = config.domain === 'ct' ? fs / nFft : (2 * Math.PI) / nFft;

  return {
    config,
    sampleIndices,
    timeAxis,
    rawRe,
    rawIm,
    windowWeights,
    windowedRe,
    windowedIm,
    xIsComplex,
    nFft,
    binIndices,
    freqAxis,
    dftRe,
    dftIm,
    dftMag,
    dftMagDb,
    dftPhase,
    dtftFreqAxis,
    dtftRe,
    dtftIm,
    dtftMag,
    dtftMagDb,
    dtftPhase,
    dtftPhaseBreaks,
    windowedTimeEnergy,
    dftParsevalEnergy,
    coherentGain,
    dataResolution,
    binSpacing,
    peakMag,
    peakFreq,
    hasDiracInCt,
    warnings,
  };
}
