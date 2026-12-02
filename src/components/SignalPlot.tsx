import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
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
  const { theme } = useTheme();

  useEffect(() => {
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
      const secondaryColor = isDark ? '#f472b6' : '#db2777';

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
            line: { color: primaryColor, width: 2.2 },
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
            line: { color: primaryColor, width: 2.2 },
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
            line: { color: primaryColor, width: 2.2 },
          });
          traces.push({
            x: phaseSplit.x,
            y: phaseSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '∠x(t) (rad)',
            yaxis: 'y2',
            connectgaps: false,
            line: { color: secondaryColor, width: 1.8, dash: 'dash' },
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
            line: { color: '#fbbf24', width: 2.5 },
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
            arrowcolor: '#fbbf24',
            text: d.label,
            font: { color: '#fbbf24', size: 12, family: 'JetBrains Mono, monospace' },
            yshift: d.weight >= 0 ? 12 : -14,
          });
        }
      } else {
        // Discrete-time stem plot
        const buildStem = (vals: number[], name: string, color: string, offset = 0) => {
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
            marker: { color, size: 7 },
          });
        };

        if (!isComplex) {
          buildStem(re, 'x[n]', primaryColor);
        } else if (complexMode === 're-im') {
          buildStem(re, 'Re{x[n]}', primaryColor, -0.08);
          buildStem(im, 'Im{x[n]}', secondaryColor, 0.08);
        } else {
          const mag = re.map((r, i) => Math.hypot(r, im[i]));
          const phase = re.map((r, i) => Math.atan2(im[i], r));
          buildStem(mag, '|x[n]|', primaryColor, -0.08);
          traces.push({
            x: xValues,
            y: phase,
            type: 'scatter',
            mode: 'markers',
            name: '∠x[n] (rad)',
            yaxis: 'y2',
            marker: { color: secondaryColor, size: 6, symbol: 'diamond' },
          });
        }
      }

      const layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        margin: { l: 54, r: isComplex && complexMode === 'mag-phase' ? 54 : 20, t: 24, b: 46 },
        font: { color: textColor, family: 'Inter, sans-serif', size: 12 },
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
        legend: { orientation: 'h', y: 1.1, x: 0 },
        shapes,
        annotations,
        hovermode: 'closest',
      };

      await Plotly.react(
        containerRef.current,
        traces as never[],
        layout as never,
        {
          responsive: true,
          displaylogo: false,
          modeBarButtonsToRemove: ['lasso2d', 'select2d'],
        }
      );
    };

    renderPlot();
    return () => {
      cancelled = true;
    };
  }, [evaluated, complexMode, theme]);

  const handleExportPng = async () => {
    if (!plotlyRef.current || !containerRef.current) return;
    await plotlyRef.current.downloadImage(containerRef.current, {
      format: 'png',
      width: 1200,
      height: 600,
      filename: `seegnal-${evaluated.definition.id || 'signal'}`,
    });
  };

  return (
    <div className="card" style={{ padding: '0.85rem 1rem' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          marginBottom: '0.5rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
            {evaluated.definition.domain === 'ct' ? 'Continuous-Time Plot' : 'Discrete-Time Stem Plot'}
          </span>
          {evaluated.effectiveSampleRate && (
            <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              fs ≈ {evaluated.effectiveSampleRate.toFixed(1)} Hz ({evaluated.xValues.length} pts)
            </span>
          )}
          {evaluated.definition.domain === 'dt' && (
            <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {evaluated.xValues.length} samples
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {evaluated.isComplex && (
            <div style={{ display: 'inline-flex', borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border-strong)' }}>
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

          <button type="button" className="btn btn-sm" onClick={handleExportPng} title="Export plot as PNG">
            <Download size={14} />
            Export PNG
          </button>
        </div>
      </div>

      <div style={{ position: 'relative', width: '100%', height: 390 }}>
        {loadingPlot && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
              fontSize: '0.88rem',
            }}
          >
            Loading interactive plot…
          </div>
        )}
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  );
}
