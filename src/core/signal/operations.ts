import type { SignalDomain } from '../math/parser';

export type CombineOp = 'add' | 'multiply';

export interface SignalTransformOptions {
  amplitudeScale?: number;
  timeScale?: number;
  timeShift?: number;
  timeReverse?: boolean;
}

/**
 * Combines two signal expressions by addition or multiplication.
 */
export function combineExpressions(exprA: string, exprB: string, op: CombineOp): string {
  const a = exprA.trim();
  const b = exprB.trim();
  if (!a) return b;
  if (!b) return a;
  return op === 'add' ? `(${a}) + (${b})` : `(${a}) * (${b})`;
}

/**
 * Applies amplitude scaling and independent-variable transformation:
 * y(t) = A * x(sign * a * t - t0)
 */
export function transformExpression(
  expr: string,
  domain: SignalDomain,
  opts: SignalTransformOptions
): string {
  const varName = domain === 'ct' ? 't' : 'n';
  const amp = opts.amplitudeScale ?? 1;
  const a = opts.timeScale ?? 1;
  const t0 = opts.timeShift ?? 0;
  const rev = opts.timeReverse ?? false;

  const signedA = rev ? -a : a;
  let inner = varName;
  if (signedA !== 1) {
    inner = signedA === -1 ? `-${varName}` : `${signedA}*${varName}`;
  }
  if (t0 !== 0) {
    inner = t0 > 0 ? `${inner} - ${t0}` : `${inner} + ${Math.abs(t0)}`;
  }

  let transformed = expr.trim();
  if (inner !== varName) {
    const varRegex = new RegExp(`\\b${varName}\\b`, 'g');
    transformed = transformed.replace(varRegex, `(${inner})`);
  }

  if (amp !== 1) {
    transformed = amp === -1 ? `-(${transformed})` : `${amp}*(${transformed})`;
  }

  return transformed;
}
