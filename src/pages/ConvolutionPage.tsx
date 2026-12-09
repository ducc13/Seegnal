import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Maximize2, Pause, Play, RotateCcw, Send, SkipBack, SkipForward } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ConvolutionPlots } from '../components/ConvolutionPlots';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import {
  CONVOLUTION_PRESETS,
  createDefaultConvolutionConfig,
  evaluateConvolution,
  evaluateConvolutionFrame,
  suggestConvolutionWindows,
  type ConvolutionConfig,
} from '../core/signal/convolution';
import type { SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeConvolutionFromQuery, encodeConvolutionToQuery } from '../core/signal/urlCodec';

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
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<ConvolutionConfig>(() => createDefaultConvolutionConfig());
  const [cursor, setCursor] = useState<number>(() => CONVOLUTION_PRESETS[0].initialCursor);
  const [isPlaying, setIsPlaying] = useState(false);
  const [manualWindows, setManualWindows] = useState(false);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Hydrate shared convolution links (?c=...) unless an incoming Playground handoff overrides it
  useEffect(() => {
    if (!location.search || handoffTarget === 'Convolution') return;
    const decoded = decodeConvolutionFromQuery(location.search);
    if (!decoded) return;
    setIsPlaying(false);
    setManualWindows(true);
    setConfig((prev) => ({
      ...prev,
      ...decoded.config,
      id: 'shared-conv',
      name: 'Shared Convolution',
      metadata: undefined,
    }));
    if (typeof decoded.cursor === 'number') {
      setCursor(decoded.cursor);
    }
    setHandoffNotice('Loaded shared convolution setup from URL.');
  }, [location.search, handoffTarget]);

  // Respect prefers-reduced-motion for playback controls
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Receive signal forwarded from Signal Playground via SignalContext (baking any slider params)
  useEffect(() => {
    if (handoffTarget === 'Convolution') {
      const domain = activeSignal.domain;
      const bakedExpr = bakeSignalParams(activeSignal.expression, activeSignal.params);
      const nextH = config.domain === domain ? config.hExpression : domain === 'ct' ? 'rect(t)' : 'u(n) - u(n - 3)';
      const fitted = suggestConvolutionWindows(domain, bakedExpr, nextH);

      const tMin = domain === 'ct' ? Math.min(activeSignal.tMin, fitted?.tMin ?? activeSignal.tMin) : config.tMin;
      const tMax = domain === 'ct' ? Math.max(activeSignal.tMax, fitted?.tMax ?? activeSignal.tMax) : config.tMax;
      const tauMin = domain === 'ct' ? Math.min(activeSignal.tMin - 1, fitted?.tauMin ?? -3) : config.tauMin;
      const tauMax = domain === 'ct' ? Math.max(activeSignal.tMax + 1, fitted?.tauMax ?? 3) : config.tauMax;
      const nMin = domain === 'dt' ? Math.min(activeSignal.nMin, fitted?.nMin ?? activeSignal.nMin) : config.nMin;
      const nMax = domain === 'dt' ? Math.max(activeSignal.nMax, fitted?.nMax ?? activeSignal.nMax) : config.nMax;
      const kMin = domain === 'dt' ? Math.min(activeSignal.nMin, fitted?.kMin ?? -5) : config.kMin;
      const kMax = domain === 'dt' ? Math.max(activeSignal.nMax, fitted?.kMax ?? 15) : config.kMax;

      setConfig((prev) => ({
        ...prev,
        id: 'from-playground',
        name: 'From Signal Playground',
        domain,
        xExpression: bakedExpr,
        hExpression: nextH,
        tMin,
        tMax,
        tauMin,
        tauMax,
        nMin,
        nMax,
        kMin,
        kMax,
        metadata: undefined,
      }));
      setManualWindows(false);
      setCursor(
        fitted
          ? fitted.suggestedCursor
          : domain === 'ct'
            ? Math.min(Math.max(0, tMin), tMax)
            : nMin
      );
      setHandoffNotice(`Loaded x(${domain === 'ct' ? 't' : 'n'}) = ${bakedExpr} from Signal Playground.`);
      clearHandoff();
    }
  }, [handoffTarget, activeSignal, clearHandoff, config.domain, config.hExpression, config.tMin, config.tMax, config.tauMin, config.tauMax, config.nMin, config.nMax, config.kMin, config.kMax]);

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

  const applyExpressionsAndAutoFit = (nextX: string, nextH: string) => {
    const fitted = !manualWindows ? suggestConvolutionWindows(config.domain, nextX, nextH) : null;
    setConfig((prev) => ({
      ...prev,
      id: 'custom-conv',
      name: 'Custom Convolution',
      xExpression: nextX,
      hExpression: nextH,
      ...(fitted
        ? prev.domain === 'ct'
          ? { tMin: fitted.tMin, tMax: fitted.tMax, tauMin: fitted.tauMin, tauMax: fitted.tauMax }
          : { nMin: fitted.nMin, nMax: fitted.nMax, kMin: fitted.kMin, kMax: fitted.kMax }
        : {}),
      metadata: undefined,
    }));
    if (fitted) {
      const lo = config.domain === 'ct' ? fitted.tMin : fitted.nMin;
      const hi = config.domain === 'ct' ? fitted.tMax : fitted.nMax;
      setCursor((c) => (c < lo || c > hi ? fitted.suggestedCursor : c));
    }
  };

  const handleAutoFitWindows = () => {
    setManualWindows(false);
    const fitted = suggestConvolutionWindows(config.domain, config.xExpression, config.hExpression);
    if (!fitted) return;
    setConfig((prev) => ({
      ...prev,
      ...(prev.domain === 'ct'
        ? { tMin: fitted.tMin, tMax: fitted.tMax, tauMin: fitted.tauMin, tauMax: fitted.tauMax }
        : { nMin: fitted.nMin, nMax: fitted.nMax, kMin: fitted.kMin, kMax: fitted.kMax }),
    }));
    setCursor(fitted.suggestedCursor);
  };

  const updateManualWindow = (patch: Partial<ConvolutionConfig>) => {
    setManualWindows(true);
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleDomainChange = (domain: 'ct' | 'dt') => {
    if (domain === config.domain) return;
    setIsPlaying(false);
    setManualWindows(false);
    const defaultMatch = CONVOLUTION_PRESETS.find((p) => p.domain === domain) ?? CONVOLUTION_PRESETS[0];
    setConfig(structuredClone(defaultMatch));
    setCursor(defaultMatch.initialCursor);
  };

  const handleSwapSignals = () => {
    setIsPlaying(false);
    applyExpressionsAndAutoFit(config.hExpression, config.xExpression);
  };

  const handleSelectPreset = (preset: ConvolutionConfig) => {
    setIsPlaying(false);
    setManualWindows(false);
    setConfig(structuredClone(preset));
    setCursor(preset.initialCursor);
    setHandoffNotice(null);
  };

  const handleCopyShareLink = async () => {
    const query = encodeConvolutionToQuery(config, cursor);
    const url = `${window.location.origin}${window.location.pathname}#/lab/convolution?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/convolution?${query}`;
    }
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Convolution Lab</h1>
        <span className="lab-subtitle">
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
      <PresetBar
        ariaLabel="Convolution presets"
        actions={
          <>
            <button type="button" className="btn btn-sm" onClick={handleCopyShareLink}>
              {copiedLink ? (
                <Check size={14} style={{ color: 'var(--success-text)' }} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              {copiedLink ? 'Copied link!' : 'Share link'}
            </button>
            <button type="button" className="btn btn-sm" onClick={handleSendToPlayground}>
              <Send size={14} aria-hidden="true" />
              Edit x in Playground
            </button>
          </>
        }
      >
        {CONVOLUTION_PRESETS.map((preset) => {
          const isSelected = config.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip${isSelected ? ' is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => handleSelectPreset(preset)}
            >
              {preset.name}
            </button>
          );
        })}
      </PresetBar>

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
                  onChange={(e) => applyExpressionsAndAutoFit(e.target.value, config.hExpression)}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                  {chips.map((chip) => (
                    <button
                      key={`x-${chip}`}
                      type="button"
                      className="chip-pill"
                      onClick={() => applyExpressionsAndAutoFit(chip, config.hExpression)}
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
                  onChange={(e) => applyExpressionsAndAutoFit(config.xExpression, e.target.value)}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                  {chips.map((chip) => (
                    <button
                      key={`h-${chip}`}
                      type="button"
                      className="chip-pill"
                      onClick={() => applyExpressionsAndAutoFit(config.xExpression, chip)}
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
                <ScrubNumber
                  value={Math.min(maxCursor, Math.max(minCursor, cursor))}
                  min={minCursor}
                  max={maxCursor}
                  step={stepCursor}
                  decimals={config.domain === 'ct' ? 2 : 0}
                  prefix={config.domain === 'ct' ? 't = ' : 'n = '}
                  label={config.domain === 'ct' ? 'shift t' : 'shift n'}
                  accent="output"
                  onChange={(nextVal) => {
                    setIsPlaying(false);
                    setCursor(nextVal);
                  }}
                />
              </div>

              <input
                type="range"
                className="range-output"
                aria-label={config.domain === 'ct' ? 'Convolution shift t' : 'Convolution shift n'}
                min={minCursor}
                max={maxCursor}
                step={stepCursor}
                value={Math.min(maxCursor, Math.max(minCursor, cursor))}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCursor(Number(e.target.value));
                }}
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                  {config.domain === 'ct' ? 'Output & Integration Windows' : 'Output & Summation Bounds'}
                </h2>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleAutoFitWindows}
                  title="Auto-fit Play / Output and Integration bounds to cover all non-zero features of x and h"
                >
                  <Maximize2 size={13} aria-hidden="true" />
                  Auto-fit
                </button>
              </div>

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
                      onChange={(e) => updateManualWindow({ tMin: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ tMax: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ tauMin: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ tauMax: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ nMin: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ nMax: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ kMin: Number(e.target.value) })}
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
                      onChange={(e) => updateManualWindow({ kMax: Number(e.target.value) })}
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
