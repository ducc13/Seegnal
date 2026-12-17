import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { ReconstructionKind, SamplingResult } from '../core/signal/sampling';
import { MarginNote } from './MarginNote';
import {
  buildGhostPathFromSeries,
  formatCrosshairVal,
  readCssToken,
  type PlotlyPlotDiv,
} from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface SamplingPlotsProps {
  result: SamplingResult;
  showOriginal: boolean;
  onShowOriginalChange: (v: boolean) => void;
  showReconstructed: boolean;
  onShowReconstructedChange: (v: boolean) => void;
  showReplicas: boolean;
  onShowReplicasChange: (v: boolean) => void;
  showStems: boolean;
  onShowStemsChange: (v: boolean) => void;
}

const RECON_LABEL: Record<ReconstructionKind, string> = {
  sinc: 'Ideal Sinc',
  zoh: 'Zero-Order Hold',
  foh: 'Linear (FOH)',
};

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
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1.2, 1.2];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.2 : yMin - pad, yMax + pad];
  }
  if (yMin < 0 && yMax > 0) {
    const small = Math.min(Math.abs(yMin), Math.abs(yMax));
    const large = Math.max(Math.abs(yMin), Math.abs(yMax));
    if (small / large >= 0.15) {
      const bound = large * 1.18;
      return [-bound, bound];
    }
  }
  if (yMin >= 0 && yMin <= span * 0.05) {
    return [-yMax * 0.12, yMax * 1.18];
  }
  const pad = span * 0.18;
  return [yMin - pad, yMax + pad];
}

function buildStemCoords(
  times: number[],
  values: number[]
): { x: Array<number | null>; y: Array<number | null> } {
  const x: Array<number | null> = [];
  const y: Array<number | null> = [];
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    x.push(t, t, null);
    y.push(0, v, null);
  }
  return { x, y };
}

export function SamplingPlots({
  result,
  showOriginal,
  onShowOriginalChange,
  showReconstructed,
  onShowReconstructedChange,
  showReplicas,
  onShowReplicasChange,
  showStems,
  onShowStemsChange,
}: SamplingPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const ghostTimeSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostTimePathRef = useRef<SVGPathElement | null>(null);
  const ghostTimeAnimRef = useRef<Animation | null>(null);
  const ghostSpecSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostSpecPathRef = useRef<SVGPathElement | null>(null);
  const ghostSpecAnimRef = useRef<Animation | null>(null);

  const prevTimeSnapRef = useRef<{
    result: SamplingResult;
    tValues: number[];
    yValues: number[];
    xRange: [number, number];
    yRange: [number, number];
  } | null>(null);

  const prevSpecSnapRef = useRef<{
    result: SamplingResult;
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
  const hasValidSamples = !result.error && result.tValues.length > 0 && result.freqValues.length > 0;

  const timeRange = useMemo<[number, number]>(
    () => [config.tMin, config.tMax],
    [config.tMin, config.tMax]
  );

  const freqRange = useMemo<[number, number]>(
    () => [-config.fViewMax, config.fViewMax],
    [config.fViewMax]
  );

  // Exclude sampleRate & parameter values from structureKey so scrubbing fs animates against fixed axes
  const structureKey = `${config.expression}|${config.tMin}|${config.tMax}|${config.fViewMax}|${showReplicas}`;

  const computedTimeY = useMemo(
    () => computeStableBounds(result.xRe, result.xHatRe),
    [result.xRe, result.xHatRe]
  );

  const computedSpecY = useMemo<[number, number]>(() => {
    const vals: number[] = [...result.basebandMag];
    if (showReplicas) vals.push(...result.replicatedMag);
    for (const d of result.basebandImpulses) vals.push(d.mag);
    if (showReplicas) {
      for (const d of result.replicatedImpulses) vals.push(d.mag);
    }
    const maxMag = Math.max(1e-6, ...vals.filter(Number.isFinite));
    return [-maxMag * 0.05, maxMag * 1.32];
  }, [
    result.basebandMag,
    result.replicatedMag,
    result.basebandImpulses,
    result.replicatedImpulses,
    showReplicas,
  ]);

  const lockedRef = useRef<{
    key: string;
    timeY: [number, number];
    specY: [number, number];
  }>({
    key: '',
    timeY: [-1.2, 1.2],
    specY: [-0.05, 1.4],
  });

  if (hasValidSamples && lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      timeY: computedTimeY,
      specY: computedSpecY,
    };
  }

  const activeTimeY = lockAxes ? lockedRef.current.timeY : computedTimeY;
  const activeSpecY = lockAxes ? lockedRef.current.specY : computedSpecY;

  const formatTimeReadout = useCallback(
    (idx: number) => {
      const tVal = result.tValues[idx];
      const xOrig = result.xRe[idx];
      const xHat = result.xHatRe[idx];
      if (!Number.isFinite(tVal)) return '—';
      const span = Math.abs(config.tMax - config.tMin);
      const tLabel =
        span < 0.05 ? `${(tVal * 1000).toFixed(3)} ms` : span < 0.25 ? `${tVal.toFixed(4)} s` : `${formatCrosshairVal(tVal)} s`;
      const parts = [`t = ${tLabel}`];
      if (showOriginal && Number.isFinite(xOrig)) {
        parts.push(`x = ${formatCrosshairVal(xOrig)}`);
      }
      if (showReconstructed && Number.isFinite(xHat)) {
        parts.push(`x̂ = ${formatCrosshairVal(xHat)}`);
      }
      return parts.join('  |  ');
    },
    [result.tValues, result.xRe, result.xHatRe, showOriginal, showReconstructed, config.tMin, config.tMax]
  );

  const timeCrosshair = usePlotCrosshair({
    xValues: result.tValues,
    primaryYValues: showReconstructed ? result.xHatRe : result.xRe,
    fallbackXRange: timeRange,
    fallbackYRange: activeTimeY,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatTimeReadout,
  });

  const formatSpecReadout = useCallback(
    (idx: number) => {
      const fVal = result.freqValues[idx];
      const base = result.basebandMag[idx];
      const rep = result.replicatedMag[idx];
      if (!Number.isFinite(fVal)) return '—';
      const parts = [`f = ${formatCrosshairVal(fVal)} Hz`];
      if (Number.isFinite(base)) parts.push(`|X| = ${formatCrosshairVal(base)}`);
      if (showReplicas && Number.isFinite(rep)) {
        parts.push(`|X_s| = ${formatCrosshairVal(rep)}`);
      }
      return parts.join('  |  ');
    },
    [result.freqValues, result.basebandMag, result.replicatedMag, showReplicas]
  );

  const specCrosshair = usePlotCrosshair({
    xValues: result.freqValues,
    primaryYValues: showReplicas ? result.replicatedMag : result.basebandMag,
    fallbackXRange: freqRange,
    fallbackYRange: activeSpecY,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatSpecReadout,
  });

  const fig1Ref = timeCrosshair.plotRef;
  const fig2Ref = specCrosshair.plotRef;

  useEffect(() => {
    if (!hasValidSamples) {
      setLoadingPlot(false);
      if (plotlyRef.current) {
        if (fig1Ref.current) plotlyRef.current.purge(fig1Ref.current);
        if (fig2Ref.current) plotlyRef.current.purge(fig2Ref.current);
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
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const prefersReducedMotion =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      const captureGhost = (
        prevSnap:
          | {
              result: SamplingResult;
              xValues: number[];
              yValues: number[];
              xRange: [number, number];
              yRange: [number, number];
            }
          | null,
        stageEl: HTMLDivElement | null,
        gdBefore: PlotlyPlotDiv,
        svgEl: SVGSVGElement | null,
        pathEl: SVGPathElement | null,
        animRef: React.MutableRefObject<Animation | null>
      ) => {
        if (!prefersReducedMotion && stageEl && prevSnap && prevSnap.result !== result && svgEl && pathEl) {
          const dragLayer = gdBefore.querySelector('.nsewdrag') as HTMLElement | null;
          if (dragLayer) {
            const stageRect = stageEl.getBoundingClientRect();
            const dragRect = dragLayer.getBoundingClientRect();
            if (dragRect.width > 10 && dragRect.height > 10) {
              const pathD = buildGhostPathFromSeries({
                domain: 'ct',
                xValues: prevSnap.xValues,
                yValues: prevSnap.yValues,
                discontinuityIndices: [],
                xRange: prevSnap.xRange,
                yRange: prevSnap.yRange,
                width: dragRect.width,
                height: dragRect.height,
              });
              if (pathD) {
                svgEl.style.left = `${dragRect.left - stageRect.left}px`;
                svgEl.style.top = `${dragRect.top - stageRect.top}px`;
                svgEl.style.width = `${dragRect.width}px`;
                svgEl.style.height = `${dragRect.height}px`;
                svgEl.setAttribute('viewBox', `0 0 ${dragRect.width.toFixed(1)} ${dragRect.height.toFixed(1)}`);
                pathEl.setAttribute('d', pathD);
                animRef.current?.cancel();
                animRef.current = svgEl.animate([{ opacity: 0.4 }, { opacity: 0 }], {
                  duration: 600,
                  easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
                  fill: 'forwards',
                });
              }
            }
          }
        }
      };

      captureGhost(
        prevTimeSnapRef.current
          ? {
              result: prevTimeSnapRef.current.result,
              xValues: prevTimeSnapRef.current.tValues,
              yValues: prevTimeSnapRef.current.yValues,
              xRange: prevTimeSnapRef.current.xRange,
              yRange: prevTimeSnapRef.current.yRange,
            }
          : null,
        timeCrosshair.stageRef.current,
        fig1Ref.current as PlotlyPlotDiv,
        ghostTimeSvgRef.current,
        ghostTimePathRef.current,
        ghostTimeAnimRef
      );

      captureGhost(
        prevSpecSnapRef.current
          ? {
              result: prevSpecSnapRef.current.result,
              xValues: prevSpecSnapRef.current.freqValues,
              yValues: prevSpecSnapRef.current.yValues,
              xRange: prevSpecSnapRef.current.xRange,
              yRange: prevSpecSnapRef.current.yRange,
            }
          : null,
        specCrosshair.stageRef.current,
        fig2Ref.current as PlotlyPlotDiv,
        ghostSpecSvgRef.current,
        ghostSpecPathRef.current,
        ghostSpecAnimRef
      );

      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const inputFill = readCssToken('--pen-input-fill', 'rgba(29, 78, 137, 0.11)');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const outputFill =
        theme === 'light' ? 'rgba(217, 65, 38, 0.08)' : 'rgba(255, 107, 74, 0.11)';
      const highlightFill = readCssToken('--pen-highlight', 'rgba(229, 169, 60, 0.14)');
      const highlightBorder = readCssToken('--pen-highlight-border', '#e5a93c');
      const cardFill =
        theme === 'light' ? 'rgba(251, 250, 247, 0.92)' : 'rgba(34, 37, 40, 0.92)';

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;

      // ---- Fig. 1: Time Domain ----
      const fig1Traces: Record<string, unknown>[] = [];

      if (showOriginal) {
        const origSplit = splitAtDiscontinuities(
          result.tValues,
          result.xRe,
          result.xDiscontinuityIndices
        );
        fig1Traces.push({
          x: origSplit.x,
          y: origSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'Original x(t)',
          connectgaps: false,
          line: {
            color: inputPen,
            width: showReconstructed ? 2.0 : 2.4,
            dash: showReconstructed ? 'dot' : 'solid',
          },
        });
      }

      if (showReconstructed) {
        const hatSplit = splitAtDiscontinuities(
          result.tValues,
          result.xHatRe,
          result.xHatDiscontinuityIndices
        );
        fig1Traces.push({
          x: hatSplit.x,
          y: hatSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: `Reconstructed x̂(t) (${RECON_LABEL[config.reconstruction]})`,
          connectgaps: false,
          line: { color: outputPen, width: 2.4 },
        });
      }

      if (showStems && result.sampleTimes.length > 0) {
        const stems = buildStemCoords(result.sampleTimes, result.sampleValues);
        fig1Traces.push({
          x: stems.x,
          y: stems.y,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: inputPen, width: 1.45 },
        });
      }

      if (result.sampleTimes.length > 0) {
        fig1Traces.push({
          x: result.sampleTimes,
          y: result.sampleValues,
          type: 'scatter',
          mode: 'markers',
          name: 'Samples x[n]',
          marker: {
            color: inputPen,
            size: 7.5,
            line: { color: theme === 'light' ? '#fbfaf7' : '#222528', width: 1.3 },
          },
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
            text: 't (s)',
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
            text: 'Amplitude',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: activeTimeY, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      // ---- Fig. 2: Frequency Domain ----
      const fig2Traces: Record<string, unknown>[] = [];
      const fig2Shapes: Record<string, unknown>[] = [];
      const fig2Annotations: Record<string, unknown>[] = [];

      const nyq = result.nyquistLimitHz;
      const nyqLeft = Math.max(freqRange[0], -nyq);
      const nyqRight = Math.min(freqRange[1], nyq);

      if (nyqRight > nyqLeft) {
        fig2Shapes.push({
          type: 'rect',
          xref: 'x',
          yref: 'paper',
          x0: nyqLeft,
          x1: nyqRight,
          y0: 0,
          y1: 1,
          fillcolor: highlightFill,
          line: { width: 0 },
          layer: 'below',
        });
      }

      if (nyq <= freqRange[1]) {
        fig2Shapes.push(
          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: -nyq,
            x1: -nyq,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.8, dash: 'dash' },
          },
          {
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: nyq,
            x1: nyq,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.8, dash: 'dash' },
          }
        );
        fig2Annotations.push({
          x: nyq,
          y: 0.98,
          xref: 'x',
          yref: 'paper',
          xanchor: 'left',
          yanchor: 'top',
          xshift: 4,
          showarrow: false,
          text: `+fs/2 = ${Number(nyq.toFixed(2))} Hz`,
          font: { color: highlightBorder, size: 11, family: 'JetBrains Mono, monospace' },
          bgcolor: cardFill,
          borderpad: 2,
        });
      }

      if (showReplicas) {
        const repSplit = splitAtDiscontinuities(
          result.freqValues,
          result.replicatedMag,
          result.replicatedDiscontinuityIndices
        );
        fig2Traces.push({
          x: repSplit.x,
          y: repSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'Sampled replicas |Xs(f)|',
          connectgaps: false,
          fill: 'tozeroy',
          fillcolor: outputFill,
          line: { color: outputPen, width: 2.3 },
        });
      }

      const baseSplit = splitAtDiscontinuities(
        result.freqValues,
        result.basebandMag,
        result.basebandDiscontinuityIndices
      );
      fig2Traces.push({
        x: baseSplit.x,
        y: baseSplit.y,
        type: 'scatter',
        mode: 'lines',
        name: 'Baseband |X(f)|',
        connectgaps: false,
        ...(!showReplicas ? { fill: 'tozeroy', fillcolor: inputFill } : {}),
        line: {
          color: inputPen,
          width: showReplicas ? 2.0 : 2.4,
          dash: showReplicas ? 'dash' : 'solid',
        },
      });

      const impulsesToDraw = showReplicas ? result.replicatedImpulses : result.basebandImpulses;
      const minLabelGap = Math.max(0.9, (freqRange[1] - freqRange[0]) * 0.15);
      const placedLabels: number[] = [];

      for (const imp of impulsesToDraw) {
        if (imp.positionHz < freqRange[0] || imp.positionHz > freqRange[1]) continue;
        const inBaseband = Math.abs(imp.positionHz) <= nyq + 1e-6;
        const arrowColor = inBaseband ? inkColor : outputPen;
        fig2Shapes.push({
          type: 'line',
          x0: imp.positionHz,
          x1: imp.positionHz,
          y0: 0,
          y1: imp.mag,
          line: { color: arrowColor, width: inBaseband ? 2.2 : 1.8 },
        });

        const tooClose = placedLabels.some((px) => Math.abs(px - imp.positionHz) < minLabelGap);
        const showText = !tooClose && placedLabels.length < 9;
        if (showText) placedLabels.push(imp.positionHz);

        fig2Annotations.push({
          x: imp.positionHz,
          y: imp.mag,
          ax: imp.positionHz,
          ay: 0,
          xref: 'x',
          yref: 'y',
          axref: 'x',
          ayref: 'y',
          showarrow: true,
          arrowhead: 2,
          arrowsize: 1.2,
          arrowwidth: inBaseband ? 2.1 : 1.7,
          arrowcolor: arrowColor,
          text: showText ? imp.label : '',
          font: { color: arrowColor, size: 11, family: 'JetBrains Mono, monospace' },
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

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 14, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: 'f (Hz)',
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
            text: '|X(f)|',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: activeSpecY, autorange: false } : { autorange: true }),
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

      await Promise.all([
        Plotly.react(fig1Ref.current, fig1Traces as never[], fig1Layout as never, plotCfg as never),
        Plotly.react(fig2Ref.current, fig2Traces as never[], fig2Layout as never, plotCfg as never),
      ]);

      prevTimeSnapRef.current = {
        result,
        tValues: result.tValues,
        yValues: showReconstructed ? result.xHatRe : result.xRe,
        xRange: [...timeRange] as [number, number],
        yRange: [...activeTimeY] as [number, number],
      };

      prevSpecSnapRef.current = {
        result,
        freqValues: result.freqValues,
        yValues: showReplicas ? result.replicatedMag : result.basebandMag,
        xRange: [...freqRange] as [number, number],
        yRange: [...activeSpecY] as [number, number],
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
    showOriginal,
    showReconstructed,
    showReplicas,
    showStems,
    timeRange,
    freqRange,
    activeTimeY,
    activeSpecY,
    structureKey,
    fitRevision,
    lockAxes,
    config.reconstruction,
    config.sampleRate,
    fig1Ref,
    fig2Ref,
    timeCrosshair.stageRef,
    specCrosshair.stageRef,
  ]);

  const handleExportPng = async (target: 'time' | 'spec') => {
    const el = target === 'time' ? fig1Ref.current : fig2Ref.current;
    if (!plotlyRef.current || !el || !hasValidSamples) return;
    await plotlyRef.current.downloadImage(el, {
      format: 'png',
      width: 1200,
      height: 600,
      filename: `sinepad-sampling-${target}-${config.id || 'signal'}`,
    });
  };

  const ts = 1 / config.sampleRate;
  const tsText = ts < 0.01 ? `${(ts * 1000).toFixed(3)} ms` : `${ts.toFixed(3)} s`;

  const reactiveNote: { key: string; text: string } = (() => {
    if (result.aliasingStatus === 'nyquist-edge') {
      return {
        key: 'nyquist',
        text: 'exact 2·f₀ hits zero crossings when sin(2πf₀t) aligns with T_s!',
      };
    }
    if (result.aliasingStatus === 'aliased') {
      return {
        key: 'aliased',
        text:
          result.aliasedToneHz !== null
            ? `replicas fold inside [−fs/2, +fs/2], creating an apparent ${result.aliasedToneHz} Hz tone!`
            : `fs = ${config.sampleRate} Hz is below 2·f_max — neighboring replicas overlap!`,
      };
    }
    if (config.reconstruction === 'zoh') {
      return {
        key: 'zoh',
        text: 'zero-order hold outputs flat DAC steps — clean spectrum yet staircase distortion!',
      };
    }
    if (config.reconstruction === 'foh') {
      return {
        key: 'foh',
        text: 'linear (FOH) connects adjacent samples with chords — smoother than ZOH!',
      };
    }
    return {
      key: 'clean',
      text: 'all signal energy fits inside [−fs/2, +fs/2] — ideal sinc recovers x(t)!',
    };
  })();

  const sampleRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = result.sampleTimes.length;
    const step = Math.max(1, Math.floor(total / 14));
    const rows: Array<{ n: string; t: string; x: string }> = [];
    for (let i = 0; i < total && rows.length < 16; i += step) {
      const tVal = result.sampleTimes[i];
      rows.push({
        n: String(Math.round(tVal * config.sampleRate)),
        t: tVal.toFixed(4),
        x: formatCrosshairVal(result.sampleValues[i]),
      });
    }
    return rows;
  }, [hasValidSamples, result.sampleTimes, result.sampleValues, config.sampleRate]);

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

      {/* Fig. 1: Time Domain Sampling & Reconstruction */}
      <figure className="notebook-figure" aria-label="Fig. 1: Time domain sampling and reconstruction">
        <div className="legend-strip">
          <div className="legend-items">
            {showOriginal && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="22"
                    y2="4"
                    stroke="var(--pen-input)"
                    strokeWidth="2.1"
                    strokeDasharray={showReconstructed ? '3 3' : undefined}
                  />
                </svg>
                <span>x(t)</span>
              </span>
            )}
            <span className="legend-swatch-item">
              <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                <circle cx="11" cy="5" r="3.5" fill="var(--pen-input)" />
              </svg>
              <span>x[n] ({result.sampleTimes.length} pts)</span>
            </span>
            {showReconstructed && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
                </svg>
                <span>x̂(t) ({RECON_LABEL[config.reconstruction]})</span>
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showOriginal}
              style={{
                background: showOriginal ? 'var(--pen-input-wash)' : undefined,
                borderColor: showOriginal ? 'var(--pen-input)' : undefined,
                color: showOriginal ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => onShowOriginalChange(!showOriginal)}
            >
              x(t)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showReconstructed}
              style={{
                background: showReconstructed ? 'var(--pen-output-wash)' : undefined,
                borderColor: showReconstructed ? 'var(--pen-output)' : undefined,
                color: showReconstructed ? 'var(--pen-output-text)' : undefined,
              }}
              onClick={() => onShowReconstructedChange(!showReconstructed)}
            >
              x̂(t)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showStems}
              onClick={() => onShowStemsChange(!showStems)}
            >
              Stems
            </button>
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
              onClick={() => handleExportPng('time')}
              disabled={!hasValidSamples}
              title="Export time-domain sampling plot as PNG"
            >
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={timeCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label={
            hasValidSamples
              ? 'Interactive sampling and reconstruction time plot. Hover, touch, or use Left and Right arrow keys to inspect values.'
              : undefined
          }
          {...timeCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(225px, 28vh, 275px)' }}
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
              <strong style={{ color: 'var(--ink)' }}>Fix expression syntax to sample x(t)</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message || 'Check expression and bounds.'}
              </span>
            </div>
          ) : (
            <>
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
              <svg ref={ghostTimeSvgRef} className="plot-ghost-svg" aria-hidden="true">
                <path
                  ref={ghostTimePathRef}
                  fill="none"
                  stroke="var(--pen-output)"
                  strokeWidth="2.1"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
              </svg>
              {!loadingPlot && (
                <>
                  <div ref={timeCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={timeCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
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

        {hasValidSamples && (
          <div className="signal-props-strip" aria-label="Sampling metrics and aliasing status">
            <span className="signal-prop-item">
              <span className="signal-prop-label">f_s</span>
              <span className="signal-prop-val">
                {config.sampleRate} Hz (T_s = {tsText})
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Nyquist f_s/2</span>
              <span className="signal-prop-val">±{result.nyquistLimitHz} Hz</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Est. f_max</span>
              <span className="signal-prop-val">
                {result.estimatedBandwidthHz !== null
                  ? `${Number(result.estimatedBandwidthHz.toFixed(2))} Hz`
                  : '—'}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Recon RMSE</span>
              <span className="signal-prop-val">{result.reconstructionRmse.toFixed(4)}</span>
            </span>
            <span
              className="signal-prop-badge"
              style={
                result.aliasingStatus === 'ok'
                  ? undefined
                  : {
                      background: 'var(--pen-output-wash)',
                      color: 'var(--pen-output-text)',
                      borderColor: 'var(--pen-output)',
                    }
              }
            >
              {result.aliasingStatus === 'aliased'
                ? result.aliasedToneHz !== null
                  ? `Aliased → ${result.aliasedToneHz} Hz`
                  : 'Aliased (overlap)'
                : result.aliasingStatus === 'nyquist-edge'
                  ? 'Exact Nyquist (2·f₀)'
                  : 'No aliasing (f_s > 2·f_max)'}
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
                Representative uniform samples ({sampleRows.length} of {result.sampleTimes.length} in view)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>n</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>t_n = n·T_s (s)</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>x[n] = x(t_n)</th>
                </tr>
              </thead>
              <tbody className="mono tabular">
                {sampleRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.n}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.t}</td>
                    <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-input)' }}>{row.x}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Continuous <code className="mono">x(t)</code> sampled every{' '}
          <code className="mono">T_s = {tsText}</code> and reconstructed via{' '}
          <strong>{RECON_LABEL[config.reconstruction]}</strong>.
        </figcaption>
      </figure>

      {/* Fig. 2: Frequency Domain Spectrum & Replicas */}
      <figure className="notebook-figure" aria-label="Fig. 2: Sampled spectral replicas and Nyquist passband">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="22"
                  y2="4"
                  stroke="var(--pen-input)"
                  strokeWidth="2.1"
                  strokeDasharray={showReplicas ? '4 3' : undefined}
                />
              </svg>
              <span>Baseband |X(f)|</span>
            </span>
            {showReplicas && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.3" />
                </svg>
                <span>Sampled replicas T_s·|X_s(f)|</span>
              </span>
            )}
            <span className="legend-swatch-item">
              <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                <rect
                  x="1"
                  y="1"
                  width="14"
                  height="8"
                  fill="var(--pen-highlight)"
                  stroke="var(--pen-highlight-border)"
                  strokeWidth="1.2"
                />
              </svg>
              <span>Nyquist filter [−f_s/2, +f_s/2]</span>
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
            <span className="signal-prop-badge">
              {result.isAnalyticSpectrum ? 'Analytic X(f) + Replicas' : 'Finite-window FFT approx.'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showReplicas}
              style={{
                background: showReplicas ? 'var(--pen-output-wash)' : undefined,
                borderColor: showReplicas ? 'var(--pen-output)' : undefined,
                color: showReplicas ? 'var(--pen-output-text)' : undefined,
              }}
              onClick={() => onShowReplicasChange(!showReplicas)}
            >
              Replicas T_s·X_s(f)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => handleExportPng('spec')}
              disabled={!hasValidSamples}
              title="Export spectral replica plot as PNG"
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
              ? 'Interactive frequency spectrum and sampled replicas plot. Hover, touch, or use Left and Right arrow keys to inspect frequencies.'
              : undefined
          }
          {...specCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(225px, 28vh, 275px)' }}
        >
          {hasValidSamples && (
            <>
              <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
              <svg ref={ghostSpecSvgRef} className="plot-ghost-svg" aria-hidden="true">
                <path
                  ref={ghostSpecPathRef}
                  fill="none"
                  stroke={showReplicas ? 'var(--pen-output)' : 'var(--pen-input)'}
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
                    className={`plot-crosshair-dot${showReplicas ? ' is-output' : ''}`}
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

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={reactiveNote.key} text={reactiveNote.text} direction="up-left" />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Impulse sampling replicates <code className="mono">X(f)</code> every{' '}
          <code className="mono">f_s = {config.sampleRate} Hz</code> (plotted normalized as{' '}
          <code className="mono">T_s·X_s(f) = Σ_k X(f − k·f_s)</code>). Ideal lowpass filtering keeps only{' '}
          <code className="mono">[−f_s/2, +f_s/2]</code>.
          {!result.isAnalyticSpectrum &&
            ' Shown baseband envelope is a finite-window numerical FFT approximation.'}
        </figcaption>
      </figure>
    </div>
  );
}
