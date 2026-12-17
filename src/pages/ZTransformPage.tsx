import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Send, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { EquationBlock } from '../components/EquationBlock';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { ZTransformPlots } from '../components/ZTransformPlots';
import { useSignalContext } from '../context/SignalContext';
import type { SignalDefinition, SignalMetadata } from '../core/signal/types';
import { decodeZTransformFromQuery, encodeZTransformToQuery } from '../core/signal/urlCodec';
import {
  Z_PRESETS,
  createDefaultZTransformConfig,
  evaluateZTransform,
  polyCoeffsToZTransform,
  trySignalToZTransform,
  zTransformToSignalExpr,
  type PoleZeroEntry,
  type RocMode,
  type ZTransformConfig,
} from '../core/signal/ztransform';

const SPARKLINE_BY_ID: Record<string, string> = {
  'first-order-lpf': '0.75^n * u(n)',
  'resonant-bandpass': '0.88^n * cos(1.05*n) * u(n)',
  'notch-filter': 'delta(n) - 0.8*0.82^n*cos(pi/2*n)*u(n)',
  'causal-vs-anticausal': '1.15^n * u(n)',
  'two-sided-annulus': '0.55^n * u(n) + 1.6^n * u(-n-1)',
  'fir-moving-avg': '0.25*(u(n)-u(n-4))',
};

function toSparklineSignal(cfg: ZTransformConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'dt',
    expression: SPARKLINE_BY_ID[cfg.id] ?? '0.7^n * u(n)',
    tMin: -5,
    tMax: 5,
    numSamples: 32,
    nMin: -4,
    nMax: 16,
    params: [],
  };
}

function formatPolyLatex(coeffs: number[]): string {
  const parts: string[] = [];
  for (let k = 0; k < coeffs.length; k++) {
    const c = coeffs[k];
    if (Math.abs(c) < 1e-4) continue;
    const absC = Number(Math.abs(c).toFixed(3));
    const varPart = k === 0 ? '' : k === 1 ? 'z^{-1}' : `z^{-${k}}`;
    const coeffStr = varPart && Math.abs(absC - 1) < 1e-4 ? '' : String(absC);
    const term = `${coeffStr}${varPart}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(`${c < 0 ? ' - ' : ' + '}${term}`);
    }
  }
  return parts.length > 0 ? parts.join('') : '0';
}

export function ZTransformPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<ZTransformConfig>(() => createDefaultZTransformConfig());
  const [showDb, setShowDb] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [nMinStr, setNMinStr] = useState(() => String(Z_PRESETS[0].nMin));
  const [nMaxStr, setNMaxStr] = useState(() => String(Z_PRESETS[0].nMax));
  const [bCoeffStr, setBCoeffStr] = useState('1, 0.9');
  const [aCoeffStr, setACoeffStr] = useState('1, -0.75');
  const [coeffError, setCoeffError] = useState<string | null>(null);

  const syncDrafts = (next: ZTransformConfig) => {
    setNMinStr(String(next.nMin));
    setNMaxStr(String(next.nMax));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'Z-Transform') return;
    const decoded = decodeZTransformFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: ZTransformConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-zt',
        name: 'Shared Z-Transform',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    if (typeof decoded.showDb === 'boolean') setShowDb(decoded.showDb);
    setNotice('Loaded shared Z-Transform pole–zero setup from URL.');
  }, [location.search, handoffTarget]);

  // Receive signal forwarded from Signal Playground and fit exact 0th/1st/2nd-order rational H(z) when possible
  useEffect(() => {
    if (handoffTarget !== 'Z-Transform') return;
    const matched = trySignalToZTransform(activeSignal);
    if (matched) {
      setConfig(matched.config);
      syncDrafts(matched.config);
      setShowDb(false);
      const originLabel =
        activeSignal.domain === 'ct'
          ? `Sampled CT Playground signal ${activeSignal.expression} at t = n as x[n]`
          : `Mapped DT Playground signal x[n] = ${activeSignal.expression}`;
      setNotice(`${originLabel} → ${matched.summary}.`);
    } else {
      setNotice(
        `Playground expression (${activeSignal.expression}) does not follow a 0th/1st/2nd-order rational pole–zero sequence; kept the current H(z) model (try causal exponentials like exp(-a*t)*cos(2*pi*f*t)*u(t) or 0.8^n*u(n)).`
      );
    }
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateZTransform(config), [config]);

  // Keep B(z)/A(z) text inputs synchronized with live pole/zero drags and presets
  useEffect(() => {
    setBCoeffStr(result.numCoeffs.map((v) => Number(v.toFixed(3))).join(', '));
    setACoeffStr(result.denCoeffs.map((v) => Number(v.toFixed(3))).join(', '));
    setCoeffError(null);
  }, [result.numCoeffs, result.denCoeffs]);

  const handleApplyPolyCoeffs = () => {
    const parsed = polyCoeffsToZTransform({
      bRaw: bCoeffStr,
      aRaw: aCoeffStr,
      rocMode: config.rocMode,
      rocRingIndex: config.rocRingIndex,
      nMin: config.nMin,
      nMax: config.nMax,
    });
    if (parsed.error || !parsed.config) {
      setCoeffError(parsed.error ?? 'Could not parse polynomial coefficients.');
      return;
    }
    setCoeffError(null);
    setConfig(parsed.config);
    setNotice(
      `Applied rational B(z)/A(z): extracted ${parsed.config.zeros.length} zero group(s) and ${parsed.config.poles.length} pole group(s).`
    );
  };

  const updateConfig = (patch: Partial<ZTransformConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-zt', name: 'Custom System', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: ZTransformConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDrafts(next);
    setShowDb(preset.id === 'notch-filter');
    setNotice(null);
  };

  const handleAddRoot = (kind: 'pole' | 'zero', re = 0.5, im = 0) => {
    const entry: PoleZeroEntry = {
      id: `${kind === 'pole' ? 'p' : 'z'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      re: Number(re.toFixed(3)),
      im: Number(im.toFixed(3)),
      conjugatePair: Math.abs(im) > 0.02,
    };
    if (kind === 'pole') {
      updateConfig({ poles: [...config.poles, entry] }, true);
    } else {
      updateConfig({ zeros: [...config.zeros, entry] }, true);
    }
  };

  const updateRoot = (kind: 'pole' | 'zero', id: string, patch: Partial<PoleZeroEntry>) => {
    if (kind === 'pole') {
      updateConfig(
        { poles: config.poles.map((p) => (p.id === id ? { ...p, ...patch } : p)) },
        true
      );
    } else {
      updateConfig(
        { zeros: config.zeros.map((z) => (z.id === id ? { ...z, ...patch } : z)) },
        true
      );
    }
  };

  const removeRoot = (kind: 'pole' | 'zero', id: string) => {
    if (kind === 'pole') {
      updateConfig({ poles: config.poles.filter((p) => p.id !== id) }, true);
    } else {
      updateConfig({ zeros: config.zeros.filter((z) => z.id !== id) }, true);
    }
  };

  const handleCopyShareLink = async () => {
    const query = encodeZTransformToQuery(config, showDb);
    const url = `${window.location.origin}${window.location.pathname}#/lab/z-transform?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/z-transform?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    const { expression, isExact } = zTransformToSignalExpr(result);
    setActiveSignal({
      ...activeSignal,
      id: 'from-ztransform',
      name: isExact ? `h[n]: ${config.name}` : `h[n] (windowed): ${config.name}`,
      domain: 'dt',
      expression,
      nMin: config.nMin,
      nMax: config.nMax,
      params: [],
      metadata: undefined,
    });
    navigate('/lab');
  };

  const transferLatex = useMemo(() => {
    const numTex = formatPolyLatex(result.numCoeffs);
    const denTex = formatPolyLatex(result.denCoeffs);
    return denTex === '1'
      ? String.raw`H(z) = ${numTex}`
      : String.raw`H(z) = \frac{${numTex}}{${denTex}}`;
  }, [result.numCoeffs, result.denCoeffs]);

  const fallbackMeta: SignalMetadata = {
    title: 'Bilateral Z-Transform & Region of Convergence',
    latex: String.raw`H(z) = \sum_{n=-\infty}^{\infty} h[n]\,z^{-n}, \qquad \text{BIBO stable} \iff \{|z| = 1\} \subset \text{ROC}`,
    whatsHappening: `Evaluating ${result.expandedZeros.filter((z) => z.mag > 1e-6).length + result.originZeroCount} zeros (${result.originZeroCount} at z = 0) and ${result.expandedPoles.filter((p) => p.mag > 1e-6).length + result.originPoleCount} poles (${result.originPoleCount} at z = 0) with ROC ${result.rocLabel}. The system is currently ${result.isBiboStable ? 'BIBO stable' : 'unstable'}.`,
    why: 'Poles determine the outermost/innermost boundaries of the annular ROC. Only systems whose ROC encloses the unit circle |z| = 1 have a bounded impulse response and valid DTFT H(e^{jω̂}).',
    whatToNotice:
      'Compare switching ROC mode between Causal, Anti-Causal, and Two-Sided without moving a single pole—watch how the exact same algebra yields completely different time-domain responses!',
    misconception:
      'Knowing B(z)/A(z) without an ROC is incomplete: a pole outside |z| = 1 can still belong to a stable anti-causal or two-sided system.',
  };

  const renderRootList = (kind: 'pole' | 'zero', items: PoleZeroEntry[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {items.length === 0 && (
        <p className="ui-sans" style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
          No explicit {kind}s placed yet.
        </p>
      )}
      {items.map((item, idx) => {
        const mag = Math.hypot(item.re, item.im);
        return (
          <div
            key={item.id}
            style={{
              padding: '0.5rem 0.6rem',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--border-hairline)',
              background: 'var(--paper-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.35rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
              <span className="mono tabular" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                {kind === 'pole' ? `p${idx + 1}` : `z${idx + 1}`}{' '}
                <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>
                  (|r| = {mag.toFixed(2)})
                </span>
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <label className="ui-sans" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.78rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={item.conjugatePair}
                    onChange={(e) => updateRoot(kind, item.id, { conjugatePair: e.target.checked })}
                  />
                  ±j mirror
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ minHeight: '36px', minWidth: '36px', padding: '0.2rem 0.45rem', border: 'none', background: 'transparent' }}
                  onClick={() => removeRoot(kind, item.id)}
                  aria-label={`Remove ${kind} ${idx + 1}`}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.45rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.25rem' }}>
                <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>Re</span>
                <ScrubNumber
                  value={item.re}
                  min={-1.85}
                  max={1.85}
                  step={0.02}
                  accent={kind === 'pole' ? 'output' : 'input'}
                  label={`${kind} ${idx + 1} real part`}
                  onChange={(v) => updateRoot(kind, item.id, { re: v })}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.25rem' }}>
                <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>Im</span>
                <ScrubNumber
                  value={item.im}
                  min={-1.85}
                  max={1.85}
                  step={0.02}
                  accent={kind === 'pole' ? 'output' : 'input'}
                  label={`${kind} ${idx + 1} imaginary part`}
                  onChange={(v) => updateRoot(kind, item.id, { im: v })}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Z-Transform &amp; Pole–Zero Lab</h1>
        <span className="lab-subtitle">
          Drag poles and zeros directly on the z-plane, switch Regions of Convergence, and watch stability and response change live.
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
        ariaLabel="Z-Transform presets"
        actions={
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={handleSendToPlayground}>
              <Send size={14} aria-hidden="true" />
              Send h[n] to Playground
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
        {Z_PRESETS.map((preset) => {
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
            {/* System Transfer Function */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Transfer Function H(z)</h2>
                <span className="signal-prop-badge">{result.isFir ? 'All-Zero FIR' : 'Rational IIR'}</span>
              </div>
              <EquationBlock latex={transferLatex} />

              <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>System gain <code className="mono">k</code></span>
                <ScrubNumber
                  value={config.gain}
                  min={-10}
                  max={10}
                  step={0.05}
                  label="System gain k"
                  onChange={(v) => updateConfig({ gain: v }, false)}
                />
              </div>

              <div className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem', paddingTop: '0.35rem', borderTop: '1px solid var(--border-hairline)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Polynomial coefficients <code className="mono">B(z)/A(z)</code>
                  </span>
                  <button type="button" className="btn btn-sm" onClick={handleApplyPolyCoeffs}>
                    Apply B/A
                  </button>
                </div>
                <div>
                  <label htmlFor="zt-b-coeffs" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', display: 'block', marginBottom: '0.15rem' }}>
                    Numerator <code className="mono">b = [b₀, b₁, …]</code> (powers of <code className="mono">z⁻¹</code>)
                  </label>
                  <input
                    id="zt-b-coeffs"
                    type="text"
                    className="input mono"
                    value={bCoeffStr}
                    onChange={(e) => {
                      setBCoeffStr(e.target.value);
                      if (coeffError) setCoeffError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyPolyCoeffs();
                    }}
                    aria-invalid={Boolean(coeffError)}
                    placeholder="e.g. 1, 0, -1"
                  />
                </div>
                <div>
                  <label htmlFor="zt-a-coeffs" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', display: 'block', marginBottom: '0.15rem' }}>
                    Denominator <code className="mono">a = [a₀, a₁, …]</code>
                  </label>
                  <input
                    id="zt-a-coeffs"
                    type="text"
                    className="input mono"
                    value={aCoeffStr}
                    onChange={(e) => {
                      setACoeffStr(e.target.value);
                      if (coeffError) setCoeffError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyPolyCoeffs();
                    }}
                    aria-invalid={Boolean(coeffError)}
                    placeholder="e.g. 1, -1.2, 0.72"
                  />
                </div>
                {coeffError && (
                  <p role="alert" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--pen-output-text)' }}>
                    {coeffError}
                  </p>
                )}
              </div>
            </section>

            {/* Region of Convergence Selector */}
            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Region of Convergence (ROC)</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.4rem' }}>
                {(
                  [
                    { id: 'causal', label: 'Causal', hint: '|z| > r_max' },
                    { id: 'anticausal', label: 'Anti-Causal', hint: '|z| < r_min' },
                    { id: 'two-sided', label: 'Two-Sided', hint: 'Annular ring' },
                  ] as Array<{ id: RocMode; label: string; hint: string }>
                ).map((m) => {
                  const active = config.rocMode === m.id;
                  const disabled = m.id === 'two-sided' && result.availableRings.length === 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={active}
                      disabled={disabled}
                      style={{
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: '0.08rem',
                        padding: '0.42rem 0.5rem',
                        height: 'auto',
                        whiteSpace: 'normal',
                        textAlign: 'left',
                        background: active ? 'var(--pen-input-wash)' : undefined,
                        borderColor: active ? 'var(--pen-input)' : undefined,
                        color: active ? 'var(--pen-input)' : undefined,
                      }}
                      onClick={() => updateConfig({ rocMode: m.id }, false)}
                    >
                      <span style={{ fontWeight: 600, fontSize: '0.8rem' }}>{m.label}</span>
                      <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>{m.hint}</span>
                    </button>
                  );
                })}
              </div>

              {config.rocMode === 'two-sided' && result.availableRings.length > 1 && (
                <div className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>Select ring:</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    {result.availableRings.map((ring, rIdx) => (
                      <button
                        key={ring.label}
                        type="button"
                        className={`chip-pill mono${config.rocRingIndex === rIdx ? ' is-selected' : ''}`}
                        onClick={() => updateConfig({ rocRingIndex: rIdx }, false)}
                      >
                        {ring.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <label htmlFor="zt-nmin" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    h[n] start n min
                  </label>
                  <input
                    id="zt-nmin"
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
                  <label htmlFor="zt-nmax" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    h[n] end n max
                  </label>
                  <input
                    id="zt-nmax"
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
            </section>

            {/* Poles Section */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Poles (×)</h2>
                <button type="button" className="btn btn-sm" onClick={() => handleAddRoot('pole', 0.6, 0.35)}>
                  <Plus size={14} aria-hidden="true" />
                  Add Pole
                </button>
              </div>
              {renderRootList('pole', config.poles)}
            </section>

            {/* Zeros Section */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Zeros (○)</h2>
                <button type="button" className="btn btn-sm" onClick={() => handleAddRoot('zero', -0.8, 0)}>
                  <Plus size={14} aria-hidden="true" />
                  Add Zero
                </button>
              </div>
              {renderRootList('zero', config.zeros)}
            </section>
          </div>
        </div>

        {/* Right Column: Z-Plane + Frequency Response + Impulse Response */}
        <div className="lab-plot-col">
          <ZTransformPlots
            result={result}
            showDb={showDb}
            onShowDbChange={setShowDb}
            onUpdateConfig={updateConfig}
            onAddRoot={handleAddRoot}
          />

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
