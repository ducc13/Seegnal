import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Copy, Plus, Send, Sliders, Trash2 } from 'lucide-react';
import { SignalPlot } from '../components/SignalPlot';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_SAMPLES } from '../core/math/conventions';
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

  // Transform controls
  const [tfAmp, setTfAmp] = useState('1');
  const [tfScale, setTfScale] = useState('1');
  const [tfShift, setTfShift] = useState('0');
  const [tfReverse, setTfReverse] = useState(false);

  // Combine controls
  const [combineExpr, setCombineExpr] = useState('u(t)');
  const [combineOp, setCombineOp] = useState<CombineOp>('multiply');

  // Add custom parameter slider
  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  // Restore signal from URL hash query (?s=...) if present on load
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
    // Only decode on initial mount / search change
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
    setTfAmp('1');
    setTfScale('1');
    setTfShift('0');
    setTfReverse(false);
  };

  const handleCombine = () => {
    if (!combineExpr.trim()) return;
    const next = combineExpressions(activeSignal.expression, combineExpr, combineOp);
    updateSignal({ expression: next }, true);
  };

  const handleCopyShareLink = async () => {
    const query = encodeSignalToQuery(activeSignal);
    const url = `${window.location.origin}${window.location.pathname}#/?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/?${query}`;
    }
  };

  const handleSendTo = (path: string, label: string) => {
    sendToModule(label, activeSignal);
    navigate(path);
  };

  const chips = activeSignal.domain === 'ct' ? QUICK_CHIPS_CT : QUICK_CHIPS_DT;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Presets & Share Bar */}
      <div
        className="card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          padding: '0.75rem 1rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', marginRight: '0.25rem' }}>
            Presets:
          </span>
          {SIGNAL_PRESETS.map((preset) => {
            const isSelected = activeSignal.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className="btn btn-sm"
                style={{
                  background: isSelected ? 'var(--accent-soft)' : undefined,
                  borderColor: isSelected ? 'var(--accent)' : undefined,
                  color: isSelected ? 'var(--accent)' : undefined,
                }}
                onClick={() => setActiveSignal(structuredClone(preset))}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <button type="button" className="btn btn-sm" onClick={handleCopyShareLink}>
            {copiedLink ? <Check size={14} style={{ color: 'var(--success-text)' }} /> : <Copy size={14} />}
            {copiedLink ? 'Copied link!' : 'Share link'}
          </button>
        </div>
      </div>

      <div className="playground-grid">
        {/* Left Controls Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Expression & Domain */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 600 }}>Signal Expression</span>
              <div style={{ display: 'inline-flex', borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border-strong)' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    border: 'none',
                    borderRadius: 0,
                    background: activeSignal.domain === 'ct' ? 'var(--accent-soft)' : 'transparent',
                    color: activeSignal.domain === 'ct' ? 'var(--accent)' : 'var(--text-secondary)',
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
                    background: activeSignal.domain === 'dt' ? 'var(--accent-soft)' : 'transparent',
                    color: activeSignal.domain === 'dt' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                  onClick={() => handleDomainChange('dt')}
                >
                  DT: x[n]
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="signal-expr-input" style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.3rem' }}>
                {activeSignal.domain === 'ct' ? 'x(t) =' : 'x[n] ='}
              </label>
              <input
                id="signal-expr-input"
                className="input mono"
                value={activeSignal.expression}
                onChange={(e) => updateSignal({ expression: e.target.value }, true)}
                placeholder={activeSignal.domain === 'ct' ? 'e.g. exp(-t) * u(t)' : 'e.g. 0.8^n * u(n)'}
                spellCheck={false}
              />
            </div>

            {/* Quick syntax chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
              {chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="btn btn-sm mono"
                  style={{ fontSize: '0.73rem', padding: '0.2rem 0.45rem' }}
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

            {evaluated.error && (
              <div
                role="alert"
                style={{
                  padding: '0.6rem 0.75rem',
                  borderRadius: 7,
                  background: 'var(--error-bg)',
                  border: '1px solid var(--error-border)',
                  color: 'var(--error-text)',
                  fontSize: '0.82rem',
                  lineHeight: 1.45,
                }}
              >
                <div><strong>Parse error:</strong> {evaluated.error.message}</div>
                {evaluated.error.hint && <div style={{ marginTop: '0.25rem' }}>{evaluated.error.hint}</div>}
              </div>
            )}

            {evaluated.warnings.map((w, idx) => (
              <div
                key={idx}
                style={{
                  padding: '0.55rem 0.7rem',
                  borderRadius: 7,
                  background: 'var(--warning-bg)',
                  border: '1px solid var(--warning-border)',
                  color: 'var(--warning-text)',
                  fontSize: '0.8rem',
                  lineHeight: 1.4,
                }}
              >
                {w}
              </div>
            ))}
          </div>

          {/* Domain / Range Controls */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>
              {activeSignal.domain === 'ct' ? 'Time Range & Resolution' : 'Discrete Index Range'}
            </span>

            {activeSignal.domain === 'ct' ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="t-min" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>t min</label>
                  <input
                    id="t-min"
                    type="number"
                    className="input mono"
                    value={activeSignal.tMin}
                    onChange={(e) => updateSignal({ tMin: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label htmlFor="t-max" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>t max</label>
                  <input
                    id="t-max"
                    type="number"
                    className="input mono"
                    value={activeSignal.tMax}
                    onChange={(e) => updateSignal({ tMax: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label htmlFor="num-samples" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Points (≤{MAX_SAMPLES})
                  </label>
                  <input
                    id="num-samples"
                    type="number"
                    className="input mono"
                    min={10}
                    max={MAX_SAMPLES + 5000}
                    step={100}
                    value={activeSignal.numSamples}
                    onChange={(e) => updateSignal({ numSamples: Number(e.target.value) })}
                  />
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="n-min" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>n min</label>
                  <input
                    id="n-min"
                    type="number"
                    className="input mono"
                    step={1}
                    value={activeSignal.nMin}
                    onChange={(e) => updateSignal({ nMin: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label htmlFor="n-max" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>n max</label>
                  <input
                    id="n-max"
                    type="number"
                    className="input mono"
                    step={1}
                    value={activeSignal.nMax}
                    onChange={(e) => updateSignal({ nMax: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Parameter Sliders */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Sliders size={15} style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Parameter Sliders</span>
            </div>

            {activeSignal.params.length === 0 && (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                No parameters defined. Add a parameter (e.g. <code className="mono">a</code> or <code className="mono">f</code>) to control it with a slider.
              </p>
            )}

            {activeSignal.params.map((p) => (
              <div key={p.name} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
                  <span>
                    <strong className="mono">{p.name}</strong>
                    {p.label && p.label !== p.name ? ` — ${p.label}` : ''}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span className="mono" style={{ color: 'var(--accent)' }}>{p.value}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ padding: '0.15rem 0.3rem', border: 'none', background: 'transparent' }}
                      onClick={() => handleRemoveParam(p.name)}
                      aria-label={`Remove parameter ${p.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={p.value}
                  aria-label={p.label || p.name}
                  onChange={(e) => handleParamValueChange(p.name, Number(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--accent)' }}
                />
              </div>
            ))}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.7fr 0.7fr auto', gap: '0.4rem', marginTop: '0.2rem' }}>
              <input
                className="input mono"
                placeholder="name"
                value={newParamName}
                onChange={(e) => setNewParamName(e.target.value)}
                aria-label="New parameter name"
              />
              <input
                type="number"
                className="input mono"
                placeholder="min"
                value={newParamMin}
                onChange={(e) => setNewParamMin(e.target.value)}
                aria-label="New parameter min"
              />
              <input
                type="number"
                className="input mono"
                placeholder="max"
                value={newParamMax}
                onChange={(e) => setNewParamMax(e.target.value)}
                aria-label="New parameter max"
              />
              <button type="button" className="btn btn-sm" onClick={handleAddParam} title="Add parameter slider">
                <Plus size={14} />
              </button>
            </div>
          </div>

          {/* Transform & Combine */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Transform &amp; Combine</span>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.45rem' }}>
              <div>
                <label style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Amp A</label>
                <input className="input mono" value={tfAmp} onChange={(e) => setTfAmp(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Scale a</label>
                <input className="input mono" value={tfScale} onChange={(e) => setTfScale(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Shift t₀</label>
                <input className="input mono" value={tfShift} onChange={(e) => setTfShift(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', cursor: 'pointer' }}>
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

            <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '0.1rem 0' }} />

            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={combineOp}
                onChange={(e) => setCombineOp(e.target.value as CombineOp)}
                aria-label="Combine operation"
              >
                <option value="multiply">Multiply (·)</option>
                <option value="add">Add (+)</option>
              </select>
              <input
                className="input mono"
                value={combineExpr}
                onChange={(e) => setCombineExpr(e.target.value)}
                placeholder="Second signal g(t)"
                aria-label="Second signal expression"
              />
              <button type="button" className="btn btn-sm" onClick={handleCombine}>
                Combine
              </button>
            </div>
          </div>
        </div>

        {/* Right Plot & Teaching Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <SignalPlot
            evaluated={evaluated}
            complexMode={complexMode}
            onComplexModeChange={setComplexMode}
          />

          {/* Cross-module handoff bar */}
          <div
            className="card"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.6rem',
              padding: '0.7rem 1rem',
            }}
          >
            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Send size={14} style={{ color: 'var(--accent)' }} />
              Send this signal to another module:
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/convolution', 'Convolution')}>
                Convolution <ArrowRight size={13} />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/ctft', 'CTFT')}>
                Fourier (CTFT) <ArrowRight size={13} />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/dft', 'DFT / FFT')}>
                DFT / FFT <ArrowRight size={13} />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleSendTo('/sampling', 'Sampling')}>
                Sampling <ArrowRight size={13} />
              </button>
            </div>
          </div>

          <TeachingPanel metadata={activeSignal.metadata} />
        </div>
      </div>
    </div>
  );
}
