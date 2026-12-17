import type { MathNode } from 'mathjs';
import { MAX_SAMPLES } from '../math/conventions';
import {
  compileSignalExpression,
  type DiracImpulse,
  type ParseErrorWithHint,
} from '../math/parser';
import { getDomainBuiltins, parseSafeAst, restrictedMath } from '../math/sandbox';
import type { SignalMetadata, SignalParameter } from './types';

export type FrequencyUnit = 'hz' | 'omega';
export type SpectrumDisplayMode = 'mag-phase' | 're-im';

export interface CtftConfig {
  id: string;
  name: string;
  expression: string;
  tMin: number;
  tMax: number;
  numSamples: number;
  freqUnit: FrequencyUnit;
  /** Frequency window bounds, always stored canonically in Hz */
  fMin: number;
  fMax: number;
  numFreqPoints?: number;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface ComplexSpectralDirac {
  positionHz: number;
  re: number;
  im: number;
  mag: number;
  labelHz: string;
  labelOmega: string;
}

export interface AnalyticCtftMatch {
  label: string;
  latexHz: string;
  latexOmega: string;
  hasSpectralImpulses: boolean;
  spectralDiracsHz: ComplexSpectralDirac[];
  discontinuityFreqsHz: number[];
  evaluateAtHz: (f: number) => { re: number; im: number };
}

export interface AnalyticCtftEvaluated {
  label: string;
  latex: string;
  re: number[];
  im: number[];
  mag: number[];
  phase: number[];
  magDiscontinuityIndices: number[];
  reImDiscontinuityIndices: number[];
  phaseBreakIndices: number[];
  spectralDiracs: ComplexSpectralDirac[];
  hasSpectralImpulses: boolean;
}

export interface CtftResult {
  config: CtftConfig;
  tValues: number[];
  xRe: number[];
  xIm: number[];
  xDiscontinuityIndices: number[];
  xDiracs: DiracImpulse[];
  xIsComplex: boolean;
  /** Frequency axis in active unit (Hz if freqUnit === 'hz', rad/s if freqUnit === 'omega') */
  freqValues: number[];
  freqHzValues: number[];
  numRe: number[];
  numIm: number[];
  numMag: number[];
  numPhase: number[];
  numPhaseBreakIndices: number[];
  analytic?: AnalyticCtftEvaluated;
  timeRegularEnergy: number;
  freqWindowEnergy: number;
  dcValue: { re: number; im: number; mag: number };
  peakMag: number;
  peakFreq: number;
  effectiveSampleRate: number;
  nyquistHz: number;
  isAliasedWarning: boolean;
  isTruncatedWarning: boolean;
  warnings: string[];
  cappedSampleCount: boolean;
  error?: ParseErrorWithHint;
}

export const CTFT_PRESETS: CtftConfig[] = [
  {
    id: 'rect-sinc-duality',
    name: 'Rect ↔ Sinc (Duality)',
    expression: 'rect(t / W)',
    tMin: -6,
    tMax: 6,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -5,
    fMax: 5,
    params: [{ name: 'W', label: 'Pulse width W', value: 1, min: 0.25, max: 4, step: 0.05 }],
    metadata: {
      title: 'Rectangular Pulse ↔ Normalized Sinc',
      latex: String.raw`\operatorname{rect}(t/W) \;\xleftrightarrow{\;\mathcal{F}\;}\; W\,\operatorname{sinc}(W f)`,
      whatsHappening:
        'A flat pulse of width W in time transforms into an oscillating sinc lobe of height W and zero-crossings at ±1/W, ±2/W, … in frequency.',
      why: 'Squeezing a pulse in time forces its corners to change faster, spreading energy across higher frequencies (time-frequency duality: narrower in t ↔ wider in f).',
      whatToNotice:
        'Scrub W from 1 down to 0.35: the time pulse shrinks while the spectral main lobe widens and drops in peak height (total area under X(f) stays 1).',
      misconception:
        'In Sinepad, sinc(x) = sin(πx)/(πx), so rect(t) maps cleanly to sinc(f) without extra π factors in Hz.',
    },
  },
  {
    id: 'sinc-rect-gibbs',
    name: 'Sinc ↔ Ideal Lowpass',
    expression: 'sinc(B * t)',
    tMin: -6,
    tMax: 6,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -3,
    fMax: 3,
    params: [{ name: 'B', label: 'Bandwidth B (Hz)', value: 2, min: 0.5, max: 4, step: 0.1 }],
    metadata: {
      title: 'Normalized Sinc ↔ Ideal Brick-Wall Lowpass',
      latex: String.raw`\operatorname{sinc}(B t) \;\xleftrightarrow{\;\mathcal{F}\;}\; \frac{1}{|B|}\,\operatorname{rect}\!\left(\frac{f}{B}\right)`,
      whatsHappening:
        'A sinc pulse oscillating infinitely in time has a perfectly flat rectangular spectrum supported on |f| ≤ B/2.',
      why: 'Because sinc(Bt) decays slowly as 1/t, truncating the integral to t ∈ [t_min, t_max] chops off the tails—producing Gibbs ringing near the brick-wall edges ±B/2!',
      whatToNotice:
        'Compare the solid blue numerical integral against the dashed analytic brick-wall rectangle, then widen t_min / t_max to watch the ripples tighten.',
      misconception:
        'The ripples on the numerical curve are NOT part of the true CTFT—they are an artifact of finite-window truncation (spectral leakage).',
    },
  },
  {
    id: 'shift-linear-phase',
    name: 'Time Shift ↔ Linear Phase',
    expression: 'rect((t - t0) / 2)',
    tMin: -6,
    tMax: 6,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -4,
    fMax: 4,
    params: [{ name: 't0', label: 'Time shift t₀ (s)', value: 1, min: -3, max: 3, step: 0.1 }],
    metadata: {
      title: 'Time-Shift Property: Linear Phase Slope',
      latex: String.raw`x(t - t_0) \;\xleftrightarrow{\;\mathcal{F}\;}\; e^{-j 2\pi f t_0}\,X(f)`,
      whatsHappening:
        'Delaying the rectangular pulse by t₀ leaves its magnitude spectrum |X(f)| completely unchanged while multiplying X(f) by a complex rotation e^{-j2πft₀}.',
      why: 'Every frequency component f gets delayed by the same time t₀, which equals −2πft₀ radians of phase lag—hence a straight line whose slope is proportional to −t₀.',
      whatToNotice:
        'Scrub t₀ back and forth: Fig. 2 |X(f)| stays frozen in place while Fig. 3 ∠X(f) tilts faster and wraps across ±π (plus π flips at sinc zeros).',
      misconception:
        'Magnitude alone does NOT uniquely determine a signal in time—phase encodes where pulses sit along the time axis.',
    },
  },
  {
    id: 'causal-exp',
    name: 'Causal Exponential',
    expression: 'exp(-a * t) * u(t)',
    tMin: -2,
    tMax: 10,
    numSamples: 1600,
    freqUnit: 'omega',
    fMin: -3,
    fMax: 3,
    params: [{ name: 'a', label: 'Decay rate a', value: 1.5, min: 0.3, max: 5, step: 0.1 }],
    metadata: {
      title: 'One-Sided Decaying Exponential',
      latex: String.raw`e^{-a t}u(t) \;\xleftrightarrow{\;\mathcal{F}\;}\; \frac{1}{a + j\omega}`,
      whatsHappening:
        'A causal exponential turning on at t = 0 decays at rate a, giving a smooth Lorentzian magnitude |X(jω)| = 1/√(a² + ω²) and smooth arctan phase −arctan(ω/a).',
      why: 'The half-power (−3 dB, 1/√2 peak) corner sits at ω = a rad/s, so faster decay in time (larger a) creates a wider frequency roll-off.',
      whatToNotice:
        'Notice the toggle is set to ω (rad/s) by default here so you can verify |X(j0)| = 1/a and ∠X(j·a) = −π/4 directly.',
      misconception:
        'A real, causal signal does NOT have zero phase—it is asymmetric around t = 0, so Im{X(jω)} is nonzero and odd.',
    },
  },
  {
    id: 'gaussian-pulse',
    name: 'Gaussian Pulse',
    expression: 'exp(-a * t^2)',
    tMin: -6,
    tMax: 6,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -4,
    fMax: 4,
    params: [{ name: 'a', label: 'Sharpness a', value: 2, min: 0.3, max: 8, step: 0.1 }],
    metadata: {
      title: 'Gaussian Time-Frequency Eigenfunction',
      latex: String.raw`e^{-a t^2} \;\xleftrightarrow{\;\mathcal{F}\;}\; \sqrt{\frac{\pi}{a}}\,e^{-\frac{(\pi f)^2}{a}}`,
      whatsHappening:
        'A bell-shaped Gaussian in time transforms into another bell-shaped Gaussian in frequency—with zero ringing, zero phase (for centered pulse), and rapid tail decay.',
      why: 'Gaussians achieve the lower bound of the Heisenberg-Gabor time-bandwidth uncertainty principle: you cannot make both the pulse and its spectrum arbitrarily narrow at once.',
      whatToNotice:
        'Toggle Re / Im: Im{X(f)} is identically zero because exp(-at²) is real and even!',
      misconception:
        'Unlike rect(t) or sinc(t), a Gaussian has no sharp jump discontinuities, so its spectrum has no sidelobes.',
    },
  },
  {
    id: 'am-modulation',
    name: 'Modulated Pulse (AM)',
    expression: 'rect(t / 2) * cos(2 * pi * fc * t)',
    tMin: -6,
    tMax: 6,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -6,
    fMax: 6,
    params: [{ name: 'fc', label: 'Carrier f_c (Hz)', value: 2.5, min: 0.5, max: 5, step: 0.1 }],
    metadata: {
      title: 'Amplitude Modulation: Frequency Shifting',
      latex: String.raw`\operatorname{rect}(t/2)\cos(2\pi f_c t) \;\xleftrightarrow{\;\mathcal{F}\;}\; \operatorname{sinc}(2(f - f_c)) + \operatorname{sinc}(2(f + f_c))`,
      whatsHappening:
        'Multiplying a baseband rect(t/2) envelope by cos(2πf_c t) splits its baseband sinc spectrum into two half-height copies centered at +f_c and −f_c.',
      why: 'By Euler’s identity cos(2πf_c t) = ½(e^{j2πf_c t} + e^{-j2πf_c t}), multiplying in time shifts the spectrum to ±f_c—the core mechanism of radio transmission and FDM.',
      whatToNotice:
        'Drag f_c toward 0: the two spectral lobes slide together and interfere until they merge back into 2·sinc(2f) at f_c = 0.',
      misconception:
        'Real-valued modulated signals ALWAYS create symmetric spectra at both +f_c and −f_c; only a complex phasor e^{j2πf_c t} produces a single-sided shift.',
    },
  },
  {
    id: 'unwindowed-cosine',
    name: 'Pure Cosine (Leakage vs δ)',
    expression: 'cos(2 * pi * f0 * t)',
    tMin: -4,
    tMax: 4,
    numSamples: 1600,
    freqUnit: 'hz',
    fMin: -5,
    fMax: 5,
    params: [{ name: 'f0', label: 'Tone freq f₀ (Hz)', value: 2, min: 0.5, max: 4, step: 0.1 }],
    metadata: {
      title: 'Finite-Window Spectral Leakage vs. Ideal Spectral Impulses',
      latex: String.raw`\cos(2\pi f_0 t) \;\xleftrightarrow{\;\mathcal{F}\;}\; \tfrac{1}{2}\delta(f - f_0) + \tfrac{1}{2}\delta(f + f_0)`,
      whatsHappening:
        'An eternal cosine has infinite energy and an exact CTFT consisting of two Dirac impulses at ±f₀—which cannot be obtained from a finite interval directly.',
      why: 'Evaluating the integral over t ∈ [t_min, t_max] implicitly multiplies cos(2πf₀t) by rect(t/T), replacing the ideal delta spikes with sinc lobes of width ≈ 2/T and peak T/2.',
      whatToNotice:
        'Look at the vermilion analytic δ arrows at ±f₀ versus the wide blue finite-window sinc lobes—widening [t_min, t_max] makes the blue peaks taller and sharper!',
      misconception:
        'Finite-window FFT or numerical integrals NEVER produce true Dirac deltas—they always smear pure tones by the window’s Fourier transform.',
    },
  },
];

export function createDefaultCtftConfig(): CtftConfig {
  return structuredClone(CTFT_PRESETS[0]);
}

interface ComplexVal {
  re: number;
  im: number;
}

const C_ZERO: ComplexVal = { re: 0, im: 0 };

function cAdd(a: ComplexVal, b: ComplexVal): ComplexVal {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cSub(a: ComplexVal, b: ComplexVal): ComplexVal {
  return { re: a.re - b.re, im: a.im - b.im };
}

function cMul(a: ComplexVal, b: ComplexVal): ComplexVal {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

function cDiv(a: ComplexVal, b: ComplexVal): ComplexVal {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-28) return { re: NaN, im: NaN };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

function cScale(a: ComplexVal, s: number): ComplexVal {
  return { re: a.re * s, im: a.im * s };
}

function cExp(z: ComplexVal): ComplexVal {
  const r = Math.exp(z.re);
  return { re: r * Math.cos(z.im), im: r * Math.sin(z.im) };
}

function sincNorm(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) < 1e-12) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function rectUnit(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const ax = Math.abs(x);
  if (ax < 0.5 - 1e-12) return 1;
  if (ax <= 0.5 + 1e-12) return 0.5;
  return 0;
}

function fmtNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  return Number(v.toFixed(3)).toString();
}

function fmtComplexLatex(c: ComplexVal): string {
  const hasRe = Math.abs(c.re) > 1e-6;
  const hasIm = Math.abs(c.im) > 1e-6;
  if (!hasRe && !hasIm) return '0';
  if (!hasIm) return fmtNum(c.re);
  const absIm = Math.abs(c.im);
  const imPart = Math.abs(absIm - 1) < 1e-6 ? 'j' : `${fmtNum(absIm)}j`;
  if (!hasRe) return c.im < 0 ? `-${imPart}` : imPart;
  const sign = c.im < 0 ? ' - ' : ' + ';
  return `(${fmtNum(c.re)}${sign}${imPart})`;
}

function formatSpectralDiracLabel(re: number, im: number, pos: number, unit: FrequencyUnit): string {
  const plainVar = unit === 'hz' ? 'f' : 'ω';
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
  if (Math.abs(pos) < 1e-6) return `${coeffStr}δ(${plainVar})`;
  const posStr = fmtNum(Math.abs(pos));
  const op = pos > 0 ? '-' : '+';
  return `${coeffStr}δ(${plainVar} ${op} ${posStr})`;
}

function unwrapParens(node: MathNode): MathNode {
  let curr = node;
  while (curr.type === 'ParenthesisNode') {
    curr = (curr as unknown as { content: MathNode }).content;
  }
  return curr;
}

function hasSymbolT(node: MathNode): boolean {
  let found = false;
  node.traverse((n, _path, parent) => {
    if (n.type === 'SymbolNode') {
      const isCallee = parent && parent.type === 'FunctionNode' && (parent as unknown as { fn: MathNode }).fn === n;
      if (!isCallee && (n as unknown as { name: string }).name === 't') {
        found = true;
      }
    }
  });
  return found;
}

function evalComplexConst(node: MathNode, params: Record<string, number>): ComplexVal | null {
  if (hasSymbolT(node)) return null;
  try {
    const builtins = getDomainBuiltins('ct');
    const val = node.compile().evaluate({
      ...builtins,
      ...params,
      pi: Math.PI,
      e: Math.E,
      tau: 2 * Math.PI,
    });
    if (typeof val === 'number') {
      return Number.isFinite(val) ? { re: val, im: 0 } : null;
    }
    if (typeof val === 'boolean') {
      return { re: val ? 1 : 0, im: 0 };
    }
    if (val && typeof val === 'object' && 're' in val && 'im' in val) {
      const c = val as { re: number; im: number };
      return Number.isFinite(c.re) && Number.isFinite(c.im) ? { re: c.re, im: c.im } : null;
    }
    const re = Number(restrictedMath.re(val as never));
    const im = Number(restrictedMath.im(val as never));
    return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
  } catch {
    return null;
  }
}

function evalRealConst(node: MathNode, params: Record<string, number>): number | null {
  const c = evalComplexConst(node, params);
  if (!c || Math.abs(c.im) > 1e-10) return null;
  return c.re;
}

function extractRealAffineT(node: MathNode, params: Record<string, number>): { a: number; b: number } | null {
  const n = unwrapParens(node);
  if (!hasSymbolT(n)) {
    const c = evalRealConst(n, params);
    return c !== null ? { a: 0, b: c } : null;
  }
  if (n.type === 'SymbolNode' && (n as unknown as { name: string }).name === 't') {
    return { a: 1, b: 0 };
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = extractRealAffineT(op.args[0], params);
      return inner ? { a: -inner.a, b: -inner.b } : null;
    }
    if (op.op === '+' && op.args.length === 1) {
      return extractRealAffineT(op.args[0], params);
    }
    if ((op.op === '+' || op.op === '-') && op.args.length === 2) {
      const l = extractRealAffineT(op.args[0], params);
      const r = extractRealAffineT(op.args[1], params);
      if (!l || !r) return null;
      return op.op === '+'
        ? { a: l.a + r.a, b: l.b + r.b }
        : { a: l.a - r.a, b: l.b - r.b };
    }
    if (op.op === '*' && op.args.length === 2) {
      const lHas = hasSymbolT(op.args[0]);
      const rHas = hasSymbolT(op.args[1]);
      if (!lHas && rHas) {
        const c = evalRealConst(op.args[0], params);
        const r = extractRealAffineT(op.args[1], params);
        return c !== null && r ? { a: c * r.a, b: c * r.b } : null;
      }
      if (lHas && !rHas) {
        const l = extractRealAffineT(op.args[0], params);
        const c = evalRealConst(op.args[1], params);
        return l && c !== null ? { a: l.a * c, b: l.b * c } : null;
      }
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolT(op.args[1])) {
      const l = extractRealAffineT(op.args[0], params);
      const c = evalRealConst(op.args[1], params);
      if (l && c !== null && Math.abs(c) > 1e-14) {
        return { a: l.a / c, b: l.b / c };
      }
    }
  }
  return null;
}

function extractComplexAffineT(
  node: MathNode,
  params: Record<string, number>
): { alpha: ComplexVal; beta: ComplexVal } | null {
  const n = unwrapParens(node);
  if (!hasSymbolT(n)) {
    const c = evalComplexConst(n, params);
    return c ? { alpha: C_ZERO, beta: c } : null;
  }
  if (n.type === 'SymbolNode' && (n as unknown as { name: string }).name === 't') {
    return { alpha: { re: 1, im: 0 }, beta: C_ZERO };
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = extractComplexAffineT(op.args[0], params);
      return inner ? { alpha: cScale(inner.alpha, -1), beta: cScale(inner.beta, -1) } : null;
    }
    if (op.op === '+' && op.args.length === 1) {
      return extractComplexAffineT(op.args[0], params);
    }
    if ((op.op === '+' || op.op === '-') && op.args.length === 2) {
      const l = extractComplexAffineT(op.args[0], params);
      const r = extractComplexAffineT(op.args[1], params);
      if (!l || !r) return null;
      return op.op === '+'
        ? { alpha: cAdd(l.alpha, r.alpha), beta: cAdd(l.beta, r.beta) }
        : { alpha: cSub(l.alpha, r.alpha), beta: cSub(l.beta, r.beta) };
    }
    if (op.op === '*' && op.args.length === 2) {
      const lHas = hasSymbolT(op.args[0]);
      const rHas = hasSymbolT(op.args[1]);
      if (!lHas && rHas) {
        const c = evalComplexConst(op.args[0], params);
        const r = extractComplexAffineT(op.args[1], params);
        return c && r ? { alpha: cMul(c, r.alpha), beta: cMul(c, r.beta) } : null;
      }
      if (lHas && !rHas) {
        const l = extractComplexAffineT(op.args[0], params);
        const c = evalComplexConst(op.args[1], params);
        return l && c ? { alpha: cMul(l.alpha, c), beta: cMul(l.beta, c) } : null;
      }
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolT(op.args[1])) {
      const l = extractComplexAffineT(op.args[0], params);
      const c = evalComplexConst(op.args[1], params);
      if (l && c && Math.hypot(c.re, c.im) > 1e-14) {
        return { alpha: cDiv(l.alpha, c), beta: cDiv(l.beta, c) };
      }
    }
  }
  return null;
}

function extractRealQuadraticT(
  node: MathNode,
  params: Record<string, number>
): { c2: number; c1: number; c0: number } | null {
  const n = unwrapParens(node);
  if (!hasSymbolT(n)) {
    const c = evalRealConst(n, params);
    return c !== null ? { c2: 0, c1: 0, c0: c } : null;
  }
  if (n.type === 'SymbolNode' && (n as unknown as { name: string }).name === 't') {
    return { c2: 0, c1: 1, c0: 0 };
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = extractRealQuadraticT(op.args[0], params);
      return inner ? { c2: -inner.c2, c1: -inner.c1, c0: -inner.c0 } : null;
    }
    if (op.op === '+' && op.args.length === 1) {
      return extractRealQuadraticT(op.args[0], params);
    }
    if ((op.op === '+' || op.op === '-') && op.args.length === 2) {
      const l = extractRealQuadraticT(op.args[0], params);
      const r = extractRealQuadraticT(op.args[1], params);
      if (!l || !r) return null;
      return op.op === '+'
        ? { c2: l.c2 + r.c2, c1: l.c1 + r.c1, c0: l.c0 + r.c0 }
        : { c2: l.c2 - r.c2, c1: l.c1 - r.c1, c0: l.c0 - r.c0 };
    }
    if (op.op === '*' && op.args.length === 2) {
      const l = extractRealQuadraticT(op.args[0], params);
      const r = extractRealQuadraticT(op.args[1], params);
      if (!l || !r) return null;
      if (l.c2 !== 0 && (r.c2 !== 0 || r.c1 !== 0)) return null;
      if (r.c2 !== 0 && (l.c2 !== 0 || l.c1 !== 0)) return null;
      return {
        c2: l.c2 * r.c0 + r.c2 * l.c0 + l.c1 * r.c1,
        c1: l.c1 * r.c0 + r.c1 * l.c0,
        c0: l.c0 * r.c0,
      };
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolT(op.args[1])) {
      const l = extractRealQuadraticT(op.args[0], params);
      const c = evalRealConst(op.args[1], params);
      if (l && c !== null && Math.abs(c) > 1e-14) {
        return { c2: l.c2 / c, c1: l.c1 / c, c0: l.c0 / c };
      }
    }
    if (op.op === '^' && op.args.length === 2 && !hasSymbolT(op.args[1])) {
      const expVal = evalRealConst(op.args[1], params);
      if (expVal !== null && Math.abs(expVal - 2) < 1e-12) {
        const aff = extractRealAffineT(op.args[0], params);
        if (aff) {
          return { c2: aff.a * aff.a, c1: 2 * aff.a * aff.b, c0: aff.b * aff.b };
        }
      }
    }
  }
  if (n.type === 'FunctionNode') {
    const fn = n as unknown as { fn: MathNode; args: MathNode[] };
    if (fn.fn.type === 'SymbolNode' && (fn.fn as unknown as { name: string }).name === 'pow' && fn.args.length === 2) {
      const expVal = evalRealConst(fn.args[1], params);
      if (expVal !== null && Math.abs(expVal - 2) < 1e-12) {
        const aff = extractRealAffineT(fn.args[0], params);
        if (aff) {
          return { c2: aff.a * aff.a, c1: 2 * aff.a * aff.b, c0: aff.b * aff.b };
        }
      }
    }
  }
  return null;
}

/** Matches `-k * abs(a*t + b) + c0` inside exp(...) for two-sided decaying exponentials. */
function extractAbsDecayT(
  node: MathNode,
  params: Record<string, number>
): { rate: number; center: number; constOffset: number } | null {
  const n = unwrapParens(node);
  // Look for `const * abs(affine)` or `-abs(affine)` or `abs(affine) * const`
  const terms: Array<{ n: MathNode; sign: number }> = [];
  function collectAdd(curr: MathNode, s: number): boolean {
    const u = unwrapParens(curr);
    if (u.type === 'OperatorNode') {
      const op = u as unknown as { op: string; args: MathNode[] };
      if (op.op === '+' && op.args.length === 2) {
        return collectAdd(op.args[0], s) && collectAdd(op.args[1], s);
      }
      if (op.op === '-' && op.args.length === 2) {
        return collectAdd(op.args[0], s) && collectAdd(op.args[1], -s);
      }
      if (op.op === '-' && op.args.length === 1) {
        return collectAdd(op.args[0], -s);
      }
    }
    terms.push({ n: u, sign: s });
    return true;
  }
  if (!collectAdd(n, 1)) return null;

  let constOffset = 0;
  let absRate = 0;
  let center: number | null = null;

  for (const term of terms) {
    if (!hasSymbolT(term.n)) {
      const c = evalRealConst(term.n, params);
      if (c === null) return null;
      constOffset += term.sign * c;
      continue;
    }
    // Extract coeff * abs(affine)
    let coeff = term.sign;
    let absNode: MathNode | null = null;
    const u = unwrapParens(term.n);
    if (u.type === 'FunctionNode') {
      absNode = u;
    } else if (u.type === 'OperatorNode') {
      const op = u as unknown as { op: string; args: MathNode[] };
      if (op.op === '*' && op.args.length === 2) {
        if (!hasSymbolT(op.args[0])) {
          const c = evalRealConst(op.args[0], params);
          if (c === null) return null;
          coeff *= c;
          absNode = unwrapParens(op.args[1]);
        } else if (!hasSymbolT(op.args[1])) {
          const c = evalRealConst(op.args[1], params);
          if (c === null) return null;
          coeff *= c;
          absNode = unwrapParens(op.args[0]);
        }
      } else if (op.op === '/' && op.args.length === 2 && !hasSymbolT(op.args[1])) {
        const c = evalRealConst(op.args[1], params);
        if (c === null || Math.abs(c) < 1e-14) return null;
        coeff /= c;
        absNode = unwrapParens(op.args[0]);
      }
    }
    if (!absNode || absNode.type !== 'FunctionNode') return null;
    const fn = absNode as unknown as { fn: MathNode; args: MathNode[] };
    if (
      fn.fn.type !== 'SymbolNode' ||
      (fn.fn as unknown as { name: string }).name !== 'abs' ||
      fn.args.length !== 1
    ) {
      return null;
    }
    const aff = extractRealAffineT(fn.args[0], params);
    if (!aff || Math.abs(aff.a) < 1e-12) return null;
    const termCenter = -aff.b / aff.a;
    if (center !== null && Math.abs(center - termCenter) > 1e-9) return null;
    center = termCenter;
    absRate += coeff * Math.abs(aff.a);
  }

  if (center === null || absRate >= -1e-12) return null;
  return { rate: -absRate, center, constOffset };
}

interface SpectralAtom {
  evalHz: (f: number) => ComplexVal;
  diracsHz: Array<{ positionHz: number; re: number; im: number }>;
  discontinuityFreqsHz: number[];
  latexHz: string;
  latexOmega: string;
}

function splitAdditive(node: MathNode, sign: number): Array<{ node: MathNode; sign: number }> {
  const n = unwrapParens(node);
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '+' && op.args.length === 2) {
      return [...splitAdditive(op.args[0], sign), ...splitAdditive(op.args[1], sign)];
    }
    if (op.op === '-' && op.args.length === 2) {
      return [...splitAdditive(op.args[0], sign), ...splitAdditive(op.args[1], -sign)];
    }
    if (op.op === '-' && op.args.length === 1) {
      return splitAdditive(op.args[0], -sign);
    }
    if (op.op === '+' && op.args.length === 1) {
      return splitAdditive(op.args[0], sign);
    }
  }
  return [{ node: n, sign }];
}

function splitMultiplicative(
  node: MathNode,
  params: Record<string, number>
): { scalar: ComplexVal; factors: MathNode[] } | null {
  let scalar: ComplexVal = { re: 1, im: 0 };
  const factors: MathNode[] = [];

  function walk(curr: MathNode): boolean {
    const n = unwrapParens(curr);
    if (!hasSymbolT(n)) {
      const c = evalComplexConst(n, params);
      if (!c) return false;
      scalar = cMul(scalar, c);
      return true;
    }
    if (n.type === 'OperatorNode') {
      const op = n as unknown as { op: string; args: MathNode[] };
      if (op.op === '-' && op.args.length === 1) {
        scalar = cScale(scalar, -1);
        return walk(op.args[0]);
      }
      if (op.op === '+' && op.args.length === 1) {
        return walk(op.args[0]);
      }
      if (op.op === '*' && op.args.length === 2) {
        return walk(op.args[0]) && walk(op.args[1]);
      }
      if (op.op === '/' && op.args.length === 2) {
        if (hasSymbolT(op.args[1])) return false;
        const c = evalComplexConst(op.args[1], params);
        if (!c || Math.hypot(c.re, c.im) < 1e-14) return false;
        scalar = cDiv(scalar, c);
        return walk(op.args[0]);
      }
    }
    factors.push(n);
    return true;
  }

  if (!walk(node)) return null;
  return { scalar, factors };
}

function getExpArg(node: MathNode): MathNode | null {
  const n = unwrapParens(node);
  if (n.type === 'FunctionNode') {
    const fn = n as unknown as { fn: MathNode; args: MathNode[] };
    if (fn.fn.type === 'SymbolNode' && (fn.fn as unknown as { name: string }).name === 'exp' && fn.args.length === 1) {
      return fn.args[0];
    }
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (
      op.op === '^' &&
      op.args.length === 2 &&
      op.args[0].type === 'SymbolNode' &&
      (op.args[0] as unknown as { name: string }).name === 'e'
    ) {
      return op.args[1];
    }
  }
  return null;
}

function getSimpleFnCall(node: MathNode): { name: string; arg: MathNode } | null {
  const n = unwrapParens(node);
  if (n.type !== 'FunctionNode') return null;
  const fn = n as unknown as { fn: MathNode; args: MathNode[] };
  if (fn.fn.type !== 'SymbolNode' || fn.args.length !== 1) return null;
  return { name: (fn.fn as unknown as { name: string }).name, arg: fn.args[0] };
}

function substituteFreqLatex(latex: string, shiftHz: number, unit: FrequencyUnit): string {
  if (Math.abs(shiftHz) < 1e-9) return latex;
  if (unit === 'hz') {
    const absStr = fmtNum(Math.abs(shiftHz));
    const repl = shiftHz > 0 ? `(f - ${absStr})` : `(f + ${absStr})`;
    return latex.replace(/\bf\b/g, repl);
  }
  const wShift = 2 * Math.PI * shiftHz;
  const absStr = fmtNum(Math.abs(wShift));
  const repl = wShift > 0 ? `(\\omega - ${absStr})` : `(\\omega + ${absStr})`;
  return latex.replace(/\\omega(?![a-zA-Z])/g, repl);
}

function shiftAtomFreq(atom: SpectralAtom, shiftHz: number, scale: ComplexVal): SpectralAtom {
  const scaledEval = (f: number) => cMul(scale, atom.evalHz(f - shiftHz));
  const latexHzShifted = substituteFreqLatex(atom.latexHz, shiftHz, 'hz');
  const latexOmegaShifted = substituteFreqLatex(atom.latexOmega, shiftHz, 'omega');
  const scaleIsUnit = Math.abs(scale.re - 1) < 1e-6 && Math.abs(scale.im) < 1e-6;
  const prefix = scaleIsUnit ? '' : `${fmtComplexLatex(scale)}\\,`;
  return {
    evalHz: scaledEval,
    diracsHz: atom.diracsHz.map((d) => {
      const w = cMul(scale, { re: d.re, im: d.im });
      return { positionHz: d.positionHz + shiftHz, re: w.re, im: w.im };
    }),
    discontinuityFreqsHz: atom.discontinuityFreqsHz.map((df) => df + shiftHz),
    latexHz: `${prefix}${latexHzShifted}`,
    latexOmega: `${prefix}${latexOmegaShifted}`,
  };
}

function combineAtoms(a: SpectralAtom, b: SpectralAtom): SpectralAtom {
  return {
    evalHz: (f: number) => cAdd(a.evalHz(f), b.evalHz(f)),
    diracsHz: [...a.diracsHz, ...b.diracsHz],
    discontinuityFreqsHz: [...a.discontinuityFreqsHz, ...b.discontinuityFreqsHz],
    latexHz: `${a.latexHz} + ${b.latexHz}`,
    latexOmega: `${a.latexOmega} + ${b.latexOmega}`,
  };
}

function applyModulator(
  base: SpectralAtom,
  mod: { kind: 'phasor' | 'cos' | 'sin'; f0: number; phase: number },
  exprScale: ComplexVal = { re: 1, im: 0 }
): SpectralAtom {
  const ePlus = cMul(exprScale, { re: Math.cos(mod.phase), im: Math.sin(mod.phase) });
  const eMinus = cMul(exprScale, { re: Math.cos(mod.phase), im: -Math.sin(mod.phase) });
  if (mod.kind === 'phasor') {
    return shiftAtomFreq(base, mod.f0, ePlus);
  }
  if (mod.kind === 'cos') {
    const left = shiftAtomFreq(base, mod.f0, cScale(ePlus, 0.5));
    const right = shiftAtomFreq(base, -mod.f0, cScale(eMinus, 0.5));
    return combineAtoms(left, right);
  }
  // sin: (1/(2j)) * e^{j phi} * G(f - f0) - (1/(2j)) * e^{-j phi} * G(f + f0)
  const inv2j = { re: 0, im: -0.5 };
  const left = shiftAtomFreq(base, mod.f0, cMul(inv2j, ePlus));
  const right = shiftAtomFreq(base, -mod.f0, cMul({ re: 0, im: 0.5 }, eMinus));
  return combineAtoms(left, right);
}

function formatShiftFactorLatex(t0: number, unit: FrequencyUnit): string {
  if (Math.abs(t0) < 1e-6) return '';
  if (unit === 'hz') {
    const absCoeff = fmtNum(2 * Math.abs(t0));
    return t0 > 0 ? `e^{-j ${absCoeff}\\pi f}` : `e^{j ${absCoeff}\\pi f}`;
  }
  const absT0 = fmtNum(Math.abs(t0));
  const coeff = absT0 === '1' ? '' : absT0;
  return t0 > 0 ? `e^{-j ${coeff}\\omega}` : `e^{j ${coeff}\\omega}`;
}

function matchElementaryBase(factors: MathNode[], params: Record<string, number>): SpectralAtom | null {
  // 0 factors -> constant 1 -> delta(f)
  if (factors.length === 0) {
    return {
      evalHz: () => C_ZERO,
      diracsHz: [{ positionHz: 0, re: 1, im: 0 }],
      discontinuityFreqsHz: [],
      latexHz: String.raw`\delta(f)`,
      latexOmega: String.raw`2\pi\,\delta(\omega)`,
    };
  }

  // 2-factor causal/anticausal exponential: exp(k*t + beta) * u(a*t + b)
  if (factors.length === 2) {
    let expNode: MathNode | null = null;
    let uNode: MathNode | null = null;
    for (const f of factors) {
      if (getExpArg(f)) expNode = f;
      else {
        const call = getSimpleFnCall(f);
        if (call?.name === 'u') uNode = f;
      }
    }
    if (expNode && uNode) {
      const expArg = getExpArg(expNode)!;
      const uCall = getSimpleFnCall(uNode)!;
      const expAff = extractComplexAffineT(expArg, params);
      const uAff = extractRealAffineT(uCall.arg, params);
      if (expAff && uAff && Math.abs(uAff.a) > 1e-12) {
        const t0 = -uAff.b / uAff.a;
        const dir = uAff.a > 0 ? 1 : -1;
        const k = expAff.alpha;
        const c0 = expAff.beta;

        if (dir === 1 && k.re < -1e-9) {
          // Causal: e^{k t + c0} u(t - t0), Re(k) < 0 -> e^{(k - j 2pi f) t0 + c0} / (-k + j 2pi f)
          const aDecay = -k.re;
          const f0 = k.im / (2 * Math.PI);
          const preConst = cExp(cAdd(cScale(k, t0), c0));
          const evalHz = (f: number): ComplexVal => {
            const denom = { re: aDecay, im: 2 * Math.PI * (f - f0) };
            const phase = -2 * Math.PI * f * t0;
            const rot = { re: Math.cos(phase), im: Math.sin(phase) };
            return cDiv(cMul(preConst, rot), denom);
          };
          const shiftHz = formatShiftFactorLatex(t0, 'hz');
          const shiftOm = formatShiftFactorLatex(t0, 'omega');
          const aStr = fmtNum(aDecay);
          const preStr = Math.hypot(preConst.re - 1, preConst.im) < 1e-6 ? '' : `${fmtComplexLatex(preConst)}\\,`;
          const fShift = Math.abs(f0) < 1e-6 ? 'f' : `(f - ${fmtNum(f0)})`;
          const w0 = 2 * Math.PI * f0;
          const wShift = Math.abs(w0) < 1e-6 ? '\\omega' : `(\\omega - ${fmtNum(w0)})`;
          return {
            evalHz,
            diracsHz: [],
            discontinuityFreqsHz: [],
            latexHz: `${preStr}\\frac{${shiftHz || '1'}}{${aStr} + j 2\\pi ${fShift}}`,
            latexOmega: `${preStr}\\frac{${shiftOm || '1'}}{${aStr} + j ${wShift}}`,
          };
        }

        if (dir === -1 && k.re > 1e-9) {
          // Anti-causal: e^{k t + c0} u(-(t - t0)), Re(k) > 0 -> e^{(k - j 2pi f) t0 + c0} / (k - j 2pi f)
          const aGrowth = k.re;
          const f0 = k.im / (2 * Math.PI);
          const preConst = cExp(cAdd(cScale(k, t0), c0));
          const evalHz = (f: number): ComplexVal => {
            const denom = { re: aGrowth, im: -2 * Math.PI * (f - f0) };
            const phase = -2 * Math.PI * f * t0;
            const rot = { re: Math.cos(phase), im: Math.sin(phase) };
            return cDiv(cMul(preConst, rot), denom);
          };
          const shiftHz = formatShiftFactorLatex(t0, 'hz');
          const shiftOm = formatShiftFactorLatex(t0, 'omega');
          const aStr = fmtNum(aGrowth);
          const preStr = Math.hypot(preConst.re - 1, preConst.im) < 1e-6 ? '' : `${fmtComplexLatex(preConst)}\\,`;
          const fShift =
            Math.abs(f0) < 1e-6 ? 'f' : f0 > 0 ? `(f - ${fmtNum(f0)})` : `(f + ${fmtNum(-f0)})`;
          const w0 = 2 * Math.PI * f0;
          const wShift =
            Math.abs(w0) < 1e-6 ? '\\omega' : w0 > 0 ? `(\\omega - ${fmtNum(w0)})` : `(\\omega + ${fmtNum(-w0)})`;
          return {
            evalHz,
            diracsHz: [],
            discontinuityFreqsHz: [],
            latexHz: `${preStr}\\frac{${shiftHz || '1'}}{${aStr} - j 2\\pi ${fShift}}`,
            latexOmega: `${preStr}\\frac{${shiftOm || '1'}}{${aStr} - j ${wShift}}`,
          };
        }
      }
    }
    return null;
  }

  if (factors.length !== 1) return null;
  const f = factors[0];

  // Exponential functions: Gaussian or two-sided decay |t|
  const expArg = getExpArg(f);
  if (expArg) {
    const quad = extractRealQuadraticT(expArg, params);
    if (quad && quad.c2 < -1e-12) {
      const a2 = -quad.c2;
      const a1 = -quad.c1;
      const a0 = -quad.c0;
      const t0 = -a1 / (2 * a2);
      const exponentOffset = (a1 * a1) / (4 * a2) - a0;
      const ampScale = Math.exp(exponentOffset) * Math.sqrt(Math.PI / a2);
      const evalHz = (freq: number): ComplexVal => {
        const mag = ampScale * Math.exp(-((Math.PI * freq) ** 2) / a2);
        const phase = -2 * Math.PI * freq * t0;
        return { re: mag * Math.cos(phase), im: mag * Math.sin(phase) };
      };
      const shiftHz = formatShiftFactorLatex(t0, 'hz');
      const shiftOm = formatShiftFactorLatex(t0, 'omega');
      const aStr = fmtNum(a2);
      const scalePrefix = Math.abs(exponentOffset) < 1e-6 ? '' : `${fmtNum(Math.exp(exponentOffset))}\\,`;
      return {
        evalHz,
        diracsHz: [],
        discontinuityFreqsHz: [],
        latexHz: `${scalePrefix}\\sqrt{\\frac{\\pi}{${aStr}}}\\,e^{-\\frac{(\\pi f)^2}{${aStr}}}${shiftHz ? `\\,${shiftHz}` : ''}`,
        latexOmega: `${scalePrefix}\\sqrt{\\frac{\\pi}{${aStr}}}\\,e^{-\\frac{\\omega^2}{4\\cdot ${aStr}}}${shiftOm ? `\\,${shiftOm}` : ''}`,
      };
    }

    const absDecay = extractAbsDecayT(expArg, params);
    if (absDecay) {
      const { rate, center, constOffset } = absDecay;
      const pre = Math.exp(constOffset);
      const evalHz = (freq: number): ComplexVal => {
        const w = 2 * Math.PI * freq;
        const mag = (pre * 2 * rate) / (rate * rate + w * w);
        const phase = -w * center;
        return { re: mag * Math.cos(phase), im: mag * Math.sin(phase) };
      };
      const kStr = fmtNum(rate);
      const shiftHz = formatShiftFactorLatex(center, 'hz');
      const shiftOm = formatShiftFactorLatex(center, 'omega');
      return {
        evalHz,
        diracsHz: [],
        discontinuityFreqsHz: [],
        latexHz: `\\frac{${fmtNum(pre * 2 * rate)}}{${kStr}^2 + (2\\pi f)^2}${shiftHz ? `\\,${shiftHz}` : ''}`,
        latexOmega: `\\frac{${fmtNum(pre * 2 * rate)}}{${kStr}^2 + \\omega^2}${shiftOm ? `\\,${shiftOm}` : ''}`,
      };
    }

    return null;
  }

  const call = getSimpleFnCall(f);
  if (!call) return null;
  const aff = extractRealAffineT(call.arg, params);
  if (!aff || Math.abs(aff.a) < 1e-12) return null;

  const t0 = -aff.b / aff.a;
  const wWidth = 1 / Math.abs(aff.a);
  const shiftHz = formatShiftFactorLatex(t0, 'hz');
  const shiftOm = formatShiftFactorLatex(t0, 'omega');

  if (call.name === 'delta') {
    const scale = 1 / Math.abs(aff.a);
    return {
      evalHz: (freq: number): ComplexVal => {
        const ph = -2 * Math.PI * freq * t0;
        return { re: scale * Math.cos(ph), im: scale * Math.sin(ph) };
      },
      diracsHz: [],
      discontinuityFreqsHz: [],
      latexHz:
        Math.abs(t0) < 1e-6
          ? fmtNum(scale)
          : `${Math.abs(scale - 1) < 1e-6 ? '' : `${fmtNum(scale)}\\,`}${shiftHz}`,
      latexOmega:
        Math.abs(t0) < 1e-6
          ? fmtNum(scale)
          : `${Math.abs(scale - 1) < 1e-6 ? '' : `${fmtNum(scale)}\\,`}${shiftOm}`,
    };
  }

  if (call.name === 'rect') {
    const wStr = fmtNum(wWidth);
    const wPrefix = Math.abs(wWidth - 1) < 1e-6 ? '' : `${wStr}\\,`;
    return {
      evalHz: (freq: number): ComplexVal => {
        const mag = wWidth * sincNorm(wWidth * freq);
        const ph = -2 * Math.PI * freq * t0;
        return { re: mag * Math.cos(ph), im: mag * Math.sin(ph) };
      },
      diracsHz: [],
      discontinuityFreqsHz: [],
      latexHz: `${wPrefix}\\operatorname{sinc}(${Math.abs(wWidth - 1) < 1e-6 ? 'f' : `${wStr} f`})${shiftHz ? `\\,${shiftHz}` : ''}`,
      latexOmega: `${wPrefix}\\operatorname{sinc}\\!\\left(\\frac{${Math.abs(wWidth - 1) < 1e-6 ? '\\omega' : `${wStr}\\omega`}}{2\\pi}\\right)${shiftOm ? `\\,${shiftOm}` : ''}`,
    };
  }

  if (call.name === 'tri') {
    const wStr = fmtNum(wWidth);
    const wPrefix = Math.abs(wWidth - 1) < 1e-6 ? '' : `${wStr}\\,`;
    return {
      evalHz: (freq: number): ComplexVal => {
        const s = sincNorm(wWidth * freq);
        const mag = wWidth * s * s;
        const ph = -2 * Math.PI * freq * t0;
        return { re: mag * Math.cos(ph), im: mag * Math.sin(ph) };
      },
      diracsHz: [],
      discontinuityFreqsHz: [],
      latexHz: `${wPrefix}\\operatorname{sinc}^2(${Math.abs(wWidth - 1) < 1e-6 ? 'f' : `${wStr} f`})${shiftHz ? `\\,${shiftHz}` : ''}`,
      latexOmega: `${wPrefix}\\operatorname{sinc}^2\\!\\left(\\frac{${Math.abs(wWidth - 1) < 1e-6 ? '\\omega' : `${wStr}\\omega`}}{2\\pi}\\right)${shiftOm ? `\\,${shiftOm}` : ''}`,
    };
  }

  if (call.name === 'sinc') {
    const bw = Math.abs(aff.a);
    const invBw = 1 / bw;
    const invPrefix = Math.abs(invBw - 1) < 1e-6 ? '' : `${fmtNum(invBw)}\\,`;
    const bwStr = fmtNum(bw);
    return {
      evalHz: (freq: number): ComplexVal => {
        const mag = invBw * rectUnit(freq / bw);
        const ph = -2 * Math.PI * freq * t0;
        return { re: mag * Math.cos(ph), im: mag * Math.sin(ph) };
      },
      diracsHz: [],
      discontinuityFreqsHz: [-bw / 2, bw / 2],
      latexHz: `${invPrefix}\\operatorname{rect}\\!\\left(${Math.abs(bw - 1) < 1e-6 ? 'f' : `\\frac{f}{${bwStr}}`}\\right)${shiftHz ? `\\,${shiftHz}` : ''}`,
      latexOmega: `${invPrefix}\\operatorname{rect}\\!\\left(\\frac{\\omega}{${fmtNum(2 * bw)}\\pi}\\right)${shiftOm ? `\\,${shiftOm}` : ''}`,
    };
  }

  if (call.name === 'u') {
    const dir = aff.a > 0 ? 1 : -1;
    return {
      evalHz: (freq: number): ComplexVal => {
        if (Math.abs(freq) < 1e-9) return { re: NaN, im: NaN };
        // dir / (j 2pi f) = -j * dir / (2pi f)
        const imagPart = -dir / (2 * Math.PI * freq);
        const ph = -2 * Math.PI * freq * t0;
        return cMul({ re: 0, im: imagPart }, { re: Math.cos(ph), im: Math.sin(ph) });
      },
      diracsHz: [{ positionHz: 0, re: 0.5, im: 0 }],
      discontinuityFreqsHz: [0],
      latexHz:
        dir > 0
          ? `\\left(\\tfrac{1}{2}\\delta(f) + \\frac{1}{j 2\\pi f}\\right)${shiftHz ? `\\,${shiftHz}` : ''}`
          : `\\left(\\tfrac{1}{2}\\delta(f) - \\frac{1}{j 2\\pi f}\\right)${shiftHz ? `\\,${shiftHz}` : ''}`,
      latexOmega:
        dir > 0
          ? `\\left(\\pi\\,\\delta(\\omega) + \\frac{1}{j\\omega}\\right)${shiftOm ? `\\,${shiftOm}` : ''}`
          : `\\left(\\pi\\,\\delta(\\omega) - \\frac{1}{j\\omega}\\right)${shiftOm ? `\\,${shiftOm}` : ''}`,
    };
  }

  if (call.name === 'sgn' || call.name === 'sign') {
    const dir = aff.a > 0 ? 1 : -1;
    return {
      evalHz: (freq: number): ComplexVal => {
        if (Math.abs(freq) < 1e-9) return { re: NaN, im: NaN };
        const imagPart = -dir / (Math.PI * freq);
        const ph = -2 * Math.PI * freq * t0;
        return cMul({ re: 0, im: imagPart }, { re: Math.cos(ph), im: Math.sin(ph) });
      },
      diracsHz: [],
      discontinuityFreqsHz: [0],
      latexHz: `${dir < 0 ? '-' : ''}\\frac{1}{j\\pi f}${shiftHz ? `\\,${shiftHz}` : ''}`,
      latexOmega: `${dir < 0 ? '-' : ''}\\frac{2}{j\\omega}${shiftOm ? `\\,${shiftOm}` : ''}`,
    };
  }

  return null;
}

function matchMultiplicativeTerm(
  node: MathNode,
  params: Record<string, number>
): SpectralAtom | null {
  const split = splitMultiplicative(node, params);
  if (!split) return null;
  const { scalar, factors } = split;
  if (Math.hypot(scalar.re, scalar.im) < 1e-14) {
    return {
      evalHz: () => C_ZERO,
      diracsHz: [],
      discontinuityFreqsHz: [],
      latexHz: '0',
      latexOmega: '0',
    };
  }

  // Partition factors into pure modulators (cos, sin, pure-imag exp) vs remaining base factors
  const modulators: Array<{ kind: 'phasor' | 'cos' | 'sin'; f0: number; phase: number; expConstScale?: ComplexVal }> = [];
  const baseFactors: MathNode[] = [];

  for (const factor of factors) {
    const call = getSimpleFnCall(factor);
    if (call && (call.name === 'cos' || call.name === 'sin')) {
      const aff = extractRealAffineT(call.arg, params);
      if (aff && Math.abs(aff.a) > 1e-12) {
        modulators.push({
          kind: call.name,
          f0: aff.a / (2 * Math.PI),
          phase: aff.b,
        });
        continue;
      }
    }
    const expArg = getExpArg(factor);
    if (expArg) {
      const aff = extractComplexAffineT(expArg, params);
      if (aff && Math.abs(aff.alpha.re) < 1e-10 && Math.abs(aff.alpha.im) > 1e-12) {
        // Pure imaginary exponent exp(j*(w0*t + phi) + realBeta)
        modulators.push({
          kind: 'phasor',
          f0: aff.alpha.im / (2 * Math.PI),
          phase: aff.beta.im,
          expConstScale: { re: Math.exp(aff.beta.re), im: 0 },
        });
        continue;
      }
    }
    baseFactors.push(factor);
  }

  let atom = matchElementaryBase(baseFactors, params);
  if (!atom) return null;

  let combinedScalar = scalar;
  for (const m of modulators) {
    if (m.expConstScale) combinedScalar = cMul(combinedScalar, m.expConstScale);
  }

  // Apply modulation shifts cleanly
  let modulated = atom;
  for (const m of modulators) {
    modulated = applyModulator(modulated, m);
  }

  // Build clean human-readable LaTeX for common 1-modulator + base cases
  let latexHz = modulated.latexHz;
  let latexOmega = modulated.latexOmega;
  if (modulators.length === 1 && baseFactors.length === 0) {
    const m = modulators[0];
    const f0 = m.f0;
    const f0Str = fmtNum(Math.abs(f0));
    const w0Str = fmtNum(2 * Math.PI * Math.abs(f0));
    const ph = m.phase;
    const phFactor = Math.abs(ph) < 1e-6 ? '' : `e^{j ${fmtNum(ph)}}`;
    if (m.kind === 'phasor') {
      const dfHz = f0 > 0 ? `f - ${f0Str}` : `f + ${f0Str}`;
      const dfOm = f0 > 0 ? `\\omega - ${w0Str}` : `\\omega + ${w0Str}`;
      latexHz = `${phFactor}\\delta(${dfHz})`;
      latexOmega = `2\\pi${phFactor}\\,\\delta(${dfOm})`;
    } else if (m.kind === 'cos' && Math.abs(ph) < 1e-6) {
      latexHz = `\\tfrac{1}{2}\\delta(f - ${f0Str}) + \\tfrac{1}{2}\\delta(f + ${f0Str})`;
      latexOmega = `\\pi\\,\\delta(\\omega - ${w0Str}) + \\pi\\,\\delta(\\omega + ${w0Str})`;
    } else if (m.kind === 'sin' && Math.abs(ph) < 1e-6) {
      if (f0 >= 0) {
        latexHz = `\\tfrac{1}{2j}\\delta(f - ${f0Str}) - \\tfrac{1}{2j}\\delta(f + ${f0Str})`;
        latexOmega = `\\frac{\\pi}{j}\\delta(\\omega - ${w0Str}) - \\frac{\\pi}{j}\\delta(\\omega + ${w0Str})`;
      } else {
        latexHz = `-\\tfrac{1}{2j}\\delta(f - ${f0Str}) + \\tfrac{1}{2j}\\delta(f + ${f0Str})`;
        latexOmega = `-\\frac{\\pi}{j}\\delta(\\omega - ${w0Str}) + \\frac{\\pi}{j}\\delta(\\omega + ${w0Str})`;
      }
    }
  } else if (modulators.length === 1 && baseFactors.length === 1) {
    const m = modulators[0];
    if (m.kind === 'phasor' && Math.abs(m.phase) < 1e-6) {
      const f0Str = fmtNum(m.f0);
      const w0Str = fmtNum(2 * Math.PI * m.f0);
      const fSub = m.f0 >= 0 ? `(f - ${f0Str})` : `(f + ${fmtNum(-m.f0)})`;
      const wSub = m.f0 >= 0 ? `(\\omega - ${w0Str})` : `(\\omega + ${fmtNum(-2 * Math.PI * m.f0)})`;
      latexHz = atom.latexHz.replace(/\bf\b/g, fSub);
      latexOmega = atom.latexOmega.replace(/\\omega/g, wSub);
    } else if (m.kind === 'cos' && Math.abs(m.phase) < 1e-6) {
      const f0Str = fmtNum(Math.abs(m.f0));
      const w0Str = fmtNum(2 * Math.PI * Math.abs(m.f0));
      const leftHz = atom.latexHz.replace(/\bf\b/g, `(f - ${f0Str})`);
      const rightHz = atom.latexHz.replace(/\bf\b/g, `(f + ${f0Str})`);
      const leftOm = atom.latexOmega.replace(/\\omega/g, `(\\omega - ${w0Str})`);
      const rightOm = atom.latexOmega.replace(/\\omega/g, `(\\omega + ${w0Str})`);
      latexHz = `\\tfrac{1}{2}\\left[${leftHz} + ${rightHz}\\right]`;
      latexOmega = `\\tfrac{1}{2}\\left[${leftOm} + ${rightOm}\\right]`;
    } else if (m.kind === 'sin' && Math.abs(m.phase) < 1e-6) {
      const f0Str = fmtNum(Math.abs(m.f0));
      const w0Str = fmtNum(2 * Math.PI * Math.abs(m.f0));
      const leftHz = atom.latexHz.replace(/\bf\b/g, `(f - ${f0Str})`);
      const rightHz = atom.latexHz.replace(/\bf\b/g, `(f + ${f0Str})`);
      const leftOm = atom.latexOmega.replace(/\\omega/g, `(\\omega - ${w0Str})`);
      const rightOm = atom.latexOmega.replace(/\\omega/g, `(\\omega + ${w0Str})`);
      const sgnPrefix = m.f0 < 0 ? '-' : '';
      latexHz = `${sgnPrefix}\\tfrac{1}{2j}\\left[${leftHz} - ${rightHz}\\right]`;
      latexOmega = `${sgnPrefix}\\tfrac{1}{2j}\\left[${leftOm} - ${rightOm}\\right]`;
    }
  }

  const scaledIsUnit = Math.abs(combinedScalar.re - 1) < 1e-6 && Math.abs(combinedScalar.im) < 1e-6;
  const scalarStr = fmtComplexLatex(combinedScalar);
  const applyScaleLatex = (exprLatex: string) =>
    scaledIsUnit ? exprLatex : exprLatex === '1' ? scalarStr : `${scalarStr}\\cdot ${exprLatex}`;
  return {
    evalHz: (freq: number) => cMul(combinedScalar, modulated.evalHz(freq)),
    diracsHz: modulated.diracsHz.map((d) => {
      const w = cMul(combinedScalar, { re: d.re, im: d.im });
      return { positionHz: d.positionHz, re: w.re, im: w.im };
    }),
    discontinuityFreqsHz: modulated.discontinuityFreqsHz,
    latexHz: applyScaleLatex(latexHz),
    latexOmega: applyScaleLatex(latexOmega),
  };
}

export function matchAnalyticCtft(
  expression: string,
  params: Record<string, number> = {}
): AnalyticCtftMatch | null {
  const trimmed = expression.trim();
  if (!trimmed) return null;

  let ast: MathNode;
  try {
    ast = parseSafeAst(trimmed);
  } catch {
    return null;
  }

  const terms = splitAdditive(ast, 1);
  const atoms: SpectralAtom[] = [];

  for (const { node, sign } of terms) {
    const matched = matchMultiplicativeTerm(node, params);
    if (!matched) return null;
    if (sign < 0) {
      atoms.push({
        evalHz: (f: number) => cScale(matched.evalHz(f), -1),
        diracsHz: matched.diracsHz.map((d) => ({ positionHz: d.positionHz, re: -d.re, im: -d.im })),
        discontinuityFreqsHz: matched.discontinuityFreqsHz,
        latexHz: `-(${matched.latexHz})`,
        latexOmega: `-(${matched.latexOmega})`,
      });
    } else {
      atoms.push(matched);
    }
  }

  if (atoms.length === 0) return null;

  // Merge spectral Diracs at matching frequencies
  const mergedDiracs: ComplexSpectralDirac[] = [];
  for (const atom of atoms) {
    for (const d of atom.diracsHz) {
      const existing = mergedDiracs.find((m) => Math.abs(m.positionHz - d.positionHz) < 1e-8);
      if (existing) {
        existing.re += d.re;
        existing.im += d.im;
      } else {
        mergedDiracs.push({
          positionHz: d.positionHz,
          re: d.re,
          im: d.im,
          mag: Math.hypot(d.re, d.im),
          labelHz: '',
          labelOmega: '',
        });
      }
    }
  }

  const spectralDiracsHz = mergedDiracs
    .map((d) => {
      const mag = Math.hypot(d.re, d.im);
      return {
        ...d,
        mag,
        labelHz: formatSpectralDiracLabel(d.re, d.im, d.positionHz, 'hz'),
        labelOmega: formatSpectralDiracLabel(
          2 * Math.PI * d.re,
          2 * Math.PI * d.im,
          2 * Math.PI * d.positionHz,
          'omega'
        ),
      };
    })
    .filter((d) => d.mag > 1e-9);

  const discontinuitySet = new Set<number>();
  for (const atom of atoms) {
    for (const df of atom.discontinuityFreqsHz) {
      discontinuitySet.add(df);
    }
  }

  const evalFn = (f: number): ComplexVal => {
    let accRe = 0;
    let accIm = 0;
    for (const atom of atoms) {
      const v = atom.evalHz(f);
      accRe += v.re;
      accIm += v.im;
    }
    return { re: accRe, im: accIm };
  };

  const latexHz = atoms.map((a, idx) => (idx === 0 ? a.latexHz : a.latexHz.startsWith('-') ? ` - ${a.latexHz.slice(1)}` : ` + ${a.latexHz}`)).join('');
  const latexOmega = atoms.map((a, idx) => (idx === 0 ? a.latexOmega : a.latexOmega.startsWith('-') ? ` - ${a.latexOmega.slice(1)}` : ` + ${a.latexOmega}`)).join('');

  return {
    label: 'Closed-form CTFT pair',
    latexHz: `X(f) = ${latexHz}`,
    latexOmega: `X(j\\omega) = ${latexOmega}`,
    hasSpectralImpulses: spectralDiracsHz.length > 0,
    spectralDiracsHz,
    discontinuityFreqsHz: Array.from(discontinuitySet).sort((a, b) => a - b),
    evaluateAtHz: evalFn,
  };
}

function detectTimeJumps(re: number[], im: number[], hasDiscontinuitySource: boolean): number[] {
  if (!hasDiscontinuitySource || re.length <= 3) return [];
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < re.length; i++) {
    if (Number.isFinite(re[i])) {
      if (re[i] < minVal) minVal = re[i];
      if (re[i] > maxVal) maxVal = re[i];
    }
  }
  const range = Math.max(1e-6, maxVal - minVal);
  const jumpThreshold = Math.max(0.15 * range, 0.25);
  const breakSet = new Set<number>();

  const checkSeries = (vals: number[]) => {
    for (let i = 1; i < vals.length; i++) {
      const prev = vals[i - 1];
      const curr = vals[i];
      if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;
      const diff = Math.abs(curr - prev);
      if (diff >= jumpThreshold) {
        const leftSlope = i >= 2 && Number.isFinite(vals[i - 2]) ? Math.abs(prev - vals[i - 2]) : 0;
        const rightSlope = i + 1 < vals.length && Number.isFinite(vals[i + 1]) ? Math.abs(vals[i + 1] - curr) : 0;
        if (diff > 3 * Math.max(leftSlope, rightSlope, 1e-4)) {
          breakSet.add(i);
          continue;
        }
      }
      if (i + 1 < vals.length && Number.isFinite(vals[i + 1])) {
        const next = vals[i + 1];
        const twoStepDiff = Math.abs(next - prev);
        const sameDir = (curr - prev) * (next - curr) > 0;
        if (sameDir && twoStepDiff >= jumpThreshold) {
          const leftOuter = i >= 2 && Number.isFinite(vals[i - 2]) ? Math.abs(prev - vals[i - 2]) : 0;
          const rightOuter = i + 2 < vals.length && Number.isFinite(vals[i + 2]) ? Math.abs(vals[i + 2] - next) : 0;
          if (twoStepDiff > 3 * Math.max(leftOuter, rightOuter, 1e-4)) {
            breakSet.add(i);
            breakSet.add(i + 1);
          }
        }
      }
    }
  };
  checkSeries(re);
  if (im.some((v) => Math.abs(v) > 1e-9)) checkSeries(im);

  return Array.from(breakSet).sort((a, b) => a - b);
}

function computePhaseAndBreaks(re: number[], im: number[]): { phase: number[]; breakIndices: number[] } {
  let maxMag = 0;
  for (let i = 0; i < re.length; i++) {
    if (Number.isFinite(re[i]) && Number.isFinite(im[i])) {
      const m = Math.hypot(re[i], im[i]);
      if (m > maxMag) maxMag = m;
    }
  }
  const magFloor = Math.max(1e-5, maxMag * 5e-4);
  const phase: number[] = new Array(re.length);
  const breakIndices: number[] = [];

  for (let i = 0; i < re.length; i++) {
    const r = re[i];
    const imV = im[i];
    if (!Number.isFinite(r) || !Number.isFinite(imV)) {
      phase[i] = NaN;
      continue;
    }
    const mag = Math.hypot(r, imV);
    if (mag < magFloor) {
      phase[i] = NaN;
      continue;
    }
    // Snap tiny floating-point imaginary residuals to 0 so negative real lobes stay consistently at +pi
    const cleanIm = Math.abs(imV) <= Math.max(1e-9, mag * 1e-6) ? 0 : imV;
    const cleanRe = Math.abs(r) <= Math.max(1e-9, mag * 1e-6) ? 0 : r;
    const ph = Math.atan2(cleanIm, cleanRe);
    phase[i] = ph;
    if (i > 0 && Number.isFinite(phase[i - 1]) && Math.abs(ph - phase[i - 1]) > 1.45 * Math.PI) {
      breakIndices.push(i);
    }
  }
  return { phase, breakIndices };
}

/**
 * Evaluates a Continuous-Time Fourier Transform (CTFT) both via finite-window
 * trapezoidal integration (+ exact symbolic time-domain Dirac impulses) and,
 * when recognized, its closed-form infinite-horizon analytic CTFT pair.
 */
export function evaluateCtft(config: CtftConfig): CtftResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) {
    paramMap[p.name] = p.value;
  }

  const { compiled, error } = compileSignalExpression(config.expression, 'ct', paramMap);
  if (error || !compiled) {
    return {
      config,
      tValues: [],
      xRe: [],
      xIm: [],
      xDiscontinuityIndices: [],
      xDiracs: [],
      xIsComplex: false,
      freqValues: [],
      freqHzValues: [],
      numRe: [],
      numIm: [],
      numMag: [],
      numPhase: [],
      numPhaseBreakIndices: [],
      timeRegularEnergy: 0,
      freqWindowEnergy: 0,
      dcValue: { re: 0, im: 0, mag: 0 },
      peakMag: 0,
      peakFreq: 0,
      effectiveSampleRate: 0,
      nyquistHz: 0,
      isAliasedWarning: false,
      isTruncatedWarning: false,
      warnings: [],
      cappedSampleCount: false,
      error,
    };
  }

  const warnings = [...compiled.warnings];
  const tStart = Math.min(config.tMin, config.tMax);
  const tEnd = Math.max(config.tMin, config.tMax);
  const fStart = Math.min(config.fMin, config.fMax);
  const fEnd = Math.max(config.fMin, config.fMax);

  if (
    !Number.isFinite(tStart) ||
    !Number.isFinite(tEnd) ||
    !Number.isFinite(fStart) ||
    !Number.isFinite(fEnd) ||
    tEnd <= tStart ||
    fEnd <= fStart
  ) {
    return {
      config,
      tValues: [],
      xRe: [],
      xIm: [],
      xDiscontinuityIndices: [],
      xDiracs: compiled.diracs,
      xIsComplex: false,
      freqValues: [],
      freqHzValues: [],
      numRe: [],
      numIm: [],
      numMag: [],
      numPhase: [],
      numPhaseBreakIndices: [],
      timeRegularEnergy: 0,
      freqWindowEnergy: 0,
      dcValue: { re: 0, im: 0, mag: 0 },
      peakMag: 0,
      peakFreq: 0,
      effectiveSampleRate: 0,
      nyquistHz: 0,
      isAliasedWarning: false,
      isTruncatedWarning: false,
      warnings: [...warnings, 'Time and frequency bounds must be finite with max > min.'],
      cappedSampleCount: false,
    };
  }

  const rawNumSamples = Number.isFinite(config.numSamples) ? config.numSamples : 1000;
  let nTime = Math.max(100, Math.floor(rawNumSamples));
  let cappedSampleCount = false;
  if (nTime > MAX_SAMPLES) {
    nTime = MAX_SAMPLES;
    cappedSampleCount = true;
    warnings.push(
      `Time sample count capped at ${MAX_SAMPLES.toLocaleString()} points to keep the browser responsive.`
    );
  }

  const spanT = tEnd - tStart;
  const dt = spanT / (nTime - 1);
  const tValues: number[] = new Array(nTime);
  const xRe: number[] = new Array(nTime);
  const xIm: number[] = new Array(nTime);
  let xIsComplex = false;
  let hasNonFinite = false;

  for (let i = 0; i < nTime; i++) {
    const t = i === nTime - 1 ? tEnd : tStart + i * dt;
    tValues[i] = t;
    const val = compiled.evaluateAt(t, paramMap);
    if (!Number.isFinite(val.re) || !Number.isFinite(val.im)) {
      hasNonFinite = true;
      xRe[i] = NaN;
      xIm[i] = NaN;
    } else {
      xRe[i] = val.re;
      xIm[i] = val.im;
      if (Math.abs(val.im) > 1e-10) xIsComplex = true;
    }
  }

  if (hasNonFinite) {
    warnings.push('Some time samples evaluated to NaN or Infinity and were omitted.');
  }

  const xDiscontinuityIndices = detectTimeJumps(xRe, xIm, compiled.hasDiscontinuitySource);

  // Regular-part time-domain energy over [tStart, tEnd]
  let timeRegularEnergy = 0;
  for (let i = 1; i < nTime; i++) {
    const r0 = xRe[i - 1];
    const i0 = xIm[i - 1];
    const r1 = xRe[i];
    const i1 = xIm[i];
    if (!Number.isFinite(r0) || !Number.isFinite(i0) || !Number.isFinite(r1) || !Number.isFinite(i1)) continue;
    const m0 = r0 * r0 + i0 * i0;
    const m1 = r1 * r1 + i1 * i1;
    timeRegularEnergy += 0.5 * (m0 + m1) * dt;
  }

  const rawNumFreqPoints =
    typeof config.numFreqPoints === 'number' && Number.isFinite(config.numFreqPoints)
      ? config.numFreqPoints
      : 501;
  const nFreq = Math.max(101, Math.min(1001, Math.floor(rawNumFreqPoints)));
  const df = (fEnd - fStart) / (nFreq - 1);
  const freqHzValues: number[] = new Array(nFreq);
  const freqValues: number[] = new Array(nFreq);
  const unitFactor = config.freqUnit === 'omega' ? 2 * Math.PI : 1;

  for (let k = 0; k < nFreq; k++) {
    const f = k === nFreq - 1 ? fEnd : fStart + k * df;
    freqHzValues[k] = f;
    freqValues[k] = f * unitFactor;
  }

  // Composite trapezoidal Fourier integral over [tStart, tEnd] using phasor stepping
  const numRe = new Float64Array(nFreq);
  const numIm = new Float64Array(nFreq);
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < nTime; i++) {
    const xr0 = xRe[i];
    const xi0 = xIm[i];
    if (!Number.isFinite(xr0) || !Number.isFinite(xi0)) continue;
    const weight = i === 0 || i === nTime - 1 ? 0.5 * dt : dt;
    const xr = xr0 * weight;
    const xi = xi0 * weight;
    if (Math.abs(xr) + Math.abs(xi) < 1e-18) continue;

    const t = tValues[i];
    const dTheta = -twoPi * df * t;
    const dc = Math.cos(dTheta);
    const ds = Math.sin(dTheta);
    let c = 1;
    let s = 0;

    for (let k = 0; k < nFreq; k++) {
      if ((k & 63) === 0) {
        const theta = -twoPi * freqHzValues[k] * t;
        c = Math.cos(theta);
        s = Math.sin(theta);
      }
      numRe[k] += xr * c - xi * s;
      numIm[k] += xr * s + xi * c;
      const nextC = c * dc - s * ds;
      const nextS = s * dc + c * ds;
      c = nextC;
      s = nextS;
    }
  }

  // Add analytical contributions of symbolic Dirac impulses sum_m A_m delta(t - t_m)
  for (const d of compiled.diracs) {
    for (let k = 0; k < nFreq; k++) {
      const theta = -twoPi * freqHzValues[k] * d.position;
      numRe[k] += d.weight * Math.cos(theta);
      numIm[k] += d.weight * Math.sin(theta);
    }
  }

  const numReArr = Array.from(numRe);
  const numImArr = Array.from(numIm);
  const numMag: number[] = new Array(nFreq);
  let peakMag = 0;
  let peakFreq = freqValues[0];
  let freqWindowEnergy = 0;

  for (let k = 0; k < nFreq; k++) {
    const mag = Math.hypot(numReArr[k], numImArr[k]);
    numMag[k] = mag;
    if (mag > peakMag) {
      peakMag = mag;
      peakFreq = freqValues[k];
    }
    if (k > 0) {
      freqWindowEnergy += 0.5 * (numMag[k - 1] * numMag[k - 1] + mag * mag) * df;
    }
  }

  // Exact DC integral at f = 0
  let dcRe = 0;
  let dcIm = 0;
  for (let i = 0; i < nTime; i++) {
    if (!Number.isFinite(xRe[i]) || !Number.isFinite(xIm[i])) continue;
    const w = i === 0 || i === nTime - 1 ? 0.5 * dt : dt;
    dcRe += xRe[i] * w;
    dcIm += xIm[i] * w;
  }
  for (const d of compiled.diracs) {
    dcRe += d.weight;
  }
  const dcValue = { re: dcRe, im: dcIm, mag: Math.hypot(dcRe, dcIm) };

  const { phase: numPhase, breakIndices: numPhaseBreakIndices } = computePhaseAndBreaks(numReArr, numImArr);

  // Diagnostics: truncation & numerical aliasing (check outer 4% boundary strips so zero-crossings like sin(2*pi*f0*T)=0 don't hide truncation)
  const edgeThreshold = 1e-3;
  const borderCount = Math.max(2, Math.floor(nTime * 0.04));
  let edgeActivity = 0;
  for (let i = 0; i < borderCount; i++) {
    if (Number.isFinite(xRe[i]) && Number.isFinite(xIm[i])) {
      edgeActivity = Math.max(edgeActivity, Math.hypot(xRe[i], xIm[i]));
    }
    const j = nTime - 1 - i;
    if (Number.isFinite(xRe[j]) && Number.isFinite(xIm[j])) {
      edgeActivity = Math.max(edgeActivity, Math.hypot(xRe[j], xIm[j]));
    }
  }
  const isTruncatedWarning = edgeActivity > edgeThreshold;
  if (isTruncatedWarning) {
    warnings.push(
      `x(t) is non-zero at the t ∈ [${tStart}, ${tEnd}] boundary, so the finite-window integral exhibits truncation leakage (sinc smearing / Gibbs ripples).`
    );
  }

  const matched = matchAnalyticCtft(config.expression, paramMap);
  let signalToneMaxHz = 0;
  if (matched) {
    for (const d of matched.spectralDiracsHz) {
      signalToneMaxHz = Math.max(signalToneMaxHz, Math.abs(d.positionHz));
    }
    for (const dfEdge of matched.discontinuityFreqsHz) {
      signalToneMaxHz = Math.max(signalToneMaxHz, Math.abs(dfEdge));
    }
  }
  const effectiveSampleRate = (nTime - 1) / spanT;
  const nyquistHz = effectiveSampleRate / 2;
  const maxAbsFreqHz = Math.max(Math.abs(fStart), Math.abs(fEnd));
  const isAliasedWarning = maxAbsFreqHz > nyquistHz || signalToneMaxHz > nyquistHz;
  if (isAliasedWarning) {
    const culpritHz = Math.max(maxAbsFreqHz, signalToneMaxHz);
    const maxDisplay = config.freqUnit === 'omega' ? `${(culpritHz * twoPi).toFixed(1)} rad/s` : `${culpritHz.toFixed(1)} Hz`;
    const nyqDisplay = config.freqUnit === 'omega' ? `${(nyquistHz * twoPi).toFixed(1)} rad/s` : `${nyquistHz.toFixed(1)} Hz`;
    warnings.push(
      `${signalToneMaxHz > nyquistHz ? 'Signal frequency reaches' : 'Frequency range reaches'} ${maxDisplay}, above the time-grid Nyquist limit (${nyqDisplay} from ${nTime} pts). Raise Time pts or narrow [t_min, t_max] to prevent numerical aliasing.`
    );
  }

  // Analytic pair evaluation (if matched)
  let analytic: AnalyticCtftEvaluated | undefined;
  if (matched) {
    const aRe: number[] = new Array(nFreq);
    const aIm: number[] = new Array(nFreq);
    const aMag: number[] = new Array(nFreq);
    for (let k = 0; k < nFreq; k++) {
      const c = matched.evaluateAtHz(freqHzValues[k]);
      aRe[k] = c.re;
      aIm[k] = c.im;
      aMag[k] = Number.isFinite(c.re) && Number.isFinite(c.im) ? Math.hypot(c.re, c.im) : NaN;
    }
    const { phase: aPhase, breakIndices: aPhaseBreaks } = computePhaseAndBreaks(aRe, aIm);
    const magBreaks: number[] = [];
    const reImBreaks: number[] = [];

    for (const dfJump of matched.discontinuityFreqsHz) {
      for (let k = 1; k < nFreq; k++) {
        if (
          (freqHzValues[k - 1] <= dfJump && freqHzValues[k] >= dfJump) ||
          (freqHzValues[k - 1] >= dfJump && freqHzValues[k] <= dfJump)
        ) {
          // Break at pole or jump edge
          if (!Number.isFinite(aMag[k])) {
            magBreaks.push(k);
            reImBreaks.push(k);
          } else {
            const diffMag = Math.abs(aMag[k] - aMag[k - 1]);
            if (diffMag > 1e-4) magBreaks.push(k);
            const diffRe = Math.abs(aRe[k] - aRe[k - 1]);
            const diffIm = Math.abs(aIm[k] - aIm[k - 1]);
            if (diffRe > 1e-4 || diffIm > 1e-4) reImBreaks.push(k);
          }
        }
      }
    }

    const scaledDiracs: ComplexSpectralDirac[] = matched.spectralDiracsHz.map((d) => {
      const factor = config.freqUnit === 'omega' ? twoPi : 1;
      return {
        positionHz: d.positionHz,
        re: d.re * factor,
        im: d.im * factor,
        mag: d.mag * factor,
        labelHz: d.labelHz,
        labelOmega: d.labelOmega,
      };
    });

    analytic = {
      label: matched.label,
      latex: config.freqUnit === 'omega' ? matched.latexOmega : matched.latexHz,
      re: aRe,
      im: aIm,
      mag: aMag,
      phase: aPhase,
      magDiscontinuityIndices: magBreaks,
      reImDiscontinuityIndices: reImBreaks,
      phaseBreakIndices: aPhaseBreaks,
      spectralDiracs: scaledDiracs,
      hasSpectralImpulses: matched.hasSpectralImpulses,
    };
  }

  return {
    config,
    tValues,
    xRe,
    xIm,
    xDiscontinuityIndices,
    xDiracs: compiled.diracs,
    xIsComplex,
    freqValues,
    freqHzValues,
    numRe: numReArr,
    numIm: numImArr,
    numMag,
    numPhase,
    numPhaseBreakIndices,
    analytic,
    timeRegularEnergy,
    freqWindowEnergy,
    dcValue,
    peakMag,
    peakFreq,
    effectiveSampleRate,
    nyquistHz,
    isAliasedWarning,
    isTruncatedWarning,
    warnings,
    cappedSampleCount,
  };
}
