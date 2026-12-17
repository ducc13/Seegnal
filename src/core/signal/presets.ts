import { DEFAULT_CT_SAMPLES, DEFAULT_DT_SAMPLES } from '../math/conventions';
import type { SignalDefinition } from './types';

export const SIGNAL_PRESETS: SignalDefinition[] = [
  {
    id: 'damped-cosine',
    name: 'Damped Sinusoid',
    domain: 'ct',
    expression: 'exp(-a*t) * cos(2*pi*f*t) * u(t)',
    tMin: -1,
    tMax: 5,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 20,
    params: [
      { name: 'a', label: 'Decay rate a', value: 0.8, min: 0, max: 3, step: 0.05 },
      { name: 'f', label: 'Frequency f (Hz)', value: 1.5, min: 0.2, max: 5, step: 0.1 },
    ],
    metadata: {
      title: 'Causal Damped Cosine',
      latex: String.raw`x(t) = e^{-a t}\cos(2\pi f t)\,u(t)`,
      whatsHappening:
        'A unit step u(t) turns the signal on at t = 0, while the decaying exponential envelope exp(-a·t) shrinks the oscillation amplitude over time.',
      why: 'Multiplying by u(t) enforces causality (zero for t < 0). Increasing a narrows the time envelope—later you will see this widens its frequency spectrum!',
      whatToNotice:
        'Notice the sharp jump at t = 0: Sinepad breaks the line across the discontinuity instead of drawing a fake diagonal ramp.',
      misconception:
        'A damped sinusoid is NOT periodic—even though it oscillates, its energy is finite for a > 0 (continuous spectrum); at a = 0 it becomes a causal power signal with infinite energy.',
    },
  },
  {
    id: 'sinc-pulse',
    name: 'Normalized Sinc',
    domain: 'ct',
    expression: 'A * sinc(B * t)',
    tMin: -5,
    tMax: 5,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 20,
    params: [
      { name: 'A', label: 'Amplitude A', value: 1, min: -2, max: 2, step: 0.1 },
      { name: 'B', label: 'Bandwidth B', value: 1, min: 0.2, max: 4, step: 0.1 },
    ],
    metadata: {
      title: 'Normalized Sinc Pulse',
      latex: String.raw`x(t) = A\,\operatorname{sinc}(B t) = A\,\frac{\sin(\pi B t)}{\pi B t}`,
      whatsHappening:
        'The sinc function oscillates with decaying sidelobes and crosses zero at every nonzero integer multiple of 1/B.',
      why: 'Time scaling by B compresses the pulse horizontally—which corresponds to widening a rectangular spectrum in frequency (time-frequency duality).',
      whatToNotice:
        'At t = 0, sin(0)/0 is an indeterminate form, but the limit is 1, so x(0) = A.',
      misconception:
        'Watch the convention: engineering textbooks sometimes define sinc(t) = sin(t)/t (unnormalized) vs sin(πt)/(πt) (normalized). Sinepad uses the normalized form.',
    },
  },
  {
    id: 'rect-pulse',
    name: 'Rectangular Pulse',
    domain: 'ct',
    expression: 'A * rect((t - t0) / W)',
    tMin: -4,
    tMax: 4,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 20,
    params: [
      { name: 'A', label: 'Amplitude A', value: 1, min: -2, max: 2, step: 0.1 },
      { name: 'W', label: 'Width W', value: 2, min: 0.2, max: 5, step: 0.1 },
      { name: 't0', label: 'Center t₀', value: 0, min: -2.5, max: 2.5, step: 0.1 },
    ],
    metadata: {
      title: 'Shifted & Scaled Rectangular Pulse',
      latex: String.raw`x(t) = A\,\operatorname{rect}\!\left(\frac{t - t_0}{W}\right)`,
      whatsHappening:
        'A flat pulse of height A and total width W centered at t = t₀.',
      why: 'Inside rect((t - t₀)/W), subtracting t₀ shifts the pulse right by t₀, and dividing by W stretches its width from 1 to W.',
      whatToNotice:
        'Drag t₀ and W to verify that shifting happens around t = t₀ regardless of width W.',
      misconception:
        'Replacing t with t - t₀ shifts the signal RIGHT (delay), not left!',
    },
  },
  {
    id: 'complex-phasor',
    name: 'Complex Exponential',
    domain: 'ct',
    expression: 'exp(j * 2 * pi * f * t) * rect(t / 4)',
    tMin: -3,
    tMax: 3,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 20,
    params: [{ name: 'f', label: 'Frequency f (Hz)', value: 1, min: -3, max: 3, step: 0.1 }],
    metadata: {
      title: 'Windowed Complex Exponential',
      latex: String.raw`x(t) = e^{j 2\pi f t}\,\operatorname{rect}(t/4)`,
      whatsHappening:
        'By Euler’s formula, exp(j·2πft) = cos(2πft) + j·sin(2πft). Here it is windowed to [-2, 2].',
      why: 'The unwindowed complex exponential e^{j·2πft} is an LTI eigenfunction (preserving frequency up to magnitude and phase); this windowed version is only approximately one away from the window edges.',
      whatToNotice:
        'Toggle between Real/Imag and Magnitude/Phase: inside [-2, 2], the magnitude |x(t)| is constant (1) while the phase wraps linearly!',
      misconception:
        'A complex signal does not mean "unreal"—it is simply a 2D pair (in-phase cos and quadrature sin) rotating in the complex plane.',
    },
  },
  {
    id: 'dirac-demo',
    name: 'Impulses & Step',
    domain: 'ct',
    expression: 'u(t) + 1.5*delta(t - 1) - 0.8*delta(t + 1.5)',
    tMin: -3,
    tMax: 3,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 20,
    params: [],
    metadata: {
      title: 'Unit Step with Dirac Impulses',
      latex: String.raw`x(t) = u(t) + 1.5\,\delta(t - 1) - 0.8\,\delta(t + 1.5)`,
      whatsHappening:
        'Combines a continuous-time unit step with two weighted Dirac delta impulses.',
      why: 'A Dirac impulse has infinite height, zero width, and area equal to its weight—so it cannot be represented by finite samples.',
      whatToNotice:
        'The Dirac impulses are rendered symbolically as arrows whose heights and labels show their weights.',
      misconception:
        'Never treat δ(t) as a tall narrow triangle in math proofs—it is a distribution defined by its sifting integral ∫x(t)δ(t-t₀)dt = x(t₀).',
    },
  },
  {
    id: 'dt-geometric',
    name: 'DT Geometric Sequence',
    domain: 'dt',
    expression: '(a^n) * u(n)',
    tMin: -5,
    tMax: 5,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -5,
    nMax: 20,
    params: [{ name: 'a', label: 'Base a', value: 0.85, min: -1.2, max: 1.2, step: 0.05 }],
    metadata: {
      title: 'Causal Discrete Geometric Sequence',
      latex: String.raw`x[n] = a^n\,u[n]`,
      whatsHappening:
        'Each sample at n ≥ 0 is a times the previous sample. For |a| < 1 it decays; for a < 0 it alternates sign.',
      why: 'Geometric sequences are the discrete-time counterpart of exponentials exp(s·t), and they govern Z-transform poles!',
      whatToNotice:
        'Try setting a = -0.85 to see sample-by-sample sign alternation, or |a| > 1 to see unstable growth.',
      misconception:
        'Discrete-time signals are only defined at integer indices n—there is NO signal value "between" n = 1 and n = 2.',
    },
  },
  {
    id: 'dt-sinusoid',
    name: 'DT Sinusoid',
    domain: 'dt',
    expression: 'cos(omega * n + phi)',
    tMin: -5,
    tMax: 5,
    numSamples: DEFAULT_CT_SAMPLES,
    nMin: -10,
    nMax: 30,
    params: [
      { name: 'omega', label: 'Digital freq ω (rad/sample)', value: 0.4, min: 0, max: 6.28, step: 0.05 },
      { name: 'phi', label: 'Phase φ (rad)', value: 0, min: -3.14, max: 3.14, step: 0.1 },
    ],
    metadata: {
      title: 'Discrete-Time Cosine',
      latex: String.raw`x[n] = \cos(\omega n + \phi)`,
      whatsHappening:
        'A discrete-time cosine sampled at integer steps n with digital angular frequency ω in radians/sample.',
      why: 'Because n is an integer, adding 2π to ω gives the exact same sequence: cos((ω+2π)n) = cos(ωn).',
      whatToNotice:
        'Set ω ≈ 3.14 (π): the signal oscillates at the fastest possible discrete rate (+1, -1, +1, -1). Above π, it aliases back to a slower apparent frequency!',
      misconception:
        'Unlike continuous-time cos(ωt), cos(ωn) is NOT always periodic—it is periodic only when ω/(2π) is a rational number.',
    },
  },
];

export function createDefaultSignal(): SignalDefinition {
  return structuredClone(SIGNAL_PRESETS[0]);
}

export { DEFAULT_DT_SAMPLES };
