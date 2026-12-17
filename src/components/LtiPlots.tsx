import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { LtiEvaluationResult, LtiPropertyTab } from '../core/signal/lti';
import { MarginNote } from './MarginNote';
import { formatCrosshairVal, readCssToken } from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface LtiPlotsProps {
  result: LtiEvaluationResult;
  activeTab: LtiPropertyTab;
  onActiveTabChange: (tab: LtiPropertyTab) => void;
}

const PROPERTY_TABS: LtiPropertyTab[] = [
  'linearity',
  'time-invariance',
  'causality',
  'memory',
  'stability',
];

function computeStableBounds(a: number[], b: number[]): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of [...a, ...b]) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1.5, 1.5];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.2 : yMin - pad, yMax + pad];
  }
  return [yMin - span * 0.16, yMax + span * 0.16];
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

export function LtiPlots({ result, activeTab, onActiveTabChange }: LtiPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(true);

  const prop = result.properties[activeTab];
  const isDt = result.config.domain === 'dt';
  const hasValid = !result.error && prop.coords.length > 0;

  const xRange = useMemo<[number, number]>(() => {
    if (!hasValid) return [-5, 5];
    const lo = prop.coords[0];
    const hi = prop.coords[prop.coords.length - 1];
    return isDt ? [lo - 0.6, hi + 0.6] : [lo, hi];
  }, [hasValid, prop.coords, isDt]);

  const yRange = useMemo<[number, number]>(
    () => computeStableBounds(prop.seriesA, prop.seriesB),
    [prop.seriesA, prop.seriesB]
  );

  const formatReadout = useCallback(
    (idx: number) => {
      const c = prop.coords[idx];
      const va = prop.seriesA[idx];
      const vb = prop.seriesB[idx];
      if (!Number.isFinite(c)) return '—';
      const coordStr = isDt ? `n = ${c}` : `t = ${formatCrosshairVal(c)} s`;
      return `${coordStr}  |  A: ${formatCrosshairVal(va)}  |  B: ${formatCrosshairVal(vb)}`;
    },
    [prop.coords, prop.seriesA, prop.seriesB, isDt]
  );

  const crosshair = usePlotCrosshair({
    xValues: prop.coords,
    primaryYValues: prop.seriesA,
    fallbackXRange: xRange,
    fallbackYRange: yRange,
    hasValidSamples: hasValid,
    loadingPlot,
    formatReadout,
  });

  const figRef = crosshair.plotRef;

  useEffect(() => {
    if (!hasValid) {
      setLoadingPlot(false);
      if (plotlyRef.current && figRef.current) {
        plotlyRef.current.purge(figRef.current);
      }
      return;
    }

    let cancelled = false;
    const render = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !figRef.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const highlightFill = readCssToken('--pen-highlight', 'rgba(229, 169, 60, 0.14)');
      const highlightBorder = readCssToken('--pen-highlight-border', '#e5a93c');

      const traces: Record<string, unknown>[] = [];
      const shapes: Record<string, unknown>[] = [];
      const annotations: Record<string, unknown>[] = [];

      if (prop.highlightCoord !== undefined) {
        shapes.push(
          {
            type: 'rect',
            xref: 'x',
            yref: 'paper',
            x0: xRange[0],
            x1: prop.highlightCoord,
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
            x0: prop.highlightCoord,
            x1: prop.highlightCoord,
            y0: 0,
            y1: 1,
            line: { color: highlightBorder, width: 1.7, dash: 'dash' },
          }
        );
        annotations.push({
          x: prop.highlightCoord,
          y: 0.98,
          xref: 'x',
          yref: 'paper',
          xanchor: 'right',
          yanchor: 'top',
          xshift: -6,
          showarrow: false,
          text: 'Before step arrives (future leak zone)',
          font: { color: highlightBorder, size: 11, family: 'JetBrains Mono, monospace' },
        });
      }

      if (isDt) {
        const aX = prop.coords.map((c) => c - 0.12);
        const bX = prop.coords.map((c) => c + 0.12);
        const stemsA = buildStemCoords(aX, prop.seriesA);
        const stemsB = buildStemCoords(bX, prop.seriesB);
        traces.push(
          {
            x: stemsA.x,
            y: stemsA.y,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color: inputPen, width: 1.7 },
          },
          {
            x: aX,
            y: prop.seriesA.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'markers',
            name: prop.seriesALabel,
            marker: { color: inputPen, size: 7 },
          },
          {
            x: stemsB.x,
            y: stemsB.y,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color: outputPen, width: 1.7 },
          },
          {
            x: bX,
            y: prop.seriesB.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'markers',
            name: prop.seriesBLabel,
            marker: { color: outputPen, size: 6.5, symbol: 'diamond' },
          }
        );
      } else {
        traces.push(
          {
            x: prop.coords,
            y: prop.seriesA.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'lines',
            name: prop.seriesALabel,
            line: { color: inputPen, width: 2.5 },
          },
          {
            x: prop.coords,
            y: prop.seriesB.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'lines',
            name: prop.seriesBLabel,
            line: { color: outputPen, width: 2.3, dash: 'dash' },
          }
        );
      }

      const layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: `${result.config.id}|${activeTab}|${isDt}`,
        margin: { l: 58, r: 16, t: 16, b: 46 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: isDt ? 'n (sample index)' : 't (s)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: xRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'Output Amplitude',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: yRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes,
        annotations,
        hovermode: false,
      };

      await Plotly.react(
        figRef.current,
        traces as never[],
        layout as never,
        {
          responsive: true,
          displaylogo: false,
          modeBarButtonsToRemove: ['lasso2d', 'select2d'],
        } as never
      );
    };

    render();
    return () => {
      cancelled = true;
    };
  }, [hasValid, prop, activeTab, result.config.id, isDt, xRange, yRange, theme, figRef]);

  const handleExportPng = async () => {
    if (!plotlyRef.current || !figRef.current || !hasValid) return;
    await plotlyRef.current.downloadImage(figRef.current, {
      format: 'png',
      width: 1200,
      height: 580,
      filename: `sinepad-lti-${activeTab}`,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* 5-Property Diagnostic Scorecard */}
      <section className="notebook-figure" aria-label="System property scorecard">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
            5-Property Probe Scorecard
          </h2>
          <span
            className="signal-prop-badge"
            style={
              result.isLti
                ? undefined
                : {
                    background: 'var(--pen-output-wash)',
                    color: 'var(--pen-output-text)',
                    borderColor: 'var(--pen-output)',
                  }
            }
          >
            {result.isLti ? 'Passed LTI Probe Tests' : 'NOT LTI (counterexample found)'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: '0.5rem',
            marginTop: '0.65rem',
          }}
        >
          {PROPERTY_TABS.map((key) => {
            const p = result.properties[key];
            const selected = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                className="btn"
                aria-pressed={selected}
                onClick={() => onActiveTabChange(key)}
                style={{
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '0.25rem',
                  padding: '0.55rem 0.7rem',
                  height: 'auto',
                  whiteSpace: 'normal',
                  textAlign: 'left',
                  background: selected ? 'var(--pen-input-wash)' : 'var(--paper-card)',
                  borderColor: selected ? 'var(--pen-input)' : 'var(--border-hairline)',
                }}
              >
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{p.label}</span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    color: p.passed ? 'var(--success-text)' : 'var(--pen-output-text)',
                  }}
                >
                  {p.passed ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
                  {p.verdict}
                </span>
              </button>
            );
          })}
        </div>

        <p
          className="ui-sans"
          style={{ margin: '0.6rem 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}
        >
          Probe note: &ldquo;Passed tests&rdquo; means no violation was found on our finite test waveforms (not an
          exhaustive algebraic proof); any failed test shows a failing counterexample below the plot.
        </p>
      </section>

      {/* Fig. 1: Probe Test Comparison Plot */}
      <figure className="notebook-figure" aria-label={`Interactive ${prop.label} probe test plot`}>
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.4" />
              </svg>
              <span>A: {prop.seriesALabel || 'Series A'}</span>
            </span>
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" strokeDasharray="4 3" />
              </svg>
              <span>B: {prop.seriesBLabel || 'Series B'}</span>
            </span>
          </div>

          <button type="button" className="btn btn-sm" onClick={handleExportPng} disabled={!hasValid}>
            <Download size={14} aria-hidden="true" />
            PNG
          </button>
        </div>

        <div
          ref={crosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValid ? 0 : undefined}
          aria-label={`Interactive ${prop.label} probe plot.`}
          {...crosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(250px, 34vh, 330px)' }}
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
              <strong style={{ color: 'var(--ink)' }}>Fix system formula to run LTI probes</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.error?.hint || result.error?.message}
              </span>
            </div>
          ) : (
            <>
              <div ref={figRef} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={crosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={crosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
                  <div
                    ref={crosshair.pillRef}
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
          <div
            className="signal-props-strip"
            style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.35rem' }}
          >
            <span className="ui-sans" style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
              <strong>{prop.verdict}:</strong> {prop.detail}
            </span>
            {prop.counterExample && (
              <span
                className="ui-sans"
                style={{ fontSize: '0.88rem', color: 'var(--pen-output-text)' }}
              >
                <strong>Counterexample:</strong> {prop.counterExample}
              </span>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote
            noteKey={`${activeTab}-${prop.passed}`}
            text={
              prop.passed
                ? `two curves match — passed our ${prop.label.toLowerCase()} tests (not a proof)`
                : `curves separate cleanly — counterexample disproves ${prop.label.toLowerCase()}!`
            }
            direction="up-left"
          />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Automated numerical probe test on sample inputs for{' '}
          <strong>{prop.label}</strong> (empirical counterexample check, not a symbolic proof).
        </figcaption>
      </figure>
    </div>
  );
}
