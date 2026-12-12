import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { DtftDisplayMode, DtftResult } from '../core/signal/dtft';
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

interface DtftPlotsProps {
  result: DtftResult;
  displayMode: DtftDisplayMode;
  onDisplayModeChange: (mode: DtftDisplayMode) => void;
  showAnalytic: boolean;
  onShowAnalyticChange: (show: boolean) => void;
  showDftOverlay: boolean;
  onShowDftOverlayChange: (show: boolean) => void;
}

function computeStableBounds(values: number[], extra: number[] = []): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of values) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  for (const v of extra) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1, 1];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.2 : yMin - pad, yMax + pad];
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

function buildStemCoords(
  xs: number[],
  ys: number[]
): { x: Array<number | null>; y: Array<number | null> } {
  const x: Array<number | null> = [];
  const y: Array<number | null> = [];
  for (let i = 0; i < xs.length; i++) {
    const v = ys[i];
    if (!Number.isFinite(v)) continue;
    x.push(xs[i], xs[i], null);
    y.push(0, v, null);
  }
  return { x, y };
}

function buildRadAxisTicks(wMin: number, wMax: number): Record<string, unknown> {
  const span = wMax - wMin;
  if (span > 16) return {};
  const step = Math.PI / 2;
  const kLo = Math.ceil((wMin - 1e-6) / step);
  const kHi = Math.floor((wMax + 1e-6) / step);
  if (kHi - kLo > 14 || kHi < kLo) return {};

  const tickvals: number[] = [];
  const ticktext: string[] = [];
  for (let k = kLo; k <= kHi; k++) {
    tickvals.push(k * step);
    if (k === 0) ticktext.push('0');
    else if (k === 1) ticktext.push('π/2');
    else if (k === -1) ticktext.push('−π/2');
    else if (k === 2) ticktext.push('π');
    else if (k === -2) ticktext.push('−π');
    else if (k % 2 === 0) {
      const m = k / 2;
      ticktext.push(`${m < 0 ? '−' : ''}${Math.abs(m)}π`);
    } else {
      ticktext.push(`${k < 0 ? '−' : ''}${Math.abs(k)}π/2`);
    }
  }
  return { tickvals, ticktext };
}

export function DtftPlots({
  result,
  displayMode,
  onDisplayModeChange,
  showAnalytic,
  onShowAnalyticChange,
  showDftOverlay,
  onShowDftOverlayChange,
}: DtftPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const ghostSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostPathRef = useRef<SVGPathElement | null>(null);
  const ghostAnimRef = useRef<Animation | null>(null);

  const prevSpecSnapRef = useRef<{
    result: DtftResult;
    displayMode: DtftDisplayMode;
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
  const isCycles = config.freqUnit === 'cycles';
  const hasValidSamples = !result.error && result.nValues.length > 0 && result.freqValues.length > 0;

  const timeRange = useMemo<[number, number]>(() => {
    if (result.nValues.length === 0) return [-5, 5];
    return [result.nValues[0] - 0.6, result.nValues[result.nValues.length - 1] + 0.6];
  }, [result.nValues]);

  const freqRange = useMemo<[number, number]>(() => {
    const div = isCycles ? 2 * Math.PI : 1;
    const lo = Math.min(config.omegaMin, config.omegaMax) / div;
    const hi = Math.max(config.omegaMin, config.omegaMax) / div;
    return [lo, hi];
  }, [config.omegaMin, config.omegaMax, isCycles]);

  const structureKey = `${config.expression}|${config.nMin}|${config.nMax}|${config.omegaMin}|${config.omegaMax}|${config.freqUnit}|${displayMode}|${showAnalytic}|${showDftOverlay}`;

  const primarySpecY = displayMode === 'mag-phase' ? result.numMag : result.numRe;

  const stableBounds = useMemo(() => {
    if (!hasValidSamples) {
      return {
        timeY: [-1.2, 1.2] as [number, number],
        specY: [-0.2, 1.4] as [number, number],
      };
    }
    const timeY = computeStableBounds(result.xRe, result.xIsComplex ? result.xIm : []);
    const useAnalytic = Boolean(result.analytic && !result.analytic.divergesOnUnitCircle && showAnalytic);
    if (displayMode === 'mag-phase') {
      const analyticExtras = useAnalytic && result.analytic ? result.analytic.mag : [];
      const diracHeights =
        useAnalytic && result.analytic ? result.analytic.spectralDiracs.map((d) => d.mag) : [];
      const specY = computeStableBounds(result.numMag, [...analyticExtras, ...diracHeights]);
      return { timeY, specY };
    }
    const analyticReIm =
      useAnalytic && result.analytic ? [...result.analytic.re, ...result.analytic.im] : [];
    const specY = computeStableBounds(result.numRe, [...result.numIm, ...analyticReIm]);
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

  const formatTimeReadout = useCallback(
    (idx: number) => {
      const n = result.nValues[idx];
      const xr = result.xRe[idx];
      const xi = result.xIm[idx];
      if (!Number.isFinite(n)) return '—';
      if (!result.xIsComplex) {
        return `n = ${n}  |  x[n] = ${formatCrosshairVal(xr)}`;
      }
      const sign = xi >= 0 ? '+' : '−';
      return `n = ${n}  |  x[n] = ${formatCrosshairVal(xr)} ${sign} j${formatCrosshairVal(Math.abs(xi))}`;
    },
    [result.nValues, result.xRe, result.xIm, result.xIsComplex]
  );

  const formatSpecReadout = useCallback(
    (idx: number) => {
      const fv = result.freqValues[idx];
      if (!Number.isFinite(fv)) return '—';
      const fLabel = isCycles ? `f = ${fv.toFixed(3)} cyc` : `ω̂ = ${fv.toFixed(3)} rad`;
      if (displayMode === 'mag-phase') {
        const numM = formatCrosshairVal(result.numMag[idx]);
        const ph = result.numPhase[idx];
        const phText = Number.isFinite(ph) ? ` · ∠${ph.toFixed(2)}` : '';
        if (result.analytic && !result.analytic.divergesOnUnitCircle && showAnalytic) {
          const aM = formatCrosshairVal(result.analytic.mag[idx]);
          return `${fLabel}  |  |X_N| = ${numM}${phText}  (analytic: ${aM})`;
        }
        return `${fLabel}  |  |X_N| = ${numM}${phText}`;
      }
      const r = result.numRe[idx];
      const im = result.numIm[idx];
      const sign = im >= 0 ? '+' : '−';
      return `${fLabel}  |  X_N = ${formatCrosshairVal(r)} ${sign} j${formatCrosshairVal(Math.abs(im))}`;
    },
    [result.freqValues, result.numMag, result.numPhase, result.numRe, result.numIm, result.analytic, isCycles, displayMode, showAnalytic]
  );

  const formatPhaseReadout = useCallback(
    (idx: number) => {
      const fv = result.freqValues[idx];
      if (!Number.isFinite(fv)) return '—';
      const fLabel = isCycles ? `f = ${fv.toFixed(3)} cyc` : `ω̂ = ${fv.toFixed(3)} rad`;
      const ph = result.numPhase[idx];
      return `${fLabel}  |  ∠X_N = ${Number.isFinite(ph) ? `${ph.toFixed(3)} rad` : '— (|X| ≈ 0)'}`;
    },
    [result.freqValues, result.numPhase, isCycles]
  );

  const timeCrosshair = usePlotCrosshair({
    xValues: result.nValues,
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
    fallbackYRange: [-3.35, 3.35],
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
      const highlightFill = readCssToken('--pen-highlight', 'rgba(229, 169, 60, 0.14)');
      const highlightBorder = readCssToken('--pen-highlight-border', '#e5a93c');
      const cardFill =
        theme === 'light' ? 'rgba(251, 250, 247, 0.92)' : 'rgba(34, 37, 40, 0.92)';

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;
      const stemSize = result.nValues.length > 80 ? 5.2 : 7.5;
      const stemWidth = result.nValues.length > 80 ? 1.4 : 2;

      // ---- Fig. 1: Discrete-Time Input Sequence x[n] (Always Stem Plot) ----
      const fig1Traces: Record<string, unknown>[] = [];
      const reStems = buildStemCoords(result.nValues, result.xRe);
      fig1Traces.push({
        x: reStems.x,
        y: reStems.y,
        type: 'scatter',
        mode: 'lines',
        showlegend: false,
        hoverinfo: 'skip',
        line: { color: inputPen, width: stemWidth },
      });
      fig1Traces.push({
        x: result.nValues,
        y: result.xRe,
        type: 'scatter',
        mode: 'markers',
        name: result.xIsComplex ? 'Re{x[n]}' : 'x[n]',
        marker: { color: inputPen, size: stemSize },
      });

      if (result.xIsComplex) {
        const imStems = buildStemCoords(result.nValues, result.xIm);
        fig1Traces.push({
          x: imStems.x,
          y: imStems.y,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: outputPen, width: stemWidth },
        });
        fig1Traces.push({
          x: result.nValues,
          y: result.xIm,
          type: 'scatter',
          mode: 'markers',
          name: 'Im{x[n]}',
          marker: { color: outputPen, size: stemSize, symbol: 'diamond' },
        });
      }

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 14, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: 'n (sample index)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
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
            text: 'x[n]',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: lockedRef.current.timeY, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      // ---- Fig. 2: 2π-Periodic Continuous DTFT Spectrum ----
      const fig2Traces: Record<string, unknown>[] = [];
      const fig2Shapes: Record<string, unknown>[] = [];
      const fig2Annotations: Record<string, unknown>[] = [];

      const piInUnit = isCycles ? 0.5 : Math.PI;
      const showFundPeriodHighlight = freqRange[1] - freqRange[0] > piInUnit * 2.15;
      if (showFundPeriodHighlight) {
        fig2Shapes.push(
          {
            type: 'rect',
            xref: 'x',
            yref: 'paper',
            x0: Math.max(freqRange[0], -piInUnit),
            x1: Math.min(freqRange[1], piInUnit),
            y0: 0,
            y1: 1,
            fillcolor: highlightFill,
            line: { width: 0 },
            layer: 'below',
          },
          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: -piInUnit,
            x1: -piInUnit,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.5, dash: 'dash' },
          },
          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: piInUnit,
            x1: piInUnit,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.5, dash: 'dash' },
          }
        );
      }

      const useAnalytic = Boolean(
        result.analytic && !result.analytic.divergesOnUnitCircle && showAnalytic
      );
      const specSymbol = isCycles ? 'X(e^j2πf)' : 'X(e^jω̂)';

      if (displayMode === 'mag-phase') {
        fig2Traces.push({
          x: result.freqValues,
          y: result.numMag,
          type: 'scatter',
          mode: 'lines',
          name: `|${specSymbol}| (finite sum)`,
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

          const fSpan = freqRange[1] - freqRange[0];
          const minLabelGap = Math.max(0.6, fSpan * 0.16);
          const edgePad = fSpan * 0.045;
          const placedLabels: number[] = [];

          for (const d of result.analytic.spectralDiracs) {
            const pos = isCycles ? d.positionRad / (2 * Math.PI) : d.positionRad;
            if (pos < freqRange[0] || pos > freqRange[1]) continue;
            fig2Shapes.push({
              type: 'line',
              x0: pos,
              x1: pos,
              y0: 0,
              y1: d.mag,
              line: { color: inkColor, width: 2.2 },
            });
            const tooClose = placedLabels.some((px) => Math.abs(px - pos) < minLabelGap);
            const nearEdge = pos - freqRange[0] < edgePad || freqRange[1] - pos < edgePad;
            const showText = !tooClose && !nearEdge && placedLabels.length < 8;
            if (showText) placedLabels.push(pos);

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
              text: showText ? (isCycles ? d.labelCycles : d.labelRad) : '',
              font: { color: inkColor, size: 11, family: 'JetBrains Mono, monospace' },
              ...(showText
                ? {
                    bgcolor: cardFill,
                    bordercolor: gridColor,
                    borderwidth: 1,
                    borderpad: 2,
                    yshift: 14,
                  }
                : {}),
            });
          }
        }

        if (showDftOverlay && result.dftFreqValues.length > 0) {
          const dftStems = buildStemCoords(result.dftFreqValues, result.dftMag);
          fig2Traces.push({
            x: dftStems.x,
            y: dftStems.y,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color: inputPen, width: 1.2 },
          });
          fig2Traces.push({
            x: result.dftFreqValues,
            y: result.dftMag,
            type: 'scatter',
            mode: 'markers',
            name: 'N-pt DFT bins',
            marker: { color: inputPen, size: 6.2 },
          });
        }
      } else {
        fig2Traces.push({
          x: result.freqValues,
          y: result.numRe,
          type: 'scatter',
          mode: 'lines',
          name: `Re{${specSymbol}} (finite sum)`,
          fill: 'tozeroy',
          fillcolor: inputFill,
          line: { color: inputPen, width: 2.4 },
        });
        fig2Traces.push({
          x: result.freqValues,
          y: result.numIm,
          type: 'scatter',
          mode: 'lines',
          name: `Im{${specSymbol}} (finite sum)`,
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
            name: 'Analytic Re',
            connectgaps: false,
            line: { color: refCurve, width: 1.8, dash: 'dash' },
          });
          fig2Traces.push({
            x: aImSplit.x,
            y: aImSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: 'Analytic Im',
            connectgaps: false,
            line: { color: refCurve, width: 1.6, dash: 'dashdot' },
          });
        }
        if (showDftOverlay && result.dftFreqValues.length > 0) {
          fig2Traces.push({
            x: result.dftFreqValues,
            y: result.dftRe,
            type: 'scatter',
            mode: 'markers',
            name: 'Re DFT bins',
            marker: { color: inputPen, size: 6 },
          });
          fig2Traces.push({
            x: result.dftFreqValues,
            y: result.dftIm,
            type: 'scatter',
            mode: 'markers',
            name: 'Im DFT bins',
            marker: { color: outputPen, size: 5.5, symbol: 'diamond' },
          });
        }
      }

      const xTicksCfg = isCycles ? {} : buildRadAxisTicks(freqRange[0], freqRange[1]);

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 16, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: isCycles ? 'f (cycles / sample)' : 'ω̂ (rad / sample)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: freqRange,
          autorange: false,
          ...xTicksCfg,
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
        const phSplit = splitAtDiscontinuities(
          result.freqValues,
          result.numPhase,
          result.numPhaseBreakIndices
        );
        fig3Traces.push({
          x: phSplit.x,
          y: phSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: '∠X_N (finite sum)',
          connectgaps: false,
          line: { color: outputPen, width: 2.3 },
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
            name: '∠X (analytic)',
            connectgaps: false,
            line: { color: refCurve, width: 1.9, dash: 'dash' },
          });
        }

        const fig3Layout: Record<string, unknown> = {
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          uirevision: uiRev,
          margin: { l: 60, r: 18, t: 14, b: 46 },
          font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
          showlegend: false,
          xaxis: {
            title: {
              text: isCycles ? 'f (cycles / sample)' : 'ω̂ (rad / sample)',
              font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
              standoff: 8,
            },
            range: freqRange,
            autorange: false,
            ...xTicksCfg,
            gridcolor: gridColor,
            zerolinecolor: inkColor,
            zerolinewidth: 1.4,
            tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
          },
          yaxis: {
            title: {
              text: '∠X (rad)',
              font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
              standoff: 8,
            },
            range: [-3.35, 3.35],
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

      prevSpecSnapRef.current = {
        result,
        displayMode,
        freqValues: result.freqValues,
        yValues: primarySpecY,
        xRange: [...freqRange] as [number, number],
        yRange: lockAxes ? ([...lockedRef.current.specY] as [number, number]) : computeStableBounds(primarySpecY),
      };
    };

    renderAll();
    return () => {
      cancelled = true;
    };
  }, [
    result,
    hasValidSamples,
    theme,
    displayMode,
    showAnalytic,
    showDftOverlay,
    lockAxes,
    fitRevision,
    structureKey,
    timeRange,
    freqRange,
    isCycles,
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
      filename: `Seegnal-dtft-${config.id || 'spectrum'}`,
    });
  };

  const specRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = result.freqValues.length;
    const step = Math.max(1, Math.floor(total / 12));
    const rows: Array<{ freq: string; mag: string; re: string; im: string; ph: string }> = [];
    for (let i = 0; i < total && rows.length < 14; i += step) {
      rows.push({
        freq: result.freqValues[i].toFixed(3),
        mag: formatCrosshairVal(result.numMag[i]),
        re: formatCrosshairVal(result.numRe[i]),
        im: formatCrosshairVal(result.numIm[i]),
        ph: Number.isFinite(result.numPhase[i]) ? result.numPhase[i].toFixed(3) : '—',
      });
    }
    return rows;
  }, [hasValidSamples, result]);

  const reactiveNote: { key: string; text: string } | null = result.analytic?.divergesOnUnitCircle
    ? {
        key: 'diverge',
        text: 'ROC misses the unit circle |z| = 1 — infinite sum diverges so only the finite-window sum is plotted!',
      }
    : showDftOverlay
      ? {
          key: 'dft',
          text: 'notice how the blue DFT dots simply sample this continuous 2π-periodic DTFT curve!',
        }
      : result.isTruncatedWarning
        ? {
            key: 'gibbs',
            text: 'finite [n_min, n_max] truncation adds ripples around true infinite-horizon features!',
          }
        : {
            key: 'periodic',
            text: 'every DTFT repeats identically every 2π — what lies above π wraps right back inside [−π, π]!',
          };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {result.warnings.length > 0 && !result.error && (
        <div
          className="ui-sans"
          style={{
            padding: '0.6rem 0.85rem',
            borderRadius: 'var(--r-sm)',
            background: 'var(--pen-highlight)',
            border: '1px solid var(--pen-highlight-border)',
            color: 'var(--ink)',
            fontSize: '0.88rem',
            lineHeight: 1.45,
          }}
        >
          {result.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      {/* Fig. 1: Discrete-Time Input Sequence x[n] */}
      <figure className="notebook-figure" aria-label="Fig. 1: Discrete-time input sequence">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                <circle cx="11" cy="5" r="3.5" fill="var(--pen-input)" />
              </svg>
              <span>{result.xIsComplex ? 'Re{x[n]}' : 'x[n]'}</span>
            </span>
            {result.xIsComplex && (
              <span className="legend-swatch-item">
                <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                  <rect x="8" y="2" width="6" height="6" transform="rotate(45 11 5)" fill="var(--pen-output)" />
                </svg>
                <span>Im{'{x[n]}'}</span>
              </span>
            )}
            {hasValidSamples && (
              <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                N = {result.nValues.length} samples ([{result.nValues[0]}, {result.nValues[result.nValues.length - 1]}])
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
              ? 'Interactive discrete sequence stem plot. Hover, touch, or use Left and Right arrow keys to inspect samples.'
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
              <strong style={{ color: 'var(--ink)' }}>Fix expression syntax to compute DTFT</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message || 'Check index bounds and formula.'}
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
          <strong>Fig. 1:</strong> Discrete-time sequence <code className="mono">x[n]</code> over{' '}
          <code className="mono">n ∈ [{config.nMin}, {config.nMax}]</code>.
        </figcaption>
      </figure>

      {/* Fig. 2: Continuous 2π-Periodic DTFT Spectrum */}
      <figure className="notebook-figure" aria-label="Fig. 2: Continuous DTFT spectrum">
        <div className="legend-strip">
          <div className="legend-items">
            {displayMode === 'mag-phase' ? (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
                </svg>
                <span>|X_N| (finite sum)</span>
              </span>
            ) : (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
                  </svg>
                  <span>Re{'{X_N}'}</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
                  </svg>
                  <span>Im{'{X_N}'}</span>
                </span>
              </>
            )}

            {result.analytic && !result.analytic.divergesOnUnitCircle && showAnalytic && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.9" strokeDasharray="4 3" />
                </svg>
                <span>Analytic DTFT</span>
              </span>
            )}

            {showDftOverlay && (
              <span className="legend-swatch-item">
                <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                  <circle cx="11" cy="5" r="3" fill="var(--pen-input)" />
                </svg>
                <span>{result.nValues.length}-pt DFT bins</span>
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

            {result.analytic && !result.analytic.divergesOnUnitCircle && (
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
                Analytic overlay
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showDftOverlay}
              style={{
                background: showDftOverlay ? 'var(--pen-input-wash)' : undefined,
                borderColor: showDftOverlay ? 'var(--pen-input)' : undefined,
                color: showDftOverlay ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => onShowDftOverlayChange(!showDftOverlay)}
            >
              DFT bins
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowTable((v) => !v)}
              aria-expanded={showTable}
              disabled={!hasValidSamples}
            >
              <Table size={14} aria-hidden="true" />
              {showTable ? 'Hide table' : 'Samples'}
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={handleExportPng}
              disabled={!hasValidSamples}
              title="Export DTFT spectrum as PNG"
            >
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={specCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label={
            hasValidSamples
              ? 'Interactive continuous DTFT spectrum plot. Hover, touch, or use Left and Right arrow keys to inspect frequencies.'
              : undefined
          }
          {...specCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(245px, 32vh, 310px)' }}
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
          <div className="signal-props-strip" aria-label="DTFT energy and periodicity metrics">
            <span className="signal-prop-item">
              <span className="signal-prop-label">Σ|x[n]|²</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.activeTimeEnergy)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Parseval (1/2π)∫</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.parsevalPeriodEnergy)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">DC X(1)</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.dcValue.mag)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Peak</span>
              <span className="signal-prop-val">
                {formatCrosshairVal(result.peakMag)} @ {result.peakFreqDisplay.toFixed(2)} {isCycles ? 'cyc' : 'rad'}
              </span>
            </span>
            <span className="signal-prop-badge">
              {result.analytic && !result.analytic.divergesOnUnitCircle
                ? '2π-periodic · Analytic + Finite Sum'
                : '2π-periodic · Finite-Sum Approx.'}
            </span>
          </div>
        )}

        {showTable && hasValidSamples && (
          <div style={{ overflowX: 'auto' }}>
            <table
              className="ui-sans"
              style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}
            >
              <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                Sampled points along continuous DTFT ({specRows.length} shown)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>{isCycles ? 'f (cyc)' : 'ω̂ (rad)'}</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>|X_N|</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>Re</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>Im</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>∠X_N (rad)</th>
                </tr>
              </thead>
              <tbody className="mono tabular">
                {specRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.freq}</td>
                    <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-output-text)' }}>{row.mag}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.re}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.im}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.ph}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Continuous <code className="mono">2π</code>-periodic DTFT over finite sum{' '}
          <code className="mono">n ∈ [{config.nMin}, {config.nMax}]</code>
          {freqRange[1] - freqRange[0] > (isCycles ? 1.07 : Math.PI * 2.15)
            ? ', with shaded fundamental period [−π, π].'
            : '.'}
        </figcaption>
      </figure>

      {/* Fig. 3: Phase Spectrum */}
      {displayMode === 'mag-phase' && (
        <figure className="notebook-figure" aria-label="Fig. 3: DTFT phase spectrum">
          <div className="legend-strip">
            <div className="legend-items">
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
                </svg>
                <span>∠X_N (rad)</span>
              </span>
              {result.analytic && !result.analytic.divergesOnUnitCircle && showAnalytic && (
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.8" strokeDasharray="4 3" />
                  </svg>
                  <span>∠X (analytic)</span>
                </span>
              )}
            </div>
            <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Masked where |X| ≈ 0
            </span>
          </div>

          <div
            ref={phaseCrosshair.stageRef}
            className="plot-stage"
            tabIndex={hasValidSamples ? 0 : undefined}
            aria-label={
              hasValidSamples
                ? 'Interactive DTFT phase plot. Hover, touch, or use Left and Right arrow keys to inspect phase.'
                : undefined
            }
            {...phaseCrosshair.stageHandlers}
            style={{ position: 'relative', width: '100%', height: 'clamp(185px, 22vh, 220px)' }}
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
            <strong>Fig. 3:</strong> Wrapped phase <code className="mono">∠X(e^{'{jω̂}'}) ∈ [−π, π]</code>.
          </figcaption>
        </figure>
      )}
    </div>
  );
}
