import { useMemo } from 'react';
import { evaluateSignal, splitAtDiscontinuities } from '../core/signal/evaluate';
import type { SignalDefinition } from '../core/signal/types';

interface PresetSparklineProps {
  preset: SignalDefinition;
}

/**
 * Tiny live waveform sparkline computed directly from the preset's real expression.
 */
export function PresetSparkline({ preset }: PresetSparklineProps) {
  const geometry = useMemo(() => {
    const compact: SignalDefinition = {
      ...preset,
      numSamples: preset.domain === 'ct' ? 48 : preset.numSamples,
    };
    const evaluated = evaluateSignal(compact);
    const { xValues, re, diracs, discontinuityIndices, definition } = evaluated;
    if (xValues.length === 0) return { paths: [], stems: [], impulses: [] };

    const width = 34;
    const height = 14;
    const padX = 1.5;
    const padY = 2;

    let minY = Infinity;
    let maxY = -Infinity;
    for (const v of re) {
      if (Number.isFinite(v)) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    for (const d of diracs) {
      if (d.weight < minY) minY = d.weight;
      if (d.weight > maxY) maxY = d.weight;
      if (0 < minY) minY = 0;
      if (0 > maxY) maxY = 0;
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return { paths: [], stems: [], impulses: [] };
    if (Math.abs(maxY - minY) < 1e-6) {
      minY -= 1;
      maxY += 1;
    }

    const xMin = xValues[0];
    const xMax = xValues[xValues.length - 1];
    const xSpan = Math.max(1e-6, xMax - xMin);
    const ySpan = Math.max(1e-6, maxY - minY);

    const toX = (v: number) => padX + ((v - xMin) / xSpan) * (width - 2 * padX);
    const toY = (v: number) => height - padY - ((v - minY) / ySpan) * (height - 2 * padY);

    if (definition.domain === 'dt') {
      const zeroY = toY(Math.min(Math.max(0, minY), maxY));
      const step = Math.max(1, Math.floor(xValues.length / 10));
      const stems: Array<{ x: number; y0: number; y1: number }> = [];
      for (let i = 0; i < xValues.length; i += step) {
        if (!Number.isFinite(re[i])) continue;
        stems.push({ x: toX(xValues[i]), y0: zeroY, y1: toY(re[i]) });
      }
      return { paths: [], stems, impulses: [] };
    }

    const split = splitAtDiscontinuities(xValues, re, discontinuityIndices);
    const paths: string[] = [];
    let current = '';
    for (let i = 0; i < split.x.length; i++) {
      const xv = split.x[i];
      const yv = split.y[i];
      if (xv === null || yv === null) {
        if (current) {
          paths.push(current);
          current = '';
        }
        continue;
      }
      const cmd = current ? 'L' : 'M';
      current += `${cmd}${toX(xv).toFixed(1)},${toY(yv).toFixed(1)}`;
    }
    if (current) paths.push(current);

    const zeroY = toY(Math.min(Math.max(0, minY), maxY));
    const impulses = diracs.map((d) => ({
      x: toX(d.position),
      y0: zeroY,
      y1: toY(d.weight),
    }));

    return { paths, stems: [], impulses };
  }, [preset]);

  return (
    <svg
      width="34"
      height="14"
      viewBox="0 0 34 14"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      {geometry.paths.map((d, idx) => (
        <path
          key={idx}
          d={d}
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {geometry.stems.map((s, idx) => (
        <g key={idx}>
          <line x1={s.x} y1={s.y0} x2={s.x} y2={s.y1} stroke="currentColor" strokeWidth="1.2" />
          <circle cx={s.x} cy={s.y1} r="1.15" fill="currentColor" />
        </g>
      ))}
      {geometry.impulses.map((imp, idx) => (
        <line
          key={`imp-${idx}`}
          x1={imp.x}
          y1={imp.y0}
          x2={imp.x}
          y2={imp.y1}
          stroke="var(--pen-output)"
          strokeWidth="1.4"
        />
      ))}
    </svg>
  );
}
