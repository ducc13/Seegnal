import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { CtftResult, SpectrumDisplayMode } from '../core/signal/ctft';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import { MarginNote } from './MarginNote';
import {
  buildGhostPathFromSeries,
  formatCrosshairVal,
  readCssToken,
  type PlotlyPlotDiv,
} from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface CtftPlotsProps {
  result: CtftResult;
  displayMode: SpectrumDisplayMode;
  onDisplayModeChange: (mode: SpectrumDisplayMode) => void;
  showAnalytic: boolean;
  onShowAnalyticChange: (show: boolean) => void;
}

function computeStableBounds(values: number[], extra: number[] = [], clampMaxAbs?: number): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  const push = (v: number) => {
    if (!Number.isFinite(v)) return;
    const clamped =
      clampMaxAbs !== undefined && Math.abs(v) > clampMaxAbs
        ? Math.sign(v) * clampMaxAbs
        : v;
    if (clamped < yMin) yMin = clamped;
    if (clamped > yMax) yMax = clamped;
  };
  for (const v of values) push(v);
  for (const v of extra) push(v);

  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1, 1];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.25 : yMin - pad, yMax + pad];
  }
  if (yMin < 0 && yMax > 0) {
    const small = Math.min(Math.abs(yMin), Math.abs(yMax));
    const large = Math.max(Math.abs(yMin), Math.abs(yMax));
    if (small / large >= 0.15) {
      const bound = large * 1.16;
      return [-bound, bound];
    }
  }
  if (yMin >= 0 && yMin <= span * 0.05) {
    return [-yMax * 0.12, yMax * 1.18];
  }
  const pad = span * 0.16;
  return [yMin - pad, yMax + pad];
}

export function CtftPlots({
  result,
  displayMode,
  onDisplayModeChange,
  showAnalytic,
  onShowAnalyticChange,
}: CtftPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const ghostSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostPathRef = useRef<SVGPathElement | null>(null);
  const ghostAnimRef = useRef<Animation | null>(null);

  const prevSpecSnapRef = useRef<{
    result: CtftResult;
    displayMode: SpectrumDisplayMode;
    freqValues: number[];
    yValues: number[];
    xRange: [number, number];
    yRange: [number, number];
  } | null>(null);

  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(true);
  const [fitRevision, setFitRevision] = useState(0);
  const [showTable, setShowTable] = useState(false);

  const { config } = result;
  const hasValidSamples =
    !result.error && result.tValues.length > 0 && result.freqValues.length > 0;

  const isOmega = config.freqUnit === 'omega';
  const unitFactor = isOmega ? 2 * Math.PI : 1;
  const freqRange = useMemo<[number, number]>(
    () => [config.fMin * unitFactor, config.fMax * unitFactor],
    [config.fMin, config.fMax, unitFactor]
  );
  const timeRange = useMemo<[number, number]>(
    () => [Math.min(config.tMin, config.tMax), Math.max(config.tMin, config.tMax)],
    [config.tMin, config.tMax]
  );

  // Structural key omits parameter slider values so scrubbing keeps Y axes locked
  const structureKey = `${config.expression}|${config.tMin}|${config.tMax}|${config.numSamples}|${config.freqUnit}|${config.fMin}|${config.fMax}|${displayMode}|${showAnalytic}`;

  const stableBounds = useMemo(() => {
    if (!hasValidSamples) {
      return {
        timeY: [-1.2, 1.2] as [number, number],
        specY: [-0.2, 1.4] as [number, number],
      };
    }
    const timeExtras: number[] = [
      ...(result.xIsComplex ? result.xIm : []),
      ...result.xDiracs.flatMap((d) => [0, d.weight]),
    ];
    const timeY = computeStableBounds(result.xRe, timeExtras);

    const numPeak = Math.max(1, result.peakMag);
    const analyticPoleCap = Math.max(2.5 * numPeak, 12);
    const useAnalyticOverlay = Boolean(result.analytic && showAnalytic);

    if (displayMode === 'mag-phase') {
      const specExtras: number[] = [];
      if (useAnalyticOverlay && result.analytic) {
        for (const v of result.analytic.mag) {
          if (Number.isFinite(v) && v <= analyticPoleCap) specExtras.push(v);
        }
        for (const d of result.analytic.spectralDiracs) {
          specExtras.push(0, d.mag);
        }
      }
      const specY = computeStableBounds(result.numMag, specExtras);
      return { timeY, specY };
    }

    const specExtras: number[] = [...result.numIm];
    if (useAnalyticOverlay && result.analytic) {
      for (const v of result.analytic.re) {
        if (Number.isFinite(v) && Math.abs(v) <= analyticPoleCap) specExtras.push(v);
      }
      for (const v of result.analytic.im) {
        if (Number.isFinite(v) && Math.abs(v) <= analyticPoleCap) specExtras.push(v);
      }
      for (const d of result.analytic.spectralDiracs) {
        specExtras.push(0, d.re, d.im);
      }
    }
    const specY = computeStableBounds(result.numRe, specExtras);
    return { timeY, specY };
  }, [hasValidSamples, result, displayMode, showAnalytic]);

  const lockedRef = useRef<{
    key: string;
    timeY: [number, number];
    specY: [number, number];
  }>({
    key: '',
    timeY: [-1.2, 1.2],
    specY: [-0.2, 1.4],
  });

  if (hasValidSamples && lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      timeY: stableBounds.timeY,
      specY: stableBounds.specY,
    };
  }

  const primarySpecY = displayMode === 'mag-phase' ? result.numMag : result.numRe;

  const formatTimeReadout = useCallback(
    (idx: number) => {
      const t = result.tValues[idx];
      const xr = result.xRe[idx];
      const xi = result.xIm[idx];
      if (!result.xIsComplex) {
        return `t = ${t.toFixed(3)}  |  x(t) = ${formatCrosshairVal(xr)}`;
      }
      const sign = xi >= 0 ? '+' : '−';
      return `t = ${t.toFixed(3)}  |  x(t) = ${formatCrosshairVal(xr)} ${sign} j${formatCrosshairVal(Math.abs(xi))}`;
    },
    [result.tValues, result.xRe, result.xIm, result.xIsComplex]
  );

  const formatSpecReadout = useCallback(
    (idx: number) => {
      const fv = result.freqValues[idx];
      const fLabel = isOmega ? `ω = ${fv.toFixed(2)} rad/s` : `f = ${fv.toFixed(3)} Hz`;
      if (displayMode === 'mag-phase') {
        const mag = result.numMag[idx];
        const ph = result.numPhase[idx];
        const phText = Number.isFinite(ph) ? `${ph.toFixed(2)} rad` : '—';
        return `${fLabel}  |  |X| = ${formatCrosshairVal(mag)} · ∠${phText}`;
      }
      const xr = result.numRe[idx];
      const xi = result.numIm[idx];
      const sign = xi >= 0 ? '+' : '−';
      return `${fLabel}  |  X = ${formatCrosshairVal(xr)} ${sign} j${formatCrosshairVal(Math.abs(xi))}`;
    },
    [result.freqValues, result.numMag, result.numPhase, result.numRe, result.numIm, isOmega, displayMode]
  );

  const formatPhaseReadout = useCallback(
    (idx: number) => {
      const fv = result.freqValues[idx];
      const fLabel = isOmega ? `ω = ${fv.toFixed(2)} rad/s` : `f = ${fv.toFixed(3)} Hz`;
      const ph = result.numPhase[idx];
      return `${fLabel}  |  ∠X = ${Number.isFinite(ph) ? `${ph.toFixed(3)} rad` : '— (|X| ≈ 0)'}`;
    },
    [result.freqValues, result.numPhase, isOmega]
  );

  const timeCrosshair = usePlotCrosshair({
    xValues: result.tValues,
    primaryYValues: result.xRe,
    fallbackXRange: timeRange,
    fallbackYRange: lockAxes ? lockedRef.current.timeY : undefined,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatTimeReadout,
  });

  const specCrosshair = usePlotCrosshair({
    xValues: result.freqValues,
    primaryYValues: primarySpecY,
    fallbackXRange: freqRange,
    fallbackYRange: lockAxes ? lockedRef.current.specY : undefined,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatSpecReadout,
  });

  const phaseCrosshair = usePlotCrosshair({
    xValues: result.freqValues,
    primaryYValues: result.numPhase,
    fallbackXRange: freqRange,
    fallbackYRange: [-Math.PI - 0.35, Math.PI + 0.35],
    hasValidSamples: hasValidSamples && displayMode === 'mag-phase',
    loadingPlot,
    formatReadout: formatPhaseReadout,
  });

  const fig1Ref = timeCrosshair.plotRef;
  const fig2Ref = specCrosshair.plotRef;
  const fig3Ref = phaseCrosshair.plotRef;

  useEffect(() => {
    if (!hasValidSamples) {
      setLoadingPlot(false);
      if (plotlyRef.current) {
        if (fig1Ref.current) plotlyRef.current.purge(fig1Ref.current);
        if (fig2Ref.current) plotlyRef.current.purge(fig2Ref.current);
        if (fig3Ref.current) plotlyRef.current.purge(fig3Ref.current);
      }
      return;
    }

    let cancelled = false;
    const renderAll = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !fig1Ref.current || !fig2Ref.current) return;
      if (displayMode === 'mag-phase' && !fig3Ref.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const prefersReducedMotion =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const prevSnap = prevSpecSnapRef.current;
      const stage2El = specCrosshair.stageRef.current;
      const gd2Before = fig2Ref.current as PlotlyPlotDiv;

      // Capture fading ghost trace of Fig. 2 spectrum when parameters or expression change
      if (
        !prefersReducedMotion &&
        stage2El &&
        prevSnap &&
        prevSnap.result !== result &&
        prevSnap.displayMode === displayMode &&
        ghostSvgRef.current &&
        ghostPathRef.current
      ) {
        const dragLayerBefore = gd2Before.querySelector('.nsewdrag') as HTMLElement | null;
        if (dragLayerBefore) {
          const stageRect = stage2El.getBoundingClientRect();
          const dragRect = dragLayerBefore.getBoundingClientRect();
          if (dragRect.width > 10 && dragRect.height > 10) {
            const pathD = buildGhostPathFromSeries({
              domain: 'ct',
              xValues: prevSnap.freqValues,
              yValues: prevSnap.yValues,
              discontinuityIndices: [],
              xRange: prevSnap.xRange,
              yRange: prevSnap.yRange,
              width: dragRect.width,
              height: dragRect.height,
            });
            if (pathD) {
              const svg = ghostSvgRef.current;
              svg.style.left = `${dragRect.left - stageRect.left}px`;
              svg.style.top = `${dragRect.top - stageRect.top}px`;
              svg.style.width = `${dragRect.width}px`;
              svg.style.height = `${dragRect.height}px`;
              svg.setAttribute('viewBox', `0 0 ${dragRect.width.toFixed(1)} ${dragRect.height.toFixed(1)}`);
              ghostPathRef.current.setAttribute('d', pathD);
              ghostAnimRef.current?.cancel();
              ghostAnimRef.current = svg.animate([{ opacity: 0.4 }, { opacity: 0 }], {
                duration: 600,
                easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
                fill: 'forwards',
              });
            }
          }
        }
      }

      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const inputFill = readCssToken('--pen-input-fill', 'rgba(29, 78, 137, 0.11)');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const outputFill =
        theme === 'light' ? 'rgba(217, 65, 38, 0.08)' : 'rgba(255, 107, 74, 0.11)';
      const refCurve = readCssToken('--ref-curve', '#4a5568');
      const cardFill =
        theme === 'light' ? 'rgba(251, 250, 247, 0.92)' : 'rgba(34, 37, 40, 0.92)';

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;

      // ---- Fig 1: Time-Domain Signal x(t) ----
      const fig1Traces: Record<string, unknown>[] = [];
      const fig1Shapes: Record<string, unknown>[] = [];
      const fig1Annotations: Record<string, unknown>[] = [];

      const xReSplit = splitAtDiscontinuities(
        result.tValues,
        result.xRe,
        result.xDiscontinuityIndices
      );
      fig1Traces.push({
        x: xReSplit.x,
        y: xReSplit.y,
        type: 'scatter',
        mode: 'lines',
        name: result.xIsComplex ? 'Re{x(t)}' : 'x(t)',
        connectgaps: false,
        fill: 'tozeroy',
        fillcolor: inputFill,
        line: { color: inputPen, width: 2.4 },
      });

      if (result.xIsComplex) {
        const xImSplit = splitAtDiscontinuities(
          result.tValues,
          result.xIm,
          result.xDiscontinuityIndices
        );
        fig1Traces.push({
          x: xImSplit.x,
          y: xImSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'Im{x(t)}',
          connectgaps: false,
          line: { color: outputPen, width: 1.9, dash: 'dot' },
        });
      }

      for (const d of result.xDiracs) {
        fig1Shapes.push({
          type: 'line',
          x0: d.position,
          x1: d.position,
          y0: 0,
          y1: d.weight,
          line: { color: outputPen, width: 2.2 },
        });
        fig1Annotations.push({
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
          arrowsize: 1.25,
          arrowwidth: 2.2,
          arrowcolor: outputPen,
          text: d.label,
          font: { color: outputPen, size: 11.5, family: 'JetBrains Mono, monospace' },
          yshift: d.weight >= 0 ? 12 : -14,
        });
      }

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 18, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: 't (time window)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: timeRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'x(t)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: lockedRef.current.timeY, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes: fig1Shapes,
        annotations: fig1Annotations,
        hovermode: false,
      };

      // ---- Fig 2: Spectrum Magnitude / Re & Im ----
      const fig2Traces: Record<string, unknown>[] = [];
      const fig2Shapes: Record<string, unknown>[] = [];
      const fig2Annotations: Record<string, unknown>[] = [];

      const useAnalytic = Boolean(result.analytic && showAnalytic);
      const specAxisLabel = isOmega ? 'ω (rad/s)' : 'f (Hz)';
      const specSymbol = isOmega ? 'X(jω)' : 'X(f)';

      if (displayMode === 'mag-phase') {
        fig2Traces.push({
          x: result.freqValues,
          y: result.numMag,
          type: 'scatter',
          mode: 'lines',
          name: `|${specSymbol}| (numerical)`,
          fill: 'tozeroy',
          fillcolor: outputFill,
          line: { color: outputPen, width: 2.5 },
        });

        if (useAnalytic && result.analytic) {
          const aMagSplit = splitAtDiscontinuities(
            result.freqValues,
            result.analytic.mag,
            result.analytic.magDiscontinuityIndices
          );
          fig2Traces.push({
            x: aMagSplit.x,
            y: aMagSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: `|${specSymbol}| (analytic)`,
            connectgaps: false,
            line: { color: refCurve, width: 2.1, dash: 'dash' },
          });

          for (const d of result.analytic.spectralDiracs) {
            const pos = d.positionHz * unitFactor;
            if (pos < freqRange[0] || pos > freqRange[1]) continue;
            fig2Shapes.push({
              type: 'line',
              x0: pos,
              x1: pos,
              y0: 0,
              y1: d.mag,
              line: { color: inkColor, width: 2.2 },
            });
            fig2Annotations.push({
              x: pos,
              y: d.mag,
              ax: pos,
              ay: 0,
              xref: 'x',
              yref: 'y',
              axref: 'x',
              ayref: 'y',
              showarrow: true,
              arrowhead: 2,
              arrowsize: 1.25,
              arrowwidth: 2.2,
              arrowcolor: inkColor,
              text: isOmega ? d.labelOmega : d.labelHz,
              font: { color: inkColor, size: 11.5, family: 'JetBrains Mono, monospace' },
              bgcolor: cardFill,
              bordercolor: gridColor,
              borderwidth: 1,
              borderpad: 3,
              yshift: 16,
            });
          }
        }
      } else {
        fig2Traces.push({
          x: result.freqValues,
          y: result.numRe,
          type: 'scatter',
          mode: 'lines',
          name: `Re{${specSymbol}} (numerical)`,
          fill: 'tozeroy',
          fillcolor: inputFill,
          line: { color: inputPen, width: 2.4 },
        });
        fig2Traces.push({
          x: result.freqValues,
          y: result.numIm,
          type: 'scatter',
          mode: 'lines',
          name: `Im{${specSymbol}} (numerical)`,
          line: { color: outputPen, width: 2.1, dash: 'dot' },
        });

        if (useAnalytic && result.analytic) {
          const aReSplit = splitAtDiscontinuities(
            result.freqValues,
            result.analytic.re,
            result.analytic.reImDiscontinuityIndices
          );
          const aImSplit = splitAtDiscontinuities(
            result.freqValues,
            result.analytic.im,
            result.analytic.reImDiscontinuityIndices
          );
          fig2Traces.push({
            x: aReSplit.x,
            y: aReSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: `Re{${specSymbol}} (analytic)`,
            connectgaps: false,
            line: { color: refCurve, width: 2, dash: 'dash' },
          });
          if (result.analytic.im.some((v) => Number.isFinite(v) && Math.abs(v) > 1e-7)) {
            fig2Traces.push({
              x: aImSplit.x,
              y: aImSplit.y,
              type: 'scatter',
              mode: 'lines',
              name: `Im{${specSymbol}} (analytic)`,
              connectgaps: false,
              line: { color: refCurve, width: 1.6, dash: 'longdashdot' },
            });
          }

          for (const d of result.analytic.spectralDiracs) {
            const pos = d.positionHz * unitFactor;
            if (pos < freqRange[0] || pos > freqRange[1]) continue;
            const arrowVal = Math.abs(d.re) >= Math.abs(d.im) ? d.re : d.im;
            if (Math.abs(arrowVal) < 1e-9) continue;
            fig2Shapes.push({
              type: 'line',
              x0: pos,
              x1: pos,
              y0: 0,
              y1: arrowVal,
              line: { color: inkColor, width: 2.2 },
            });
            fig2Annotations.push({
              x: pos,
              y: arrowVal,
              ax: pos,
              ay: 0,
              xref: 'x',
              yref: 'y',
              axref: 'x',
              ayref: 'y',
              showarrow: true,
              arrowhead: 2,
              arrowsize: 1.25,
              arrowwidth: 2.2,
              arrowcolor: inkColor,
              text: isOmega ? d.labelOmega : d.labelHz,
              font: { color: inkColor, size: 11.5, family: 'JetBrains Mono, monospace' },
              bgcolor: cardFill,
              bordercolor: gridColor,
              borderwidth: 1,
              borderpad: 3,
              yshift: arrowVal >= 0 ? 16 : -16,
            });
          }
        }
      }

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 18, b: 48 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: specAxisLabel,
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: freqRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: displayMode === 'mag-phase' ? `|${specSymbol}|` : specSymbol,
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: lockedRef.current.specY, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes: fig2Shapes,
        annotations: fig2Annotations,
        hovermode: false,
      };

      const plotCfg = {
        responsive: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
      };

      const tasks: Array<Promise<unknown>> = [
        Plotly.react(fig1Ref.current, fig1Traces as never[], fig1Layout as never, plotCfg as never),
        Plotly.react(fig2Ref.current, fig2Traces as never[], fig2Layout as never, plotCfg as never),
      ];

      if (displayMode === 'mag-phase' && fig3Ref.current) {
        const fig3Traces: Record<string, unknown>[] = [];
        const numPhSplit = splitAtDiscontinuities(
          result.freqValues,
          result.numPhase,
          result.numPhaseBreakIndices
        );
        fig3Traces.push({
          x: numPhSplit.x,
          y: numPhSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: `∠${specSymbol} (numerical)`,
          connectgaps: false,
          line: { color: outputPen, width: 2.2 },
        });

        if (useAnalytic && result.analytic) {
          const aPhSplit = splitAtDiscontinuities(
            result.freqValues,
            result.analytic.phase,
            result.analytic.phaseBreakIndices
          );
          fig3Traces.push({
            x: aPhSplit.x,
            y: aPhSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: `∠${specSymbol} (analytic)`,
            connectgaps: false,
            line: { color: refCurve, width: 1.9, dash: 'dash' },
          });
        }

        const fig3Layout: Record<string, unknown> = {
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          uirevision: uiRev,
          margin: { l: 60, r: 18, t: 14, b: 48 },
          font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
          showlegend: false,
          xaxis: {
            title: {
              text: specAxisLabel,
              font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
              standoff: 8,
            },
            range: freqRange,
            autorange: false,
            gridcolor: gridColor,
            zerolinecolor: inkColor,
            zerolinewidth: 1.4,
            tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
          },
          yaxis: {
            title: {
              text: `∠${specSymbol} (rad)`,
              font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
              standoff: 8,
            },
            range: [-Math.PI - 0.35, Math.PI + 0.35],
            autorange: false,
            tickvals: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
            ticktext: ['−π', '−π/2', '0', 'π/2', 'π'],
            gridcolor: gridColor,
            zerolinecolor: inkColor,
            zerolinewidth: 1.4,
            tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
          },
          hovermode: false,
        };

        tasks.push(
          Plotly.react(fig3Ref.current, fig3Traces as never[], fig3Layout as never, plotCfg as never)
        );
      }

      await Promise.all(tasks);
      if (cancelled || !fig2Ref.current) return;

      const gd2After = fig2Ref.current as PlotlyPlotDiv;
      const renderedX: [number, number] = gd2After._fullLayout?.xaxis?.range
        ? [gd2After._fullLayout.xaxis.range[0], gd2After._fullLayout.xaxis.range[1]]
        : freqRange;
      const renderedY: [number, number] = gd2After._fullLayout?.yaxis?.range
        ? [gd2After._fullLayout.yaxis.range[0], gd2After._fullLayout.yaxis.range[1]]
        : lockedRef.current.specY;
      prevSpecSnapRef.current = {
        result,
        displayMode,
        freqValues: result.freqValues,
        yValues: primarySpecY,
        xRange: renderedX,
        yRange: renderedY,
      };
    };

    renderAll();
    return () => {
      cancelled = true;
    };
  }, [
    hasValidSamples,
    result,
    displayMode,
    showAnalytic,
    theme,
    lockAxes,
    fitRevision,
    structureKey,
    timeRange,
    freqRange,
    isOmega,
    unitFactor,
    primarySpecY,
    fig1Ref,
    fig2Ref,
    fig3Ref,
    specCrosshair.stageRef,
  ]);

  const handleExportPng = async () => {
    if (!plotlyRef.current || !fig2Ref.current || !hasValidSamples) return;
    await plotlyRef.current.downloadImage(fig2Ref.current, {
      format: 'png',
      width: 1200,
      height: 600,
      filename: `Seegnal-ctft-${config.id || 'spectrum'}`,
    });
  };

  const sampleRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = result.freqValues.length;
    const step = Math.max(1, Math.floor(total / 12));
    const rows: Array<{ f: string; numMag: string; phase: string; analyticMag?: string }> = [];
    for (let i = 0; i < total && rows.length < 14; i += step) {
      rows.push({
        f: result.freqValues[i].toFixed(isOmega ? 2 : 3),
        numMag: formatCrosshairVal(result.numMag[i]),
        phase: Number.isFinite(result.numPhase[i]) ? result.numPhase[i].toFixed(3) : '—',
        analyticMag: result.analytic ? formatCrosshairVal(result.analytic.mag[i]) : undefined,
      });
    }
    return rows;
  }, [hasValidSamples, result, isOmega]);

  const specSymbol = isOmega ? 'X(jω)' : 'X(f)';
  const freqUnitLabel = isOmega ? 'rad/s' : 'Hz';

  const reactiveNote: { key: string; text: string } | null =
    result.analytic?.hasSpectralImpulses
      ? {
          key: 'spectral-dirac',
          text: 'finite window turns pure spectral δ impulses into finite sinc lobes!',
        }
      : result.isTruncatedWarning
        ? {
            key: 'truncation',
            text: 'chopping off x(t) tails causes Gibbs ripples & leakage in X!',
          }
        : result.isAliasedWarning
          ? {
              key: 'alias',
              text: 'frequency exceeds fs/2 — numerical integral is wrapping (aliasing)!',
            }
          : result.xDiracs.length > 0
            ? {
                key: 'time-dirac',
                text: 'δ(t − t₀) has flat spectrum |X| = 1 across ALL frequencies!',
              }
            : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Fig. 1: Time-Domain Signal x(t) */}
      <figure className="notebook-figure" aria-label={`Fig. 1: Time-domain signal x(t) = ${config.expression}`}>
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
                <rect x="0" y="5" width="24" height="4" fill="var(--pen-input-fill)" />
                <line x1="0" y1="5" x2="24" y2="5" stroke="var(--pen-input)" strokeWidth="2.4" />
              </svg>
              <span>{result.xIsComplex ? 'Re{x(t)}' : 'x(t)'}</span>
            </span>
            {(result.xIsComplex || result.xDiracs.length > 0) && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="4 3" />
                </svg>
                <span>{result.xDiracs.length > 0 ? 'Dirac δ(t)' : 'Im{x(t)}'}</span>
              </span>
            )}
            {hasValidSamples && (
              <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                t ∈ [{timeRange[0]}, {timeRange[1]}] · {result.tValues.length.toLocaleString()} pts (fs ≈ {result.effectiveSampleRate.toFixed(1)} Hz)
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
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
            >
              {lockAxes ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
              {lockAxes ? 'Lock Y' : 'Auto Y'}
            </button>
            {lockAxes && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setFitRevision((v) => v + 1)}
                disabled={!hasValidSamples}
              >
                <Maximize2 size={14} aria-hidden="true" />
                Fit Y
              </button>
            )}
          </div>
        </div>

        <div
          ref={timeCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label={
            hasValidSamples
              ? 'Interactive time-domain signal plot. Hover, touch, or use Left and Right arrow keys to inspect t and x(t).'
              : undefined
          }
          {...timeCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(195px, 24vh, 240px)' }}
        >
          {!hasValidSamples ? (
            <div
              style={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem',
                textAlign: 'center',
                background: 'var(--paper-card)',
                border: '1px dashed var(--border-strong)',
                borderRadius: 'var(--r-sm)',
                color: 'var(--ink-secondary)',
              }}
            >
              <strong style={{ color: 'var(--ink)' }}>Fix expression syntax to compute CTFT</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message || 'Check time/frequency bounds.'}
              </span>
            </div>
          ) : (
            <>
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={timeCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={timeCrosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
                  <div
                    ref={timeCrosshair.pillRef}
                    className="plot-crosshair-pill mono tabular"
                    role="status"
                    aria-live="polite"
                  />
                </>
              )}
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Time-domain input <code className="mono">x(t) = {config.expression}</code> over the
          integration window <code className="mono">t ∈ [{timeRange[0]}, {timeRange[1]}]</code>.
        </figcaption>
      </figure>

      {/* Fig. 2: CTFT Spectrum */}
      <figure className="notebook-figure" aria-label={`Fig. 2: CTFT spectrum ${specSymbol}`}>
        <div className="legend-strip">
          <div className="legend-items">
            {displayMode === 'mag-phase' ? (
              <span className="legend-swatch-item">
                <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
                  <rect x="0" y="5" width="24" height="4" fill="var(--pen-output-wash)" />
                  <line x1="0" y1="5" x2="24" y2="5" stroke="var(--pen-output)" strokeWidth="2.5" />
                </svg>
                <span>|{specSymbol}| (numerical approx.)</span>
              </span>
            ) : (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.4" />
                  </svg>
                  <span>Re{'{' + specSymbol + '}'}</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="3 3" />
                  </svg>
                  <span>Im{'{' + specSymbol + '}'}</span>
                </span>
              </>
            )}

            {result.analytic && showAnalytic && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="2.1" strokeDasharray="5 3" />
                </svg>
                <span>Analytic CTFT pair</span>
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
            <div
              role="group"
              aria-label="Spectrum display mode"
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
                  background: displayMode === 'mag-phase' ? 'var(--pen-input-wash)' : 'transparent',
                  color: displayMode === 'mag-phase' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onDisplayModeChange('mag-phase')}
              >
                |Mag| &amp; ∠Phase
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: 'none',
                  borderRadius: 0,
                  background: displayMode === 're-im' ? 'var(--pen-input-wash)' : 'transparent',
                  color: displayMode === 're-im' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onDisplayModeChange('re-im')}
              >
                Re / Im
              </button>
            </div>

            {result.analytic && (
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={showAnalytic}
                style={{
                  background: showAnalytic ? 'var(--pen-highlight)' : undefined,
                  borderColor: showAnalytic ? 'var(--pen-highlight-border)' : undefined,
                }}
                onClick={() => onShowAnalyticChange(!showAnalytic)}
              >
                Analytic pair
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowTable((v) => !v)}
              aria-expanded={showTable}
              disabled={!hasValidSamples}
            >
              <Table size={14} aria-hidden="true" />
              {showTable ? 'Hide table' : 'Sample table'}
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={handleExportPng}
              disabled={!hasValidSamples}
              title="Export CTFT spectrum plot as PNG"
            >
              <Download size={14} aria-hidden="true" />
              Export PNG
            </button>
          </div>
        </div>

        <div
          ref={specCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label={
            hasValidSamples
              ? 'Interactive CTFT spectrum plot. Hover, touch, or use Left and Right arrow keys to inspect frequency values.'
              : undefined
          }
          {...specCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(245px, 33vh, 320px)' }}
        >
          {hasValidSamples && (
            <>
              <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
              <svg ref={ghostSvgRef} className="plot-ghost-svg" aria-hidden="true">
                <path
                  ref={ghostPathRef}
                  fill="none"
                  stroke={displayMode === 'mag-phase' ? 'var(--pen-output)' : 'var(--pen-input)'}
                  strokeWidth="2.1"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
              </svg>
              {!loadingPlot && (
                <>
                  <div ref={specCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div
                    ref={specCrosshair.dotRef}
                    className={`plot-crosshair-dot${displayMode === 'mag-phase' ? ' is-output' : ''}`}
                    aria-hidden="true"
                  />
                  <div
                    ref={specCrosshair.pillRef}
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

        {hasValidSamples && (
          <div className="signal-props-strip" aria-label="CTFT spectral properties and Parseval check">
            <span className="signal-prop-item">
              <span className="signal-prop-label">DC X(0)</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.dcValue.mag)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Peak |X|</span>
              <span className="signal-prop-val">
                {formatCrosshairVal(result.peakMag)} @ {result.peakFreq.toFixed(2)} {freqUnitLabel}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Time energy</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.timeRegularEnergy)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Spectrum energy</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.freqWindowEnergy)}</span>
            </span>
            <span className="signal-prop-badge">
              {result.analytic ? 'Analytic pair matched' : 'Numerical window only'}
            </span>
            <span className="signal-prop-note mono tabular">
              Finite-window trapz (t ∈ [{timeRange[0]}, {timeRange[1]}])
              {result.xDiracs.length > 0 ? ' · δ energy excluded' : ''}
            </span>
          </div>
        )}

        {showTable && hasValidSamples && (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-sans" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
              <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                Representative CTFT spectrum samples ({sampleRows.length} points)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>{isOmega ? 'ω (rad/s)' : 'f (Hz)'}</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>|{specSymbol}| (approx.)</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>∠{specSymbol} (rad)</th>
                  {result.analytic && <th style={{ padding: '0.35rem 0.6rem' }}>|{specSymbol}| (analytic)</th>}
                </tr>
              </thead>
              <tbody className="mono tabular">
                {sampleRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.f}</td>
                    <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-output-text)' }}>{row.numMag}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.phase}</td>
                    {result.analytic && <td style={{ padding: '0.3rem 0.6rem', color: 'var(--ink-secondary)' }}>{row.analyticMag}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Finite-window numerical approximation of{' '}
          <code className="mono">{specSymbol} = ∫ x(t) e^{isOmega ? '-jωt' : '-j2πft'} dt</code> over{' '}
          <code className="mono">t ∈ [{timeRange[0]}, {timeRange[1]}]</code>
          {result.analytic && showAnalytic
            ? ' compared against the infinite-horizon closed-form CTFT pair (dashed).'
            : '. Finite-window truncation spreads infinite-duration signals via sinc convolution.'}
        </figcaption>
      </figure>

      {/* Fig. 3: Phase Spectrum (shown in Mag & Phase mode) */}
      {displayMode === 'mag-phase' && (
        <figure className="notebook-figure" aria-label={`Fig. 3: Phase spectrum ∠${specSymbol}`}>
          <div className="legend-strip">
            <div className="legend-items">
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
                </svg>
                <span>∠{specSymbol} (numerical, rad)</span>
              </span>
              {result.analytic && showAnalytic && (
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.9" strokeDasharray="5 3" />
                  </svg>
                  <span>∠{specSymbol} (analytic)</span>
                </span>
              )}
            </div>
            <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Masked where |X| ≈ 0; breaks across ±π wraps
            </span>
          </div>

          <div
            ref={phaseCrosshair.stageRef}
            className="plot-stage"
            tabIndex={hasValidSamples ? 0 : undefined}
            aria-label={
              hasValidSamples
                ? 'Interactive CTFT phase plot. Hover, touch, or use Left and Right arrow keys to inspect phase in radians.'
                : undefined
            }
            {...phaseCrosshair.stageHandlers}
            style={{ position: 'relative', width: '100%', height: 'clamp(185px, 23vh, 225px)' }}
          >
            {hasValidSamples && (
              <>
                <div ref={fig3Ref} style={{ width: '100%', height: '100%' }} />
                {!loadingPlot && (
                  <>
                    <div ref={phaseCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                    <div ref={phaseCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
                    <div
                      ref={phaseCrosshair.pillRef}
                      className="plot-crosshair-pill mono tabular"
                      role="status"
                      aria-live="polite"
                    />
                  </>
                )}
              </>
            )}
          </div>

          <figcaption className="figure-caption">
            <strong>Fig. 3:</strong> Wrapped phase <code className="mono">∠{specSymbol} ∈ [−π, π]</code>. Phase is hidden
            where <code className="mono">|{specSymbol}| ≈ 0</code> to prevent floating-point noise spikes.
          </figcaption>
        </figure>
      )}
    </div>
  );
}
