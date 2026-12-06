---
name: Seegnal
description: "See your signals! Graph paper / lab notebook design system for an interactive Signals & Systems playground."
colors:
  paper-light: "#f4efe3"
  paper-card-light: "#faf6ec"
  grid-minor-light: "#ebe8de"
  grid-major-light: "#dfe0d7"
  ink-light: "#1f2430"
  ink-secondary-light: "#434c5e"
  pen-input-light: "#1d4e89"
  pen-output-light: "#c8452b"
  pen-highlight-solid: "#f2d45c"
  paper-dark: "#1e1a16"
  paper-card-dark: "#27221d"
  grid-minor-dark: "#2a251f"
  grid-major-dark: "#352f27"
  ink-dark: "#f3ece0"
  ink-secondary-dark: "#cfc5b4"
  pen-input-dark: "#7db4ec"
  pen-output-dark: "#ef836b"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "3.5rem"
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.18
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1.15rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  ui:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.95rem"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0em"
  hand:
    fontFamily: "Caveat, cursive"
    fontSize: "1.28rem"
    fontWeight: 500
    lineHeight: 1.18
    letterSpacing: "0em"
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.pen-input-light}"
    textColor: "{colors.paper-card-light}"
    rounded: "{rounded.sm}"
    padding: "8px 15px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.paper-card-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.sm}"
    padding: "8px 15px"
    height: "44px"
---

# Design System: Seegnal

## Overview

**Creative North Star: "The Graph-Paper Lab Notebook"**

Seegnal looks and feels like a student's well-kept engineering notebook rather than a dark-mode software dashboard. Light warm cream graph paper (`#F4EFE3`) is the default, paired with a designed bluish charcoal-slate "night" notebook mode (`#181C24`), pale square grid lines generated with CSS repeating gradients, blue-black ink (`#1F2430`), and three fixed pen colours used consistently across every plot, legend, equation, and action.

- **Mood:** Calm, studious, tactile, precise.
- **Confirmed Rejections:** No cyan/saturated-navy palette, no pure white (`#FFFFFF`) paper, no glows, no soft drop shadows, no glass blur, no gradient text, no decorative wave backdrops, and no entrance fade-ups.

## Colors (Single Tokens Source: `src/styles/tokens.css`)

All color variables live in `src/styles/tokens.css`.

- **Paper & Grid (Light default):** Warm cream `#F4EFE3` (`--paper`), ruled with whisper-quiet `#EBE8DE` minor 20px cells and `#DFE0D7` major lines every 5 cells (100px) so paper layers breathe cleanly, while plots use `#C8D5D1` (`--plot-grid`). Notebook sheets use `#FAF6EC` (`--paper-card`) and recessed benches use `#ECE5D5` (`--paper-inset`).
- **Night Notebook (Dark mode):** Warm charcoal paper `#1E1A16` (`--paper`), faint warm `#2A251F` / `#352F27` grid (plots `#3B342B`), cream ink `#F3ECE0`, warm `#27221D` sheets, and lightened pen colors—never mechanically inverted and never cold navy.
- **Depth & Geometry:** Moderate radii (`10px–12px` panels/figures, `8px` controls, full-pill `999px` chips) with restrained warm shadows (`--shadow-panel`, `--shadow-hero`, `--shadow-popover`) creating clear paper-on-desk layering.
- **Fixed Three-Pen Meaning:**
  1. **Input Signal Pen (`--pen-input`):** Deep ink blue (`#1D4E89` light / `#79B4F2` dark) for primary CTAs, `x(t)` / `x[n]` / `Re{x}` / `|x|` curves, active nav states, and `WHY:` callouts.
  2. **Output / Impulse Pen (`--pen-output`):** Vermilion (`#C8452B` light / `#EF8269` dark; `#962814` / `#F59B87` for small text) for `Im{x}`, `∠Phase`, Dirac `δ(t)` impulse arrows, handwritten margin notes, and syntax errors.
  3. **Highlighter Pen (`--pen-highlight`):** Translucent yellow `#F2D45C` (`rgba(242, 212, 92, 0.38)` light / `0.22` dark) used sparingly for *"look here"* highlights (`What to notice`, `sinc(0) = 1`, `Live now` / `Coming soon` tags).

## Typography

- **Textbook Serif (`Source Serif 4`):** Display wordmark, headings, figure captions, and prose explanations.
- **Instrument UI Sans (`Hanken Grotesk`):** Compact control labels, buttons, tabs, and legends.
- **Monospace (`JetBrains Mono`, `tabular-nums`):** Expression inputs, axis tick values, and live numeric readouts.
- **Handwriting (`Caveat`):** Reserved **strictly** for short margin notes (`MarginNote.tsx`, a few words each) with hand-drawn SVG arrows—never for body copy.
- **KaTeX:** Mathematical formulas.
- **Wordmark:** Plain `Seegnal` in single-color `Source Serif 4` next to a small hand-drawn sine mark.

## Layout & Shapes

- Square/crisp notebook corners (`2px`–`4px`), `1px` hairline borders, transparent plot backgrounds over the CSS graph paper, real color-swatch / line-sample legends (never color names in prose), and captioned figures (`Fig. 1: ...`).
- Mobile-first ergonomics: `100dvh`, `env(safe-area-inset-*)`, `16px` (`1rem`) inputs, `44px` touch targets, capability-gated `:hover`.

## Do's and Don'ts

- **Do:** Put all palette variables in `src/styles/tokens.css`, keep `AGENTS.md` math conventions explicit, respect `prefers-reduced-motion`, and test worst-case inputs.
- **Don't:** Introduce cyan/navy, neon glows, soft shadows, glassmorphism, gradient text, entrance fade-ups, or `100vh` traps.

## Learned Taste & User Corrections

- **Brand casing is always `Seegnal` (capital `S`) everywhere (`<title>`, hero wordmark, navbar, footer, docs, and exported filenames)—never lowercase `seegnal` in UI copy.**
  Why: keeps the product identity unified across every surface without mixing `seegnal` and `Seegnal`.
  <!-- 2026-12-04: "make it \"Seegnal\" and not \"seegnal\" everywhere please, and push and commit again please" -->

- **Tagline is `"See your signals!"` (with an exclamation mark).**
  Why: matches the user's explicit copy instruction.
  <!-- 2026-12-04: "change \"See your signals.\" to \"See your signals!\"" -->

- **Graph-paper / lab notebook identity: light warm cream paper (`#F4EFE3`) is the default, night mode is cool bluish charcoal (`#181C24`, tuned away from brownish `#1D1B18`), and three fixed pens (ink blue, vermilion, translucent yellow highlighter) govern all visuals with 2–4px corners and no glows/shadows/fade-ups.**
  Why: makes the site feel like a student's well-kept lab notebook rather than a generic software screen.
  <!-- 2026-12-04: "light mode is fine / make the dark mode more bluish than brown" -->

- **Mobile-native and reduced-motion ergonomics are mandatory: always use `100dvh`, `env(safe-area-inset-*)`, `1rem` (`16px`) inputs, `44px` touch targets on coarse pointers, capability-gated `:hover`, and static fallbacks under `prefers-reduced-motion`.**
  Why: students mostly use Seegnal on phones and laptops, where input zoom, sticky hover, and trapped `100vh` views break usability.
  <!-- 2026-12-03: "mostly on phones and laptops... safe areas, no 100vh bugs, inputs that don't zoom the page, good touch targets" -->

- **`AGENTS.md` overrides visual skill rules whenever a conflict arises around mathematical conventions, expression security, or chart accessibility.**
  Why: mathematical correctness and accessible text/table alternatives take priority over visual minimalism.
  <!-- 2026-12-03: "If any skill's advice conflicts with AGENTS.md (conventions shown in the UI, correctness, accessibility), AGENTS.md wins." -->
