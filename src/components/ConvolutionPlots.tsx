import { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Maximize2, Table, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { ConvolutionFrame, ConvolutionResult } from '../core/signal/convolution';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import { MarginNote } from './MarginNote';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface ConvolutionPlotsProps {
  result: ConvolutionResult;
  frame: ConvolutionFrame;
}

function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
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
    return [yMin - pad, yMax + pad];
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
    return [-yMax * 0.14, yMax * 1.18];
  }
  const pad = span * 0.18;
  return [yMin - pad, yMax + pad];
}

export function ConvolutionPlots({ result, frame }: ConvolutionPlotsProps) {
  const fig1Ref = useRef<HTMLDivElement | null>(null);
  const fig2Ref = useRef<HTMLDivElement | null>(null);
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(true);
  const [fitRevision, setFitRevision] = useState(0);
  const [showTable, setShowTable] = useState(false);
  const { theme } = useTheme();

  const hasValidSamples =
    !result.xError && !result.hError && result.tauValues.length > 0 && result.outAxis.length > 0;

  const { config } = result;
  const structureKey = `${config.domain}|${config.xExpression}|${config.hExpression}|${config.tMin}|${config.tMax}|${config.tauMin}|${config.tauMax}|${config.nMin}|${config.nMax}|${config.kMin}|${config.kMax}`;

  // Pre-compute fixed envelope across x, h, and output y so sliding h(t-tau) never rescales axes
  const stableRanges = useMemo(() => {
    if (!hasValidSamples) {
      return { overlapY: [-1.2, 1.2] as [number, number], outY: [-1.2, 1.2] as [number, number] };
    }
    const hMaxEstimate: number[] = [];
    if (result.compiledH) {
      const empty = {};
      for (const tau of result.tauValues) {
        const hv = result.compiledH.evaluateAt(tau, empty);
        if (Number.isFinite(hv.re)) hMaxEstimate.push(hv.re);
      }
    }
    let maxAbsX = 1;
    for (const x of result.xRe) {
      if (Number.isFinite(x)) maxAbsX = Math.max(maxAbsX, Math.abs(x));
    }
    let maxAbsH = 1;
    for (const h of hMaxEstimate) {
      if (Number.isFinite(h)) maxAbsH = Math.max(maxAbsH, Math.abs(h));
    }
    const overlapExtras = [
      ...hMaxEstimate,
      ...frame.prodRe,
      ...result.xDiracs.flatMap((d) => [0, d.weight]),
      ...result.hDiracs.flatMap((d) => [0, d.weight]),
      ...(Math.abs(maxAbsX * maxAbsH) <= 20 ? [maxAbsX * maxAbsH, -maxAbsX * maxAbsH] : []),
    ];
    const overlapY = computeStableBounds(result.xRe, overlapExtras);
    const outY = computeStableBounds(
      result.yRe,
      result.yDiracs.flatMap((d) => [0, d.weight])
    );
    return { overlapY, outY };
  }, [hasValidSamples, result, frame.prodRe]);

  const lockedRef = useRef<{
    key: string;
    overlapY: [number, number];
    outY: [number, number];
  }>({
    key: '',
    overlapY: [-1.2, 1.2],
    outY: [-1.2, 1.2],
  });

  if (hasValidSamples && lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      overlapY: stableRanges.overlapY,
      outY: stableRanges.outY,
    };
  }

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
    const renderBoth = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !fig1Ref.current || !fig2Ref.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const gridColor = readCssToken('--plot-grid', '#c8d5d1');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#c8452b');
      const highlightFill =
        theme === 'light' ? 'rgba(242, 212, 92, 0.42)' : 'rgba(242, 212, 92, 0.28)';
      const highlightBorder = readCssToken('--pen-highlight-border', '#c5a427');

      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;
      const tauRange: [number, number] =
        config.domain === 'ct'
          ? [config.tauMin, config.tauMax]
          : [config.kMin - 0.5, config.kMax + 0.5];
      const outRange: [number, number] =
        config.domain === 'ct'
          ? [config.tMin, config.tMax]
          : [config.nMin - 0.5, config.nMax + 0.5];

      // ---- Fig 1: Flip, Shift, Multiply ----
      const fig1Traces: Record<string, unknown>[] = [];
      const fig1Shapes: Record<string, unknown>[] = [];
      const fig1Annotations: Record<string, unknown>[] = [];

      if (config.domain === 'ct') {
        const prodSplit = splitAtDiscontinuities(
          result.tauValues,
          frame.prodRe,
          frame.prodDiscontinuityIndices
        );
        fig1Traces.push({
          x: prodSplit.x,
          y: prodSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'x(τ)·h(t − τ)',
          fill: 'tozeroy',
          fillcolor: highlightFill,
          connectgaps: false,
          line: { color: highlightBorder, width: 1.2 },
        });

        const xSplit = splitAtDiscontinuities(
          result.tauValues,
          result.xRe,
          result.xDiscontinuityIndices
        );
        fig1Traces.push({
          x: xSplit.x,
          y: xSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'x(τ)',
          connectgaps: false,
          line: { color: inputPen, width: 2.5 },
        });

        const hSplit = splitAtDiscontinuities(
          result.tauValues,
          frame.hShiftedRe,
          frame.hDiscontinuityIndices
        );
        fig1Traces.push({
          x: hSplit.x,
          y: hSplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'h(t − τ)',
          connectgaps: false,
          line: { color: outputPen, width: 2.4, dash: 'dash' },
        });

        // Symbolic Dirac impulses for x(τ) and shifted h(t − τ)
        for (const d of result.xDiracs) {
          fig1Shapes.push({
            type: 'line',
            x0: d.position,
            x1: d.position,
            y0: 0,
            y1: d.weight,
            line: { color: inputPen, width: 2.1 },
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
            arrowsize: 1.2,
            arrowwidth: 2,
            arrowcolor: inputPen,
            text: d.label.replace(/\bt\b/g, 'τ'),
            font: { color: inputPen, size: 11, family: 'JetBrains Mono, monospace' },
            yshift: d.weight >= 0 ? 12 : -14,
          });
        }

        for (const d of frame.hShiftedDiracs) {
          fig1Shapes.push({
            type: 'line',
            x0: d.position,
            x1: d.position,
            y0: 0,
            y1: d.weight,
            line: { color: outputPen, width: 2.1, dash: 'dot' },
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
            arrowsize: 1.2,
            arrowwidth: 2,
            arrowcolor: outputPen,
            text: `h_shifted (${d.weight.toFixed(2)})`,
            font: { color: outputPen, size: 11, family: 'JetBrains Mono, monospace' },
            yshift: d.weight >= 0 ? 12 : -14,
          });
        }
      } else {
        const pushStem = (vals: number[], name: string, color: string, offset: number, symbol: string) => {
          const sx: Array<number | null> = [];
          const sy: Array<number | null> = [];
          for (let i = 0; i < result.tauValues.length; i++) {
            const v = vals[i];
            if (!Number.isFinite(v)) continue;
            const x = result.tauValues[i] + offset;
            sx.push(x, x, null);
            sy.push(0, v, null);
          }
          fig1Traces.push({
            x: sx,
            y: sy,
            type: 'scatter',
            mode: 'lines',
            showlegend: false,
            hoverinfo: 'skip',
            line: { color, width: 2 },
          });
          fig1Traces.push({
            x: result.tauValues.map((k) => k + offset),
            y: vals,
            type: 'scatter',
            mode: 'markers',
            name,
            marker: { color, size: 7.5, symbol },
          });
        };
        pushStem(result.xRe, 'x[k]', inputPen, -0.14, 'circle');
        pushStem(frame.hShiftedRe, 'h[n − k]', outputPen, 0, 'diamond');
        pushStem(frame.prodRe, 'x[k]·h[n − k]', highlightBorder, 0.14, 'square');
      }

      const fig1Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 18, t: 22, b: 50 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: config.domain === 'ct' ? 'τ (integration variable)' : 'k (summation index)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: tauRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: config.domain === 'ct' ? 'Amplitude' : 'Sample value',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes
            ? { range: lockedRef.current.overlapY, autorange: false }
            : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes: fig1Shapes,
        annotations: fig1Annotations,
        hovermode: 'closest',
      };

      // ---- Fig 2: Output Convolution Signal y(t) / y[n] ----
      const fig2Traces: Record<string, unknown>[] = [];
      const fig2Shapes: Record<string, unknown>[] = [
        {
          type: 'line',
          x0: frame.cursor,
          x1: frame.cursor,
          y0: 0,
          y1: frame.yAtCursorRe,
          line: { color: inkColor, width: 1.2, dash: 'dot' },
        },
      ];
      const fig2Annotations: Record<string, unknown>[] = [];

      if (config.domain === 'ct') {
        const ySplit = splitAtDiscontinuities(
          result.outAxis,
          result.yRe,
          result.yDiscontinuityIndices
        );
        fig2Traces.push({
          x: ySplit.x,
          y: ySplit.y,
          type: 'scatter',
          mode: 'lines',
          name: 'y(t) = (x * h)(t)',
          connectgaps: false,
          line: { color: outputPen, width: 2.6 },
        });
        fig2Traces.push({
          x: [frame.cursor],
          y: [frame.yAtCursorRe],
          type: 'scatter',
          mode: 'markers',
          name: 'Current y(t)',
          marker: {
            color: highlightFill,
            size: 11,
            line: { color: outputPen, width: 2.2 },
          },
        });
        for (const d of result.yDiracs) {
          fig2Shapes.push({
            type: 'line',
            x0: d.position,
            x1: d.position,
            y0: 0,
            y1: d.weight,
            line: { color: outputPen, width: 2.2 },
          });
          fig2Annotations.push({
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
            font: { color: outputPen, size: 11, family: 'JetBrains Mono, monospace' },
            yshift: d.weight >= 0 ? 12 : -14,
          });
        }
      } else {
        const sx: Array<number | null> = [];
        const sy: Array<number | null> = [];
        for (let i = 0; i < result.outAxis.length; i++) {
          sx.push(result.outAxis[i], result.outAxis[i], null);
          sy.push(0, result.yRe[i], null);
        }
        fig2Traces.push({
          x: sx,
          y: sy,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: outputPen, width: 2 },
        });
        fig2Traces.push({
          x: result.outAxis,
          y: result.yRe,
          type: 'scatter',
          mode: 'markers',
          name: 'y[n]',
          marker: { color: outputPen, size: 7.5 },
        });
        fig2Traces.push({
          x: [frame.cursor],
          y: [frame.yAtCursorRe],
          type: 'scatter',
          mode: 'markers',
          name: 'Current y[n]',
          marker: {
            color: highlightFill,
            size: 11,
            line: { color: outputPen, width: 2.2 },
          },
        });
      }

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 18, t: 22, b: 50 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13.5 },
        showlegend: false,
        xaxis: {
          title: {
            text: config.domain === 'ct' ? 't (shift / output time)' : 'n (shift / output index)',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          range: outRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: config.domain === 'ct' ? 'y(t)' : 'y[n]',
            font: { size: 14.5, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 8,
          },
          ...(lockAxes
            ? { range: lockedRef.current.outY, autorange: false }
            : { autorange: true }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.5,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        shapes: fig2Shapes,
        annotations: fig2Annotations,
        hovermode: 'closest',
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

    renderBoth();
    return () => {
      cancelled = true;
    };
  }, [hasValidSamples, result, frame, theme, lockAxes, fitRevision, structureKey, config]);

  const cursorLabel =
    config.domain === 'ct'
      ? `y(${frame.cursor.toFixed(2)}) ≈ ${frame.yAtCursorRe.toFixed(4)}`
      : `y[${Math.round(frame.cursor)}] = ${frame.yAtCursorRe.toFixed(4)}`;

  const sampleRows = useMemo(() => {
    if (!hasValidSamples) return [];
    const total = result.outAxis.length;
    const step = Math.max(1, Math.floor(total / 12));
    const rows: Array<{ x: string; y: string }> = [];
    for (let i = 0; i < total && rows.length < 14; i += step) {
      rows.push({
        x: config.domain === 'ct' ? result.outAxis[i].toFixed(2) : String(result.outAxis[i]),
        y: Number.isFinite(result.yRe[i]) ? result.yRe[i].toFixed(4) : 'NaN',
      });
    }
    return rows;
  }, [hasValidSamples, result, config.domain]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Fig. 1: Flip, Shift & Multiply */}
      <figure className="notebook-figure" aria-label="Fig. 1: Flip, shift, and multiply signals on integration axis">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
              </svg>
              <span>{config.domain === 'ct' ? 'x(τ)' : 'x[k]'}</span>
            </span>
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="4 3" />
              </svg>
              <span>{config.domain === 'ct' ? 'h(t − τ)' : 'h[n − k]'}</span>
            </span>
            <span className="legend-swatch-item">
              <span
                style={{
                  display: 'inline-block',
                  width: 14,
                  height: 10,
                  background: 'var(--pen-highlight)',
                  border: '1px solid var(--pen-highlight-border)',
                  borderRadius: 2,
                }}
              />
              <span>{config.domain === 'ct' ? 'Overlap x·h' : 'Product x·h'}</span>
            </span>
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

        <div style={{ position: 'relative', width: '100%', height: 'clamp(250px, 36vh, 330px)' }}>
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
              <strong style={{ color: 'var(--ink)' }}>Fix expression syntax to view overlap</strong>
              <span style={{ fontSize: '0.92rem' }}>
                {result.xError?.message || result.hError?.message || 'Check integration bounds.'}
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
                  }}
                >
                  Loading interactive plot…
                </div>
              )}
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote
            text={
              config.domain === 'ct'
                ? 'yellow area = integral giving y(t) right now!'
                : 'sum of highlighted stems = y[n]!'
            }
            direction="up-left"
          />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Flipping <code className="mono">h</code> and shifting by{' '}
          <code className="mono">{config.domain === 'ct' ? `t = ${frame.cursor.toFixed(2)}` : `n = ${Math.round(frame.cursor)}`}</code>{' '}
          against stationary <code className="mono">x</code>.
        </figcaption>
      </figure>

      {/* Fig. 2: Output Convolution Waveform */}
      <figure className="notebook-figure" aria-label="Fig. 2: Resulting convolution output">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.2" />
              </svg>
              <span>{config.domain === 'ct' ? 'y(t) = (x * h)(t)' : 'y[n] = (x * h)[n]'}</span>
            </span>
            <span className="mono tabular" style={{ fontSize: '0.86rem', color: 'var(--pen-output-text)', fontWeight: 600 }}>
              {hasValidSamples ? cursorLabel : '—'}
            </span>
            {hasValidSamples && config.domain === 'ct' && (
              <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                Numerical trapz (Δτ ≈ {result.dtau.toFixed(4)})
              </span>
            )}
          </div>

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
        </div>

        <div style={{ position: 'relative', width: '100%', height: 'clamp(240px, 34vh, 310px)' }}>
          {hasValidSamples && <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />}
        </div>

        {showTable && hasValidSamples && (
          <div style={{ overflowX: 'auto' }}>
            <table className="ui-sans" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', textAlign: 'left' }}>
              <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
                Output convolution samples ({sampleRows.length} representative points)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>{config.domain === 'ct' ? 't' : 'n'}</th>
                  <th style={{ padding: '0.35rem 0.6rem' }}>{config.domain === 'ct' ? 'y(t)' : 'y[n]'}</th>
                </tr>
              </thead>
              <tbody className="mono tabular">
                {sampleRows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                    <td style={{ padding: '0.3rem 0.6rem' }}>{row.x}</td>
                    <td style={{ padding: '0.3rem 0.6rem', color: 'var(--pen-output-text)' }}>{row.y}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Output <code className="mono">{config.domain === 'ct' ? 'y(t)' : 'y[n]'}</code>{' '}
          {config.domain === 'ct'
            ? `(trapezoidal integral over τ ∈ [${config.tauMin}, ${config.tauMax}]; impulse sifting handled analytically).`
            : `(exact discrete sum over k ∈ [${config.kMin}, ${config.kMax}]).`}
        </figcaption>
      </figure>
    </div>
  );
}
