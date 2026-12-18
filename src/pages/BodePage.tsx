import { UpcomingModulePlaceholder } from '../components/UpcomingModulePlaceholder';

export function BodePage() {
  return (
    <UpcomingModulePlaceholder
      title="Frequency Response & Bode Plots"
      subtitle="Coming soon: explore log-frequency magnitude (dB) and phase Bode diagrams, straight-line asymptotes, and pole–zero corner break frequencies."
      latex={String.raw`\left|H(j\omega)\right|_{\text{dB}} = 20\log_{10}\left|H(j\omega)\right|, \qquad \angle H(j\omega) = \arg H(j\omega)`}
      plannedFeatures={[
        'Log-scale Bode magnitude (20·log₁₀|H| in dB) and unwrapped phase plots across decades.',
        'Toggleable straight-line asymptotic approximations overlaid against the exact complex response.',
        'Corner / cutoff markers (−3 dB points, ±20 dB/dec per simple pole/zero, ±90°/2 decade phase ramps).',
        'Support for both continuous-time H(jω) transfer functions and discrete-time H(e^{jω̂}) filters.',
      ]}
      conventions={[
        'Magnitude plotted in amplitude decibels: 20·log₁₀|H| (power ratio 10·log₁₀|H|²).',
        'Continuous Bode frequency axis in rad/s (ω) or Hz (f = ω / 2π) on logarithmic decade grid.',
        'First-order real pole slope is −20 dB/dec (−6.02 dB/octave) past ω_c with −3.01 dB error at ω = ω_c.',
        'Unwrapped phase avoids artificial ±180° jump artifacts across high-order filters.',
      ]}
      relatedModules={[
        { label: 'Explore CTFT Lab', to: '/lab/ctft' },
        { label: 'Explore Z-Transform Lab', to: '/lab/z-transform' },
        { label: 'Preview Laplace / s-Plane', to: '/lab/laplace' },
      ]}
      metadata={{
        title: 'Bode Plots & Frequency Response Magnitude/Phase (Coming Soon)',
        latex: String.raw`H(j\omega) = K\frac{\prod_i (1 + j\omega/z_i)}{\prod_j (1 + j\omega/p_j)}`,
        whatsHappening:
          'This upcoming module plots magnitude in decibels (20·log₁₀|H|) and unwrapped phase against log frequency so products of poles and zeros turn into simple additive slopes.',
        why: 'Taking logarithms converts multiplied rational factors into addition, letting engineers read gain roll-off, −3 dB bandwidth, resonant peaking, and phase margin at a glance.',
        whatToNotice:
          'Complex-conjugate poles with small damping ζ create resonant peaks well above the straight-line asymptote and steepen the −180° phase transition.',
        misconception:
          'A linear amplitude slope −20 dB/dec only looks straight on a log-frequency (Bode) axis—and the true curve sits 3 dB below a simple corner break, not right on the sharp corner.',
      }}
    />
  );
}
