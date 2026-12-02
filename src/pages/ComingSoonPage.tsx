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
    <div className="card" style={{ maxWidth: 720, margin: '2rem auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <Construction size={22} style={{ color: 'var(--accent)' }} />
        <h1 style={{ margin: 0, fontSize: '1.35rem' }}>{title}</h1>
        <span
          style={{
            fontSize: '0.75rem',
            padding: '0.15rem 0.55rem',
            borderRadius: 999,
            background: 'var(--accent-soft)',
            color: 'var(--accent)',
            fontWeight: 600,
          }}
        >
          Coming Soon
        </span>
      </div>

      <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{description}</p>

      {handoffTarget && (
        <div
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 8,
            background: 'var(--bg-surface-2)',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: 'var(--accent)', fontWeight: 600, marginBottom: '0.3rem' }}>
            Signal received from Playground
          </div>
          <div className="mono" style={{ fontSize: '0.88rem' }}>
            {activeSignal.domain === 'ct' ? 'x(t)' : 'x[n]'} = {activeSignal.expression}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            When the {title} module launches, this shared SignalModel will load directly into it.
          </div>
        </div>
      )}

      <div>
        <Link to="/" className="btn btn-primary btn-sm">
          <ArrowLeft size={14} />
          Back to Signal Playground
        </Link>
      </div>
    </div>
  );
}
