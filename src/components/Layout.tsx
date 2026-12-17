import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Layers, Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useHorizontalScroll } from '../hooks/useHorizontalScroll';

export const GITHUB_REPO_URL = 'https://github.com/ducc13/sinepad';
export const LICENSE_URL = 'https://github.com/ducc13/sinepad/blob/main/LICENSE';

export interface SyllabusModule {
  path: string;
  label: string;
  active: boolean;
  summary: string;
}

export const SYLLABUS_MODULES: SyllabusModule[] = [
  {
    path: '/lab',
    label: 'Signal Playground',
    active: true,
    summary: 'Type any CT or DT expression, scrub parameters, transform, combine, and export.',
  },
  {
    path: '/lab/signals',
    label: 'CT / DT Signals',
    active: true,
    summary: 'Elementary signals, even/odd decomposition, energy vs. power, and time transformations.',
  },
  {
    path: '/lab/lti',
    label: 'LTI Systems',
    active: true,
    summary: 'Test linearity, time-invariance, causality, and BIBO stability interactively.',
  },
  {
    path: '/lab/convolution',
    label: 'Convolution',
    active: true,
    summary: 'Step-by-step animated flip, shift, multiply, and integrate/sum.',
  },
  {
    path: '/lab/fourier-series',
    label: 'Fourier Series',
    active: true,
    summary: 'Synthesize periodic signals harmonic by harmonic and inspect Gibbs phenomenon.',
  },
  {
    path: '/lab/ctft',
    label: 'CTFT',
    active: true,
    summary: 'Compare analytic Fourier transform pairs with finite-window approximations.',
  },
  {
    path: '/lab/dtft',
    label: 'DTFT',
    active: true,
    summary: 'Explore 2π-periodic continuous frequency spectra of discrete sequences.',
  },
  {
    path: '/lab/dft',
    label: 'DFT / FFT',
    active: true,
    summary: 'See why FFT output is not the CTFT: spectral leakage, zero-padding, and windows.',
  },
  {
    path: '/lab/sampling',
    label: 'Sampling',
    active: true,
    summary: 'Sample continuous signals above and below Nyquist and observe aliasing live.',
  },
  {
    path: '/lab/z-transform',
    label: 'Z-Transform',
    active: true,
    summary: 'Drag poles and zeros on the z-plane and watch stability and response change.',
  },
];

function HandDrawnSineMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <g
        stroke="var(--pen-input)"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="4.5" y="6.5" width="19" height="18" rx="2.6" />
        <line x1="9.5" y1="3.5" x2="9.5" y2="8" />
        <line x1="14" y1="3.5" x2="14" y2="8" />
        <line x1="18.5" y1="3.5" x2="18.5" y2="8" />
        <path d="M7.5 15.8 C9.8 10.6, 12 10.6, 14 15.8 C16 21, 18.2 21, 20.5 15.8" />
      </g>
    </svg>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const isLabRoute = location.pathname.startsWith('/lab');
  const [modulesOpen, setModulesOpen] = useState(false);
  const [alignMenuLeft, setAlignMenuLeft] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const {
    scrollRef: tabsRef,
    canLeft: tabsCanLeft,
    canRight: tabsCanRight,
    syncScrollEdges: syncTabEdges,
    scrollByStep: scrollTabsByStep,
  } = useHorizontalScroll(location.pathname);

  const activeModules = SYLLABUS_MODULES.filter((m) => m.active);
  const upcomingModules = SYLLABUS_MODULES.filter((m) => !m.active);
  const currentModule = SYLLABUS_MODULES.find((m) =>
    m.path === '/lab' ? location.pathname === '/lab' : location.pathname.startsWith(m.path)
  );

  // Close Modules menu on route change and keep the active pill scrolled cleanly into view
  useEffect(() => {
    setModulesOpen(false);
    const container = tabsRef.current;
    if (!container) return;
    const activePill = container.querySelector<HTMLElement>('.nav-pill.active');
    if (activePill) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      activePill.scrollIntoView({
        block: 'nearest',
        inline: 'center',
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
    const timer = window.setTimeout(syncTabEdges, 220);
    return () => window.clearTimeout(timer);
  }, [location.pathname, tabsRef, syncTabEdges]);

  useEffect(() => {
    if (!modulesOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModulesOpen(false);
    };
    const handleClick = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setModulesOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleClick);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleClick);
    };
  }, [modulesOpen]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="topbar">
        <div className={`topbar-inner${isLabRoute ? ' lab-wide' : ''}`}>
          <NavLink to="/" className="brand" aria-label="Sinepad home">
            <HandDrawnSineMark />
            <span className="brand-name">Sinepad</span>
          </NavLink>

          <nav className="top-nav-links" aria-label="Primary navigation">
            <NavLink to="/" end className={({ isActive }) => `top-nav-link${isActive ? ' active' : ''}`}>
              Home
            </NavLink>
            <NavLink to="/lab" className={() => `top-nav-link${isLabRoute ? ' active' : ''}`}>
              Lab
            </NavLink>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="top-nav-link">
              <span>GitHub</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              style={{ marginLeft: '0.2rem' }}
            >
              {theme === 'light' ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
              <span className="theme-label">{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          </nav>
        </div>
      </header>

      {isLabRoute && (
        <nav className="lab-subbar" aria-label="Lab modules">
          <div className="lab-subbar-inner">
            <div
              className={`lab-tabs-shell${tabsCanLeft ? ' can-left' : ''}${tabsCanRight ? ' can-right' : ''}`}
            >
              {tabsCanLeft && (
                <button
                  type="button"
                  className="preset-chevron preset-chevron-left"
                  onClick={() => scrollTabsByStep(-1)}
                  aria-label="Scroll lab modules left"
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
              )}

              <div
                ref={tabsRef}
                className="lab-live-tabs"
                onScroll={syncTabEdges}
              >
                {activeModules.map((mod) => (
                  <NavLink
                    key={mod.path}
                    to={mod.path}
                    end={mod.path === '/lab'}
                    className={({ isActive }) => `nav-pill${isActive ? ' active' : ''}`}
                  >
                    <span>{mod.label}</span>
                  </NavLink>
                ))}
              </div>

              {tabsCanRight && (
                <button
                  type="button"
                  className="preset-chevron preset-chevron-right"
                  onClick={() => scrollTabsByStep(1)}
                  aria-label="Scroll lab modules right"
                >
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="modules-menu-wrap" ref={menuWrapRef}>
              <button
                type="button"
                className={`btn btn-sm modules-menu-trigger${modulesOpen ? ' is-open' : ''}`}
                aria-expanded={modulesOpen}
                aria-haspopup="menu"
                onClick={() =>
                  setModulesOpen((o) => {
                    const next = !o;
                    if (next && menuWrapRef.current) {
                      const rect = menuWrapRef.current.getBoundingClientRect();
                      const popoverWidth = Math.min(300, window.innerWidth - 32);
                      setAlignMenuLeft(rect.right < popoverWidth + 16);
                    }
                    return next;
                  })
                }
              >
                <Layers size={14} aria-hidden="true" />
                <span>
                  Modules
                  {currentModule && !currentModule.active ? `: ${currentModule.label}` : ''}
                </span>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  style={{
                    transform: modulesOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 160ms var(--ease-out)',
                  }}
                />
              </button>

              {modulesOpen && (
                <div
                  className={`modules-popover${alignMenuLeft ? ' align-left' : ''}`}
                  role="menu"
                  aria-label="All lab modules"
                >
                  <div className="modules-popover-group-label">Interactive now</div>
                  {activeModules.map((mod) => (
                    <NavLink
                      key={mod.path}
                      to={mod.path}
                      end={mod.path === '/lab'}
                      role="menuitem"
                      className={({ isActive }) => `modules-popover-item${isActive ? ' active' : ''}`}
                    >
                      <span>{mod.label}</span>
                      <span className="modules-live-dot">Live</span>
                    </NavLink>
                  ))}

                  {upcomingModules.length > 0 && (
                    <>
                      <div className="modules-popover-divider" />
                      <div className="modules-popover-group-label">Upcoming syllabus modules</div>
                      {upcomingModules.map((mod) => (
                        <NavLink
                          key={mod.path}
                          to={mod.path}
                          role="menuitem"
                          className={({ isActive }) => `modules-popover-item${isActive ? ' active' : ''}`}
                        >
                          <span>{mod.label}</span>
                          <span className="soon-badge">coming soon</span>
                        </NavLink>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </nav>
      )}

      <main id="main-content" className={isLabRoute ? 'lab-main' : undefined}>
        {children}
      </main>

      <footer className="site-footer">
        <div className={`site-footer-inner${isLabRoute ? ' lab-wide' : ''}`}>
          <span>
            <strong>Sinepad</strong>: See your signals. · 100% client-side, no accounts, no <code className="mono">eval()</code>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="text-link">
              GitHub Repository
            </a>
            <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-link">
              MIT License
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
