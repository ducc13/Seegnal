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
  {
    path: '/lab/laplace',
    label: 'Laplace / s-Plane',
    active: false,
    summary: 'Place continuous-time poles and zeros on s = σ + jω, inspect ROC strips, and connect to CTFT.',
  },
  {
    path: '/lab/bode',
    label: 'Bode / Freq Resp.',
    active: false,
    summary: 'Plot log-frequency dB magnitude, unwrapped phase, straight-line asymptotes, and corners.',
  },
];
