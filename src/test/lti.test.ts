import { describe, expect, it } from 'vitest';
import {
  LTI_PRESETS,
  evaluateLtiSystem,
  type LtiSystemConfig,
} from '../core/signal/lti';
import { decodeLtiFromQuery, encodeLtiToQuery } from '../core/signal/urlCodec';

describe('LTI System Property Tester', () => {
  it('classifies 2-point causal moving average as LTI, Causal, Having Memory, and BIBO Stable', () => {
    const res = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'moving-avg')!);
    expect(res.error).toBeUndefined();
    expect(res.isLti).toBe(true);
    expect(res.properties.linearity.passed).toBe(true);
    expect(res.properties['time-invariance'].passed).toBe(true);
    expect(res.properties.causality.passed).toBe(true);
    expect(res.properties.memory.passed).toBe(false); // depends on n - 1
    expect(res.properties.stability.passed).toBe(true);
  });

  it('catches accumulator acc(n) as LTI & Causal yet Unstable', () => {
    const res = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'accumulator')!);
    expect(res.error).toBeUndefined();
    expect(res.isLti).toBe(true);
    expect(res.properties.causality.passed).toBe(true);
    expect(res.properties.stability.passed).toBe(false);
  });

  it('catches time compressor x(2*t) as Linear, Time-Varying, Non-Causal, Having Memory, Stable', () => {
    const res = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'time-scaler')!);
    expect(res.error).toBeUndefined();
    expect(res.isLti).toBe(false);
    expect(res.properties.linearity.passed).toBe(true);
    expect(res.properties['time-invariance'].passed).toBe(false);
    expect(res.properties.causality.passed).toBe(false);
    expect(res.properties.memory.passed).toBe(false);
    expect(res.properties.stability.passed).toBe(true);
  });

  it('catches squarer x(t)^2 and affine offset 2*x(t)+1 as Nonlinear', () => {
    const sq = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'squarer')!);
    expect(sq.properties.linearity.passed).toBe(false);
    expect(sq.properties['time-invariance'].passed).toBe(true);
    expect(sq.properties.causality.passed).toBe(true);
    expect(sq.properties.memory.passed).toBe(true);

    const aff = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'affine-offset')!);
    expect(aff.properties.linearity.passed).toBe(false);
    expect(aff.properties['time-invariance'].passed).toBe(true);
    expect(aff.properties.memory.passed).toBe(true);
  });

  it('catches t * x(t) as Linear, Time-Varying, Causal, Memoryless, and Unstable', () => {
    const res = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'time-amp')!);
    expect(res.properties.linearity.passed).toBe(true);
    expect(res.properties['time-invariance'].passed).toBe(false);
    expect(res.properties.causality.passed).toBe(true);
    expect(res.properties.memory.passed).toBe(true);
    expect(res.properties.stability.passed).toBe(false);
  });

  it('blocks disallowed identifier evaluation cleanly without throwing', () => {
    const bad: LtiSystemConfig = {
      id: 'bad',
      name: 'bad',
      domain: 'ct',
      rule: 'evaluate("1+1")',
      shiftAmount: 2,
    };
    const res = evaluateLtiSystem(bad);
    expect(res.error).toBeDefined();
  });

  it('round-trips LtiSystemConfig cleanly through the ?lti= URL codec', () => {
    const preset = LTI_PRESETS[2];
    const q = encodeLtiToQuery(preset, 'causality');
    expect(q.startsWith('lti=')).toBe(true);
    const decoded = decodeLtiFromQuery(`?${q}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.config.rule).toBe(preset.rule);
    expect(decoded?.activeTab).toBe('causality');
  });

  it('classifies CT integrator acc(t) as LTI (linear + time-invariant), causal, having memory, and unstable', () => {
    const res = evaluateLtiSystem({
      id: 'ct-acc',
      name: 'CT Integrator',
      domain: 'ct',
      rule: 'acc(t)',
      shiftAmount: 2,
    });
    expect(res.error).toBeUndefined();
    expect(res.properties.linearity.passed).toBe(true);
    expect(res.properties['time-invariance'].passed).toBe(true);
    expect(res.isLti).toBe(true);
    expect(res.properties.causality.passed).toBe(true);
    expect(res.properties.memory.passed).toBe(false);
    expect(res.properties.stability.passed).toBe(false);
  });

  it('catches small-gain unbounded growth (0.05*acc(n), 0.05*t*x(t)) and small non-causal advances (x(t + 0.01))', () => {
    const smallAcc = evaluateLtiSystem({
      id: 'small-acc',
      name: 'Small Acc',
      domain: 'dt',
      rule: '0.05 * acc(n)',
      shiftAmount: 3,
    });
    expect(smallAcc.properties.stability.passed).toBe(false);

    const smallRamp = evaluateLtiSystem({
      id: 'small-ramp',
      name: 'Small Ramp',
      domain: 'ct',
      rule: '0.05 * t * x(t)',
      shiftAmount: 2,
    });
    expect(smallRamp.properties.stability.passed).toBe(false);

    const smallAdvance = evaluateLtiSystem({
      id: 'small-adv',
      name: 'Small Advance',
      domain: 'ct',
      rule: 'x(t + 0.01)',
      shiftAmount: 2,
    });
    expect(smallAdvance.properties.causality.passed).toBe(false);
    expect(smallAdvance.properties.memory.passed).toBe(false);

    const ma = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'moving-avg')!);
    expect(ma.properties.causality.detail).not.toMatch(/at 0\b/);
  });

  it('verifies linearity, time-invariance, and edge cases (empty rule, 1/x(t) div-by-zero, sinc(x(t)))', () => {
    // Deterministic seeded PRNG check of LTI properties across randomized shifts & rules
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 4 - 2;
    };
    for (let trial = 0; trial < 5; trial++) {
      const shift = Math.round(rand() * 2) || 2;
      const ltiDt = evaluateLtiSystem({
        id: `rand-lti-${trial}`,
        name: 'Random FIR',
        domain: 'dt',
        rule: '0.6 * x[n] - 0.3 * x[n - 1] + 0.1 * x[n - 2]',
        shiftAmount: shift,
      });
      expect(ltiDt.isLti).toBe(true);
      expect(ltiDt.properties.causality.passed).toBe(true);
      expect(ltiDt.properties.stability.passed).toBe(true);
    }

    const empty = evaluateLtiSystem({
      id: 'empty',
      name: 'Empty',
      domain: 'ct',
      rule: '   ',
      shiftAmount: 2,
    });
    expect(empty.error).toBeDefined();

    const divZero = evaluateLtiSystem({
      id: 'div0',
      name: 'DivZero',
      domain: 'ct',
      rule: '1 / x(t)',
      shiftAmount: 2,
    });
    expect(divZero.error).toBeUndefined();
    expect(divZero.properties.stability.passed).toBe(false);

    const sincSys = evaluateLtiSystem({
      id: 'sinc-sys',
      name: 'Sinc Sys',
      domain: 'ct',
      rule: 'sinc(x(t))',
      shiftAmount: 2,
    });
    expect(sincSys.error).toBeUndefined();
    expect(sincSys.properties.linearity.passed).toBe(false);
    expect(sincSys.properties['time-invariance'].passed).toBe(true);
    expect(sincSys.properties.memory.passed).toBe(true);
  });

  it('words passing results as probe tests (not proofs) and supplies concrete counterexamples on failure', () => {
    const ma = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'moving-avg')!);
    expect(ma.properties.linearity.verdict).toMatch(/passed tests/i);
    expect(ma.properties.linearity.counterExample).toBeUndefined();
    expect(ma.properties.memory.passed).toBe(false);
    expect(ma.properties.memory.counterExample).toMatch(/y\(/);

    const aff = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'affine-offset')!);
    expect(aff.properties.linearity.passed).toBe(false);
    expect(aff.properties.linearity.counterExample).toMatch(/T\{0\}/);

    const scaler = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'time-scaler')!);
    expect(scaler.properties['time-invariance'].counterExample).toBeDefined();
    expect(scaler.properties.causality.counterExample).toMatch(/future/i);

    const acc = evaluateLtiSystem(LTI_PRESETS.find((p) => p.id === 'accumulator')!);
    expect(acc.properties.stability.counterExample).toMatch(/bounded|probe/i);
  });
});
