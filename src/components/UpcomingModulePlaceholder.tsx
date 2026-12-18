import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import type { SignalMetadata } from '../core/signal/types';
import { EquationBlock } from './EquationBlock';
import { TeachingPanel } from './TeachingPanel';

export interface RelatedModuleLink {
  label: string;
  to: string;
}

export interface UpcomingModulePlaceholderProps {
  title: string;
  subtitle: string;
  latex: string;
  plannedFeatures: string[];
  conventions: string[];
  metadata: SignalMetadata;
  relatedModules: RelatedModuleLink[];
}

/**
 * Shared notebook-style placeholder shell for upcoming syllabus modules that are honestly marked "coming soon".
 */
export function UpcomingModulePlaceholder({
  title,
  subtitle,
  latex,
  plannedFeatures,
  conventions,
  metadata,
  relatedModules,
}: UpcomingModulePlaceholderProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <h1 className="lab-title">{title}</h1>
          <span
            className="soon-badge"
            style={{
              background: 'var(--pen-highlight)',
              color: 'var(--ink)',
              borderColor: 'var(--pen-highlight-border)',
            }}
          >
            coming soon
          </span>
        </div>
        <span className="lab-subtitle">{subtitle}</span>
      </div>

      <section
        className="notebook-sheet"
        aria-label={`${title} planned overview`}
        style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.55rem',
            padding: '0.65rem 0.9rem',
            borderRadius: 'var(--r-sm)',
            background: 'var(--paper-inset)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-secondary)',
            fontSize: '0.94rem',
          }}
        >
          <Compass size={17} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
          <span>
            Interactive solver and plotting controls for this module are currently in development (coming soon).
          </span>
        </div>

        <div
          style={{
            padding: '0.75rem 1rem',
            borderRadius: 'var(--r-sm)',
            border: '1px solid var(--border-hairline)',
            background: 'var(--paper)',
          }}
        >
          <EquationBlock latex={latex} displayMode />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
            gap: '1.1rem',
          }}
        >
          <div>
            <h2 style={{ margin: '0 0 0.45rem', fontSize: '1.05rem', fontWeight: 600 }}>
              Planned interactive capabilities
            </h2>
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                color: 'var(--ink-secondary)',
                fontSize: '0.96rem',
                lineHeight: 1.55,
              }}
            >
              {plannedFeatures.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <div>
            <h2 style={{ margin: '0 0 0.45rem', fontSize: '1.05rem', fontWeight: 600 }}>
              Conventions to be enforced
            </h2>
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                color: 'var(--ink-secondary)',
                fontSize: '0.96rem',
                lineHeight: 1.55,
              }}
            >
              {conventions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', paddingTop: '0.25rem' }}>
          <Link to="/lab" className="btn btn-primary btn-sm">
            <ArrowLeft size={15} aria-hidden="true" />
            Back to Signal Playground
          </Link>
          {relatedModules.map((mod) => (
            <Link key={mod.to} to={mod.to} className="btn btn-sm">
              <span>{mod.label}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <TeachingPanel metadata={metadata} />
    </div>
  );
}
