import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Maximize2, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DtftPlots } from '../components/DtftPlots';
import { EquationBlock } from '../components/EquationBlock';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../core/math/conventions';
import {
  DTFT_PRESETS,
  createDefaultDtftConfig,
  evaluateDtft,
  type DtftConfig,
  type DtftDisplayMode,
  type DtftFreqUnit,
} from '../core/signal/dtft';
import type { SignalDefinition, SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeDtftFromQuery, encodeDtftToQuery } from '../core/signal/urlCodec';

const DT_QUICK_CHIPS = [
  { label: '0.7^n·u(n)', expr: '0.7^n * u(n)' },
  { label: 'u(n)−u(n−7)', expr: 'u(n) - u(n - 7)' },
  { label: '0.4·sinc(0.4n)', expr: '0.4 * sinc(0.4 * n)' },
  { label: 'cos(1.2n)', expr: 'cos(1.2 * n)' },
  { label: 'delta(n−3)', expr: 'delta(n - 3)' },
  { label: '0.65^abs(n)', expr: '0.65^abs(n)' },
];

function toSparklineSignal(cfg: DtftConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'dt',
    expression: cfg.expression,
    tMin: -5,
    tMax: 5,
    numSamples: 64,
    nMin: cfg.nMin,
    nMax: cfg.nMax,
    params: cfg.params,
  };
}

function formatBoundStr(val: number, decimals = 2): string {
  return String(Number(val.toFixed(decimals)));
}

export function DtftPage() {
  const { activeSignal, setActiveSignal, sendToModule, handoffTarget, clearHandoff } =
    useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<DtftConfig>(() => createDefaultDtftConfig());
  const [displayMode, setDisplayMode] = useState<DtftDisplayMode>('mag-phase');
  const [showAnalytic, setShowAnalytic] = useState(true);
  const [showDftOverlay, setShowDftOverlay] = useState(false);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [nMinStr, setNMinStr] = useState(() => String(DTFT_PRESETS[0].nMin));
  const [nMaxStr, setNMaxStr] = useState(() => String(DTFT_PRESETS[0].nMax));
  const [freqMinStr, setFreqMinStr] = useState(() => formatBoundStr(DTFT_PRESETS[0].omegaMin));
  const [freqMaxStr, setFreqMaxStr] = useState(() => formatBoundStr(DTFT_PRESETS[0].omegaMax));

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  const syncDraftsFromConfig = (next: DtftConfig) => {
    const div = next.freqUnit === 'cycles' ? 2 * Math.PI : 1;
    setNMinStr(String(next.nMin));
    setNMaxStr(String(next.nMax));
    setFreqMinStr(formatBoundStr(next.omegaMin / div, 2));
    setFreqMaxStr(formatBoundStr(next.omegaMax / div, 2));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'DTFT') return;
    const decoded = decodeDtftFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: DtftConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-dtft',
        name: 'Shared DTFT Setup',
        metadata: undefined,
      };
      syncDraftsFromConfig(next);
      return next;
    });
    if (decoded.displayMode) setDisplayMode(decoded.displayMode);
    if (typeof decoded.showAnalytic === 'boolean') setShowAnalytic(decoded.showAnalytic);
    if (typeof decoded.showDftOverlay === 'boolean') setShowDftOverlay(decoded.showDftOverlay);
    setHandoffNotice('Loaded shared DTFT setup from URL.');
  }, [location.search, handoffTarget]);

  useEffect(() => {
    if (handoffTarget !== 'DTFT') return;
    const wasCt = activeSignal.domain === 'ct';
    const adaptedExpr = wasCt
      ? activeSignal.expression.replace(/\bt\b/g, 'n')
      : activeSignal.expression;
    const next: DtftConfig = {
      id: 'from-playground',
      name: activeSignal.name || 'From Signal Playground',
      expression: adaptedExpr,
      nMin: wasCt ? -8 : activeSignal.nMin,
      nMax: wasCt ? 24 : activeSignal.nMax,
      freqUnit: 'rad',
      omegaMin: -2 * Math.PI,
      omegaMax: 2 * Math.PI,
      params: structuredClone(activeSignal.params),
      metadata: undefined,
    };
    setConfig(next);
    syncDraftsFromConfig(next);
    setHandoffNotice(
      wasCt
        ? `DTFT operates on discrete sequences x[n]; adapted continuous Playground signal x(t) → x[n] = ${adaptedExpr}.`
        : `Loaded x[n] = ${adaptedExpr} from Signal Playground.`
    );
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateDtft(config), [config]);

  const updateConfig = (patch: Partial<DtftConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-dtft', name: 'Custom DTFT Signal', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: DtftConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDraftsFromConfig(next);
    setHandoffNotice(null);
  };

  const handleUnitChange = (unit: DtftFreqUnit) => {
    if (unit === config.freqUnit) return;
    const next = { ...config, freqUnit: unit };
    setConfig(next);
    syncDraftsFromConfig(next);
  };

  const handleSetRangePreset = (multPi: 1 | 2) => {
    const omegaMin = -multPi * Math.PI;
    const omegaMax = multPi * Math.PI;
    const next = { ...config, omegaMin, omegaMax };
    setConfig(next);
    syncDraftsFromConfig(next);
  };

  const handleParamValueChange = (name: string, val: number) => {
    updateConfig(
      {
        params: config.params.map((p) => (p.name === name ? { ...p, value: val } : p)),
      },
      false
    );
  };

  const handleAddParam = () => {
    const trimmed = newParamName.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) return;
    if (['t', 'n', 'e', 'i', 'j', 'pi'].includes(trimmed)) return;
    if (config.params.some((p) => p.name === trimmed)) return;
    const min = Number(newParamMin);
    const max = Number(newParamMax);
    const lo = Number.isFinite(min) ? min : -5;
    const hi = Number.isFinite(max) && max > lo ? max : lo + 10;
    const param: SignalParameter = {
      name: trimmed,
      label: trimmed,
      value: Number(((lo + hi) / 2).toFixed(2)),
      min: lo,
      max: hi,
      step: Number(((hi - lo) / 100).toPrecision(2)) || 0.1,
    };
    updateConfig({ params: [...config.params, param] }, false);
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateConfig({ params: config.params.filter((p) => p.name !== name) }, false);
  };

  const handleCopyShareLink = async () => {
    const query = encodeDtftToQuery(config, displayMode, showAnalytic, showDftOverlay);
    const url = `${window.location.origin}${window.location.pathname}#/lab/dtft?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/dtft?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    setActiveSignal({
      ...activeSignal,
      id: 'from-dtft',
      name: `DTFT: ${config.expression}`,
      domain: 'dt',
      expression: config.expression,
      nMin: config.nMin,
      nMax: config.nMax,
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const handleOpenInDft = () => {
    sendToModule('DFT / FFT', {
      ...activeSignal,
      id: 'from-dtft',
      name: `DTFT: ${config.expression}`,
      domain: 'dt',
      expression: config.expression,
      nMin: config.nMin,
      nMax: config.nMax,
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab/dft');
  };

  const isCycles = config.freqUnit === 'cycles';
  const unitFactor = isCycles ? 1 / (2 * Math.PI) : 1;

  const fallbackMeta: SignalMetadata = {
    title: 'Discrete-Time Fourier Transform (DTFT)',
    latex: String.raw`X(e^{j\hat{\omega}}) = \sum_{n=-\infty}^{\infty} x[n]\,e^{-j\hat{\omega} n}, \qquad X(e^{j(\hat{\omega}+2\pi)}) = X(e^{j\hat{\omega}})`,
    whatsHappening: `Evaluating the continuous 2π-periodic spectrum X(e^{jω̂}) of x[n] = ${config.expression} over n ∈ [${config.nMin}, ${config.nMax}].`,
    why: 'Summing discrete integer indices n with complex phasors e^{-jω̂n} maps every integer step into a 2π-periodic function—unlike CTFT, which spans non-periodic frequencies from −∞ to +∞.',
    whatToNotice:
      'Toggle "DFT bins" in Fig. 2 to see how N discrete DFT samples sit right on top of this continuous DTFT curve over one 2π period.',
    misconception:
      'A sequence has a convergent infinite-horizon DTFT only when the unit circle |z| = 1 sits inside its Region of Convergence (for example |a| < 1 for a^n u[n]).',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Discrete-Time Fourier Transform (DTFT)</h1>
        <span className="lab-subtitle">
          Explore continuous 2π-periodic spectra X(e^jω̂), truncation ripples, unit-circle convergence, and DFT sampling live.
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
        ariaLabel="DTFT presets"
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
            <button type="button" className="btn btn-sm" onClick={handleOpenInDft}>
              <Send size={14} aria-hidden="true" />
              Compare in DFT
            </button>
            <button type="button" className="btn btn-sm" onClick={handleSendToPlayground}>
              <Send size={14} aria-hidden="true" />
              Edit x in Playground
            </button>
          </>
        }
      >
        {DTFT_PRESETS.map((preset) => {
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Discrete Sequence x[n]</h2>
                <span className="mono tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  ≤ {MAX_EXPR_LENGTH} chars · ≤ {MAX_SAMPLES.toLocaleString()} pts
                </span>
              </div>

              <div className="ui-sans">
                <label
                  htmlFor="dtft-expr"
                  style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.25rem' }}
                >
                  Formula <code className="mono">x[n] =</code>
                </label>
                <input
                  id="dtft-expr"
                  type="text"
                  maxLength={MAX_EXPR_LENGTH}
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  placeholder="e.g. a^n * u(n) or u(n) - u(n - L)"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  aria-invalid={Boolean(result.error)}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', marginTop: '0.45rem' }}>
                  {DT_QUICK_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      className="chip-pill mono"
                      onClick={() => updateConfig({ expression: chip.expr })}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <p style={{ margin: '0.45rem 0 0', fontSize: '0.76rem', color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                  Conventions: DT step <code className="mono">u[0] = 1</code>, unit sample{' '}
                  <code className="mono">delta(0) = 1</code>, normalized <code className="mono">sinc(x) = sin(πx)/(πx)</code>.
                </p>
              </div>
            </section>

            {/* Matched Analytic Pair Preview */}
            {result.analytic && !result.analytic.divergesOnUnitCircle && (
              <section className="lab-bench-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 600 }}>Matched Analytic DTFT</h2>
                  <span className="signal-prop-badge">Closed form</span>
                </div>
                <EquationBlock latex={result.analytic.latex} />
              </section>
            )}

            {/* Window & Frequency Axis Controls */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Sum &amp; Frequency Axis</h2>
                <div
                  role="group"
                  aria-label="DTFT frequency axis unit"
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
                      background: config.freqUnit === 'rad' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.freqUnit === 'rad' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleUnitChange('rad')}
                  >
                    ω̂ (rad)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{
                      border: 'none',
                      borderRadius: 0,
                      background: config.freqUnit === 'cycles' ? 'var(--pen-input-wash)' : 'transparent',
                      color: config.freqUnit === 'cycles' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleUnitChange('cycles')}
                  >
                    f (cyc/smp)
                  </button>
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="dtft-nmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    n min
                  </label>
                  <input
                    id="dtft-nmin"
                    type="number"
                    step={1}
                    className="input mono tabular"
                    value={nMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && Math.round(v) <= config.nMax) {
                        updateConfig({ nMin: Math.round(v) }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="dtft-nmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    n max
                  </label>
                  <input
                    id="dtft-nmax"
                    type="number"
                    step={1}
                    className="input mono tabular"
                    value={nMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && Math.round(v) >= config.nMin) {
                        updateConfig({ nMax: Math.round(v) }, false);
                      }
                    }}
                  />
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="dtft-wmin" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    {isCycles ? 'f min (cyc)' : 'ω̂ min (rad)'}
                  </label>
                  <input
                    id="dtft-wmin"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={freqMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFreqMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        const radVal = v / unitFactor;
                        if (radVal < config.omegaMax) updateConfig({ omegaMin: radVal }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="dtft-wmax" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    {isCycles ? 'f max (cyc)' : 'ω̂ max (rad)'}
                  </label>
                  <input
                    id="dtft-wmax"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={freqMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFreqMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v)) {
                        const radVal = v / unitFactor;
                        if (radVal > config.omegaMin) updateConfig({ omegaMax: radVal }, false);
                      }
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleSetRangePreset(1)}
                >
                  <Maximize2 size={13} aria-hidden="true" />
                  1 period ([−π, π])
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleSetRangePreset(2)}
                >
                  <Maximize2 size={13} aria-hidden="true" />
                  2 periods ([−2π, 2π])
                </button>
              </div>
            </section>

            {/* Live Parameter Sliders */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameters</h2>
                <span className="ui-sans" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  Drag slider or scrub number
                </span>
              </div>

              {config.params.length === 0 && (
                <p className="ui-sans" style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  No custom parameters yet. Use e.g. <code className="mono">a</code> or{' '}
                  <code className="mono">w0</code> in your expression and add a slider below.
                </p>
              )}

              {config.params.map((p) => (
                <div key={p.name} className="param-row">
                  <div className="param-row-head">
                    <label htmlFor={`dtft-param-${p.name}`} className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
                      <code className="mono">{p.name}</code>
                      {p.label && p.label !== p.name ? <span style={{ color: 'var(--ink-muted)' }}> — {p.label}</span> : null}
                    </label>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <ScrubNumber
                        value={p.value}
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        label={p.label || p.name}
                        onChange={(v) => handleParamValueChange(p.name, v)}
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
                    id={`dtft-param-${p.name}`}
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
                <button
                  type="button"
                  className="btn"
                  onClick={handleAddParam}
                  aria-label="Add parameter slider"
                  style={{ padding: '0 0.75rem' }}
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>

              <MarginNote
                noteKey={config.params.some((p) => p.name === 'a') ? 'pole-a' : 'param-general'}
                text={
                  config.params.some((p) => p.name === 'a')
                    ? 'drag pole a past ±1 to watch finite truncation vs unit-circle divergence!'
                    : 'scrub parameters live to see X(e^jω̂) morph!'
                }
                direction="up-left"
              />
            </section>
          </div>
        </div>

        {/* Right Column: Hero Plots & Teaching */}
        <div className="lab-plot-col">
          <DtftPlots
            result={result}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            showAnalytic={showAnalytic}
            onShowAnalyticChange={setShowAnalytic}
            showDftOverlay={showDftOverlay}
            onShowDftOverlayChange={setShowDftOverlay}
          />

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
