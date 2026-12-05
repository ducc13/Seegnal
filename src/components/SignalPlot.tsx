import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { EvaluatedSignal } from '../core/signal/types';
import { MarginNote } from './MarginNote';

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
      const gridColor = readCssToken('--grid-major', '#c8d5d1');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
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
            line: { color: inputPen, width: 2 },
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
            line: { color: inputPen, width: 2 },
          });
          traces.push({
            x: imSplit.x,
            y: imSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: 'Im{x(t)}',
            connectgaps: false,
            line: { color: outputPen, width: 1.8, dash: 'dot' },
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
            line: { color: inputPen, width: 2 },
          });
          traces.push({
            x: phaseSplit.x,
            y: phaseSplit.y,
            type: 'scatter',
            mode: 'lines',
            name: '∠x(t) (rad)',
            yaxis: 'y2',
            connectgaps: false,
            line: { color: outputPen, width: 1.8, dash: 'dash' },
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
            line: { color: outputPen, width: 2.2 },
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
            arrowwidth: 2.2,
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
            line: { color, width: 1.6 },
          });
          traces.push({
            x: xValues.map((x) => x + offset),
            y: vals.map((v) => (Number.isFinite(v) ? v : null)),
            type: 'scatter',
            mode: 'markers',
            name,
            marker: { color, size: 6.5, symbol },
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
            marker: { color: outputPen, size: 6.5, symbol: 'diamond' },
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
          l: 54,
          r: isComplex && complexMode === 'mag-phase' ? 56 : 18,
          t: isComplex ? 40 : 24,
          b: 46,
        },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        xaxis: {
          title: definition.domain === 'ct' ? 't (time)' : 'n (sample index)',
          range: xRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 11, color: inkColor },
        },
        yaxis: {
          title: definition.domain === 'ct' ? 'x(t)' : 'x[n]',
          ...(activeYRange ? { range: activeYRange, autorange: false } : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 11, color: inkColor },
        },
        ...(isComplex && complexMode === 'mag-phase'
          ? {
              yaxis2: {
                title: 'Phase (rad)',
                overlaying: 'y',
                side: 'right',
                showgrid: false,
                range: [-Math.PI - 0.3, Math.PI + 0.3],
                tickfont: { family: 'JetBrains Mono, monospace', size: 11, color: outputPen },
              },
            }
          : {}),
        legend: { orientation: 'h', y: 1.14, x: 0, font: { family: 'Hanken Grotesk, sans-serif', size: 12 } },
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
  }, [evaluated, complexMode, theme, hasValidSamples, lockAxes, activeYRange, structureKey, fitRevision]);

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

  const marginNoteText =
    evaluated.diracs.length > 0
      ? 'Dirac impulses have infinite height — arrows mark area / weight!'
      : evaluated.discontinuityIndices.length > 0
        ? 'line breaks at jump discontinuities — never draw fake slopes!'
        : 'drag-box any region on the paper to zoom in on samples';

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
            <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
              <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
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
        style={{
          position: 'relative',
          width: '100%',
          height: 'clamp(280px, 46vh, 410px)',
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
          </>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <MarginNote text={marginNoteText} direction="up-left" />
      </div>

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
