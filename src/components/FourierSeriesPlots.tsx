import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { FourierSeriesResult, SpectrumBasisMode } from '../core/signal/fourierSeries';
import { MarginNote } from './MarginNote';
import {
  buildGhostPathFromSeries,
  formatCrosshairVal,
  readCssToken,
  type PlotlyPlotDiv,
} from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface FourierSeriesPlotsProps {
  result: FourierSeriesResult;
  basisMode: SpectrumBasisMode;
  onBasisModeChange: (m: SpectrumBasisMode) => void;
  showTarget: boolean;
  onShowTargetChange: (v: boolean) => void;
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

export function FourierSeriesPlots({
  result,
  basisMode,
  onBasisModeChange,
  showTarget,
  onShowTargetChange,
}: FourierSeriesPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const ghostSvgRef = useRef<SVGSVGElement | null>(null);
  const ghostPathRef = useRef<SVGPathElement | null>(null);
  const ghostAnimRef = useRef<Animation | null>(null);

  const prevTimeSnapRef = useRef<{
    result: FourierSeriesResult;
    tValues: number[];
    yValues: number[];
    xRange: [number, number];
    yRange: [number, number];
  } | null>(null);

  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(true);
  const [fitRevision, setFitRevision] = useState(0);
  const [showTable, setShowTable] = useState(false);

  const { config } = result;
  const hasValidSamples = !result.error && result.tValues.length > 0;

  const timeRange = useMemo<[number, number]>(() => {
    if (result.tValues.length === 0) return [-2, 2];
    return [result.tValues[0], result.tValues[result.tValues.length - 1]];
  }, [result.tValues]);

  const specRange = useMemo<[number, number]>(() => {
    return basisMode === 'complex'
      ? [-config.harmonics - 0.6, config.harmonics + 0.6]
      : [-0.6, config.harmonics + 0.6];
  }, [basisMode, config.harmonics]);

  // Exclude harmonics N so scrubbing N keeps Y axis fixed and shows ghost trace smoothly
  const structureKey = `${config.expression}|${config.period}|${config.tStart}|${config.displayPeriods}|${basisMode}`;

  const computedTimeY = useMemo(
    () => computeStableBounds(result.xRe, result.sNRe),
    [result.xRe, result.sNRe]
  );

  const computedSpecY = useMemo(
    () =>
      basisMode === 'complex'
        ? computeStableBounds(result.cMag)
        : computeStableBounds(result.aK, result.bK),
    [basisMode, result.cMag, result.aK, result.bK]
  );

  const lockedRef = useRef<{
    key: string;
    timeY: [number, number];
    specY: [number, number];
  }>({
    key: '',
    timeY: [-1.4, 1.4],
    specY: [-0.2, 1.4],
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
      const xv = result.xRe[idx];
      const sv = result.sNRe[idx];
      if (!Number.isFinite(tVal)) return '—';
      const parts = [`t = ${formatCrosshairVal(tVal)} s`];
      if (showTarget && Number.isFinite(xv)) parts.push(`x = ${formatCrosshairVal(xv)}`);
      if (Number.isFinite(sv)) parts.push(`S_N = ${formatCrosshairVal(sv)}`);
      return parts.join('  |  ');
    },
    [result.tValues, result.xRe, result.sNRe, showTarget]
  );

  const formatSpecReadout = useCallback(
    (idx: number) => {
      if (basisMode === 'complex') {
        const k = result.kComplex[idx];
        const mag = result.cMag[idx];
        const ph = result.cPhase[idx];
        if (!Number.isFinite(k)) return '—';
        const fHz = k / config.period;
        const phText = Number.isFinite(ph) ? ` · ∠${ph.toFixed(2)}` : '';
        return `k=${k} (${fHz.toFixed(2)} Hz)  |  |c_k| = ${formatCrosshairVal(mag)}${phText}`;
      }
      const k = result.kTrig[idx];
      if (!Number.isFinite(k)) return '—';
      return `k=${k} (${(k / config.period).toFixed(2)} Hz)  |  a_k=${formatCrosshairVal(result.aK[idx])} · b_k=${formatCrosshairVal(result.bK[idx])}`;
    },
    [basisMode, result.kComplex, result.cMag, result.cPhase, result.kTrig, result.aK, result.bK, config.period]
  );

  const timeCrosshair = usePlotCrosshair({
    xValues: result.tValues,
    primaryYValues: result.sNRe,
    fallbackXRange: timeRange,
    fallbackYRange: activeTimeY,
    hasValidSamples,
    loadingPlot,
    formatReadout: formatTimeReadout,
  });

  const specCrosshair = usePlotCrosshair({
    xValues: basisMode === 'complex' ? result.kComplex : result.kTrig,
    primaryYValues: basisMode === 'complex' ? result.cMag : result.aK,
    fallbackXRange: specRange,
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
      const prevSnap = prevTimeSnapRef.current;
      const stage1El = timeCrosshair.stageRef.current;
      const gd1Before = fig1Ref.current as PlotlyPlotDiv;

      if (
        !prefersReducedMotion &&
        stage1El &&
        prevSnap &&
        prevSnap.result !== result &&
        ghostSvgRef.current &&
        ghostPathRef.current
      ) {
        const dragLayerBefore = gd1Before.querySelector('.nsewdrag') as HTMLElement | null;
        if (dragLayerBefore) {
          const stageRect = stage1El.getBoundingClientRect();
          const dragRect = dragLayerBefore.getBoundingClientRect();
          if (dragRect.width > 10 && dragRect.height > 10) {
            const pathD = buildGhostPathFromSeries({
              domain: 'ct',
              xValues: prevSnap.tValues,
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
              ghostAnimRef.current = svg.animate([{ opacity: 0.42 }, { opacity: 0 }], {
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
      const highlightFill = readCssToken('--pen-highlight', 'rgba(229, 169, 60, 0.14)');
      const highlightBorder = readCssToken('--pen-highlight-border', '#e5a93c');

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;

      // ---- Fig. 1: Periodic Target Waveform vs Partial Sum S_N(t) ----
      const fig1Traces: Record<string, unknown>[] = [];
      const fig1Shapes: Record<string, unknown>[] = [
        // Highlight one fundamental period [tStart, tStart + T0]
        {
          type: 'rect',
          xref: 'x',
          yref: 'paper',
          x0: config.tStart,
          x1: config.tStart + config.period,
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
          x0: config.tStart + config.period,
          x1: config.tStart + config.period,
          y0: 0,
          y1: 1,
          line: { color: highlightBorder, width: 1.4, dash: 'dash' },
        },
      ];

      if (showTarget) {
        const targetSplit = splitAtDiscontinuities(
          result.tValues,
          result.xRe,
          result.xDiscontinuityIndices
        );
        fig1Traces.push({
          x: targetSplit.x,
          y: targetSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'Periodic x(t)',
          connectgaps: false,
          line: { color: inputPen, width: 2.0, dash: 'dot' },
        });
      }

      fig1Traces.push({
        x: result.tValues,
        y: result.sNRe,
        type: 'scatter',
        mode: 'lines',
        name: `Partial Sum S_${config.harmonics}(t)`,
        line: { color: outputPen, width: 2.5 },
      });

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 14, b: 46 },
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
        shapes: fig1Shapes,
        hovermode: false,
      };

      // ---- Fig. 2: Discrete Harmonic Line Spectrum ----
      const fig2Traces: Record<string, unknown>[] = [];
      const markerSz = config.harmonics > 25 ? 5.2 : 7.5;
      const stemW = config.harmonics > 25 ? 1.4 : 2.1;

      if (basisMode === 'complex') {
        const stems = buildStemCoords(result.kComplex, result.cMag);
        fig2Traces.push({
          x: stems.x,
          y: stems.y,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: outputPen, width: stemW },
        });
        fig2Traces.push({
          x: result.kComplex,
          y: result.cMag,
          type: 'scatter',
          mode: 'markers',
          name: '|c_k|',
          marker: { color: outputPen, size: markerSz },
        });
      } else {
        const cosOff = -0.11;
        const sinOff = 0.11;
        const aX = result.kTrig.map((k) => k + cosOff);
        const bX = result.kTrig.map((k) => k + sinOff);
        const aStems = buildStemCoords(aX, result.aK);
        const bStems = buildStemCoords(bX, result.bK);
        fig2Traces.push(
          {
            x: aStems.x,
            y: aStems.y,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color: inputPen, width: stemW },
          },
          {
            x: aX,
            y: result.aK,
            type: 'scatter',
            mode: 'markers',
            name: 'a_k (cos)',
            marker: { color: inputPen, size: markerSz },
          },
          {
            x: bStems.x,
            y: bStems.y,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color: outputPen, width: stemW },
          },
          {
            x: bX,
            y: result.bK,
            type: 'scatter',
            mode: 'markers',
            name: 'b_k (sin)',
            marker: { color: outputPen, size: markerSz, symbol: 'diamond' },
          }
        );
      }

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 14, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: `Harmonic index k (f_k = k / ${config.period} Hz)`,
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: specRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: basisMode === 'complex' ? '|c_k|' : 'a_k / b_k',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes ? { range: activeSpecY, autorange: false } : { autorange: true }),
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

      await Promise.all([
        Plotly.react(fig1Ref.current, fig1Traces as never[], fig1Layout as never, plotCfg as never),
        Plotly.react(fig2Ref.current, fig2Traces as never[], fig2Layout as never, plotCfg as never),
      ]);

      prevTimeSnapRef.current = {
        result,
        tValues: result.tValues,
        yValues: result.sNRe,
        xRange: [...timeRange] as [number, number],
        yRange: [...activeTimeY] as [number, number],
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
    basisMode,
    showTarget,
    lockAxes,
    fitRevision,
    structureKey,
    timeRange,
    specRange,
    activeTimeY,
    activeSpecY,
    config.harmonics,
    config.period,
    config.tStart,
    fig1Ref,
    fig2Ref,
    timeCrosshair.stageRef,
  ]);

  const handleExportPng = async (which: 'time' | 'spec') => {
    const el = which === 'time' ? fig1Ref.current : fig2Ref.current;
    if (!plotlyRef.current || !el || !hasValidSamples) return;
    await plotlyRef.current.downloadImage(el, {
      format: 'png',
      width: 1200,
      height: 580,
      filename: `sinepad-fourier-${which}-${config.id || 'signal'}`,
    });
  };

  const reactiveNote: { key: string; text: string } =
    result.maxAbsError > 0.08 && config.harmonics >= 15
      ? {
          key: 'gibbs',
          text: 'notice how ripples near jump edges refuse to shrink below ~9% even at high N — classic Gibbs phenomenon!',
        }
      : result.capturedPercent > 99.2
        ? {
            key: 'fast',
            text: 'over 99% of the signal power already fits inside these few harmonics!',
          }
        : {
            key: 'add',
            text: 'scrub Harmonics N up and watch higher terms carve sharper corners!',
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

      {/* Fig. 1: Periodic Waveform vs Fourier Partial Sum */}
      <figure className="notebook-figure" aria-label="Fig. 1: Periodic Fourier synthesis">
        <div className="legend-strip">
          <div className="legend-items">
            {showTarget && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.1" strokeDasharray="3 3" />
                </svg>
                <span>Periodic x(t)</span>
              </span>
            )}
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
              </svg>
              <span>Partial sum S_{config.harmonics}(t)</span>
            </span>
            <span className="legend-swatch-item">
              <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                <rect x="1" y="1" width="14" height="8" fill="var(--pen-highlight)" stroke="var(--pen-highlight-border)" strokeWidth="1.2" />
              </svg>
              <span>1 period T₀</span>
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showTarget}
              style={{
                background: showTarget ? 'var(--pen-input-wash)' : undefined,
                borderColor: showTarget ? 'var(--pen-input)' : undefined,
                color: showTarget ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => onShowTargetChange(!showTarget)}
            >
              Target x(t)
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
              <button type="button" className="btn btn-sm" onClick={() => setFitRevision((v) => v + 1)} disabled={!hasValidSamples}>
                <Maximize2 size={14} aria-hidden="true" />
                Fit Y
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => handleExportPng('time')} disabled={!hasValidSamples}>
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={timeCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label="Interactive Fourier series time synthesis plot."
          {...timeCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(220px, 28vh, 270px)' }}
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
              <strong style={{ color: 'var(--ink)' }}>Fix formula syntax to compute Fourier series</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message || 'Check expression and period.'}
              </span>
            </div>
          ) : (
            <>
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
              <svg ref={ghostSvgRef} className="plot-ghost-svg" aria-hidden="true">
                <path
                  ref={ghostPathRef}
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
          <div className="signal-props-strip" aria-label="Fourier synthesis convergence and Parseval power">
            <span className="signal-prop-item">
              <span className="signal-prop-label">Time Power</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.totalPeriodPower)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Captured Σ|c_k|²</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.capturedPower)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">RMSE</span>
              <span className="signal-prop-val">{result.rmse.toFixed(4)}</span>
            </span>
            <span className="signal-prop-badge">{result.capturedPercent.toFixed(1)}% power captured</span>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Periodic extension of <code className="mono">x₀(t)</code> over{' '}
          <code className="mono">T₀ = {config.period} s</code> (<code className="mono">f₀ = {(1 / config.period).toFixed(2)} Hz</code>) approximated by <code className="mono">N = {config.harmonics}</code> harmonics.
        </figcaption>
      </figure>

      {/* Fig. 2: Discrete Line Spectrum */}
      <figure className="notebook-figure" aria-label="Fig. 2: Harmonic line spectrum">
        <div className="legend-strip">
          <div className="legend-items">
            {basisMode === 'complex' ? (
              <span className="legend-swatch-item">
                <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                  <circle cx="11" cy="5" r="3.5" fill="var(--pen-output)" />
                </svg>
                <span>|c_k| (Complex FS)</span>
              </span>
            ) : (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                    <circle cx="11" cy="5" r="3.5" fill="var(--pen-input)" />
                  </svg>
                  <span>a_k (cos)</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                    <rect x="8" y="2" width="6" height="6" transform="rotate(45 11 5)" fill="var(--pen-output)" />
                  </svg>
                  <span>b_k (sin)</span>
                </span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <div
              role="group"
              aria-label="Fourier coefficient basis"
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
                  background: basisMode === 'complex' ? 'var(--pen-input-wash)' : 'transparent',
                  color: basisMode === 'complex' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onBasisModeChange('complex')}
              >
                Complex |c_k|
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  border: 'none',
                  borderRadius: 0,
                  background: basisMode === 'trig' ? 'var(--pen-input-wash)' : 'transparent',
                  color: basisMode === 'trig' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                }}
                onClick={() => onBasisModeChange('trig')}
              >
                Trig a_k / b_k
              </button>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setShowTable((v) => !v)} disabled={!hasValidSamples}>
              <Table size={14} aria-hidden="true" />
              {showTable ? 'Hide table' : 'Coefficients'}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExportPng('spec')} disabled={!hasValidSamples}>
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={specCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValidSamples ? 0 : undefined}
          aria-label="Interactive harmonic line spectrum stem plot."
          {...specCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(210px, 27vh, 260px)' }}
        >
          {hasValidSamples && (
            <>
              <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={specCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={specCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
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

        {showTable && hasValidSamples && (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-sans" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
              <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                Harmonic coefficients (k = 0..{Math.min(12, config.harmonics)})
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.32rem 0.55rem' }}>k</th>
                  <th style={{ padding: '0.32rem 0.55rem' }}>a_k (cos)</th>
                  <th style={{ padding: '0.32rem 0.55rem' }}>b_k (sin)</th>
                  <th style={{ padding: '0.32rem 0.55rem' }}>|c_k|</th>
                  <th style={{ padding: '0.32rem 0.55rem' }}>∠c_k (rad)</th>
                </tr>
              </thead>
              <tbody className="mono tabular">
                {result.rows.slice(0, 13).map((r) => (
                  <tr key={r.k} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.28rem 0.55rem' }}>{r.k}</td>
                    <td style={{ padding: '0.28rem 0.55rem', color: 'var(--pen-input)' }}>{formatCrosshairVal(r.aK)}</td>
                    <td style={{ padding: '0.28rem 0.55rem', color: 'var(--pen-output-text)' }}>{formatCrosshairVal(r.bK)}</td>
                    <td style={{ padding: '0.28rem 0.55rem' }}>{formatCrosshairVal(r.cMag)}</td>
                    <td style={{ padding: '0.28rem 0.55rem' }}>{Number.isFinite(r.cPhase) ? r.cPhase.toFixed(3) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Discrete frequency-domain line spectrum at integer multiples <code className="mono">k·ω₀ = k·{result.fundamentalOmega0.toFixed(2)} rad/s</code>.
        </figcaption>
      </figure>
    </div>
  );
}
