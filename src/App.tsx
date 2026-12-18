import { Component, type ComponentType, type ErrorInfo, type ReactNode, lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { SignalProvider } from './context/SignalContext';
import { ThemeProvider } from './context/ThemeContext';
import { HomePage } from './pages/HomePage';

const CHUNK_RELOAD_KEY = 'sinepad-chunk-reload-at';

function isChunkLoadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch/i.test(
    err.message
  );
}

function lazyNamed<TModule extends Record<string, unknown>, TKey extends keyof TModule>(
  loader: () => Promise<TModule>,
  exportName: TKey
) {
  return lazy(async () => {
    try {
      const mod = await loader();
      try {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // Ignore storage restrictions
      }
      return { default: mod[exportName] as ComponentType };
    } catch (err) {
      if (isChunkLoadError(err)) {
        try {
          const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
          if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
            sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
            window.location.reload();
            return new Promise<never>(() => {});
          }
        } catch {
          // Fall through to error boundary UI
        }
      }
      throw err;
    }
  });
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RouteErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to load this module.',
    };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled cleanly via fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="notebook-sheet ui-sans"
          role="alert"
          style={{
            padding: '1.5rem',
            maxWidth: '580px',
            margin: '1rem auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Couldn&apos;t load this module</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.95rem', lineHeight: 1.55 }}>
            If Sinepad was recently updated while this tab was open, reloading the page fetches the latest module files.
          </p>
          <code
            className="mono"
            style={{
              fontSize: '0.8rem',
              color: 'var(--ink-muted)',
              padding: '0.45rem 0.65rem',
              borderRadius: 'var(--r-sm)',
              background: 'var(--paper-inset)',
              overflowX: 'auto',
            }}
          >
            {this.state.message}
          </code>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
              Reload page
            </button>
            <a href="#/" className="btn btn-sm">
              Back to Home
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <RouteErrorBoundary resetKey={location.pathname}>{children}</RouteErrorBoundary>;
}

const PlaygroundPage = lazyNamed(() => import('./pages/PlaygroundPage'), 'PlaygroundPage');
const SignalsLabPage = lazyNamed(() => import('./pages/SignalsLabPage'), 'SignalsLabPage');
const LtiPage = lazyNamed(() => import('./pages/LtiPage'), 'LtiPage');
const ConvolutionPage = lazyNamed(() => import('./pages/ConvolutionPage'), 'ConvolutionPage');
const FourierSeriesPage = lazyNamed(() => import('./pages/FourierSeriesPage'), 'FourierSeriesPage');
const CtftPage = lazyNamed(() => import('./pages/CtftPage'), 'CtftPage');
const DtftPage = lazyNamed(() => import('./pages/DtftPage'), 'DtftPage');
const DftPage = lazyNamed(() => import('./pages/DftPage'), 'DftPage');
const SamplingPage = lazyNamed(() => import('./pages/SamplingPage'), 'SamplingPage');
const ZTransformPage = lazyNamed(() => import('./pages/ZTransformPage'), 'ZTransformPage');
const LaplacePage = lazyNamed(() => import('./pages/LaplacePage'), 'LaplacePage');
const BodePage = lazyNamed(() => import('./pages/BodePage'), 'BodePage');

function RouteFallback() {
  return (
    <div
      className="notebook-sheet ui-sans"
      role="status"
      aria-live="polite"
      style={{
        minHeight: '360px',
        display: 'grid',
        placeItems: 'center',
        padding: '32px',
        color: 'var(--ink-muted)',
        fontSize: '0.9375rem',
        letterSpacing: '0.01em',
      }}
    >
      Loading module…
    </div>
  );
}

function HomeOrSharedSignalRedirect() {
  const location = useLocation();
  // Preserve legacy shared-signal links like `#/?s=...` by routing straight to `#/lab?s=...`
  if (location.search && new URLSearchParams(location.search).has('s')) {
    return <Navigate to={`/lab${location.search}`} replace />;
  }
  return <HomePage />;
}

function LegacyLabRedirect({ target }: { target: string }) {
  const location = useLocation();
  return <Navigate to={`${target}${location.search}`} replace />;
}

export function App() {
  return (
    <ThemeProvider>
      <SignalProvider>
        <HashRouter>
          <Layout>
            <RoutedErrorBoundary>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<HomeOrSharedSignalRedirect />} />
                  <Route path="/lab" element={<PlaygroundPage />} />
                  <Route path="/playground" element={<LegacyLabRedirect target="/lab" />} />

                  <Route path="/lab/signals" element={<SignalsLabPage />} />
                  <Route path="/lab/lti" element={<LtiPage />} />
                  <Route path="/lab/convolution" element={<ConvolutionPage />} />
                  <Route path="/lab/fourier-series" element={<FourierSeriesPage />} />
                  <Route path="/lab/ctft" element={<CtftPage />} />
                  <Route path="/lab/dtft" element={<DtftPage />} />
                  <Route path="/lab/dft" element={<DftPage />} />
                  <Route path="/lab/sampling" element={<SamplingPage />} />
                  <Route path="/lab/z-transform" element={<ZTransformPage />} />
                  <Route path="/lab/laplace" element={<LaplacePage />} />
                  <Route path="/lab/bode" element={<BodePage />} />

                  {/* Legacy module route redirects */}
                  <Route path="/signals" element={<LegacyLabRedirect target="/lab/signals" />} />
                  <Route path="/lti" element={<LegacyLabRedirect target="/lab/lti" />} />
                  <Route path="/convolution" element={<LegacyLabRedirect target="/lab/convolution" />} />
                  <Route path="/fourier-series" element={<LegacyLabRedirect target="/lab/fourier-series" />} />
                  <Route path="/ctft" element={<LegacyLabRedirect target="/lab/ctft" />} />
                  <Route path="/dtft" element={<LegacyLabRedirect target="/lab/dtft" />} />
                  <Route path="/dft" element={<LegacyLabRedirect target="/lab/dft" />} />
                  <Route path="/sampling" element={<LegacyLabRedirect target="/lab/sampling" />} />
                  <Route path="/z-transform" element={<LegacyLabRedirect target="/lab/z-transform" />} />
                  <Route path="/laplace" element={<LegacyLabRedirect target="/lab/laplace" />} />
                  <Route path="/bode" element={<LegacyLabRedirect target="/lab/bode" />} />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </RoutedErrorBoundary>
          </Layout>
        </HashRouter>
      </SignalProvider>
    </ThemeProvider>
  );
}

export default App;
