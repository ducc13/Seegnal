import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  AudioWaveform,
  BarChart3,
  BookOpen,
  Compass,
  Cpu,
  GitBranch,
  Layers,
  Radio,
  Sliders,
  Terminal,
} from 'lucide-react';
import { EquationBlock } from '../components/EquationBlock';
import { HarmonicSynthDemo } from '../components/HarmonicSynthDemo';
import { SYLLABUS_MODULES } from '../components/Layout';
import { MarginNote } from '../components/MarginNote';

const MODULE_ICONS: Record<string, typeof Activity> = {
  '/lab/signals': Activity,
  '/lab/lti': GitBranch,
  '/lab/convolution': Layers,
  '/lab/fourier-series': AudioWaveform,
  '/lab/ctft': Radio,
  '/lab/dtft': BarChart3,
  '/lab/dft': BarChart3,
  '/lab/sampling': Activity,
  '/lab/z-transform': Cpu,
};

export function HomePage() {
  return (
    <>
      {/* Hero */}
      <section className="hero-section" aria-labelledby="hero-heading">
        <div className="wrap hero-grid">
          <div className="hero-col">
            <h1 id="hero-heading" className="hero-wordmark">
              Seegnal
            </h1>
            <p className="hero-tagline">See your signals!</p>
            <p className="hero-copy">
              An open-source Signals &amp; Systems lab notebook built for students who want to understand the math
              instead of memorizing it. Type any function, scrub parameters live, and see what happens—and why.
            </p>
            <div className="hero-actions">
              <Link to="/lab" className="btn btn-primary">
                Open the lab
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <a href="#modules" className="text-link">
                Explore syllabus modules
              </a>
            </div>
          </div>

          <div className="hero-col">
            <HarmonicSynthDemo />
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="home-section" aria-labelledby="how-heading">
        <div className="wrap">
          <h2 id="how-heading" className="section-heading">
            How Seegnal works
          </h2>
          <p className="section-lead">
            No accounts, no backend, and no locked-down worksheets. Every signal you type runs in a safe client-side
            math engine.
          </p>

          <div className="steps-ledger">
            <article className="step-entry">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Terminal size={18} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Type a function</h3>
              </div>
              <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                Enter continuous <code className="mono">x(t)</code> or discrete <code className="mono">x[n]</code>{' '}
                using built-ins like <code className="mono">u(t)</code>, <code className="mono">rect(t)</code>,
                normalized <code className="mono">sinc(t)</code>, <code className="mono">delta(t)</code>, and piecewise
                expressions.
              </p>
            </article>

            <article className="step-entry">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sliders size={18} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Tweak &amp; transform live</h3>
              </div>
              <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                Drag custom parameter sliders, shift or time-reverse signals, combine expressions, switch between
                Real/Imag and Magnitude/Phase, and share exact URL links.
              </p>
            </article>

            <article className="step-entry">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BookOpen size={18} style={{ color: 'var(--pen-output-text)', flexShrink: 0 }} aria-hidden="true" />
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Learn why</h3>
              </div>
              <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                Every plot sits beside explicit mathematical conventions, common-misconception alerts, and clear
                explanations of what changed and why.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Modules overview */}
      <section id="modules" className="home-section" aria-labelledby="modules-heading">
        <div className="wrap">
          <h2 id="modules-heading" className="section-heading">
            Signals &amp; Systems modules
          </h2>
          <p className="section-lead">
            Built around a typical university Signals &amp; Systems sequence. Signals you build in the Playground carry
            forward into each module as it ships.
          </p>

          <div className="syllabus-ledger">
            {SYLLABUS_MODULES.filter((m) => m.active).map((mod, idx) => (
              <Link key={mod.path} to={mod.path} className="syllabus-live">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: '0.3rem' }}>
                    <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--pen-input)', fontWeight: 600 }}>
                      § {String(idx).padStart(2, '0')}
                    </span>
                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>{mod.label}</h3>
                    <span
                      className="soon-badge"
                      style={{
                        background: 'var(--pen-highlight)',
                        color: 'var(--ink)',
                        borderColor: 'var(--pen-highlight-border)',
                      }}
                    >
                      Live now
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.98rem', color: 'var(--ink-secondary)' }}>{mod.summary}</p>
                </div>
                <span
                  className="ui-sans"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.95rem',
                    fontWeight: 600,
                    color: 'var(--pen-input)',
                  }}
                >
                  {mod.path === '/lab' ? 'Open Playground' : `Open ${mod.label}`}
                  <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Link>
            ))}

            <div className="syllabus-grid">
              {SYLLABUS_MODULES.filter((m) => !m.active).map((mod, idx) => {
                const Icon = MODULE_ICONS[mod.path] || Activity;
                const activeCount = SYLLABUS_MODULES.filter((m) => m.active).length;
                return (
                  <Link key={mod.path} to={mod.path} className="syllabus-row">
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          marginBottom: '0.45rem',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                          <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                            § {String(idx + activeCount).padStart(2, '0')}
                          </span>
                          <Icon size={16} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
                          <h3 style={{ margin: 0, fontSize: '1.04rem', fontWeight: 600 }}>{mod.label}</h3>
                        </span>
                        <span className="soon-badge">Coming soon</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.94rem', color: 'var(--ink-secondary)' }}>{mod.summary}</p>
                    </div>

                    <span
                      className="ui-sans"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        fontSize: '0.86rem',
                        fontWeight: 500,
                        color: 'var(--ink-muted)',
                      }}
                    >
                      Preview module
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Why this exists */}
      <section className="home-section" aria-labelledby="why-heading" style={{ borderBottom: 'none' }}>
        <div className="wrap why-grid">
          <div style={{ maxWidth: '65ch' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.85rem' }}>
              <Compass size={22} style={{ color: 'var(--pen-input)', flexShrink: 0 }} aria-hidden="true" />
              <h2 id="why-heading" className="section-heading" style={{ marginBottom: 0 }}>
                Why Seegnal exists
              </h2>
            </div>
            <p style={{ fontSize: '1.08rem', lineHeight: 1.75, color: 'var(--ink-secondary)', margin: '0 0 1rem' }}>
              Seegnal started because Signals &amp; Systems often feels like pushing symbols through integrals until an
              exam ends—even though the underlying ideas are visual and geometric.
            </p>
            <p style={{ fontSize: '1.08rem', lineHeight: 1.75, color: 'var(--ink-secondary)', margin: '0 0 1.5rem' }}>
              Made by a student who struggled with the subject, Seegnal is designed like a calm lab notebook: honest
              about mathematical conventions (such as normalized <code className="mono">sinc</code>, continuous{' '}
              <code className="mono">u(0) = 0.5</code>, and why an FFT is not the CTFT), respectful of discontinuities and
              Dirac impulses, and free for anyone to run or fork.
            </p>
            <Link to="/lab" className="btn btn-primary">
              Open the lab
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <aside className="notebook-sheet" aria-label="Built-in mathematical rules">
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.08rem', fontWeight: 600 }}>
                Built-in mathematical rules
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.96rem', color: 'var(--ink-secondary)' }}>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--ink)' }}>
                    Normalized sinc <span className="highlighter-mark mono" style={{ fontSize: '0.84rem' }}>sinc(0) = 1</span>
                  </div>
                  <EquationBlock latex={String.raw`\operatorname{sinc}(t) = \frac{\sin(\pi t)}{\pi t}`} displayMode={false} />
                </div>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--ink)' }}>CT vs. DT unit step</div>
                  <EquationBlock latex={String.raw`u(0) = 0.5 \text{ (CT)} \quad\text{vs.}\quad u[0] = 1 \text{ (DT)}`} displayMode={false} />
                </div>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--ink)' }}>Symbolic Dirac impulses</div>
                  <span>Continuous δ(t) renders as vermilion impulse arrows instead of fake narrow triangles.</span>
                </div>
              </div>
            </aside>
            <MarginNote text="remember: normalized sinc crosses zero at nonzero integers!" direction="up-left" />
          </div>
        </div>
      </section>
    </>
  );
}
