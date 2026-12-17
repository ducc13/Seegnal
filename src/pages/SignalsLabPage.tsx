import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { SignalsLabPlots } from '../components/SignalsLabPlots';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import type { SignalDomain } from '../core/math/parser';
import {
  SIGNALS_LAB_PRESETS,
  createDefaultSignalsLabConfig,
  evaluateSignalsLab,
  type SignalsLabConfig,
  type SignalsLabTab,
} from '../core/signal/signalsLab';
import type { SignalDefinition, SignalMetadata, SignalParameter } from '../core/signal/types';
import { decodeSignalsLabFromQuery, encodeSignalsLabToQuery } from '../core/signal/urlCodec';

const CT_CHIPS = [
  'u(t)',
  'exp(-t)*u(t)',
  'tri((t - 1)/1.5)',
  'cos(pi*t/2)',
  'rect(t)',
  't * u(t)',
];

const DT_CHIPS = [
  'u(n) - u(n - 5)',
  '0.8^n * u(n)',
  'cos(pi*n/4)',
  'delta(n) - delta(n - 2)',
  'n * u(n)',
];

function toSparklineSignal(cfg: SignalsLabConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: cfg.domain,
    expression: cfg.expression,
    tMin: -cfg.halfSpan,
    tMax: cfg.halfSpan,
    numSamples: 64,
    nMin: -Math.min(8, Math.round(cfg.halfSpan)),
    nMax: Math.min(8, Math.round(cfg.halfSpan)),
    params: cfg.params,
  };
}

export function SignalsLabPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<SignalsLabConfig>(() => createDefaultSignalsLabConfig());
  const [activeTab, setActiveTab] = useState<SignalsLabTab>('even-odd');
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [halfSpanStr, setHalfSpanStr] = useState(() => String(SIGNALS_LAB_PRESETS[0].halfSpan));
  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  useEffect(() => {
    if (!location.search || handoffTarget === 'Signals') return;
    const decoded = decodeSignalsLabFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: SignalsLabConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-siglab',
        name: 'Shared Signal Analysis',
        metadata: undefined,
      };
      setHalfSpanStr(String(next.halfSpan));
      return next;
    });
    if (decoded.tab) setActiveTab(decoded.tab);
    setNotice('Loaded shared CT / DT Signals analysis from URL.');
  }, [location.search, handoffTarget]);

  useEffect(() => {
    if (handoffTarget !== 'Signals') return;
    const isCt = activeSignal.domain === 'ct';
    const half = isCt
      ? Math.max(2, Math.min(20, Math.max(Math.abs(activeSignal.tMin), Math.abs(activeSignal.tMax))))
      : Math.max(4, Math.min(30, Math.max(Math.abs(activeSignal.nMin), Math.abs(activeSignal.nMax))));
    const next: SignalsLabConfig = {
      id: 'from-playground',
      name: activeSignal.name || 'From Signal Playground',
      domain: activeSignal.domain,
      expression: activeSignal.expression,
      halfSpan: Number(half.toFixed(1)),
      scaleA: 2,
      shiftB: -1,
      params: structuredClone(activeSignal.params),
      metadata: undefined,
    };
    setConfig(next);
    setHalfSpanStr(String(next.halfSpan));
    setNotice(
      `Loaded ${isCt ? 'x(t)' : 'x[n]'} = ${activeSignal.expression} from Signal Playground.`
    );
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateSignalsLab(config), [config]);

  const updateConfig = (patch: Partial<SignalsLabConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-siglab', name: 'Custom Signal', metadata: undefined } : {}),
    }));
  };

  const handleDomainChange = (domain: SignalDomain) => {
    if (domain === config.domain) return;
    const nextExpr =
      domain === 'ct'
        ? config.expression.replace(/\bn\b/g, 't')
        : config.expression.replace(/\bt\b/g, 'n');
    const half = domain === 'ct' ? 5 : 8;
    setHalfSpanStr(String(half));
    updateConfig({ domain, expression: nextExpr, halfSpan: half }, true);
  };

  const handleSelectPreset = (preset: SignalsLabConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    setHalfSpanStr(String(next.halfSpan));
    if (preset.id === 'shift-scale-puzzle') setActiveTab('transform');
    else if (preset.id === 'causal-exp-energy' || preset.id === 'cosine-power') setActiveTab('energy-power');
    else setActiveTab('even-odd');
    setNotice(null);
  };

  const handleParamValueChange = (name: string, val: number) => {
    updateConfig(
      { params: config.params.map((p) => (p.name === name ? { ...p, value: val } : p)) },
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
      step: 0.1,
    };
    updateConfig({ params: [...config.params, param] }, false);
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateConfig({ params: config.params.filter((p) => p.name !== name) }, false);
  };

  const handleCopyShareLink = async () => {
    const query = encodeSignalsLabToQuery(config, activeTab);
    const url = `${window.location.origin}${window.location.pathname}#/lab/signals?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/signals?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    const isCt = config.domain === 'ct';
    setActiveSignal({
      ...activeSignal,
      id: 'from-signals-lab',
      name: `Signals: ${config.expression}`,
      domain: config.domain,
      expression: config.expression,
      tMin: isCt ? -config.halfSpan : -5,
      tMax: isCt ? config.halfSpan : 5,
      nMin: isCt ? -10 : -Math.round(config.halfSpan),
      nMax: isCt ? 10 : Math.round(config.halfSpan),
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const isCt = config.domain === 'ct';
  const chips = isCt ? CT_CHIPS : DT_CHIPS;

  const fallbackMeta: SignalMetadata = {
    title: 'Foundations: Parity, Transformations & Signal Energy vs. Power',
    latex: isCt
      ? String.raw`x_e = \tfrac{1}{2}(x(t)+x(-t)), \quad y = x(a t + b), \quad E = \int_{-\infty}^{\infty} |x(t)|^2\,dt,\; P = \lim_{T\to\infty}\frac{1}{2T}\int_{-T}^{T}|x(t)|^2\,dt`
      : String.raw`x_e = \tfrac{1}{2}(x[n]+x[-n]), \quad y = x[a n + b], \quad E = \sum_{n=-\infty}^{\infty} |x[n]|^2,\; P = \lim_{N\to\infty}\frac{1}{2N+1}\sum_{n=-N}^{N}|x[n]|^2`,
    whatsHappening: `Analyzing ${isCt ? 'x(t)' : 'x[n]'} = ${config.expression} across even/odd decomposition, x(a·${isCt ? 't' : 'n'} + b) coordinate transformation, and Energy vs. Power scaling.`,
    why: 'Understanding parity symmetry, order-of-operations for shifting vs scaling, and energy-vs-power classification simplifies every later transform (CTFT, DTFT, Laplace, Z).',
    whatToNotice:
      'Compare Energy signals (finite total energy, zero average power) against periodic Power signals (infinite energy, positive average power) on the Energy vs. Power tab.',
    misconception:
      'Evaluating x(at + b) maps original coordinate t₀ to (t₀ − b)/a — NOT to (t₀ − b)! Always factor out a: a(t + b/a).',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">CT / DT Signals Lab</h1>
        <span className="lab-subtitle">
          Decompose even &amp; odd parity, master time shifting/scaling/reversal precedence, and classify Energy vs. Power signals.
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

      <PresetBar
        ariaLabel="CT / DT Signals presets"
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
        {SIGNALS_LAB_PRESETS.map((preset) => {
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
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Signal Expression</h2>
                <div
                  role="group"
                  aria-label="Signal domain"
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
                      background: isCt ? 'var(--pen-input-wash)' : 'transparent',
                      color: isCt ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleDomainChange('ct')}
                  >
                    CT: x(t)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{
                      border: 'none',
                      borderRadius: 0,
                      background: !isCt ? 'var(--pen-input-wash)' : 'transparent',
                      color: !isCt ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleDomainChange('dt')}
                  >
                    DT: x[n]
                  </button>
                </div>
              </div>

              <div className="ui-sans">
                <label
                  htmlFor="siglab-expr"
                  style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.25rem' }}
                >
                  Formula <code className="mono">{isCt ? 'x(t) =' : 'x[n] ='}</code>
                </label>
                <input
                  id="siglab-expr"
                  type="text"
                  maxLength={MAX_EXPR_LENGTH}
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  aria-invalid={Boolean(result.error)}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', marginTop: '0.45rem' }}>
                  {chips.map((expr) => (
                    <button
                      key={expr}
                      type="button"
                      className="chip-pill mono"
                      onClick={() => updateConfig({ expression: expr })}
                    >
                      {expr}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Time Transformation x(a*t + b) Controls */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                  Transform <code className="mono">{isCt ? 'x(a·t + b)' : 'x[a·n + b]'}</code>
                </h2>
              </div>

              <div className="param-row">
                <div className="param-row-head">
                  <label htmlFor="siglab-scale" className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
                    Time scale / reversal <code className="mono">a</code>
                  </label>
                  <ScrubNumber
                    value={config.scaleA}
                    min={-3}
                    max={3}
                    step={isCt ? 0.25 : 1}
                    decimals={isCt ? 2 : 0}
                    accent="output"
                    label="Time scale a"
                    onChange={(v) => {
                      updateConfig({ scaleA: Math.abs(v) < 0.05 ? 1 : v }, false);
                      setActiveTab('transform');
                    }}
                  />
                </div>
                <input
                  id="siglab-scale"
                  type="range"
                  min={-3}
                  max={3}
                  step={isCt ? 0.25 : 1}
                  value={config.scaleA}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateConfig({ scaleA: Math.abs(v) < 0.05 ? 1 : v }, false);
                    setActiveTab('transform');
                  }}
                />
              </div>

              <div className="param-row">
                <div className="param-row-head">
                  <label htmlFor="siglab-shift" className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
                    Time shift <code className="mono">b</code>
                  </label>
                  <ScrubNumber
                    value={config.shiftB}
                    min={-6}
                    max={6}
                    step={isCt ? 0.5 : 1}
                    decimals={isCt ? 1 : 0}
                    label="Time shift b"
                    onChange={(v) => {
                      updateConfig({ shiftB: v }, false);
                      setActiveTab('transform');
                    }}
                  />
                </div>
                <input
                  id="siglab-shift"
                  type="range"
                  min={-6}
                  max={6}
                  step={isCt ? 0.5 : 1}
                  value={config.shiftB}
                  onChange={(e) => {
                    updateConfig({ shiftB: Number(e.target.value) }, false);
                    setActiveTab('transform');
                  }}
                />
              </div>

              <div className="ui-sans">
                <label htmlFor="siglab-span" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                  Symmetric view half-span (±{isCt ? 's' : 'samples'})
                </label>
                <input
                  id="siglab-span"
                  type="number"
                  min={1}
                  max={40}
                  step={1}
                  className="input mono tabular"
                  value={halfSpanStr}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setHalfSpanStr(raw);
                    const v = Number(raw);
                    if (raw.trim() !== '' && Number.isFinite(v) && v >= 1) {
                      updateConfig({ halfSpan: v }, false);
                    }
                  }}
                />
              </div>
            </section>

            {/* Optional Expression Parameters */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameters</h2>
              {config.params.map((p) => (
                <div key={p.name} className="param-row">
                  <div className="param-row-head">
                    <label htmlFor={`siglab-param-${p.name}`} className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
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
                    id={`siglab-param-${p.name}`}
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
          <SignalsLabPlots
            result={result}
            activeTab={activeTab}
            onActiveTabChange={setActiveTab}
          />

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
