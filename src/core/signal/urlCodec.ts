import type { SignalDefinition, SignalParameter } from './types';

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
