import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FourierSeriesPlots } from '../components/FourierSeriesPlots';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import {
  FOURIER_PRESETS,
  createDefaultFourierSeriesConfig,
  evaluateFourierSeries,
  type FourierSeriesConfig,
  type SpectrumBasisMode,
} from '../core/signal/fourierSeries';
import type { SignalDefinition, SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeFourierSeriesFromQuery, encodeFourierSeriesToQuery } from '../core/signal/urlCodec';

const PERIODIC_CHIPS = [
  { label: 'Square sgn(t)', expr: 'sgn(t)', period: 2, tStart: -1 },
  { label: 'Sawtooth t', expr: 't', period: 2, tStart: -1 },
  { label: 'Triangle 1−2|t|', expr: '1 - 2 * abs(t)', period: 2, tStart: -1 },
  { label: 'Half-wave rect', expr: 'max(0, sin(pi * t))', period: 2, tStart: 0 },
  { label: '|sin(πt)|', expr: 'abs(sin(pi * t))', period: 1, tStart: 0 },
  { label: 'Exp e^{−|t|}', expr: 'exp(-2 * abs(t))', period: 2, tStart: -1 },
];

function toSparklineSignal(cfg: FourierSeriesConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'ct',
    expression: cfg.expression,
    tMin: cfg.tStart,
    tMax: cfg.tStart + cfg.period,
    numSamples: 64,
    nMin: -5,
    nMax: 5,
    params: cfg.params,
  };
}

export function FourierSeriesPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<FourierSeriesConfig>(() => createDefaultFourierSeriesConfig());
  const [basisMode, setBasisMode] = useState<SpectrumBasisMode>('complex');
  const [showTarget, setShowTarget] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [periodStr, setPeriodStr] = useState(() => String(FOURIER_PRESETS[0].period));
  const [tStartStr, setTStartStr] = useState(() => String(FOURIER_PRESETS[0].tStart));
  const [cyclesStr, setCyclesStr] = useState(() => String(FOURIER_PRESETS[0].displayPeriods));

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('0.1');
  const [newParamMax, setNewParamMax] = useState('0.9');

  const syncDrafts = (next: FourierSeriesConfig) => {
    setPeriodStr(String(next.period));
    setTStartStr(String(next.tStart));
    setCyclesStr(String(next.displayPeriods));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'Fourier Series') return;
    const decoded = decodeFourierSeriesFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: FourierSeriesConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-fser',
        name: 'Shared Fourier Series',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    if (decoded.basisMode) setBasisMode(decoded.basisMode);
    setNotice('Loaded shared Fourier Series setup from URL.');
  }, [location.search, handoffTarget]);

  // Receive signal forwarded from Signal Playground
  useEffect(() => {
    if (handoffTarget !== 'Fourier Series') return;
    if (activeSignal.domain === 'ct') {
      const span = activeSignal.tMax - activeSignal.tMin;
      const period = span > 0.05 ? Math.min(20, Math.max(0.2, Number(span.toFixed(3)))) : 2;
      const next: FourierSeriesConfig = {
        id: 'from-playground',
        name: activeSignal.name || 'From Signal Playground',
        expression: activeSignal.expression,
        period,
        tStart: activeSignal.tMin,
        harmonics: config.harmonics,
        displayPeriods: config.displayPeriods,
        params: structuredClone(activeSignal.params),
        metadata: undefined,
      };
      setConfig(next);
      syncDrafts(next);
      setNotice(
        `Loaded one period x₀(t) = ${activeSignal.expression} over [${activeSignal.tMin}, ${Number(
          (activeSignal.tMin + period).toFixed(3)
        )}] from Signal Playground.`
      );
    } else {
      setNotice(
        'Your active Signal Playground waveform is discrete-time x[n]. Continuous-Time Fourier Series applies to periodic continuous-time x(t); kept the current periodic CT signal here (use DTFT or DFT / FFT for discrete sequences).'
      );
    }
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff, config.harmonics, config.displayPeriods]);

  const result = useMemo(() => evaluateFourierSeries(config), [config]);

  const updateConfig = (patch: Partial<FourierSeriesConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-fser', name: 'Custom Periodic Signal', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: FourierSeriesConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDrafts(next);
    setBasisMode(preset.id === 'sawtooth-ramp' || preset.id === 'triangle-fast' ? 'trig' : 'complex');
    setNotice(null);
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
    const clean = newParamName.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean) || ['t', 'n', 'e', 'i', 'j', 'pi'].includes(clean)) return;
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
      step: Number(((hi - lo) / 50).toPrecision(2)) || 0.05,
    };
    updateConfig({ params: [...config.params, param] }, false);
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateConfig({ params: config.params.filter((p) => p.name !== name) }, false);
  };

  const handleCopyShareLink = async () => {
    const query = encodeFourierSeriesToQuery(config, basisMode);
    const url = `${window.location.origin}${window.location.pathname}#/lab/fourier-series?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/fourier-series?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    setActiveSignal({
      ...activeSignal,
      id: 'from-fourier-series',
      name: `Fourier Series: ${config.expression}`,
      domain: 'ct',
      expression: config.expression,
      tMin: config.tStart,
      tMax: Number((config.tStart + config.period).toFixed(4)),
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const fallbackMeta: SignalMetadata = {
    title: 'Continuous-Time Fourier Series (CTFS)',
    latex: String.raw`c_k = \frac{1}{T_0}\int_{t_0}^{t_0+T_0} x(t)\,e^{-j k \omega_0 t}\,dt, \qquad S_N(t) = \sum_{k=-N}^{N} c_k\,e^{j k \omega_0 t}`,
    whatsHappening: `Repeating x₀(t) = ${config.expression} every T₀ = ${config.period} s (ω₀ = ${result.fundamentalOmega0.toFixed(2)} rad/s) and synthesizing S_${config.harmonics}(t).`,
    why: 'Any periodic signal decomposes cleanly into discrete harmonics at integer multiples k·f₀. Smooth waveforms concentrate nearly all energy in low k, while sharp jumps require slow 1/k tails.',
    whatToNotice:
      'Switch Fig. 2 between Complex |c_k| and Trig a_k / b_k to compare symmetric conjugate magnitudes against cosine/sine parity.',
    misconception:
      'A Fourier Series always produces a DISCRETE line spectrum in frequency because the time-domain signal repeats periodically.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Fourier Series Lab</h1>
        <span className="lab-subtitle">
          Synthesize periodic signals harmonic-by-harmonic, measure Parseval power, and explore Gibbs phenomenon live.
        </span>
      </div>

      {notice && (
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
          <span style={{ fontSize: '0.92rem' }}>{notice}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Top Presets Bar */}
      <PresetBar
        ariaLabel="Fourier Series presets"
        actions={
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={handleSendToPlayground}>
              <Send size={14} aria-hidden="true" />
              Edit x₀ in Playground
            </button>
            <button type="button" className="btn btn-sm" onClick={handleCopyShareLink}>
              {copiedLink ? (
                <Check size={14} style={{ color: 'var(--success-text)' }} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              {copiedLink ? 'Copied link!' : 'Share link'}
            </button>
          </div>
        }
      >
        {FOURIER_PRESETS.map((preset) => {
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
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>One Period x₀(t)</h2>
                <span className="mono tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  ≤ {MAX_EXPR_LENGTH} chars
                </span>
              </div>

              <div className="ui-sans">
                <label
                  htmlFor="fser-expr"
                  style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.25rem' }}
                >
                  Base formula <code className="mono">x₀(t) =</code> on <code className="mono">[t₀, t₀+T₀)</code>
                </label>
                <input
                  id="fser-expr"
                  type="text"
                  maxLength={MAX_EXPR_LENGTH}
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  placeholder="e.g. sgn(t) or t or rect(t/0.5)"
                  aria-invalid={Boolean(result.error)}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', marginTop: '0.45rem' }}>
                  {PERIODIC_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      className="chip-pill mono"
                      onClick={() => {
                        const next = {
                          ...config,
                          id: 'custom-fser',
                          name: chip.label,
                          expression: chip.expr,
                          period: chip.period,
                          tStart: chip.tStart,
                          metadata: undefined,
                        };
                        setConfig(next);
                        syncDrafts(next);
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Harmonics & Period Controls */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Harmonics &amp; Period</h2>
                <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--pen-output-text)', fontWeight: 600 }}>
                  ω₀ = {result.fundamentalOmega0.toFixed(2)} rad/s
                </span>
              </div>

              <div className="param-row">
                <div className="param-row-head">
                  <label htmlFor="fser-harmonics" className="ui-sans" style={{ fontSize: '0.9rem', fontWeight: 500 }}>
                    Harmonics <code className="mono">N</code>
                  </label>
                  <ScrubNumber
                    value={config.harmonics}
                    min={1}
                    max={60}
                    step={1}
                    decimals={0}
                    accent="output"
                    label="Number of harmonics N"
                    onChange={(v) => updateConfig({ harmonics: Math.max(1, Math.min(60, Math.round(v))) }, false)}
                  />
                </div>
                <input
                  id="fser-harmonics"
                  type="range"
                  min={1}
                  max={60}
                  step={1}
                  value={config.harmonics}
                  onChange={(e) => updateConfig({ harmonics: Number(e.target.value) }, false)}
                />
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <label htmlFor="fser-period" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Period T₀ (s)
                  </label>
                  <input
                    id="fser-period"
                    type="number"
                    min={0.1}
                    step="any"
                    className="input mono tabular"
                    value={periodStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPeriodStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 0.05) {
                        updateConfig({ period: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="fser-t0" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Start t₀ (s)
                  </label>
                  <input
                    id="fser-t0"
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
                <div>
                  <label htmlFor="fser-cycles" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    View periods
                  </label>
                  <input
                    id="fser-cycles"
                    type="number"
                    min={1}
                    max={6}
                    step={1}
                    className="input mono tabular"
                    value={cyclesStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCyclesStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 1 && v <= 6) {
                        updateConfig({ displayPeriods: Math.round(v) }, false);
                      }
                    }}
                  />
                </div>
              </div>
            </section>

            {/* Optional Custom Parameters */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameters</h2>
              {config.params.map((p) => (
                <div key={p.name} className="param-row">
                  <div className="param-row-head">
                    <label htmlFor={`fser-param-${p.name}`} className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
                      <code className="mono">{p.name}</code>
                      {p.label ? <span style={{ color: 'var(--ink-muted)' }}> — {p.label}</span> : null}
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
                    id={`fser-param-${p.name}`}
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={p.value}
                    onChange={(e) => handleParamValueChange(p.name, Number(e.target.value))}
                  />
                </div>
              ))}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 0.8fr) minmax(0, 0.8fr) auto', gap: '0.45rem' }}>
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
          </div>
        </div>

        {/* Right Column */}
        <div className="lab-plot-col">
          <FourierSeriesPlots
            result={result}
            basisMode={basisMode}
            onBasisModeChange={setBasisMode}
            showTarget={showTarget}
            onShowTargetChange={setShowTarget}
          />

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
