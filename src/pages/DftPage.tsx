import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DftPlots } from '../components/DftPlots';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import {
  DFT_PRESETS,
  MAX_DFT_FFT_SIZE,
  createDefaultDftConfig,
  evaluateDft,
  type DftConfig,
  type DftDisplayMode,
  type MagScaleMode,
  type WindowKind,
} from '../core/signal/dft';
import type { SignalDefinition, SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeDftFromQuery, encodeDftToQuery } from '../core/signal/urlCodec';

const CT_QUICK_CHIPS = ['cos(2*pi*5*t)', 'cos(2*pi*5.5*t)', 'rect((t - 0.5)/1)', 'exp(-t)*u(t)'];
const DT_QUICK_CHIPS = ['u(n) - u(n - 8)', 'cos(0.4*pi*n)', '(0.85^n)*u(n)', 'delta(n)'];

const WINDOW_OPTIONS: Array<{ id: WindowKind; label: string; sidelobe: string }> = [
  { id: 'rect', label: 'Rectangular', sidelobe: '−13 dB' },
  { id: 'hann', label: 'Hann', sidelobe: '−31 dB' },
  { id: 'hamming', label: 'Hamming', sidelobe: '−43 dB' },
  { id: 'blackman', label: 'Blackman', sidelobe: '−58 dB' },
];

const ZERO_PAD_OPTIONS = [1, 2, 4, 8];

function toSparklineSignal(cfg: DftConfig): SignalDefinition {
  const isCt = cfg.domain === 'ct';
  const duration = isCt ? cfg.numSamples / Math.max(1, cfg.sampleRate) : cfg.numSamples;
  return {
    id: cfg.id,
    name: cfg.name,
    domain: cfg.domain,
    expression: cfg.expression,
    tMin: cfg.tStart,
    tMax: cfg.tStart + (isCt ? Math.max(0.5, duration) : 5),
    numSamples: 48,
    nMin: cfg.nStart,
    nMax: cfg.nStart + Math.min(24, cfg.numSamples - 1),
    params: cfg.params,
  };
}

export function DftPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<DftConfig>(() => createDefaultDftConfig());
  const [displayMode, setDisplayMode] = useState<DftDisplayMode>('mag-phase');
  const [magScale, setMagScale] = useState<MagScaleMode>('linear');
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [nSamplesStr, setNSamplesStr] = useState(() => String(DFT_PRESETS[0].numSamples));
  const [fsStr, setFsStr] = useState(() => String(DFT_PRESETS[0].sampleRate));
  const [tStartStr, setTStartStr] = useState(() => String(DFT_PRESETS[0].tStart));
  const [nStartStr, setNStartStr] = useState(() => String(DFT_PRESETS[0].nStart));

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  const syncDrafts = (next: DftConfig) => {
    setNSamplesStr(String(next.numSamples));
    setFsStr(String(next.sampleRate));
    setTStartStr(String(next.tStart));
    setNStartStr(String(next.nStart));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'DFT / FFT') return;
    const decoded = decodeDftFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: DftConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-dft',
        name: 'Shared DFT Signal',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    if (decoded.displayMode) setDisplayMode(decoded.displayMode);
    if (decoded.magScale) setMagScale(decoded.magScale);
    if (typeof decoded.showEnvelope === 'boolean') setShowEnvelope(decoded.showEnvelope);
    setHandoffNotice('Loaded shared DFT / FFT setup from URL.');
  }, [location.search, handoffTarget]);

  useEffect(() => {
    if (handoffTarget !== 'DFT / FFT') return;
    const isCt = activeSignal.domain === 'ct';
    const fParam = activeSignal.params.find((p) => /^(f|fc|f0)$/i.test(p.name));
    const suggestedFs = fParam ? Math.max(20, Math.min(200, Math.ceil(Math.abs(fParam.value) * 8))) : 32;
    const dtCount = Math.max(8, Math.min(128, Math.round(activeSignal.nMax - activeSignal.nMin + 1)));
    const next: DftConfig = {
      id: 'from-playground',
      name: activeSignal.name || 'From Signal Playground',
      domain: activeSignal.domain,
      expression: activeSignal.expression,
      numSamples: isCt ? 64 : dtCount,
      sampleRate: suggestedFs,
      tStart: isCt ? (activeSignal.tMin >= 0 ? activeSignal.tMin : 0) : 0,
      nStart: isCt ? 0 : activeSignal.nMin,
      window: 'rect',
      zeroPadFactor: 2,
      centered: true,
      scaleByDt: false,
      params: structuredClone(activeSignal.params),
      metadata: undefined,
    };
    setConfig(next);
    syncDrafts(next);
    setHandoffNotice(
      `Loaded ${isCt ? 'x(t)' : 'x[n]'} = ${activeSignal.expression} from Signal Playground.`
    );
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateDft(config), [config]);

  const updateConfig = (patch: Partial<DftConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-dft', name: 'Custom DFT', metadata: undefined } : {}),
    }));
  };

  const handleDomainChange = (domain: 'ct' | 'dt') => {
    if (domain === config.domain) return;
    const nextExpr =
      domain === 'dt'
        ? config.expression.replace(/\bt\b/g, 'n')
        : config.expression.replace(/\bn\b/g, 't');
    updateConfig({ domain, expression: nextExpr }, true);
  };

  const handleSelectPreset = (preset: DftConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDrafts(next);
    setMagScale(preset.id === 'two-tone-windowing' ? 'db' : 'linear');
    setHandoffNotice(null);
  };

  const handleParamValueChange = (name: string, value: number) => {
    updateConfig(
      {
        params: config.params.map((p) => (p.name === name ? { ...p, value } : p)),
      },
      false
    );
  };

  const handleAddParam = () => {
    const clean = newParamName.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean) || clean === 't' || clean === 'n') return;
    if (config.params.some((p) => p.name === clean)) return;
    const min = Number(newParamMin);
    const max = Number(newParamMax);
    const lo = Number.isFinite(min) ? min : -5;
    const hi = Number.isFinite(max) && max > lo ? max : lo + 10;
    const param: SignalParameter = {
      name: clean,
      label: clean,
      value: Number(((lo + hi) / 2).toFixed(2)),
      min: lo,
      max: hi,
      step: Number(((hi - lo) / 100).toPrecision(2)) || 0.1,
    };
    updateConfig({ params: [...config.params, param] }, true);
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateConfig({ params: config.params.filter((p) => p.name !== name) }, true);
  };

  const handleCopyShareLink = async () => {
    const query = encodeDftToQuery(config, displayMode, magScale, showEnvelope);
    const url = `${window.location.origin}${window.location.pathname}#/lab/dft?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/dft?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    const isCt = config.domain === 'ct';
    const duration = config.numSamples / Math.max(1, config.sampleRate);
    setActiveSignal({
      ...activeSignal,
      id: 'from-dft',
      name: `DFT: ${config.expression}`,
      domain: config.domain,
      expression: config.expression,
      tMin: isCt ? config.tStart : -5,
      tMax: isCt ? Number((config.tStart + duration).toFixed(2)) : 5,
      nMin: isCt ? -10 : config.nStart,
      nMax: isCt ? 20 : config.nStart + config.numSamples - 1,
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const chips = config.domain === 'ct' ? CT_QUICK_CHIPS : DT_QUICK_CHIPS;
  const activeWin = WINDOW_OPTIONS.find((w) => w.id === config.window) ?? WINDOW_OPTIONS[0];

  const fallbackMeta: SignalMetadata = {
    title: 'Discrete Fourier Transform (DFT / FFT)',
    latex: String.raw`X[k] = \sum_{n=0}^{N-1} x_w[n]\,e^{-j \frac{2\pi}{N_{\text{FFT}}} k n}, \qquad 0 \le k < N_{\text{FFT}}`,
    whatsHappening: `Taking ${config.numSamples} samples of ${config.expression} with a ${activeWin.label} taper (${activeWin.sidelobe} peak sidelobe) and computing a ${result.nFft}-point FFT.`,
    why: 'The DFT evaluates only discrete samples along the continuous DTFT of the finite N-sample record. Truncating and periodically extending a non-integer-cycle tone produces spectral leakage.',
    whatToNotice:
      'Compare "Data res" (fs/N, fixed by recorded length) against "Bin spacing" (fs/N_FFT, narrowed by zero-padding): zero-padding smooths the plotted stems without separating close tones.',
    misconception:
      'FFT output is NOT the CTFT—it is a scaled, aliased, finite-window, discretely sampled spectrum unless N → ∞, Δt → 0, and you multiply by Δt.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">DFT / FFT Lab</h1>
        <span className="lab-subtitle">
          See why FFT output is not the CTFT: test spectral leakage, window tapers, zero-padding, and aliasing live.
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

      {/* Top Presets Bar */}
      <PresetBar
        ariaLabel="DFT / FFT presets"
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
        {DFT_PRESETS.map((preset) => {
          const isSelected = config.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip${isSelected ? ' is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => handleSelectPreset(preset)}
            >
              <PresetSparkline preset={toSparklineSignal(preset)} />
              <span>{preset.name}</span>
            </button>
          );
        })}
      </PresetBar>

      <div className="playground-grid">
        {/* Left Control Bench */}
        <div className="lab-controls-col">
          <div className="lab-bench-sheet">
            {/* Expression & Domain */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Signal Input</h2>
                <div
                  role="group"
                  aria-label="Input signal domain"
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
                    Sample CT: x(t)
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
                    DT: x[n]
                  </button>
                </div>
              </div>

              <div>
                <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.3rem' }}>
                  <label htmlFor="dft-expr-input" style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--pen-input)' }}>
                    {config.domain === 'ct' ? 'x(t) =' : 'x[n] ='}
                  </label>
                  <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    {config.expression.length}/{MAX_EXPR_LENGTH}
                  </span>
                </div>
                <input
                  id="dft-expr-input"
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  placeholder={config.domain === 'ct' ? 'e.g. cos(2*pi*5.5*t)' : 'e.g. u(n) - u(n - 8)'}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.45rem' }}>
                  {chips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="chip-pill"
                      onClick={() => updateConfig({ expression: chip })}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {result.error && (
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
                  <strong>Syntax error:</strong> {result.error.message}
                  {result.error.hint && <div style={{ marginTop: '0.2rem' }}>{result.error.hint}</div>}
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

            {/* Live Parameter Sliders */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameter Sliders</h2>
                <span className="ui-sans" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Scrub live
                </span>
              </div>

              {config.params.length === 0 && (
                <p className="ui-sans" style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                  No parameters yet. Add a variable below (e.g. <code className="mono">f0</code>) and reference it above.
                </p>
              )}

              {config.params.map((p) => (
                <div key={p.name} className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <label htmlFor={`dft-param-${p.name}`} style={{ fontSize: '0.92rem', minWidth: 0, overflowWrap: 'anywhere' }}>
                      <strong className="mono">{p.name}</strong>
                      {p.label && p.label !== p.name ? ` — ${p.label}` : ''}
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                      <ScrubNumber
                        value={p.value}
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        label={p.label || p.name}
                        onChange={(nextVal) => handleParamValueChange(p.name, nextVal)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ minHeight: '34px', padding: '0.2rem 0.4rem', border: 'none', background: 'transparent' }}
                        onClick={() => handleRemoveParam(p.name)}
                        aria-label={`Remove parameter ${p.name}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <input
                    id={`dft-param-${p.name}`}
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={p.value}
                    onChange={(e) => handleParamValueChange(p.name, Number(e.target.value))}
                  />
                </div>
              ))}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 0.8fr) minmax(0, 0.8fr) auto', gap: '0.45rem', marginTop: '0.25rem' }}>
                <input
                  className="input mono"
                  placeholder="name"
                  value={newParamName}
                  onChange={(e) => setNewParamName(e.target.value)}
                  aria-label="New parameter name"
                />
                <input
                  type="number"
                  className="input mono tabular"
                  placeholder="min"
                  value={newParamMin}
                  onChange={(e) => setNewParamMin(e.target.value)}
                  aria-label="New parameter min"
                />
                <input
                  type="number"
                  className="input mono tabular"
                  placeholder="max"
                  value={newParamMax}
                  onChange={(e) => setNewParamMax(e.target.value)}
                  aria-label="New parameter max"
                />
                <button type="button" className="btn" onClick={handleAddParam} aria-label="Add parameter slider" style={{ padding: '0 0.75rem' }}>
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
            </section>

            {/* Sampling, Window & Zero-Padding Controls */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Sampling &amp; Window</h2>
                <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--pen-output-text)', fontWeight: 600 }}>
                  N_FFT = {result.nFft}
                </span>
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="dft-n" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Samples N (≤ {MAX_DFT_FFT_SIZE})
                  </label>
                  <input
                    id="dft-n"
                    type="number"
                    min={4}
                    max={MAX_DFT_FFT_SIZE}
                    step={1}
                    className="input mono tabular"
                    value={nSamplesStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNSamplesStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 4) {
                        updateConfig({ numSamples: Math.floor(v) }, false);
                      }
                    }}
                  />
                </div>

                {config.domain === 'ct' ? (
                  <div>
                    <label htmlFor="dft-fs" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Sample rate fs (Hz)
                    </label>
                    <input
                      id="dft-fs"
                      type="number"
                      min={0.5}
                      step="any"
                      className="input mono tabular"
                      value={fsStr}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setFsStr(raw);
                        const v = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(v) && v > 0) {
                          updateConfig({ sampleRate: v }, false);
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="dft-nstart" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                      Start index n₀
                    </label>
                    <input
                      id="dft-nstart"
                      type="number"
                      step={1}
                      className="input mono tabular"
                      value={nStartStr}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNStartStr(raw);
                        const v = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(v)) {
                          updateConfig({ nStart: Math.round(v) }, false);
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              {config.domain === 'ct' && (
                <div className="ui-sans">
                  <label htmlFor="dft-tstart" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Record start t₀ (s)
                  </label>
                  <input
                    id="dft-tstart"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={tStartStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTStartStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        updateConfig({ tStart: v }, false);
                      }
                    }}
                  />
                </div>
              )}

              <div className="ui-sans">
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', marginBottom: '0.3rem' }}>
                  Taper window <span className="mono">w[n]</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.4rem' }}>
                  {WINDOW_OPTIONS.map((w) => {
                    const active = config.window === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        className="btn btn-sm"
                        aria-pressed={active}
                        style={{
                          justifyContent: 'space-between',
                          background: active ? 'var(--pen-input-wash)' : undefined,
                          borderColor: active ? 'var(--pen-input)' : undefined,
                          color: active ? 'var(--pen-input)' : undefined,
                        }}
                        onClick={() => updateConfig({ window: w.id }, false)}
                      >
                        <span>{w.label}</span>
                        <span className="mono" style={{ fontSize: '0.75rem', opacity: 0.85 }}>{w.sidelobe}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>Zero-padding</span>
                <div
                  role="group"
                  aria-label="Zero padding multiplier"
                  style={{
                    display: 'inline-flex',
                    borderRadius: 'var(--r-sm)',
                    overflow: 'hidden',
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  {ZERO_PAD_OPTIONS.map((mult) => (
                    <button
                      key={mult}
                      type="button"
                      className="btn btn-sm"
                      style={{
                        border: 'none',
                        borderRadius: 0,
                        background: config.zeroPadFactor === mult ? 'var(--pen-input-wash)' : 'transparent',
                        color: config.zeroPadFactor === mult ? 'var(--pen-input)' : 'var(--ink-secondary)',
                      }}
                      onClick={() => updateConfig({ zeroPadFactor: mult }, false)}
                    >
                      {mult}×
                    </button>
                  ))}
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem', cursor: 'pointer', minHeight: '34px' }}>
                  <input
                    type="checkbox"
                    checked={config.centered}
                    onChange={(e) => updateConfig({ centered: e.target.checked }, false)}
                  />
                  <span>
                    Center DC (<code className="mono">fftshift</code>: {config.domain === 'ct' ? '−fs/2 to fs/2' : '−π to π'})
                  </span>
                </label>

                {config.domain === 'ct' && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem', cursor: 'pointer', minHeight: '34px' }}>
                    <input
                      type="checkbox"
                      checked={config.scaleByDt}
                      onChange={(e) => updateConfig({ scaleByDt: e.target.checked }, false)}
                    />
                    Scale by Δt (1/fs) to compare against CTFT
                  </label>
                )}
              </div>

              <MarginNote text="try Rectangular vs. Blackman in dB to watch sidelobes drop!" direction="up-left" />
            </section>
          </div>
        </div>

        {/* Right Column: Hero Plots & Teaching */}
        <div className="lab-plot-col">
          <DftPlots
            result={result}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            magScale={magScale}
            onMagScaleChange={setMagScale}
            showEnvelope={showEnvelope}
            onShowEnvelopeChange={setShowEnvelope}
          />

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
