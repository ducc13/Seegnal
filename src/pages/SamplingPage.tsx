import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Send, Square, Trash2, Volume2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MarginNote } from '../components/MarginNote';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { SamplingPlots } from '../components/SamplingPlots';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import {
  computeRecommendedTimeScale,
  estimateDominantHz,
  playSynthesizedAudio,
  stopAudioPlayback,
} from '../core/audio/synthPlayback';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../core/math/conventions';
import {
  SAMPLING_PRESETS,
  createDefaultSamplingConfig,
  evaluateSampling,
  type ReconstructionKind,
  type SamplingConfig,
} from '../core/signal/sampling';
import type { SignalDefinition, SignalMetadata } from '../core/signal/types';
import { decodeSamplingFromQuery, encodeSamplingToQuery } from '../core/signal/urlCodec';

const CT_QUICK_CHIPS = [
  { label: 'cos(2π·f0·t)', expr: 'cos(2*pi*f0*t)' },
  { label: 'sin(2π·f0·t)', expr: 'sin(2*pi*f0*t)' },
  { label: '2·f0·sinc(2·f0·t)', expr: 'sinc(2*t)' },
  { label: 'Two-tone', expr: 'cos(2*pi*1*t) + 0.7*cos(2*pi*4*t)' },
  { label: 'Gaussian', expr: 'exp(-3*t^2)' },
  { label: 'rect(t)', expr: 'rect(t)' },
];

const RECON_OPTIONS: Array<{ id: ReconstructionKind; label: string; hint: string }> = [
  { id: 'sinc', label: 'Ideal Sinc', hint: 'Whittaker–Shannon' },
  { id: 'zoh', label: 'Zero-Order', hint: 'Hold (DAC)' },
  { id: 'foh', label: 'Linear', hint: 'FOH chords' },
];

function toSparklineSignal(cfg: SamplingConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'ct',
    expression: cfg.expression,
    tMin: cfg.tMin,
    tMax: cfg.tMax,
    numSamples: 64,
    nMin: -5,
    nMax: 5,
    params: cfg.params,
  };
}

export function SamplingPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [config, setConfig] = useState<SamplingConfig>(() => createDefaultSamplingConfig());
  const [showOriginal, setShowOriginal] = useState(true);
  const [showReconstructed, setShowReconstructed] = useState(true);
  const [showReplicas, setShowReplicas] = useState(true);
  const [showStems, setShowStems] = useState(true);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [playingTrack, setPlayingTrack] = useState<'original' | 'reconstructed' | null>(null);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);

  useEffect(() => () => stopAudioPlayback(), []);

  const [tMinStr, setTMinStr] = useState(() => String(SAMPLING_PRESETS[0].tMin));
  const [tMaxStr, setTMaxStr] = useState(() => String(SAMPLING_PRESETS[0].tMax));
  const [fViewStr, setFViewStr] = useState(() => String(SAMPLING_PRESETS[0].fViewMax));

  const [newParamName, setNewParamName] = useState('');
  const [newParamMin, setNewParamMin] = useState('-5');
  const [newParamMax, setNewParamMax] = useState('5');

  const syncDrafts = (next: SamplingConfig) => {
    setTMinStr(String(next.tMin));
    setTMaxStr(String(next.tMax));
    setFViewStr(String(next.fViewMax));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'Sampling') return;
    const decoded = decodeSamplingFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: SamplingConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-sampling',
        name: 'Shared Sampling Setup',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    if (typeof decoded.showOriginal === 'boolean') setShowOriginal(decoded.showOriginal);
    if (typeof decoded.showReconstructed === 'boolean') setShowReconstructed(decoded.showReconstructed);
    if (typeof decoded.showReplicas === 'boolean') setShowReplicas(decoded.showReplicas);
    setHandoffNotice('Loaded shared Sampling & Aliasing setup from URL.');
  }, [location.search, handoffTarget]);

  useEffect(() => {
    if (handoffTarget !== 'Sampling') return;
    const wasDt = activeSignal.domain === 'dt';
    const adaptedExpr = wasDt
      ? activeSignal.expression.replace(/\bn\b/g, 't')
      : activeSignal.expression;
    const fParam = activeSignal.params.find((p) => /^(f|fc|f0|w0)$/i.test(p.name));
    const suggestedFs = fParam
      ? Math.max(2, Math.min(50000, Number((Math.abs(fParam.value) * 3).toFixed(1))))
      : 6;
    const tMin = wasDt ? -1 : activeSignal.tMin;
    const tMax = wasDt ? 1 : activeSignal.tMax;
    const fViewMax = Math.max(10, Math.ceil(suggestedFs * 1.8));

    const next: SamplingConfig = {
      id: 'from-playground',
      name: activeSignal.name || 'From Signal Playground',
      expression: adaptedExpr,
      sampleRate: suggestedFs,
      tMin,
      tMax: tMax > tMin ? tMax : tMin + 2,
      fViewMax,
      reconstruction: 'sinc',
      params: structuredClone(activeSignal.params),
      metadata: undefined,
    };
    setConfig(next);
    syncDrafts(next);
    setHandoffNotice(
      wasDt
        ? `Sampling requires a continuous-time x(t); adapted discrete Playground signal x[n] → x(t) = ${adaptedExpr}.`
        : `Loaded x(t) = ${adaptedExpr} from Signal Playground.`
    );
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateSampling(config), [config]);

  const updateConfig = (patch: Partial<SamplingConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-sampling', name: 'Custom Signal', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: SamplingConfig) => {
    const cloned = structuredClone(preset);
    setConfig(cloned);
    syncDrafts(cloned);
    setHandoffNotice(null);
  };

  const handleParamValueChange = (name: string, val: number) => {
    if (!Number.isFinite(val)) return;
    setConfig((prev) => ({
      ...prev,
      params: prev.params.map((p) => (p.name === name ? { ...p, value: val } : p)),
    }));
  };

  const handleAddParam = () => {
    const trimmed = newParamName.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) return;
    if (['t', 'n', 'e', 'i', 'j', 'pi', 'fs'].includes(trimmed)) return;
    if (config.params.some((p) => p.name === trimmed)) return;
    const min = Number(newParamMin);
    const max = Number(newParamMax);
    const safeMin = Number.isFinite(min) ? min : -5;
    const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 10;
    const mid = Number(((safeMin + safeMax) / 2).toFixed(2));
    updateConfig(
      {
        params: [
          ...config.params,
          { name: trimmed, value: mid, min: safeMin, max: safeMax, step: 0.1 },
        ],
      },
      false
    );
    setNewParamName('');
  };

  const handleRemoveParam = (name: string) => {
    updateConfig({ params: config.params.filter((p) => p.name !== name) }, false);
  };

  const handleCopyShareLink = async () => {
    const query = encodeSamplingToQuery(config, showOriginal, showReconstructed, showReplicas);
    const url = `${window.location.origin}${window.location.pathname}#/lab/sampling?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/sampling?${query}`;
    }
  };

  const handleSendToPlayground = () => {
    setActiveSignal({
      ...activeSignal,
      id: 'from-sampling',
      name: `Sampling: ${config.expression}`,
      domain: 'ct',
      expression: config.expression,
      tMin: config.tMin,
      tMax: config.tMax,
      params: structuredClone(config.params),
      metadata: undefined,
    });
    navigate('/lab');
  };

  const sharedAudioScale = useMemo(() => {
    const estHz = estimateDominantHz(result.tValues, result.xRe, 'ct');
    return computeRecommendedTimeScale(estHz, config.sampleRate);
  }, [result.tValues, result.xRe, config.sampleRate]);

  const handleToggleSamplingAudio = async (track: 'original' | 'reconstructed') => {
    if (playingTrack === track) {
      stopAudioPlayback();
      setPlayingTrack(null);
      setAudioStatus(null);
      return;
    }
    const samples = track === 'original' ? result.xRe : result.xHatRe;
    const res = await playSynthesizedAudio(
      {
        xValues: result.tValues,
        samples,
        domain: 'ct',
        forcedTimeScale: sharedAudioScale,
      },
      () => {
        setPlayingTrack(null);
        setAudioStatus(null);
      }
    );
    if (res.started) {
      setPlayingTrack(track);
      const scaleDesc = res.timeScale === 1 ? '1× real-time' : `${res.timeScale}× time-scaled`;
      setAudioStatus(
        `${track === 'original' ? 'Original x(t)' : 'Reconstructed x̂(t)'} · ${scaleDesc}`
      );
    } else {
      setPlayingTrack(null);
      setAudioStatus(res.error ?? 'Unable to play audio.');
    }
  };

  const fsSliderMax = Math.max(24, Math.ceil(config.sampleRate * 1.5));
  const tsVal = 1 / config.sampleRate;
  const tsDisplay = tsVal < 0.01 ? `${(tsVal * 1000).toFixed(3)} ms` : `${tsVal.toFixed(3)} s`;

  const fallbackMeta: SignalMetadata = {
    title: 'Nyquist–Shannon Sampling & Aliasing',
    latex: String.raw`X_s(f) = f_s \sum_{k=-\infty}^{\infty} X(f - k f_s), \qquad \hat{x}(t) = \sum_{n} x(nT_s)\,\mathrm{sinc}\!\left(\frac{t - nT_s}{T_s}\right)`,
  whatsHappening: `Sampling x(t) = ${config.expression} every T_s = ${tsDisplay} (fs = ${config.sampleRate} Hz, Nyquist limit ±${result.nyquistLimitHz} Hz).`,
    why: 'Uniform impulse sampling replicates X(f) every fs Hz. When fs exceeds twice the highest signal frequency (2·f_max), spectral copies stay disjoint and an ideal [-fs/2, fs/2] lowpass filter reconstructs x(t) identically.',
    whatToNotice:
      'Watch the spectral replicas move closer as you lower fs. The instant a copy crosses the dashed ±fs/2 Nyquist boundary, high frequencies fold into baseband as a lower-frequency alias.',
    misconception:
      'Zero-Order Hold (ZOH) staircase outputs and Linear (FOH) chords can still differ visibly from x(t) even when fs > 2·f_max—interpolation error is not aliasing.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Sampling &amp; Aliasing</h1>
        <span className="lab-subtitle">
          Sample continuous signals above and below the Nyquist rate, compare DAC holds, and watch spectral replicas fold.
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
        ariaLabel="Sampling and aliasing presets"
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
        {SAMPLING_PRESETS.map((preset) => {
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
            {/* Expression Section */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>Continuous Signal x(t)</h2>
                <span className="mono tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  ≤ {MAX_EXPR_LENGTH} chars · ≤ {MAX_SAMPLES.toLocaleString()} pts
                </span>
              </div>

              <div className="ui-sans">
                <label
                  htmlFor="sampling-expr"
                  style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.25rem' }}
                >
                  Formula <code className="mono">x(t) =</code>
                </label>
                <input
                  id="sampling-expr"
                  type="text"
                  maxLength={MAX_EXPR_LENGTH}
                  className="input mono"
                  value={config.expression}
                  onChange={(e) => updateConfig({ expression: e.target.value })}
                  placeholder="e.g. cos(2*pi*f0*t)"
                  aria-invalid={Boolean(result.error)}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.45rem' }}>
                  {CT_QUICK_CHIPS.map((chip) => (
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
                  Conventions: normalized <code className="mono">sinc(t) = sin(πt)/(πt)</code>,{' '}
                  <code className="mono">rect(t)</code> on <code className="mono">[−0.5, 0.5]</code>
                  {', '}
                  <code className="mono">u(0) = 0.5</code>.
                </p>
              </div>
            </section>

            {/* Sampling Rate & Reconstruction Controls */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Sampler &amp; DAC Filter</h2>
                <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--pen-output-text)', fontWeight: 600 }}>
                  f_s/2 = ±{result.nyquistLimitHz} Hz
                </span>
              </div>

              <div className="param-row">
                <div className="param-row-head">
                  <label htmlFor="sampling-fs-range" className="ui-sans" style={{ fontSize: '0.9rem', fontWeight: 500 }}>
                    Sample rate <code className="mono">f_s</code> (Hz)
                  </label>
                  <ScrubNumber
                    value={config.sampleRate}
                    min={0.5}
                    max={50000}
                    step={config.sampleRate >= 200 ? 1 : 0.1}
                    suffix=" Hz"
                    accent="output"
                    label="Sample rate f_s in Hz"
                    onChange={(v) => updateConfig({ sampleRate: Math.max(0.5, Number(v.toFixed(2))) }, false)}
                  />
                </div>
                <input
                  id="sampling-fs-range"
                  type="range"
                  min={0.5}
                  max={fsSliderMax}
                  step={fsSliderMax >= 200 ? 1 : 0.1}
                  value={Math.min(fsSliderMax, config.sampleRate)}
                  onChange={(e) => updateConfig({ sampleRate: Number(e.target.value) }, false)}
                />
                <div className="ui-sans" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  <span>T_s = {tsDisplay}</span>
                  <span>
                    {result.estimatedBandwidthHz !== null
                      ? `2·f_max = ${Number((2 * result.estimatedBandwidthHz).toFixed(2))} Hz`
                      : 'Compare against ±fs/2'}
                  </span>
                </div>
              </div>

              <div className="ui-sans">
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', marginBottom: '0.3rem' }}>
                  Reconstruction kernel <span className="mono">x̂(t)</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.4rem' }}>
                  {RECON_OPTIONS.map((opt) => {
                    const active = config.reconstruction === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className="btn btn-sm"
                        aria-pressed={active}
                        style={{
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: '0.08rem',
                          padding: '0.42rem 0.55rem',
                          height: 'auto',
                          whiteSpace: 'normal',
                          textAlign: 'left',
                          background: active ? 'var(--pen-output-wash)' : undefined,
                          borderColor: active ? 'var(--pen-output)' : undefined,
                          color: active ? 'var(--pen-output-text)' : undefined,
                        }}
                        onClick={() => updateConfig({ reconstruction: opt.id }, false)}
                      >
                        <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>{opt.label}</span>
                        <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <label htmlFor="smp-tmin" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    t min (s)
                  </label>
                  <input
                    id="smp-tmin"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={tMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v < config.tMax) {
                        updateConfig({ tMin: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="smp-tmax" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    t max (s)
                  </label>
                  <input
                    id="smp-tmax"
                    type="number"
                    step="any"
                    className="input mono tabular"
                    value={tMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v > config.tMin) {
                        updateConfig({ tMax: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="smp-fview" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    f view (±Hz)
                  </label>
                  <input
                    id="smp-fview"
                    type="number"
                    min={1}
                    max={50000}
                    step="any"
                    className="input mono tabular"
                    value={fViewStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFViewStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 1 && v <= 100000) {
                        updateConfig({ fViewMax: v }, false);
                      }
                    }}
                  />
                </div>
              </div>
            </section>

            {/* Signal Parameter Sliders */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Parameters</h2>
                <span className="ui-sans" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  Drag slider or scrub number
                </span>
              </div>

              {config.params.length === 0 && (
                <p className="ui-sans" style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  No custom parameters yet. Use e.g. <code className="mono">f0</code> in your formula and add a slider below.
                </p>
              )}

              {config.params.map((p) => (
                <div key={p.name} className="param-row">
                  <div className="param-row-head">
                    <label htmlFor={`smp-param-${p.name}`} className="ui-sans" style={{ fontSize: '0.88rem', fontWeight: 500 }}>
                      <code className="mono">{p.name}</code>
                      {p.label ? <span style={{ color: 'var(--ink-muted)' }}> — {p.label}</span> : null}
                    </label>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <ScrubNumber
                        value={p.value}
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        label={`Parameter ${p.name}`}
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
                    id={`smp-param-${p.name}`}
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

              <MarginNote text="drag fs below 2·f0 and watch the orange replica fold back!" direction="up-left" />
            </section>
          </div>
        </div>

        {/* Right Column: Hero Plots & Teaching */}
        <div className="lab-plot-col">
          <SamplingPlots
            result={result}
            showOriginal={showOriginal}
            onShowOriginalChange={setShowOriginal}
            showReconstructed={showReconstructed}
            onShowReconstructedChange={setShowReconstructed}
            showReplicas={showReplicas}
            onShowReplicasChange={setShowReplicas}
            showStems={showStems}
            onShowStemsChange={setShowStems}
          />

          <div
            className="notebook-sheet ui-sans"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.7rem',
              padding: '0.75rem 1rem',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.12rem' }}>
              <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--ink)' }}>
                Hear aliasing A/B comparison
              </span>
              <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                {audioStatus ??
                  (sharedAudioScale === 1
                    ? 'Plays at 1× real-time sample speed'
                    : `Plays both signals at locked ${sharedAudioScale}× speed so f / fs pitch ratios stay exact`)}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={playingTrack === 'original'}
                disabled={Boolean(result.error) || result.xRe.length < 2}
                onClick={() => handleToggleSamplingAudio('original')}
              >
                {playingTrack === 'original' ? (
                  <Square size={13} aria-hidden="true" />
                ) : (
                  <Volume2 size={14} aria-hidden="true" />
                )}
                {playingTrack === 'original' ? 'Stop original' : 'Hear original x(t)'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                aria-pressed={playingTrack === 'reconstructed'}
                disabled={Boolean(result.error) || result.xHatRe.length < 2}
                onClick={() => handleToggleSamplingAudio('reconstructed')}
              >
                {playingTrack === 'reconstructed' ? (
                  <Square size={13} aria-hidden="true" />
                ) : (
                  <Volume2 size={14} aria-hidden="true" />
                )}
                {playingTrack === 'reconstructed' ? 'Stop reconstructed' : 'Hear reconstructed x̂(t)'}
              </button>
            </div>
          </div>

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
