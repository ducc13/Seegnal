# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Engineering students studying university Signals & Systems (typically struggling with the gap between abstract equations and visual intuition), using Sinepad mostly on phones (390px) and laptops (1024px–1440px).

## Product Purpose

Make Signals & Systems (CT/DT signals, LTI systems, convolution, Fourier series, CTFT, DTFT, DFT/FFT, sampling, and Z-transform) intuitive by letting students type their own mathematical functions, adjust parameters live with sliders, and understand what happens and why.

## Positioning

A 100% client-side, open-source interactive signal lab built by a student—no accounts, no backend, no forced presets—combining AST-validated Math.js expression evaluation, explicit mathematical conventions, symbolic Dirac impulses, discontinuity-aware plots, and plain-language "What's happening" / "WHY" explanations.

## Operating Context

Static web application deployed on GitHub Pages (`https://ducc13.github.io/sinepad/`) using `HashRouter` (`#/` homepage and `#/lab/*` interactive modules), supporting shareable URL-encoded signals (`?s=...`), light and dark themes, and mobile + desktop study sessions.

## Capabilities and Constraints

- React 19 + TypeScript + Vite (`base: '/sinepad/'`), restricted `mathjs` sandbox (no `eval()` / `new Function()`), `katex`, lazy-loaded `plotly.js-dist-min`, `vitest`.
- Single shared `SignalDefinition` / `EvaluatedSignal` data model consumed and emitted by every module.
- Expression length cap (`500` chars) and sample count cap (`16,384` points) explained clearly in the UI.
- Strict mathematical rules per `AGENTS.md`: normalized `sinc(t)`, CT `u(0) = 0.5` vs DT `u[0] = 1`, symbolic Dirac `δ(t)` arrows, `null` line breaks at jump discontinuities, stem plots for DT, line plots for CT.
- Any future unfinished syllabus modules must be labeled honestly as "coming soon".

## Brand Commitments

- Brand name: **Sinepad** with tagline **"See your signals."**.
- Author voice: calm, precise, curious—written like a lab instrument built by a fellow student, never corporate hype.
- Honesty rule: no fake testimonials, fake user counts, fake metrics, or stock photographs. Real live plots serve as all product visuals.
- License: MIT.

## Evidence on Hand

- All 10 syllabus modules live (`Signal Playground`, `CT / DT Signals`, `LTI Systems`, `Convolution`, `Fourier Series`, `CTFT`, `DTFT`, `DFT / FFT`, `Sampling`, and `Z-Transform`) sharing unified expression parsing, URL sharing, cross-module handoffs, Light/Dark graph-paper theming, KaTeX notation, Web Audio waveform/aliasing synthesis, and interactive Plotly/SVG visualizations.
- Passing Vitest unit tests (`src/test/`) across 13 suites (79 tests) verifying analytic math, parsing, signal decomposition, convolution identities, Fourier transforms/series, sampling/aliasing, LTI probes, Z-Transform ROCs & polynomial root solving, theme storage migration, and audio synthesis.

## Product Principles

1. Correctness before decoration: mathematical conventions and numerical approximations are always surfaced explicitly.
2. Experiment-first: students can enter any custom function immediately; presets illustrate concepts without locking them in.
3. Explain the *why*: every module pairs interactive plots with "What's happening", "WHY", and "What to notice" guidance.
4. Instrument ergonomics on every screen: equally effortless on a phone between classes and a laptop at a desk.

## Accessibility & Inclusion

- Keyboard-navigable controls with visible focus rings.
- High-contrast light (default graph-paper) and dark (graphite) palettes meeting WCAG AA contrast.
- Respects `prefers-reduced-motion` with static fallbacks for all motion/canvas visuals.
- Mobile-native ergonomics: `>= 44px` touch targets, `16px+` mobile inputs (no focus zoom), `100dvh`/`100svh` layout safety, and text/equation alternatives alongside plots.
