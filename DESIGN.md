---
name: Seegnal
description: "See your signals. Calm, precise, oscilloscope-inspired design system for an interactive Signals & Systems lab."
colors:
  bg-dark: "#0a0e14"
  surface-dark: "#111722"
  surface-elevated-dark: "#172030"
  ink-dark: "#edf2f7"
  muted-dark: "#9ba8b8"
  bg-light: "#f6f7f9"
  surface-light: "#ffffff"
  surface-elevated-light: "#eceff4"
  ink-light: "#0f172a"
  muted-light: "#475569"
  signal-cyan: "#38bdf8"
  signal-cyan-lightmode: "#0284c7"
  impulse-amber: "#f59e0b"
  harmonic-emerald: "#34d399"
  error-coral: "#f87171"
typography:
  display:
    fontFamily: "Spline Sans, system-ui, sans-serif"
    fontSize: "3.25rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Spline Sans, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Spline Sans, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Source Sans 3, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.9rem"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
  section: "80px"
components:
  button-primary:
    backgroundColor: "{colors.signal-cyan}"
    textColor: "{colors.bg-dark}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface-elevated-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.sm}"
    padding: "10px 16px"
    height: "44px"
---

# Design System: Seegnal

## Overview

**Creative North Star: "The Calibrated Lab Instrument"**

Seegnal treats the waveform itself as the primary visual material. Instead of decorative gradients, generic dashboard chrome, or stock imagery, every surface is structured like a precision oscilloscope paired with a clean lab notebook: quiet neutral fields (90%+ of the viewport) let live signal traces, harmonic sliders, KaTeX derivations, and symbolic impulses hold total visual clarity.

- **Mood:** Calm, precise, curious.
- **Confirmed Rejections:** No violet/neon-purple glow tropes, no fake stats or testimonials, no decorative blobs, no `100vh` mobile overflow, no unrequested stock photography.

**Key Characteristics:**
- Dark oscilloscope slate default (`#0A0E14`) with a calibrated paper-white light mode (`#F6F7F9`).
- Single primary signal accent (`#38BDF8` dark / `#0284C7` light) reserved for active waveform traces, primary actions, and focus rings; amber (`#F59E0B`) reserved for Dirac impulses `δ(t)` and warnings.
- Live signal plots replace static illustrations on both the homepage and the lab.

## Colors

Neutral, glare-free instrument surfaces carry 90%+ of each screen so mathematical curves and discontinuities stay immediately legible.

### Primary
- **Signal Cyan** (`#38BDF8` dark / `#0284C7` light): Active continuous/discrete waveform traces, primary CTA ("Open the lab"), active navigation states, and focus rings.

### Secondary
- **Impulse Amber** (`#F59E0B` dark / `#D97706` light): Symbolic Dirac `δ(t)` arrows, quadrature/phase secondary plots, and mathematical warnings.
- **Harmonic Emerald** (`#34D399` dark / `#059669` light): Validated state confirmations (e.g., copied share link).

### Neutrals
- **Oscilloscope Slate / Lab Paper** (`#0A0E14` dark / `#F6F7F9` light): Page background.
- **Instrument Panel** (`#111722` dark / `#FFFFFF` light): Card and plot surfaces separated by crisp 1px hairlines (`#1F2937` / `#E2E8F0`).

## Typography

- **Display & Headings:** `Spline Sans` — geometric clarity with clean technical proportions.
- **Prose & Explanations:** `Source Sans 3` at `16px+` (`1rem`) for comfortable reading on phones and laptops.
- **Expressions, Axes & Numbers:** `JetBrains Mono` with `tabular-nums` so slider changes never cause layout jitter.
- **Mathematical Equations:** `KaTeX` for exact textbook notation.

## Layout

- **Homepage (`#/`):** Centered editorial container (`max-width: 1200px`), generous vertical rhythm (`80px` desktop / `48px` mobile section spacing), equal left/right margins, real live harmonic-synthesis widget alongside the hero.
- **Lab (`#/lab`):** Asymmetric two-column instrument layout (`minmax(340px, 420px)` controls rail + `minmax(0, 1fr)` live plot & teaching stack) collapsing cleanly to single-column plot-first/controls flow on `< 980px` screens.
- **Mobile safety:** `100svh` for hero, `100dvh` / `env(safe-area-inset-*)` for lab shells, `>= 16px` inputs on coarse pointers.

## Elevation & Depth

Flat tonal layering with crisp 1px structural hairlines rather than heavy drop shadows. Depth comes from surface contrast (`#0A0E14` -> `#111722` -> `#172030`) and subtle hairline borders.

## Shapes

- Sharp-soft instrument corners: `6px` inputs/buttons, `10px` control cards, `14px` featured live-demo frame, `999px` status badges ("coming soon").

## Components

- **Buttons:** `44px` minimum height, `touch-action: manipulation`, subtle `scale(0.97)` press response (`100ms cubic-bezier(0.23, 1, 0.32, 1)`), hover gated behind `@media (hover: hover) and (pointer: fine)`.
- **Sliders:** Native range inputs paired with `tabular-nums` numeric readouts for zero-jitter scrubbing.
- **Plots:** Lazy-loaded Plotly.js with matching dark/light transparent canvas, crisp gridlines, `null` discontinuity breaks, and symbolic Dirac arrows.

## Do's and Don'ts

- **Do:** Keep `AGENTS.md` mathematical conventions visible, respect `prefers-reduced-motion`, and test worst-case inputs.
- **Don't:** Add marketing fluff, violet glow gradients, `transition: all`, or `100vh` locks.

## Learned Taste & User Corrections

- **Brand casing uses `Seegnal` across `<title>`, navbar, footer, docs, and exported filenames; lowercase `seegnal` appears only in the homepage hero wordmark.**
  Why: keeps the site title and product identity consistent across browser tabs, links, and exports while preserving the lower-case wordmark requested for the hero.
  <!-- 2026-12-02: "in the website title make it Seegnal and not seegnal please and everywhere else too" / 2026-12-03: "a hero with the name 'seegnal' and tagline 'See your signals.'" -->

- **Lab-instrument restraint over marketing/dashboard tropes: never add fake stats, fake testimonials, stock photography, or decorative gradients; use live `evaluateSignal` plots as visuals.**
  Why: engineering students trust an honest, focused lab tool rather than invented proof or noisy dashboard chrome.
  <!-- 2026-12-03: "Like a good lab instrument, not a corporate dashboard." / "No fake testimonials, fake statistics, stock photos, or invented user counts." -->

- **Mobile-native and reduced-motion ergonomics are mandatory: always use `100dvh`/`100svh` (never `100vh`), `env(safe-area-inset-*)`, `1rem` (`16px`) inputs, `44px` touch targets on coarse pointers, capability-gated `:hover`, and static fallbacks under `prefers-reduced-motion`.**
  Why: students mostly use Seegnal on phones and laptops, where input zoom, sticky hover, and trapped `100vh` views break usability.
  <!-- 2026-12-03: "mostly on phones and laptops... safe areas, no 100vh bugs, inputs that don't zoom the page, good touch targets" -->

- **`AGENTS.md` overrides visual skill rules whenever a conflict arises around mathematical conventions, expression security, or chart accessibility.**
  Why: mathematical correctness and accessible text/table alternatives take priority over visual minimalism.
  <!-- 2026-12-03: "If any skill's advice conflicts with AGENTS.md (conventions shown in the UI, correctness, accessibility), AGENTS.md wins." -->

