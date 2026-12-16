import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Table } from 'lucide-react';
import { useSignalContext } from '../context/SignalContext';
import { MarginNote } from './MarginNote';

function buildSquareHarmonicExpr(nTerms: number): string {
  const terms: string[] = [];
  for (let k = 0; k < nTerms; k++) {
    const m = 2 * k + 1;
    terms.push(m === 1 ? 'sin(pi*t)' : `sin(${m}*pi*t)/${m}`);
  }
  return `(4/pi) * (${terms.join(' + ')})`;
}

function evaluateSquareHarmonics(harmonics: number): { xValues: number[]; re: number[] } {
  const numSamples = 420;
  const tMin = -1.5;
  const tMax = 1.5;
  const xValues = new Array<number>(numSamples);
  const re = new Array<number>(numSamples);
  const step = (tMax - tMin) / (numSamples - 1);
  const scale = 4 / Math.PI;

  for (let i = 0; i < numSamples; i++) {
    const t = tMin + i * step;
    let sum = 0;
    for (let k = 0; k < harmonics; k++) {
      const m = 2 * k + 1;
      sum += Math.sin(m * Math.PI * t) / m;
    }
    xValues[i] = t;
    re[i] = scale * sum;
  }

  return { xValues, re };
}

export function HarmonicSynthDemo() {
  const [harmonics, setHarmonics] = useState(5);
  const [showTable, setShowTable] = useState(false);
  const { setActiveSignal } = useSignalContext();
  const navigate = useNavigate();

  const expression = useMemo(() => buildSquareHarmonicExpr(harmonics), [harmonics]);

  const evaluated = useMemo(() => evaluateSquareHarmonics(harmonics), [harmonics]);

  const width = 560;
  const height = 224;
  const padX = 38;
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
    <figure className="notebook-figure" aria-label="Fig. 1: Building a square wave from sine waves">
      {/* Real swatch/line-sample legend + table toggle */}
      <div className="legend-strip">
        <div className="legend-items">
          <span className="legend-swatch-item">
            <svg width="24" height="8" viewBox="0 0 24 8" aria-hidden="true">
              <line x1="0" y1="4" x2="24" y2="4" stroke="var(--pen-input)" strokeWidth="2.2" />
            </svg>
            <span>{harmonics}-term Fourier sum</span>
          </span>
          <span className="legend-swatch-item">
            <svg width="24" height="8" viewBox="0 0 24 8" aria-hidden="true">
              <line x1="0" y1="4" x2="24" y2="4" stroke="var(--ref-curve)" strokeWidth="1.6" strokeDasharray="4 3" />
            </svg>
            <span>Ideal square wave</span>
          </span>
          <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            max {maxK}f₀
          </span>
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

      {/* Transparent SVG plot directly on graph paper */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Square wave Fourier approximation using ${harmonics} odd sine harmonics from t = -1.5 to 1.5, compared against an ideal square wave.`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          background: 'transparent',
        }}
      >
        <title>Fig. 1: Fourier partial sum with {harmonics} harmonics</title>
        <desc>
          Hand-plotted curve showing the sum of {harmonics} odd sine harmonics compared to a dashed ideal square wave at ±1.
        </desc>

        {/* Subtle paper grid & ink axes */}
        {[-1, 1].map((yVal) => (
          <line
            key={`y-${yVal}`}
            x1={padX}
            x2={width - padX}
            y1={toSvgY(yVal)}
            y2={toSvgY(yVal)}
            stroke="var(--plot-grid)"
            strokeWidth={1}
            strokeDasharray="3 4"
          />
        ))}
        <line x1={padX} x2={width - padX} y1={toSvgY(0)} y2={toSvgY(0)} stroke="var(--ink)" strokeWidth={1.3} />
        <line x1={toSvgX(0)} x2={toSvgX(0)} y1={padY} y2={height - padY} stroke="var(--ink)" strokeWidth={1.3} />

        {/* Ink axis labels */}
        <text x={padX - 8} y={toSvgY(1) + 4} textAnchor="end" fontSize="11" fill="var(--ink)" className="mono">
          +1
        </text>
        <text x={padX - 8} y={toSvgY(-1) + 4} textAnchor="end" fontSize="11" fill="var(--ink)" className="mono">
          -1
        </text>
        <text x={toSvgX(0) + 6} y={height - 6} fontSize="11" fill="var(--ink)" className="mono">
          t = 0
        </text>

        {/* Ideal square wave reference (dashed) */}
        <path d={idealSquarePath} fill="none" stroke="var(--ref-curve)" strokeWidth={1.5} strokeDasharray="5 4" />

        {/* Input signal pen curve */}
        <path
          d={wavePath}
          fill="none"
          stroke="var(--pen-input)"
          strokeWidth={2.1}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Handwritten margin note pointing toward the Gibbs overshoot */}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <MarginNote text="drag N & watch the overshoot near the jump (Gibbs phenomenon)" direction="up-left" />
      </div>

      {/* Harmonic slider */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.4rem',
          padding: '0.65rem 0.85rem',
          borderRadius: 'var(--r-sm)',
          background: 'var(--paper-inset)',
        }}
      >
        <div
          className="ui-sans"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}
        >
          <label htmlFor="hero-harmonics-slider" style={{ fontWeight: 600, fontSize: '0.94rem' }}>
            Odd sine harmonics (N)
          </label>
          <span className="mono tabular" style={{ color: 'var(--pen-input)', fontWeight: 600, fontSize: '0.98rem' }}>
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
          className="paper-inset-range"
        />
      </div>

      {/* KaTeX formula + Open in Lab */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div className="inline-math" style={{ overflowX: 'auto', flex: '1 1 240px', color: 'var(--ink)' }}>
          <em>x</em><sub>{harmonics}</sub>(<em>t</em>) ={' '}
          <span className="math-frac">
            <span className="math-num">4</span>
            <span className="math-den">π</span>
          </span>
          {harmonics === 1 ? (
            <>sin(π<em>t</em>)</>
          ) : (
            <>
              <span className="math-sum" aria-label={`sum from k equals 1 to ${harmonics}`}>
                <span className="math-limit">{harmonics}</span>
                <span className="math-sigma">∑</span>
                <span className="math-limit"><em>k</em>=1</span>
              </span>
              <span className="math-frac">
                <span className="math-num">sin((2<em>k</em> − 1)π<em>t</em>)</span>
                <span className="math-den">2<em>k</em> − 1</span>
              </span>
            </>
          )}
        </div>
        <button type="button" className="btn btn-sm" onClick={handleOpenInLab}>
          Open this signal in Lab
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>

      {showTable && (
        <div style={{ overflowX: 'auto' }}>
          <table
            className="ui-sans"
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '0.86rem',
              textAlign: 'left',
            }}
          >
            <caption style={{ textAlign: 'left', color: 'var(--ink-muted)', marginBottom: '0.35rem' }}>
              Sample values comparing the {harmonics}-harmonic approximation against the ideal square wave
            </caption>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                <th style={{ padding: '0.35rem 0.5rem' }}>t</th>
                <th style={{ padding: '0.35rem 0.5rem' }}>Ideal square</th>
                <th style={{ padding: '0.35rem 0.5rem' }}>x_{harmonics}(t)</th>
              </tr>
            </thead>
            <tbody className="mono tabular">
              {samplePreview.map((row) => (
                <tr key={row.t} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                  <td style={{ padding: '0.35rem 0.5rem' }}>{row.t}</td>
                  <td style={{ padding: '0.35rem 0.5rem' }}>{row.ideal}</td>
                  <td style={{ padding: '0.35rem 0.5rem', color: 'var(--pen-input)' }}>{row.approx}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <figcaption className="figure-caption">
        <strong>Fig. 1:</strong> Building a square wave from sine waves — drag <em>N</em> from 1 to 15 or open in
        the Lab to edit.
      </figcaption>
    </figure>
  );
}
