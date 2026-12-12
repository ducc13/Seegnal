import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Maximize2, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CtftPlots } from '../components/CtftPlots';
import { EquationBlock } from '../components/EquationBlock';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../core/math/conventions';
import {
  CTFT_PRESETS,
  createDefaultCtftConfig,
  evaluateCtft,
  type CtftConfig,
  type FrequencyUnit,
  type SpectrumDisplayMode,
} from '../core/signal/ctft';
import type { SignalDefinition, SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeCtftFromQuery, encodeCtftToQuery } from '../core/signal/urlCodec';

const CT_QUICK_CHIPS = [
  'rect(t)',
  'tri(t)',
  'sinc(t)',
  'exp(-t)*u(t)',
  'exp(-t^2)',
  'cos(2*pi*2*t)',
  'delta(t)',
];

function toSparklineSignal(cfg: CtftConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'ct',
    expression: cfg.expression,
    tMin: cfg.tMin,
    tMax: cfg.tMax,
    numSamples: 48,
    nMin: -5,
    nMax: 5,
    params: cfg.params,
  };
}

function formatBoundStr(val: number, decimals = 2): string {
  return String(Number(val.toFixed(decimals)));
}

export function CtftPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<CtftConfig>(() => createDefaultCtftConfig());
  const [displayMode, setDisplayMode] = useState<SpectrumDisplayMode>('mag-phase');
  const [showAnalytic, setShowAnalytic] = useState(true);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Draft strings prevent cursor jumps while typing negative numbers or decimals
  const [tMinStr, setTMinStr] = useState(() => String(CTFT_PRESETS[0].tMin));
  const [tMaxStr, setTMaxStr] = useState(() => String(CTFT_PRESETS[0].tMax));
  const [samplesStr, setSamplesStr] = useState(() => String(CTFT_PRESETS[0].numSamples));
  const [freqMinStr, setFreqMinStr] = useState(() => String(CTFT_PRESETS[0].fMin));
  const [freqMaxStr, setFreqMaxStr] = useState(() => String(CTFT_PRESETS[0].fMax));

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  const syncDraftsFromConfig = (next: CtftConfig) => {
    const factor = next.freqUnit === 'omega' ? 2 * Math.PI : 1;
    setTMinStr(String(next.tMin));
    setTMaxStr(String(next.tMax));
    setSamplesStr(String(next.numSamples));
    setFreqMinStr(formatBoundStr(next.fMin * factor, 2));
    setFreqMaxStr(formatBoundStr(next.fMax * factor, 2));
  };

  // Hydrate shared ?ft=... links unless an incoming Playground handoff takes priority
  useEffect(() => {
    if (!location.search || handoffTarget === 'CTFT') return;
    const decoded = decodeCtftFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: CtftConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-ctft',
        name: 'Shared CTFT Signal',
        metadata: undefined,
      };
      syncDraftsFromConfig(next);
      return next;
    });
    if (decoded.displayMode) setDisplayMode(decoded.displayMode);
    if (typeof decoded.showAnalytic === 'boolean') setShowAnalytic(decoded.showAnalytic);
    setHandoffNotice('Loaded shared CTFT setup from URL.');
  }, [location.search, handoffTarget]);

  // Receive signal forwarded from Signal Playground
  useEffect(() => {
    if (handoffTarget !== 'CTFT') return;
    if (activeSignal.domain === 'ct') {
      const fParam = activeSignal.params.find((p) => /^(f|fc|f0)$/i.test(p.name));
      const fBound = fParam ? Math.max(5, Math.ceil(Math.abs(fParam.value) * 2.2)) : 5;
      const next: CtftConfig = {
        id: 'from-playground',
        name: activeSignal.name || 'From Signal Playground',
        expression: activeSignal.expression,
        tMin: activeSignal.tMin,
        tMax: activeSignal.tMax,
        numSamples: Math.max(1200, Math.min(MAX_SAMPLES, activeSignal.numSamples)),
        freqUnit: 'hz',
        fMin: -fBound,
        fMax: fBound,
        params: structuredClone(activeSignal.params),
        metadata: undefined,
      };
      setConfig(next);
      syncDraftsFromConfig(next);
      setHandoffNotice(`Loaded x(t) = ${activeSignal.expression} from Signal Playground.`);
    } else {
      setHandoffNotice(
        'Your active Signal Playground waveform is discrete-time x[n]. CTFT applies to continuous-time x(t) signals; kept the current CT signal here (use DTFT or DFT / FFT for discrete sequences).'
      );
    }
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateCtft(config), [config]);

  const updateConfig = (patch: Partial<CtftConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-ctft', name: 'Custom CTFT', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: CtftConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDraftsFromConfig(next);
    setHandoffNotice(null);
  };

  const handleFreqUnitChange = (unit: FrequencyUnit) => {
    if (unit === config.freqUnit) return;
    const factor = unit === 'omega' ? 2 * Math.PI : 1;
    setFreqMinStr(formatBoundStr(config.fMin * factor, 2));
    setFreqMaxStr(formatBoundStr(config.fMax * factor, 2));
    updateConfig({ freqUnit: unit }, false);
  };

  const handleWidenTimeWindow = () => {
    const center = (config.tMin + config.tMax) / 2;
    const halfSpan = Math.max(1, (config.tMax - config.tMin) / 2);
    const nextMin = Number((center - halfSpan * 2).toFixed(2));
    const nextMax = Number((center + halfSpan * 2).toFixed(2));
    const nextSamples = Math.min(MAX_SAMPLES, Math.max(config.numSamples, Math.round((nextMax - nextMin) * 160)));
    setTMinStr(String(nextMin));
    setTMaxStr(String(nextMax));
    setSamplesStr(String(nextSamples));
    updateConfig({ tMin: nextMin, tMax: nextMax, numSamples: nextSamples }, false);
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
    const query = encodeCtftToQuery(config, displayMode, showAnalytic);
    const url = `${window.location.origin}${window.location.pathname}#/lab/ctft?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/ctft?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    setActiveSignal({
      ...activeSignal,
      id: 'from-ctft',
      name: `CTFT: ${config.expression}`,
      domain: 'ct',
      expression: config.expression,
      tMin: config.tMin,
      tMax: config.tMax,
      numSamples: Math.min(MAX_SAMPLES, config.numSamples),
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const unitFactor = config.freqUnit === 'omega' ? 2 * Math.PI : 1;
  const specLatex = result.analytic?.latex;

  const fallbackMeta: SignalMetadata = {
    title: 'Continuous-Time Fourier Transform (CTFT)',
    latex:
      config.freqUnit === 'omega'
        ? String.raw`X(j\omega) = \int_{-\infty}^{\infty} x(t)\,e^{-j\omega t}\,dt`
        : String.raw`X(f) = \int_{-\infty}^{\infty} x(t)\,e^{-j 2\pi f t}\,dt`,
    whatsHappening: `Evaluating the finite-window integral of x(t) = ${config.expression} over t ∈ [${config.tMin}, ${config.tMax}] across ${config.numSamples.toLocaleString()} time samples.`,
    why: 'A finite numerical window turns infinite-duration integrals into approximations: cutting off slow-decaying tails adds sinc smearing/Gibbs ripples, and sampling too coarsely caps Nyquist frequency.',
    whatToNotice:
      'Compare time and spectrum widths: squeezing a pulse in time always spreads its spectrum wider in frequency, and delaying a pulse in time tilts only ∠X without altering |X|.',
    misconception:
      'The CTFT is continuous in frequency and defined over (−∞, ∞)—a discrete DFT/FFT or finite-window integral only approximates it.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">CTFT Lab</h1>
        <span className="lab-subtitle">
          Compare finite-window numerical spectra against exact closed-form pairs and explore time-frequency duality.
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
        ariaLabel="CTFT presets"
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
        {CTFT_PRESETS.map((preset) => {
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
            {/* Expression Input */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Time-Domain Signal</h2>
                <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  {config.expression.length}/{MAX_EXPR_LENGTH}
                </span>
              </div>

              <div>
                <label
                  htmlFor="ctft-expr-input"
                  className="ui-sans"
                  style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'var(--pen-input)', marginBottom: '0.3rem' }}
                >
                  x(t) =
                </label>
                <input
                  id="ctft-expr-input"
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  placeholder="e.g. rect(t/2) or exp(-t)*u(t)"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.45rem' }}>
                  {CT_QUICK_CHIPS.map((chip) => (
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
                  No parameters yet. Add a variable below (e.g. <code className="mono">W</code> or{' '}
                  <code className="mono">fc</code>) and use it in <code className="mono">x(t)</code>.
                </p>
              )}

              {config.params.map((p) => (
                <div key={p.name} className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <label htmlFor={`ctft-param-${p.name}`} style={{ fontSize: '0.92rem', minWidth: 0, overflowWrap: 'anywhere' }}>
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
                    id={`ctft-param-${p.name}`}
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

            {/* Frequency Axis & Finite Integration Window */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Frequency &amp; Window</h2>
                <div
                  role="group"
                  aria-label="Frequency axis unit"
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
                      background: config.freqUnit === 'hz' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.freqUnit === 'hz' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleFreqUnitChange('hz')}
                  >
                    f (Hz)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{
                      border: 'none',
                      borderRadius: 0,
                      background: config.freqUnit === 'omega' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.freqUnit === 'omega' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleFreqUnitChange('omega')}
                  >
                    ω (rad/s)
                  </button>
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="ctft-fmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    {config.freqUnit === 'omega' ? 'ω min (rad/s)' : 'f min (Hz)'}
                  </label>
                  <input
                    id="ctft-fmin"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={freqMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFreqMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        updateConfig({ fMin: v / unitFactor }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="ctft-fmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    {config.freqUnit === 'omega' ? 'ω max (rad/s)' : 'f max (Hz)'}
                  </label>
                  <input
                    id="ctft-fmax"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={freqMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFreqMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        updateConfig({ fMax: v / unitFactor }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="ctft-tmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Integral t min
                  </label>
                  <input
                    id="ctft-tmin"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={tMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        updateConfig({ tMin: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="ctft-tmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Integral t max
                  </label>
                  <input
                    id="ctft-tmax"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={tMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        updateConfig({ tMax: v }, false);
                      }
                    }}
                  />
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem' }}>
                <div style={{ flex: '1 1 120px' }}>
                  <label htmlFor="ctft-samples" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Time pts (≤ {MAX_SAMPLES.toLocaleString()})
                  </label>
                  <input
                    id="ctft-samples"
                    type="number"
                    min={100}
                    max={MAX_SAMPLES}
                    step={100}
                    className="input mono tabular"
                    value={samplesStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSamplesStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 100) {
                        updateConfig({ numSamples: Math.floor(v) }, false);
                      }
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={handleWidenTimeWindow}
                  title="Double [t min, t max] window to reduce truncation ripples and sharpen spectral resolution"
                >
                  <Maximize2 size={14} aria-hidden="true" />
                  2× window
                </button>
              </div>

              <MarginNote text="widen [t min, t max] to watch truncation ripples shrink!" direction="up-left" />
            </section>
          </div>
        </div>

        {/* Right Column: Hero Plots & Teaching */}
        <div className="lab-plot-col">
          <CtftPlots
            result={result}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            showAnalytic={showAnalytic}
            onShowAnalyticChange={setShowAnalytic}
          />

          {specLatex && (
            <section
              className="notebook-sheet"
              aria-label="Matched closed-form analytic CTFT expression"
              style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                  Closed-Form Analytic CTFT Pair
                </h2>
                <span className="signal-prop-badge ui-sans">
                  {config.freqUnit === 'omega' ? 'ω (rad/s) convention' : 'f (Hz) convention'}
                </span>
              </div>
              <EquationBlock latex={specLatex} displayMode />
            </section>
          )}

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
