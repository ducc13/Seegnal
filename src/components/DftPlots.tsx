import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { DftDisplayMode, DftResult, MagScaleMode } from '../core/signal/dft';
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

interface DftPlotsProps {
  result: DftResult;
  displayMode: DftDisplayMode;
  onDisplayModeChange: (mode: DftDisplayMode) => void;
  magScale: MagScaleMode;
  onMagScaleChange: (scale: MagScaleMode) => void;
  showEnvelope: boolean;
  onShowEnvelopeChange: (show: boolean) => void;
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

export function DftPlots({
  result,
  displayMode,
  onDisplayModeChange,
  magScale,
  onMagScaleChange,
  showEnvelope,
  onShowEnvelopeChange,
}: DftPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const ghostSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostPathRef = useRef<SVGPathElement | null>(null);
  const ghostAnimRef = useRef<Animation | null>(null);

  const prevSpecSnapRef = useRef<{
    result: DftResult;
    displayMode: DftDisplayMode;
    magScale: MagScaleMode;
    freqAxis: number[];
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
    !result.error && result.sampleIndices.length > 0 && result.freqAxis.length > 0;

  const isCt = config.domain === 'ct';
  const fs = isCt ? config.sampleRate : 1;

  const timeRange = useMemo<[number, number]>(() => {
    if (result.timeAxis.length === 0) return [0, 1];
    const start = result.timeAxis[0];
    const end = result.timeAxis[result.timeAxis.length - 1];
    const pad = isCt ? Math.max(0.5 / fs, (end - start) * 0.03) : 0.6;
    return [start - pad, end + pad];
  }, [result.timeAxis, isCt, fs]);

  const freqRange = useMemo<[number, number]>(() => {
    if (isCt) {
      return config.centered ? [-fs / 2, fs / 2] : [0, fs];
    }
    return config.centered ? [-Math.PI, Math.PI] : [0, 2 * Math.PI];
  }, [isCt, fs, config.centered]);

  const structureKey = `${config.domain}|${config.expression}|${config.numSamples}|${config.sampleRate}|${config.tStart}|${config.nStart}|${config.window}|${config.zeroPadFactor}|${config.centered}|${config.scaleByDt}|${displayMode}|${magScale}|${showEnvelope}`;

  const primarySpecY =
    displayMode === 'mag-phase'
      ? magScale === 'db'
        ? result.dftMagDb
        : result.dftMag
      : result.dftRe;

  const stableBounds = useMemo(() => {
    if (!hasValidSamples) {
      return {
        timeY: [-1.2, 1.2] as [number, number],
        specY: [-0.2, 1.4] as [number, number],
      };
    }
    const timeExtras: number[] = [
      ...(result.xIsComplex ? result.windowedIm : []),
      ...(config.window !== 'rect' ? result.rawRe : []),
    ];
    const timeY = computeStableBounds(result.windowedRe, timeExtras);

    if (displayMode === 'mag-phase') {
      if (magScale === 'db') {
        const peakDb = Math.max(...result.dftMagDb.filter(Number.isFinite), 0);
        const minDb = Math.max(peakDb - 85, Math.min(...result.dftMagDb.filter(Number.isFinite), peakDb - 60));
        return { timeY, specY: [minDb - 4, peakDb + 6] as [number, number] };
      }
      const env = showEnvelope ? result.dtftMag : [];
      const specY = computeStableBounds(result.dftMag, env);
      return { timeY, specY };
    }

    const specExtras = [
      ...result.dftIm,
      ...(showEnvelope ? [...result.dtftRe, ...result.dtftIm] : []),
    ];
    const specY = computeStableBounds(result.dftRe, specExtras);
    return { timeY, specY };
  }, [hasValidSamples, result, config.window, displayMode, magScale, showEnvelope]);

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
      const nVal = result.sampleIndices[idx];
      const tVal = result.timeAxis[idx];
      const xr = result.windowedRe[idx];
      const xi = result.windowedIm[idx];
      const head = isCt
        ? `n=${nVal} (t=${fs >= 500 ? `${(tVal * 1000).toFixed(3)}ms` : `${tVal.toFixed(3)}s`})`
        : `n = ${nVal}`;
      if (!result.xIsComplex) {
        return `${head}  |  x_w = ${formatCrosshairVal(xr)}`;
      }
      const sign = xi >= 0 ? '+' : '−';
      return `${head}  |  x_w = ${formatCrosshairVal(xr)} ${sign} j${formatCrosshairVal(Math.abs(xi))}`;
    },
    [result.sampleIndices, result.timeAxis, result.windowedRe, result.windowedIm, result.xIsComplex, isCt]
  );

  const formatSpecReadout = useCallback(
    (idx: number) => {
      const k = result.binIndices[idx];
      const fv = result.freqAxis[idx];
      const fText = isCt ? `k=${k} (${fv.toFixed(2)} Hz)` : `k=${k} (ω̂=${fv.toFixed(3)})`;
      if (displayMode === 'mag-phase') {
        const mag = magScale === 'db' ? result.dftMagDb[idx] : result.dftMag[idx];
        const magStr =
          magScale === 'db'
            ? `${Number.isFinite(mag) ? mag.toFixed(1) : '—'} dB`
            : `|X| = ${formatCrosshairVal(mag)}`;
        const ph = result.dftPhase[idx];
        const phStr = Number.isFinite(ph) ? `${ph.toFixed(2)} rad` : '—';
        return `${fText}  |  ${magStr} · ∠${phStr}`;
      }
      const r = result.dftRe[idx];
      const im = result.dftIm[idx];
      const sign = im >= 0 ? '+' : '−';
      return `${fText}  |  X = ${formatCrosshairVal(r)} ${sign} j${formatCrosshairVal(Math.abs(im))}`;
    },
    [result.binIndices, result.freqAxis, result.dftMag, result.dftMagDb, result.dftPhase, result.dftRe, result.dftIm, isCt, displayMode, magScale]
  );

  const formatPhaseReadout = useCallback(
    (idx: number) => {
      const k = result.binIndices[idx];
      const fv = result.freqAxis[idx];
      const fText = isCt ? `k=${k} (${fv.toFixed(2)} Hz)` : `k=${k} (ω̂=${fv.toFixed(3)})`;
      const ph = result.dftPhase[idx];
      return `${fText}  |  ∠X[k] = ${Number.isFinite(ph) ? `${ph.toFixed(3)} rad` : '— (|X| ≈ 0)'}`;
    },
    [result.binIndices, result.freqAxis, result.dftPhase, isCt]
  );

  const timeCrosshair = usePlotCrosshair({
    xValues: result.timeAxis,
    primaryYValues: result.windowedRe,
    fallbackXRange: timeRange,
    fallbackYRange: lockAxes ? lockedRef.current.timeY : undefined,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatTimeReadout,
  });

  const specCrosshair = usePlotCrosshair({
    xValues: result.freqAxis,
    primaryYValues: primarySpecY,
    fallbackXRange: freqRange,
    fallbackYRange: lockAxes ? lockedRef.current.specY : undefined,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatSpecReadout,
  });

  const phaseCrosshair = usePlotCrosshair({
    xValues: result.freqAxis,
    primaryYValues: result.dftPhase,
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

      if (
        !prefersReducedMotion &&
        stage2El &&
        prevSnap &&
        prevSnap.result !== result &&
        prevSnap.displayMode === displayMode &&
        prevSnap.magScale === magScale &&
        ghostSvgRef.current &&
        ghostPathRef.current
      ) {
        const dragLayerBefore = gd2Before.querySelector('.nsewdrag') as HTMLElement | null;
        if (dragLayerBefore) {
          const stageRect = stage2El.getBoundingClientRect();
          const dragRect = dragLayerBefore.getBoundingClientRect();
          if (dragRect.width > 10 && dragRect.height > 10) {
            const pathD = buildGhostPathFromSeries({
              domain: 'dt',
              xValues: prevSnap.freqAxis,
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
              ghostAnimRef.current = svg.animate([{ opacity: 0.38 }, { opacity: 0 }], {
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
      const outputPen = readCssToken('--pen-output', '#d94126');
      const refCurve = readCssToken('--ref-curve', '#4a5568');

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;
      const timeMarkerSize = result.timeAxis.length > 96 ? 5.5 : 7.5;
      const timeStemWidth = result.timeAxis.length > 96 ? 1.4 : 2;

      // ---- Fig 1: Sampled & Windowed Sequence (Always Stem Plot) ----
      const fig1Traces: Record<string, unknown>[] = [];
      const pushTimeStem = (vals: number[], name: string, color: string, offset = 0, symbol = 'circle') => {
        const sx: Array<number | null> = [];
        const sy: Array<number | null> = [];
        for (let i = 0; i < result.timeAxis.length; i++) {
          const xi = result.timeAxis[i] + offset;
          sx.push(xi, xi, null);
          sy.push(0, vals[i], null);
        }
        fig1Traces.push({
          x: sx,
          y: sy,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color, width: timeStemWidth },
        });
        fig1Traces.push({
          x: result.timeAxis.map((x) => x + offset),
          y: vals,
          type: 'scatter',
          mode: 'markers',
          name,
          marker: { color, size: timeMarkerSize, symbol },
        });
      };

      if (!result.xIsComplex) {
        pushTimeStem(result.windowedRe, config.window === 'rect' ? 'x[n]' : 'x_w[n]', inputPen);
      } else {
        const off = isCt ? 0.08 / fs : 0.08;
        pushTimeStem(result.windowedRe, 'Re{x_w}', inputPen, -off, 'circle');
        pushTimeStem(result.windowedIm, 'Im{x_w}', outputPen, off, 'diamond');
      }

      if (config.window !== 'rect') {
        let peakAbs = 1;
        for (const v of result.rawRe) peakAbs = Math.max(peakAbs, Math.abs(v));
        fig1Traces.push({
          x: result.timeAxis,
          y: result.windowWeights.map((w) => w * peakAbs),
          type: 'scatter',
          mode: 'lines',
          name: 'Window w[n] (scaled)',
          line: { color: refCurve, width: 1.8, dash: 'dash' },
        });
      }

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 60, r: 18, t: 18, b: 50 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: isCt ? 't (sampled instants, s)' : 'n (sample index)',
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
            text: config.window === 'rect' ? 'x[n]' : 'x_w[n]',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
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

      // ---- Fig 2: DFT Stem Spectrum + Optional Continuous DTFT Envelope ----
      const fig2Traces: Record<string, unknown>[] = [];
      const specMarkerSize = result.nFft > 256 ? 4.2 : result.nFft > 96 ? 5.8 : 7.5;
      const specStemWidth = result.nFft > 256 ? 1.25 : result.nFft > 96 ? 1.6 : 2;
      const specBaseY = displayMode === 'mag-phase' && magScale === 'db' ? lockedRef.current.specY[0] : 0;

      const pushSpecStem = (vals: number[], name: string, color: string, offset = 0, symbol = 'circle') => {
        const sx: Array<number | null> = [];
        const sy: Array<number | null> = [];
        for (let i = 0; i < result.freqAxis.length; i++) {
          const v = vals[i];
          if (!Number.isFinite(v)) continue;
          const x = result.freqAxis[i] + offset;
          sx.push(x, x, null);
          sy.push(specBaseY, v, null);
        }
        fig2Traces.push({
          x: sx,
          y: sy,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color, width: specStemWidth },
        });
        fig2Traces.push({
          x: result.freqAxis.map((f) => f + offset),
          y: vals,
          type: 'scatter',
          mode: 'markers',
          name,
          marker: { color, size: specMarkerSize, symbol },
        });
      };

      if (displayMode === 'mag-phase') {
        if (showEnvelope) {
          fig2Traces.push({
            x: result.dtftFreqAxis,
            y: magScale === 'db' ? result.dtftMagDb : result.dtftMag,
            type: 'scatter',
            mode: 'lines',
            name: 'Continuous DTFT',
            line: { color: refCurve, width: 1.9, dash: 'dash' },
          });
        }
        pushSpecStem(
          magScale === 'db' ? result.dftMagDb : result.dftMag,
          magScale === 'db' ? '|X[k]| (dB)' : '|X[k]|',
          outputPen
        );
      } else {
        if (showEnvelope) {
          fig2Traces.push({
            x: result.dtftFreqAxis,
            y: result.dtftRe,
            type: 'scatter',
            mode: 'lines',
            name: 'DTFT Re',
            line: { color: refCurve, width: 1.7, dash: 'dash' },
          });
        }
        const fOffset = (freqRange[1] - freqRange[0]) * 0.004;
        pushSpecStem(result.dftRe, 'Re{X[k]}', inputPen, -fOffset, 'circle');
        pushSpecStem(result.dftIm, 'Im{X[k]}', outputPen, fOffset, 'diamond');
      }

      const dtFreqTicks = isCt
        ? {}
        : config.centered
          ? {
              tickvals: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
              ticktext: ['−π', '−π/2', '0', 'π/2', 'π'],
            }
          : {
              tickvals: [0, Math.PI / 2, Math.PI, 1.5 * Math.PI, 2 * Math.PI],
              ticktext: ['0', 'π/2', 'π', '3π/2', '2π'],
            };

      const specXTitle = isCt ? 'f (Hz)' : 'ω̂ (rad/sample)';
      const specYTitle =
        displayMode === 'mag-phase'
          ? magScale === 'db'
            ? '|X[k]| (dB)'
            : isCt && config.scaleByDt
              ? 'Δt · |X[k]|'
              : '|X[k]|'
          : isCt && config.scaleByDt
            ? 'Δt · X[k]'
            : 'X[k]';

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 62, r: 18, t: 18, b: 48 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: specXTitle,
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: freqRange,
          autorange: false,
          ...dtFreqTicks,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: specYTitle,
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: lockedRef.current.specY, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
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
        if (showEnvelope) {
          const envPhSplit = splitAtDiscontinuities(
            result.dtftFreqAxis,
            result.dtftPhase,
            result.dtftPhaseBreaks
          );
          fig3Traces.push({
            x: envPhSplit.x,
            y: envPhSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '∠DTFT',
            connectgaps: false,
            line: { color: refCurve, width: 1.7, dash: 'dash' },
          });
        }
        const sx: Array<number | null> = [];
        const sy: Array<number | null> = [];
        for (let i = 0; i < result.freqAxis.length; i++) {
          const ph = result.dftPhase[i];
          if (!Number.isFinite(ph)) continue;
          sx.push(result.freqAxis[i], result.freqAxis[i], null);
          sy.push(0, ph, null);
        }
        fig3Traces.push({
          x: sx,
          y: sy,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: outputPen, width: specStemWidth },
        });
        fig3Traces.push({
          x: result.freqAxis,
          y: result.dftPhase.map((v) => (Number.isFinite(v) ? v : null)),
          type: 'scatter',
          mode: 'markers',
          name: '∠X[k]',
          marker: { color: outputPen, size: specMarkerSize },
        });

        const fig3Layout: Record<string, unknown> = {
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          uirevision: uiRev,
          margin: { l: 62, r: 18, t: 14, b: 48 },
          font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
          showlegend: false,
          xaxis: {
            title: {
              text: specXTitle,
              font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
              standoff: 8,
            },
            range: freqRange,
            autorange: false,
            ...dtFreqTicks,
            gridcolor: gridColor,
            zerolinecolor: inkColor,
            zerolinewidth: 1.4,
            tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
          },
          yaxis: {
            title: {
              text: '∠X[k] (rad)',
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
        magScale,
        freqAxis: result.freqAxis,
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
    config.window,
    config.centered,
    config.scaleByDt,
    displayMode,
    magScale,
    showEnvelope,
    theme,
    lockAxes,
    fitRevision,
    structureKey,
    timeRange,
    freqRange,
    isCt,
    fs,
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
      filename: `Seegnal-dft-${config.id || 'spectrum'}`,
    });
  };

  const sampleRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = result.binIndices.length;
    const step = Math.max(1, Math.floor(total / 12));
    const rows: Array<{ k: string; f: string; mag: string; db: string; phase: string }> = [];
    for (let i = 0; i < total && rows.length < 14; i += step) {
      rows.push({
        k: String(result.binIndices[i]),
        f: result.freqAxis[i].toFixed(isCt ? 2 : 3),
        mag: formatCrosshairVal(result.dftMag[i]),
        db: Number.isFinite(result.dftMagDb[i]) ? result.dftMagDb[i].toFixed(1) : '—',
        phase: Number.isFinite(result.dftPhase[i]) ? result.dftPhase[i].toFixed(3) : '—',
      });
    }
    return rows;
  }, [hasValidSamples, result, isCt]);

  const reactiveNote: { key: string; text: string } | null =
    config.zeroPadFactor > 1
      ? {
          key: 'zeropad',
          text: 'zero-padding adds DFT stems along the SAME DTFT curve — no extra resolution!',
        }
      : config.window !== 'rect'
        ? {
            key: 'window',
            text: `${config.window} taper shrinks sidelobe leakage at the cost of a wider main lobe!`,
          }
        : {
            key: 'leakage',
            text: 'fractional cycles inside N samples leak across every DFT bin!',
          };

  const unitLabel = isCt ? 'Hz' : 'rad';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Fig. 1: Sampled & Windowed Sequence */}
      <figure className="notebook-figure" aria-label="Fig. 1: Sampled and windowed discrete sequence">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
              </svg>
              <span>{config.window === 'rect' ? 'x[n]' : 'x_w[n] = x[n]·w[n]'}</span>
            </span>
            {config.window !== 'rect' && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.9" strokeDasharray="4 3" />
                </svg>
                <span>Window w[n]</span>
              </span>
            )}
            {hasValidSamples && (
              <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                N = {config.numSamples} samples
                {isCt ? ` · fs = ${config.sampleRate} Hz (T = ${(config.numSamples / config.sampleRate).toFixed(2)}s)` : ''}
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
              ? 'Interactive sampled sequence stem plot. Hover, touch, or use Left and Right arrow keys to inspect samples.'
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
              <strong style={{ color: 'var(--ink)' }}>Fix expression syntax to compute DFT</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message || 'Check N and sampling parameters.'}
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
          <strong>Fig. 1:</strong> {isCt ? 'Uniformly sampled' : 'Discrete-time'} finite record of{' '}
          <code className="mono">{config.numSamples}</code> samples
          {config.window !== 'rect' ? ` multiplied by a ${config.window} taper window.` : '.'}
        </figcaption>
      </figure>

      {/* Fig. 2: DFT / FFT Stem Spectrum */}
      <figure className="notebook-figure" aria-label="Fig. 2: Discrete Fourier Transform spectrum">
        <div className="legend-strip">
          <div className="legend-items">
            {displayMode === 'mag-phase' ? (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.3" />
                </svg>
                <span>
                  {isCt && config.scaleByDt ? 'Δt·|X[k]| (CTFT approx.)' : '|X[k]| (DFT stems)'}
                </span>
              </span>
            ) : (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
                  </svg>
                  <span>Re{'{X[k]}'}</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
                  </svg>
                  <span>Im{'{X[k]}'}</span>
                </span>
              </>
            )}

            {showEnvelope && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.9" strokeDasharray="4 3" />
                </svg>
                <span>DTFT envelope</span>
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

            {displayMode === 'mag-phase' && (
              <div
                role="group"
                aria-label="Magnitude scale"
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
                    background: magScale === 'linear' ? 'var(--pen-input-wash)' : 'transparent',
                    color: magScale === 'linear' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                  }}
                  onClick={() => onMagScaleChange('linear')}
                >
                  Linear
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    border: 'none',
                    borderRadius: 0,
                    background: magScale === 'db' ? 'var(--pen-input-wash)' : 'transparent',
                    color: magScale === 'db' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                  }}
                  onClick={() => onMagScaleChange('db')}
                >
                  dB
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showEnvelope}
              style={{
                background: showEnvelope ? 'var(--pen-highlight)' : undefined,
                borderColor: showEnvelope ? 'var(--pen-highlight-border)' : undefined,
              }}
              onClick={() => onShowEnvelopeChange(!showEnvelope)}
            >
              DTFT envelope
            </button>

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
              title="Export DFT spectrum plot as PNG"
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
              ? 'Interactive DFT spectrum stem plot. Hover, touch, or use Left and Right arrow keys to inspect bins.'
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
          <div className="signal-props-strip" aria-label="DFT resolution and Parseval check">
            <span className="signal-prop-item">
              <span className="signal-prop-label">Data res</span>
              <span className="signal-prop-val">
                {result.dataResolution.toFixed(3)} {unitLabel}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Bin spacing</span>
              <span className="signal-prop-val">
                {result.binSpacing.toFixed(3)} {unitLabel}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Peak</span>
              <span className="signal-prop-val">
                {formatCrosshairVal(result.peakMag)} @ {result.peakFreq.toFixed(2)} {unitLabel}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Parseval</span>
              <span className="signal-prop-val">
                {formatCrosshairVal(result.windowedTimeEnergy)} ≈ {formatCrosshairVal(result.dftParsevalEnergy)}
              </span>
            </span>
            <span className="signal-prop-badge">
              {isCt && config.scaleByDt ? 'Δt·DFT (CTFT approx.)' : `N_FFT = ${result.nFft} (DFT ≠ CTFT)`}
            </span>
          </div>
        )}

        {showTable && hasValidSamples && (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-sans" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
              <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                Representative DFT bins ({sampleRows.length} of {result.nFft} bins)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>Bin k</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>{isCt ? 'f (Hz)' : 'ω̂ (rad)'}</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>|X[k]|</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>dB</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>∠X[k] (rad)</th>
                </tr>
              </thead>
              <tbody className="mono tabular">
                {sampleRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.k}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.f}</td>
                    <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-output-text)' }}>{row.mag}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.db}</td>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.phase}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> {result.nFft}-point DFT of the windowed {config.numSamples}-sample sequence
          {config.zeroPadFactor > 1 ? ` (${config.zeroPadFactor}× zero-padded)` : ''}.
          {isCt
            ? ' Discrete FFT stems sample the continuous DTFT of the finite record—not the true infinite-horizon CTFT.'
            : ' DFT bins sample the 2π-periodic DTFT at ω̂_k = 2πk/N_FFT.'}
        </figcaption>
      </figure>

      {/* Fig. 3: Phase Spectrum */}
      {displayMode === 'mag-phase' && (
        <figure className="notebook-figure" aria-label="Fig. 3: DFT phase spectrum">
          <div className="legend-strip">
            <div className="legend-items">
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
                </svg>
                <span>∠X[k] (rad)</span>
              </span>
              {showEnvelope && (
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.8" strokeDasharray="4 3" />
                  </svg>
                  <span>∠DTFT envelope</span>
                </span>
              )}
            </div>
            <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Masked where |X[k]| ≈ 0
            </span>
          </div>

          <div
            ref={phaseCrosshair.stageRef}
            className="plot-stage"
            tabIndex={hasValidSamples ? 0 : undefined}
            aria-label={
              hasValidSamples
                ? 'Interactive DFT phase plot. Hover, touch, or use Left and Right arrow keys to inspect bin phases.'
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
            <strong>Fig. 3:</strong> Wrapped phase <code className="mono">∠X[k] ∈ [−π, π]</code> across DFT bins.
          </figcaption>
        </figure>
      )}
    </div>
  );
}
