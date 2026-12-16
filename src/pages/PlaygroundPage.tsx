import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Copy, Plus, Send, Sliders, Square, Trash2, Volume2 } from 'lucide-react';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { SignalPlot } from '../components/SignalPlot';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { playSynthesizedAudio, stopAudioPlayback } from '../core/audio/synthPlayback';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../core/math/conventions';
import { evaluateSignal } from '../core/signal/evaluate';
import { combineExpressions, transformExpression, type CombineOp } from '../core/signal/operations';
import { SIGNAL_PRESETS } from '../core/signal/presets';
import type { SignalDefinition, SignalParameter } from '../core/signal/types';
import { decodeSignalFromQuery, encodeSignalToQuery } from '../core/signal/urlCodec';

const QUICK_CHIPS_CT = ['u(t)', 'rect(t)', 'tri(t)', 'sinc(t)', 'sgn(t)', 'ramp(t)', 'delta(t)', 't<0 ? 0 : exp(-t)'];
const QUICK_CHIPS_DT = ['u(n)', 'delta(n)', 'cos(0.4*pi*n)', '(0.8^n)*u(n)', 'n>=0 ? 1 : 0'];

export function PlaygroundPage() {
  const { activeSignal, setActiveSignal, sendToModule } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [complexMode, setComplexMode] = useState<'re-im' | 'mag-phase'>('re-im');
  const [copiedLink, setCopiedLink] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  useEffect(() => () => stopAudioPlayback(), []);

  const [tfAmp, setTfAmp] = useState('1');
  const [tfScale, setTfScale] = useState('1');
  const [tfShift, setTfShift] = useState('0');
  const [tfReverse, setTfReverse] = useState(false);

  const [combineExpr, setCombineExpr] = useState('u(t)');
  const [combineOp, setCombineOp] = useState<CombineOp>('multiply');

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');
  const [exprHighlight, setExprHighlight] = useState(false);

  const flashExpressionHighlight = () => {
    setExprHighlight(true);
    window.setTimeout(() => setExprHighlight(false), 950);
  };

  useEffect(() => {
    if (!location.search) return;
    const decoded = decodeSignalFromQuery(location.search);
    if (decoded && decoded.expression) {
      setActiveSignal({
        ...activeSignal,
        ...decoded,
        id: 'shared',
        name: 'Shared Signal',
        metadata: undefined,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const evaluated = useMemo(() => evaluateSignal(activeSignal), [activeSignal]);

  const updateSignal = (patch: Partial<SignalDefinition>, clearPresetMeta = false) => {
    setActiveSignal({
      ...activeSignal,
      ...patch,
      ...(clearPresetMeta ? { id: 'custom', name: 'Custom Signal', metadata: undefined } : {}),
    });
  };

  const handleDomainChange = (domain: 'ct' | 'dt') => {
    if (domain === activeSignal.domain) return;
    const nextExpr =
      domain === 'dt'
        ? activeSignal.expression.replace(/\bt\b/g, 'n')
        : activeSignal.expression.replace(/\bn\b/g, 't');
    setCombineExpr(domain === 'dt' ? 'u(n)' : 'u(t)');
    updateSignal({ domain, expression: nextExpr }, true);
  };

  const handleParamValueChange = (name: string, value: number) => {
    updateSignal({
      params: activeSignal.params.map((p) => (p.name === name ? { ...p, value } : p)),
    });
  };

  const handleAddParam = () => {
    const clean = newParamName.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean) || clean === 't' || clean === 'n') return;
    if (activeSignal.params.some((p) => p.name === clean)) return;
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
    updateSignal({ params: [...activeSignal.params, param] }, true);
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateSignal({ params: activeSignal.params.filter((p) => p.name !== name) }, true);
  };

  const handleApplyTransform = () => {
    const next = transformExpression(activeSignal.expression, activeSignal.domain, {
      amplitudeScale: Number(tfAmp) || 1,
      timeScale: Number(tfScale) || 1,
      timeShift: Number(tfShift) || 0,
      timeReverse: tfReverse,
    });
    updateSignal({ expression: next }, true);
    flashExpressionHighlight();
    setTfAmp('1');
    setTfScale('1');
    setTfShift('0');
    setTfReverse(false);
  };

  const handleCombine = () => {
    if (!combineExpr.trim()) return;
    const next = combineExpressions(activeSignal.expression, combineExpr, combineOp);
    updateSignal({ expression: next }, true);
    flashExpressionHighlight();
  };

  const handleCopyShareLink = async () => {
    const query = encodeSignalToQuery(activeSignal);
    const url = `${window.location.origin}${window.location.pathname}#/lab?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab?${query}`;
    }
  };

  const handleSendTo = (path: string, label: string) => {
    sendToModule(label, activeSignal);
    navigate(path);
  };

  const handleToggleAudio = async () => {
    if (playingAudio) {
      stopAudioPlayback();
      setPlayingAudio(false);
      setAudioNotice(null);
      return;
    }
    const res = await playSynthesizedAudio(
      {
        xValues: evaluated.xValues,
        samples: evaluated.re,
        domain: activeSignal.domain,
      },
      () => {
        setPlayingAudio(false);
        setAudioNotice(null);
      }
    );
    if (res.started) {
      setPlayingAudio(true);
      const scaleText = res.timeScale === 1 ? '1× real-time' : `${res.timeScale}× into audible range`;
      setAudioNotice(`Playing waveform (${scaleText})`);
    } else {
      setPlayingAudio(false);
      setAudioNotice(res.error ?? 'Could not play waveform.');
    }
  };

  const chips = activeSignal.domain === 'ct' ? QUICK_CHIPS_CT : QUICK_CHIPS_DT;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Signal Playground</h1>
        <span className="lab-subtitle">
          Type any continuous or discrete expression, adjust parameters live, and inspect the waveform.
        </span>
      </div>

      {/* Top Toolbar: Live Sparkline Presets + Audio + Share */}
      <PresetBar
        ariaLabel="Signal presets"
        actions={
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleToggleAudio}
              aria-pressed={playingAudio}
              disabled={Boolean(evaluated.error) || evaluated.re.length < 2}
              title={audioNotice ?? 'Hear synthesized waveform via Web Audio API'}
            >
              {playingAudio ? <Square size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              {playingAudio ? 'Stop audio' : 'Listen'}
            </button>
            <button type="button" className="btn btn-sm" onClick={handleCopyShareLink}>
              {copiedLink ? <Check size={14} style={{ color: 'var(--success-text)' }} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copiedLink ? 'Copied link!' : 'Share link'}
            </button>
          </div>
        }
      >
        {SIGNAL_PRESETS.map((preset) => {
          const isSelected = activeSignal.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip${isSelected ? ' is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => {
                setActiveSignal(structuredClone(preset));
                flashExpressionHighlight();
              }}
            >
              <PresetSparkline preset={preset} />
              <span>{preset.name}</span>
            </button>
          );
        })}
      </PresetBar>

      <div className="playground-grid">
        {/* Controls Column */}
        <div className="lab-controls-col">
          <div className="lab-bench-sheet">
            {/* Expression & Domain */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>Signal Expression</h2>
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
                      background: activeSignal.domain === 'ct' ? 'var(--pen-input-wash)' : 'transparent',
                      color: activeSignal.domain === 'ct' ? 'var(--pen-input)' : 'var(--ink-secondary)',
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
                      background: activeSignal.domain === 'dt' ? 'var(--pen-input-wash)' : 'transparent',
                      color: activeSignal.domain === 'dt' ? 'var(--pen-input)' : 'var(--ink-secondary)',
                    }}
                    onClick={() => handleDomainChange('dt')}
                  >
                    DT: x[n]
                  </button>
                </div>
              </div>

              <div>
                <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.35rem' }}>
                  <label
                    htmlFor="signal-expr-input"
                    className={`highlighter-touch${exprHighlight ? ' is-highlighted' : ''}`}
                    style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)', fontWeight: 600 }}
                  >
                    {activeSignal.domain === 'ct' ? 'x(t) =' : 'x[n] ='}
                  </label>
                  <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    {activeSignal.expression.length}/{MAX_EXPR_LENGTH}
                  </span>
                </div>
                <input
                  id="signal-expr-input"
                  className="input mono"
                  value={activeSignal.expression}
                  onChange={(e) => updateSignal({ expression: e.target.value }, true)}
                  placeholder={activeSignal.domain === 'ct' ? 'e.g. exp(-t) * u(t)' : 'e.g. 0.8^n * u(n)'}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {chips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="chip-pill"
                    onClick={() =>
                      updateSignal(
                        {
                          expression: activeSignal.expression ? `${activeSignal.expression} + ${chip}` : chip,
                        },
                        true
                      )
                    }
                    title={`Append ${chip}`}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <MarginNote text="type any formula — try u(t), sinc(t), or t<0 ? 0 : exp(-t)" direction="up-left" />

              {evaluated.error && (
                <div
                  role="alert"
                  className="ui-sans"
                  style={{
                    padding: '0.7rem 0.85rem',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--pen-output-wash)',
                    border: '1px solid var(--pen-output)',
                    color: 'var(--pen-output-text)',
                    fontSize: '0.92rem',
                    lineHeight: 1.5,
                    overflowWrap: 'anywhere',
                  }}
                >
                  <div>
                    <strong>Check syntax:</strong> {evaluated.error.message}
                  </div>
                  {evaluated.error.hint && <div style={{ marginTop: '0.25rem' }}>{evaluated.error.hint}</div>}
                </div>
              )}

              {evaluated.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="ui-sans"
                  style={{
                    padding: '0.6rem 0.8rem',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--pen-highlight)',
                    border: '1px solid var(--pen-highlight-border)',
                    color: 'var(--ink)',
                    fontSize: '0.88rem',
                    lineHeight: 1.45,
                  }}
                >
                  {w}
                </div>
              ))}
            </section>

            {/* Range & Resolution */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>
                {activeSignal.domain === 'ct' ? 'Time Range & Resolution' : 'Discrete Index Range'}
              </h2>

              {activeSignal.domain === 'ct' ? (
                <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.6rem' }}>
                  <div>
                    <label htmlFor="t-min" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                      t min
                    </label>
                    <input
                      id="t-min"
                      type="number"
                      className="input mono tabular"
                      value={activeSignal.tMin}
                      onChange={(e) => updateSignal({ tMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="t-max" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                      t max
                    </label>
                    <input
                      id="t-max"
                      type="number"
                      className="input mono tabular"
                      value={activeSignal.tMax}
                      onChange={(e) => updateSignal({ tMax: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="num-samples" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                      Points (≤{MAX_SAMPLES.toLocaleString()})
                    </label>
                    <input
                      id="num-samples"
                      type="number"
                      className="input mono tabular"
                      min={10}
                      max={MAX_SAMPLES + 5000}
                      step={100}
                      value={activeSignal.numSamples}
                      onChange={(e) => updateSignal({ numSamples: Number(e.target.value) })}
                    />
                  </div>
                </div>
              ) : (
                <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.6rem' }}>
                  <div>
                    <label htmlFor="n-min" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                      n min
                    </label>
                    <input
                      id="n-min"
                      type="number"
                      className="input mono tabular"
                      step={1}
                      value={activeSignal.nMin}
                      onChange={(e) => updateSignal({ nMin: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="n-max" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                      n max
                    </label>
                    <input
                      id="n-max"
                      type="number"
                      className="input mono tabular"
                      step={1}
                      value={activeSignal.nMax}
                      onChange={(e) => updateSignal({ nMax: Number(e.target.value) })}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Parameter Sliders */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Sliders size={16} style={{ color: 'var(--pen-input)' }} aria-hidden="true" />
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameter Sliders</h2>
              </div>

              {activeSignal.params.length === 0 && (
                <p style={{ margin: 0, fontSize: '0.94rem', color: 'var(--ink-muted)' }}>
                  No parameters defined. Add a symbol (like <code className="mono">a</code> or <code className="mono">f</code>) below to scrub it live.
                </p>
              )}

              {activeSignal.params.map((p) => (
                <div key={p.name} className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <label htmlFor={`param-${p.name}`} style={{ fontSize: '0.92rem', minWidth: 0, overflowWrap: 'anywhere' }}>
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
                    id={`param-${p.name}`}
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

            {/* Transform & Combine */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Transform &amp; Combine</h2>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <label htmlFor="tf-amp" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                    Amp A
                  </label>
                  <input id="tf-amp" className="input mono tabular" value={tfAmp} onChange={(e) => setTfAmp(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tf-scale" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                    Scale a
                  </label>
                  <input id="tf-scale" className="input mono tabular" value={tfScale} onChange={(e) => setTfScale(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tf-shift" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.2rem' }}>
                    Shift t₀
                  </label>
                  <input id="tf-shift" className="input mono tabular" value={tfShift} onChange={(e) => setTfShift(e.target.value)} />
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.92rem', cursor: 'pointer', minHeight: '36px' }}>
                  <input
                    type="checkbox"
                    checked={tfReverse}
                    onChange={(e) => setTfReverse(e.target.checked)}
                  />
                  Time-reverse ({activeSignal.domain === 'ct' ? 'x(-t)' : 'x[-n]'})
                </label>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleApplyTransform}>
                  Apply Transform
                </button>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--border-hairline)', margin: '0.1rem 0' }} />

              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ width: 'auto', flexShrink: 0 }}
                  value={combineOp}
                  onChange={(e) => setCombineOp(e.target.value as CombineOp)}
                  aria-label="Combine operation"
                >
                  <option value="multiply">Multiply (·)</option>
                  <option value="add">Add (+)</option>
                </select>
                <input
                  className="input mono"
                  style={{ flex: '1 1 130px', minWidth: 0 }}
                  value={combineExpr}
                  onChange={(e) => setCombineExpr(e.target.value)}
                  placeholder="Second signal g(t)"
                  aria-label="Second signal expression"
                />
                <button type="button" className="btn btn-sm" onClick={handleCombine}>
                  Combine
                </button>
              </div>
            </section>
          </div>
        </div>

        {/* Plot & Teaching Column */}
        <div className="lab-plot-col">
          {audioNotice && (
            <div
              className="notebook-sheet ui-sans"
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.6rem',
                padding: '0.55rem 0.9rem',
                fontSize: '0.84rem',
                color: 'var(--ink-secondary)',
              }}
            >
              <span className="mono">{audioNotice}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  stopAudioPlayback();
                  setPlayingAudio(false);
                  setAudioNotice(null);
                }}
              >
                {playingAudio ? 'Stop' : 'Dismiss'}
              </button>
            </div>
          )}

          <SignalPlot
            evaluated={evaluated}
            complexMode={complexMode}
            onComplexModeChange={setComplexMode}
          />

          {/* Cross-module handoff bar */}
          <div
            className="notebook-sheet ui-sans"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.7rem',
              padding: '0.8rem 1rem',
            }}
          >
            <span style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Send size={15} style={{ color: 'var(--pen-output-text)', flexShrink: 0 }} aria-hidden="true" />
              Send this signal to another module:
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/signals', 'Signals')}>
                CT / DT Signals <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/lti', 'LTI Systems')}>
                LTI Systems <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/convolution', 'Convolution')}>
                Convolution <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/fourier-series', 'Fourier Series')}>
                Fourier Series <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/ctft', 'CTFT')}>
                Fourier (CTFT) <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/dtft', 'DTFT')}>
                DTFT <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/dft', 'DFT / FFT')}>
                DFT / FFT <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/sampling', 'Sampling')}>
                Sampling <ArrowRight size={13} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/lab/z-transform', 'Z-Transform')}>
                Z-Transform <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>

          <TeachingPanel metadata={activeSignal.metadata} />
        </div>
      </div>
    </div>
  );
}
