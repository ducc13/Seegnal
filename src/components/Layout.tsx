import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Moon, Sun, Waves } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export const SYLLABUS_MODULES = [
  { path: '/', label: 'Signal Playground', active: true },
  { path: '/signals', label: 'CT / DT Signals', active: false },
  { path: '/lti', label: 'LTI Systems', active: false },
  { path: '/convolution', label: 'Convolution', active: false },
  { path: '/fourier-series', label: 'Fourier Series', active: false },
  { path: '/ctft', label: 'CTFT', active: false },
  { path: '/dtft', label: 'DTFT', active: false },
  { path: '/dft', label: 'DFT / FFT', active: false },
  { path: '/sampling', label: 'Sampling', active: false },
  { path: '/z-transform', label: 'Z-Transform', active: false },
];

export function Layout({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="seegnal home">
          <Waves size={22} style={{ color: 'var(--accent)', alignSelf: 'center' }} />
          <span className="brand-name">
            see<span>gnal</span>
          </span>
          <span className="brand-tagline">See your signals.</span>
        </NavLink>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <nav className="nav-strip" aria-label="Syllabus modules">
        {SYLLABUS_MODULES.map((mod) => (
          <NavLink
            key={mod.path}
            to={mod.path}
            end={mod.path === '/'}
            className={({ isActive }) => `nav-pill${isActive ? ' active' : ''}`}
          >
            <span>{mod.label}</span>
            {!mod.active && <span className="soon-dot">soon</span>}
          </NavLink>
        ))}
      </nav>

      <main className="main-content">{children}</main>

      <footer
        style={{
          padding: '0.9rem 1.25rem',
          borderTop: '1px solid var(--border-subtle)',
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <span>seegnal — open-source Signals &amp; Systems intuition lab (MIT License)</span>
        <span>100% client-side · no accounts · no eval()</span>
      </footer>
    </div>
  );
}
