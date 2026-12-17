import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { SignalsLabResult, SignalsLabTab } from '../core/signal/signalsLab';
import { MarginNote } from './MarginNote';
import { formatCrosshairVal, readCssToken } from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface SignalsLabPlotsProps {
  result: SignalsLabResult;
  activeTab: SignalsLabTab;
  onActiveTabChange: (tab: SignalsLabTab) => void;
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

function computeStableBounds(lists: number[][]): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const arr of lists) {
    for (const v of arr) {
      if (Number.isFinite(v)) {
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1.2, 1.2];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.2 : yMin - pad, yMax + pad];
  }
  return [yMin - span * 0.16, yMax + span * 0.16];
}

export function SignalsLabPlots({
  result,
  activeTab,
  onActiveTabChange,
}: SignalsLabPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(true);
  const [showIntermediateShift, setShowIntermediateShift] = useState(true);

  const { config } = result;
  const isDt = config.domain === 'dt';
  const hasValid = !result.error && result.coords.length > 0;

  const coordRange = useMemo<[number, number]>(() => {
    if (!hasValid) return [-5, 5];
    const lo = result.coords[0];
    const hi = result.coords[result.coords.length - 1];
    return isDt ? [lo - 0.6, hi + 0.6] : [lo, hi];
  }, [hasValid, result.coords, isDt]);

  const fig1YRange = useMemo<[number, number]>(() => {
    if (!hasValid) return [-1.2, 1.2];
    if (activeTab === 'even-odd') return computeStableBounds([result.xRe]);
    if (activeTab === 'transform') return computeStableBounds([result.xRe, result.transformedRe, result.shiftedRe]);
    return computeStableBounds([result.xRe]);
  }, [hasValid, activeTab, result.xRe, result.transformedRe, result.shiftedRe]);

  const fig2XRange = useMemo<[number, number]>(() => {
    if (activeTab === 'energy-power' && result.horizonCoords.length > 0) {
      return [0, result.horizonCoords[result.horizonCoords.length - 1] * 1.04];
    }
    return coordRange;
  }, [activeTab, result.horizonCoords, coordRange]);

  const fig2YRange = useMemo<[number, number]>(() => {
    if (!hasValid) return [-1.2, 1.2];
    if (activeTab === 'even-odd') return computeStableBounds([result.evenRe, result.oddRe]);
    if (activeTab === 'transform') return computeStableBounds([result.transformedRe]);
    return computeStableBounds([result.cumulativeEnergy, result.cumulativePower]);
  }, [hasValid, activeTab, result.evenRe, result.oddRe, result.transformedRe, result.cumulativeEnergy, result.cumulativePower]);

  const formatFig1Readout = useCallback(
    (idx: number) => {
      const c = result.coords[idx];
      const xv = result.xRe[idx];
      if (!Number.isFinite(c)) return '—';
      const head = isDt ? `n = ${c}` : `t = ${formatCrosshairVal(c)} s`;
      if (activeTab === 'transform') {
        const yv = result.transformedRe[idx];
        return `${head}  |  x = ${formatCrosshairVal(xv)}  |  y = ${formatCrosshairVal(yv)}`;
      }
      return `${head}  |  x = ${formatCrosshairVal(xv)}`;
    },
    [result.coords, result.xRe, result.transformedRe, isDt, activeTab]
  );

  const formatFig2Readout = useCallback(
    (idx: number) => {
      if (activeTab === 'energy-power') {
        const H = result.horizonCoords[idx];
        const eVal = result.cumulativeEnergy[idx];
        const pVal = result.cumulativePower[idx];
        if (!Number.isFinite(H)) return '—';
        return `${isDt ? 'N' : 'T'} = ${H}  |  E = ${formatCrosshairVal(eVal)} · P = ${formatCrosshairVal(pVal)}`;
      }
      const c = result.coords[idx];
      if (!Number.isFinite(c)) return '—';
      const head = isDt ? `n = ${c}` : `t = ${formatCrosshairVal(c)} s`;
      if (activeTab === 'even-odd') {
        return `${head}  |  x_e = ${formatCrosshairVal(result.evenRe[idx])} · x_o = ${formatCrosshairVal(result.oddRe[idx])}`;
      }
      return `${head}  |  y = ${formatCrosshairVal(result.transformedRe[idx])}`;
    },
    [activeTab, result.horizonCoords, result.cumulativeEnergy, result.cumulativePower, result.coords, result.evenRe, result.oddRe, result.transformedRe, isDt]
  );

  const fig1Crosshair = usePlotCrosshair({
    xValues: result.coords,
    primaryYValues: activeTab === 'transform' ? result.transformedRe : result.xRe,
    fallbackXRange: coordRange,
    fallbackYRange: fig1YRange,
    hasValidSamples: hasValid,
    loadingPlot,
    formatReadout: formatFig1Readout,
  });

  const fig2Crosshair = usePlotCrosshair({
    xValues: activeTab === 'energy-power' ? result.horizonCoords : result.coords,
    primaryYValues:
      activeTab === 'energy-power'
        ? result.cumulativeEnergy
        : activeTab === 'even-odd'
          ? result.evenRe
          : result.transformedRe,
    fallbackXRange: fig2XRange,
    fallbackYRange: fig2YRange,
    hasValidSamples: hasValid,
    loadingPlot,
    formatReadout: formatFig2Readout,
  });

  const fig1Ref = fig1Crosshair.plotRef;
  const fig2Ref = fig2Crosshair.plotRef;

  useEffect(() => {
    if (!hasValid) {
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
      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const refCurve = readCssToken('--ref-curve', '#4a5568');
      const highlightBorder = readCssToken('--pen-highlight-border', '#e5a93c');

      const uiRev = `${config.id}|${activeTab}|${isDt}|${showIntermediateShift}`;
      const coordLabel = isDt ? 'n (sample index)' : 't (s)';

      const pushSeries = (
        arr: Record<string, unknown>[],
        xs: number[],
        ys: number[],
        breaks: number[],
        name: string,
        color: string,
        dash: 'solid' | 'dot' | 'dash' = 'solid',
        offset = 0,
        symbol = 'circle'
      ) => {
        if (isDt) {
          const sx = xs.map((x) => x + offset);
          const stems = buildStemCoords(sx, ys);
          arr.push(
            {
              x: stems.x,
              y: stems.y,
              type: 'scatter',
              mode: 'lines',
              showlegend: false,
              hoverinfo: 'skip',
              line: { color, width: 1.7 },
            },
            {
              x: sx,
              y: ys,
              type: 'scatter',
              mode: 'markers',
              name,
              marker: { color, size: 7, symbol },
            }
          );
        } else {
          const split = splitAtDiscontinuities(xs, ys, breaks);
          arr.push({
            x: split.x,
            y: split.y,
            type: 'scatter',
            mode: 'lines',
            name,
            connectgaps: false,
            line: { color, width: dash === 'solid' ? 2.4 : 1.9, dash },
          });
        }
      };

      // ---- Fig. 1 ----
      const fig1Traces: Record<string, unknown>[] = [];
      const fig1Shapes: Record<string, unknown>[] = [];
      const fig1Annotations: Record<string, unknown>[] = [];

      if (activeTab === 'transform') {
        pushSeries(
          fig1Traces,
          result.coords,
          result.xRe,
          result.xBreaks,
          'Original x',
          inputPen,
          'dot',
          isDt ? -0.14 : 0
        );
        if (showIntermediateShift && !isDt) {
          pushSeries(
            fig1Traces,
            result.coords,
            result.shiftedRe,
            [],
            'Shifted step',
            refCurve,
            'dash'
          );
        }
        pushSeries(
          fig1Traces,
          result.coords,
          result.transformedRe,
          result.transformedBreaks,
          'Transformed y',
          outputPen,
          'solid',
          isDt ? 0.14 : 0,
          'diamond'
        );

        if (
          result.mappedOriginCoord !== null &&
          result.mappedOriginCoord >= coordRange[0] &&
          result.mappedOriginCoord <= coordRange[1]
        ) {
          fig1Shapes.push({
            type: 'line',
            xref: 'x',
            yref: 'paper',
            x0: result.mappedOriginCoord,
            x1: result.mappedOriginCoord,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.6, dash: 'dash' },
          });
          fig1Annotations.push({
            x: result.mappedOriginCoord,
            y: 0.98,
            xref: 'x',
            yref: 'paper',
            xanchor: 'left',
            yanchor: 'top',
            xshift: 4,
            showarrow: false,
            text: `Origin moves → ${Number(result.mappedOriginCoord.toFixed(2))}`,
            font: { color: highlightBorder, size: 11, family: 'JetBrains Mono, monospace' },
          });
        }
      } else {
        pushSeries(
          fig1Traces,
          result.coords,
          result.xRe,
          result.xBreaks,
          isDt ? 'x[n]' : 'x(t)',
          inputPen,
          'solid'
        );
      }

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 14, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: { text: coordLabel, font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor }, standoff: 8 },
          range: coordRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: activeTab === 'transform' ? 'x & y' : isDt ? 'x[n]' : 'x(t)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: fig1YRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes: fig1Shapes,
        annotations: fig1Annotations,
        hovermode: false,
      };

      // ---- Fig. 2 ----
      const fig2Traces: Record<string, unknown>[] = [];
      if (activeTab === 'even-odd') {
        pushSeries(
          fig2Traces,
          result.coords,
          result.evenRe,
          result.evenBreaks,
          'Even part x_e',
          inputPen,
          'solid',
          isDt ? -0.12 : 0
        );
        pushSeries(
          fig2Traces,
          result.coords,
          result.oddRe,
          result.oddBreaks,
          'Odd part x_o',
          outputPen,
          'solid',
          isDt ? 0.12 : 0,
          'diamond'
        );
      } else if (activeTab === 'transform') {
        pushSeries(
          fig2Traces,
          result.coords,
          result.transformedRe,
          result.transformedBreaks,
          isDt ? 'y[n] = x[a·n + b]' : 'y(t) = x(a·t + b)',
          outputPen,
          'solid'
        );
      } else {
        fig2Traces.push(
          {
            x: result.horizonCoords,
            y: result.cumulativeEnergy,
            type: 'scatter',
            mode: 'lines+markers',
            name: 'Cumulative Energy E(T)',
            line: { color: inputPen, width: 2.3 },
            marker: { size: 6.5 },
          },
          {
            x: result.horizonCoords,
            y: result.cumulativePower,
            type: 'scatter',
            mode: 'lines+markers',
            name: 'Avg Power P(T)',
            line: { color: outputPen, width: 2.2, dash: 'dash' },
            marker: { size: 6.5, symbol: 'diamond' },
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
            text:
              activeTab === 'energy-power'
                ? isDt ? 'Window half-width N (samples)' : 'Window half-width T (s)'
                : coordLabel,
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: fig2XRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text:
              activeTab === 'even-odd'
                ? 'x_e & x_o'
                : activeTab === 'transform'
                  ? 'y (transformed)'
                  : 'Energy E & Power P',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: fig2YRange,
          autorange: false,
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
    };

    renderAll();
    return () => {
      cancelled = true;
    };
  }, [
    hasValid,
    result,
    activeTab,
    isDt,
    theme,
    showIntermediateShift,
    config.id,
    coordRange,
    fig1YRange,
    fig2XRange,
    fig2YRange,
    fig1Ref,
    fig2Ref,
  ]);

  const handleExportPng = async () => {
    if (!plotlyRef.current || !fig2Ref.current || !hasValid) return;
    await plotlyRef.current.downloadImage(fig2Ref.current, {
      format: 'png',
      width: 1200,
      height: 580,
      filename: `sinepad-signals-${activeTab}`,
    });
  };

  const tabNote =
    activeTab === 'even-odd'
      ? `E = E_even + E_odd always holds on symmetric intervals: ${formatCrosshairVal(result.evenEnergyWindow)} + ${formatCrosshairVal(result.oddEnergyWindow)} = ${formatCrosshairVal(result.totalEnergyWindow)}`
      : activeTab === 'transform'
        ? `origin moves to (${0} − ${config.shiftB}) / ${config.scaleA} = ${result.mappedOriginCoord !== null ? result.mappedOriginCoord.toFixed(2) : '—'}!`
        : result.classification === 'Energy Signal'
          ? 'cumulative energy plateaus to a finite limit while average power P → 0!'
          : result.classification === 'Power Signal'
            ? 'energy grows endlessly with T while average power settles to a nonzero constant!'
            : 'both energy and power grow without bound as T increases!';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Workspace Mode Tabs */}
      <div className="notebook-figure" style={{ padding: '0.75rem 1rem' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
          }}
        >
          <div
            role="tablist"
            aria-label="Signal analysis mode"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}
          >
            {(
              [
                { id: 'even-odd', label: 'Even / Odd Split' },
                { id: 'transform', label: 'Time Transform x(at+b)' },
                { id: 'energy-power', label: 'Energy vs. Power' },
              ] as Array<{ id: SignalsLabTab; label: string }>
            ).map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="btn btn-sm"
                  style={{
                    background: active ? 'var(--pen-input-wash)' : 'var(--paper-card)',
                    borderColor: active ? 'var(--pen-input)' : 'var(--border-hairline)',
                    color: active ? 'var(--pen-input)' : 'var(--ink-secondary)',
                  }}
                  onClick={() => onActiveTabChange(t.id)}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <span className="signal-prop-badge">
            {result.classification}
            {result.estimatedPeriod !== null ? ` · Period ${result.estimatedPeriod}` : ''}
          </span>
        </div>
      </div>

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

      {/* Fig. 1 */}
      <figure className="notebook-figure" aria-label="Fig. 1: Original / transformed signal">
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
                  strokeWidth="2.2"
                  strokeDasharray={activeTab === 'transform' ? '3 3' : undefined}
                />
              </svg>
              <span>Original {isDt ? 'x[n]' : 'x(t)'}</span>
            </span>
            {activeTab === 'transform' && (
              <>
                {showIntermediateShift && !isDt && (
                  <span className="legend-swatch-item">
                    <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                      <line x1="0" y1="4" x2="22" y2="4" stroke="var(--ref-curve)" strokeWidth="1.9" strokeDasharray="4 3" />
                    </svg>
                    <span>Step 1: x(t + b)</span>
                  </span>
                )}
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
                  </svg>
                  <span>Result {isDt ? 'x[a·n + b]' : 'x(a·t + b)'}</span>
                </span>
              </>
            )}
          </div>

          {activeTab === 'transform' && !isDt && (
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showIntermediateShift}
              onClick={() => setShowIntermediateShift((v) => !v)}
            >
              Show shift intermediate
            </button>
          )}
        </div>

        <div
          ref={fig1Crosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValid ? 0 : undefined}
          aria-label="Interactive signal figure 1."
          {...fig1Crosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(200px, 25vh, 245px)' }}
        >
          {!hasValid ? (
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
              <strong style={{ color: 'var(--ink)' }}>Fix formula syntax to analyze signal</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message}
              </span>
            </div>
          ) : (
            <>
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={fig1Crosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={fig1Crosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
                  <div
                    ref={fig1Crosshair.pillRef}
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
          <strong>Fig. 1:</strong> {activeTab === 'transform' ? 'Original signal vs shifted/scaled result.' : 'Base waveform over symmetric range.'}
        </figcaption>
      </figure>

      {/* Fig. 2 */}
      <figure className="notebook-figure" aria-label="Fig. 2: Signal decomposition or classification">
        <div className="legend-strip">
          <div className="legend-items">
            {activeTab === 'even-odd' && (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.3" />
                  </svg>
                  <span>Even part x_e</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.3" />
                  </svg>
                  <span>Odd part x_o</span>
                </span>
              </>
            )}
            {activeTab === 'transform' && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
                </svg>
                <span>Transformed output {isDt ? 'y[n]' : 'y(t)'}</span>
              </span>
            )}
            {activeTab === 'energy-power' && (
              <>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.3" />
                  </svg>
                  <span>Cumulative Energy E(T)</span>
                </span>
                <span className="legend-swatch-item">
                  <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                    <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" strokeDasharray="4 3" />
                  </svg>
                  <span>Avg Power P(T)</span>
                </span>
              </>
            )}
          </div>

          <button type="button" className="btn btn-sm" onClick={handleExportPng} disabled={!hasValid}>
            <Download size={14} aria-hidden="true" />
            PNG
          </button>
        </div>

        <div
          ref={fig2Crosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValid ? 0 : undefined}
          aria-label="Interactive analysis figure 2."
          {...fig2Crosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(210px, 26vh, 255px)' }}
        >
          {hasValid && (
            <>
              <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={fig2Crosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={fig2Crosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
                  <div
                    ref={fig2Crosshair.pillRef}
                    className="plot-crosshair-pill mono tabular"
                    role="status"
                    aria-live="polite"
                  />
                </>
              )}
            </>
          )}
        </div>

        {hasValid && (
          <div className="signal-props-strip" aria-label="Signal parity and energy breakdown">
            <span className="signal-prop-item">
              <span className="signal-prop-label">Symmetry</span>
              <span className="signal-prop-val">{result.parityLabel}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">E_total (window)</span>
              <span className="signal-prop-val">{formatCrosshairVal(result.totalEnergyWindow)}</span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">E_even + E_odd</span>
              <span className="signal-prop-val">
                {formatCrosshairVal(result.evenEnergyWindow)} + {formatCrosshairVal(result.oddEnergyWindow)}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Period</span>
              <span className="signal-prop-val">
                {result.estimatedPeriod !== null ? `${result.estimatedPeriod} ${isDt ? 'samples' : 's'}` : 'Aperiodic'}
              </span>
            </span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={`${activeTab}-${result.classification}`} text={tabNote} direction="up-left" />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong>{' '}
          {activeTab === 'even-odd'
            ? 'Symmetric even part x_e plus antisymmetric odd part x_o reconstructs x identically.'
            : activeTab === 'transform'
              ? 'Final transformed output showing combined scale, reversal, and shift.'
              : 'Horizon scaling distinguishing finite-energy pulses from infinite-energy periodic power signals.'}
        </figcaption>
      </figure>
    </div>
  );
}
