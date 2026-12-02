import { describe, expect, it } from 'vitest';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import { compileSignalExpression } from '../core/math/parser';

describe('Expression parser security and hints', () => {
  it('blocks dangerous mathjs meta-functions and assignments', () => {
    const blocked = [
      'import("fs")',
      'createUnit("foo")',
      'evaluate("1+1")',
      'parse("t")',
      'simplify("t+t")',
      'derivative("t^2", "t")',
      'x = 5',
      'f(t) = t^2',
      '[1, 2, 3]',
      '{a: 1}',
    ];

    for (const expr of blocked) {
      const res = compileSignalExpression(expr, 'ct');
      expect(res.compiled, `Expected "${expr}" to be rejected`).toBeUndefined();
      expect(res.error).toBeDefined();
    }
  });

  it('enforces maximum expression length', () => {
    const tooLong = 't + '.repeat(200) + '1';
    expect(tooLong.length).toBeGreaterThan(MAX_EXPR_LENGTH);
    const res = compileSignalExpression(tooLong, 'ct');
    expect(res.compiled).toBeUndefined();
    expect(res.error?.message).toMatch(/safety limit/i);
  });

  it('provides helpful syntax hints for common student typos', () => {
    const pit = compileSignalExpression('sin(2pit)', 'ct');
    expect(pit.error?.hint).toMatch(/2\*pi\*t/);

    const absBars = compileSignalExpression('|t|', 'ct');
    expect(absBars.error?.hint).toMatch(/abs/);

    const unclosed = compileSignalExpression('sin(t', 'ct');
    expect(unclosed.error?.hint).toMatch(/parentheses/i);
  });

  it('compiles piecewise ternary expressions and parameters', () => {
    const res = compileSignalExpression('t < 0 ? 0 : exp(-a*t)', 'ct', { a: 2 });
    expect(res.error).toBeUndefined();
    expect(res.compiled).toBeDefined();
    expect(res.compiled!.evaluateAt(-1, { a: 2 }).re).toBe(0);
    expect(res.compiled!.evaluateAt(0.5, { a: 2 }).re).toBeCloseTo(Math.exp(-1), 10);
  });
});
