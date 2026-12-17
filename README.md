# Sinepad

> **See your signals.**

An open-source, 100% client-side interactive **Signals & Systems** learning lab built to help students build intuition—not just memorize formulas. Type your own continuous-time or discrete-time signal, scrub parameters live, and see what happens and **why**.

- **Live site:** https://ducc13.github.io/sinepad/
- **License:** MIT

## Interactive Modules

All 10 syllabus modules share a unified `SignalDefinition` / `EvaluatedSignal` model, expression engine, KaTeX notation, and shareable URL links (`?s=...`):

| § | Module | Route | Focus |
| --- | --- | --- | --- |
| 00 | **Signal Playground** | `#/lab` | Type custom `x(t)` or `x[n]` expressions, scrub parameters, transform, combine, and export PNG/URLs |
| 01 | **CT / DT Signals** | `#/lab/signals` | Elementary signals, even/odd decomposition, energy vs. power, and time transformations |
| 02 | **LTI Systems** | `#/lab/lti` | Interactive checks for linearity, time-invariance, causality, and BIBO stability |
| 03 | **Convolution** | `#/lab/convolution` | Step-by-step animated flip, shift, multiply, and integrate/sum |
| 04 | **Fourier Series** | `#/lab/fourier-series` | Synthesize periodic signals harmonic by harmonic and inspect Gibbs phenomenon |
| 05 | **CTFT** | `#/lab/ctft` | Compare analytic Fourier transform pairs against finite-window numerical approximations |
| 06 | **DTFT** | `#/lab/dtft` | Continuous $2\pi$-periodic spectra $X(e^{j\hat{\omega}})$, truncation ripples, and DFT sampling |
| 07 | **DFT / FFT** | `#/lab/dft` | Finite-length spectra, spectral leakage, zero-padding, and windowing |
| 08 | **Sampling** | `#/lab/sampling` | Sample continuous signals above and below Nyquist and inspect aliasing live |
| 09 | **Z-Transform** | `#/lab/z-transform` | Interactive poles/zeros on the $z$-plane, ROC, stability, and system response |

## Architecture & Conventions

- **Safe client-side math engine (`src/core/math/`):** Restricted `mathjs` sandbox (no `eval()`, no `new Function()`), AST allowlist validation, compile-once evaluation per edit, and explicit `500`-char / `16,384`-sample bounds.
- **Built-in mathematical rules:** Normalized `sinc(t) = sin(πt)/(πt)` (`sinc(0) = 1`), CT `u(0) = 0.5` vs. DT `u[0] = 1`, unit-width `rect(t)` on `[-0.5, 0.5]` with `rect(±0.5) = 0.5`, symbolic Dirac `δ(t)` impulse arrows, discontinuity-aware `null` gaps, and explicit separation of CTFT, DTFT, and DFT.
- **Graph-paper lab notebook UI:** Neutral light graph paper default + graphite dark mode toggle, interactive crosshair & Plotly zoom/export modebar, route-level `React.lazy` code-splitting, and lazy-loaded Plotly (`plotly.js-dist-min`).

## Local Development

```powershell
npm install
npm run dev       # Start Vite dev server
npm test          # Run Vitest unit tests once
npm run build     # Type-check (tsc -b) and build production bundle to dist/
npm run preview   # Preview production build locally
```
