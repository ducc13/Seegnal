import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Pause, Play, RotateCcw, Send, SkipBack, SkipForward } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ConvolutionPlots } from '../components/ConvolutionPlots';
import { MarginNote } from '../components/MarginNote';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import {
  CONVOLUTION_PRESETS,
  createDefaultConvolutionConfig,
  evaluateConvolution,
  evaluateConvolutionFrame,
  type ConvolutionConfig,
} from '../core/signal/convolution';
import type { SignalMetadata, SignalParameter } from '../core/signal/types';

function bakeSignalParams(expr: string, params: SignalParameter[]): string {
  let out = expr;
  for (const p of params) {
    const replacement = p.value < 0 ? `(${p.value})` : String(p.value);
    out = out.replace(new RegExp(`\\b${p.name}\\b`, 'g'), replacement);
  }
  return out;
}

function chooseNiceStep(span: number): number {
  if (span <= 0) return 0.05;
  const raw = span / 100;
  const candidates = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];
  for (const c of candidates) {
    if (c >= raw) return c;
  }
  return 1;
}

const CT_CHIPS = ['rect(t)', 'tri(t)', 'u(t)', 'exp(-t)*u(t)', 'sinc(t)', 'delta(t)'];
const DT_CHIPS = ['u(n)-u(n-3)', '(0.8^n)*u(n)', 'delta(n)', 'delta(n-2)'];

export function ConvolutionPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const navigate = useNavigate();

  const [config, setConfig] = useState<ConvolutionConfig>(() => createDefaultConvolutionConfig());
  const [cursor, setCursor] = useState<number>(() => CONVOLUTION_PRESETS[0].initialCursor);
  const [isPlaying, setIsPlaying] = useState(false);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);

  // Respect prefers-reduced-motion for playback controls
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Receive signal forwarded from Signal Playground via SignalContext (baking any slider params)
  useEffect(() => {
    if (handoffTarget === 'Convolution') {
      const domain = activeSignal.domain;
      const bakedExpr = bakeSignalParams(activeSignal.expression, activeSignal.params);
      const fallbackH = domain === 'ct' ? 'rect(t)' : 'u(n) - u(n - 3)';
      setConfig((prev) => ({
        ...prev,
        id: 'from-playground',
        name: 'From Signal Playground',
        domain,
        xExpression: bakedExpr,
        hExpression: prev.domain === domain ? prev.hExpression : fallbackH,
        tMin: domain === 'ct' ? activeSignal.tMin : prev.tMin,
        tMax: domain === 'ct' ? activeSignal.tMax : prev.tMax,
        tauMin: domain === 'ct' ? Math.min(activeSignal.tMin - 1, -3) : prev.tauMin,
        tauMax: domain === 'ct' ? Math.max(activeSignal.tMax + 1, 3) : prev.tauMax,
        nMin: domain === 'dt' ? activeSignal.nMin : prev.nMin,
        nMax: domain === 'dt' ? activeSignal.nMax : prev.nMax,
        kMin: domain === 'dt' ? Math.min(activeSignal.nMin, -5) : prev.kMin,
        kMax: domain === 'dt' ? Math.max(activeSignal.nMax, 15) : prev.kMax,
        metadata: undefined,
      }));
      setCursor(domain === 'ct' ? Math.min(Math.max(0, activeSignal.tMin), activeSignal.tMax) : activeSignal.nMin);
      setHandoffNotice(`Loaded x(${domain === 'ct' ? 't' : 'n'}) = ${bakedExpr} from Signal Playground.`);
      clearHandoff();
    }
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateConvolution(config), [config]);
  const frame = useMemo(() => evaluateConvolutionFrame(result, cursor), [result, cursor]);

  const minCursor = config.domain === 'ct' ? Math.min(config.tMin, config.tMax) : Math.ceil(Math.min(config.nMin, config.nMax));
  const maxCursor = config.domain === 'ct' ? Math.max(config.tMin, config.tMax) : Math.floor(Math.max(config.nMin, config.nMax));
  const stepCursor = config.domain === 'ct' ? chooseNiceStep(maxCursor - minCursor) : 1;

  useEffect(() => {
    if (!isPlaying || prefersReducedMotion) {
      if (isPlaying && prefersReducedMotion) setIsPlaying(false);
      return;
    }
    const intervalMs = config.domain === 'ct' ? 40 : 350;
    const timer = window.setInterval(() => {
      setCursor((prev) => {
        const next = prev + stepCursor;
        return next > maxCursor ? minCursor : Number(next.toFixed(4));
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, prefersReducedMotion, config.domain, stepCursor, minCursor, maxCursor]);

  const updateConfig = (patch: Partial<ConvolutionConfig>, clearMeta = false) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-conv', name: 'Custom Convolution', metadata: undefined } : {}),
    }));
  };

  const handleDomainChange = (domain: 'ct' | 'dt') => {
    if (domain === config.domain) return;
    setIsPlaying(false);
    const defaultMatch = CONVOLUTION_PRESETS.find((p) => p.domain === domain) ?? CONVOLUTION_PRESETS[0];
    setConfig(structuredClone(defaultMatch));
    setCursor(defaultMatch.initialCursor);
  };

  const handleSwapSignals = () => {
    setIsPlaying(false);
    updateConfig(
      {
        xExpression: config.hExpression,
        hExpression: config.xExpression,
      },
      true
    );
  };

  const handleSelectPreset = (preset: ConvolutionConfig) => {
    setIsPlaying(false);
    setConfig(structuredClone(preset));
    setCursor(preset.initialCursor);
    setHandoffNotice(null);
  };

  const handleSendToPlayground = () => {
    setActiveSignal({
      ...activeSignal,
      id: 'from-convolution',
      name: `x: ${config.xExpression}`,
      domain: config.domain,
      expression: config.xExpression,
      tMin: config.tMin,
      tMax: config.tMax,
      nMin: config.nMin,
      nMax: config.nMax,
      params: [],
      metadata: undefined,
    });
    navigate('/lab');
  };

  const chips = config.domain === 'ct' ? CT_CHIPS : DT_CHIPS;

  const fallbackMeta: SignalMetadata = {
    title: config.domain === 'ct' ? 'Continuous-Time Convolution Integral' : 'Discrete-Time Convolution Sum',
    latex:
      config.domain === 'ct'
        ? String.raw`(x * h)(t) = \int_{-\infty}^{\infty} x(\tau)\,h(t - \tau)\,d\tau`
        : String.raw`(x * h)[n] = \sum_{k=-\infty}^{\infty} x[k]\,h[n - k]`,
    whatsHappening: `x = ${config.xExpression} stays fixed on the ${config.domain === 'ct' ? 'τ' : 'k'} axis while h = ${config.hExpression} is flipped horizontally and shifted right by ${config.domain === 'ct' ? `t = ${cursor.toFixed(2)}` : `n = ${Math.round(cursor)}`}.`,
    why: 'Flipping h ensures that inputs arriving earlier (smaller τ) meet older parts of the impulse response h(t − τ) at output time t, matching LTI superposition.',
    whatToNotice:
      'Click "Swap x ↔ h" on the left: the overlap shapes in Fig. 1 change completely, yet the output y in Fig. 2 stays identical because convolution is commutative!',
    misconception:
      'Convolution is NOT pointwise multiplication x(t)·h(t) — it integrates/sums the overlap across all past and future shifts.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.5rem' }}>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 600 }}>Convolution Lab</h1>
        <span style={{ fontSize: '0.98rem', color: 'var(--ink-secondary)' }}>
          Flip <code className="mono">h</code>, slide across <code className="mono">x</code>, and watch the overlap integral build{' '}
          <code className="mono">y = x * h</code> live.
        </span>
      </div>

      {handoffNotice && (
        <div
          className="notebook-sheet ui-sans"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            padding: '0.7rem 1rem',
            background: 'var(--pen-highlight)',
            borderColor: 'var(--pen-highlight-border)',
          }}
        >
          <span style={{ fontSize: '0.92rem' }}>{handoffNotice}</span>
          <button type="button" className="btn btn-sm" onClick={() => setHandoffNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Top Preset Bar */}
      <div
        className="notebook-sheet"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.7rem',
          padding: '0.8rem 1rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
          <span className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-muted)', marginRight: '0.2rem' }}>
            Presets:
          </span>
          {CONVOLUTION_PRESETS.map((preset) => {
            const isSelected = config.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className="btn btn-sm"
                style={{
                  background: isSelected ? 'var(--pen-input-wash)' : undefined,
                  borderColor: isSelected ? 'var(--pen-input)' : undefined,
                  color: isSelected ? 'var(--pen-input)' : undefined,
                }}
                onClick={() => handleSelectPreset(preset)}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <button type="button" className="btn btn-sm" onClick={handleSendToPlayground}>
          <Send size={14} aria-hidden="true" />
          Edit x in Playground
        </button>
      </div>

      <div className="playground-grid">
        {/* Unified Left Controls Bench */}
        <div className="lab-controls-col">
          <div className="lab-bench-sheet">
            {/* Domain & Input x */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Input &amp; System Signals</h2>
                <div
                  role="group"
                  aria-label="Convolution domain"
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
                      background: config.domain === 'ct' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.domain === 'ct' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleDomainChange('ct')}
                  >
                    CT: (x * h)(t)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{
                      border: 'none',
                      borderRadius: 0,
                      background: config.domain === 'dt' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.domain === 'dt' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleDomainChange('dt')}
                  >
                    DT: (x * h)[n]
                  </button>
                </div>
              </div>

              <div>
                <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.3rem' }}>
                  <label htmlFor="conv-x-input" style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--pen-input)' }}>
                    {config.domain === 'ct' ? 'Input x(t) =' : 'Input x[n] ='}
                  </label>
                  <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    {config.xExpression.length}/{MAX_EXPR_LENGTH}
                  </span>
                </div>
                <input
                  id="conv-x-input"
                  className="input mono"
                  value={config.xExpression}
                  onChange={(e) => updateConfig({ xExpression: e.target.value }, true)}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                  {chips.map((chip) => (
                    <button
                      key={`x-${chip}`}
                      type="button"
                      className="btn btn-sm mono"
                      style={{ fontSize: '0.8rem', padding: '0.2rem 0.5rem' }}
                      onClick={() => updateConfig({ xExpression: chip }, true)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {result.xError && (
                <div
                  role="alert"
                  className="ui-sans"
                  style={{
                    padding: '0.6rem 0.8rem',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--pen-output-wash)',
                    border: '1px solid var(--pen-output)',
                    color: 'var(--pen-output-text)',
                    fontSize: '0.9rem',
                  }}
                >
                  <strong>x syntax:</strong> {result.xError.message}
                  {result.xError.hint && <div style={{ marginTop: '0.2rem' }}>{result.xError.hint}</div>}
                </div>
              )}

              <div>
                <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                  <label htmlFor="conv-h-input" style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--pen-output-text)' }}>
                    {config.domain === 'ct' ? 'Impulse response h(t) =' : 'Impulse response h[n] ='}
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleSwapSignals}
                    title="Swap x and h to verify commutativity (x * h = h * x)"
                  >
                    <ArrowLeftRight size={13} aria-hidden="true" />
                    Swap x ↔ h
                  </button>
                </div>
                <input
                  id="conv-h-input"
                  className="input mono"
                  value={config.hExpression}
                  onChange={(e) => updateConfig({ hExpression: e.target.value }, true)}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                  {chips.map((chip) => (
                    <button
                      key={`h-${chip}`}
                      type="button"
                      className="btn btn-sm mono"
                      style={{ fontSize: '0.8rem', padding: '0.2rem 0.5rem' }}
                      onClick={() => updateConfig({ hExpression: chip }, true)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {result.hError && (
                <div
                  role="alert"
                  className="ui-sans"
                  style={{
                    padding: '0.6rem 0.8rem',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--pen-output-wash)',
                    border: '1px solid var(--pen-output)',
                    color: 'var(--pen-output-text)',
                    fontSize: '0.9rem',
                  }}
                >
                  <strong>h syntax:</strong> {result.hError.message}
                  {result.hError.hint && <div style={{ marginTop: '0.2rem' }}>{result.hError.hint}</div>}
                </div>
              )}

              {result.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="ui-sans"
                  style={{
                    padding: '0.55rem 0.75rem',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--pen-highlight)',
                    border: '1px solid var(--pen-highlight-border)',
                    color: 'var(--ink)',
                    fontSize: '0.86rem',
                    lineHeight: 1.45,
                  }}
                >
                  {w}
                </div>
              ))}
            </section>

            {/* Interactive Flip & Shift Playback */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                  Slide Shift ({config.domain === 'ct' ? 't' : 'n'})
                </h2>
                <span className="mono tabular" style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--pen-output-text)' }}>
                  {config.domain === 'ct' ? `t = ${cursor.toFixed(2)}` : `n = ${Math.round(cursor)}`}
                </span>
              </div>

              <input
                type="range"
                aria-label={config.domain === 'ct' ? 'Convolution shift t' : 'Convolution shift n'}
                min={minCursor}
                max={maxCursor}
                step={stepCursor}
                value={Math.min(maxCursor, Math.max(minCursor, cursor))}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCursor(Number(e.target.value));
                }}
                style={{ width: '100%', accentColor: 'var(--pen-output)', minHeight: '28px', cursor: 'pointer' }}
              />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                <button
                  type="button"
                  className={`btn btn-sm${isPlaying ? '' : ' btn-primary'}`}
                  onClick={() => setIsPlaying((p) => !p)}
                  disabled={prefersReducedMotion}
                  title={
                    prefersReducedMotion
                      ? 'Auto-play disabled because prefers-reduced-motion is set; use the slider or step buttons'
                      : 'Animate h(t − τ) sliding across x(τ)'
                  }
                >
                  {isPlaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursor((c) => Math.max(minCursor, Number((c - stepCursor * (config.domain === 'ct' ? 3 : 1)).toFixed(3))));
                  }}
                  aria-label="Step shift backward"
                >
                  <SkipBack size={14} aria-hidden="true" />
                  Step −
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursor((c) => Math.min(maxCursor, Number((c + stepCursor * (config.domain === 'ct' ? 3 : 1)).toFixed(3))));
                  }}
                  aria-label="Step shift forward"
                >
                  <SkipForward size={14} aria-hidden="true" />
                  Step +
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setIsPlaying(false);
                    setCursor(minCursor);
                  }}
                  aria-label="Reset shift to start"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
              </div>

              <MarginNote text="swap x and h above — Fig. 2 output never changes!" direction="up-left" />
            </section>

            {/* Evaluation Window Bounds */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                {config.domain === 'ct' ? 'Output & Integration Windows' : 'Output & Summation Bounds'}
              </h2>

              {config.domain === 'ct' ? (
                <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                  <div>
                    <label htmlFor="conv-tmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Output t min
                    </label>
                    <input
                      id="conv-tmin"
                      type="number"
                      className="input mono tabular"
                      value={config.tMin}
                      onChange={(e) => updateConfig({ tMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-tmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Output t max
                    </label>
                    <input
                      id="conv-tmax"
                      type="number"
                      className="input mono tabular"
                      value={config.tMax}
                      onChange={(e) => updateConfig({ tMax: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-taumin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Integral τ min
                    </label>
                    <input
                      id="conv-taumin"
                      type="number"
                      className="input mono tabular"
                      value={config.tauMin}
                      onChange={(e) => updateConfig({ tauMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-taumax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Integral τ max
                    </label>
                    <input
                      id="conv-taumax"
                      type="number"
                      className="input mono tabular"
                      value={config.tauMax}
                      onChange={(e) => updateConfig({ tauMax: Number(e.target.value) })}
                    />
                  </div>
                </div>
              ) : (
                <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                  <div>
                    <label htmlFor="conv-nmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Output n min
                    </label>
                    <input
                      id="conv-nmin"
                      type="number"
                      step={1}
                      className="input mono tabular"
                      value={config.nMin}
                      onChange={(e) => updateConfig({ nMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-nmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Output n max
                    </label>
                    <input
                      id="conv-nmax"
                      type="number"
                      step={1}
                      className="input mono tabular"
                      value={config.nMax}
                      onChange={(e) => updateConfig({ nMax: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-kmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Sum k min
                    </label>
                    <input
                      id="conv-kmin"
                      type="number"
                      step={1}
                      className="input mono tabular"
                      value={config.kMin}
                      onChange={(e) => updateConfig({ kMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-kmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Sum k max
                    </label>
                    <input
                      id="conv-kmax"
                      type="number"
                      step={1}
                      className="input mono tabular"
                      value={config.kMax}
                      onChange={(e) => updateConfig({ kMax: Number(e.target.value) })}
                    />
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Column: Interactive Plots */}
        <div className="lab-plot-col">
          <ConvolutionPlots result={result} frame={frame} />
        </div>
      </div>

      <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
    </div>
  );
}
