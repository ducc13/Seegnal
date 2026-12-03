import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Table } from 'lucide-react';
import { useSignalContext } from '../context/SignalContext';
import { evaluateSignal } from '../core/signal/evaluate';
import type { SignalDefinition } from '../core/signal/types';
import { EquationBlock } from './EquationBlock';

function buildSquareHarmonicExpr(nTerms: number): string {
  const terms: string[] = [];
  for (let k = 0; k < nTerms; k++) {
    const m = 2 * k + 1;
    terms.push(m === 1 ? 'sin(pi*t)' : `sin(${m}*pi*t)/${m}`);
  }
  return `(4/pi) * (${terms.join(' + ')})`;
}

export function HarmonicSynthDemo() {
  const [harmonics, setHarmonics] = useState(5);
  const [showTable, setShowTable] = useState(false);
  const { setActiveSignal } = useSignalContext();
  const navigate = useNavigate();

  const expression = useMemo(() => buildSquareHarmonicExpr(harmonics), [harmonics]);

  const evaluated = useMemo(() => {
    const def: SignalDefinition = {
      id: 'hero-square-harmonics',
      name: `Square Wave (${harmonics} harmonics)`,
      domain: 'ct',
      expression,
      tMin: -1.5,
      tMax: 1.5,
      numSamples: 420,
      nMin: -10,
      nMax: 10,
      params: [],
    };
    return evaluateSignal(def);
  }, [expression, harmonics]);

  // SVG coordinate mapping
  const width = 560;
  const height = 220;
  const padX = 36;
  const padY = 22;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const toSvgX = (t: number) => padX + ((t - -1.5) / 3) * plotW;
  const toSvgY = (y: number) => padY + ((1.45 - y) / 2.9) * plotH;

  const wavePath = useMemo(() => {
    const pts: string[] = [];
    evaluated.xValues.forEach((t, i) => {
      const y = evaluated.re[i];
      if (!Number.isFinite(y)) return;
      pts.push(`${pts.length === 0 ? 'M' : 'L'}${toSvgX(t).toFixed(1)},${toSvgY(y).toFixed(1)}`);
    });
    return pts.join(' ');
  }, [evaluated]);

  // Ideal square wave reference path with breaks at discontinuities (-1, 0, 1)
  const idealSquarePath = useMemo(() => {
    const segs = [
      [
        [-1.5, 1],
        [-1, 1],
      ],
      [
        [-1, -1],
        [0, -1],
      ],
      [
        [0, 1],
        [1, 1],
      ],
      [
        [1, -1],
        [1.5, -1],
      ],
    ];
    return segs
      .map(
        ([[x1, y1], [x2, y2]]) =>
          `M${toSvgX(x1).toFixed(1)},${toSvgY(y1).toFixed(1)} L${toSvgX(x2).toFixed(1)},${toSvgY(y2).toFixed(1)}`
      )
      .join(' ');
  }, []);

  const maxK = 2 * harmonics - 1;
  const latexClean =
    harmonics === 1
      ? String.raw`x_1(t) = \frac{4}{\pi}\sin(\pi t)`
      : String.raw`x_{${harmonics}}(t) = \frac{4}{\pi}\sum_{k=1}^{${harmonics}} \frac{\sin\big((2k-1)\pi t\big)}{2k-1}`;

  const samplePreview = useMemo(() => {
    const probes = [-1.25, -0.5, -0.1, 0, 0.1, 0.5, 1.25];
    return probes.map((tTarget) => {
      let bestIdx = 0;
      let bestDiff = Infinity;
      evaluated.xValues.forEach((t, i) => {
        const d = Math.abs(t - tTarget);
        if (d < bestDiff) {
          bestDiff = d;
          bestIdx = i;
        }
      });
      return {
        t: evaluated.xValues[bestIdx]?.toFixed(2) ?? String(tTarget),
        ideal: tTarget < -1 || (tTarget > 0 && tTarget < 1) ? '1.000' : tTarget === 0 ? '0.000' : '-1.000',
        approx: evaluated.re[bestIdx]?.toFixed(3) ?? '0.000',
      };
    });
  }, [evaluated]);

  const handleOpenInLab = () => {
    setActiveSignal({
      id: 'custom',
      name: `Square Wave (${harmonics} harmonics)`,
      domain: 'ct',
      expression,
      tMin: -2,
      tMax: 2,
      numSamples: 1000,
      nMin: -10,
      nMax: 20,
      params: [],
      metadata: {
        title: `Fourier Partial Sum (${harmonics} Odd Harmonics)`,
        latex: latexClean,
        whatsHappening: `Adding the first ${harmonics} odd sine harmonics approximates a 1 Hz square wave.`,
        why: 'A square wave has sharp jumps, which require infinitely high frequencies. Truncating at finite N creates ~9% ringing (Gibbs phenomenon) right next to each discontinuity.',
        whatToNotice:
          'Compare the smooth partial sum against an ideal discontinuous step—notice how the ripples compress toward the jump as N increases.',
        misconception:
          'Adding more harmonics does NOT reduce the peak Gibbs overshoot height (~9% of the jump)—it only squeezes the overshoot into a narrower region.',
      },
    });
    navigate('/lab');
  };

  return (
    <div
      className="card"
      style={{
        borderRadius: 'var(--r-lg)',
        padding: '1.15rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.9rem',
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        <div>
          <p style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.12rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Live Demo: Build a Square Wave from Sine Waves
          </p>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
            Evaluated live by Seegnal&apos;s expression engine—drag the harmonics slider.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setShowTable((v) => !v)}
          aria-expanded={showTable}
        >
          <Table size={14} aria-hidden="true" />
          {showTable ? 'Hide table' : 'Sample table'}
        </button>
      </div>

      {/* Legend above plot */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.45rem',
          fontSize: '0.84rem',
          color: 'var(--text-muted)',
        }}
      >
        <span>Solid cyan: {harmonics}-term Fourier sum · Dashed: ideal square wave</span>
        <span className="mono tabular">Highest harmonic: {maxK}f₀</span>
      </div>

      {/* Live SVG Waveform Plot */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Square wave Fourier approximation using ${harmonics} odd sine harmonics from t = -1.5 to 1.5, compared against an ideal square wave.`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          borderRadius: 'var(--r-sm)',
          background: 'var(--bg-input)',
        }}
      >
        <title>Fourier partial sum with {harmonics} harmonics</title>
        <desc>
          Continuous blue-cyan trace showing the sum of {harmonics} odd sine harmonics compared to a dashed ideal square wave at ±1.
        </desc>

        {/* Grid lines */}
        {[-1, 0, 1].map((yVal) => (
          <line
            key={`y-${yVal}`}
            x1={padX}
            x2={width - padX}
            y1={toSvgY(yVal)}
            y2={toSvgY(yVal)}
            stroke={yVal === 0 ? 'var(--plot-zero)' : 'var(--plot-grid)'}
            strokeWidth={yVal === 0 ? 1.2 : 1}
            strokeDasharray={yVal === 0 ? undefined : '3 4'}
          />
        ))}
        {[-1, 0, 1].map((xVal) => (
          <line
            key={`x-${xVal}`}
            x1={toSvgX(xVal)}
            x2={toSvgX(xVal)}
            y1={padY}
            y2={height - padY}
            stroke={xVal === 0 ? 'var(--plot-zero)' : 'var(--plot-grid)'}
            strokeWidth={xVal === 0 ? 1.2 : 1}
            strokeDasharray={xVal === 0 ? undefined : '3 4'}
          />
        ))}

        {/* Axis labels */}
        <text x={padX - 8} y={toSvgY(1) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)" className="mono">
          +1
        </text>
        <text x={padX - 8} y={toSvgY(-1) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)" className="mono">
          -1
        </text>
        <text x={toSvgX(0) + 5} y={height - 6} fontSize="11" fill="var(--text-muted)" className="mono">
          t = 0
        </text>

        {/* Ideal square wave reference */}
        <path
          d={idealSquarePath}
          fill="none"
          stroke="var(--ref-line)"
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />

        {/* Live evaluated harmonic sum */}
        <path
          d={wavePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Slider & Readout */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
          padding: '0.75rem 0.9rem',
          borderRadius: 'var(--r-sm)',
          background: 'var(--bg-surface-2)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <label htmlFor="hero-harmonics-slider" style={{ fontWeight: 600, fontSize: '0.95rem' }}>
            Odd sine harmonics (N)
          </label>
          <span className="mono tabular" style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '1rem' }}>
            N = {harmonics}
          </span>
        </div>
        <input
          id="hero-harmonics-slider"
          type="range"
          min={1}
          max={15}
          step={1}
          value={harmonics}
          onChange={(e) => setHarmonics(Number(e.target.value))}
          style={{ width: '100%', accentColor: 'var(--accent)', minHeight: '28px', cursor: 'pointer' }}
        />
      </div>

      {/* Formula + Open in Lab */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ minWidth: 0, overflowX: 'auto', flex: '1 1 240px' }}>
          <EquationBlock latex={latexClean} displayMode={false} />
        </div>
        <button type="button" className="btn btn-sm" onClick={handleOpenInLab}>
          Open this signal in Lab
          <ArrowRight size={14} />
        </button>
      </div>

      {showTable && (
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '0.85rem',
              textAlign: 'left',
            }}
          >
            <caption style={{ textAlign: 'left', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
              Sample values comparing the {harmonics}-harmonic approximation against the ideal square wave
            </caption>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <th style={{ padding: '0.35rem 0.5rem' }}>t</th>
                <th style={{ padding: '0.35rem 0.5rem' }}>Ideal square</th>
                <th style={{ padding: '0.35rem 0.5rem' }}>x_{harmonics}(t)</th>
              </tr>
            </thead>
            <tbody className="mono tabular">
              {samplePreview.map((row) => (
                <tr key={row.t} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '0.35rem 0.5rem' }}>{row.t}</td>
                  <td style={{ padding: '0.35rem 0.5rem' }}>{row.ideal}</td>
                  <td style={{ padding: '0.35rem 0.5rem', color: 'var(--accent)' }}>{row.approx}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
