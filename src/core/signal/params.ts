import type { SignalParameter } from './types';

/**
 * Substitutes parameter slider values directly into a signal expression so modules
 * without dynamic parameter sliders (such as Convolution or LTI Systems) receive a standalone formula.
 */
export function bakeSignalParams(expr: string, params: SignalParameter[]): string {
  let out = expr;
  for (const p of params) {
    const replacement = p.value < 0 ? `(${p.value})` : String(p.value);
    out = out.replace(new RegExp(`\\b${p.name}\\b`, 'g'), replacement);
  }
  return out;
}
