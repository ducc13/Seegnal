import { evaluateSignal } from './evaluate';
import type { SignalDefinition, SignalMetadata } from './types';

export type RocMode = 'causal' | 'anticausal' | 'two-sided';

export interface PoleZeroEntry {
  id: string;
  re: number;
  im: number;
  conjugatePair: boolean;
}

export interface ExpandedRoot {
  re: number;
  im: number;
  mag: number;
  angle: number;
}

export interface ZTransformConfig {
  id: string;
  name: string;
  gain: number;
  zeros: PoleZeroEntry[];
  poles: PoleZeroEntry[];
  rocMode: RocMode;
  /** Index i means ring r_sorted[i] < |z| < r_sorted[i + 1] when rocMode === 'two-sided' */
  rocRingIndex: number;
  nMin: number;
  nMax: number;
  metadata?: SignalMetadata;
}

export interface ZTransformResult {
  config: ZTransformConfig;
  expandedZeros: ExpandedRoot[];
  expandedPoles: ExpandedRoot[];
  /** Rational coefficients in powers of z^-1: H(z) = sum(b[k] z^-k) / sum(a[k] z^-k) */
  numCoeffs: number[];
  denCoeffs: number[];
  rocInner: number;
  rocOuter: number;
  rocLabel: string;
  availableRings: Array<{ inner: number; outer: number; label: string }>;
  isUnitCircleInRoc: boolean;
  isCausal: boolean;
  isBiboStable: boolean;
  isFir: boolean;
  /** Implicit zeros at z = 0 arising when denominator degree in z^-1 exceeds numerator degree (max(0, N - M)) */
  originZeroCount: number;
  /** Implicit poles at z = 0 arising when numerator degree in z^-1 exceeds denominator degree (max(0, M - N)) */
  originPoleCount: number;
  /** Distinct finite nonzero pole radii sorted ascending */
  uniquePoleRadii: number[];
  /** Unit-circle frequency evaluation over [-pi, pi] */
  omegaValues: number[];
  freqMag: number[];
  freqMagDb: number[];
  freqPhase: number[];
  freqPhaseBreaks: number[];
  /** Exact impulse response h[n] over [nMin, nMax] */
  nValues: number[];
  hRe: number[];
  hIm: number[];
  hIsComplex: boolean;
  peakMag: number;
  peakOmega: number;
  warnings: string[];
}

export const Z_PRESETS: ZTransformConfig[] = [
  {
    id: 'first-order-lpf',
    name: '1st-Order Lowpass',
    gain: 1,
    zeros: [{ id: 'z1', re: -0.9, im: 0, conjugatePair: false }],
    poles: [{ id: 'p1', re: 0.75, im: 0, conjugatePair: false }],
    rocMode: 'causal',
    rocRingIndex: 0,
    nMin: -4,
    nMax: 24,
    metadata: {
      title: 'Single-Pole Causal Lowpass Filter',
      latex: String.raw`H(z) = \frac{1 + 0.9\,z^{-1}}{1 - 0.75\,z^{-1}}, \qquad \text{ROC: } |z| > 0.75`,
      whatsHappening:
        'A pole at z = 0.75 boosts low frequencies near ω̂ = 0 (z = 1) while a zero near z = −1 attenuates high frequencies near ω̂ = ±π.',
      why: 'Geometric distance from point e^{jω̂} on the unit circle to zeros shapes the numerator, while distance to poles sits in the denominator—so getting close to a pole creates a peak, and hitting a zero creates a dip!',
      whatToNotice:
        'Drag the pole past z = 1.0 across the unit circle: h[n] immediately switches from decaying to blowing up exponentially!',
      misconception:
        'A pole outside the unit circle (|p| > 1) does NOT automatically mean instability—if the system is anti-causal (|z| < |p|), it is left-sided and BIBO stable.',
    },
  },
  {
    id: 'resonant-bandpass',
    name: 'Resonant Conjugate Pair',
    gain: 1,
    zeros: [
      { id: 'z1', re: 1, im: 0, conjugatePair: false },
      { id: 'z2', re: -1, im: 0, conjugatePair: false },
    ],
    poles: [{ id: 'p1', re: 0.44, im: 0.7621, conjugatePair: true }],
    rocMode: 'causal',
    rocRingIndex: 0,
    nMin: -4,
    nMax: 32,
    metadata: {
      title: 'Complex-Conjugate Poles → Resonance & Ringing',
      latex: String.raw`p_{1,2} = r\,e^{\pm j\pi/3} \;(r = 0.88), \quad z = \pm 1 \implies \text{Bandpass at } \hat{\omega} = \pm \frac{\pi}{3}`,
      whatsHappening:
        'A conjugate pole pair at radius r = 0.88 and angle ±π/3 creates a tall resonant passband peak near ω̂ = ±1.05 rad/sample, while zeros at ±1 force exact DC and Nyquist nulls.',
      why: 'Conjugate poles combine as 2·A·r^n cos(ω₀n + φ)u[n] in the impulse response—the closer r gets to 1, the sharper the spectral peak and the longer h[n] rings.',
      whatToNotice:
        'Drag either pole radially toward |z| = 1 (without changing angle): watch the resonant peak skyrocket and the h[n] oscillations persist longer!',
      misconception:
        'Real-coefficient systems MUST keep non-real poles and zeros in complex-conjugate mirror pairs above and below the real axis.',
    },
  },
  {
    id: 'notch-filter',
    name: 'Unit-Circle Notch Filter',
    gain: 1,
    zeros: [{ id: 'z1', re: 0, im: 1, conjugatePair: true }],
    poles: [{ id: 'p1', re: 0, im: 0.82, conjugatePair: true }],
    rocMode: 'causal',
    rocRingIndex: 0,
    nMin: -4,
    nMax: 28,
    metadata: {
      title: 'IIR Notch Filter (Zero on Unit Circle + Backing Pole)',
      latex: String.raw`H(z) = \frac{1 + z^{-2}}{1 + 0.6724\,z^{-2}}, \qquad H(e^{\pm j\pi/2}) = 0`,
      whatsHappening:
        'Zeros placed directly on the unit circle at e^{±jπ/2} completely eliminate ω̂ = ±π/2, while conjugate poles right behind them at r = 0.82 keep the gain nearly flat at 1 everywhere else.',
      why: 'A bare zero carves a wide U-shaped valley across neighboring frequencies; backing it radially with a pole cancels that attenuation everywhere except right at the notch frequency.',
      whatToNotice:
        'Check Fig. 2 in Linear vs dB mode: |H(e^{jω̂})| plunges sharply to −∞ dB right at ω̂ = ±π/2 while recovering quickly on both sides.',
      misconception:
        'Only zeros on |z| = 1 produce exact total nulls; poles on |z| = 1 violate BIBO stability because their denominator hits zero!',
    },
  },
  {
    id: 'causal-vs-anticausal',
    name: 'Unstable vs Anti-Causal',
    gain: 1,
    zeros: [],
    poles: [{ id: 'p1', re: 1.15, im: 0, conjugatePair: false }],
    rocMode: 'causal',
    rocRingIndex: 0,
    nMin: -18,
    nMax: 18,
    metadata: {
      title: 'Same Pole at z = 1.15, Opposite Causality & Stability',
      latex: String.raw`H(z) = \frac{1}{1 - 1.15\,z^{-1}} \implies \begin{cases} |z|>1.15:\; 1.15^n u[n] \text{ (unstable)}\\ |z|<1.15:\; -1.15^n u[-n-1] \text{ (stable)} \end{cases}`,
      whatsHappening:
        'With a single pole at z = 1.15 (outside the unit circle), choosing a causal ROC (|z| > 1.15) produces an exploding causal sequence, while switching to Anti-Causal ROC (|z| < 1.15) includes |z| = 1 and yields a decaying left-sided signal.',
      why: 'Algebraic H(z) alone never fixes h[n] uniquely—you MUST also specify the Region of Convergence, and BIBO stability holds if and only if the unit circle |z| = 1 lies inside the ROC.',
      whatToNotice:
        'Click the ROC toggle from "Causal (|z| > r_max)" to "Anti-Causal (|z| < r_min)": Fig. 1 shading flips inside |z| = 1.15, the status badge flips to BIBO Stable, and h[n] flips to the left side!',
      misconception:
        'Poles at |z| > 1 are only unstable if the system is required to be causal.',
    },
  },
  {
    id: 'two-sided-annulus',
    name: 'Two-Sided Annular ROC',
    gain: 1,
    zeros: [{ id: 'z1', re: 0, im: 0, conjugatePair: false }],
    poles: [
      { id: 'p1', re: 0.55, im: 0, conjugatePair: false },
      { id: 'p2', re: 1.6, im: 0, conjugatePair: false },
    ],
    rocMode: 'two-sided',
    rocRingIndex: 0,
    nMin: -14,
    nMax: 14,
    metadata: {
      title: 'Two-Sided System with Annular ROC (r₁ < |z| < r₂)',
      latex: String.raw`\text{ROC: } 0.55 < |z| < 1.6 \ni \{|z| = 1\} \implies \text{BIBO Stable, Non-Causal}`,
      whatsHappening:
        'Two poles at z = 0.55 and z = 1.6 divide the z-plane into three possible ROCs; picking the middle ring 0.55 < |z| < 1.6 encloses the unit circle and gives a stable two-sided impulse response.',
      why: 'The inner pole (|p| = 0.55 < 1) contributes a causal decaying tail (n ≥ 0) while the outer pole (|p| = 1.6 > 1) contributes an anti-causal decaying tail (n ≤ −1).',
      whatToNotice:
        'Compare all three ROC modes on this exact pole pair: Causal blows up for n > 0, Anti-Causal blows up for n < 0, and ONLY the Two-Sided ring stays bounded everywhere!',
      misconception:
        'A stable non-causal two-sided ROC cannot exist unless at least one pole sits inside |z| < 1 and another sits outside |z| > 1.',
    },
  },
  {
    id: 'fir-moving-avg',
    name: 'FIR Moving Average (All-Zero)',
    gain: 0.25,
    zeros: [
      { id: 'z1', re: -1, im: 0, conjugatePair: false },
      { id: 'z2', re: 0, im: 1, conjugatePair: true },
    ],
    poles: [],
    rocMode: 'causal',
    rocRingIndex: 0,
    nMin: -4,
    nMax: 12,
    metadata: {
      title: '4-Point Moving Average (All-Zero FIR Filter)',
      latex: String.raw`H(z) = \tfrac{1}{4}(1 + z^{-1} + z^{-2} + z^{-3}) = \tfrac{1}{4}\frac{(1+z^{-1})(1+z^{-2})}{1}`,
      whatsHappening:
        'Three zeros placed evenly at the 4th roots of unity (excluding z = 1) create a 4-tap finite impulse response h[n] = {0.25, 0.25, 0.25, 0.25} with trivial poles only at z = 0.',
      why: 'Because all non-trivial poles vanish (no feedback denominator), FIR filters converge on the entire plane |z| > 0 and are unconditionally BIBO stable.',
      whatToNotice:
        'Inspect h[n] in Fig. 3: exact 4 equal stems then identically zero forever, giving linear phase across each passband lobe in Fig. 2.',
      misconception:
        'Having "no poles listed" doesn’t mean zero poles exist—by powers of z^{-1}, an M-th order causal FIR filter places M implicit trivial poles right at the origin z = 0.',
    },
  },
];

export function createDefaultZTransformConfig(): ZTransformConfig {
  return structuredClone(Z_PRESETS[0]);
}

interface Cpx {
  re: number;
  im: number;
}

const C0: Cpx = { re: 0, im: 0 };
const C1: Cpx = { re: 1, im: 0 };

function cAdd(a: Cpx, b: Cpx): Cpx {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cSub(a: Cpx, b: Cpx): Cpx {
  return { re: a.re - b.re, im: a.im - b.im };
}

function cMul(a: Cpx, b: Cpx): Cpx {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

function cDiv(a: Cpx, b: Cpx): Cpx {
  const den = b.re * b.re + b.im * b.im;
  if (den < 1e-28) return { re: NaN, im: NaN };
  return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
}

function cScale(a: Cpx, s: number): Cpx {
  return { re: a.re * s, im: a.im * s };
}

function cPowInt(base: Cpx, exp: number): Cpx {
  if (exp === 0) return C1;
  if (exp < 0) return cDiv(C1, cPowInt(base, -exp));
  let res = C1;
  let b = base;
  let e = exp;
  while (e > 0) {
    if (e & 1) res = cMul(res, b);
    b = cMul(b, b);
    e >>= 1;
  }
  return res;
}

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return res;
}

export function expandRoots(entries: PoleZeroEntry[]): ExpandedRoot[] {
  const out: ExpandedRoot[] = [];
  for (const e of entries) {
    const mag = Math.hypot(e.re, e.im);
    out.push({ re: e.re, im: e.im, mag, angle: Math.atan2(e.im, e.re) });
    if (e.conjugatePair && Math.abs(e.im) > 1e-6) {
      out.push({ re: e.re, im: -e.im, mag, angle: Math.atan2(-e.im, e.re) });
    }
  }
  return out;
}

/** Multiply polynomial P(w) = prod (1 - root_i * w), where w = z^-1 */
function polyFromRoots(roots: ExpandedRoot[]): Cpx[] {
  let poly: Cpx[] = [C1];
  for (const r of roots) {
    const next = new Array<Cpx>(poly.length + 1).fill(C0);
    for (let i = 0; i < poly.length; i++) {
      next[i] = cAdd(next[i], poly[i]);
      next[i + 1] = cSub(next[i + 1], cMul(poly[i], { re: r.re, im: r.im }));
    }
    poly = next;
  }
  return poly;
}

function evalPoly(poly: Cpx[], w: Cpx): Cpx {
  let acc = C0;
  for (let i = poly.length - 1; i >= 0; i--) {
    acc = cAdd(cMul(acc, w), poly[i]);
  }
  return acc;
}

/** Complex Gaussian elimination solving A x = b for small Vandermonde / partial-fraction systems */
function solveComplexLinearSystem(A: Cpx[][], b: Cpx[]): Cpx[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, r) => [...row.map((c) => ({ ...c })), { ...b[r] }]);

  for (let col = 0; col < n; col++) {
    let bestRow = col;
    let bestMag = Math.hypot(M[col][col].re, M[col][col].im);
    for (let r = col + 1; r < n; r++) {
      const m = Math.hypot(M[r][col].re, M[r][col].im);
      if (m > bestMag) {
        bestMag = m;
        bestRow = r;
      }
    }
    if (bestMag < 1e-13) return null;
    if (bestRow !== col) {
      const tmp = M[col];
      M[col] = M[bestRow];
      M[bestRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] = cDiv(M[col][c], pivot);
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.hypot(factor.re, factor.im) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] = cSub(M[r][c], cMul(factor, M[col][c]));
      }
    }
  }

  return M.map((row) => row[n]);
}

function fmtR(r: number): string {
  if (!Number.isFinite(r)) return '∞';
  return Number(r.toFixed(3)).toString();
}

export function evaluateZTransform(config: ZTransformConfig): ZTransformResult {
  const expandedZeros = expandRoots(config.zeros);
  const expandedPoles = expandRoots(config.poles);
  const warnings: string[] = [];

  // Separate finite nonzero poles from trivial origin poles (p = 0 contributes pure z^-1 causal/anti? Wait: 1/(1 - 0*z^-1) = 1!)
  // Wait: a pole literally at p = 0 cancels or sits as a pure delay factor? In H(z) = prod(1 - z_i z^-1)/prod(1 - p_j z^-1),
  // a pole entry at p = 0 has (1 - 0*z^-1) = 1 (no pole at finite nonzero z; all poles are at 0 anyway!).
  // Warn cleanly if user placed a pole at exact origin z = 0 since (1 - 0 z^-1) = 1 adds no denominator pole!
  const nonzeroZeros = expandedZeros.filter((z) => z.mag > 1e-6);
  const nonzeroPoles = expandedPoles.filter((p) => p.mag > 1e-6);
  const originZeroCount = Math.max(0, nonzeroPoles.length - nonzeroZeros.length);
  const originPoleCount = Math.max(0, nonzeroZeros.length - nonzeroPoles.length);
  if (nonzeroPoles.length < expandedPoles.length) {
    warnings.push(
      'Poles at z = 0 contribute trivial factor (1 − 0·z⁻¹) = 1 and shift causality rather than creating unstable modes.'
    );
  }

  // Polynomial coefficients in w = z^-1
  const safeGain = Number.isFinite(config.gain) ? config.gain : 1;
  const rawNumC = polyFromRoots(expandedZeros).map((c) => cScale(c, safeGain));
  const rawDenC = polyFromRoots(nonzeroPoles);
  const hasUnpairedComplex =
    rawNumC.some((c) => Math.abs(c.im) > 1e-6) || rawDenC.some((c) => Math.abs(c.im) > 1e-6);
  if (hasUnpairedComplex) {
    warnings.push(
      'Unpaired complex pole/zero detected — H(z) polynomial coefficients assume conjugate pairs (real h[n] uses complex evaluation while B/A coefficients show real parts).'
    );
  }
  const numCoeffs = rawNumC.map((c) => c.re);
  const denCoeffs = rawDenC.map((c) => c.re);
  const isFir = nonzeroPoles.length === 0;

  // Unique pole radii (clustered within 1e-4)
  const sortedRadii = [...nonzeroPoles].map((p) => p.mag).sort((a, b) => a - b);
  const uniquePoleRadii: number[] = [];
  for (const r of sortedRadii) {
    if (uniquePoleRadii.length === 0 || Math.abs(r - uniquePoleRadii[uniquePoleRadii.length - 1]) > 1e-4) {
      uniquePoleRadii.push(r);
    }
  }

  // Available annular two-sided rings between consecutive distinct pole radii
  const availableRings: Array<{ inner: number; outer: number; label: string }> = [];
  for (let i = 0; i + 1 < uniquePoleRadii.length; i++) {
    availableRings.push({
      inner: uniquePoleRadii[i],
      outer: uniquePoleRadii[i + 1],
      label: `${fmtR(uniquePoleRadii[i])} < |z| < ${fmtR(uniquePoleRadii[i + 1])}`,
    });
  }

  // Compute ROC bounds [rocInner, rocOuter]
  let rocInner = 0;
  let rocOuter = Infinity;
  let effectiveMode: RocMode = config.rocMode;
  if (effectiveMode === 'two-sided' && availableRings.length === 0) {
    effectiveMode = 'causal';
    warnings.push(
      'An annular (two-sided) ROC requires at least two distinct nonzero pole radii; showing Causal ROC instead.'
    );
  }

  if (effectiveMode === 'causal') {
    rocInner = uniquePoleRadii.length > 0 ? uniquePoleRadii[uniquePoleRadii.length - 1] : 0;
    rocOuter = Infinity;
  } else if (effectiveMode === 'anticausal') {
    rocInner = 0;
    rocOuter = uniquePoleRadii.length > 0 ? uniquePoleRadii[0] : Infinity;
  } else {
    const idx = Math.max(0, Math.min(availableRings.length - 1, config.rocRingIndex));
    rocInner = availableRings[idx].inner;
    rocOuter = availableRings[idx].outer;
  }

  const rocLabel =
    rocOuter === Infinity
      ? rocInner === 0
        ? nonzeroZeros.length === 0
          ? 'Entire z-plane'
          : '|z| > 0 (Entire z-plane except 0)'
        : `|z| > ${fmtR(rocInner)}`
      : rocInner === 0
        ? `|z| < ${fmtR(rocOuter)}`
        : `${fmtR(rocInner)} < |z| < ${fmtR(rocOuter)}`;

  const isUnitCircleInRoc = rocInner < 1 - 1e-6 && rocOuter > 1 + 1e-6;
  const isCausal = effectiveMode === 'causal' || isFir;
  const isBiboStable = isUnitCircleInRoc;

  if (!isBiboStable) {
    const onBoundary = Math.abs(rocInner - 1) <= 1e-3 || Math.abs(rocOuter - 1) <= 1e-3;
    warnings.push(
      onBoundary
        ? 'A pole sits directly on the unit circle |z| = 1 — system is NOT BIBO stable (marginally unstable / oscillatory).'
        : 'The unit circle |z| = 1 lies outside the active ROC — system is NOT BIBO stable (h[n] grows unboundedly) and |H(e^{jω̂})| is algebraic only.'
    );
  }

  // ---- Unit-circle frequency evaluation over [-pi, pi] ----
  const nFreq = 601;
  const omegaValues = new Array<number>(nFreq);
  const freqMag = new Array<number>(nFreq);
  const freqMagDb = new Array<number>(nFreq);
  const freqPhase = new Array<number>(nFreq);
  const freqPhaseBreaks: number[] = [];
  const dW = (2 * Math.PI) / (nFreq - 1);

  let peakMag = 0;
  let peakOmega = 0;
  const freqRe = new Array<number>(nFreq);
  const freqIm = new Array<number>(nFreq);

  for (let k = 0; k < nFreq; k++) {
    const w = k === nFreq - 1 ? Math.PI : -Math.PI + k * dW;
    omegaValues[k] = w;
    // Evaluate z = e^{jw} directly via rational product H(z) = gain * prod(1 - z_i * e^{-jw}) / prod(1 - p_j * e^{-jw})
    const ejNegW: Cpx = { re: Math.cos(w), im: -Math.sin(w) };
    let num: Cpx = { re: safeGain, im: 0 };
    for (const z of expandedZeros) {
      num = cMul(num, cSub(C1, cMul({ re: z.re, im: z.im }, ejNegW)));
    }
    let den: Cpx = C1;
    for (const p of nonzeroPoles) {
      den = cMul(den, cSub(C1, cMul({ re: p.re, im: p.im }, ejNegW)));
    }
    const hVal = cDiv(num, den);
    freqRe[k] = hVal.re;
    freqIm[k] = hVal.im;
    const m = Number.isFinite(hVal.re) && Number.isFinite(hVal.im) ? Math.hypot(hVal.re, hVal.im) : NaN;
    freqMag[k] = m;
    if (Number.isFinite(m) && m > peakMag) {
      peakMag = m;
      peakOmega = w;
    }
  }

  const refFloor = Math.max(1e-12, peakMag * 1e-5);
  const magFloor = Math.max(1e-6, peakMag * 5e-4);
  for (let k = 0; k < nFreq; k++) {
    const m = freqMag[k];
    freqMagDb[k] = Number.isFinite(m) ? 20 * Math.log10(Math.max(m, refFloor)) : NaN;
    if (!Number.isFinite(m) || m < magFloor) {
      freqPhase[k] = NaN;
      continue;
    }
    const cleanIm = Math.abs(freqIm[k]) <= Math.max(1e-9, m * 1e-6) ? 0 : freqIm[k];
    const cleanRe = Math.abs(freqRe[k]) <= Math.max(1e-9, m * 1e-6) ? 0 : freqRe[k];
    const ph = Math.atan2(cleanIm, cleanRe);
    freqPhase[k] = ph;
    if (k > 0 && Number.isFinite(freqPhase[k - 1]) && Math.abs(ph - freqPhase[k - 1]) > 1.45 * Math.PI) {
      freqPhaseBreaks.push(k);
    }
  }

  // ---- Exact Impulse Response h[n] over [nMin, nMax] ----
  const rawNMin = Number.isFinite(config.nMin) ? config.nMin : -4;
  const rawNMax = Number.isFinite(config.nMax) ? config.nMax : 20;
  const nLo = Math.round(Math.min(rawNMin, rawNMax));
  const nHi = Math.round(Math.max(rawNMin, rawNMax));
  const count = Math.max(1, Math.min(2001, nHi - nLo + 1));
  const nValues = new Array<number>(count);
  const hRe = new Array<number>(count).fill(0);
  const hIm = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i++) nValues[i] = nLo + i;

  if (isFir) {
    // Pure FIR polynomial H(z) = sum_{d=0}^{M} rawNumC[d] * z^{-d} -> exact finite taps at n = d
    for (let i = 0; i < count; i++) {
      const n = nValues[i];
      if (n >= 0 && n < rawNumC.length) {
        hRe[i] = rawNumC[n].re;
        hIm[i] = rawNumC[n].im;
      }
    }
  } else {
    // Step A: Long division in w = z^-1: B(w) / A(w) = Q(w) + R(w) / A(w)
    const M = rawNumC.length - 1;
    const N = rawDenC.length - 1; // >= 1
    const rem = rawNumC.map((c) => ({ ...c }));
    const degDiff = M - N;
    const quotient = degDiff >= 0 ? new Array<Cpx>(degDiff + 1).fill(C0) : [];

    for (let qIdx = degDiff; qIdx >= 0; qIdx--) {
      // Eliminate highest w^{N + qIdx} term from rem
      const leadCoeff = cDiv(rem[N + qIdx], rawDenC[N]);
      quotient[qIdx] = leadCoeff;
      for (let d = 0; d <= N; d++) {
        rem[qIdx + d] = cSub(rem[qIdx + d], cMul(leadCoeff, rawDenC[d]));
      }
    }
    const remReduced = rem.slice(0, N); // deg < N

    // Group nonzero poles into distinct pole clusters (multiplicity >= 1)
    const poleGroups: Array<{ pole: Cpx; mult: number; mag: number }> = [];
    for (const p of nonzeroPoles) {
      const existing = poleGroups.find((g) => Math.hypot(g.pole.re - p.re, g.pole.im - p.im) < 1e-4);
      if (existing) {
        existing.mult += 1;
      } else {
        poleGroups.push({ pole: { re: p.re, im: p.im }, mult: 1, mag: p.mag });
      }
    }

    // Solve R(w) / A(w) = sum_{g} sum_{m=1}^{g.mult} C_{g,m} / (1 - p_g * w)^m over N complex collocation points
    const basisCols: Array<{ pole: Cpx; mult: number; isRightSided: boolean }> = [];
    for (const g of poleGroups) {
      // Strictly inside rocInner => right-sided causal; strictly outside rocOuter => left-sided anti-causal
      const isRightSided = g.mag <= rocInner + 1e-6;
      for (let m = 1; m <= g.mult; m++) {
        basisCols.push({ pole: g.pole, mult: m, isRightSided });
      }
    }

    let pfCoeffs: Cpx[] | null = null;
    if (basisCols.length === N && N > 0) {
      // Pick radius away from all inverse poles 1/p_g
      const maxInv = Math.max(1, ...poleGroups.map((g) => 1 / Math.max(1e-3, g.mag)));
      const probeR = 0.23 / maxInv;
      const mat: Cpx[][] = [];
      const rhs: Cpx[] = [];
      for (let r = 0; r < N; r++) {
        const theta = (2 * Math.PI * r) / N + 0.137;
        const w = { re: probeR * Math.cos(theta), im: probeR * Math.sin(theta) };
        const aVal = evalPoly(rawDenC, w);
        const rVal = evalPoly(remReduced, w);
        rhs.push(cDiv(rVal, aVal));
        const row: Cpx[] = [];
        for (const col of basisCols) {
          const factor = cSub(C1, cMul(col.pole, w));
          row.push(cDiv(C1, cPowInt(factor, col.mult)));
        }
        mat.push(row);
      }
      pfCoeffs = solveComplexLinearSystem(mat, rhs);
    }

    if (pfCoeffs) {
      for (let i = 0; i < count; i++) {
        const n = nValues[i];
        let acc = C0;
        if (n >= 0 && n < quotient.length) {
          acc = cAdd(acc, quotient[n]);
        }
        for (let b = 0; b < basisCols.length; b++) {
          const coeff = pfCoeffs[b];
          const { pole, mult, isRightSided } = basisCols[b];
          if (isRightSided) {
            if (n >= 0) {
              const weight = binom(n + mult - 1, mult - 1);
              const term = cScale(cMul(coeff, cPowInt(pole, n)), weight);
              acc = cAdd(acc, term);
            }
          } else {
            if (n <= -mult) {
              const sign = mult % 2 === 1 ? -1 : 1;
              const weight = sign * binom(-n - 1, mult - 1);
              const term = cScale(cMul(coeff, cPowInt(pole, n)), weight);
              acc = cAdd(acc, term);
            }
          }
        }
        hRe[i] = Number.isFinite(acc.re) ? acc.re : 0;
        hIm[i] = Number.isFinite(acc.im) ? acc.im : 0;
      }
    } else if (isCausal) {
      // Fallback exact causal recurrence from difference equation if collocation ever fails
      const lenPos = Math.max(0, nHi + 1);
      const posH = new Array<Cpx>(lenPos).fill(C0);
      for (let n = 0; n < lenPos; n++) {
        let s = n < rawNumC.length ? rawNumC[n] : C0;
        for (let k = 1; k < rawDenC.length && k <= n; k++) {
          s = cSub(s, cMul(rawDenC[k], posH[n - k]));
        }
        posH[n] = s;
      }
      for (let i = 0; i < count; i++) {
        const n = nValues[i];
        if (n >= 0 && n < lenPos) {
          hRe[i] = posH[n].re;
          hIm[i] = posH[n].im;
        }
      }
    }
  }

  let hIsComplex = false;
  for (let i = 0; i < count; i++) {
    if (Math.abs(hIm[i]) > 1e-7) {
      hIsComplex = true;
      break;
    }
  }

  return {
    config,
    expandedZeros,
    expandedPoles,
    numCoeffs,
    denCoeffs,
    rocInner,
    rocOuter,
    rocLabel,
    availableRings,
    isUnitCircleInRoc,
    isCausal,
    isBiboStable,
    isFir,
    originZeroCount,
    originPoleCount,
    uniquePoleRadii,
    omegaValues,
    freqMag,
    freqMagDb,
    freqPhase,
    freqPhaseBreaks,
    nValues,
    hRe,
    hIm,
    hIsComplex,
    peakMag,
    peakOmega,
    warnings,
  };
}

function roundRootCoord(v: number): number {
  const clean = Math.abs(v) < 1e-9 ? 0 : v;
  return Number(clean.toFixed(4));
}

/**
 * Matches a real-valued Playground expression (sampled at integer indices if CT) against
 * 0th-, 1st-, or 2nd-order rational Z-transform pole–zero forms. Returns null when the
 * sequence does not follow a finite low-order rational recurrence.
 */
export function trySignalToZTransform(
  sig: SignalDefinition
): { config: ZTransformConfig; summary: string } | null {
  const dtExpr = sig.domain === 'ct' ? sig.expression.replace(/\bt\b/g, 'n') : sig.expression;
  const nLo = -8;
  const nHi = 16;
  const evalDt = evaluateSignal({
    ...sig,
    domain: 'dt',
    expression: dtExpr,
    nMin: nLo,
    nMax: nHi,
    numSamples: nHi - nLo + 1,
  });

  if (evalDt.error || evalDt.isComplex || evalDt.re.length !== nHi - nLo + 1) {
    return null;
  }

  const h = (n: number): number => evalDt.re[n - nLo];
  let maxAbs = 0;
  for (const val of evalDt.re) {
    if (!Number.isFinite(val)) return null;
    maxAbs = Math.max(maxAbs, Math.abs(val));
  }
  if (maxAbs < 1e-9) return null;

  const negMax = Math.max(...Array.from({ length: 8 }, (_, i) => Math.abs(h(i - 8))));
  const posMax = Math.max(...Array.from({ length: 17 }, (_, i) => Math.abs(h(i))));
  const negZero = negMax < 1e-7 * maxAbs;
  const posZero = posMax < 1e-7 * maxAbs;

  // 0th-order pure impulse: K * delta[n]
  if (negZero && Math.abs(h(0)) > 1e-8 * maxAbs) {
    const tailMax = Math.max(...Array.from({ length: 16 }, (_, i) => Math.abs(h(i + 1))));
    if (tailMax < 1e-7 * maxAbs) {
      const gain = roundRootCoord(h(0));
      return {
        config: {
          id: 'from-playground',
          name: sig.name || 'From Signal Playground',
          gain,
          zeros: [],
          poles: [],
          rocMode: 'causal',
          rocRingIndex: 0,
          nMin: -4,
          nMax: 16,
        },
        summary: `pure impulse H(z) = ${gain} (FIR, all poles at origin)`,
      };
    }
  }

  // 1st-order causal pole: K * p^n * u[n] => K / (1 - p z^-1)
  if (negZero && Math.abs(h(0)) > 1e-8 * maxAbs && Math.abs(h(1)) > 1e-8 * maxAbs) {
    const p = h(1) / h(0);
    if (Number.isFinite(p) && Math.abs(p) > 1e-6 && Math.abs(p) < 5) {
      let ok = true;
      for (let n = 0; n <= nHi; n++) {
        const pred = h(0) * Math.pow(p, n);
        const tol = 1e-5 * Math.max(maxAbs, Math.abs(pred));
        if (Math.abs(h(n) - pred) > tol) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const gain = roundRootCoord(h(0));
        const poleRe = roundRootCoord(p);
        return {
          config: {
            id: 'from-playground',
            name: sig.name || 'From Signal Playground',
            gain,
            zeros: [],
            poles: [{ id: 'p1', re: poleRe, im: 0, conjugatePair: false }],
            rocMode: 'causal',
            rocRingIndex: 0,
            nMin: -4,
            nMax: 20,
          },
          summary: `1st-order causal pole at z = ${poleRe} (ROC |z| > ${Math.abs(poleRe).toFixed(3)})`,
        };
      }
    }
  }

  // 1st-order anti-causal pole: -gain * p^n * u[-n-1] => gain / (1 - p z^-1), |z| < |p|
  if (posZero && Math.abs(h(-1)) > 1e-8 * maxAbs && Math.abs(h(-2)) > 1e-8 * maxAbs) {
    const p = h(-1) / h(-2);
    if (Number.isFinite(p) && Math.abs(p) > 1e-6 && Math.abs(p) < 10) {
      let ok = true;
      for (let n = nLo; n <= -1; n++) {
        const pred = h(-1) * Math.pow(p, n + 1);
        const tol = 1e-5 * Math.max(maxAbs, Math.abs(pred));
        if (Math.abs(h(n) - pred) > tol) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const gain = roundRootCoord(-h(-1) * p);
        const poleRe = roundRootCoord(p);
        return {
          config: {
            id: 'from-playground',
            name: sig.name || 'From Signal Playground',
            gain,
            zeros: [],
            poles: [{ id: 'p1', re: poleRe, im: 0, conjugatePair: false }],
            rocMode: 'anticausal',
            rocRingIndex: 0,
            nMin: -16,
            nMax: 4,
          },
          summary: `anti-causal pole at z = ${poleRe} (ROC |z| < ${Math.abs(poleRe).toFixed(3)})`,
        };
      }
    }
  }

  // 2nd-order causal rational form: K (1 - z0 z^-1) / (1 + a1 z^-1 + a2 z^-2)
  if (negZero && Math.abs(h(0)) > 1e-8 * maxAbs) {
    const h0 = h(0);
    const h1 = h(1);
    const h2 = h(2);
    const h3 = h(3);
    const det = h1 * h1 - h0 * h2;
    if (Math.abs(det) > 1e-9 * maxAbs * maxAbs) {
      const a1 = (h0 * h3 - h1 * h2) / det;
      const a2 = (h2 * h2 - h1 * h3) / det;
      if (Number.isFinite(a1) && Number.isFinite(a2) && Math.abs(a2) > 1e-7 && Math.abs(a2) < 25) {
        let ok = true;
        for (let n = 2; n <= nHi; n++) {
          const residual = h(n) + a1 * h(n - 1) + a2 * h(n - 2);
          const scale = Math.max(maxAbs, Math.abs(a1 * h(n - 1)) + Math.abs(a2 * h(n - 2)));
          if (Math.abs(residual) > 1e-5 * scale) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const gain = roundRootCoord(h0);
          const b1 = h1 + a1 * h0;
          const z0 = -b1 / h0;
          const disc = a1 * a1 - 4 * a2;

          if (disc < -1e-8) {
            const re = roundRootCoord(-a1 / 2);
            const im = roundRootCoord(Math.sqrt(-disc) / 2);
            const r = Math.hypot(re, im);
            return {
              config: {
                id: 'from-playground',
                name: sig.name || 'From Signal Playground',
                gain,
                zeros: Math.abs(z0) > 1e-4 ? [{ id: 'z1', re: roundRootCoord(z0), im: 0, conjugatePair: false }] : [],
                poles: [{ id: 'p1', re, im, conjugatePair: true }],
                rocMode: 'causal',
                rocRingIndex: 0,
                nMin: -4,
                nMax: 24,
              },
              summary: `2nd-order conjugate poles at ${re} ± j${im} (|p| = ${r.toFixed(3)})`,
            };
          }

          const sqrtD = Math.sqrt(Math.max(0, disc));
          const p1 = (-a1 + sqrtD) / 2;
          const p2 = (-a1 - sqrtD) / 2;
          const poles = [
            { id: 'p1', re: roundRootCoord(p1), im: 0, conjugatePair: false },
            { id: 'p2', re: roundRootCoord(p2), im: 0, conjugatePair: false },
          ];
          const zeros = Math.abs(z0) > 1e-4 ? [{ id: 'z1', re: roundRootCoord(z0), im: 0, conjugatePair: false }] : [];
          return {
            config: {
              id: 'from-playground',
              name: sig.name || 'From Signal Playground',
              gain,
              zeros,
              poles,
              rocMode: 'causal',
              rocRingIndex: 0,
              nMin: -4,
              nMax: 20,
            },
            summary: `2nd-order real poles at z = ${roundRootCoord(p1)}, ${roundRootCoord(p2)}`,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Converts a Z-Transform impulse response h[n] into a DT Playground expression
 * (closed-form for 0th/1st-order causal systems, finite weighted impulse sum otherwise).
 */
export function zTransformToSignalExpr(result: ZTransformResult): { expression: string; isExact: boolean } {
  const { config, expandedPoles, expandedZeros, hRe, nValues, isFir } = result;
  const g = Number(config.gain.toFixed(4));
  const prefix = g === 1 ? '' : g === -1 ? '-' : `${g} * `;

  if (expandedPoles.length === 0 && expandedZeros.length === 0) {
    return { expression: `${g} * delta(n)`, isExact: true };
  }

  if (
    expandedPoles.length === 1 &&
    expandedZeros.length === 0 &&
    Math.abs(expandedPoles[0].im) < 1e-6 &&
    config.rocMode === 'causal'
  ) {
    const p = Number(expandedPoles[0].re.toFixed(4));
    if (Math.abs(p - 1) < 1e-4) {
      return { expression: `${prefix}u(n)`, isExact: true };
    }
    const baseStr = p < 0 ? `(${p})` : String(p);
    return { expression: `${prefix}${baseStr}^n * u(n)`, isExact: true };
  }

  // Fallback: weighted Kronecker deltas over [nMin, nMax] (exact for FIR, truncated window for IIR)
  const terms: string[] = [];
  for (let i = 0; i < nValues.length; i++) {
    const val = hRe[i];
    if (!Number.isFinite(val) || Math.abs(val) < 1e-4) continue;
    const n = nValues[i];
    const coeff = Number(val.toFixed(4));
    const absCoeff = Math.abs(coeff);
    const deltaPart = n === 0 ? 'delta(n)' : n > 0 ? `delta(n - ${n})` : `delta(n + ${-n})`;
    const termBody = Math.abs(absCoeff - 1) < 1e-4 ? deltaPart : `${absCoeff} * ${deltaPart}`;
    if (terms.length === 0) {
      terms.push(coeff < 0 ? `-${termBody}` : termBody);
    } else {
      terms.push(`${coeff < 0 ? ' - ' : ' + '}${termBody}`);
    }
    if (terms.length >= 18) break;
  }

  if (terms.length === 0) {
    return { expression: '0', isExact: true };
  }
  return { expression: terms.join(''), isExact: isFir && terms.length < 18 };
}

/** Parses comma- or whitespace-separated finite polynomial coefficients (e.g. "1, -1.2, 0.72"). */
export function parsePolynomialCoeffList(raw: string): { coeffs?: number[]; error?: string } {
  const cleaned = raw.replace(/[[\]()]/g, ' ').trim();
  if (!cleaned) {
    return { error: 'Enter comma- or space-separated numbers (e.g. 1, -1.2, 0.72).' };
  }
  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length > 9) {
    return { error: 'Up to 9 coefficients (8th-order polynomial) are supported.' };
  }
  const coeffs: number[] = [];
  for (const tok of tokens) {
    const val = Number(tok);
    if (!Number.isFinite(val)) {
      return { error: `Invalid number "${tok}".` };
    }
    coeffs.push(val);
  }
  return { coeffs };
}

/** Finds all roots of c[0]*z^K + c[1]*z^(K-1) + ... + c[K] = 0 via Durand–Kerner. */
export function findPolynomialRoots(coeffs: number[], kind: 'pole' | 'zero'): PoleZeroEntry[] {
  // Trim trailing zero coefficients (trivial z = 0 roots vanish in 1 - r z^-1)
  let end = coeffs.length - 1;
  while (end > 0 && Math.abs(coeffs[end]) < 1e-12) end--;
  if (end <= 0 || Math.abs(coeffs[0]) < 1e-12) return [];

  const deg = end;
  const monic = coeffs.slice(0, deg + 1).map((v) => v / coeffs[0]);

  if (deg === 1) {
    return [
      {
        id: `${kind[0]}c-1`,
        re: roundRootCoord(-monic[1]),
        im: 0,
        conjugatePair: false,
      },
    ];
  }

  // Cauchy radius estimate for initial asymmetric guesses on a circle
  let radiusBound = 1;
  for (let i = 1; i < monic.length; i++) {
    radiusBound = Math.max(radiusBound, Math.pow(Math.abs(monic[i]) + 0.25, 1 / i));
  }
  const rInit = Math.min(2.5, Math.max(0.45, radiusBound * 0.7));
  const roots: Cpx[] = Array.from({ length: deg }, (_, k) => {
    const ang = (2 * Math.PI * k) / deg + 0.193;
    return { re: rInit * Math.cos(ang), im: rInit * Math.sin(ang) };
  });

  const evalMonic = (z: Cpx): Cpx => {
    let acc: Cpx = { re: 1, im: 0 };
    for (let i = 1; i < monic.length; i++) {
      acc = cAdd(cMul(acc, z), { re: monic[i], im: 0 });
    }
    return acc;
  };

  for (let iter = 0; iter < 240; iter++) {
    let maxStep = 0;
    for (let i = 0; i < deg; i++) {
      let denom: Cpx = { re: 1, im: 0 };
      for (let j = 0; j < deg; j++) {
        if (i === j) continue;
        const diff = cSub(roots[i], roots[j]);
        denom = cMul(denom, diff);
      }
      const step = cDiv(evalMonic(roots[i]), denom);
      if (!Number.isFinite(step.re) || !Number.isFinite(step.im)) continue;
      roots[i] = cSub(roots[i], step);
      maxStep = Math.max(maxStep, Math.hypot(step.re, step.im));
    }
    if (maxStep < 1e-12) break;
  }

  // Group into real entries and upper-half conjugate pairs
  const used = new Array<boolean>(deg).fill(false);
  const out: PoleZeroEntry[] = [];
  const tag = kind === 'pole' ? 'pc' : 'zc';
  let seq = 1;

  for (let i = 0; i < deg; i++) {
    if (used[i]) continue;
    const ri = roots[i];
    if (Math.abs(ri.im) < 5e-4) {
      used[i] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord(ri.re),
        im: 0,
        conjugatePair: false,
      });
      continue;
    }

    // Match closest conjugate partner
    let bestJ = -1;
    let bestDist = Infinity;
    for (let j = i + 1; j < deg; j++) {
      if (used[j]) continue;
      const dist = Math.hypot(roots[j].re - ri.re, roots[j].im + ri.im);
      if (dist < bestDist) {
        bestDist = dist;
        bestJ = j;
      }
    }

    if (bestJ !== -1 && bestDist < 1e-2) {
      used[i] = true;
      used[bestJ] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord((ri.re + roots[bestJ].re) / 2),
        im: roundRootCoord(Math.abs(ri.im - roots[bestJ].im) / 2),
        conjugatePair: true,
      });
    } else {
      used[i] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord(ri.re),
        im: roundRootCoord(ri.im),
        conjugatePair: false,
      });
    }
  }

  return out;
}

/** Converts normalized difference-equation coefficients B(z)/A(z) into ZTransformConfig. */
export function polyCoeffsToZTransform(opts: {
  bRaw: string;
  aRaw: string;
  rocMode: RocMode;
  rocRingIndex: number;
  nMin: number;
  nMax: number;
}): { config?: ZTransformConfig; error?: string } {
  const bParsed = parsePolynomialCoeffList(opts.bRaw);
  if (bParsed.error || !bParsed.coeffs) {
    return { error: `Numerator b: ${bParsed.error ?? 'invalid input'}` };
  }
  const aParsed = parsePolynomialCoeffList(opts.aRaw);
  if (aParsed.error || !aParsed.coeffs) {
    return { error: `Denominator a: ${aParsed.error ?? 'invalid input'}` };
  }

  const b = bParsed.coeffs;
  const a = aParsed.coeffs;
  if (Math.abs(a[0]) < 1e-12) {
    return { error: 'Leading denominator coefficient a[0] must be non-zero.' };
  }
  if (Math.abs(b[0]) < 1e-12) {
    return { error: 'Leading numerator coefficient b[0] must be non-zero in (1 - r z⁻¹) root form.' };
  }

  const gain = Number((b[0] / a[0]).toFixed(5));
  const zeros = findPolynomialRoots(b, 'zero');
  const poles = findPolynomialRoots(a, 'pole');

  return {
    config: {
      id: 'from-coeffs',
      name: 'Custom B(z)/A(z)',
      gain,
      zeros,
      poles,
      rocMode: opts.rocMode,
      rocRingIndex: opts.rocRingIndex,
      nMin: opts.nMin,
      nMax: opts.nMax,
    },
  };
}
