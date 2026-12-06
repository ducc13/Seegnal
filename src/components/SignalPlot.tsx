import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { EvaluatedSignal } from '../core/signal/types';
import { MarginNote } from './MarginNote';

interface PlotlyPlotDiv extends HTMLDivElement {
  _fullLayout?: {
    xaxis?: { range?: [number, number] };
    yaxis?: { range?: [number, number] };
  };
}

function findNearestSampleIndex(xs: number[], target: number): number {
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

function formatCrosshairVal(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Math.abs(v) < 1e-4 && v !== 0 ? v.toExponential(2) : v.toFixed(3);
}

function buildGhostSvgPath(
  evaluated: EvaluatedSignal,
  complexMode: 're-im' | 'mag-phase',
  xRange: [number, number],
  yRange: [number, number],
  width: number,
  height: number
): string {
  const { definition, xValues, re, im, discontinuityIndices, isComplex } = evaluated;
  const xSpan = xRange[1] - xRange[0];
  const ySpan = yRange[1] - yRange[0];
  if (xSpan === 0 || ySpan === 0 || xValues.length === 0) return '';

  const toX = (xv: number) => ((xv - xRange[0]) / xSpan) * width;
  const toY = (yv: number) => ((yRange[1] - yv) / ySpan) * height;
  const values =
    isComplex && complexMode === 'mag-phase'
      ? re.map((r, i) => (Number.isFinite(r) && Number.isFinite(im[i]) ? Math.hypot(r, im[i]) : NaN))
      : re;

  const cmds: string[] = [];
  if (definition.domain === 'ct') {
    const breaks = new Set(discontinuityIndices);
    let penDown = false;
    // Downsample ghost polyline slightly if huge for lightweight SVG rendering
    const step = xValues.length > 1600 ? Math.ceil(xValues.length / 800) : 1;
    for (let i = 0; i < xValues.length; i += step) {
      const yv = values[i];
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
      const yv = values[i];
      if (!Number.isFinite(yv)) continue;
      const px = toX(xValues[i]);
      const py = toY(yv);
      cmds.push(`M${px.toFixed(1)} ${zeroY.toFixed(1)} L${px.toFixed(1)} ${py.toFixed(1)}`);
      cmds.push(`M${(px - 2.5).toFixed(1)} ${py.toFixed(1)} L${(px + 2.5).toFixed(1)} ${py.toFixed(1)}`);
    }
  }
  return cmds.join(' ');
}

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface SignalPlotProps {
  evaluated: EvaluatedSignal;
  complexMode: 're-im' | 'mag-phase';
  onComplexModeChange: (mode: 're-im' | 'mag-phase') => void;
}

function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

/**
 * Compute a stable vertical range with headroom so parameter slider drags
 * animate the waveform itself against fixed axes rather than rescaling the ticks.
 */
function computeStableYRange(evaluated: EvaluatedSignal, complexMode: 're-im' | 'mag-phase'): [number, number] | undefined {
  const { re, im, diracs, isComplex } = evaluated;
  const vals: number[] = [];

  if (!isComplex) {
    for (const v of re) {
      if (Number.isFinite(v)) vals.push(v);
    }
  } else if (complexMode === 're-im') {
    for (const v of re) {
      if (Number.isFinite(v)) vals.push(v);
    }
    for (const v of im) {
      if (Number.isFinite(v)) vals.push(v);
    }
  } else {
    for (let i = 0; i < re.length; i++) {
      if (Number.isFinite(re[i]) && Number.isFinite(im[i])) {
        vals.push(Math.hypot(re[i], im[i]));
      }
    }
  }

  for (const d of diracs) {
    if (Number.isFinite(d.weight)) vals.push(0, d.weight);
  }

  if (vals.length === 0) return undefined;

  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of vals) {
    if (v < yMin) yMin = v;
    if (v > yMax) yMax = v;
  }

  const headFactor = diracs.length > 0 ? 0.22 : 0.15;
  const span = yMax - yMin;

  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.2);
    return [yMin - pad, yMax + pad];
  }

  // Symmetrize around zero for genuine bipolar oscillations (e.g. damped cosines, sinc)
  if (yMin < 0 && yMax > 0) {
    const small = Math.min(Math.abs(yMin), Math.abs(yMax));
    const large = Math.max(Math.abs(yMin), Math.abs(yMax));
    if (small / large >= 0.15) {
      const bound = large * (1 + headFactor);
      return [-bound, bound];
    }
  }

  if (yMin >= 0 && yMin <= span * 0.05) {
    return [-yMax * 0.12, yMax * (1 + headFactor)];
  }

  const pad = span * headFactor;
  return [yMin - pad, yMax + pad];
}

export function SignalPlot({ evaluated, complexMode, onComplexModeChange }: SignalPlotProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const crosshairLineRef = useRef<HTMLDivElement | null>(null);
  const crosshairDotRef = useRef<HTMLDivElement | null>(null);
  const crosshairPillRef = useRef<HTMLDivElement | null>(null);
  const ghostSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostPathRef = useRef<SVGPathElement | null>(null);
  const ghostAnimRef = useRef<Animation | null>(null);
  const lastDrawnStructureRef = useRef<string>('');
  const prevSnapshotRef = useRef<{
    evaluated: EvaluatedSignal;
    complexMode: 're-im' | 'mag-phase';
    xRange: [number, number];
    yRange: [number, number];
  } | null>(null);
  const focusIndexRef = useRef<number | null>(null);
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(true);
  const [showSampleTable, setShowSampleTable] = useState(false);
  const [lockAxes, setLockAxes] = useState(true);
  const [fitRevision, setFitRevision] = useState(0);
  const { theme } = useTheme();

  const hasValidSamples = !evaluated.error && evaluated.xValues.length > 0;

  // Re-baseline locked axes only when signal identity/domain/bounds/view-mode change (not on slider scrubs)
  const structureKey = `${evaluated.definition.domain}|${evaluated.definition.expression}|${evaluated.definition.tMin}|${evaluated.definition.tMax}|${evaluated.definition.nMin}|${evaluated.definition.nMax}|${complexMode}`;
  const lockedRangeRef = useRef<{ key: string; range: [number, number] | undefined }>({
    key: '',
    range: undefined,
  });

  if (hasValidSamples && lockedRangeRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRangeRef.current = {
      key: `${structureKey}|${fitRevision}`,
      range: computeStableYRange(evaluated, complexMode),
    };
  }

  const activeYRange = lockAxes ? lockedRangeRef.current.range : undefined;

  useEffect(() => {
    if (!hasValidSamples) {
      setLoadingPlot(false);
      if (plotlyRef.current && containerRef.current) {
        plotlyRef.current.purge(containerRef.current);
      }
      return;
    }

    let cancelled = false;
    const renderPlot = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !containerRef.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const prefersReducedMotion =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const stageEl = stageRef.current;
      const gdBefore = containerRef.current as PlotlyPlotDiv;
      const prevSnap = prevSnapshotRef.current;

      // Capture fading ghost trace of the previous curve before replacing the plot
      if (
        !prefersReducedMotion &&
        stageEl &&
        prevSnap &&
        prevSnap.evaluated !== evaluated &&
        ghostSvgRef.current &&
        ghostPathRef.current
      ) {
        const dragLayerBefore = gdBefore.querySelector('.nsewdrag') as HTMLElement | null;
        if (dragLayerBefore) {
          const stageRect = stageEl.getBoundingClientRect();
          const dragRect = dragLayerBefore.getBoundingClientRect();
          if (dragRect.width > 10 && dragRect.height > 10) {
            const pathD = buildGhostSvgPath(
              prevSnap.evaluated,
              prevSnap.complexMode,
              prevSnap.xRange,
              prevSnap.yRange,
              dragRect.width,
              dragRect.height
            );
            if (pathD) {
              const svg = ghostSvgRef.current;
              svg.style.left = `${dragRect.left - stageRect.left}px`;
              svg.style.top = `${dragRect.top - stageRect.top}px`;
              svg.style.width = `${dragRect.width}px`;
              svg.style.height = `${dragRect.height}px`;
              svg.setAttribute('viewBox', `0 0 ${dragRect.width.toFixed(1)} ${dragRect.height.toFixed(1)}`);
              ghostPathRef.current.setAttribute('d', pathD);
              ghostAnimRef.current?.cancel();
              ghostAnimRef.current = svg.animate([{ opacity: 0.42 }, { opacity: 0 }], {
                duration: 600,
                easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
                fill: 'forwards',
              });
            }
          }
        }
      }

      const gridColor = readCssToken('--plot-grid', '#c8d5d1');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const inputFill = readCssToken('--pen-input-fill', 'rgba(29, 78, 137, 0.11)');
      const outputPen = readCssToken('--pen-output', '#c8452b');

      const { definition, xValues, re, im, diracs, discontinuityIndices, isComplex } = evaluated;
      const traces: Record<string, unknown>[] = [];
      const shapes: Record<string, unknown>[] = [];
      const annotations: Record<string, unknown>[] = [];

      if (definition.domain === 'ct') {
        if (!isComplex) {
          const { x, y } = splitAtDiscontinuities(xValues, re, discontinuityIndices);
          traces.push({
            x,
            y,
            type: 'scatter',
            mode: 'lines',
            name: 'x(t)',
            connectgaps: false,
            fill: 'tozeroy',
            fillcolor: inputFill,
            hoverinfo: 'none',
            line: { color: inputPen, width: 2.5 },
          });
        } else if (complexMode === 're-im') {
          const reSplit = splitAtDiscontinuities(xValues, re, discontinuityIndices);
          const imSplit = splitAtDiscontinuities(xValues, im, discontinuityIndices);
          traces.push({
            x: reSplit.x,
            y: reSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: 'Re{x(t)}',
            connectgaps: false,
            fill: 'tozeroy',
            fillcolor: inputFill,
            hoverinfo: 'none',
            line: { color: inputPen, width: 2.5 },
          });
          traces.push({
            x: imSplit.x,
            y: imSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: 'Im{x(t)}',
            connectgaps: false,
            hoverinfo: 'none',
            line: { color: outputPen, width: 2, dash: 'dot' },
          });
        } else {
          const mag = re.map((r, i) => (Number.isFinite(r) && Number.isFinite(im[i]) ? Math.hypot(r, im[i]) : NaN));
          const phase = re.map((r, i) =>
            Number.isFinite(r) && Number.isFinite(im[i]) ? Math.atan2(im[i], r) : NaN
          );
          const magSplit = splitAtDiscontinuities(xValues, mag, discontinuityIndices);
          const phaseSplit = splitAtDiscontinuities(xValues, phase, discontinuityIndices);
          traces.push({
            x: magSplit.x,
            y: magSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '|x(t)|',
            connectgaps: false,
            fill: 'tozeroy',
            fillcolor: inputFill,
            hoverinfo: 'none',
            line: { color: inputPen, width: 2.5 },
          });
          traces.push({
            x: phaseSplit.x,
            y: phaseSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '∠x(t) (rad)',
            yaxis: 'y2',
            connectgaps: false,
            hoverinfo: 'none',
            line: { color: outputPen, width: 2, dash: 'dash' },
          });
        }

        // Draw symbolic Dirac impulses as vertical vermilion arrows
        for (const d of diracs) {
          shapes.push({
            type: 'line',
            x0: d.position,
            x1: d.position,
            y0: 0,
            y1: d.weight,
            line: { color: outputPen, width: 2.4 },
          });
          annotations.push({
            x: d.position,
            y: d.weight,
            ax: d.position,
            ay: 0,
            xref: 'x',
            yref: 'y',
            axref: 'x',
            ayref: 'y',
            showarrow: true,
            arrowhead: 2,
            arrowsize: 1.3,
            arrowwidth: 2.4,
            arrowcolor: outputPen,
            text: d.label,
            font: { color: outputPen, size: 12, family: 'JetBrains Mono, monospace' },
            yshift: d.weight >= 0 ? 13 : -15,
          });
        }
      } else {
        const buildStem = (vals: number[], name: string, color: string, offset = 0, symbol = 'circle') => {
          const stemX: Array<number | null> = [];
          const stemY: Array<number | null> = [];
          for (let i = 0; i < xValues.length; i++) {
            if (!Number.isFinite(vals[i])) continue;
            const xi = xValues[i] + offset;
            stemX.push(xi, xi, null);
            stemY.push(0, vals[i], null);
          }
          traces.push({
            x: stemX,
            y: stemY,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color, width: 2 },
          });
          traces.push({
            x: xValues.map((x) => x + offset),
            y: vals.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'markers',
            name,
            hoverinfo: 'none',
            marker: { color, size: 7.5, symbol },
          });
        };

        if (!isComplex) {
          buildStem(re, 'x[n]', inputPen);
        } else if (complexMode === 're-im') {
          buildStem(re, 'Re{x[n]}', inputPen, -0.08, 'circle');
          buildStem(im, 'Im{x[n]}', outputPen, 0.08, 'diamond');
        } else {
          const mag = re.map((r, i) => Math.hypot(r, im[i]));
          const phase = re.map((r, i) => Math.atan2(im[i], r));
          buildStem(mag, '|x[n]|', inputPen, -0.08, 'circle');
          traces.push({
            x: xValues,
            y: phase,
            type: 'scatter',
            mode: 'markers',
            name: '∠x[n] (rad)',
            yaxis: 'y2',
            hoverinfo: 'none',
            marker: { color: outputPen, size: 7.5, symbol: 'diamond' },
          });
        }
      }

      const xRange: [number, number] =
        definition.domain === 'ct' ? [definition.tMin, definition.tMax] : [definition.nMin - 0.5, definition.nMax + 0.5];

      const layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`,
        margin: {
          l: 62,
          r: isComplex && complexMode === 'mag-phase' ? 64 : 20,
          t: isComplex ? 44 : 26,
          b: 56,
        },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 14 },
        xaxis: {
          title: {
            text: definition.domain === 'ct' ? 't (time)' : 'n (sample index)',
            font: { size: 15, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 10,
          },
          range: xRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: definition.domain === 'ct' ? 'x(t)' : 'x[n]',
            font: { size: 15, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(activeYRange ? { range: activeYRange, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        ...(isComplex && complexMode === 'mag-phase'
          ? {
              yaxis2: {
                title: {
                  text: 'Phase (rad)',
                  font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: outputPen },
                },
                overlaying: 'y',
                side: 'right',
                showgrid: false,
                range: [-Math.PI - 0.3, Math.PI + 0.3],
                tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: outputPen },
              },
            }
          : {}),
        legend: { orientation: 'h', y: 1.14, x: 0, font: { family: 'Hanken Grotesk, sans-serif', size: 12.5 } },
        shapes,
        annotations,
        hovermode: false,
      };

      await Plotly.react(containerRef.current, traces as never[], layout as never, {
        responsive: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
      });
      if (cancelled || !containerRef.current) return;

      const gdAfter = containerRef.current as PlotlyPlotDiv;
      const renderedXRange: [number, number] = gdAfter._fullLayout?.xaxis?.range
        ? [gdAfter._fullLayout.xaxis.range[0], gdAfter._fullLayout.xaxis.range[1]]
        : xRange;
      const renderedYRange: [number, number] | undefined = gdAfter._fullLayout?.yaxis?.range
        ? [gdAfter._fullLayout.yaxis.range[0], gdAfter._fullLayout.yaxis.range[1]]
        : activeYRange;
      if (renderedYRange) {
        prevSnapshotRef.current = {
          evaluated,
          complexMode,
          xRange: renderedXRange,
          yRange: renderedYRange,
        };
      }

      // Quick left-to-right "pen draw" on first mount or substantial signal change (never on slider drag)
      if (!prefersReducedMotion && lastDrawnStructureRef.current !== structureKey) {
        lastDrawnStructureRef.current = structureKey;
        const scatterLayer = containerRef.current.querySelector('.scatterlayer') as SVGGElement | null;
        if (scatterLayer?.animate) {
          try {
            scatterLayer.animate(
              [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }],
              { duration: 500, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
            );
          } catch {
            // Skip gracefully if SVG clip-path animation is unsupported
          }
        }
      }
    };

    renderPlot();
    return () => {
      cancelled = true;
    };
  }, [evaluated, complexMode, theme, hasValidSamples, lockAxes, activeYRange, structureKey, fitRevision]);

  const hideCrosshair = useCallback(() => {
    if (crosshairLineRef.current) crosshairLineRef.current.style.opacity = '0';
    if (crosshairDotRef.current) crosshairDotRef.current.style.opacity = '0';
    if (crosshairPillRef.current) crosshairPillRef.current.style.opacity = '0';
  }, []);

  const showCrosshairAtIndex = useCallback(
    (idx: number) => {
      const stage = stageRef.current;
      const gd = containerRef.current as PlotlyPlotDiv | null;
      const lineEl = crosshairLineRef.current;
      const dotEl = crosshairDotRef.current;
      const pillEl = crosshairPillRef.current;
      if (!stage || !gd || !lineEl || !dotEl || !pillEl || !hasValidSamples) return;
      if (idx < 0 || idx >= evaluated.xValues.length) {
        hideCrosshair();
        return;
      }

      const dragLayer = gd.querySelector('.nsewdrag') as HTMLElement | null;
      if (!dragLayer) return;
      const stageRect = stage.getBoundingClientRect();
      const dragRect = dragLayer.getBoundingClientRect();
      if (dragRect.width <= 0 || dragRect.height <= 0) return;

      const fallbackX: [number, number] =
        evaluated.definition.domain === 'ct'
          ? [evaluated.definition.tMin, evaluated.definition.tMax]
          : [evaluated.definition.nMin - 0.5, evaluated.definition.nMax + 0.5];
      const xRange = gd._fullLayout?.xaxis?.range ?? fallbackX;
      const yRange = gd._fullLayout?.yaxis?.range ?? activeYRange;
      const xSpan = xRange[1] - xRange[0];
      if (!Number.isFinite(xSpan) || xSpan === 0) return;

      const xv = evaluated.xValues[idx];
      const fracX = (xv - xRange[0]) / xSpan;
      if (fracX < -0.02 || fracX > 1.02) {
        hideCrosshair();
        return;
      }

      const clampedFracX = Math.max(0, Math.min(1, fracX));
      const xPx = dragRect.left - stageRect.left + clampedFracX * dragRect.width;
      const topOffset = dragRect.top - stageRect.top;

      lineEl.style.top = `${topOffset}px`;
      lineEl.style.height = `${dragRect.height}px`;
      lineEl.style.transform = `translate3d(${xPx.toFixed(1)}px, 0, 0)`;
      lineEl.style.opacity = '1';

      const reVal = evaluated.re[idx];
      const imVal = evaluated.im[idx];
      const primaryY =
        evaluated.isComplex && complexMode === 'mag-phase' && Number.isFinite(reVal) && Number.isFinite(imVal)
          ? Math.hypot(reVal, imVal)
          : reVal;

      if (yRange && Number.isFinite(primaryY) && yRange[1] !== yRange[0]) {
        const fracY = (yRange[1] - primaryY) / (yRange[1] - yRange[0]);
        if (fracY >= 0 && fracY <= 1) {
          const yPx = topOffset + fracY * dragRect.height;
          dotEl.style.transform = `translate3d(${xPx.toFixed(1)}px, ${yPx.toFixed(1)}px, 0)`;
          dotEl.style.opacity = '1';
        } else {
          dotEl.style.opacity = '0';
        }
      } else {
        dotEl.style.opacity = '0';
      }

      const xText =
        evaluated.definition.domain === 'ct' ? `t = ${xv.toFixed(3)}` : `n = ${Math.round(xv)}`;
      let yText: string;
      if (!evaluated.isComplex) {
        yText = `${evaluated.definition.domain === 'ct' ? 'x(t)' : 'x[n]'} = ${formatCrosshairVal(reVal)}`;
      } else if (complexMode === 're-im') {
        const sign = imVal >= 0 ? '+' : '−';
        yText = `x = ${formatCrosshairVal(reVal)} ${sign} j${formatCrosshairVal(Math.abs(imVal))}`;
      } else {
        const mag = Number.isFinite(reVal) && Number.isFinite(imVal) ? Math.hypot(reVal, imVal) : NaN;
        const ph = Number.isFinite(reVal) && Number.isFinite(imVal) ? Math.atan2(imVal, reVal) : NaN;
        yText = `|x| = ${formatCrosshairVal(mag)} · ∠${formatCrosshairVal(ph)} rad`;
      }

      pillEl.textContent = `${xText}  |  ${yText}`;
      const pillW = pillEl.offsetWidth || 180;
      const pillX = Math.max(8, Math.min(xPx - pillW / 2, stageRect.width - pillW - 8));
      pillEl.style.transform = `translate3d(${pillX.toFixed(1)}px, 0, 0)`;
      pillEl.style.opacity = '1';
      focusIndexRef.current = idx;
    },
    [evaluated, complexMode, hasValidSamples, activeYRange, hideCrosshair]
  );

  // Keep keyboard-locked crosshair synced if expression/slider changes while focused
  useEffect(() => {
    if (stageRef.current === document.activeElement && focusIndexRef.current !== null && !loadingPlot) {
      showCrosshairAtIndex(Math.min(focusIndexRef.current, Math.max(0, evaluated.xValues.length - 1)));
    }
  }, [evaluated, complexMode, loadingPlot, showCrosshairAtIndex]);

  const handlePointerInspect = useCallback(
    (clientX: number) => {
      if (!hasValidSamples || loadingPlot) return;
      const gd = containerRef.current as PlotlyPlotDiv | null;
      if (!gd) return;
      const dragLayer = gd.querySelector('.nsewdrag') as HTMLElement | null;
      if (!dragLayer) return;
      const rect = dragLayer.getBoundingClientRect();
      if (rect.width <= 0 || clientX < rect.left || clientX > rect.right) {
        hideCrosshair();
        return;
      }
      const fallbackX: [number, number] =
        evaluated.definition.domain === 'ct'
          ? [evaluated.definition.tMin, evaluated.definition.tMax]
          : [evaluated.definition.nMin - 0.5, evaluated.definition.nMax + 0.5];
      const xRange = gd._fullLayout?.xaxis?.range ?? fallbackX;
      const targetX = xRange[0] + ((clientX - rect.left) / rect.width) * (xRange[1] - xRange[0]);
      const idx = findNearestSampleIndex(evaluated.xValues, targetX);
      if (idx >= 0) showCrosshairAtIndex(idx);
    },
    [hasValidSamples, loadingPlot, evaluated, showCrosshairAtIndex, hideCrosshair]
  );

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hasValidSamples || evaluated.xValues.length === 0) return;
    const total = evaluated.xValues.length;
    const step = e.shiftKey ? Math.max(1, Math.floor(total / 20)) : 1;
    let nextIdx = focusIndexRef.current ?? Math.floor(total / 2);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      nextIdx = Math.min(total - 1, nextIdx + step);
      showCrosshairAtIndex(nextIdx);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      nextIdx = Math.max(0, nextIdx - step);
      showCrosshairAtIndex(nextIdx);
    } else if (e.key === 'Home') {
      e.preventDefault();
      showCrosshairAtIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      showCrosshairAtIndex(total - 1);
    } else if (e.key === 'Escape') {
      focusIndexRef.current = null;
      hideCrosshair();
    }
  };

  const tableRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = evaluated.xValues.length;
    const step = Math.max(1, Math.floor(total / 12));
    const rows: Array<{ x: string; re: string; im: string }> = [];
    for (let i = 0; i < total && rows.length < 14; i += step) {
      rows.push({
        x: evaluated.definition.domain === 'ct' ? evaluated.xValues[i].toFixed(3) : String(evaluated.xValues[i]),
        re: Number.isFinite(evaluated.re[i]) ? evaluated.re[i].toFixed(4) : 'NaN',
        im: Number.isFinite(evaluated.im[i]) ? evaluated.im[i].toFixed(4) : 'NaN',
      });
    }
    return rows;
  }, [evaluated, hasValidSamples]);

  const handleExportPng = async () => {
    if (!plotlyRef.current || !containerRef.current || !hasValidSamples) return;
    await plotlyRef.current.downloadImage(containerRef.current, {
      format: 'png',
      width: 1200,
      height: 600,
      filename: `Seegnal-${evaluated.definition.id || 'signal'}`,
    });
  };

  const plotSummary = `${
    evaluated.definition.domain === 'ct' ? 'Continuous-time line plot' : 'Discrete-time stem plot'
  } of ${evaluated.definition.expression} with ${evaluated.xValues.length} samples${
    evaluated.diracs.length > 0 ? ` and ${evaluated.diracs.length} Dirac impulses` : ''
  }.`;

  const reactiveNote: { key: string; text: string } | null =
    evaluated.diracs.length > 0
      ? {
          key: 'dirac',
          text: 'Dirac impulses have infinite height — arrows mark area / weight!',
        }
      : evaluated.discontinuityIndices.length > 0
        ? {
            key: 'jump',
            text: 'line breaks & Gibbs overshoot happen at jump discontinuities — never fake slopes!',
          }
        : evaluated.effectiveSampleRate !== undefined &&
            evaluated.effectiveSampleRate < 35 &&
            /(sin|cos|sinc)\(/i.test(evaluated.definition.expression)
          ? {
              key: 'nyquist',
              text: 'low sample density — raise Points if fast ripples approach Nyquist!',
            }
          : null;

  return (
    <figure className="notebook-figure" aria-label={plotSummary}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
        }}
      >
        <div className="legend-items" style={{ minWidth: 0 }}>
          <span className="legend-swatch-item ui-sans" style={{ fontSize: '0.88rem' }}>
            <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
              <rect x="0" y="5" width="24" height="4" fill="var(--pen-input-fill)" />
              <line x1="0" y1="5" x2="24" y2="5" stroke="var(--pen-input)" strokeWidth="2.6" />
            </svg>
            <span>{evaluated.isComplex ? (complexMode === 're-im' ? 'Re{x}' : '|x|') : 'Input signal'}</span>
          </span>
          {(evaluated.isComplex || evaluated.diracs.length > 0) && (
            <span className="legend-swatch-item ui-sans" style={{ fontSize: '0.88rem' }}>
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="4 3" />
              </svg>
              <span>
                {evaluated.diracs.length > 0
                  ? 'Dirac δ(t) arrow'
                  : complexMode === 're-im'
                    ? 'Im{x}'
                    : '∠Phase (rad)'}
              </span>
            </span>
          )}
          {evaluated.effectiveSampleRate && (
            <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              fs ≈ {evaluated.effectiveSampleRate.toFixed(1)} Hz · {evaluated.xValues.length.toLocaleString()} pts
            </span>
          )}
          {evaluated.definition.domain === 'dt' && hasValidSamples && (
            <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              {evaluated.xValues.length} samples
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
          {evaluated.isComplex && (
            <div
              role="group"
              aria-label="Complex representation"
              style={{
                display: 'inline-flex',
                borderRadius: 'var(--r-sm)',
                overflow: 'hidden',
                border: '1px solid var(--border-strong)',
              }}
            >
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: 'none',
                  borderRadius: 0,
                  background: complexMode === 're-im' ? 'var(--pen-input-wash)' : 'transparent',
                  color: complexMode === 're-im' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onComplexModeChange('re-im')}
              >
                Re / Im
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: 'none',
                  borderRadius: 0,
                  background: complexMode === 'mag-phase' ? 'var(--pen-input-wash)' : 'transparent',
                  color: complexMode === 'mag-phase' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onComplexModeChange('mag-phase')}
              >
                |Mag| / ∠Phase
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={lockAxes}
            style={{
              background: lockAxes ? 'var(--pen-input-wash)' : undefined,
              borderColor: lockAxes ? 'var(--pen-input)' : undefined,
              color: lockAxes ? 'var(--pen-input)' : undefined,
            }}
            onClick={() => setLockAxes((v) => !v)}
            disabled={!hasValidSamples}
            title={
              lockAxes
                ? 'Axes stay fixed while dragging parameter sliders (click to allow auto-rescaling)'
                : 'Auto-scale Y-axis on every change (click to lock axes while scrubbing)'
            }
          >
            {lockAxes ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
            {lockAxes ? 'Lock Y' : 'Auto Y'}
          </button>

          {lockAxes && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setFitRevision((n) => n + 1)}
              disabled={!hasValidSamples}
              title="Re-fit locked Y-axis bounds to the current signal"
            >
              <Maximize2 size={14} aria-hidden="true" />
              Fit Y
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowSampleTable((v) => !v)}
            aria-expanded={showSampleTable}
            disabled={!hasValidSamples}
          >
            <Table size={14} aria-hidden="true" />
            {showSampleTable ? 'Hide table' : 'Sample table'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={handleExportPng}
            disabled={!hasValidSamples}
            title="Export plot as PNG"
          >
            <Download size={14} aria-hidden="true" />
            Export PNG
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="plot-stage"
        tabIndex={hasValidSamples ? 0 : undefined}
        aria-label={
          hasValidSamples
            ? 'Interactive signal plot. Hover, touch, or use Left and Right arrow keys to inspect t and x(t).'
            : undefined
        }
        onPointerMove={(e) => handlePointerInspect(e.clientX)}
        onPointerDown={(e) => handlePointerInspect(e.clientX)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && stageRef.current !== document.activeElement) {
            hideCrosshair();
          }
        }}
        onFocus={() => {
          if (!hasValidSamples || loadingPlot) return;
          const zeroIdx = findNearestSampleIndex(evaluated.xValues, 0);
          showCrosshairAtIndex(focusIndexRef.current ?? (zeroIdx >= 0 ? zeroIdx : 0));
        }}
        onBlur={() => {
          focusIndexRef.current = null;
          hideCrosshair();
        }}
        onKeyDown={handleStageKeyDown}
        style={{
          position: 'relative',
          width: '100%',
          height: 'clamp(340px, 54vh, 500px)',
          background: 'transparent',
        }}
      >
        {!hasValidSamples ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1.5rem',
              textAlign: 'center',
              color: 'var(--ink-secondary)',
              gap: '0.4rem',
              background: 'var(--paper-card)',
              border: '1px dashed var(--border-strong)',
              borderRadius: 'var(--r-sm)',
            }}
          >
            <strong style={{ color: 'var(--ink)' }}>
              {evaluated.error ? 'Expression needs a fix before plotting' : 'No samples in current range'}
            </strong>
            <span style={{ fontSize: '0.94rem', maxWidth: '46ch' }}>
              {evaluated.error?.hint ||
                evaluated.error?.message ||
                'Adjust t min / t max (or n min / n max) so the domain contains at least two points.'}
            </span>
          </div>
        ) : (
          <>
            {loadingPlot && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--ink-muted)',
                  fontSize: '0.95rem',
                }}
              >
                Loading interactive plot…
              </div>
            )}
            <div
              ref={containerRef}
              style={{ width: '100%', height: '100%', display: hasValidSamples ? 'block' : 'none' }}
            />
            <svg ref={ghostSvgRef} className="plot-ghost-svg" aria-hidden="true">
              <path
                ref={ghostPathRef}
                fill="none"
                stroke="var(--pen-input)"
                strokeWidth="2.1"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            </svg>
            {!loadingPlot && (
              <>
                <div ref={crosshairLineRef} className="plot-crosshair-line" aria-hidden="true" />
                <div ref={crosshairDotRef} className="plot-crosshair-dot" aria-hidden="true" />
                <div
                  ref={crosshairPillRef}
                  className="plot-crosshair-pill mono tabular"
                  role="status"
                  aria-live="polite"
                />
              </>
            )}
          </>
        )}
      </div>

      {reactiveNote && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={reactiveNote.key} text={reactiveNote.text} direction="up-left" />
        </div>
      )}

      {showSampleTable && hasValidSamples && (
        <div style={{ overflowX: 'auto' }}>
          <table className="ui-sans" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
            <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
              Sampled points for {evaluated.definition.expression} (showing {tableRows.length} representative samples)
            </caption>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                <th style={{ padding: '0.35rem 0.6rem' }}>{evaluated.definition.domain === 'ct' ? 't' : 'n'}</th>
                <th style={{ padding: '0.35rem 0.6rem' }}>{evaluated.isComplex ? 'Re{x}' : 'x'}</th>
                {evaluated.isComplex && <th style={{ padding: '0.35rem 0.6rem' }}>Im{'{x}'}</th>}
              </tr>
            </thead>
            <tbody className="mono tabular">
              {tableRows.map((row, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <td style={{ padding: '0.3rem 0.6rem' }}>{row.x}</td>
                  <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-input)' }}>{row.re}</td>
                  {evaluated.isComplex && <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-output-text)' }}>{row.im}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <figcaption className="figure-caption">
        <strong>Fig. 1:</strong>{' '}
        {evaluated.definition.domain === 'ct'
          ? `Continuous-time waveform x(t) = ${evaluated.definition.expression}`
          : `Discrete-time sequence x[n] = ${evaluated.definition.expression}`}
      </figcaption>
    </figure>
  );
}
