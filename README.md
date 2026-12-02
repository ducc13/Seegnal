# seegnal

> **See your signals.**

An open-source, 100% client-side interactive **Signals & Systems** learning lab built to help students build intuition—not just memorize formulas. Type your own continuous-time or discrete-time signal, tweak parameters with live sliders, and see what happens and **why**.

- **Live site:** `https://ducc13.github.io/seegnal/` _(available once GitHub Pages deploys)_
- **License:** MIT

## Features (Milestone 1)

- **Signal Playground**
  - Continuous-time `x(t)` line plots and discrete-time `x[n]` stem plots
  - Safe, restricted `mathjs` expression parser (no `eval()`, no `new Function()`, compile-once per edit, AST allowlist)
  - Built-in S&S functions: `u(t)`/`u(n)`, `rect(t)`, `tri(t)`, normalized `sinc(t)`, `sgn(t)`, `ramp(t)`, `delta(n)`/`delta(t)`, complex numbers (`j`/`i`), and piecewise expressions (`t < 0 ? 0 : exp(-t)`)
  - Symbolic Dirac impulse `δ(t)` arrow rendering and discontinuity-aware line breaks
  - Custom parameter sliders, time/amplitude transforms, signal combination (`+`, `·`), PNG export, and shareable URL links
  - Dark mode default + light mode toggle
- **Shared `SignalModel` architecture** ready for upcoming syllabus modules:
  - CT/DT Signals, LTI Systems, Convolution, Fourier Series, CTFT, DTFT, DFT/FFT, Sampling & Aliasing, Z-Transform

## Local Development

```powershell
npm install
npm run dev
npm test
npm run build
```
