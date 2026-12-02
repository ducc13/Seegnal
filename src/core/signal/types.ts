import type { DiracImpulse, ParseErrorWithHint, SignalDomain } from '../math/parser';

export interface SignalParameter {
  name: string;
  label?: string;
  value: number;
  min: number;
  max: number;
  step: number;
}

export interface SignalMetadata {
  title?: string;
  latex?: string;
  whatsHappening?: string;
  why?: string;
  whatToNotice?: string;
  misconception?: string;
}

export interface SignalDefinition {
  id: string;
  name: string;
  domain: SignalDomain;
  expression: string;
  tMin: number;
  tMax: number;
  numSamples: number;
  nMin: number;
  nMax: number;
  params: SignalParameter[];
  metadata?: SignalMetadata;
}

export interface EvaluatedSignal {
  definition: SignalDefinition;
  xValues: number[];
  re: number[];
  im: number[];
  diracs: DiracImpulse[];
  discontinuityIndices: number[];
  isComplex: boolean;
  warnings: string[];
  cappedSampleCount: boolean;
  effectiveSampleRate?: number;
  error?: ParseErrorWithHint;
}
