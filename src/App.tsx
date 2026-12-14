import { type ComponentType, lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { SignalProvider } from './context/SignalContext';
import { ThemeProvider } from './context/ThemeContext';
import { HomePage } from './pages/HomePage';

function lazyNamed<TModule extends Record<string, unknown>, TKey extends keyof TModule>(
  loader: () => Promise<TModule>,
  exportName: TKey
) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as ComponentType };
  });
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

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </Layout>
        </HashRouter>
      </SignalProvider>
    </ThemeProvider>
  );
}

export default App;
