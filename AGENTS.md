# Sinepad — Project Rules & Conventions

This file records the engineering, mathematical, and pedagogical conventions for **Sinepad** (renamed from Seegnal) so all future sessions and contributors stay consistent.
Before building or changing UI, read `DESIGN.md` and `PRODUCT.md`.

## Tech Stack & Architecture
- **Frontend:** React + TypeScript + Vite (`base: '/sinepad/'` in `vite.config.ts`), `HashRouter` for GitHub Pages compatibility.
- **Math & Plotting:** `mathjs` (restricted sandbox), `katex` (equations), lazy-loaded `plotly.js-dist-min` (static zoomable plots), `vitest` (unit tests).
- **Shared Signal Model:** Every module must consume and emit `SignalDefinition` / `EvaluatedSignal` from `src/core/signal/types.ts` and `SignalContext`. Signals created in the Playground must be sendable to other modules.

## Security & Expression Parsing (`src/core/math/`)
- **NEVER** use `eval()`, `new Function()`, or execute user strings as JS.
- Use the restricted `mathjs` instance in `src/core/math/sandbox.ts` (`import`, `createUnit`, `evaluate`, `parse`, `simplify`, `derivative`, etc. disabled) AND validate the AST against `ALLOWED_FUNCTIONS` and `ALLOWED_CONSTANTS`.
- Compile each expression **once** via `compileSignalExpression`, then evaluate per sample.
- Enforce `MAX_EXPR_LENGTH` (500) and `MAX_SAMPLES` (16,384) and explain caps in the UI.

## Mathematical Correctness Rules
- State conventions explicitly in the UI:
  - `sinc(t)` is **normalized**: $\sin(\pi t)/(\pi t)$ with $\text{sinc}(0) = 1$.
  - `u(t)` in CT uses $u(0) = 0.5$; `u(n)` in DT uses $u[0] = 1$.
  - `rect(t)` has unit width on $[-0.5, 0.5]$ with $\text{rect}(\pm 0.5) = 0.5$.
- Treat **CTFT**, **DTFT**, and **DFT** as distinct transforms; whenever an FFT/numerical result approximates a continuous transform, label it as an approximation and explain why (finite window, spectral leakage, aliasing).
- **Dirac delta `δ(t)`** cannot be sampled in continuous time: extract symbolically and draw as weighted arrows.
- **Discontinuities** (steps, rects, piecewise jumps) must break the line (`null` gaps) rather than drawing fake sloped segments.
- **Discrete-time** signals always use stem plots; **continuous-time** signals use line plots.
- Tests must verify **known analytic identities**, not just that code doesn't crash.
