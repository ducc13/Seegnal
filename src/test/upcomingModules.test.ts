import { describe, expect, it } from 'vitest';
import { SYLLABUS_MODULES } from '../core/modules';

describe('Syllabus module registry & coming-soon placeholders', () => {
  it('keeps unique paths and labels across all modules', () => {
    const paths = new Set(SYLLABUS_MODULES.map((m) => m.path));
    const labels = new Set(SYLLABUS_MODULES.map((m) => m.label));
    expect(paths.size).toBe(SYLLABUS_MODULES.length);
    expect(labels.size).toBe(SYLLABUS_MODULES.length);
  });

  it('registers Laplace Transform & s-Plane as an upcoming coming-soon module', () => {
    const laplace = SYLLABUS_MODULES.find((m) => m.path === '/lab/laplace');
    expect(laplace).toBeDefined();
    expect(laplace?.active).toBe(false);
  });

  it('registers Frequency Response / Bode Plots as an upcoming coming-soon module', () => {
    const bode = SYLLABUS_MODULES.find((m) => m.path === '/lab/bode');
    expect(bode).toBeDefined();
    expect(bode?.active).toBe(false);
  });
});
