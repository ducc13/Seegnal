import type { MathNode } from 'mathjs';
import { MAX_EXPR_LENGTH } from './conventions';
import {
  ALLOWED_CONSTANTS,
  ALLOWED_FUNCTIONS,
  getDomainBuiltins,
  parseSafeAst,
  restrictedMath,
} from './sandbox';

export type SignalDomain = 'ct' | 'dt';

export interface DiracImpulse {
  position: number;
  weight: number;
  label: string;
}

export interface CompiledSignalExpr {
  expression: string;
  domain: SignalDomain;
  hasDiscontinuitySource: boolean;
  diracs: DiracImpulse[];
  warnings: string[];
  evaluateAt: (x: number, params: Record<string, number>) => { re: number; im: number };
}

export interface ParseErrorWithHint {
  message: string;
  hint?: string;
}

const TYPO_HINTS: Array<{ pattern: RegExp; hint: string }> = [
  { pattern: /\b(\d*)pit\b/i, hint: 'Did you mean `2*pi*t` (use `*` between `pi` and `t`)?' },
  { pattern: /\b(\d*)pin\b/i, hint: 'Did you mean `2*pi*n` (use `*` between `pi` and `n`)?' },
  { pattern: /\b(\d*)pi\b/i, hint: 'Try adding `*`, e.g. `2*pi*t`.' },
  { pattern: /\bsint\b/i, hint: 'Did you mean `sin(t)`?' },
  { pattern: /\bcost\b/i, hint: 'Did you mean `cos(t)`?' },
  { pattern: /\bexpt\b/i, hint: 'Did you mean `exp(t)`?' },
  { pattern: /\but\b/i, hint: 'Did you mean `u(t)`?' },
  { pattern: /\|[^|]+\|/, hint: 'Use `abs(...)` instead of `|...|` for absolute value.' },
];

function buildSyntaxHint(expr: string, rawMsg: string): string | undefined {
  for (const { pattern, hint } of TYPO_HINTS) {
    if (pattern.test(expr)) {
      return hint;
    }
  }
  const unknownSym = rawMsg.match(/Undefined symbol\s+(\w+)/i);
  if (unknownSym) {
    const sym = unknownSym[1];
    if (sym.startsWith('pi') && sym.length > 2) {
      return `Did you mean \`pi*${sym.slice(2)}\`?`;
    }
    return `Unknown symbol "${sym}". Check variable name (\`t\` for CT, \`n\` for DT) or parameter sliders.`;
  }
  if (/Parenthesis|Unexpected end of expression/i.test(rawMsg)) {
    return 'Check that all parentheses `(` and `)` are balanced and operators have operands.';
  }
  return undefined;
}

const DISCONTINUITY_FNS = new Set(['u', 'rect', 'sgn', 'sign', 'floor', 'ceil', 'round']);

function validateAst(
  root: MathNode,
  varName: 't' | 'n',
  paramNames: Set<string>
): { hasDiscontinuitySource: boolean; hasDelta: boolean } {
  let hasDiscontinuitySource = false;
  let hasDelta = false;

  root.traverse((node, _path, parent) => {
    const type = node.type;
    if (
      type === 'AssignmentNode' ||
      type === 'FunctionAssignmentNode' ||
      type === 'ObjectNode' ||
      type === 'AccessorNode' ||
      type === 'ArrayNode' ||
      type === 'BlockNode' ||
      type === 'RangeNode'
    ) {
      throw new Error(`Unsupported syntax (${type}). Only scalar mathematical expressions are allowed.`);
    }

    if (type === 'ConditionalNode') {
      hasDiscontinuitySource = true;
    }

    if (type === 'FunctionNode') {
      const fnNode = node as unknown as { fn: MathNode };
      if (fnNode.fn.type !== 'SymbolNode') {
        throw new Error('Dynamic function calls are not allowed.');
      }
      const fnName = (fnNode.fn as unknown as { name: string }).name;
      if (!ALLOWED_FUNCTIONS.has(fnName)) {
        throw new Error(`Function "${fnName}" is not supported.`);
      }
      if (DISCONTINUITY_FNS.has(fnName)) {
        hasDiscontinuitySource = true;
      }
      if (fnName === 'delta') {
        hasDelta = true;
      }
    }

    if (type === 'SymbolNode') {
      const symName = (node as unknown as { name: string }).name;
      // Skip function name symbol if it's the callee of a FunctionNode
      const isCallee =
        parent &&
        parent.type === 'FunctionNode' &&
        (parent as unknown as { fn: MathNode }).fn === node;
      if (isCallee) return;

      if (
        symName !== varName &&
        !paramNames.has(symName) &&
        !ALLOWED_CONSTANTS.has(symName)
      ) {
        throw new Error(`Undefined symbol ${symName}`);
      }
    }
  });

  return { hasDiscontinuitySource, hasDelta };
}

/**
 * Extracts symbolic Dirac delta impulses from CT expressions like:
 * `delta(t)`, `2*delta(t - 1.5)`, `-0.5*delta(t + a)`, `u(t) + 3*delta(t - 2)`.
 * Evaluates the impulse position and weight using the active parameter values.
 */
function extractContinuousDiracs(
  root: MathNode,
  params: Record<string, number>
): { diracs: DiracImpulse[]; warnings: string[] } {
  const diracs: DiracImpulse[] = [];
  const warnings: string[] = [];

  // Collect additive terms by splitting top-level + and -
  function splitAdditive(node: MathNode, sign: number): Array<{ node: MathNode; sign: number }> {
    if (node.type === 'ParenthesisNode') {
      return splitAdditive((node as unknown as { content: MathNode }).content, sign);
    }
    if (node.type === 'OperatorNode') {
      const op = node as unknown as { op: string; fn: string; args: MathNode[] };
      if (op.op === '+' && op.args.length === 2) {
        return [...splitAdditive(op.args[0], sign), ...splitAdditive(op.args[1], sign)];
      }
      if (op.op === '-' && op.args.length === 2) {
        return [...splitAdditive(op.args[0], sign), ...splitAdditive(op.args[1], -sign)];
      }
      if (op.op === '-' && op.args.length === 1) {
        return splitAdditive(op.args[0], -sign);
      }
    }
    return [{ node, sign }];
  }

  function containsDelta(node: MathNode): boolean {
    let found = false;
    node.traverse((n) => {
      if (n.type === 'FunctionNode') {
        const fn = (n as unknown as { fn: MathNode }).fn;
        if (fn.type === 'SymbolNode' && (fn as unknown as { name: string }).name === 'delta') {
          found = true;
        }
      }
    });
    return found;
  }

  function findDeltaCall(node: MathNode): MathNode | null {
    if (node.type === 'ParenthesisNode') {
      return findDeltaCall((node as unknown as { content: MathNode }).content);
    }
    if (node.type === 'FunctionNode') {
      const fnNode = node as unknown as { fn: MathNode; args: MathNode[] };
      if (
        fnNode.fn.type === 'SymbolNode' &&
        (fnNode.fn as unknown as { name: string }).name === 'delta' &&
        fnNode.args.length === 1
      ) {
        return fnNode.args[0];
      }
    }
    return null;
  }

  function evalScalar(node: MathNode, scope: Record<string, number>): number | null {
    try {
      const val = node.compile().evaluate({ ...scope, pi: Math.PI, e: Math.E, tau: 2 * Math.PI });
      return typeof val === 'number' && Number.isFinite(val) ? val : null;
    } catch {
      return null;
    }
  }

  const terms = splitAdditive(root, 1);
  for (const { node, sign } of terms) {
    if (!containsDelta(node)) continue;

    // Support `delta(arg)` or `coeff * delta(arg)` or `delta(arg) * coeff`
    let coeff = sign;
    let argNode: MathNode | null = findDeltaCall(node);

    if (!argNode && node.type === 'OperatorNode') {
      const op = node as unknown as { op: string; args: MathNode[] };
      if (op.op === '*' && op.args.length === 2) {
        const leftArg = findDeltaCall(op.args[0]);
        const rightArg = findDeltaCall(op.args[1]);
        if (leftArg && !containsDelta(op.args[1])) {
          const w = evalScalar(op.args[1], params);
          if (w !== null) {
            coeff *= w;
            argNode = leftArg;
          }
        } else if (rightArg && !containsDelta(op.args[0])) {
          const w = evalScalar(op.args[0], params);
          if (w !== null) {
            coeff *= w;
            argNode = rightArg;
          }
        }
      } else if (op.op === '/' && op.args.length === 2) {
        const leftArg = findDeltaCall(op.args[0]);
        if (leftArg && !containsDelta(op.args[1])) {
          const denom = evalScalar(op.args[1], params);
          if (denom !== null && denom !== 0) {
            coeff /= denom;
            argNode = leftArg;
          }
        }
      }
    }

    if (!argNode) {
      warnings.push(
        'Dirac δ(t) could only be drawn symbolically for linear combinations like A*δ(t - t0).'
      );
      continue;
    }

    // Solve linear arg(t) = a*t + b = 0 => position = -b/a, weight = coeff / |a|
    const at0 = evalScalar(argNode, { ...params, t: 0 });
    const at1 = evalScalar(argNode, { ...params, t: 1 });
    if (at0 === null || at1 === null) {
      warnings.push('Could not determine Dirac impulse location.');
      continue;
    }
    const slope = at1 - at0;
    if (Math.abs(slope) < 1e-12) {
      warnings.push('δ(...) argument does not depend on t.');
      continue;
    }
    const position = -at0 / slope;
    const weight = coeff / Math.abs(slope);
    const weightStr = Math.abs(weight - 1) < 1e-9 ? '' : `${Number(weight.toFixed(3))}·`;
    diracs.push({
      position,
      weight,
      label: `${weightStr}δ(t${position === 0 ? '' : position > 0 ? ` - ${Number(position.toFixed(3))}` : ` + ${Number(Math.abs(position).toFixed(3))}`})`,
    });
  }

  return { diracs, warnings };
}

function toReIm(val: unknown): { re: number; im: number } {
  if (typeof val === 'number') {
    return { re: Number.isFinite(val) ? val : NaN, im: 0 };
  }
  if (typeof val === 'boolean') {
    return { re: val ? 1 : 0, im: 0 };
  }
  if (val && typeof val === 'object' && 're' in val && 'im' in val) {
    const c = val as { re: number; im: number };
    return {
      re: Number.isFinite(c.re) ? c.re : NaN,
      im: Number.isFinite(c.im) ? c.im : NaN,
    };
  }
  try {
    const re = Number(restrictedMath.re(val as never));
    const im = Number(restrictedMath.im(val as never));
    return {
      re: Number.isFinite(re) ? re : NaN,
      im: Number.isFinite(im) ? im : NaN,
    };
  } catch {
    return { re: NaN, im: NaN };
  }
}

export function compileSignalExpression(
  expression: string,
  domain: SignalDomain,
  params: Record<string, number> = {}
): { compiled?: CompiledSignalExpr; error?: ParseErrorWithHint } {
  const trimmed = expression.trim();
  if (!trimmed) {
    return {
      error: {
        message: 'Expression cannot be empty.',
        hint: domain === 'ct' ? 'Try `sinc(2*t)` or `exp(-t)*u(t)`.' : 'Try `0.8^n * u(n)` or `sin(0.3*pi*n)`.',
      },
    };
  }
  if (trimmed.length > MAX_EXPR_LENGTH) {
    return {
      error: {
        message: `Expression exceeds the ${MAX_EXPR_LENGTH}-character safety limit.`,
        hint: 'Simplify the expression or use parameter sliders.',
      },
    };
  }

  const varName: 't' | 'n' = domain === 'ct' ? 't' : 'n';
  const paramNames = new Set(Object.keys(params));

  let ast: MathNode;
  try {
    ast = parseSafeAst(trimmed);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Invalid syntax.';
    return {
      error: {
        message: rawMsg,
        hint: buildSyntaxHint(trimmed, rawMsg),
      },
    };
  }

  let hasDiscontinuitySource = false;
  let hasDelta = false;
  try {
    const info = validateAst(ast, varName, paramNames);
    hasDiscontinuitySource = info.hasDiscontinuitySource;
    hasDelta = info.hasDelta;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Invalid expression.';
    return {
      error: {
        message: rawMsg,
        hint: buildSyntaxHint(trimmed, rawMsg),
      },
    };
  }

  let compiledCode: ReturnType<MathNode['compile']>;
  try {
    compiledCode = ast.compile();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Compilation failed.';
    return { error: { message: rawMsg } };
  }

  const builtins = getDomainBuiltins(domain);
  const warnings: string[] = [];
  let diracs: DiracImpulse[] = [];

  if (domain === 'ct' && hasDelta) {
    const extracted = extractContinuousDiracs(ast, params);
    diracs = extracted.diracs;
    warnings.push(...extracted.warnings);
    if (diracs.length > 0) {
      warnings.push(
        'Dirac δ(t) cannot be sampled in continuous time; it is shown symbolically as a weighted impulse arrow.'
      );
    }
  }

  // Pre-allocate reusable scope object to avoid GC churn inside sample loops
  const scope: Record<string, unknown> = {
    ...builtins,
    ...params,
    [varName]: 0,
  };

  const evaluateAt = (x: number, activeParams: Record<string, number>) => {
    scope[varName] = x;
    for (const k of Object.keys(activeParams)) {
      scope[k] = activeParams[k];
    }
    try {
      const raw = compiledCode.evaluate(scope);
      return toReIm(raw);
    } catch {
      return { re: NaN, im: NaN };
    }
  };

  // Probe once at 0 to verify runtime types
  try {
    evaluateAt(0, params);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Evaluation error.';
    return { error: { message: rawMsg, hint: buildSyntaxHint(trimmed, rawMsg) } };
  }

  return {
    compiled: {
      expression: trimmed,
      domain,
      hasDiscontinuitySource,
      diracs,
      warnings,
      evaluateAt,
    },
  };
}
