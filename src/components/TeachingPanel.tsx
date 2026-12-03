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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {metadata && (
        <section className="notebook-sheet" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.6rem',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>{metadata.title || 'Signal Guide'}</h2>
            {metadata.latex && <EquationBlock latex={metadata.latex} displayMode={false} />}
          </div>

          {metadata.whatsHappening && (
            <p style={{ margin: 0, fontSize: '1.02rem', lineHeight: 1.65, color: 'var(--ink-secondary)', maxWidth: '68ch' }}>
              <strong style={{ color: 'var(--ink)' }}>What&apos;s happening: </strong>
              {metadata.whatsHappening}
            </p>
          )}

          {metadata.why && (
            <p style={{ margin: 0, fontSize: '1.02rem', lineHeight: 1.65, color: 'var(--ink-secondary)', maxWidth: '68ch' }}>
              <strong style={{ color: 'var(--pen-input)' }}>WHY: </strong>
              {metadata.why}
            </p>
          )}

          {metadata.whatToNotice && (
            <div
              style={{
                display: 'flex',
                gap: '0.6rem',
                padding: '0.75rem 0.9rem',
                borderRadius: 'var(--r-sm)',
                background: 'var(--pen-highlight)',
                color: 'var(--ink)',
                fontSize: '0.98rem',
                lineHeight: 1.55,
              }}
            >
              <Sparkles size={18} style={{ color: 'var(--ink)', flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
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
                gap: '0.6rem',
                padding: '0.75rem 0.9rem',
                borderRadius: 'var(--r-sm)',
                background: 'var(--pen-output-wash)',
                color: 'var(--pen-output-text)',
                fontSize: '0.98rem',
                lineHeight: 1.55,
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
              <div>
                <strong>Common misconception: </strong>
                {metadata.misconception}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="notebook-sheet">
        <button
          type="button"
          onClick={() => setShowConventions((v) => !v)}
          aria-expanded={showConventions}
          style={{
            width: '100%',
            minHeight: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'none',
            border: 'none',
            color: 'var(--ink)',
            cursor: 'pointer',
            padding: 0,
            fontFamily: 'var(--font-serif)',
            fontSize: '1.05rem',
            fontWeight: 600,
            textAlign: 'left',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <BookOpen size={17} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
            Mathematical Conventions Used in Seegnal
          </span>
          {showConventions ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </button>

        {showConventions && (
          <div
            style={{
              marginTop: '1rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '0.85rem',
            }}
          >
            {SIGNAL_CONVENTIONS.map((c) => (
              <div
                key={c.id}
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--r-sm)',
                  background: 'var(--paper-inset)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.3rem' }}>
                  <strong style={{ fontSize: '0.96rem' }}>{c.title}</strong>
                  <code className="mono" style={{ fontSize: '0.84rem', color: 'var(--pen-input)' }}>
                    {c.symbol}
                  </code>
                </div>
                <EquationBlock latex={c.latex} displayMode />
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.92rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                  {c.description}
                </p>
              </div>
            ))}
          </div>
        )}

        {!showConventions && (
          <p
            style={{
              margin: '0.45rem 0 0',
              fontSize: '0.92rem',
              color: 'var(--ink-muted)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.45rem',
            }}
          >
            <Lightbulb size={15} style={{ flexShrink: 0, marginTop: '4px' }} aria-hidden="true" />
            <span>
              Normalized sinc, Dirichlet u(0) = 0.5 in CT vs u[0] = 1 in DT, and symbolic Dirac impulses. Expand to inspect.
            </span>
          </p>
        )}
      </section>
    </div>
  );
}
