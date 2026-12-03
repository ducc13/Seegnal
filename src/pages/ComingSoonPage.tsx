import { Link } from 'react-router-dom';
import { ArrowLeft, Construction } from 'lucide-react';
import { useSignalContext } from '../context/SignalContext';

interface ComingSoonPageProps {
  title: string;
  description: string;
}

export function ComingSoonPage({ title, description }: ComingSoonPageProps) {
  const { activeSignal, handoffTarget } = useSignalContext();

  return (
    <div className="notebook-sheet" style={{ maxWidth: 720, margin: '2rem auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <Construction size={22} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
        <h1 style={{ margin: 0, fontSize: '1.45rem' }}>{title}</h1>
        <span
          className="soon-badge"
          style={{
            background: 'var(--pen-highlight)',
            color: 'var(--ink)',
            borderColor: 'var(--pen-highlight-border)',
          }}
        >
          Coming soon
        </span>
      </div>

      <p style={{ margin: 0, color: 'var(--ink-secondary)', lineHeight: 1.65 }}>{description}</p>

      {handoffTarget && (
        <div
          style={{
            padding: '0.9rem 1rem',
            borderRadius: 'var(--r-sm)',
            background: 'var(--paper-inset)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="ui-sans" style={{ fontSize: '0.88rem', color: 'var(--pen-input)', fontWeight: 600, marginBottom: '0.3rem' }}>
            Signal received from Playground
          </div>
          <div className="mono" style={{ fontSize: '0.94rem', overflowWrap: 'anywhere' }}>
            {activeSignal.domain === 'ct' ? 'x(t)' : 'x[n]'} = {activeSignal.expression}
          </div>
          <div style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', marginTop: '0.3rem' }}>
            When the {title} module launches, this shared SignalModel will load directly into it.
          </div>
        </div>
      )}

      <div>
        <Link to="/lab" className="btn btn-primary btn-sm">
          <ArrowLeft size={14} aria-hidden="true" />
          Back to Signal Playground
        </Link>
      </div>
    </div>
  );
}
