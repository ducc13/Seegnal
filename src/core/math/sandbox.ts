import { create, all, type MathNode } from 'mathjs';

/**
 * Restricted Math.js instance for safe, client-side signal expression evaluation.
 * - Disables `import`, `createUnit`, `evaluate`, `parse`, `simplify`, `derivative`, etc.
 * - Keeps internal `parse` closure-private so user expressions cannot invoke it.
 */
const math = create(all, {
  number: 'number',
  precision: 14,
});

const internalParse = math.parse.bind(math);

// Custom S&S built-in functions
function sincFn(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) < 1e-12) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function rectFn(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const ax = Math.abs(x);
  if (ax < 0.5 - 1e-12) return 1;
  if (ax <= 0.5 + 1e-12) return 0.5;
  return 0;
}

function triFn(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const ax = Math.abs(x);
  return ax < 1 ? 1 - ax : 0;
}

function unitStepCT(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (x > 1e-12) return 1;
  if (x < -1e-12) return 0;
  return 0.5;
}

function unitStepDT(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  return x >= -1e-12 ? 1 : 0;
}

function sgnFn(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (x > 1e-12) return 1;
  if (x < -1e-12) return -1;
  return 0;
}

function rampFn(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  return x > 0 ? x : 0;
}

function kroneckerDelta(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  return Math.abs(x) < 1e-9 ? 1 : 0;
}

function disabledFn(name: string) {
  return () => {
    throw new Error(`Function "${name}" is disabled in seegnal expressions.`);
  };
}

// Capture imaginary unit before overriding meta-functions
const imaginaryUnit = math.complex(0, 1);

// Register S&S functions and override dangerous built-ins
// (Keep internal `typed` and `config` intact so mathjs lazy factories still work;
//  AST validation in parser.ts independently blocks all non-allowlisted symbols/functions.)
math.import(
  {
    sinc: sincFn,
    rect: rectFn,
    tri: triFn,
    sgn: sgnFn,
    ramp: rampFn,
    ln: Math.log,
    real: (z: unknown) => math.re(z as never),
    imag: (z: unknown) => math.im(z as never),
    angle: (z: unknown) => math.arg(z as never),
    // Disable meta/eval/mutation functions
    import: disabledFn('import'),
    createUnit: disabledFn('createUnit'),
    evaluate: disabledFn('evaluate'),
    parse: disabledFn('parse'),
    simplify: disabledFn('simplify'),
    derivative: disabledFn('derivative'),
    resolve: disabledFn('resolve'),
    compile: disabledFn('compile'),
    help: disabledFn('help'),
    chain: disabledFn('chain'),
    parser: disabledFn('parser'),
  },
  { override: true }
);

export const ALLOWED_FUNCTIONS = new Set([
  'u',
  'rect',
  'tri',
  'sinc',
  'sgn',
  'ramp',
  'delta',
  'abs',
  'exp',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'sqrt',
  'cbrt',
  'log',
  'log10',
  'log2',
  'ln',
  'floor',
  'ceil',
  'round',
  'sign',
  'mod',
  'pow',
  'min',
  'max',
  're',
  'im',
  'arg',
  'conj',
  'real',
  'imag',
  'angle',
]);

export const ALLOWED_CONSTANTS = new Set(['pi', 'e', 'i', 'j', 'tau', 'Infinity', 'Inf', 'NaN']);

export function parseSafeAst(expr: string): MathNode {
  return internalParse(expr);
}

export function getDomainBuiltins(domain: 'ct' | 'dt') {
  return {
    u: domain === 'ct' ? unitStepCT : unitStepDT,
    delta: domain === 'dt' ? kroneckerDelta : () => 0,
    j: imaginaryUnit,
  };
}

export { math as restrictedMath };
