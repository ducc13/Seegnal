import { HashRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { SignalProvider } from './context/SignalContext';
import { ThemeProvider } from './context/ThemeContext';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { PlaygroundPage } from './pages/PlaygroundPage';

export function App() {
  return (
    <ThemeProvider>
      <SignalProvider>
        <HashRouter>
          <Layout>
            <Routes>
              <Route path="/" element={<PlaygroundPage />} />
              <Route
                path="/signals"
                element={
                  <ComingSoonPage
                    title="CT & DT Signals"
                    description="Explore elementary signals, even/odd decomposition, energy vs. power, and time-scaling/shifting intuition."
                  />
                }
              />
              <Route
                path="/lti"
                element={
                  <ComingSoonPage
                    title="LTI Systems"
                    description="Test linearity, time-invariance, causality, and BIBO stability interactively with live counterexamples."
                  />
                }
              />
              <Route
                path="/convolution"
                element={
                  <ComingSoonPage
                    title="Convolution"
                    description="Step-by-step animated flip, shift, multiply, and integrate/sum to see why convolution works."
                  />
                }
              />
              <Route
                path="/fourier-series"
                element={
                  <ComingSoonPage
                    title="Fourier Series"
                    description="Build periodic waveforms harmonic-by-harmonic and watch Gibbs phenomenon appear."
                  />
                }
              />
              <Route
                path="/ctft"
                element={
                  <ComingSoonPage
                    title="Continuous-Time Fourier Transform (CTFT)"
                    description="Compare analytic CTFT pairs with finite-window numerical approximations and see time-frequency duality."
                  />
                }
              />
              <Route
                path="/dtft"
                element={
                  <ComingSoonPage
                    title="Discrete-Time Fourier Transform (DTFT)"
                    description="Inspect 2π-periodic continuous spectra of discrete sequences."
                  />
                }
              />
              <Route
                path="/dft"
                element={
                  <ComingSoonPage
                    title="DFT / FFT"
                    description="Understand why FFT output is not the CTFT: spectral leakage, zero-padding, and windowing."
                  />
                }
              />
              <Route
                path="/sampling"
                element={
                  <ComingSoonPage
                    title="Sampling & Aliasing"
                    description="Sample continuous signals above and below the Nyquist rate and see aliasing happen in real time."
                  />
                }
              />
              <Route
                path="/z-transform"
                element={
                  <ComingSoonPage
                    title="Z-Transform"
                    description="Move poles and zeros on the z-plane and immediately see the impulse response and frequency response."
                  />
                }
              />
              <Route path="*" element={<PlaygroundPage />} />
            </Routes>
          </Layout>
        </HashRouter>
      </SignalProvider>
    </ThemeProvider>
  );
}

export default App;
