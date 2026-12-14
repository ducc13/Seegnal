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
});
