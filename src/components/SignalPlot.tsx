import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Table } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { EvaluatedSignal } from '../core/signal/types';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface SignalPlotProps {
  evaluated: EvaluatedSignal;
  complexMode: 're-im' | 'mag-phase';
  onComplexModeChange: (mode: 're-im' | 'mag-phase') => void;
}

export function SignalPlot({ evaluated, complexMode, onComplexModeChange }: SignalPlotProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(true);
  const [showSampleTable, setShowSampleTable] = useState(false);
  const { theme } = useTheme();

  const hasValidSamples = !evaluated.error && evaluated.xValues.length > 0;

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
      const isDark = theme === 'dark';
      const gridColor = isDark ? '#1e293b' : '#e2e8f0';
      const zeroColor = isDark ? '#475569' : '#94a3b8';
      const textColor = isDark ? '#cbd5e1' : '#334155';
      const primaryColor = isDark ? '#38bdf8' : '#0284c7';
      const secondaryColor = isDark ? '#f59e0b' : '#d97706';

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
            line: { color: primaryColor, width: 2.3 },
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
            line: { color: primaryColor, width: 2.3 },
          });
          traces.push({
            x: imSplit.x,
            y: imSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: 'Im{x(t)}',
            connectgaps: false,
            line: { color: secondaryColor, width: 2, dash: 'dot' },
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
            line: { color: primaryColor, width: 2.3 },
          });
          traces.push({
            x: phaseSplit.x,
            y: phaseSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '∠x(t) (rad)',
            yaxis: 'y2',
            connectgaps: false,
            line: { color: secondaryColor, width: 1.9, dash: 'dash' },
          });
        }

        // Draw symbolic Dirac impulses as vertical arrows
        for (const d of diracs) {
          shapes.push({
            type: 'line',
            x0: d.position,
            x1: d.position,
            y0: 0,
            y1: d.weight,
            line: { color: secondaryColor, width: 2.5 },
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
            arrowwidth: 2.5,
            arrowcolor: secondaryColor,
            text: d.label,
            font: { color: secondaryColor, size: 12, family: 'JetBrains Mono, monospace' },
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
            line: { color, width: 1.8 },
          });
          traces.push({
            x: xValues.map((x) => x + offset),
            y: vals.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'markers',
            name,
            marker: { color, size: 7, symbol },
          });
        };

        if (!isComplex) {
          buildStem(re, 'x[n]', primaryColor);
        } else if (complexMode === 're-im') {
          buildStem(re, 'Re{x[n]}', primaryColor, -0.08, 'circle');
          buildStem(im, 'Im{x[n]}', secondaryColor, 0.08, 'diamond');
        } else {
          const mag = re.map((r, i) => Math.hypot(r, im[i]));
          const phase = re.map((r, i) => Math.atan2(im[i], r));
          buildStem(mag, '|x[n]|', primaryColor, -0.08, 'circle');
          traces.push({
            x: xValues,
            y: phase,
            type: 'scatter',
            mode: 'markers',
            name: '∠x[n] (rad)',
            yaxis: 'y2',
            marker: { color: secondaryColor, size: 7, symbol: 'diamond' },
          });
        }
      }

      const layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        margin: {
          l: 54,
          r: isComplex && complexMode === 'mag-phase' ? 56 : 18,
          t: isComplex ? 40 : 26,
          b: 46,
        },
        font: { color: textColor, family: 'Source Sans 3, sans-serif', size: 13 },
        xaxis: {
          title: definition.domain === 'ct' ? 't (time)' : 'n (sample index)',
          gridcolor: gridColor,
          zerolinecolor: zeroColor,
          zerolinewidth: 1.5,
        },
        yaxis: {
          title: definition.domain === 'ct' ? 'x(t)' : 'x[n]',
          gridcolor: gridColor,
          zerolinecolor: zeroColor,
          zerolinewidth: 1.5,
        },
        ...(isComplex && complexMode === 'mag-phase'
          ? {
              yaxis2: {
                title: 'Phase (rad)',
                overlaying: 'y',
                side: 'right',
                showgrid: false,
                range: [-Math.PI - 0.3, Math.PI + 0.3],
              },
            }
          : {}),
        legend: { orientation: 'h', y: 1.12, x: 0 },
        shapes,
        annotations,
        hovermode: 'closest',
      };

      await Plotly.react(containerRef.current, traces as never[], layout as never, {
        responsive: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
      });
    };

    renderPlot();
    return () => {
      cancelled = true;
    };
  }, [evaluated, complexMode, theme, hasValidSamples]);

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

  return (
    <section className="card" aria-label={plotSummary} style={{ padding: '1rem 1.1rem' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          marginBottom: '0.65rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0.6rem', minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
            {evaluated.definition.domain === 'ct' ? 'Continuous-Time Plot' : 'Discrete-Time Stem Plot'}
          </h2>
          {evaluated.effectiveSampleRate && (
            <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              fs ≈ {evaluated.effectiveSampleRate.toFixed(1)} Hz · {evaluated.xValues.length.toLocaleString()} pts
            </span>
          )}
          {evaluated.definition.domain === 'dt' && hasValidSamples && (
            <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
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
                  background: complexMode === 're-im' ? 'var(--accent-soft)' : 'transparent',
                  color: complexMode === 're-im' ? 'var(--accent)' : 'var(--text-secondary)',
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
                  background: complexMode === 'mag-phase' ? 'var(--accent-soft)' : 'transparent',
                  color: complexMode === 'mag-phase' ? 'var(--accent)' : 'var(--text-secondary)',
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
        style={{
          position: 'relative',
          width: '100%',
          height: 'clamp(280px, 46vh, 410px)',
          borderRadius: 'var(--r-sm)',
          background: 'var(--bg-input)',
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
              color: 'var(--text-secondary)',
              gap: '0.4rem',
            }}
          >
            <strong style={{ color: 'var(--text-primary)' }}>
              {evaluated.error ? 'Expression needs a fix before plotting' : 'No samples in current range'}
            </strong>
            <span style={{ fontSize: '0.92rem', maxWidth: '46ch' }}>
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
                  color: 'var(--text-muted)',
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
          </>
        )}
      </div>

      {showSampleTable && hasValidSamples && (
        <div style={{ marginTop: '0.85rem', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
            <caption style={{ textAlign: 'left', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
              Sampled points for {evaluated.definition.expression} (showing {tableRows.length} representative samples)
            </caption>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <th style={{ padding: '0.35rem 0.6rem' }}>{evaluated.definition.domain === 'ct' ? 't' : 'n'}</th>
                <th style={{ padding: '0.35rem 0.6rem' }}>{evaluated.isComplex ? 'Re{x}' : 'x'}</th>
                {evaluated.isComplex && <th style={{ padding: '0.35rem 0.6rem' }}>Im{'{x}'}</th>}
              </tr>
            </thead>
            <tbody className="mono tabular">
              {tableRows.map((row, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '0.3rem 0.6rem' }}>{row.x}</td>
                  <td style={{ padding: '0.3rem 0.6rem', color: 'var(--accent)' }}>{row.re}</td>
                  {evaluated.isComplex && <td style={{ padding: '0.3rem 0.6rem' }}>{row.im}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
