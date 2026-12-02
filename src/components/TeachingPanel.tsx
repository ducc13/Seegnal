import { useState } from 'react';
import { AlertTriangle, BookOpen, ChevronDown, ChevronUp, Lightbulb, Sparkles } from 'lucide-react';
import { SIGNAL_CONVENTIONS } from '../core/math/conventions';
import type { SignalMetadata } from '../core/signal/types';
import { EquationBlock } from './EquationBlock';

interface TeachingPanelProps {
  metadata?: SignalMetadata;
}

export function TeachingPanel({ metadata }: TeachingPanelProps) {
  const [showConventions, setShowConventions] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {metadata && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 600 }}>{metadata.title || 'Signal Guide'}</h3>
            {metadata.latex && <EquationBlock latex={metadata.latex} displayMode={false} />}
          </div>

          {metadata.whatsHappening && (
            <div style={{ fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>What&apos;s happening: </strong>
              {metadata.whatsHappening}
            </div>
          )}

          {metadata.why && (
            <div style={{ fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--accent)' }}>WHY: </strong>
              {metadata.why}
            </div>
          )}

          {metadata.whatToNotice && (
            <div
              style={{
                display: 'flex',
                gap: '0.5rem',
                padding: '0.6rem 0.75rem',
                borderRadius: 7,
                background: 'var(--accent-soft)',
                fontSize: '0.83rem',
                lineHeight: 1.5,
              }}
            >
              <Sparkles size={16} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>What to notice: </strong>
                {metadata.whatToNotice}
              </div>
            </div>
          )}

          {metadata.misconception && (
            <div
              style={{
                display: 'flex',
                gap: '0.5rem',
                padding: '0.6rem 0.75rem',
                borderRadius: 7,
                background: 'var(--warning-bg)',
                border: '1px solid var(--warning-border)',
                color: 'var(--warning-text)',
                fontSize: '0.83rem',
                lineHeight: 1.5,
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Common misconception: </strong>
                {metadata.misconception}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <button
          type="button"
          onClick={() => setShowConventions((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'none',
            border: 'none',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            padding: 0,
            fontSize: '0.9rem',
            fontWeight: 600,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <BookOpen size={16} style={{ color: 'var(--accent)' }} />
            Mathematical Conventions Used in seegnal
          </span>
          {showConventions ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showConventions && (
          <div
            style={{
              marginTop: '0.85rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '0.75rem',
            }}
          >
            {SIGNAL_CONVENTIONS.map((c) => (
              <div
                key={c.id}
                style={{
                  padding: '0.7rem',
                  borderRadius: 8,
                  background: 'var(--bg-surface-2)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                  <strong style={{ fontSize: '0.84rem' }}>{c.title}</strong>
                  <code style={{ fontSize: '0.76rem', color: 'var(--accent)' }}>{c.symbol}</code>
                </div>
                <EquationBlock latex={c.latex} displayMode />
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {c.description}
                </p>
              </div>
            ))}
          </div>
        )}

        {!showConventions && (
          <p style={{ margin: '0.4rem 0 0', fontSize: '0.79rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Lightbulb size={13} />
            Normalized sinc, Dirichlet u(0) = 0.5 in CT, Kronecker vs Dirac impulse conventions. Click to inspect.
          </p>
        )}
      </div>
    </div>
  );
}
