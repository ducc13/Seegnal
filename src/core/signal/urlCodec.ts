import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../math/conventions';
import type { ConvolutionConfig } from './convolution';
import type { CtftConfig, FrequencyUnit, SpectrumDisplayMode } from './ctft';
import {
  MAX_DFT_FFT_SIZE,
  type DftConfig,
  type DftDisplayMode,
  type MagScaleMode,
  type WindowKind,
} from './dft';
import type { DtftConfig, DtftDisplayMode, DtftFreqUnit } from './dtft';
import type { FourierSeriesConfig, SpectrumBasisMode } from './fourierSeries';
import type { LtiPropertyTab, LtiSystemConfig } from './lti';
import type { ReconstructionKind, SamplingConfig } from './sampling';
import type { SignalsLabConfig, SignalsLabTab } from './signalsLab';
import type { SignalDefinition, SignalParameter } from './types';
import type { PoleZeroEntry, RocMode, ZTransformConfig } from './ztransform';

interface EncodedSignalPayload {
  d: 'ct' | 'dt';
  e: string;
  t0?: number;
  t1?: number;
  ns?: number;
  n0?: number;
  n1?: number;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

interface EncodedConvolutionPayload {
  d: 'ct' | 'dt';
  x: string;
  h: string;
  t0?: number;
  t1?: number;
  u0?: number;
  u1?: number;
  n0?: number;
  n1?: number;
  k0?: number;
  k1?: number;
  cur?: number;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeSignalToQuery(def: SignalDefinition): string {
  const payload: EncodedSignalPayload = {
    d: def.domain,
    e: def.expression,
    t0: def.tMin,
    t1: def.tMax,
    ns: def.numSamples,
    n0: def.nMin,
    n1: def.nMax,
    p: def.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `s=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeSignalFromQuery(search: string): Partial<SignalDefinition> | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('s');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedSignalPayload;
    if (!raw || (raw.d !== 'ct' && raw.d !== 'dt') || typeof raw.e !== 'string') {
      return null;
    }

    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: typeof item.mn === 'number' ? item.mn : -10,
            max: typeof item.mx === 'number' ? item.mx : 10,
            step: typeof item.st === 'number' && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      domain: raw.d,
      expression: raw.e,
      ...(typeof raw.t0 === 'number' ? { tMin: raw.t0 } : {}),
      ...(typeof raw.t1 === 'number' ? { tMax: raw.t1 } : {}),
      ...(typeof raw.ns === 'number' ? { numSamples: raw.ns } : {}),
      ...(typeof raw.n0 === 'number' ? { nMin: raw.n0 } : {}),
      ...(typeof raw.n1 === 'number' ? { nMax: raw.n1 } : {}),
      params: decodedParams,
    };
  } catch {
    return null;
  }
}

export function encodeConvolutionToQuery(cfg: ConvolutionConfig, cursor?: number): string {
  const payload: EncodedConvolutionPayload = {
    d: cfg.domain,
    x: cfg.xExpression,
    h: cfg.hExpression,
    t0: cfg.tMin,
    t1: cfg.tMax,
    u0: cfg.tauMin,
    u1: cfg.tauMax,
    n0: cfg.nMin,
    n1: cfg.nMax,
    k0: cfg.kMin,
    k1: cfg.kMax,
    ...(typeof cursor === 'number' && Number.isFinite(cursor) ? { cur: Number(cursor.toFixed(4)) } : {}),
  };
  return `c=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeConvolutionFromQuery(
  search: string
): { config: Partial<ConvolutionConfig>; cursor?: number } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('c');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedConvolutionPayload;
    if (
      !raw ||
      (raw.d !== 'ct' && raw.d !== 'dt') ||
      typeof raw.x !== 'string' ||
      typeof raw.h !== 'string' ||
      raw.x.length > MAX_EXPR_LENGTH ||
      raw.h.length > MAX_EXPR_LENGTH
    ) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    return {
      config: {
        domain: raw.d,
        xExpression: raw.x,
        hExpression: raw.h,
        ...(fin(raw.t0) ? { tMin: raw.t0 } : {}),
        ...(fin(raw.t1) ? { tMax: raw.t1 } : {}),
        ...(fin(raw.u0) ? { tauMin: raw.u0 } : {}),
        ...(fin(raw.u1) ? { tauMax: raw.u1 } : {}),
        ...(fin(raw.n0) ? { nMin: raw.n0 } : {}),
        ...(fin(raw.n1) ? { nMax: raw.n1 } : {}),
        ...(fin(raw.k0) ? { kMin: raw.k0 } : {}),
        ...(fin(raw.k1) ? { kMax: raw.k1 } : {}),
      },
      ...(fin(raw.cur) ? { cursor: raw.cur } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedCtftPayload {
  e: string;
  t0?: number;
  t1?: number;
  ns?: number;
  fu?: FrequencyUnit;
  f0?: number;
  f1?: number;
  dm?: SpectrumDisplayMode;
  an?: boolean;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeCtftToQuery(
  cfg: CtftConfig,
  displayMode?: SpectrumDisplayMode,
  showAnalytic?: boolean
): string {
  const payload: EncodedCtftPayload = {
    e: cfg.expression,
    t0: cfg.tMin,
    t1: cfg.tMax,
    ns: cfg.numSamples,
    fu: cfg.freqUnit,
    f0: cfg.fMin,
    f1: cfg.fMax,
    ...(displayMode ? { dm: displayMode } : {}),
    ...(typeof showAnalytic === 'boolean' ? { an: showAnalytic } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `ft=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeCtftFromQuery(
  search: string
): { config: Partial<CtftConfig>; displayMode?: SpectrumDisplayMode; showAnalytic?: boolean } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('ft');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedCtftPayload;
    if (!raw || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        expression: raw.e,
        ...(fin(raw.t0) ? { tMin: raw.t0 } : {}),
        ...(fin(raw.t1) ? { tMax: raw.t1 } : {}),
        ...(fin(raw.ns) ? { numSamples: Math.max(100, Math.min(MAX_SAMPLES, Math.floor(raw.ns))) } : {}),
        ...(raw.fu === 'hz' || raw.fu === 'omega' ? { freqUnit: raw.fu } : {}),
        ...(fin(raw.f0) ? { fMin: raw.f0 } : {}),
        ...(fin(raw.f1) ? { fMax: raw.f1 } : {}),
        params: decodedParams,
      },
      ...(raw.dm === 'mag-phase' || raw.dm === 're-im' ? { displayMode: raw.dm } : {}),
      ...(typeof raw.an === 'boolean' ? { showAnalytic: raw.an } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedDftPayload {
  d: 'ct' | 'dt';
  e: string;
  n: number;
  fs?: number;
  t0?: number;
  n0?: number;
  w?: WindowKind;
  zp?: number;
  ctr?: boolean;
  dt?: boolean;
  dm?: DftDisplayMode;
  ms?: MagScaleMode;
  env?: boolean;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeDftToQuery(
  cfg: DftConfig,
  displayMode?: DftDisplayMode,
  magScale?: MagScaleMode,
  showEnvelope?: boolean
): string {
  const payload: EncodedDftPayload = {
    d: cfg.domain,
    e: cfg.expression,
    n: cfg.numSamples,
    fs: cfg.sampleRate,
    t0: cfg.tStart,
    n0: cfg.nStart,
    w: cfg.window,
    zp: cfg.zeroPadFactor,
    ctr: cfg.centered,
    dt: cfg.scaleByDt,
    ...(displayMode ? { dm: displayMode } : {}),
    ...(magScale ? { ms: magScale } : {}),
    ...(typeof showEnvelope === 'boolean' ? { env: showEnvelope } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `dft=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeDftFromQuery(
  search: string
): {
  config: Partial<DftConfig>;
  displayMode?: DftDisplayMode;
  magScale?: MagScaleMode;
  showEnvelope?: boolean;
} | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('dft');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedDftPayload;
    if (!raw || (raw.d !== 'ct' && raw.d !== 'dt') || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const validWin = (w: unknown): w is WindowKind =>
      w === 'rect' || w === 'hann' || w === 'hamming' || w === 'blackman';

    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        domain: raw.d,
        expression: raw.e,
        ...(fin(raw.n) ? { numSamples: Math.max(4, Math.min(MAX_DFT_FFT_SIZE, Math.floor(raw.n))) } : {}),
        ...(fin(raw.fs) && raw.fs > 0 ? { sampleRate: raw.fs } : {}),
        ...(fin(raw.t0) ? { tStart: raw.t0 } : {}),
        ...(fin(raw.n0) ? { nStart: Math.round(raw.n0) } : {}),
        ...(validWin(raw.w) ? { window: raw.w } : {}),
        ...(fin(raw.zp) ? { zeroPadFactor: Math.max(1, Math.min(8, Math.floor(raw.zp))) } : {}),
        ...(typeof raw.ctr === 'boolean' ? { centered: raw.ctr } : {}),
        ...(typeof raw.dt === 'boolean' ? { scaleByDt: raw.dt } : {}),
        params: decodedParams,
      },
      ...(raw.dm === 'mag-phase' || raw.dm === 're-im' ? { displayMode: raw.dm } : {}),
      ...(raw.ms === 'linear' || raw.ms === 'db' ? { magScale: raw.ms } : {}),
      ...(typeof raw.env === 'boolean' ? { showEnvelope: raw.env } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedSamplingPayload {
  e: string;
  fs?: number;
  t0?: number;
  t1?: number;
  fv?: number;
  rc?: ReconstructionKind;
  sx?: boolean;
  sh?: boolean;
  sr?: boolean;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeSamplingToQuery(
  cfg: SamplingConfig,
  showOriginal?: boolean,
  showReconstructed?: boolean,
  showReplicas?: boolean
): string {
  const payload: EncodedSamplingPayload = {
    e: cfg.expression,
    fs: cfg.sampleRate,
    t0: cfg.tMin,
    t1: cfg.tMax,
    fv: cfg.fViewMax,
    rc: cfg.reconstruction,
    ...(typeof showOriginal === 'boolean' ? { sx: showOriginal } : {}),
    ...(typeof showReconstructed === 'boolean' ? { sh: showReconstructed } : {}),
    ...(typeof showReplicas === 'boolean' ? { sr: showReplicas } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `smp=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeSamplingFromQuery(
  search: string
): {
  config: Partial<SamplingConfig>;
  showOriginal?: boolean;
  showReconstructed?: boolean;
  showReplicas?: boolean;
} | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('smp');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedSamplingPayload;
    if (!raw || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const validRec = (r: unknown): r is ReconstructionKind =>
      r === 'sinc' || r === 'zoh' || r === 'foh';

    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        expression: raw.e,
        ...(fin(raw.fs) && raw.fs > 0 ? { sampleRate: raw.fs } : {}),
        ...(fin(raw.t0) ? { tMin: raw.t0 } : {}),
        ...(fin(raw.t1) ? { tMax: raw.t1 } : {}),
        ...(fin(raw.fv) && raw.fv > 0 ? { fViewMax: raw.fv } : {}),
        ...(validRec(raw.rc) ? { reconstruction: raw.rc } : {}),
        params: decodedParams,
      },
      ...(typeof raw.sx === 'boolean' ? { showOriginal: raw.sx } : {}),
      ...(typeof raw.sh === 'boolean' ? { showReconstructed: raw.sh } : {}),
      ...(typeof raw.sr === 'boolean' ? { showReplicas: raw.sr } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedDtftPayload {
  e: string;
  n0?: number;
  n1?: number;
  fu?: DtftFreqUnit;
  w0?: number;
  w1?: number;
  dm?: DtftDisplayMode;
  an?: boolean;
  dft?: boolean;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeDtftToQuery(
  cfg: DtftConfig,
  displayMode?: DtftDisplayMode,
  showAnalytic?: boolean,
  showDftOverlay?: boolean
): string {
  const payload: EncodedDtftPayload = {
    e: cfg.expression,
    n0: cfg.nMin,
    n1: cfg.nMax,
    fu: cfg.freqUnit,
    w0: cfg.omegaMin,
    w1: cfg.omegaMax,
    ...(displayMode ? { dm: displayMode } : {}),
    ...(typeof showAnalytic === 'boolean' ? { an: showAnalytic } : {}),
    ...(typeof showDftOverlay === 'boolean' ? { dft: showDftOverlay } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `dtft=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeDtftFromQuery(
  search: string
): {
  config: Partial<DtftConfig>;
  displayMode?: DtftDisplayMode;
  showAnalytic?: boolean;
  showDftOverlay?: boolean;
} | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('dtft');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedDtftPayload;
    if (!raw || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        expression: raw.e,
        ...(fin(raw.n0) ? { nMin: Math.round(raw.n0) } : {}),
        ...(fin(raw.n1) ? { nMax: Math.round(raw.n1) } : {}),
        ...(raw.fu === 'rad' || raw.fu === 'cycles' ? { freqUnit: raw.fu } : {}),
        ...(fin(raw.w0) ? { omegaMin: raw.w0 } : {}),
        ...(fin(raw.w1) ? { omegaMax: raw.w1 } : {}),
        params: decodedParams,
      },
      ...(raw.dm === 'mag-phase' || raw.dm === 're-im' ? { displayMode: raw.dm } : {}),
      ...(typeof raw.an === 'boolean' ? { showAnalytic: raw.an } : {}),
      ...(typeof raw.dft === 'boolean' ? { showDftOverlay: raw.dft } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedZPayload {
  k: number;
  z: Array<{ r: number; i: number; c?: boolean }>;
  p: Array<{ r: number; i: number; c?: boolean }>;
  rm: RocMode;
  ri?: number;
  n0?: number;
  n1?: number;
  db?: boolean;
}

export function encodeZTransformToQuery(cfg: ZTransformConfig, showDb?: boolean): string {
  const payload: EncodedZPayload = {
    k: cfg.gain,
    z: cfg.zeros.map((e) => ({
      r: Number(e.re.toFixed(4)),
      i: Number(e.im.toFixed(4)),
      ...(e.conjugatePair ? { c: true } : {}),
    })),
    p: cfg.poles.map((e) => ({
      r: Number(e.re.toFixed(4)),
      i: Number(e.im.toFixed(4)),
      ...(e.conjugatePair ? { c: true } : {}),
    })),
    rm: cfg.rocMode,
    ri: cfg.rocRingIndex,
    n0: cfg.nMin,
    n1: cfg.nMax,
    ...(typeof showDb === 'boolean' ? { db: showDb } : {}),
  };
  return `zt=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeZTransformFromQuery(
  search: string
): { config: Partial<ZTransformConfig>; showDb?: boolean } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('zt');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedZPayload;
    if (!raw || typeof raw.k !== 'number' || !Array.isArray(raw.z) || !Array.isArray(raw.p)) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const mapList = (list: EncodedZPayload['z'], prefix: string): PoleZeroEntry[] =>
      list
        .slice(0, 16)
        .filter((e) => e && fin(e.r) && fin(e.i))
        .map((e, idx) => ({
          id: `${prefix}${idx + 1}`,
          re: e.r,
          im: e.i,
          conjugatePair: Boolean(e.c),
        }));

    return {
      config: {
        gain: fin(raw.k) ? raw.k : 1,
        zeros: mapList(raw.z, 'zz'),
        poles: mapList(raw.p, 'zp'),
        ...(raw.rm === 'causal' || raw.rm === 'anticausal' || raw.rm === 'two-sided'
          ? { rocMode: raw.rm }
          : {}),
        ...(fin(raw.ri) ? { rocRingIndex: Math.max(0, Math.floor(raw.ri)) } : {}),
        ...(fin(raw.n0) ? { nMin: Math.round(raw.n0) } : {}),
        ...(fin(raw.n1) ? { nMax: Math.round(raw.n1) } : {}),
      },
      ...(typeof raw.db === 'boolean' ? { showDb: raw.db } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedFourierSeriesPayload {
  e: string;
  T?: number;
  t0?: number;
  N?: number;
  cy?: number;
  bm?: SpectrumBasisMode;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeFourierSeriesToQuery(
  cfg: FourierSeriesConfig,
  basisMode?: SpectrumBasisMode
): string {
  const payload: EncodedFourierSeriesPayload = {
    e: cfg.expression,
    T: cfg.period,
    t0: cfg.tStart,
    N: cfg.harmonics,
    cy: cfg.displayPeriods,
    ...(basisMode ? { bm: basisMode } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `fser=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeFourierSeriesFromQuery(
  search: string
): { config: Partial<FourierSeriesConfig>; basisMode?: SpectrumBasisMode } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('fser');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedFourierSeriesPayload;
    if (!raw || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        expression: raw.e,
        ...(fin(raw.T) && raw.T > 0 ? { period: raw.T } : {}),
        ...(fin(raw.t0) ? { tStart: raw.t0 } : {}),
        ...(fin(raw.N) ? { harmonics: Math.max(1, Math.min(60, Math.round(raw.N))) } : {}),
        ...(fin(raw.cy) ? { displayPeriods: Math.max(1, Math.min(6, Math.round(raw.cy))) } : {}),
        params: decodedParams,
      },
      ...(raw.bm === 'complex' || raw.bm === 'trig' ? { basisMode: raw.bm } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedLtiPayload {
  d: 'ct' | 'dt';
  r: string;
  s?: number;
  t?: LtiPropertyTab;
}

export function encodeLtiToQuery(cfg: LtiSystemConfig, activeTab?: LtiPropertyTab): string {
  const payload: EncodedLtiPayload = {
    d: cfg.domain,
    r: cfg.rule,
    s: cfg.shiftAmount,
    ...(activeTab ? { t: activeTab } : {}),
  };
  return `lti=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeLtiFromQuery(
  search: string
): { config: Partial<LtiSystemConfig>; activeTab?: LtiPropertyTab } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('lti');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedLtiPayload;
    if (!raw || (raw.d !== 'ct' && raw.d !== 'dt') || typeof raw.r !== 'string' || raw.r.length > MAX_EXPR_LENGTH) {
      return null;
    }
    const validTab = (t: unknown): t is LtiPropertyTab =>
      t === 'linearity' || t === 'time-invariance' || t === 'causality' || t === 'memory' || t === 'stability';
    return {
      config: {
        domain: raw.d,
        rule: raw.r,
        ...(typeof raw.s === 'number' && Number.isFinite(raw.s) ? { shiftAmount: raw.s } : {}),
      },
      ...(validTab(raw.t) ? { activeTab: raw.t } : {}),
    };
  } catch {
    return null;
  }
}

interface EncodedSignalsLabPayload {
  d: 'ct' | 'dt';
  e: string;
  hs?: number;
  a?: number;
  b?: number;
  t?: SignalsLabTab;
  p?: Array<{ n: string; v: number; mn: number; mx: number; st: number; l?: string }>;
}

export function encodeSignalsLabToQuery(
  cfg: SignalsLabConfig,
  tab?: SignalsLabTab
): string {
  const payload: EncodedSignalsLabPayload = {
    d: cfg.domain,
    e: cfg.expression,
    hs: cfg.halfSpan,
    a: cfg.scaleA,
    b: cfg.shiftB,
    ...(tab ? { t: tab } : {}),
    p: cfg.params.map((p) => ({
      n: p.name,
      v: p.value,
      mn: p.min,
      mx: p.max,
      st: p.step,
      ...(p.label ? { l: p.label } : {}),
    })),
  };
  return `siglab=${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeSignalsLabFromQuery(
  search: string
): { config: Partial<SignalsLabConfig>; tab?: SignalsLabTab } | null {
  try {
    const query = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(query);
    const encoded = params.get('siglab');
    if (!encoded) return null;

    const raw = JSON.parse(fromBase64Url(encoded)) as EncodedSignalsLabPayload;
    if (!raw || (raw.d !== 'ct' && raw.d !== 'dt') || typeof raw.e !== 'string' || raw.e.length > MAX_EXPR_LENGTH) {
      return null;
    }

    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const validTab = (t: unknown): t is SignalsLabTab =>
      t === 'even-odd' || t === 'transform' || t === 'energy-power';

    const decodedParams: SignalParameter[] = Array.isArray(raw.p)
      ? raw.p
          .filter((item) => item && typeof item.n === 'string' && typeof item.v === 'number')
          .map((item) => ({
            name: item.n,
            label: item.l,
            value: item.v,
            min: fin(item.mn) ? item.mn : -10,
            max: fin(item.mx) ? item.mx : 10,
            step: fin(item.st) && item.st > 0 ? item.st : 0.1,
          }))
      : [];

    return {
      config: {
        domain: raw.d,
        expression: raw.e,
        ...(fin(raw.hs) && raw.hs > 0 ? { halfSpan: raw.hs } : {}),
        ...(fin(raw.a) ? { scaleA: raw.a } : {}),
        ...(fin(raw.b) ? { shiftB: raw.b } : {}),
        params: decodedParams,
      },
      ...(validTab(raw.t) ? { tab: raw.t } : {}),
    };
  } catch {
    return null;
  }
}
