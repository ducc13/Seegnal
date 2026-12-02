export const MAX_EXPR_LENGTH = 500;
export const MAX_SAMPLES = 16384;
export const DEFAULT_CT_SAMPLES = 1000;
export const DEFAULT_DT_SAMPLES = 41;

export interface ConventionNote {
  id: string;
  symbol: string;
  title: string;
  latex: string;
  description: string;
}

export const SIGNAL_CONVENTIONS: ConventionNote[] = [
  {
    id: 'sinc',
    symbol: 'sinc(t)',
    title: 'Normalized Sinc',
    latex: String.raw`\operatorname{sinc}(t) = \begin{cases} \dfrac{\sin(\pi t)}{\pi t}, & t \neq 0 \\ 1, & t = 0 \end{cases}`,
    description:
      'Uses the normalized DSP convention (zero crossings at nonzero integers), matching the Fourier transform pair rect(t) ↔ sinc(f).',
  },
  {
    id: 'unit-step',
    symbol: 'u(t) / u[n]',
    title: 'Unit Step',
    latex: String.raw`u(t) = \begin{cases} 0, & t < 0 \\ 0.5, & t = 0 \\ 1, & t > 0 \end{cases} \qquad u[n] = \begin{cases} 0, & n < 0 \\ 1, & n \ge 0 \end{cases}`,
    description:
      'Continuous-time u(0) = 0.5 (Dirichlet midpoint convention); discrete-time u[0] = 1.',
  },
  {
    id: 'rect',
    symbol: 'rect(t)',
    title: 'Rectangular Pulse',
    latex: String.raw`\operatorname{rect}(t) = \begin{cases} 1, & |t| < \tfrac{1}{2} \\ 0.5, & |t| = \tfrac{1}{2} \\ 0, & |t| > \tfrac{1}{2} \end{cases}`,
    description: 'Unit width (supported on [-0.5, 0.5]) and unit height.',
  },
  {
    id: 'tri',
    symbol: 'tri(t)',
    title: 'Triangular Pulse',
    latex: String.raw`\operatorname{tri}(t) = \max(0,\, 1 - |t|)`,
    description: 'Peak value 1 at t = 0, supported on [-1, 1].',
  },
  {
    id: 'delta',
    symbol: 'δ(t) / δ[n]',
    title: 'Impulse',
    latex: String.raw`\delta[n] = \begin{cases} 1, & n = 0 \\ 0, & n \neq 0 \end{cases} \qquad \int_{-\infty}^{\infty}\delta(t)\,dt = 1`,
    description:
      'In discrete time δ[n] is the Kronecker delta. In continuous time δ(t) cannot be sampled; it is drawn symbolically as a weighted arrow.',
  },
];
