import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { SignalProvider } from './context/SignalContext';
import { ThemeProvider } from './context/ThemeContext';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { HomePage } from './pages/HomePage';
import { PlaygroundPage } from './pages/PlaygroundPage';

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
            <Routes>
              <Route path="/" element={<HomeOrSharedSignalRedirect />} />
              <Route path="/lab" element={<PlaygroundPage />} />
              <Route path="/playground" element={<LegacyLabRedirect target="/lab" />} />

              <Route
                path="/lab/signals"
                element={
                  <ComingSoonPage
                    title="CT & DT Signals"
                    description="Explore elementary signals, even/odd decomposition, energy vs. power, and time-scaling/shifting intuition."
                  />
                }
              />
              <Route
                path="/lab/lti"
                element={
                  <ComingSoonPage
                    title="LTI Systems"
                    description="Test linearity, time-invariance, causality, and BIBO stability interactively with live counterexamples."
                  />
                }
              />
              <Route
                path="/lab/convolution"
                element={
                  <ComingSoonPage
                    title="Convolution"
                    description="Step-by-step animated flip, shift, multiply, and integrate/sum to see why convolution works."
                  />
                }
              />
              <Route
                path="/lab/fourier-series"
                element={
                  <ComingSoonPage
                    title="Fourier Series"
                    description="Build periodic waveforms harmonic-by-harmonic and watch Gibbs phenomenon appear."
                  />
                }
              />
              <Route
                path="/lab/ctft"
                element={
                  <ComingSoonPage
                    title="Continuous-Time Fourier Transform (CTFT)"
                    description="Compare analytic CTFT pairs with finite-window numerical approximations and see time-frequency duality."
                  />
                }
              />
              <Route
                path="/lab/dtft"
                element={
                  <ComingSoonPage
                    title="Discrete-Time Fourier Transform (DTFT)"
                    description="Inspect 2π-periodic continuous spectra of discrete sequences."
                  />
                }
              />
              <Route
                path="/lab/dft"
                element={
                  <ComingSoonPage
                    title="DFT / FFT"
                    description="Understand why FFT output is not the CTFT: spectral leakage, zero-padding, and windowing."
                  />
                }
              />
              <Route
                path="/lab/sampling"
                element={
                  <ComingSoonPage
                    title="Sampling & Aliasing"
                    description="Sample continuous signals above and below the Nyquist rate and see aliasing happen in real time."
                  />
                }
              />
              <Route
                path="/lab/z-transform"
                element={
                  <ComingSoonPage
                    title="Z-Transform"
                    description="Move poles and zeros on the z-plane and immediately see the impulse response and frequency response."
                  />
                }
              />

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
          </Layout>
        </HashRouter>
      </SignalProvider>
    </ThemeProvider>
  );
}

export default App;
