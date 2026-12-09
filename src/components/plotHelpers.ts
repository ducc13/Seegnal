export interface PlotlyPlotDiv extends HTMLDivElement {
  _fullLayout?: {
    xaxis?: { range?: [number, number] };
    yaxis?: { range?: [number, number] };
  };
}

export function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function findNearestSampleIndex(xs: number[], target: number): number {
  const n = xs.length;
  if (n === 0) return -1;
  if (target <= xs[0]) return 0;
  if (target >= xs[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= target) lo = mid;
    else hi = mid;
  }
  return Math.abs(xs[lo] - target) <= Math.abs(xs[hi] - target) ? lo : hi;
}

export function formatCrosshairVal(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Math.abs(v) < 1e-4 && v !== 0 ? v.toExponential(2) : v.toFixed(3);
}

interface GhostSeriesOptions {
  domain: 'ct' | 'dt';
  xValues: number[];
  yValues: number[];
  discontinuityIndices: number[];
  xRange: [number, number];
  yRange: [number, number];
  width: number;
  height: number;
}

/**
 * Converts a discrete or continuous series into an SVG path string in pixel space
 * so we can fade out a ghost trace cleanly with WAAPI opacity only.
 */
export function buildGhostPathFromSeries({
  domain,
  xValues,
  yValues,
  discontinuityIndices,
  xRange,
  yRange,
  width,
  height,
}: GhostSeriesOptions): string {
  const xSpan = xRange[1] - xRange[0];
  const ySpan = yRange[1] - yRange[0];
  if (xSpan === 0 || ySpan === 0 || xValues.length === 0) return '';

  const toX = (xv: number) => ((xv - xRange[0]) / xSpan) * width;
  const toY = (yv: number) => ((yRange[1] - yv) / ySpan) * height;

  const cmds: string[] = [];
  if (domain === 'ct') {
    const breaks = new Set(discontinuityIndices);
    let penDown = false;
    const step = xValues.length > 1600 ? Math.ceil(xValues.length / 800) : 1;
    for (let i = 0; i < xValues.length; i += step) {
      const yv = yValues[i];
      if (!Number.isFinite(yv)) {
        penDown = false;
        continue;
      }
      const px = toX(xValues[i]);
      const py = toY(yv);
      cmds.push(`${penDown ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`);
      penDown = !breaks.has(i);
    }
  } else {
    const zeroY = Math.max(0, Math.min(height, toY(0)));
    for (let i = 0; i < xValues.length; i++) {
      const yv = yValues[i];
      if (!Number.isFinite(yv)) continue;
      const px = toX(xValues[i]);
      const py = toY(yv);
      cmds.push(`M${px.toFixed(1)} ${zeroY.toFixed(1)} L${px.toFixed(1)} ${py.toFixed(1)}`);
      cmds.push(`M${(px - 2.5).toFixed(1)} ${py.toFixed(1)} L${(px + 2.5).toFixed(1)} ${py.toFixed(1)}`);
    }
  }
  return cmds.join(' ');
}
