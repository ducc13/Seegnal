import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Move, PlusCircle, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { ZTransformConfig, ZTransformResult } from '../core/signal/ztransform';
import { MarginNote } from './MarginNote';
import {
  formatCrosshairVal,
  readCssToken,
} from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];
type InteractionMode = 'drag' | 'add-pole' | 'add-zero';

interface ZTransformPlotsProps {
  result: ZTransformResult;
  showDb: boolean;
  onShowDbChange: (v: boolean) => void;
  onUpdateConfig: (patch: Partial<ZTransformConfig>, clearMeta?: boolean) => void;
  onAddRoot: (kind: 'pole' | 'zero', re: number, im: number) => void;
}

const PLANE_SIZE = 360;
const PLANE_BOUND = 2.0; // visible Re/Im in [-2.0, 2.0]

function toSvgX(re: number): number {
  return ((re + PLANE_BOUND) / (2 * PLANE_BOUND)) * PLANE_SIZE;
}

function toSvgY(im: number): number {
  return ((PLANE_BOUND - im) / (2 * PLANE_BOUND)) * PLANE_SIZE;
}

function toWorldCoords(
  clientX: number,
  clientY: number,
  svg: SVGSVGElement,
  snap: boolean
): { re: number; im: number } {
  const rect = svg.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  let re = -PLANE_BOUND + nx * 2 * PLANE_BOUND;
  let im = PLANE_BOUND - ny * 2 * PLANE_BOUND;
  if (snap) {
    if (Math.abs(im) < 0.065) im = 0;
    if (Math.abs(re) < 0.045) re = 0;
    const r = Math.hypot(re, im);
    if (Math.abs(r - 1) < 0.055 && r > 1e-4) {
      re /= r;
      im /= r;
    }
  }
  return {
    re: Number(Math.max(-1.85, Math.min(1.85, re)).toFixed(3)),
    im: Number(Math.max(-1.85, Math.min(1.85, im)).toFixed(3)),
  };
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

export function ZTransformPlots({
  result,
  showDb,
  onShowDbChange,
  onUpdateConfig,
  onAddRoot,
}: ZTransformPlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [tool, setTool] = useState<InteractionMode>('drag');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [dragState, setDragState] = useState<{
    kind: 'pole' | 'zero';
    id: string;
    flippedSign: boolean;
  } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string>('Drag any × pole or ○ zero on the z-plane');

  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(false);
  const [fitRevision, setFitRevision] = useState(0);

  const { config } = result;
  const freqRange = useMemo<[number, number]>(() => [-Math.PI, Math.PI], []);
  const impRange = useMemo<[number, number]>(() => {
    if (result.nValues.length === 0) return [-4, 24];
    return [result.nValues[0] - 0.6, result.nValues[result.nValues.length - 1] + 0.6];
  }, [result.nValues]);

  const primaryFreqY = showDb ? result.freqMagDb : result.freqMag;

  const computedFreqBounds = useMemo<[number, number]>(() => {
    if (showDb) {
      const finite = result.freqMagDb.filter(Number.isFinite);
      const peak = finite.length ? Math.max(...finite, 0) : 0;
      const min = finite.length ? Math.max(peak - 80, Math.min(...finite, -40)) : -60;
      return [min - 4, peak + 6];
    }
    return computeStableBounds(result.freqMag);
  }, [result.freqMag, result.freqMagDb, showDb]);

  const computedImpBounds = useMemo<[number, number]>(() => {
    const raw = computeStableBounds(result.hRe, result.hIsComplex ? result.hIm : []);
    // Cap huge unstable spikes softly on auto fit so early samples stay readable
    const lo = Math.max(-25, raw[0]);
    const hi = Math.min(25, raw[1]);
    return hi > lo ? [lo, hi] : raw;
  }, [result.hRe, result.hIm, result.hIsComplex]);

  const structureKey = `${config.id}|${showDb}|${config.nMin}|${config.nMax}`;
  const lockedRef = useRef<{
    key: string;
    freqY: [number, number];
    impY: [number, number];
  }>({
    key: '',
    freqY: [0, 5],
    impY: [-1, 2],
  });

  if (lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      freqY: computedFreqBounds,
      impY: computedImpBounds,
    };
  }

  const formatFreqReadout = useCallback(
    (idx: number) => {
      const w = result.omegaValues[idx];
      const m = showDb ? result.freqMagDb[idx] : result.freqMag[idx];
      const ph = result.freqPhase[idx];
      if (!Number.isFinite(w)) return '—';
      const magStr = showDb
        ? `${Number.isFinite(m) ? m.toFixed(1) : '—'} dB`
        : `|H| = ${formatCrosshairVal(m)}`;
      const phStr = Number.isFinite(ph) ? ` · ∠${ph.toFixed(2)} rad` : '';
      return `ω̂ = ${w.toFixed(3)} rad  |  ${magStr}${phStr}`;
    },
    [result.omegaValues, result.freqMag, result.freqMagDb, result.freqPhase, showDb]
  );

  const formatImpReadout = useCallback(
    (idx: number) => {
      const n = result.nValues[idx];
      const hr = result.hRe[idx];
      const hi = result.hIm[idx];
      if (!Number.isFinite(n)) return '—';
      if (!result.hIsComplex) return `n = ${n}  |  h[n] = ${formatCrosshairVal(hr)}`;
      const sgn = hi >= 0 ? '+' : '−';
      return `n = ${n}  |  h[n] = ${formatCrosshairVal(hr)} ${sgn} j${formatCrosshairVal(Math.abs(hi))}`;
    },
    [result.nValues, result.hRe, result.hIm, result.hIsComplex]
  );

  const freqCrosshair = usePlotCrosshair({
    xValues: result.omegaValues,
    primaryYValues: primaryFreqY,
    fallbackXRange: freqRange,
    fallbackYRange: lockAxes ? lockedRef.current.freqY : computedFreqBounds,
    hasValidSamples: true,
    loadingPlot,
    formatReadout: formatFreqReadout,
  });

  const impCrosshair = usePlotCrosshair({
    xValues: result.nValues,
    primaryYValues: result.hRe,
    fallbackXRange: impRange,
    fallbackYRange: lockAxes ? lockedRef.current.impY : computedImpBounds,
    hasValidSamples: result.nValues.length > 0,
    loadingPlot,
    formatReadout: formatImpReadout,
  });

  const fig2Ref = freqCrosshair.plotRef;
  const fig3Ref = impCrosshair.plotRef;

  useEffect(() => {
    let cancelled = false;
    const renderPlots = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !fig2Ref.current || !fig3Ref.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const outputFill =
        theme === 'light' ? 'rgba(217, 65, 38, 0.08)' : 'rgba(255, 107, 74, 0.11)';
      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;

      // Fig. 2: Frequency Response on |z| = 1
      const fig2Traces: Record<string, unknown>[] = [
        {
          x: result.omegaValues,
          y: primaryFreqY.map((v) => (Number.isFinite(v) ? v : null)),
          type: 'scatter',
          mode: 'lines',
          name: showDb ? '|H| (dB)' : '|H(e^jω̂)|',
          fill: showDb ? undefined : 'tozeroy',
          fillcolor: outputFill,
          line: { color: outputPen, width: 2.4 },
        },
      ];

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 12, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        xaxis: {
          title: {
            text: 'ω̂ (rad / sample)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          range: freqRange,
          autorange: false,
          tickvals: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
          ticktext: ['−π', '−π/2', '0', 'π/2', 'π'],
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: showDb ? '|H| (dB)' : '|H(e^jω̂)|',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes ? { range: lockedRef.current.freqY, autorange: false } : { range: computedFreqBounds, autorange: false }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      // Fig. 3: Impulse Response h[n]
      const fig3Traces: Record<string, unknown>[] = [];
      const hStems = buildStemCoords(result.nValues, result.hRe);
      fig3Traces.push({
        x: hStems.x,
        y: hStems.y,
        type: 'scatter',
        mode: 'lines',
        showlegend: false,
        hoverinfo: 'skip',
        line: { color: inputPen, width: result.nValues.length > 60 ? 1.4 : 2 },
      });
      fig3Traces.push({
        x: result.nValues,
        y: result.hRe,
        type: 'scatter',
        mode: 'markers',
        name: 'h[n]',
        marker: { color: inputPen, size: result.nValues.length > 60 ? 5.5 : 7 },
      });
      if (result.hIsComplex) {
        const imStems = buildStemCoords(result.nValues, result.hIm);
        fig3Traces.push({
          x: imStems.x,
          y: imStems.y,
          type: 'scatter',
          mode: 'lines',
          showlegend: false,
          hoverinfo: 'skip',
          line: { color: outputPen, width: 1.6 },
        });
        fig3Traces.push({
          x: result.nValues,
          y: result.hIm,
          type: 'scatter',
          mode: 'markers',
          name: 'Im{h[n]}',
          marker: { color: outputPen, size: 6.5, symbol: 'diamond' },
        });
      }

      const fig3Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 12, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        xaxis: {
          title: {
            text: 'n (sample index)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          range: impRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'h[n]',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes ? { range: lockedRef.current.impY, autorange: false } : { range: computedImpBounds, autorange: false }),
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
        Plotly.react(fig2Ref.current, fig2Traces as never[], fig2Layout as never, plotCfg as never),
        Plotly.react(fig3Ref.current, fig3Traces as never[], fig3Layout as never, plotCfg as never),
      ]);
    };

    renderPlots();
    return () => {
      cancelled = true;
    };
  }, [
    result,
    theme,
    showDb,
    lockAxes,
    fitRevision,
    structureKey,
    freqRange,
    impRange,
    primaryFreqY,
    computedFreqBounds,
    computedImpBounds,
    fig2Ref,
    fig3Ref,
  ]);

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    if (tool === 'add-pole' || tool === 'add-zero') {
      const { re, im } = toWorldCoords(e.clientX, e.clientY, svg, snapEnabled);
      onAddRoot(tool === 'add-pole' ? 'pole' : 'zero', re, im);
      setTool('drag');
      setHoverInfo(`Added ${tool === 'add-pole' ? 'pole' : 'zero'} at ${re.toFixed(2)} + j${im.toFixed(2)}`);
    }
  };

  const handleRootPointerDown = (
    e: React.PointerEvent,
    kind: 'pole' | 'zero',
    id: string,
    flippedSign: boolean
  ) => {
    if (tool !== 'drag') return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDragState({ kind, id, flippedSign });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const { re, im } = toWorldCoords(e.clientX, e.clientY, svg, snapEnabled);
    if (!dragState) {
      const r = Math.hypot(re, im);
      setHoverInfo(`z = ${re.toFixed(2)} ${im >= 0 ? '+' : '−'} j${Math.abs(im).toFixed(2)}  (|z| = ${r.toFixed(2)})`);
      return;
    }

    const storedIm = dragState.flippedSign ? -im : im;
    if (dragState.kind === 'pole') {
      onUpdateConfig(
        {
          poles: config.poles.map((p) =>
            p.id === dragState.id ? { ...p, re, im: storedIm } : p
          ),
        },
        true
      );
    } else {
      onUpdateConfig(
        {
          zeros: config.zeros.map((z) =>
            z.id === dragState.id ? { ...z, re, im: storedIm } : z
          ),
        },
        true
      );
    }
    const r = Math.hypot(re, im);
    setHoverInfo(
      `${dragState.kind === 'pole' ? 'Pole' : 'Zero'}: ${re.toFixed(2)} ${storedIm >= 0 ? '+' : '−'} j${Math.abs(storedIm).toFixed(2)}  (|z| = ${r.toFixed(2)})`
    );
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState) {
      svgRef.current?.releasePointerCapture?.(e.pointerId);
      setDragState(null);
    }
  };

  const handleExportPng = async () => {
    if (!plotlyRef.current || !fig2Ref.current) return;
    await plotlyRef.current.downloadImage(fig2Ref.current, {
      format: 'png',
      width: 1200,
      height: 550,
      filename: `sinepad-ztransform-${config.id || 'freq'}`,
    });
  };

  // Compute SVG pixel path for shaded ROC (square [-PLANE_BOUND..PLANE_BOUND] optionally minus inner hole!)
  const cx = toSvgX(0);
  const cy = toSvgY(0);
  const pxPerUnit = PLANE_SIZE / (2 * PLANE_BOUND);
  const rUnitPx = 1 * pxPerUnit;
  const rInPx = result.rocInner * pxPerUnit;
  const rOutPx = Number.isFinite(result.rocOuter) ? result.rocOuter * pxPerUnit : PLANE_SIZE * 2;

  const rocPathD = (() => {
    const outerRect = `M 0 0 H ${PLANE_SIZE} V ${PLANE_SIZE} H 0 Z`;
    const circleAt = (r: number) =>
      `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`;

    if (result.rocOuter === Infinity) {
      if (result.rocInner <= 1e-6) return outerRect;
      return `${outerRect} ${circleAt(rInPx)}`;
    }
    if (result.rocInner <= 1e-6) {
      return circleAt(rOutPx);
    }
    return `${circleAt(rOutPx)} ${circleAt(rInPx)}`;
  })();

  const reactiveNote: { key: string; text: string } = !result.isBiboStable
    ? {
        key: 'unstable',
        text: 'unit circle |z| = 1 sits outside the shaded ROC — system is NOT BIBO stable!',
      }
    : result.isCausal
      ? {
          key: 'causal-stable',
          text: 'all poles lie safely inside |z| = 1 — shaded ROC contains the unit circle!',
        }
      : {
          key: 'noncausal-stable',
          text: 'shaded ROC encloses |z| = 1 — stable, non-causal impulse response!',
        };

  // Silence unused import lint when splitAtDiscontinuities isn't directly needed unless discontinuous phase jumps happen
  const phaseDisplayText = result.isBiboStable
    ? 'Valid DTFT along unit circle |z| = 1'
    : 'Unstable algebraic |H(e^jω̂)| (unit circle outside ROC)';
  void splitAtDiscontinuities;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {result.warnings.length > 0 && (
        <div
          className="ui-sans"
          style={{
            padding: '0.6rem 0.85rem',
            borderRadius: 'var(--r-sm)',
            background: result.isBiboStable ? 'var(--pen-highlight)' : 'var(--pen-output-wash)',
            border: `1px solid ${result.isBiboStable ? 'var(--pen-highlight-border)' : 'var(--pen-output)'}`,
            color: result.isBiboStable ? 'var(--ink)' : 'var(--pen-output-text)',
            fontSize: '0.88rem',
            lineHeight: 1.45,
          }}
        >
          {result.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      {/* Fig. 1: Interactive Complex z-Plane */}
      <figure className="notebook-figure" aria-label="Fig. 1: Interactive complex z-plane">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <line x1="3" y1="3" x2="13" y2="13" stroke="var(--pen-output)" strokeWidth="2.2" />
                <line x1="13" y1="3" x2="3" y2="13" stroke="var(--pen-output)" strokeWidth="2.2" />
              </svg>
              <span>
                Pole ({result.expandedPoles.filter((p) => p.mag > 1e-6).length + result.originPoleCount}
                {result.originPoleCount > 0 ? `, ${result.originPoleCount} at z=0` : ''})
              </span>
            </span>
            <span className="legend-swatch-item">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="4.8" fill="none" stroke="var(--pen-input)" strokeWidth="2" />
              </svg>
              <span>
                Zero ({result.expandedZeros.filter((z) => z.mag > 1e-6).length + result.originZeroCount}
                {result.originZeroCount > 0 ? `, ${result.originZeroCount} at z=0` : ''})
              </span>
            </span>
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
              <span>ROC: {result.rocLabel}</span>
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'drag'}
              style={{
                background: tool === 'drag' ? 'var(--pen-input-wash)' : undefined,
                borderColor: tool === 'drag' ? 'var(--pen-input)' : undefined,
                color: tool === 'drag' ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => setTool('drag')}
            >
              <Move size={14} aria-hidden="true" />
              Drag
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'add-pole'}
              style={{
                background: tool === 'add-pole' ? 'var(--pen-output-wash)' : undefined,
                borderColor: tool === 'add-pole' ? 'var(--pen-output)' : undefined,
                color: tool === 'add-pole' ? 'var(--pen-output-text)' : undefined,
              }}
              onClick={() => setTool((m) => (m === 'add-pole' ? 'drag' : 'add-pole'))}
            >
              <PlusCircle size={14} aria-hidden="true" />
              Place × Pole
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'add-zero'}
              style={{
                background: tool === 'add-zero' ? 'var(--pen-input-wash)' : undefined,
                borderColor: tool === 'add-zero' ? 'var(--pen-input)' : undefined,
                color: tool === 'add-zero' ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => setTool((m) => (m === 'add-zero' ? 'drag' : 'add-zero'))}
            >
              <PlusCircle size={14} aria-hidden="true" />
              Place ○ Zero
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={snapEnabled}
              onClick={() => setSnapEnabled((s) => !s)}
              title="Snap gently to Real/Imag axes and |z|=1 unit circle"
            >
              Snap: {snapEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <div
            style={{
              width: 'min(100%, 380px)',
              aspectRatio: '1 / 1',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--border-hairline)',
              background: 'var(--paper-card)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${PLANE_SIZE} ${PLANE_SIZE}`}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
                cursor: tool === 'drag' ? (dragState ? 'grabbing' : 'default') : 'crosshair',
                touchAction: 'none',
              }}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
              role="img"
              aria-label="Interactive complex z-plane showing poles, zeros, unit circle, and Region of Convergence"
            >
              {/* ROC Shaded Fill */}
              <path
                d={rocPathD}
                fill={
                  result.isBiboStable
                    ? theme === 'light'
                      ? 'rgba(42, 140, 102, 0.13)'
                      : 'rgba(72, 187, 138, 0.14)'
                    : theme === 'light'
                      ? 'rgba(217, 65, 38, 0.1)'
                      : 'rgba(255, 107, 74, 0.12)'
                }
                fillRule="evenodd"
              />

              {/* Subtle grid circles & axes */}
              {[0.5, 1.5].map((r) => (
                <circle
                  key={r}
                  cx={cx}
                  cy={cy}
                  r={r * pxPerUnit}
                  fill="none"
                  stroke="var(--grid-minor)"
                  strokeWidth="1"
                  strokeDasharray="2 4"
                />
              ))}
              <line x1={0} y1={cy} x2={PLANE_SIZE} y2={cy} stroke="var(--ink-muted)" strokeWidth="1.2" />
              <line x1={cx} y1={0} x2={cx} y2={PLANE_SIZE} stroke="var(--ink-muted)" strokeWidth="1.2" />

              {/* Axis tick labels */}
              <text x={PLANE_SIZE - 26} y={cy - 6} fill="var(--ink-muted)" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                Re(z)
              </text>
              <text x={cx + 6} y={14} fill="var(--ink-muted)" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                Im(z)
              </text>
              <text x={toSvgX(1) + 4} y={cy + 13} fill="var(--ink-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
                +1
              </text>
              <text x={toSvgX(-1) - 18} y={cy + 13} fill="var(--ink-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
                −1
              </text>

              {/* ROC Dashed Boundary Circles */}
              {result.rocInner > 1e-6 && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={rInPx}
                  fill="none"
                  stroke="var(--pen-output)"
                  strokeWidth="1.4"
                  strokeDasharray="5 4"
                />
              )}
              {Number.isFinite(result.rocOuter) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={rOutPx}
                  fill="none"
                  stroke="var(--pen-output)"
                  strokeWidth="1.4"
                  strokeDasharray="5 4"
                />
              )}

              {/* Unit Circle |z| = 1 */}
              <circle
                cx={cx}
                cy={cy}
                r={rUnitPx}
                fill="none"
                stroke={result.isBiboStable ? 'var(--success-text)' : 'var(--pen-highlight-border)'}
                strokeWidth="2"
              />
              <text
                x={cx + rUnitPx * 0.72}
                y={cy - rUnitPx * 0.72 - 5}
                fill={result.isBiboStable ? 'var(--success-text)' : 'var(--pen-output-text)'}
                fontSize="10.5"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                |z|=1
              </text>

              {/* Implicit Origin Zeros / Poles at z = 0 from converting negative powers z^-1 to positive z */}
              {result.originZeroCount > 0 && (
                <g pointerEvents="none">
                  <title>
                    {`Implicit zero${result.originZeroCount > 1 ? 's' : ''} at z = 0 (×${result.originZeroCount}): denominator z⁻¹ order exceeds numerator order, creating z^${result.originZeroCount} in positive powers of z.`}
                  </title>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={6.5}
                    fill="var(--paper-card)"
                    stroke="var(--pen-input)"
                    strokeWidth="2.2"
                  />
                  <text
                    x={cx + 9}
                    y={cy - 7}
                    fill="var(--pen-input)"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {result.originZeroCount > 1 ? `0 (×${result.originZeroCount})` : 'z=0'}
                  </text>
                </g>
              )}
              {result.originPoleCount > 0 && (
                <g pointerEvents="none">
                  <title>
                    {`Implicit pole${result.originPoleCount > 1 ? 's' : ''} at z = 0 (×${result.originPoleCount}): numerator z⁻¹ order exceeds denominator order, creating z^−${result.originPoleCount} (factor 1/z^${result.originPoleCount}).`}
                  </title>
                  <line
                    x1={cx - 5.5}
                    y1={cy - 5.5}
                    x2={cx + 5.5}
                    y2={cy + 5.5}
                    stroke="var(--pen-output)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <line
                    x1={cx + 5.5}
                    y1={cy - 5.5}
                    x2={cx - 5.5}
                    y2={cy + 5.5}
                    stroke="var(--pen-output)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <text
                    x={cx + 9}
                    y={cy - 7}
                    fill="var(--pen-output-text)"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {result.originPoleCount > 1 ? `0 (×${result.originPoleCount})` : 'z=0'}
                  </text>
                </g>
              )}

              {/* Zeros (○) */}
              {config.zeros.map((z) => {
                const zx = toSvgX(z.re);
                const zy = toSvgY(z.im);
                const zyConj = toSvgY(-z.im);
                return (
                  <g key={z.id}>
                    <g
                      style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                      onPointerDown={(e) => handleRootPointerDown(e, 'zero', z.id, false)}
                    >
                      <circle cx={zx} cy={zy} r={14} fill="transparent" />
                      <circle
                        cx={zx}
                        cy={zy}
                        r={6.5}
                        fill="var(--paper-card)"
                        stroke="var(--pen-input)"
                        strokeWidth="2.4"
                      />
                    </g>
                    {z.conjugatePair && Math.abs(z.im) > 1e-5 && (
                      <g
                        style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                        onPointerDown={(e) => handleRootPointerDown(e, 'zero', z.id, true)}
                      >
                        <circle cx={zx} cy={zyConj} r={14} fill="transparent" />
                        <circle
                          cx={zx}
                          cy={zyConj}
                          r={6.5}
                          fill="var(--paper-card)"
                          stroke="var(--pen-input)"
                          strokeWidth="2.4"
                        />
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Poles (×) */}
              {config.poles.map((p) => {
                const px = toSvgX(p.re);
                const py = toSvgY(p.im);
                const pyConj = toSvgY(-p.im);
                const drawX = (xPos: number, yPos: number, flipped: boolean) => (
                  <g
                    style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                    onPointerDown={(e) => handleRootPointerDown(e, 'pole', p.id, flipped)}
                  >
                    <circle cx={xPos} cy={yPos} r={14} fill="transparent" />
                    <line
                      x1={xPos - 5.8}
                      y1={yPos - 5.8}
                      x2={xPos + 5.8}
                      y2={yPos + 5.8}
                      stroke="var(--pen-output)"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                    <line
                      x1={xPos + 5.8}
                      y1={yPos - 5.8}
                      x2={xPos - 5.8}
                      y2={yPos + 5.8}
                      stroke="var(--pen-output)"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                  </g>
                );
                return (
                  <g key={p.id}>
                    {drawX(px, py, false)}
                    {p.conjugatePair && Math.abs(p.im) > 1e-5 && drawX(px, pyConj, true)}
                  </g>
                );
              })}
            </svg>
          </div>

          <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
            {hoverInfo}
          </span>
          {(result.originZeroCount > 0 || result.originPoleCount > 0) && (
            <p
              className="ui-sans"
              style={{
                margin: 0,
                maxWidth: '460px',
                textAlign: 'center',
                fontSize: '0.82rem',
                color: 'var(--ink-secondary)',
              }}
            >
              <strong>Why at z = 0?</strong> Rewriting <code className="mono">H(z)</code> from negative powers{' '}
              <code className="mono">z⁻¹</code> into positive powers of <code className="mono">z</code> multiplies by{' '}
              <code className="mono">
                z^{Math.max(result.originZeroCount, result.originPoleCount) + Math.min(result.expandedZeros.filter((z) => z.mag > 1e-6).length, result.expandedPoles.filter((p) => p.mag > 1e-6).length)}
              </code>
              :{' '}
              {result.originZeroCount > 0
                ? `${result.originZeroCount} excess denominator z⁻¹ term${result.originZeroCount > 1 ? 's' : ''} put z^${result.originZeroCount} in the numerator → ${result.originZeroCount} zero${result.originZeroCount > 1 ? 's' : ''} at z = 0.`
                : `${result.originPoleCount} excess numerator z⁻¹ term${result.originPoleCount > 1 ? 's' : ''} put z^${result.originPoleCount} in the denominator → ${result.originPoleCount} pole${result.originPoleCount > 1 ? 's' : ''} at z = 0.`}
            </p>
          )}
        </div>

        <div className="signal-props-strip" aria-label="Z-transform ROC and stability telemetry">
          <span className="signal-prop-item">
            <span className="signal-prop-label">ROC</span>
            <span className="signal-prop-val">{result.rocLabel}</span>
          </span>
          <span className="signal-prop-item">
            <span className="signal-prop-label">Causality</span>
            <span className="signal-prop-val">{result.isCausal ? 'Causal (right-sided)' : 'Non-Causal'}</span>
          </span>
          <span className="signal-prop-item">
            <span className="signal-prop-label">Peak |H|</span>
            <span className="signal-prop-val">
              {Number.isFinite(result.peakMag) ? `${formatCrosshairVal(result.peakMag)} @ ${result.peakOmega.toFixed(2)} rad` : '∞'}
            </span>
          </span>
          <span
            className="signal-prop-badge"
            style={
              result.isBiboStable
                ? undefined
                : {
                    background: 'var(--pen-output-wash)',
                    color: 'var(--pen-output-text)',
                    borderColor: 'var(--pen-output)',
                  }
            }
          >
            {result.isBiboStable ? 'BIBO Stable (|z|=1 ∈ ROC)' : 'Unstable (|z|=1 ∉ ROC)'}
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={reactiveNote.key} text={reactiveNote.text} direction="up-left" />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Interactive <code className="mono">z</code>-plane. Drag any{' '}
          <strong style={{ color: 'var(--pen-output-text)' }}>×</strong> pole across the{' '}
          <code className="mono">|z| = 1</code> unit circle to watch BIBO stability and ROC shading react live.
        </figcaption>
      </figure>

      {/* Fig. 2: Unit-Circle Frequency Response |H(e^jω̂)| */}
      <figure className="notebook-figure" aria-label="Fig. 2: Unit-circle frequency response">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
              </svg>
              <span>{showDb ? '|H(e^jω̂)| (dB)' : '|H(e^jω̂)|'}</span>
            </span>
            <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              {phaseDisplayText}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showDb}
              style={{
                background: showDb ? 'var(--pen-input-wash)' : undefined,
                borderColor: showDb ? 'var(--pen-input)' : undefined,
                color: showDb ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => onShowDbChange(!showDb)}
            >
              dB scale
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
            >
              {lockAxes ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
              {lockAxes ? 'Lock Y' : 'Auto Y'}
            </button>
            {lockAxes && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setFitRevision((v) => v + 1)}
              >
                <Maximize2 size={14} aria-hidden="true" />
                Fit Y
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={handleExportPng} title="Export frequency response PNG">
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={freqCrosshair.stageRef}
          className="plot-stage"
          tabIndex={0}
          aria-label="Interactive frequency response along unit circle. Hover, touch, or use arrow keys to inspect."
          {...freqCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(200px, 25vh, 245px)' }}
        >
          <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
          {!loadingPlot && (
            <>
              <div ref={freqCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
              <div ref={freqCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
              <div
                ref={freqCrosshair.pillRef}
                className="plot-crosshair-pill mono tabular"
                role="status"
                aria-live="polite"
              />
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Magnitude response evaluated along <code className="mono">z = e^jω̂</code> for{' '}
          <code className="mono">ω̂ ∈ [−π, π]</code>.
        </figcaption>
      </figure>

      {/* Fig. 3: Impulse Response h[n] */}
      <figure className="notebook-figure" aria-label="Fig. 3: System impulse response h[n]">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                <circle cx="11" cy="5" r="3.5" fill="var(--pen-input)" />
              </svg>
              <span>{result.hIsComplex ? 'Re{h[n]}' : 'h[n]'}</span>
            </span>
            {result.hIsComplex && (
              <span className="legend-swatch-item">
                <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
                  <rect x="8" y="2" width="6" height="6" transform="rotate(45 11 5)" fill="var(--pen-output)" />
                </svg>
                <span>Im{'{h[n]}'}</span>
              </span>
            )}
          </div>
          <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            n ∈ [{config.nMin}, {config.nMax}] ({result.isFir ? 'FIR' : 'IIR'})
          </span>
        </div>

        <div
          ref={impCrosshair.stageRef}
          className="plot-stage"
          tabIndex={0}
          aria-label="Interactive impulse response stem plot."
          {...impCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(190px, 23vh, 230px)' }}
        >
          <div ref={fig3Ref} style={{ width: '100%', height: '100%' }} />
          {!loadingPlot && (
            <>
              <div ref={impCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
              <div ref={impCrosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
              <div
                ref={impCrosshair.pillRef}
                className="plot-crosshair-pill mono tabular"
                role="status"
                aria-live="polite"
              />
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 3:</strong> Exact inverse Z-transform impulse response <code className="mono">h[n]</code> dictated by the active ROC{' '}
          <code className="mono">{result.rocLabel}</code>.
        </figcaption>
      </figure>
    </div>
  );
}
