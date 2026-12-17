import { CONVOLUTION_PRESETS, evaluateConvolution, type ConvolutionConfig } from '../src/core/signal/convolution';
import { DFT_PRESETS, evaluateDft, type DftConfig } from '../src/core/signal/dft';
import { CTFT_PRESETS, evaluateCtft, type CtftConfig } from '../src/core/signal/ctft';
import { DTFT_PRESETS, evaluateDtft, type DtftConfig } from '../src/core/signal/dtft';

function makeDft(overrides: Partial<DftConfig>) {
  const res = evaluateDft({ ...DFT_PRESETS[0], params: [], ...overrides });
  return {
    nFft: res.nFft,
    dftRe: res.dftRe,
    dftIm: res.dftIm,
    timeAxis: res.timeAxis,
    sampleIndices: res.sampleIndices,
  };
}

function makeCtft(overrides: Partial<CtftConfig>) {
  const res = evaluateCtft({ ...CTFT_PRESETS[0], params: [], ...overrides });
  return {
    tValues: res.tValues,
    freqHzValues: res.freqHzValues,
    numRe: res.numRe,
    numIm: res.numIm,
  };
}

function makeDtft(overrides: Partial<DtftConfig>) {
  const res = evaluateDtft({ ...DTFT_PRESETS[0], params: [], ...overrides });
  return {
    nValues: res.nValues,
    omegaValues: res.omegaValues,
    numRe: res.numRe,
    numIm: res.numIm,
  };
}

function makeConv(overrides: Partial<ConvolutionConfig>) {
  const res = evaluateConvolution({ ...CONVOLUTION_PRESETS[0], ...overrides });
  return {
    outAxis: res.outAxis,
    tauValues: res.tauValues,
    yRe: res.yRe,
    yIm: res.yIm,
  };
}

const payload = {
  dft: {
    rect_dt: makeDft({
      domain: 'dt',
      expression: 'u(n) - u(n - 6)',
      numSamples: 16,
      nStart: 0,
      window: 'rect',
      zeroPadFactor: 2,
      centered: true,
    }),
    exp_ct: makeDft({
      domain: 'ct',
      expression: 'exp(-t) * u(t)',
      numSamples: 32,
      sampleRate: 8,
      tStart: 0,
      window: 'rect',
      zeroPadFactor: 1,
      centered: true,
      scaleByDt: true,
    }),
    non_bin_cos: makeDft({
      domain: 'ct',
      expression: 'cos(2 * pi * 5.5 * t)',
      numSamples: 32,
      sampleRate: 32,
      tStart: 0,
      window: 'rect',
      zeroPadFactor: 1,
      centered: true,
    }),
    short_dt_hann: makeDft({
      domain: 'dt',
      expression: 'delta(n) - 2*delta(n - 1) + 0.5*delta(n - 3)',
      numSamples: 15,
      nStart: 0,
      window: 'hann',
      zeroPadFactor: 1,
      centered: true,
    }),
    complex_odd_zp: makeDft({
      domain: 'dt',
      expression: 'exp(j * 1.2 * n) * (u(n) - u(n - 8))',
      numSamples: 17,
      nStart: 0,
      window: 'rect',
      zeroPadFactor: 3,
      centered: true,
    }),
  },
  ctft: {
    rect_pulse: makeCtft({
      expression: 'rect(t / 2)',
      tMin: -4,
      tMax: 4,
      numSamples: 801,
      freqUnit: 'hz',
      fMin: -5,
      fMax: 5,
      numFreqPoints: 201,
    }),
    exp_causal: makeCtft({
      expression: 'exp(-t) * u(t)',
      tMin: -2,
      tMax: 10,
      numSamples: 1201,
      freqUnit: 'hz',
      fMin: -4,
      fMax: 4,
      numFreqPoints: 201,
    }),
    non_bin_cos_windowed: makeCtft({
      expression: 'cos(2 * pi * 2.3 * t) * rect(t / 4)',
      tMin: -4,
      tMax: 4,
      numSamples: 1001,
      freqUnit: 'hz',
      fMin: -5,
      fMax: 5,
      numFreqPoints: 201,
    }),
    complex_modulated_gauss: makeCtft({
      expression: 'exp(-t^2) * exp(j * 2 * pi * 1.5 * t)',
      tMin: -4,
      tMax: 4,
      numSamples: 1001,
      freqUnit: 'hz',
      fMin: -5,
      fMax: 5,
      numFreqPoints: 201,
    }),
  },
  dtft: {
    short_dt_seq: makeDtft({
      expression: 'delta(n) + 2*delta(n - 1) - delta(n - 2) + 0.5*delta(n - 4)',
      nMin: -2,
      nMax: 8,
      freqUnit: 'rad',
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      numFreqPoints: 201,
    }),
    exp_dt_causal: makeDtft({
      expression: 'exp(-0.4 * n) * u(n)',
      nMin: 0,
      nMax: 40,
      freqUnit: 'rad',
      omegaMin: -2 * Math.PI,
      omegaMax: 2 * Math.PI,
      numFreqPoints: 201,
    }),
    non_bin_cos_dt: makeDtft({
      expression: 'cos(1.37 * n)',
      nMin: -10,
      nMax: 10,
      freqUnit: 'rad',
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      numFreqPoints: 201,
    }),
    complex_dt_exp: makeDtft({
      expression: '0.8^n * exp(j * 0.9 * n) * u(n)',
      nMin: 0,
      nMax: 30,
      freqUnit: 'rad',
      omegaMin: -Math.PI,
      omegaMax: Math.PI,
      numFreqPoints: 201,
    }),
  },
  convolution: {
    ct_rect_rect: makeConv({
      domain: 'ct',
      xExpression: 'rect(t)',
      hExpression: 'rect(t)',
      tMin: -2,
      tMax: 2,
      tauMin: -3,
      tauMax: 3,
      ctGridSteps: 800,
      ctOutSteps: 81,
    }),
    ct_exp_step: makeConv({
      domain: 'ct',
      xExpression: 'exp(-t) * u(t)',
      hExpression: 'u(t)',
      tMin: -1,
      tMax: 4,
      tauMin: -2,
      tauMax: 6,
      ctGridSteps: 800,
      ctOutSteps: 51,
    }),
    dt_short_seq: makeConv({
      domain: 'dt',
      xExpression: 'delta(n) + 2*delta(n - 1) - delta(n - 2)',
      hExpression: 'delta(n) + 0.5*delta(n - 1) + 0.25*delta(n - 2)',
      nMin: -1,
      nMax: 7,
      kMin: -2,
      kMax: 8,
    }),
    ct_complex_gauss_cos: makeConv({
      domain: 'ct',
      xExpression: 'exp(-t^2) * exp(j * 3 * t)',
      hExpression: 'cos(2 * pi * 1.15 * t) * rect(t / 2)',
      tMin: -3,
      tMax: 3,
      tauMin: -4,
      tauMax: 4,
      ctGridSteps: 800,
      ctOutSteps: 61,
    }),
    dt_complex_seq: makeConv({
      domain: 'dt',
      xExpression: 'exp(j * 0.8 * n) * (u(n) - u(n - 5))',
      hExpression: '(0.6^n) * (u(n) - u(n - 4))',
      nMin: -1,
      nMax: 10,
      kMin: -1,
      kMax: 10,
    }),
  },
};

process.stdout.write(JSON.stringify(payload));
