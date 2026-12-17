import type { MathNode } from 'mathjs';
import { MAX_EXPR_LENGTH } from '../math/conventions';
import type { ParseErrorWithHint, SignalDomain } from '../math/parser';
import {
  ALLOWED_CONSTANTS,
  ALLOWED_FUNCTIONS,
  getDomainBuiltins,
  parseSafeAst,
} from '../math/sandbox';
import type { SignalMetadata } from './types';

export type LtiPropertyTab =
  | 'linearity'
  | 'time-invariance'
  | 'causality'
  | 'memory'
  | 'stability';

export interface LtiSystemConfig {
  id: string;
  name: string;
  domain: SignalDomain;
  rule: string;
  shiftAmount: number;
  metadata?: SignalMetadata;
}

export interface PropertyCheckResult {
  key: LtiPropertyTab;
  label: string;
  passed: boolean;
  verdict: string;
  detail: string;
  counterExample?: string;
  coords: number[];
  seriesALabel: string;
  seriesA: number[];
  seriesBLabel: string;
  seriesB: number[];
  highlightCoord?: number;
}

export interface LtiEvaluationResult {
  config: LtiSystemConfig;
  isLti: boolean;
  properties: Record<LtiPropertyTab, PropertyCheckResult>;
  warnings: string[];
  error?: ParseErrorWithHint;
}

export const LTI_PRESETS: LtiSystemConfig[] = [
  {
    id: 'moving-avg',
    name: '2-Point Moving Avg',
    domain: 'dt',
    rule: '0.5 * (x[n] + x[n - 1])',
    shiftAmount: 3,
    metadata: {
      title: '2-Point Causal Moving Average (FIR LTI Filter)',
      latex: String.raw`y[n] = \tfrac{1}{2}\left(x[n] + x[n - 1]\right)`,
      whatsHappening:
        'Averages the current sample with one past sample—preserving Linearity, Time-Invariance, Causality, and BIBO Stability, while requiring 1 sample of Memory.',
      why: 'Weighted sums of fixed time-delayed copies x[n − k] are always LTI; keeping finitely many bounded weights guarantees BIBO stability.',
      whatToNotice:
        'Click through all 5 tabs: Linearity and Time-Invariance show identical overlapping output curves, while Memory shows response leaking into n = 1 after an impulse at n = 0.',
      misconception:
        'Requiring memory (dependence on past inputs like x[n−1]) does NOT violate causality—only depending on FUTURE inputs like x[n+1] breaks causality.',
    },
  },
  {
    id: 'accumulator',
    name: 'Discrete Accumulator',
    domain: 'dt',
    rule: 'acc(n)',
    shiftAmount: 3,
    metadata: {
      title: 'Causal Accumulator (LTI Yet Unstable!)',
      latex: String.raw`y[n] = \sum_{k=-\infty}^{n} x[k]`,
      whatsHappening:
        'The running sum acc(n) is Linear, Time-Invariant, and Causal—yet feeding a bounded unit step u[n] produces a ramp n + 1 that grows without bound!',
      why: 'Its impulse response h[n] = u[n] has infinite L¹ sum Σ|h[n]| = ∞, placing a pole right on the unit circle at z = 1.',
      whatToNotice:
        'Open the BIBO Stability tab: output climbs linearly past 100 from a bounded input of height 1!',
      misconception:
        'An LTI system does NOT automatically guarantee BIBO stability—both integrators ∫x(τ)dτ and accumulators Σx[k] are classic unstable LTI systems.',
    },
  },
  {
    id: 'time-scaler',
    name: 'Time Compressor x(2t)',
    domain: 'ct',
    rule: 'x(2 * t)',
    shiftAmount: 2,
    metadata: {
      title: 'Time-Compression System (Linear, Non-Causal & Time-Varying)',
      latex: String.raw`y(t) = x(2t)`,
      whatsHappening:
        'Doubling the clock speed preserves superposition (Linearity) and boundedness (BIBO), yet breaks BOTH Time-Invariance and Causality.',
      why: 'Evaluating y(1) reads x(2) (future relative to t = 1 → non-causal!), and shifting x first by t₀ shifts y by t₀/2 rather than t₀ (time-varying!).',
      whatToNotice:
        'Check the Time-Invariance tab: compressing a shifted input lands at t = 1 instead of t = 2!',
      misconception:
        'Constant-coefficient formulas without an explicit "t" multiplier can STILL be time-varying whenever t inside x(·) is scaled (2t, −t).',
    },
  },
  {
    id: 'squarer',
    name: 'Squarer x(t)²',
    domain: 'ct',
    rule: 'x(t)^2',
    shiftAmount: 2,
    metadata: {
      title: 'Instantaneous Squarer (Nonlinear, Time-Invariant, Memoryless)',
      latex: String.raw`y(t) = \bigl(x(t)\bigr)^2`,
      whatsHappening:
        'Squaring depends strictly on x(t) at the present instant (Causal & Memoryless) and treats shifted waveforms identically (Time-Invariant), while breaking superposition.',
      why: 'Homogeneity fails because T{αx} = α²x² ≠ αx², and cross-terms 2x₁x₂ break additivity.',
      whatToNotice:
        'Check Linearity vs Time-Invariance: Linearity splits wide apart due to cross-terms, while Time-Invariance matches identically.',
      misconception:
        'Squaring is nonlinear yet completely time-invariant and memoryless.',
    },
  },
  {
    id: 'affine-offset',
    name: 'Affine System 2x(t) + 1',
    domain: 'ct',
    rule: '2 * x(t) + 1',
    shiftAmount: 2,
    metadata: {
      title: 'Incrementally Linear / Affine Offset (NOT Linear!)',
      latex: String.raw`y(t) = 2\,x(t) + 1`,
      whatsHappening:
        'Adding a constant offset +1 looks like a straight line y = mx + b in algebra—yet in Signals & Systems, y = 2x(t) + 1 FAILS Linearity!',
      why: 'A linear operator MUST map zero input to zero output (T{0} = 0); here T{0} = 1 ≠ 0, so T{αx₁ + βx₂} adds +1 once instead of (α + β) times.',
      whatToNotice:
        'Inspect the Linearity tab: scaling x adds +1 only once in T{αx₁+βx₂}, creating a vertical mismatch against αT{x₁}+βT{x₂}.',
      misconception:
        'Graphing a line y = mx + b does NOT make a system "linear" in S&S unless b = 0 (strict superposition requires passing through the origin).',
    },
  },
  {
    id: 'time-amp',
    name: 'Time Ramp t · x(t)',
    domain: 'ct',
    rule: 't * x(t)',
    shiftAmount: 2,
    metadata: {
      title: 'Explicit Time Multiplier (Linear & Memoryless, Time-Varying & Unstable)',
      latex: String.raw`y(t) = t\,x(t)`,
      whatsHappening:
        'Multiplying by time t scales any input sum cleanly (Linear) at the exact present instant (Causal & Memoryless), while breaking Time-Invariance and BIBO Stability.',
      why: 'A constant bounded input x(t) = 1 produces y(t) = t → ∞ as t grows, and shifting x doesn’t shift the explicit multiplier t.',
      whatToNotice:
        'Compare Causality (passing!) with Time-Invariance and Stability (both failing!).',
      misconception:
        'Even memoryless linear systems (y(t) = g(t)x(t)) are unstable whenever g(t) grows unbounded over time.',
    },
  },
];

export function createDefaultLtiConfig(): LtiSystemConfig {
  return structuredClone(LTI_PRESETS[0]);
}

const FORBIDDEN_SYSTEM_NAMES = new Set([
  'import',
  'createUnit',
  'evaluate',
  'parse',
  'simplify',
  'derivative',
  'resolve',
  'compile',
  'help',
  'chain',
  'parser',
  'constructor',
  'prototype',
  '__proto__',
]);

const ALLOWED_SYSTEM_FUNCS = new Set([...ALLOWED_FUNCTIONS, 'x', 'acc']);

function preprocessSystemRule(raw: string, domain: SignalDomain): string {
  // Let DT users naturally write x[n], x[n - 1], etc. -> x(n), x(n - 1)
  let expr = raw.trim();
  if (domain === 'dt') {
    expr = expr.replace(/\bx\s*\[([^\]]+)\]/g, 'x($1)');
  }
  return expr;
}

interface CompiledSystem {
  evaluate: (coord: number, xFn: (u: number) => number, accFn: (u: number) => number) => number;
}

function compileSystemRule(
  rule: string,
  domain: SignalDomain
): { compiled?: CompiledSystem; error?: ParseErrorWithHint } {
  if (!rule || rule.trim().length === 0) {
    return { error: { message: 'Enter a system rule (e.g. x(t) + x(t - 1) or 0.5*(x[n] + x[n-1])).' } };
  }
  if (rule.length > MAX_EXPR_LENGTH) {
    return { error: { message: `System rule exceeds ${MAX_EXPR_LENGTH} characters.` } };
  }

  const normalized = preprocessSystemRule(rule, domain);
  let ast: MathNode;
  try {
    ast = parseSafeAst(normalized);
  } catch (e) {
    return {
      error: {
        message: e instanceof Error ? e.message : 'Syntax error in system rule.',
        hint:
          domain === 'ct'
            ? 'Use x(...) for input signal, e.g. x(t - 1), 2 * x(t) + 1, or acc(t).'
            : 'Use x[...] or x(...) for input sequence, e.g. 0.5 * (x[n] + x[n - 1]) or acc(n).',
      },
    };
  }

  const varName = domain === 'ct' ? 't' : 'n';
  let invalidMsg: string | null = null;

  ast.traverse((node, _path, parent) => {
    if (invalidMsg) return;
    if (node.type === 'AssignmentNode' || node.type === 'FunctionAssignmentNode') {
      invalidMsg = 'Do not include "=" in the formula body; enter only the right-hand side expression.';
      return;
    }
    if (node.type === 'AccessorNode' || node.type === 'ArrayNode' || node.type === 'ObjectNode') {
      invalidMsg = 'Matrix/object syntax is not allowed; write x(n - 1) or x[n - 1] in DT mode.';
      return;
    }
    if (node.type === 'FunctionNode') {
      const fn = (node as unknown as { fn: MathNode }).fn;
      if (fn.type !== 'SymbolNode') {
        invalidMsg = 'Invalid function call.';
        return;
      }
      const fname = (fn as unknown as { name: string }).name;
      if (FORBIDDEN_SYSTEM_NAMES.has(fname) || !ALLOWED_SYSTEM_FUNCS.has(fname)) {
        invalidMsg = `Unknown or disallowed function "${fname}". Allowed input calls: x(...), acc(...), and math functions.`;
      }
      return;
    }
    if (node.type === 'SymbolNode') {
      const isCallee =
        parent &&
        parent.type === 'FunctionNode' &&
        (parent as unknown as { fn: MathNode }).fn === node;
      if (isCallee) return;
      const sym = (node as unknown as { name: string }).name;
      if (FORBIDDEN_SYSTEM_NAMES.has(sym)) {
        invalidMsg = `Disallowed identifier "${sym}".`;
        return;
      }
      if (sym !== varName && !ALLOWED_CONSTANTS.has(sym)) {
        invalidMsg =
          sym === 'x'
            ? `Write x(${varName}) as a function call rather than bare x.`
            : `Unknown symbol "${sym}". In ${domain.toUpperCase()} systems, use "${varName}" as the coordinate and x(...) for input.`;
      }
    }
  });

  if (invalidMsg) {
    return { error: { message: invalidMsg } };
  }

  let evalCompiled: ReturnType<MathNode['compile']>;
  try {
    evalCompiled = ast.compile();
  } catch (e) {
    return { error: { message: e instanceof Error ? e.message : 'Unable to compile system rule.' } };
  }

  const builtins = getDomainBuiltins(domain);

  return {
    compiled: {
      evaluate: (coord, xFn, accFn) => {
        try {
          const scope: Record<string, unknown> = {
            ...builtins,
            pi: Math.PI,
            e: Math.E,
            tau: 2 * Math.PI,
            [varName]: coord,
            x: (u: number) => (domain === 'dt' ? xFn(Math.round(u)) : xFn(u)),
            acc: (u: number) => accFn(domain === 'dt' ? Math.round(u) : u),
          };
          const out = evalCompiled.evaluate(scope);
          if (typeof out === 'number') return out;
          if (typeof out === 'boolean') return out ? 1 : 0;
          if (out && typeof out === 'object' && 're' in out) {
            return Number((out as { re: number }).re);
          }
          return Number(out);
        } catch {
          return NaN;
        }
      },
    },
  };
}

function makeAccumulator(domain: SignalDomain, xFn: (u: number) => number): (u: number) => number {
  if (domain === 'dt') {
    const kStart = -250;
    const prefix: number[] = [0];
    let maxCachedK = kStart - 1;
    return (nEnd: number) => {
      const kEnd = Math.round(nEnd);
      if (kEnd < kStart) return 0;
      while (maxCachedK < kEnd && maxCachedK < 5000) {
        maxCachedK++;
        const val = xFn(maxCachedK);
        prefix.push(prefix[prefix.length - 1] + (Number.isFinite(val) ? val : 0));
      }
      if (kEnd <= maxCachedK) {
        return prefix[kEnd - kStart + 1];
      }
      let sum = prefix[prefix.length - 1];
      for (let k = maxCachedK + 1; k <= kEnd; k++) {
        const val = xFn(k);
        sum += Number.isFinite(val) ? val : 0;
      }
      return sum;
    };
  }

  // CT running integral with uniform-step trapezoidal prefix cache for shift-invariant accuracy
  const tStart = -60;
  const step = 0.01;
  const prefix: number[] = [0];
  const fSamples: number[] = [(() => { const v = xFn(tStart); return Number.isFinite(v) ? v : 0; })()];
  return (tEnd: number) => {
    if (!Number.isFinite(tEnd) || tEnd <= tStart) return 0;
    const exactSteps = (tEnd - tStart) / step;
    const fullIdx = Math.min(30000, Math.floor(exactSteps));
    while (fSamples.length <= fullIdx) {
      const idx = fSamples.length;
      const v = xFn(tStart + idx * step);
      const fv = Number.isFinite(v) ? v : 0;
      fSamples.push(fv);
      prefix.push(prefix[idx - 1] + 0.5 * step * (fSamples[idx - 1] + fv));
    }
    const baseT = tStart + fullIdx * step;
    const rem = Math.max(0, tEnd - baseT);
    if (rem <= 1e-12) return prefix[fullIdx];
    const vEnd = xFn(tEnd);
    const fEnd = Number.isFinite(vEnd) ? vEnd : 0;
    return prefix[fullIdx] + 0.5 * rem * (fSamples[fullIdx] + fEnd);
  };
}

function evalSeries(
  sys: CompiledSystem,
  domain: SignalDomain,
  coords: number[],
  xFn: (u: number) => number
): number[] {
  const accFn = makeAccumulator(domain, xFn);
  return coords.map((c) => sys.evaluate(c, xFn, accFn));
}

function maxArrayDiff(a: number[], b: number[]): { maxDiff: number; worstCoordIdx: number } {
  let maxDiff = 0;
  let worstIdx = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) {
      if (Number.isFinite(va) !== Number.isFinite(vb)) {
        return { maxDiff: Infinity, worstCoordIdx: i };
      }
      continue;
    }
    const d = Math.abs(va - vb);
    if (d > maxDiff) {
      maxDiff = d;
      worstIdx = i;
    }
  }
  return { maxDiff, worstCoordIdx: worstIdx };
}

export function evaluateLtiSystem(config: LtiSystemConfig): LtiEvaluationResult {
  const domain = config.domain;
  const { compiled, error } = compileSystemRule(config.rule, domain);
  const warnings: string[] = [];

  const emptyProp = (key: LtiPropertyTab, label: string): PropertyCheckResult => ({
    key,
    label,
    passed: false,
    verdict: '—',
    detail: '',
    coords: [],
    seriesALabel: '',
    seriesA: [],
    seriesBLabel: '',
    seriesB: [],
  });

  if (error || !compiled) {
    return {
      config,
      isLti: false,
      properties: {
        linearity: emptyProp('linearity', 'Linearity'),
        'time-invariance': emptyProp('time-invariance', 'Time-Invariance'),
        causality: emptyProp('causality', 'Causality'),
        memory: emptyProp('memory', 'Memory'),
        stability: emptyProp('stability', 'BIBO Stable'),
      },
      warnings,
      error,
    };
  }

  const coords =
    domain === 'ct'
      ? Array.from({ length: 161 }, (_, i) => -5 + (10 * i) / 160)
      : Array.from({ length: 25 }, (_, i) => -8 + i);

  // ---- 1. Linearity: T{alpha*x1 + beta*x2} == alpha*T{x1} + beta*T{x2} + zero-input T{0} == 0 ----
  const x1 = (u: number) =>
    domain === 'ct'
      ? Math.abs(u) <= 2.5 ? Math.cos(0.9 * u) : 0
      : u >= 0 && u <= 5 ? Math.cos(0.6 * u) : 0;
  const x2 = (u: number) =>
    domain === 'ct'
      ? u >= -1 && u <= 3 ? 0.8 : 0
      : u >= -2 && u <= 3 ? 0.8 : 0;
  const alpha = 1.7;
  const beta = -1.2;

  const yComb = evalSeries(compiled, domain, coords, (u) => alpha * x1(u) + beta * x2(u));
  const y1 = evalSeries(compiled, domain, coords, x1);
  const y2 = evalSeries(compiled, domain, coords, x2);
  const yLin = y1.map((v, i) => alpha * v + beta * y2[i]);
  const yZero = evalSeries(compiled, domain, coords, () => 0);

  const linDiff = maxArrayDiff(yComb, yLin);
  const zeroDiff = maxArrayDiff(yZero, yZero.map(() => 0));
  const linearityPassed = linDiff.maxDiff < 1e-4 && zeroDiff.maxDiff < 1e-4;

  const coordVar = domain === 'ct' ? 't' : 'n';
  const fmtCoord = (v: number) => (domain === 'ct' ? Number(v.toFixed(2)).toString() : Math.round(v).toString());
  const fmtVal = (v: number) => (Number.isFinite(v) ? Number(v.toFixed(3)).toString() : String(v));

  // Also show scaling check if additive constant tripped zero-input
  const linearityDetail = linearityPassed
    ? 'Passed our superposition and zero-input probe tests (T{αx₁ + βx₂} ≈ αT{x₁} + βT{x₂} across test waveforms).'
    : 'Failed linearity probe test: superposition or zero-input additivity did not hold.';
  const linearityCounterExample = linearityPassed
    ? undefined
    : zeroDiff.maxDiff >= 1e-4
      ? `Zero input x ≡ 0 gave T{0}(${coordVar} = ${fmtCoord(coords[zeroDiff.worstCoordIdx])}) = ${fmtVal(yZero[zeroDiff.worstCoordIdx])} ≠ 0.`
      : `For α = ${alpha}, β = ${beta} at ${coordVar} = ${fmtCoord(coords[linDiff.worstCoordIdx])}: T{αx₁ + βx₂} = ${fmtVal(yComb[linDiff.worstCoordIdx])} ≠ αT{x₁} + βT{x₂} = ${fmtVal(yLin[linDiff.worstCoordIdx])}.`;

  // ---- 2. Time-Invariance: T{x(. - s)} == y(. - s) ----
  const shift = domain === 'ct' ? config.shiftAmount || 2 : Math.round(config.shiftAmount || 3);
  const pulseBase = (u: number) =>
    domain === 'ct'
      ? Math.exp(-u * u) * (0.4 + 0.6 / (1 + Math.exp(-6 * (u + 0.5))))
      : u >= 0 && u <= 4 ? 1 - 0.15 * u : 0;
  const yShiftedIn = evalSeries(compiled, domain, coords, (u) => pulseBase(u - shift));
  const shiftedEvalCoords = coords.map((c) => c - shift);
  const yShiftedOut = evalSeries(compiled, domain, shiftedEvalCoords, pulseBase);
  const tiDiff = maxArrayDiff(yShiftedIn, yShiftedOut);
  const tiPassed = tiDiff.maxDiff < 1e-4;

  // ---- 3. Causality: changing input strictly in future u > c* must NOT alter y(c*) ----
  const cTests = domain === 'ct' ? [-2, -0.5, 0, 1, 2] : [-3, 0, 2, 4];
  const zeroIn = () => 0;
  let maxCausalLeak = 0;
  let leakCenter = 0;
  let leakEps = domain === 'ct' ? 1e-3 : 1;
  let leakBaseVal = 0;
  let leakPertVal = 0;
  const causalEpsList = domain === 'ct' ? [1e-3, 0.05] : [1];
  for (const cStar of cTests) {
    const baseOut = compiled.evaluate(cStar, zeroIn, makeAccumulator(domain, zeroIn));
    for (const eps of causalEpsList) {
      const futureProbes = [
        (u: number) => (u >= cStar + eps - 1e-9 ? 1 : 0),
        (u: number) => (u >= cStar + eps - 1e-9 ? Math.sin(1.37 * u) + 0.6 : 0),
      ];
      for (const futureIn of futureProbes) {
        const pertOut = compiled.evaluate(cStar, futureIn, makeAccumulator(domain, futureIn));
        const diff = Number.isFinite(baseOut) && Number.isFinite(pertOut)
          ? Math.abs(pertOut - baseOut)
          : Number.isFinite(baseOut) === Number.isFinite(pertOut) ? 0 : Infinity;
        if (diff > maxCausalLeak) {
          maxCausalLeak = diff;
          leakCenter = cStar;
          leakEps = eps;
          leakBaseVal = baseOut;
          leakPertVal = pertOut;
        }
      }
    }
  }
  const causalPassed = maxCausalLeak < 1e-4;
  // Visualize causality via step turning on AFTER 0 (turnOn = 1.5 CT / 2 DT) so x(2t), x(t+1), etc. jump visibly pre-arrival!
  const turnOn = domain === 'ct' ? 1.5 : 2;
  const causalInput = (u: number) => (u >= turnOn - 1e-9 ? 1 : 0);
  const causalResp = evalSeries(compiled, domain, coords, causalInput);
  const causalBase = evalSeries(compiled, domain, coords, zeroIn);

  // ---- 4. Memorylessness: changing input away from c* (past or future) must NOT alter y(c*) ----
  let maxMemoryLeak = 0;
  let memLeakCenter = 0;
  let memPointVal = 0;
  let memAwayVal = 0;
  for (const cStar of cTests) {
    const memEps = domain === 'ct' ? 1e-4 : 0.4;
    const pointOnly = (u: number) => (Math.abs(u - cStar) <= memEps ? 0.7 : 0);
    const pointOut = compiled.evaluate(cStar, pointOnly, makeAccumulator(domain, pointOnly));
    const awayProbes = [
      (u: number) => (Math.abs(u - cStar) <= memEps ? 0.7 : 1),
      (u: number) => (Math.abs(u - cStar) <= memEps ? 0.7 : Math.cos(1.73 * u) + 0.4),
    ];
    for (const awayIn of awayProbes) {
      const awayOut = compiled.evaluate(cStar, awayIn, makeAccumulator(domain, awayIn));
      const diff = Number.isFinite(pointOut) && Number.isFinite(awayOut)
        ? Math.abs(awayOut - pointOut)
        : Number.isFinite(pointOut) === Number.isFinite(awayOut) ? 0 : Infinity;
      if (diff > maxMemoryLeak) {
        maxMemoryLeak = diff;
        memLeakCenter = cStar;
        memPointVal = pointOut;
        memAwayVal = awayOut;
      }
    }
  }
  const memorylessPassed = maxMemoryLeak < 1e-4;
  const memImpulse = (u: number) =>
    domain === 'ct' ? (Math.abs(u) <= 0.25 ? 1 : 0) : Math.round(u) === 0 ? 1 : 0;
  const memResp = evalSeries(compiled, domain, coords, memImpulse);
  const memInSeries = coords.map(memImpulse);

  // ---- 5. BIBO Stability: bounded inputs (|x| <= 1) over extended horizon ----
  const stabCoords =
    domain === 'ct'
      ? Array.from({ length: 121 }, (_, i) => i * 1.2) // 0..144 s
      : Array.from({ length: 121 }, (_, i) => i); // 0..120 samples
  const boundedStep = (u: number) => (u >= 0 ? 1 : 0);
  const boundedOsc = (u: number) => Math.cos(0.7 * u);
  const boundedZeroCrossing = (u: number) => Math.sin(0.5 * u);

  const sConst = evalSeries(compiled, domain, stabCoords, boundedStep);
  const sOsc = evalSeries(compiled, domain, stabCoords, boundedOsc);
  const sCross = evalSeries(compiled, domain, stabCoords, boundedZeroCrossing);

  const checkGrowthOrNan = (arr: number[]) => {
    let hasNan = false;
    let nanIdx = 0;
    let worstIdx = 0;
    let worstAbs = 0;
    let firstQuarterMax = 0;
    let secondQuarterMax = 0;
    let thirdQuarterMax = 0;
    let lastQuarterMax = 0;
    const q = Math.floor(arr.length / 4);
    for (let i = 0; i < arr.length; i++) {
      const v = Math.abs(arr[i]);
      if (!Number.isFinite(v) || v > 1e6) {
        hasNan = true;
        nanIdx = i;
        break;
      }
      if (v > worstAbs) {
        worstAbs = v;
        worstIdx = i;
      }
      if (i > 2 && i < q + 5) firstQuarterMax = Math.max(firstQuarterMax, v);
      else if (i >= q && i < 2 * q) secondQuarterMax = Math.max(secondQuarterMax, v);
      else if (i >= 2 * q && i < 3 * q) thirdQuarterMax = Math.max(thirdQuarterMax, v);
      if (i >= arr.length - q) lastQuarterMax = Math.max(lastQuarterMax, v);
    }
    const sustainedGrowth =
      thirdQuarterMax > secondQuarterMax * 1.12 &&
      lastQuarterMax > thirdQuarterMax * 1.12 &&
      lastQuarterMax > 1e-3;
    const unboundedGrowth =
      lastQuarterMax > firstQuarterMax * 2.4 && (lastQuarterMax > 15 || sustainedGrowth);
    return { hasNan, nanIdx, worstIdx, unboundedGrowth, maxSeen: Math.max(firstQuarterMax, lastQuarterMax) };
  };

  const g1 = checkGrowthOrNan(sConst);
  const g2 = checkGrowthOrNan(sOsc);
  const g3 = checkGrowthOrNan(sCross);
  const stabilityPassed =
    !g1.hasNan && !g1.unboundedGrowth && !g2.hasNan && !g2.unboundedGrowth && !g3.hasNan && !g3.unboundedGrowth;

  const failingStability = [
    { label: 'step x ≡ 1', stats: g1, arr: sConst },
    { label: 'cos(0.7·' + coordVar + ')', stats: g2, arr: sOsc },
    { label: 'sin(0.5·' + coordVar + ')', stats: g3, arr: sCross },
  ].find((item) => item.stats.hasNan || item.stats.unboundedGrowth);

  const stabilityCounterExample = !failingStability
    ? undefined
    : failingStability.stats.hasNan
      ? `Bounded probe ${failingStability.label} (|x| ≤ 1) hit NaN/±∞ or exceeded 10⁶ at ${coordVar} = ${fmtCoord(stabCoords[failingStability.stats.nanIdx])}.`
      : `Bounded probe ${failingStability.label} (|x| ≤ 1) grew without settling, reaching |y(${fmtCoord(stabCoords[failingStability.stats.worstIdx])})| = ${fmtVal(Math.abs(failingStability.arr[failingStability.stats.worstIdx]))}.`;

  const isLti = linearityPassed && tiPassed;

  return {
    config,
    isLti,
    properties: {
      linearity: {
        key: 'linearity',
        label: 'Linearity',
        passed: linearityPassed,
        verdict: linearityPassed ? 'Passed tests (Linear)' : 'Failed: Nonlinear',
        detail: linearityDetail,
        counterExample: linearityCounterExample,
        coords,
        seriesALabel: 'T{αx₁ + βx₂}',
        seriesA: yComb,
        seriesBLabel: 'αT{x₁} + βT{x₂}',
        seriesB: yLin,
      },
      'time-invariance': {
        key: 'time-invariance',
        label: 'Time-Invariance',
        passed: tiPassed,
        verdict: tiPassed ? 'Passed tests (TI)' : 'Failed: Time-Varying',
        detail: tiPassed
          ? `Passed our time-shift test for s = ${shift} (max probe diff ≈ ${tiDiff.maxDiff.toExponential(1)}).`
          : `Failed time-shift probe test for shift s = ${shift}.`,
        counterExample: tiPassed
          ? undefined
          : `At ${coordVar} = ${fmtCoord(coords[tiDiff.worstCoordIdx])}, T{x(· − ${shift})} = ${fmtVal(yShiftedIn[tiDiff.worstCoordIdx])} ≠ y(· − ${shift}) = ${fmtVal(yShiftedOut[tiDiff.worstCoordIdx])}.`,
        coords,
        seriesALabel: `T{x(· − ${shift})}`,
        seriesA: yShiftedIn,
        seriesBLabel: `y(· − ${shift})`,
        seriesB: yShiftedOut,
      },
      causality: {
        key: 'causality',
        label: 'Causality',
        passed: causalPassed,
        verdict: causalPassed ? 'Passed tests (Causal)' : 'Failed: Non-Causal',
        detail: causalPassed
          ? `Passed our future-perturbation probe tests across ${cTests.join(', ')}; step turning on at ${turnOn} left prior outputs untouched.`
          : 'Failed causality probe test: future input perturbations altered present output.',
        counterExample: causalPassed
          ? undefined
          : `Perturbing future input (${coordVar} ≥ ${fmtCoord(leakCenter + leakEps)}) shifted y(${fmtCoord(leakCenter)}) from ${fmtVal(leakBaseVal)} to ${fmtVal(leakPertVal)} (diff = ${fmtVal(maxCausalLeak)}).`,
        coords,
        seriesALabel: 'T{u}',
        seriesA: causalResp,
        seriesBLabel: 'T{0} (zero input)',
        seriesB: causalBase,
        highlightCoord: turnOn,
      },
      memory: {
        key: 'memory',
        label: 'Memory',
        passed: memorylessPassed,
        verdict: memorylessPassed ? 'Passed tests (Memoryless)' : 'Has Memory (test diff)',
        detail: memorylessPassed
          ? 'Passed our off-sample perturbation probes: only the present coordinate affected y.'
          : 'Failed memorylessness probe: output depends on past and/or future inputs away from the current coordinate.',
        counterExample: memorylessPassed
          ? undefined
          : `Changing input away from ${coordVar} = ${fmtCoord(memLeakCenter)} shifted y(${fmtCoord(memLeakCenter)}) from ${fmtVal(memPointVal)} to ${fmtVal(memAwayVal)}.`,
        coords,
        seriesALabel: 'Response to impulse at 0',
        seriesA: memResp,
        seriesBLabel: 'Impulse input at 0',
        seriesB: memInSeries,
      },
      stability: {
        key: 'stability',
        label: 'BIBO Stability',
        passed: stabilityPassed,
        verdict: stabilityPassed ? 'Passed tests (BIBO Stable)' : 'Failed: Unstable',
        detail: stabilityPassed
          ? 'Passed our bounded-input horizon probes (|x| ≤ 1 stayed bounded across tested signals).'
          : 'Failed BIBO stability probe test.',
        counterExample: stabilityCounterExample,
        coords: stabCoords,
        seriesALabel: 'y from bounded step x ≡ 1',
        seriesA: sConst,
        seriesBLabel: 'y from cos(0.7·u)',
        seriesB: sOsc,
      },
    },
    warnings,
  };
}
