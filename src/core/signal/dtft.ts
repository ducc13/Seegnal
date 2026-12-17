import type { MathNode } from 'mathjs';
import { MAX_SAMPLES } from '../math/conventions';
import { compileSignalExpression, type ParseErrorWithHint } from '../math/parser';
import { getDomainBuiltins, parseSafeAst, restrictedMath } from '../math/sandbox';
import type { SignalMetadata, SignalParameter } from './types';

export type DtftFreqUnit = 'rad' | 'cycles';
export type DtftDisplayMode = 'mag-phase' | 're-im';

export interface DtftConfig {
  id: string;
  name: string;
  expression: string;
  nMin: number;
  nMax: number;
  freqUnit: DtftFreqUnit;
  /** Frequency bounds stored canonically in rad/sample (ω̂) */
  omegaMin: number;
  omegaMax: number;
  numFreqPoints?: number;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface DtftSpectralDirac {
  positionRad: number;
  re: number;
  im: number;
  mag: number;
  labelRad: string;
  labelCycles: string;
}

export interface AnalyticDtftMatch {
  label: string;
  latexRad: string;
  latexCycles: string;
  divergesOnUnitCircle?: boolean;
  hasSpectralImpulses: boolean;
  periodicDiracGenerators: Array<{ omega0: number; re: number; im: number }>;
  discontinuityBaseRad: number[];
  evaluateAtRad: (omega: number) => { re: number; im: number };
}

export interface AnalyticDtftEvaluated {
  label: string;
  latex: string;
  divergesOnUnitCircle?: boolean;
  re: number[];
  im: number[];
  mag: number[];
  phase: number[];
  magDiscontinuityIndices: number[];
  reImDiscontinuityIndices: number[];
  phaseBreakIndices: number[];
  spectralDiracs: DtftSpectralDirac[];
  hasSpectralImpulses: boolean;
}

export interface DtftResult {
  config: DtftConfig;
  nValues: number[];
  xRe: number[];
  xIm: number[];
  xIsComplex: boolean;
  /** Displayed frequency axis: rad/sample if freqUnit === 'rad', cycles/sample otherwise */
  freqValues: number[];
  omegaValues: number[];
  numRe: number[];
  numIm: number[];
  numMag: number[];
  numPhase: number[];
  numPhaseBreakIndices: number[];
  /** Optional N-point DFT samples evaluated across visible omegaValues */
  dftFreqValues: number[];
  dftMag: number[];
  dftRe: number[];
  dftIm: number[];
  analytic?: AnalyticDtftEvaluated;
  activeTimeEnergy: number;
  parsevalPeriodEnergy: number;
  dcValue: { re: number; im: number; mag: number };
  peakMag: number;
  peakFreqDisplay: number;
  isTruncatedWarning: boolean;
  warnings: string[];
  cappedSampleCount: boolean;
  error?: ParseErrorWithHint;
}

export const DTFT_PRESETS: DtftConfig[] = [
  {
    id: 'decaying-exp',
    name: 'Geometric a^n·u[n]',
    expression: 'a^n * u(n)',
    nMin: -4,
    nMax: 28,
    freqUnit: 'rad',
    omegaMin: -2 * Math.PI,
    omegaMax: 2 * Math.PI,
    params: [{ name: 'a', label: 'Pole base a', value: 0.7, min: -0.95, max: 0.95, step: 0.05 }],
    metadata: {
      title: 'Right-Sided Geometric Sequence ↔ Single-Pole DTFT',
      latex: String.raw`a^n u[n] \;\xleftrightarrow{\;\text{DTFT}\;}\; \frac{1}{1 - a\,e^{-j\hat{\omega}}}, \qquad |a| < 1`,
      whatsHappening:
        'A geometric decay a^n u[n] produces a smooth 2π-periodic spectrum peaking at ω̂ = 0 (lowpass) when a > 0, or peaking at ω̂ = ±π (highpass) when a < 0.',
      why: 'Because discrete-time indices n only take integer values, e^{-j(ω̂ + 2π)n} = e^{-jω̂n}, forcing every DTFT X(e^{jω̂}) to repeat identically every 2π rad/sample!',
      whatToNotice:
        'Drag Pole base a through 0 toward −0.8: an alternating sequence (-0.8)^n flips from DC-pass to Nyquist-pass (±π)!',
      misconception:
        'If |a| ≥ 1, the infinite geometric sum fails to converge on the unit circle |z| = 1—even though a finite truncated plot still draws a finite sum.',
    },
  },
  {
    id: 'causal-boxcar',
    name: 'Boxcar u[n] − u[n−L]',
    expression: 'u(n) - u(n - L)',
    nMin: -4,
    nMax: 16,
    freqUnit: 'rad',
    omegaMin: -2 * Math.PI,
    omegaMax: 2 * Math.PI,
    params: [{ name: 'L', label: 'Pulse width L', value: 7, min: 2, max: 14, step: 1 }],
    metadata: {
      title: 'Finite Boxcar Sequence ↔ Periodic Dirichlet Kernel',
      latex: String.raw`u[n] - u[n - L] \;\xleftrightarrow{\;\text{DTFT}\;}\; \frac{\sin(\hat{\omega} L / 2)}{\sin(\hat{\omega} / 2)}\,e^{-j\hat{\omega}(L - 1)/2}`,
      whatsHappening:
        'Summing L ones from n = 0 to L − 1 transforms into the 2π-periodic Dirichlet kernel (aliased sinc) of peak height L and first zeros at ±2π/L.',
      why: 'Because the pulse starts at n = 0 with symmetry center (L − 1)/2, delaying it in time adds a linear phase slope −(L − 1)/2 (modulo π jumps when the real numerator changes sign).',
      whatToNotice:
        'Toggle "Show N-pt DFT samples" on Fig. 2 to watch how the finite DFT simply samples this continuous 2π-periodic DTFT curve!',
      misconception:
        'Unlike the CTFT rect ↔ sinc (which decays forever), the DTFT of a discrete boxcar uses sin(ω̂/2) in the denominator so it repeats smoothly every 2π.',
    },
  },
  {
    id: 'dt-sinc-lowpass',
    name: 'Discrete Sinc ↔ Ideal LPF',
    expression: 'B * sinc(B * n)',
    nMin: -18,
    nMax: 18,
    freqUnit: 'rad',
    omegaMin: -2 * Math.PI,
    omegaMax: 2 * Math.PI,
    params: [{ name: 'B', label: 'Norm. bandwidth B', value: 0.4, min: 0.15, max: 0.85, step: 0.05 }],
    metadata: {
      title: 'Discrete Normalized Sinc ↔ Periodic Brick-Wall Filter',
      latex: String.raw`B\,\operatorname{sinc}(B n) \;\xleftrightarrow{\;\text{DTFT}\;}\; \sum_{k=-\infty}^{\infty}\operatorname{rect}\!\left(\frac{\hat{\omega} - 2\pi k}{2\pi B}\right)`,
      whatsHappening:
        'A discrete normalized sinc impulse response B·sinc(B·n) transforms into an ideal 2π-periodic rectangular lowpass filter passing |ω̂| ≤ πB.',
      why: 'Truncating infinite-duration sinc tails at [n_min, n_max] is equivalent to multiplying by a finite boxcar window—causing Gibbs overshoot (~9%) near the cutoff edges ±πB.',
      whatToNotice:
        'Widen n min / n max from [−18, 18] to [−60, 60]: the Gibbs ripples tighten toward the vertical walls without shrinking their peak overshoot at the step.',
      misconception:
        'In Sinepad, sinc(x) = sin(πx)/(πx), so B·sinc(B·n) has cutoff ω_c = πB rad/sample (normalized bandwidth B ∈ (0, 1]).',
    },
  },
  {
    id: 'dt-cosine',
    name: 'Cosine (Dirac Train)',
    expression: 'cos(w0 * n)',
    nMin: -12,
    nMax: 12,
    freqUnit: 'rad',
    omegaMin: -2 * Math.PI,
    omegaMax: 2 * Math.PI,
    params: [{ name: 'w0', label: 'Freq ω₀ (rad)', value: 1.2, min: 0.2, max: 6.2, step: 0.05 }],
    metadata: {
      title: 'Discrete-Time Cosine ↔ 2π-Periodic Spectral Impulses',
      latex: String.raw`\cos(\hat{\omega}_0 n) \;\xleftrightarrow{\;\text{DTFT}\;}\; \pi\sum_{k=-\infty}^{\infty}\left[\delta(\hat{\omega} - \hat{\omega}_0 - 2\pi k) + \delta(\hat{\omega} + \hat{\omega}_0 - 2\pi k)\right]`,
      whatsHappening:
        'An eternal discrete cosine transforms into pairs of π-weighted Dirac impulses at ±ω₀ repeated every 2π across frequency, while finite-window evaluation smears them into Dirichlet lobes.',
      why: 'Evaluating only [n_min, n_max] truncates an infinite-energy tone to N samples, producing peak amplitude ≈ N/2 instead of true infinite Dirac spikes.',
      whatToNotice:
        'Look at the Dirac arrows every 2π: pushing ω₀ past π moves the aliased replica at 2π − ω₀ right back into [−π, π], because cos((2π − ω₀)n) = cos(ω₀n) is the exact same DT sequence so the spectrum repeats!',
      misconception:
        'DT cosine spectra never stop at ±ω₀—spectral copies exist at every ω̂ = ±ω₀ + 2πk forever.',
    },
  },
  {
    id: 'two-sided-exp',
    name: 'Two-Sided a^|n|',
    expression: 'a^abs(n)',
    nMin: -15,
    nMax: 15,
    freqUnit: 'rad',
    omegaMin: -2 * Math.PI,
    omegaMax: 2 * Math.PI,
    params: [{ name: 'a', label: 'Decay base a', value: 0.65, min: -0.9, max: 0.9, step: 0.05 }],
    metadata: {
      title: 'Symmetric Two-Sided Geometric Sequence ↔ Real Positive DTFT',
      latex: String.raw`a^{|n|} \;\xleftrightarrow{\;\text{DTFT}\;}\; \frac{1 - a^2}{1 - 2a\cos\hat{\omega} + a^2}`,
      whatsHappening:
        'Because a^|n| is real and even (x[−n] = x[n]), its DTFT X(e^{jω̂}) is purely real, positive, and zero-phase everywhere!',
      why: 'Adding a^n u[n] and a^{−n} u[−n − 1] cancels all odd sine terms j·Im{X}, leaving a purely real rational function of cos(ω̂).',
      whatToNotice:
        'Switch to Re / Im view: the red Im{X} trace sits flat on zero across the entire frequency axis.',
      misconception:
        'A real signal has a purely real DTFT only if it is even, x[n] = x[−n] (or conjugate-symmetric x[n] = x*[−n] when complex). A causal signal can only be even if it is a scaled impulse at n = 0, so other causal signals always have non-zero phase.',
    },
  },
  {
    id: 'delayed-impulse',
    name: 'Delayed Impulse δ[n − n₀]',
    expression: 'delta(n - n0)',
    nMin: -5,
    nMax: 12,
    freqUnit: 'rad',
    omegaMin: -Math.PI,
    omegaMax: Math.PI,
    params: [{ name: 'n0', label: 'Sample delay n₀', value: 3, min: -4, max: 8, step: 1 }],
    metadata: {
      title: 'Delayed Unit Sample ↔ All-Pass Magnitude & Linear Phase',
      latex: String.raw`\delta[n - n_0] \;\xleftrightarrow{\;\text{DTFT}\;}\; e^{-j\hat{\omega} n_0}`,
      whatsHappening:
        'A unit impulse delayed by n₀ samples carries flat magnitude |X(e^{jω̂})| = 1 across all frequencies and linear phase slope −n₀.',
      why: 'Time shifting never alters spectral energy; it simply rotates each frequency component by −ω̂·n₀ radians, wrapping cleanly whenever phase crosses ±π.',
      whatToNotice:
        'Scrub n₀ up from 1 to 6: Fig. 2 magnitude stays rock steady at 1 while Fig. 3 phase wraps n₀ times across [−π, π]!',
      misconception:
        'Phase wrapping jumps from −π to +π are a modular display convention, not physical discontinuities in frequency.',
    },
  },
];

export function createDefaultDtftConfig(): DtftConfig {
  return structuredClone(DTFT_PRESETS[0]);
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

function cExpJ(theta: number): ComplexVal {
  return { re: Math.cos(theta), im: Math.sin(theta) };
}

function fmtNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  return Number(v.toFixed(3)).toString();
}

function fmtCoeffLabel(re: number, im: number): string {
  const mag = Math.hypot(re, im);
  if (Math.abs(im) < 1e-6) {
    if (Math.abs(re - Math.PI) < 1e-4) return 'π·';
    if (Math.abs(re + Math.PI) < 1e-4) return '-π·';
    if (Math.abs(re - 2 * Math.PI) < 1e-4) return '2π·';
    if (Math.abs(re - 1) < 1e-6) return '';
    if (Math.abs(re + 1) < 1e-6) return '-';
    return `${fmtNum(re)}·`;
  }
  if (Math.abs(re) < 1e-6) {
    const absIm = Math.abs(im);
    const piRatio = absIm / Math.PI;
    if (Math.abs(piRatio - 1) < 1e-4) return `${im < 0 ? '-' : ''}jπ·`;
    const jPart = Math.abs(absIm - 1) < 1e-6 ? 'j' : `${fmtNum(absIm)}j`;
    return `${im < 0 ? '-' : ''}${jPart}·`;
  }
  return `${fmtNum(mag)}·`;
}

function formatSpectralDiracLabel(
  re: number,
  im: number,
  posRad: number,
  unit: DtftFreqUnit
): string {
  const plainVar = unit === 'rad' ? 'ω̂' : 'f';
  const pos = unit === 'rad' ? posRad : posRad / (2 * Math.PI);
  const coeff = fmtCoeffLabel(re, im);
  if (Math.abs(pos) < 1e-6) return `${coeff}δ(${plainVar})`;
  const posStr = fmtNum(Math.abs(pos));
  return `${coeff}δ(${plainVar} ${pos > 0 ? '-' : '+'} ${posStr})`;
}

function unwrapParens(node: MathNode): MathNode {
  let curr = node;
  while (curr.type === 'ParenthesisNode') {
    curr = (curr as unknown as { content: MathNode }).content;
  }
  return curr;
}

function hasSymbolN(node: MathNode): boolean {
  let found = false;
  node.traverse((n, _path, parent) => {
    if (n.type === 'SymbolNode') {
      const isCallee =
        parent && parent.type === 'FunctionNode' && (parent as unknown as { fn: MathNode }).fn === n;
      if (!isCallee && (n as unknown as { name: string }).name === 'n') {
        found = true;
      }
    }
  });
  return found;
}

function evalComplexConst(node: MathNode, params: Record<string, number>): ComplexVal | null {
  if (hasSymbolN(node)) return null;
  try {
    const builtins = getDomainBuiltins('dt');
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

function extractRealAffineN(node: MathNode, params: Record<string, number>): { a: number; b: number } | null {
  const n = unwrapParens(node);
  if (!hasSymbolN(n)) {
    const c = evalRealConst(n, params);
    return c !== null ? { a: 0, b: c } : null;
  }
  if (n.type === 'SymbolNode' && (n as unknown as { name: string }).name === 'n') {
    return { a: 1, b: 0 };
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = extractRealAffineN(op.args[0], params);
      return inner ? { a: -inner.a, b: -inner.b } : null;
    }
    if (op.op === '+' && op.args.length === 1) {
      return extractRealAffineN(op.args[0], params);
    }
    if ((op.op === '+' || op.op === '-') && op.args.length === 2) {
      const l = extractRealAffineN(op.args[0], params);
      const r = extractRealAffineN(op.args[1], params);
      if (!l || !r) return null;
      return op.op === '+' ? { a: l.a + r.a, b: l.b + r.b } : { a: l.a - r.a, b: l.b - r.b };
    }
    if (op.op === '*' && op.args.length === 2) {
      const lHas = hasSymbolN(op.args[0]);
      const rHas = hasSymbolN(op.args[1]);
      if (!lHas && rHas) {
        const c = evalRealConst(op.args[0], params);
        const r = extractRealAffineN(op.args[1], params);
        return c !== null && r ? { a: c * r.a, b: c * r.b } : null;
      }
      if (lHas && !rHas) {
        const l = extractRealAffineN(op.args[0], params);
        const c = evalRealConst(op.args[1], params);
        return l && c !== null ? { a: l.a * c, b: l.b * c } : null;
      }
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolN(op.args[1])) {
      const l = extractRealAffineN(op.args[0], params);
      const c = evalRealConst(op.args[1], params);
      return l && c !== null && Math.abs(c) > 1e-12 ? { a: l.a / c, b: l.b / c } : null;
    }
  }
  return null;
}

interface DtftTerm {
  evaluateAtRad: (omega: number) => ComplexVal;
  periodicDiracGenerators: Array<{ omega0: number; re: number; im: number }>;
  discontinuityBaseRad: number[];
  divergesOnUnitCircle?: boolean;
  latexRad: string;
  latexCycles: string;
}

function splitTopLevelAddSub(node: MathNode): Array<{ sign: 1 | -1; node: MathNode }> {
  const n = unwrapParens(node);
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '+' && op.args.length === 2) {
      return [...splitTopLevelAddSub(op.args[0]), ...splitTopLevelAddSub(op.args[1])];
    }
    if (op.op === '-' && op.args.length === 2) {
      const right = splitTopLevelAddSub(op.args[1]).map((t) => ({
        sign: (t.sign === 1 ? -1 : 1) as 1 | -1,
        node: t.node,
      }));
      return [...splitTopLevelAddSub(op.args[0]), ...right];
    }
    if (op.op === '-' && op.args.length === 1) {
      return splitTopLevelAddSub(op.args[0]).map((t) => ({
        sign: (t.sign === 1 ? -1 : 1) as 1 | -1,
        node: t.node,
      }));
    }
    if (op.op === '+' && op.args.length === 1) {
      return splitTopLevelAddSub(op.args[0]);
    }
  }
  return [{ sign: 1, node: n }];
}

function splitTopLevelMulDiv(node: MathNode): { constScale: ComplexVal; factors: MathNode[] } | null {
  const n = unwrapParens(node);
  if (!hasSymbolN(n)) {
    const c = evalComplexConst(n, {});
    return c ? { constScale: c, factors: [] } : null;
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = splitTopLevelMulDiv(op.args[0]);
      return inner ? { constScale: cScale(inner.constScale, -1), factors: inner.factors } : null;
    }
    if (op.op === '*' && op.args.length === 2) {
      const l = splitTopLevelMulDiv(op.args[0]);
      const r = splitTopLevelMulDiv(op.args[1]);
      if (!l || !r) return null;
      return {
        constScale: cMul(l.constScale, r.constScale),
        factors: [...l.factors, ...r.factors],
      };
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolN(op.args[1])) {
      const l = splitTopLevelMulDiv(op.args[0]);
      if (!l) return null;
      return { constScale: l.constScale, factors: [...l.factors] }; // denominator evaluated by caller with params
    }
  }
  return { constScale: { re: 1, im: 0 }, factors: [n] };
}

function extractProductFactors(
  node: MathNode,
  params: Record<string, number>
): { scale: ComplexVal; factors: MathNode[] } | null {
  const n = unwrapParens(node);
  if (!hasSymbolN(n)) {
    const c = evalComplexConst(n, params);
    return c ? { scale: c, factors: [] } : null;
  }
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '-' && op.args.length === 1) {
      const inner = extractProductFactors(op.args[0], params);
      return inner ? { scale: cScale(inner.scale, -1), factors: inner.factors } : null;
    }
    if (op.op === '+' && op.args.length === 1) {
      return extractProductFactors(op.args[0], params);
    }
    if (op.op === '*' && op.args.length === 2) {
      const l = extractProductFactors(op.args[0], params);
      const r = extractProductFactors(op.args[1], params);
      if (!l || !r) return null;
      return { scale: cMul(l.scale, r.scale), factors: [...l.factors, ...r.factors] };
    }
    if (op.op === '/' && op.args.length === 2 && !hasSymbolN(op.args[1])) {
      const l = extractProductFactors(op.args[0], params);
      const denom = evalComplexConst(op.args[1], params);
      if (!l || !denom) return null;
      const inv = cDiv({ re: 1, im: 0 }, denom);
      if (!Number.isFinite(inv.re) || !Number.isFinite(inv.im)) return null;
      return { scale: cMul(l.scale, inv), factors: l.factors };
    }
  }
  return { scale: { re: 1, im: 0 }, factors: [n] };
}

function wrapDiracMod(posRad: number): number {
  const twoPi = 2 * Math.PI;
  let w = ((posRad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (Math.abs(w + Math.PI) < 1e-9) w = Math.PI;
  return w;
}

function asFnCall(node: MathNode): { name: string; arg: MathNode } | null {
  const n = unwrapParens(node);
  if (n.type !== 'FunctionNode') return null;
  const fnNode = n as unknown as { fn: MathNode; args: MathNode[] };
  if (fnNode.args.length !== 1 || fnNode.fn.type !== 'SymbolNode') return null;
  return { name: (fnNode.fn as unknown as { name: string }).name, arg: fnNode.args[0] };
}

function parseComplexShiftFactor(
  node: MathNode,
  params: Record<string, number>
): { amp: ComplexVal; omegaShift: number } | null {
  const call = asFnCall(node);
  if (call && call.name === 'exp') {
    const arg = unwrapParens(call.arg);
    // Look for exp(j * w0 * n + c)
    if (arg.type === 'OperatorNode') {
      const op = arg as unknown as { op: string; args: MathNode[] };
      if (op.op === '*' && op.args.length === 2) {
        const lHas = hasSymbolN(op.args[0]);
        const rHas = hasSymbolN(op.args[1]);
        if (!lHas && rHas) {
          const coeff = evalComplexConst(op.args[0], params);
          const aff = extractRealAffineN(op.args[1], params);
          if (coeff && aff && Math.abs(coeff.re) < 1e-10) {
            const w0 = coeff.im * aff.a;
            const phi = coeff.im * aff.b;
            return { amp: cExpJ(phi), omegaShift: w0 };
          }
        }
        if (lHas && !rHas) {
          const aff = extractRealAffineN(op.args[0], params);
          const coeff = evalComplexConst(op.args[1], params);
          if (coeff && aff && Math.abs(coeff.re) < 1e-10) {
            const w0 = coeff.im * aff.a;
            const phi = coeff.im * aff.b;
            return { amp: cExpJ(phi), omegaShift: w0 };
          }
        }
      }
    }
  }
  return null;
}

function matchExponentialPowFactor(
  node: MathNode,
  params: Record<string, number>
): { base: number; affA: number; affB: number } | null {
  const n = unwrapParens(node);
  // 1. a^(n + b)
  if (n.type === 'OperatorNode') {
    const op = n as unknown as { op: string; args: MathNode[] };
    if (op.op === '^' && op.args.length === 2 && !hasSymbolN(op.args[0])) {
      const base = evalRealConst(op.args[0], params);
      const aff = extractRealAffineN(op.args[1], params);
      if (base !== null && aff && Math.abs(aff.a) > 1e-9) {
        return { base, affA: aff.a, affB: aff.b };
      }
    }
  }
  // 2. exp(-alpha * n + b) = (e^-alpha)^n * e^b
  const call = asFnCall(n);
  if (call && call.name === 'exp') {
    const aff = extractRealAffineN(call.arg, params);
    if (aff && Math.abs(aff.a) > 1e-9) {
      return { base: Math.exp(aff.a), affA: 1, affB: aff.b / aff.a };
    }
  }
  return null;
}

function shiftTermInFreq(term: DtftTerm, omegaShift: number): DtftTerm {
  return {
    evaluateAtRad: (w) => term.evaluateAtRad(w - omegaShift),
    periodicDiracGenerators: term.periodicDiracGenerators.map((g) => ({
      ...g,
      omega0: wrapDiracMod(g.omega0 + omegaShift),
    })),
    discontinuityBaseRad: term.discontinuityBaseRad.map((d) => wrapDiracMod(d + omegaShift)),
    divergesOnUnitCircle: term.divergesOnUnitCircle,
    latexRad: term.latexRad,
    latexCycles: term.latexCycles,
  };
}

function wrapTopLevelPlusMinus(expr: string): string {
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '{' || ch === '(') depth++;
    else if (ch === '}' || ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
      return `\\left(${expr}\\right)`;
    }
  }
  return expr;
}

function prependScaleLatex(scale: ComplexVal, expr: string): string {
  if (!expr) return expr;
  const isReal = Math.abs(scale.im) < 1e-6;
  if (isReal) {
    if (Math.abs(scale.re - 1) < 1e-6) return expr;
    if (Math.abs(scale.re + 1) < 1e-6) {
      return expr === '1' ? '-1' : `-${wrapTopLevelPlusMinus(expr)}`;
    }
    const s = fmtNum(scale.re);
    return expr === '1' ? s : `${s}\\,${wrapTopLevelPlusMinus(expr)}`;
  }
  const isPureImag = Math.abs(scale.re) < 1e-6;
  let cStr: string;
  if (isPureImag) {
    if (Math.abs(scale.im - 1) < 1e-6) cStr = 'j';
    else if (Math.abs(scale.im + 1) < 1e-6) cStr = '-j';
    else cStr = `${fmtNum(scale.im)}j`;
  } else {
    const sign = scale.im >= 0 ? '+' : '-';
    cStr = `(${fmtNum(scale.re)} ${sign} ${fmtNum(Math.abs(scale.im))}j)`;
  }
  return expr === '1' ? cStr : `${cStr}\\,${wrapTopLevelPlusMinus(expr)}`;
}

function formatDelayRad(nStart: number): string {
  if (nStart === 0) return '1';
  if (nStart === 1) return String.raw`e^{-j\hat{\omega}}`;
  if (nStart === -1) return String.raw`e^{j\hat{\omega}}`;
  return nStart > 0
    ? String.raw`e^{-j ${fmtNum(nStart)}\hat{\omega}}`
    : String.raw`e^{j ${fmtNum(-nStart)}\hat{\omega}}`;
}

function formatDelayCycles(nStart: number): string {
  if (nStart === 0) return '1';
  if (nStart === 1) return String.raw`e^{-j 2\pi f}`;
  if (nStart === -1) return String.raw`e^{j 2\pi f}`;
  return nStart > 0
    ? String.raw`e^{-j 2\pi ${fmtNum(nStart)} f}`
    : String.raw`e^{j 2\pi ${fmtNum(-nStart)} f}`;
}

function scaleTerm(term: DtftTerm, scale: ComplexVal): DtftTerm {
  return {
    evaluateAtRad: (w) => cMul(scale, term.evaluateAtRad(w)),
    periodicDiracGenerators: term.periodicDiracGenerators.map((g) => {
      const m = cMul(scale, { re: g.re, im: g.im });
      return { omega0: g.omega0, re: m.re, im: m.im };
    }),
    discontinuityBaseRad: term.discontinuityBaseRad,
    divergesOnUnitCircle: term.divergesOnUnitCircle,
    latexRad: prependScaleLatex(scale, term.latexRad),
    latexCycles: prependScaleLatex(scale, term.latexCycles),
  };
}

function combineTerms(terms: DtftTerm[]): DtftTerm {
  const diracs: Array<{ omega0: number; re: number; im: number }> = [];
  const discs: number[] = [];
  let diverges = false;

  for (const t of terms) {
    if (t.divergesOnUnitCircle) diverges = true;
    for (const d of t.periodicDiracGenerators) {
      const existing = diracs.find((g) => Math.abs(wrapDiracMod(g.omega0 - d.omega0)) < 1e-6);
      if (existing) {
        existing.re += d.re;
        existing.im += d.im;
      } else {
        diracs.push({ ...d });
      }
    }
    for (const edge of t.discontinuityBaseRad) {
      if (!discs.some((e) => Math.abs(wrapDiracMod(e - edge)) < 1e-6)) discs.push(edge);
    }
  }

  const nonZeroDiracs = diracs.filter((d) => Math.hypot(d.re, d.im) > 1e-7);

  return {
    evaluateAtRad: (w) => {
      let acc = C_ZERO;
      for (const t of terms) {
        const v = t.evaluateAtRad(w);
        if (!Number.isFinite(v.re) || !Number.isFinite(v.im)) return { re: NaN, im: NaN };
        acc = cAdd(acc, v);
      }
      return acc;
    },
    periodicDiracGenerators: nonZeroDiracs,
    discontinuityBaseRad: discs,
    divergesOnUnitCircle: diverges,
    latexRad: terms
      .map((t) => t.latexRad)
      .join(' + ')
      .replace(/ \+ -/g, ' - '),
    latexCycles: terms
      .map((t) => t.latexCycles)
      .join(' + ')
      .replace(/ \+ -/g, ' - '),
  };
}

function matchProductTerm(node: MathNode, params: Record<string, number>): DtftTerm | null {
  const prod = extractProductFactors(node, params);
  if (!prod) return null;
  const { scale, factors } = prod;

  // Constant c * 1 -> 2pi * c * sum delta(w - 2pi k)
  if (factors.length === 0) {
    const diracAmp = cScale(scale, 2 * Math.PI);
    return {
      evaluateAtRad: () => C_ZERO,
      periodicDiracGenerators: [{ omega0: 0, re: diracAmp.re, im: diracAmp.im }],
      discontinuityBaseRad: [],
      latexRad: String.raw`2\pi \sum_{k} \delta(\hat{\omega} - 2\pi k)`,
      latexCycles: String.raw`\sum_{k} \delta(f - k)`,
    };
  }

  // Peel off complex exponential frequency-shift factor exp(j*w0*n)
  for (let i = 0; i < factors.length; i++) {
    const expShift = parseComplexShiftFactor(factors[i], params);
    if (expShift && factors.length > 1) {
      const remaining = factors.filter((_, idx) => idx !== i);
      const subNode = remaining.reduce((acc, f) => ({
        type: 'OperatorNode',
        op: '*',
        fn: 'multiply',
        args: [acc, f],
      }) as unknown as MathNode);
      const subTerm = matchProductTerm(subNode, params);
      if (subTerm) {
        return scaleTerm(shiftTermInFreq(subTerm, expShift.omegaShift), cMul(scale, expShift.amp));
      }
    }
  }

  // Peel off trig modulation cos(w0*n + phi) or sin(w0*n + phi) multiplying another factor
  if (factors.length >= 2) {
    for (let i = 0; i < factors.length; i++) {
      const call = asFnCall(factors[i]);
      if (call && (call.name === 'cos' || call.name === 'sin')) {
        const aff = extractRealAffineN(call.arg, params);
        if (aff && Math.abs(aff.a) > 1e-9) {
          const remaining = factors.filter((_, idx) => idx !== i);
          const subNode = remaining.reduce((acc, f) => ({
            type: 'OperatorNode',
            op: '*',
            fn: 'multiply',
            args: [acc, f],
          }) as unknown as MathNode);
          const subTerm = matchProductTerm(subNode, params);
          if (subTerm) {
            const w0 = aff.a;
            const phi = aff.b;
            if (call.name === 'cos') {
              const tPos = scaleTerm(shiftTermInFreq(subTerm, w0), cScale(cExpJ(phi), 0.5));
              const tNeg = scaleTerm(shiftTermInFreq(subTerm, -w0), cScale(cExpJ(-phi), 0.5));
              return scaleTerm(combineTerms([tPos, tNeg]), scale);
            } else {
              const tPos = scaleTerm(shiftTermInFreq(subTerm, w0), cMul({ re: 0, im: -0.5 }, cExpJ(phi)));
              const tNeg = scaleTerm(shiftTermInFreq(subTerm, -w0), cMul({ re: 0, im: 0.5 }, cExpJ(-phi)));
              return scaleTerm(combineTerms([tPos, tNeg]), scale);
            }
          }
        }
      }
    }
  }

  // Single factor cases
  if (factors.length === 1) {
    const fNode = factors[0];

    // Standalone exp(j*w0*n)
    const expShift = parseComplexShiftFactor(fNode, params);
    if (expShift) {
      const w0Mod = wrapDiracMod(expShift.omegaShift);
      const amp = cScale(cMul(scale, expShift.amp), 2 * Math.PI);
      return {
        evaluateAtRad: () => C_ZERO,
        periodicDiracGenerators: [{ omega0: w0Mod, re: amp.re, im: amp.im }],
        discontinuityBaseRad: [],
        latexRad: String.raw`2\pi \sum_{k} \delta(\hat{\omega} - ${fmtNum(w0Mod)} - 2\pi k)`,
        latexCycles: String.raw`\sum_{k} \delta(f - ${fmtNum(w0Mod / (2 * Math.PI))} - k)`,
      };
    }

    const call = asFnCall(fNode);
    if (call) {
      const aff = extractRealAffineN(call.arg, params);

      // 1. delta(n - n0) or delta(a*n + b)
      if (call.name === 'delta' && aff && Math.abs(aff.a) > 1e-9) {
        const root = -aff.b / aff.a;
        if (Math.abs(root - Math.round(root)) < 1e-7) {
          const n0 = Math.round(root);
          return scaleTerm(
            {
              evaluateAtRad: (w) => cExpJ(-w * n0),
              periodicDiracGenerators: [],
              discontinuityBaseRad: [],
              latexRad: formatDelayRad(n0),
              latexCycles: formatDelayCycles(n0),
            },
            scale
          );
        } else {
          // Impulse falls off integer grid -> zero everywhere in DT!
          return {
            evaluateAtRad: () => C_ZERO,
            periodicDiracGenerators: [],
            discontinuityBaseRad: [],
            latexRad: '0',
            latexCycles: '0',
          };
        }
      }

      // 2. Unit step u(n - n0) (causality + flipped u(-n - n0))
      if (call.name === 'u' && aff && Math.abs(aff.a) > 1e-9) {
        const dir = aff.a > 0 ? 1 : -1;
        const shift = -aff.b / aff.a;
        const nStart = dir > 0 ? Math.ceil(shift - 1e-9) : Math.floor(shift + 1e-9);
        const phaseScale = { re: Math.PI, im: 0 };
        const numRad = formatDelayRad(nStart);
        const numCycles = formatDelayCycles(nStart);
        return scaleTerm(
          {
            evaluateAtRad: (w) => {
              const half = w / 2;
              if (Math.abs(Math.sin(half)) < 1e-8) return { re: NaN, im: NaN };
              // dir > 0: sum_{n >= nStart} e^{-jwn} = e^{-jw*nStart} / (1 - e^{-jw})
              // dir < 0: sum_{n <= nStart} e^{-jwn} = e^{-jw*nStart} / (1 - e^{+jw})
              const denom = dir > 0 ? cSub({ re: 1, im: 0 }, cExpJ(-w)) : cSub({ re: 1, im: 0 }, cExpJ(w));
              return cDiv(cExpJ(-w * nStart), denom);
            },
            periodicDiracGenerators: [{ omega0: 0, re: phaseScale.re, im: phaseScale.im }],
            discontinuityBaseRad: [0],
            latexRad:
              dir > 0
                ? String.raw`\frac{${numRad}}{1 - e^{-j\hat{\omega}}} + \pi\sum_{k}\delta(\hat{\omega} - 2\pi k)`
                : String.raw`\frac{${numRad}}{1 - e^{j\hat{\omega}}} + \pi\sum_{k}\delta(\hat{\omega} - 2\pi k)`,
            latexCycles:
              dir > 0
                ? String.raw`\frac{${numCycles}}{1 - e^{-j2\pi f}} + \tfrac{1}{2}\sum_{k}\delta(f - k)`
                : String.raw`\frac{${numCycles}}{1 - e^{j2\pi f}} + \tfrac{1}{2}\sum_{k}\delta(f - k)`,
          },
          scale
        );
      }

      // 3. Discrete sinc: sinc(B * n + b) -> periodic brick wall
      if (call.name === 'sinc' && aff && Math.abs(aff.a) > 1e-9) {
        const B = Math.abs(aff.a);
        const shift = aff.b / aff.a; // sinc(B*(n - n0)) => shift = -n0
        const n0 = -shift;
        if (B <= 1 + 1e-9) {
          const cutoff = Math.min(Math.PI, Math.PI * B);
          const height = 1 / B;
          const totalHeightScale = cScale(scale, height);
          const delayRad = Math.abs(n0) < 1e-9 ? '' : formatDelayRad(n0);
          const delayCyc = Math.abs(n0) < 1e-9 ? '' : formatDelayCycles(n0);
          return scaleTerm(
            {
              evaluateAtRad: (w) => {
                const wMod = wrapDiracMod(w);
                const wm = Math.abs(wMod);
                if (Math.abs(wm - cutoff) < 1e-6) {
                  return cScale(cExpJ(wMod * shift), 0.5);
                }
                if (wm < cutoff) {
                  return cExpJ(wMod * shift);
                }
                return C_ZERO;
              },
              periodicDiracGenerators: [],
              discontinuityBaseRad: [-cutoff, cutoff],
              latexRad: String.raw`${delayRad}\sum_{k}\operatorname{rect}\!\left(\frac{\hat{\omega} - 2\pi k}{${fmtNum(2 * B)}\pi}\right)`,
              latexCycles: String.raw`${delayCyc}\sum_{k}\operatorname{rect}\!\left(\frac{f - k}{${fmtNum(B)}}\right)`,
            },
            totalHeightScale
          );
        }
      }

      // 4. Discrete rect((n - n0) / W) -> exact finite sum over integer points inside [-0.5, 0.5]
      if (call.name === 'rect' && aff && Math.abs(aff.a) > 1e-9) {
        const indices: Array<{ n: number; w: number }> = [];
        const lo = Math.floor((-0.5 - aff.b) / aff.a) - 2;
        const hi = Math.ceil((0.5 - aff.b) / aff.a) + 2;
        const minBound = Math.min(lo, hi);
        const maxBound = Math.max(lo, hi);
        if (maxBound - minBound <= 2000) {
          for (let k = minBound; k <= maxBound; k++) {
            const x = Math.abs(aff.a * k + aff.b);
            if (x < 0.5 - 1e-9) indices.push({ n: k, w: 1 });
            else if (x <= 0.5 + 1e-9) indices.push({ n: k, w: 0.5 });
          }
          return scaleTerm(
            {
              evaluateAtRad: (w) => {
                let re = 0;
                let im = 0;
                for (const item of indices) {
                  const th = -w * item.n;
                  re += item.w * Math.cos(th);
                  im += item.w * Math.sin(th);
                }
                return { re, im };
              },
              periodicDiracGenerators: [],
              discontinuityBaseRad: [],
              latexRad: String.raw`\sum_{|n/W|\le 1/2} x[n]\,e^{-j\hat{\omega} n}`,
              latexCycles: String.raw`\sum_{|n/W|\le 1/2} x[n]\,e^{-j 2\pi f n}`,
            },
            scale
          );
        }
      }

      // 5. cos(w0*n + phi) & sin(w0*n + phi) -> periodic Dirac impulses
      if ((call.name === 'cos' || call.name === 'sin') && aff) {
        const w0 = aff.a;
        const phi = aff.b;
        const wPos = wrapDiracMod(w0);
        const wNeg = wrapDiracMod(-w0);
        const cPos =
          call.name === 'cos'
            ? cScale(cExpJ(phi), Math.PI)
            : cMul({ re: 0, im: -Math.PI }, cExpJ(phi));
        const cNeg =
          call.name === 'cos'
            ? cScale(cExpJ(-phi), Math.PI)
            : cMul({ re: 0, im: Math.PI }, cExpJ(-phi));

        const combined = combineTerms([
          {
            evaluateAtRad: () => C_ZERO,
            periodicDiracGenerators: [
              { omega0: wPos, re: cPos.re, im: cPos.im },
              { omega0: wNeg, re: cNeg.re, im: cNeg.im },
            ],
            discontinuityBaseRad: [],
            latexRad: '',
            latexCycles: '',
          },
        ]);
        return scaleTerm(
          {
            ...combined,
            latexRad: `${call.name === 'sin' ? '\\frac{1}{j}' : ''}\\pi\\sum_k\\left[\\delta(\\hat{\\omega} - ${fmtNum(w0)} - 2\\pi k) ${call.name === 'cos' ? '+' : '-'} \\delta(\\hat{\\omega} + ${fmtNum(w0)} - 2\\pi k)\\right]`,
            latexCycles: String.raw`\tfrac{1}{2}\sum_k\left[\delta(f - ${fmtNum(w0 / (2 * Math.PI))} - k) ${call.name === 'cos' ? '+' : '-'} \delta(f + ${fmtNum(w0 / (2 * Math.PI))} - k)\right]`,
          },
          scale
        );
      }
    }

    // 6. Two-sided exponential: a^abs(n) or exp(-alpha * abs(n))
    if (fNode.type === 'OperatorNode') {
      const op = fNode as unknown as { op: string; args: MathNode[] };
      if (op.op === '^' && op.args.length === 2 && !hasSymbolN(op.args[0])) {
        const base = evalRealConst(op.args[0], params);
        const absCall = asFnCall(op.args[1]);
        if (base !== null && absCall && absCall.name === 'abs') {
          const aff = extractRealAffineN(absCall.arg, params);
          if (aff && Math.abs(aff.a - 1) < 1e-9 && Math.abs(aff.b - Math.round(aff.b)) < 1e-9) {
            const n0 = -Math.round(aff.b);
            if (Math.abs(base) >= 1) {
              return {
                evaluateAtRad: () => ({ re: NaN, im: NaN }),
                periodicDiracGenerators: [],
                discontinuityBaseRad: [],
                divergesOnUnitCircle: true,
                latexRad: String.raw`\text{Diverges on unit circle } (|a| \ge 1)`,
                latexCycles: String.raw`\text{Diverges on unit circle } (|a| \ge 1)`,
              };
            }
            const bStr = fmtNum(base);
            return scaleTerm(
              {
                evaluateAtRad: (w) => {
                  const num = 1 - base * base;
                  const den = 1 - 2 * base * Math.cos(w) + base * base;
                  return cScale(cExpJ(-w * n0), num / den);
                },
                periodicDiracGenerators: [],
                discontinuityBaseRad: [],
                latexRad: String.raw`\frac{1 - (${bStr})^2}{1 - 2(${bStr})\cos\hat{\omega} + (${bStr})^2}`,
                latexCycles: String.raw`\frac{1 - (${bStr})^2}{1 - 2(${bStr})\cos(2\pi f) + (${bStr})^2}`,
              },
              scale
            );
          }
        }
      }
    }

    const expSingle = matchExponentialPowFactor(fNode, params);
    if (expSingle) {
      return {
        evaluateAtRad: () => ({ re: NaN, im: NaN }),
        periodicDiracGenerators: [],
        discontinuityBaseRad: [],
        divergesOnUnitCircle: true,
        latexRad: String.raw`\text{Two-sided } a^n \text{ diverges on } |z| = 1`,
        latexCycles: String.raw`\text{Two-sided } a^n \text{ diverges on } |z| = 1`,
      };
    }
  }

  // Two-factor exponential * unit step: a^n * u(n - n0) or exp(-alpha*n)*u(n - n0)
  if (factors.length === 2) {
    for (let stepIdx = 0; stepIdx < 2; stepIdx++) {
      const otherIdx = 1 - stepIdx;
      const stepCall = asFnCall(factors[stepIdx]);
      if (stepCall && stepCall.name === 'u') {
        const uAff = extractRealAffineN(stepCall.arg, params);
        const pow = matchExponentialPowFactor(factors[otherIdx], params);
        if (uAff && pow && Math.abs(uAff.a) > 1e-9) {
          const dir = uAff.a > 0 ? 1 : -1;
          const baseEff = Math.pow(pow.base, pow.affA);
          const extraFactor = Math.pow(pow.base, pow.affB);
          if (!Number.isFinite(baseEff) || !Number.isFinite(extraFactor)) return null;
          const shiftPoint = -uAff.b / uAff.a;
          const nStart = dir > 0 ? Math.ceil(shiftPoint - 1e-9) : Math.floor(shiftPoint + 1e-9);
          // For right-sided: converges iff |baseEff| < 1
          // For left-sided: sum_{n <= nStart} baseEff^n e^{-jwn} converges iff |baseEff| > 1
          const converges = dir > 0 ? Math.abs(baseEff) < 1 - 1e-9 : Math.abs(baseEff) > 1 + 1e-9;
          if (!converges) {
            return {
              evaluateAtRad: () => ({ re: NaN, im: NaN }),
              periodicDiracGenerators: [],
              discontinuityBaseRad: [],
              divergesOnUnitCircle: true,
              latexRad: String.raw`\text{DTFT does not converge on } |z| = 1\; (|a| \ge 1)`,
              latexCycles: String.raw`\text{DTFT does not converge on } |z| = 1\; (|a| \ge 1)`,
            };
          }
          const aStart = Math.pow(baseEff, nStart) * extraFactor;
          const totalScale = cScale(scale, aStart);
          const bStr = fmtNum(baseEff);
          const invStr = fmtNum(1 / baseEff);
          const numRad = formatDelayRad(nStart);
          const numCyc = formatDelayCycles(nStart);
          return scaleTerm(
            {
              evaluateAtRad: (w) => {
                if (dir > 0) {
                  // e^{-j w nStart} / (1 - baseEff * e^{-jw})
                  const denom = cSub({ re: 1, im: 0 }, cScale(cExpJ(-w), baseEff));
                  return cDiv(cExpJ(-w * nStart), denom);
                } else {
                  const inv = 1 / baseEff;
                  const denom = cSub({ re: 1, im: 0 }, cScale(cExpJ(w), inv));
                  return cDiv(cExpJ(-w * nStart), denom);
                }
              },
              periodicDiracGenerators: [],
              discontinuityBaseRad: [],
              latexRad:
                dir > 0
                  ? String.raw`\frac{${numRad}}{1 - (${bStr})e^{-j\hat{\omega}}}`
                  : String.raw`\frac{${numRad}}{1 - (${invStr})e^{j\hat{\omega}}}`,
              latexCycles:
                dir > 0
                  ? String.raw`\frac{${numCyc}}{1 - (${bStr})e^{-j2\pi f}}`
                  : String.raw`\frac{${numCyc}}{1 - (${invStr})e^{j2\pi f}}`,
            },
            totalScale
          );
        }
      }
    }
  }

  return null;
}

/** Match signed difference of two unit steps: c1*u(n - a) - c2*u(n - b) with same amplitude => finite boxcar */
function matchBoxcarPair(
  addSubTerms: Array<{ sign: 1 | -1; node: MathNode }>,
  params: Record<string, number>
): { start: number; len: number; scale: ComplexVal; remaining: Array<{ sign: 1 | -1; node: MathNode }> } | null {
  if (addSubTerms.length < 2) return null;
  const parsed: Array<{
    idx: number;
    sign: 1 | -1;
    scale: ComplexVal;
    n0: number;
    dir: 1 | -1;
  }> = [];

  for (let i = 0; i < addSubTerms.length; i++) {
    const prod = extractProductFactors(addSubTerms[i].node, params);
    if (!prod || prod.factors.length !== 1) continue;
    const call = asFnCall(prod.factors[0]);
    if (!call || call.name !== 'u') continue;
    const aff = extractRealAffineN(call.arg, params);
    if (!aff || Math.abs(aff.a) < 1e-9) continue;
    const dir = aff.a > 0 ? 1 : -1;
    const nStart = dir > 0 ? Math.ceil(-aff.b / aff.a - 1e-9) : Math.floor(-aff.b / aff.a + 1e-9);
    parsed.push({
      idx: i,
      sign: addSubTerms[i].sign,
      scale: cScale(prod.scale, addSubTerms[i].sign),
      n0: nStart,
      dir,
    });
  }

  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const a = parsed[i];
      const b = parsed[j];
      if (a.dir !== 1 || b.dir !== 1) continue;
      if (
        Math.abs(a.scale.re + b.scale.re) < 1e-7 &&
        Math.abs(a.scale.im + b.scale.im) < 1e-7 &&
        a.n0 !== b.n0
      ) {
        const lo = a.n0 < b.n0 ? a : b;
        const hi = a.n0 < b.n0 ? b : a;
        const len = hi.n0 - lo.n0;
        const remaining = addSubTerms.filter((_, idx) => idx !== a.idx && idx !== b.idx);
        return { start: lo.n0, len, scale: lo.scale, remaining };
      }
    }
  }
  return null;
}

export function matchAnalyticDtft(
  expression: string,
  params: Record<string, number>
): AnalyticDtftMatch | null {
  try {
    const ast = parseSafeAst(expression);
    const termsRaw = splitTopLevelAddSub(ast);
    const matchedTerms: DtftTerm[] = [];

    // Collapse boxcar step pairs u(n - n1) - u(n - n2) cleanly to Dirichlet kernel!
    let remainingRaw = [...termsRaw];
    while (true) {
      const box = matchBoxcarPair(remainingRaw, params);
      if (!box) break;
      const { start, len, scale, remaining } = box;
      remainingRaw = remaining;
      const boxTerm = scaleTerm(
        {
          evaluateAtRad: (w) => {
            // sum_{n=start}^{start+len-1} e^{-jwn}
            const halfSin = Math.sin(w / 2);
            if (Math.abs(halfSin) < 1e-8) {
              // At w = 2pi * k: each term is e^{-j 2pi k n} = 1 -> exact value len!
              return { re: len, im: 0 };
            }
            const mag = Math.sin((w * len) / 2) / halfSin;
            const center = start + (len - 1) / 2;
            return cScale(cExpJ(-w * center), mag);
          },
          periodicDiracGenerators: [],
          discontinuityBaseRad: [],
          latexRad: String.raw`\frac{\sin(\hat{\omega}\cdot ${len}/2)}{\sin(\hat{\omega}/2)}\,e^{-j\hat{\omega}\cdot ${fmtNum(start + (len - 1) / 2)}}`,
          latexCycles: String.raw`\frac{\sin(\pi ${len} f)}{\sin(\pi f)}\,e^{-j2\pi ${fmtNum(start + (len - 1) / 2)} f}`,
        },
        scale
      );
      matchedTerms.push(boxTerm);
    }

    for (const item of remainingRaw) {
      const term = matchProductTerm(item.node, params);
      if (!term) return null;
      matchedTerms.push(item.sign === 1 ? term : scaleTerm(term, { re: -1, im: 0 }));
    }

    if (matchedTerms.length === 0) return null;
    const combined = combineTerms(matchedTerms);
    return {
      label: combined.latexRad,
      latexRad: combined.latexRad,
      latexCycles: combined.latexCycles,
      divergesOnUnitCircle: combined.divergesOnUnitCircle,
      hasSpectralImpulses: combined.periodicDiracGenerators.length > 0,
      periodicDiracGenerators: combined.periodicDiracGenerators,
      discontinuityBaseRad: combined.discontinuityBaseRad,
      evaluateAtRad: combined.evaluateAtRad,
    };
  } catch {
    return null;
  }
}

function computePhaseAndBreaks(re: number[], im: number[]): { phase: number[]; breaks: number[] } {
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

void splitTopLevelMulDiv;

export function evaluateDtft(config: DtftConfig): DtftResult {
  const paramMap: Record<string, number> = {};
  for (const p of config.params) {
    paramMap[p.name] = p.value;
  }

  const { compiled, error } = compileSignalExpression(config.expression, 'dt', paramMap);
  if (error || !compiled) {
    return {
      config,
      nValues: [],
      xRe: [],
      xIm: [],
      xIsComplex: false,
      freqValues: [],
      omegaValues: [],
      numRe: [],
      numIm: [],
      numMag: [],
      numPhase: [],
      numPhaseBreakIndices: [],
      dftFreqValues: [],
      dftMag: [],
      dftRe: [],
      dftIm: [],
      activeTimeEnergy: 0,
      parsevalPeriodEnergy: 0,
      dcValue: { re: 0, im: 0, mag: 0 },
      peakMag: 0,
      peakFreqDisplay: 0,
      isTruncatedWarning: false,
      warnings: [],
      cappedSampleCount: false,
      error,
    };
  }

  const warnings = [...compiled.warnings];
  const nStart = Math.round(Math.min(config.nMin, config.nMax));
  const nEnd = Math.round(Math.max(config.nMin, config.nMax));
  const wStart = Math.min(config.omegaMin, config.omegaMax);
  const wEnd = Math.max(config.omegaMin, config.omegaMax);

  if (
    !Number.isFinite(nStart) ||
    !Number.isFinite(nEnd) ||
    !Number.isFinite(wStart) ||
    !Number.isFinite(wEnd) ||
    wEnd <= wStart
  ) {
    return {
      config,
      nValues: [],
      xRe: [],
      xIm: [],
      xIsComplex: false,
      freqValues: [],
      omegaValues: [],
      numRe: [],
      numIm: [],
      numMag: [],
      numPhase: [],
      numPhaseBreakIndices: [],
      dftFreqValues: [],
      dftMag: [],
      dftRe: [],
      dftIm: [],
      activeTimeEnergy: 0,
      parsevalPeriodEnergy: 0,
      dcValue: { re: 0, im: 0, mag: 0 },
      peakMag: 0,
      peakFreqDisplay: 0,
      isTruncatedWarning: false,
      warnings: [...warnings, 'Frequency range must satisfy ω_max > ω_min.'],
      cappedSampleCount: false,
    };
  }

  let count = nEnd - nStart + 1;
  let cappedSampleCount = false;
  if (count > MAX_SAMPLES) {
    count = MAX_SAMPLES;
    cappedSampleCount = true;
    warnings.push(
      `Discrete index range capped at ${MAX_SAMPLES.toLocaleString()} samples to keep the browser responsive.`
    );
  }

  const nValues = new Array<number>(count);
  const xRe = new Array<number>(count);
  const xIm = new Array<number>(count);
  let xIsComplex = false;
  let activeTimeEnergy = 0;

  for (let i = 0; i < count; i++) {
    const n = nStart + i;
    nValues[i] = n;
    const v = compiled.evaluateAt(n, paramMap);
    const r = Number.isFinite(v.re) ? v.re : 0;
    const im = Number.isFinite(v.im) ? v.im : 0;
    xRe[i] = r;
    xIm[i] = im;
    if (Math.abs(im) > 1e-10) xIsComplex = true;
    activeTimeEnergy += r * r + im * im;
  }

  const nFreq = Math.max(161, Math.min(1201, Math.floor(config.numFreqPoints ?? 601)));
  const dW = (wEnd - wStart) / (nFreq - 1);
  const omegaValues = new Array<number>(nFreq);
  const freqValues = new Array<number>(nFreq);
  const unitDivisor = config.freqUnit === 'cycles' ? 2 * Math.PI : 1;

  for (let k = 0; k < nFreq; k++) {
    const w = k === nFreq - 1 ? wEnd : wStart + k * dW;
    omegaValues[k] = w;
    freqValues[k] = w / unitDivisor;
  }

  const numReArr = new Array<number>(nFreq).fill(0);
  const numImArr = new Array<number>(nFreq).fill(0);

  for (let i = 0; i < count; i++) {
    const xr = xRe[i];
    const xi = xIm[i];
    if (Math.abs(xr) + Math.abs(xi) < 1e-18) continue;
    const n = nValues[i];
    const dc = Math.cos(-dW * n);
    const ds = Math.sin(-dW * n);
    let c = 1;
    let s = 0;
    for (let k = 0; k < nFreq; k++) {
      if ((k & 63) === 0) {
        const th = -omegaValues[k] * n;
        c = Math.cos(th);
        s = Math.sin(th);
      }
      numReArr[k] += xr * c - xi * s;
      numImArr[k] += xr * s + xi * c;
      const nextC = c * dc - s * ds;
      const nextS = s * dc + c * ds;
      c = nextC;
      s = nextS;
    }
  }

  const numMag = new Array<number>(nFreq);
  let peakMag = 0;
  let peakFreqDisplay = freqValues[0];
  for (let k = 0; k < nFreq; k++) {
    const m = Math.hypot(numReArr[k], numImArr[k]);
    numMag[k] = m;
    if (m > peakMag) {
      peakMag = m;
      peakFreqDisplay = freqValues[k];
    }
  }

  // DC value X(e^{j0}) = sum x[n]
  let dcRe = 0;
  let dcIm = 0;
  for (let i = 0; i < count; i++) {
    dcRe += xRe[i];
    dcIm += xIm[i];
  }
  const dcValue = { re: dcRe, im: dcIm, mag: Math.hypot(dcRe, dcIm) };

  // Accurate Parseval integral over one exact 2pi period [-pi, pi]
  const nParseval = 512;
  const twoPi = 2 * Math.PI;
  const dwParseval = twoPi / nParseval;
  let parsevalSum = 0;
  for (let m = 0; m < nParseval; m++) {
    const w = -Math.PI + m * dwParseval;
    let sr = 0;
    let si = 0;
    for (let i = 0; i < count; i++) {
      const th = -w * nValues[i];
      const c = Math.cos(th);
      const s = Math.sin(th);
      sr += xRe[i] * c - xIm[i] * s;
      si += xRe[i] * s + xIm[i] * c;
    }
    parsevalSum += sr * sr + si * si;
  }
  const parsevalPeriodEnergy = parsevalSum / nParseval;

  const { phase: numPhase, breaks: numPhaseBreakIndices } = computePhaseAndBreaks(numReArr, numImArr);

  // N-point DFT bins overlaid on visible [wStart, wEnd] at multiples of 2*pi/count
  const dftFreqValues: number[] = [];
  const dftRe: number[] = [];
  const dftIm: number[] = [];
  const dftMag: number[] = [];
  const dftBinSpacing = twoPi / Math.max(1, count);
  const kMinDft = Math.ceil((wStart - 1e-9) / dftBinSpacing);
  const kMaxDft = Math.floor((wEnd + 1e-9) / dftBinSpacing);
  for (let k = kMinDft; k <= kMaxDft && dftFreqValues.length < 400; k++) {
    const w = k * dftBinSpacing;
    let sr = 0;
    let si = 0;
    for (let i = 0; i < count; i++) {
      const th = -w * nValues[i];
      const c = Math.cos(th);
      const s = Math.sin(th);
      sr += xRe[i] * c - xIm[i] * s;
      si += xRe[i] * s + xIm[i] * c;
    }
    dftFreqValues.push(w / unitDivisor);
    dftRe.push(sr);
    dftIm.push(si);
    dftMag.push(Math.hypot(sr, si));
  }

  // Truncation boundary diagnostic: non-zero samples at ends of [nMin, nMax]
  const leftEdge = Math.hypot(xRe[0] ?? 0, xIm[0] ?? 0);
  const rightEdge = Math.hypot(xRe[count - 1] ?? 0, xIm[count - 1] ?? 0);
  const isTruncatedWarning = Math.max(leftEdge, rightEdge) > 1e-3;
  if (isTruncatedWarning) {
    warnings.push(
      `x[n] is non-zero at the [n_min, n_max] = [${nStart}, ${nEnd}] boundary, so the finite sum shows truncation/Gibbs effects compared to the infinite-horizon DTFT.`
    );
  }

  // Analytic DTFT match
  let analytic: AnalyticDtftEvaluated | undefined;
  const matched = matchAnalyticDtft(config.expression, paramMap);
  if (matched) {
    if (matched.divergesOnUnitCircle) {
      warnings.push(
        'Analytic DTFT diverges on the unit circle |z| = 1 (Region of Convergence does not contain |z| = 1), so only the finite truncated sum over [n_min, n_max] is plotted.'
      );
    }

    const aRe = new Array<number>(nFreq);
    const aIm = new Array<number>(nFreq);
    const aMag = new Array<number>(nFreq);
    for (let k = 0; k < nFreq; k++) {
      const c = matched.evaluateAtRad(omegaValues[k]);
      aRe[k] = c.re;
      aIm[k] = c.im;
      aMag[k] = Number.isFinite(c.re) && Number.isFinite(c.im) ? Math.hypot(c.re, c.im) : NaN;
    }
    const { phase: aPhase, breaks: aPhaseBreaks } = computePhaseAndBreaks(aRe, aIm);

    const magBreaks: number[] = [];
    const reImBreaks: number[] = [];
    const kMinPeriod = Math.floor(wStart / twoPi) - 1;
    const kMaxPeriod = Math.ceil(wEnd / twoPi) + 1;

    for (const baseEdge of matched.discontinuityBaseRad) {
      for (let kp = kMinPeriod; kp <= kMaxPeriod; kp++) {
        const edge = baseEdge + kp * twoPi;
        for (let k = 1; k < nFreq; k++) {
          if (
            (omegaValues[k - 1] <= edge && omegaValues[k] >= edge) ||
            (omegaValues[k - 1] >= edge && omegaValues[k] <= edge)
          ) {
            if (!Number.isFinite(aMag[k]) || Math.abs(aMag[k] - aMag[k - 1]) > 1e-4) {
              magBreaks.push(k);
              reImBreaks.push(k);
            }
          }
        }
      }
    }

    const spectralDiracs: DtftSpectralDirac[] = [];
    for (const gen of matched.periodicDiracGenerators) {
      for (let kp = kMinPeriod; kp <= kMaxPeriod; kp++) {
        const posRad = gen.omega0 + kp * twoPi;
        if (posRad < wStart - 1e-6 || posRad > wEnd + 1e-6) continue;
        const mag = Math.hypot(gen.re, gen.im);
        if (mag < 1e-7) continue;
        spectralDiracs.push({
          positionRad: posRad,
          re: gen.re,
          im: gen.im,
          mag,
          labelRad: formatSpectralDiracLabel(gen.re, gen.im, posRad, 'rad'),
          labelCycles: formatSpectralDiracLabel(gen.re, gen.im, posRad, 'cycles'),
        });
      }
    }
    spectralDiracs.sort((a, b) => a.positionRad - b.positionRad);

    analytic = {
      label: matched.label,
      latex: config.freqUnit === 'rad' ? matched.latexRad : matched.latexCycles,
      divergesOnUnitCircle: matched.divergesOnUnitCircle,
      re: aRe,
      im: aIm,
      mag: aMag,
      phase: aPhase,
      magDiscontinuityIndices: magBreaks,
      reImDiscontinuityIndices: reImBreaks,
      phaseBreakIndices: aPhaseBreaks,
      spectralDiracs,
      hasSpectralImpulses: spectralDiracs.length > 0,
    };
  }

  return {
    config,
    nValues,
    xRe,
    xIm,
    xIsComplex,
    freqValues,
    omegaValues,
    numRe: numReArr,
    numIm: numImArr,
    numMag,
    numPhase,
    numPhaseBreakIndices,
    dftFreqValues,
    dftMag,
    dftRe,
    dftIm,
    analytic,
    activeTimeEnergy,
    parsevalPeriodEnergy,
    dcValue,
    peakMag,
    peakFreqDisplay,
    isTruncatedWarning,
    warnings,
    cappedSampleCount,
  };
}
