import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LtiPlots } from '../components/LtiPlots';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import { MAX_EXPR_LENGTH } from '../core/math/conventions';
import type { SignalDomain } from '../core/math/parser';
import {
  LTI_PRESETS,
  createDefaultLtiConfig,
  evaluateLtiSystem,
  type LtiPropertyTab,
  type LtiSystemConfig,
} from '../core/signal/lti';
import { bakeSignalParams } from '../core/signal/params';
import type { SignalDefinition, SignalMetadata } from '../core/signal/types';
import { decodeLtiFromQuery, encodeLtiToQuery } from '../core/signal/urlCodec';

const CT_CHIPS = [
  { label: 'x(t)', expr: 'x(t)' },
  { label: 'x(t − 1)', expr: 'x(t - 1)' },
  { label: 'x(2t)', expr: 'x(2 * t)' },
  { label: 't·x(t)', expr: 't * x(t)' },
  { label: 'x(t)²', expr: 'x(t)^2' },
  { label: '2x(t)+1', expr: '2 * x(t) + 1' },
  { label: 'acc(t)', expr: 'acc(t)' },
];

const DT_CHIPS = [
  { label: 'x[n]', expr: 'x[n]' },
  { label: '0.5(x[n]+x[n−1])', expr: '0.5 * (x[n] + x[n - 1])' },
  { label: 'acc(n)', expr: 'acc(n)' },
  { label: 'x[−n]', expr: 'x[-n]' },
  { label: 'n·x[n]', expr: 'n * x[n]' },
  { label: 'cos(x[n])', expr: 'cos(x[n])' },
];

const SPARKLINE_MAP: Record<string, string> = {
  'moving-avg': '0.5*(delta(n)+delta(n-1))',
  accumulator: 'u(n)',
  'time-scaler': 'rect(2*t)',
  squarer: 'cos(pi*t)^2',
  'affine-offset': '1 + 2*rect(t)',
  'time-amp': 't*rect(t/3)',
};

function toSparklineSignal(cfg: LtiSystemConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: cfg.domain,
    expression: SPARKLINE_MAP[cfg.id] ?? (cfg.domain === 'dt' ? 'u(n)' : 'rect(t)'),
    tMin: -3,
    tMax: 3,
    numSamples: 48,
    nMin: -4,
    nMax: 8,
    params: [],
  };
}

/** Replaces x(...) or x[...] calls with balanced delimiters into a canonical probe expression. */
function substituteInputCalls(rule: string, domain: SignalDomain, isLti: boolean): string | null {
  const trimmed = rule.trim();
  if (/\bacc\s*\(/.test(trimmed)) {
    return domain === 'dt' && trimmed === 'acc(n)' ? 'u(n)' : null;
  }

  let out = '';
  let i = 0;
  while (i < trimmed.length) {
    const isXStart =
      trimmed[i] === 'x' &&
      (i === 0 || !/[a-zA-Z0-9_]/.test(trimmed[i - 1]));
    if (isXStart) {
      let j = i + 1;
      while (j < trimmed.length && trimmed[j] === ' ') j++;
      const open = trimmed[j];
      const close = open === '(' ? ')' : open === '[' ? ']' : '';
      if (close) {
        let depth = 1;
        let k = j + 1;
        while (k < trimmed.length && depth > 0) {
          if (trimmed[k] === open) depth++;
          else if (trimmed[k] === close) depth--;
          k++;
        }
        if (depth === 0) {
          const arg = trimmed.slice(j + 1, k - 1).trim();
          const replacement =
            domain === 'ct'
              ? `rect(${arg})`
              : isLti
                ? `delta(${arg})`
                : `(u(${arg}) - u((${arg}) - 4))`;
          out += replacement;
          i = k;
          continue;
        }
      }
    }
    out += trimmed[i];
    i++;
  }
  return out.length > 0 && out.length <= MAX_EXPR_LENGTH ? out : null;
}

export function LtiPage() {
  const { activeSignal, setActiveSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<LtiSystemConfig>(() => createDefaultLtiConfig());
  const [activeTab, setActiveTab] = useState<LtiPropertyTab>('linearity');
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!location.search || handoffTarget === 'LTI Systems') return;
    const decoded = decodeLtiFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => ({
      ...prev,
      ...decoded.config,
      id: 'shared-lti',
      name: 'Shared System Rule',
      metadata: undefined,
    }));
    if (decoded.activeTab) setActiveTab(decoded.activeTab);
    setNotice('Loaded shared LTI system setup from URL.');
  }, [location.search, handoffTarget]);

  // Receive signal forwarded from Signal Playground as a time-gating / modulating weight g * x
  useEffect(() => {
    if (handoffTarget !== 'LTI Systems') return;
    const domain = activeSignal.domain;
    const baked = bakeSignalParams(activeSignal.expression, activeSignal.params);
    const modRule = domain === 'ct' ? `(${baked}) * x(t)` : `(${baked}) * x[n]`;
    if (modRule.length > MAX_EXPR_LENGTH) {
      setNotice(
        `Playground expression exceeds the ${MAX_EXPR_LENGTH}-character limit once wrapped as a modulating rule; kept the current system.`
      );
    } else {
      setConfig({
        id: 'from-playground',
        name: activeSignal.name || 'Modulated System',
        domain,
        rule: modRule,
        shiftAmount: domain === 'ct' ? 2 : 3,
        metadata: undefined,
      });
      setActiveTab('time-invariance');
      setNotice(
        `Built modulating system ${domain === 'ct' ? 'y(t)' : 'y[n]'} = ${modRule} from your Playground signal — inspect Time-Invariance, Linearity, and BIBO Stability.`
      );
    }
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateLtiSystem(config), [config]);

  const updateConfig = (patch: Partial<LtiSystemConfig>, clearMeta = true) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-lti', name: 'Custom System', metadata: undefined } : {}),
    }));
  };

  const handleDomainSwitch = (domain: SignalDomain) => {
    if (domain === config.domain) return;
    const nextRule =
      domain === 'ct'
        ? config.rule.replace(/x\s*\[([^\]]+)\]/g, 'x($1)').replace(/\bn\b/g, 't')
        : config.rule.replace(/\bt\b/g, 'n');
    updateConfig({ domain, rule: nextRule, shiftAmount: domain === 'ct' ? 2 : 3 }, true);
  };

  const handleSelectPreset = (preset: LtiSystemConfig) => {
    setConfig(structuredClone(preset));
    if (preset.id === 'accumulator' || preset.id === 'time-amp') setActiveTab('stability');
    else if (preset.id === 'time-scaler') setActiveTab('time-invariance');
    else setActiveTab('linearity');
    setNotice(null);
  };

  const handleCopyShareLink = async () => {
    const query = encodeLtiToQuery(config, activeTab);
    const url = `${window.location.origin}${window.location.pathname}#/lab/lti?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/lti?${query}`;
    }
  };

  const probeExpr = useMemo(
    () => substituteInputCalls(config.rule, config.domain, result.isLti),
    [config.rule, config.domain, result.isLti]
  );

  const handleSendToPlayground = () => {
    if (!probeExpr) return;
    setActiveSignal({
      ...activeSignal,
      id: 'from-lti',
      name: `System Output: ${config.rule}`,
      domain: config.domain,
      expression: probeExpr,
      tMin: -4,
      tMax: 4,
      nMin: -4,
      nMax: 12,
      params: [],
      metadata: undefined,
    });
    navigate('/lab');
  };

  const chips = config.domain === 'ct' ? CT_CHIPS : DT_CHIPS;
  const fallbackMeta: SignalMetadata = {
    title: 'Linearity, Time-Invariance, Causality, Memory & BIBO Stability',
    latex: String.raw`T\{\alpha x_1 + \beta x_2\} = \alpha T\{x_1\} + \beta T\{x_2\}, \qquad T\{x(\cdot - t_0)\} = y(\cdot - t_0)`,
    whatsHappening: `Testing ${config.domain === 'ct' ? 'y(t)' : 'y[n]'} = ${config.rule} against 5 empirical probe suites.`,
    why: 'A single counterexample disproves a system property (e.g. T{0} ≠ 0 immediately disproves Linearity; output reacting before a step arrives immediately disproves Causality).',
    whatToNotice:
      'Click each card in the 5-Property Scorecard to inspect the two probe signals directly in Fig. 1.',
    misconception:
      'Passing probes proves no counterexample was found on the tested inputs—whereas failing any single probe rigorously proves the property does NOT hold.',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">LTI Systems Lab</h1>
        <span className="lab-subtitle">
          Enter any continuous or discrete system rule and run numerical probe tests for linearity, time-invariance, causality, memory, and BIBO stability.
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
        ariaLabel="LTI system presets"
        actions={
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!probeExpr}
              onClick={handleSendToPlayground}
              title={
                probeExpr
                  ? 'Evaluate this rule on a canonical rect/impulse/step probe in Signal Playground'
                  : 'Accumulator acc() uses running memory without a general closed-form Playground expression'
              }
            >
              <Send size={14} aria-hidden="true" />
              {config.domain === 'dt' && result.isLti ? 'Send h[n] to Playground' : 'Probe in Playground'}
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
        {LTI_PRESETS.map((preset) => {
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 600 }}>System Equation</h2>
                <div
                  role="group"
                  aria-label="System domain"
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
                    onClick={() => handleDomainSwitch('ct')}
                  >
                    CT: y(t)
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
                    onClick={() => handleDomainSwitch('dt')}
                  >
                    DT: y[n]
                  </button>
                </div>
              </div>

              <div className="ui-sans">
                <label
                  htmlFor="lti-rule"
                  style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.25rem' }}
                >
                  Rule <code className="mono">{config.domain === 'ct' ? 'y(t) =' : 'y[n] ='}</code>
                </label>
                <input
                  id="lti-rule"
                  type="text"
                  maxLength={MAX_EXPR_LENGTH}
                  className="input mono"
                  value={config.rule}
                  onChange={(e) => updateConfig({ rule: e.target.value })}
                  placeholder={config.domain === 'ct' ? 'e.g. 2 * x(t - 1)' : 'e.g. 0.5 * (x[n] + x[n - 1])'}
                  aria-invalid={Boolean(result.error)}
                />

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.32rem', marginTop: '0.45rem' }}>
                  {chips.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      className="chip-pill mono"
                      onClick={() => updateConfig({ rule: c.expr })}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <p style={{ margin: '0.45rem 0 0', fontSize: '0.76rem', color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                  Syntax: call <code className="mono">{config.domain === 'ct' ? 'x(...)' : 'x[...]'}</code> on transformed coordinates (e.g.{' '}
                  <code className="mono">{config.domain === 'ct' ? 'x(2*t)' : 'x[n-1]'}</code>), or <code className="mono">acc(...)</code> for causal running integral/sum.
                </p>
              </div>
            </section>

            {/* Time-Invariance Shift Probe Control */}
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.06rem', fontWeight: 600 }}>Probe Controls</h2>
              </div>

              <div className="param-row">
                <div className="param-row-head">
                  <label htmlFor="lti-shift" className="ui-sans" style={{ fontSize: '0.9rem', fontWeight: 500 }}>
                    Time-shift probe <code className="mono">{config.domain === 'ct' ? 't₀' : 'n₀'}</code>
                  </label>
                  <ScrubNumber
                    value={config.shiftAmount}
                    min={-4}
                    max={4}
                    step={config.domain === 'ct' ? 0.5 : 1}
                    decimals={config.domain === 'ct' ? 1 : 0}
                    label="Time shift amount"
                    onChange={(v) => updateConfig({ shiftAmount: v }, false)}
                  />
                </div>
                <input
                  id="lti-shift"
                  type="range"
                  min={-4}
                  max={4}
                  step={config.domain === 'ct' ? 0.5 : 1}
                  value={config.shiftAmount}
                  onChange={(e) => updateConfig({ shiftAmount: Number(e.target.value) }, false)}
                />
              </div>
            </section>
          </div>
        </div>

        {/* Right Column */}
        <div className="lab-plot-col">
          <LtiPlots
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
