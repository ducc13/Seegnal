export interface AudioSynthesisOptions {
  xValues: number[];
  samples: number[];
  domain: 'ct' | 'dt';
  /** Optional physical sampling / reference rate in Hz (used to pick shared time-compression). */
  referenceFreqHz?: number;
  /** Lock a specific time-compression multiplier across A/B signals (e.g. original vs. aliased). */
  forcedTimeScale?: number;
  durationSec?: number;
  audioRate?: number;
}

export interface AudioSynthesisResult {
  buffer: Float32Array;
  sampleRate: number;
  timeScale: number;
  dominantHz: number;
  peak: number;
}

const TIME_SCALE_CANDIDATES = [1, 25, 50, 100, 120, 150, 200, 250, 400];

/** Estimates dominant oscillation frequency from AC zero-crossings over the plotted window. */
export function estimateDominantHz(xValues: number[], samples: number[], domain: 'ct' | 'dt'): number {
  const n = Math.min(xValues.length, samples.length);
  if (n < 4) return 0;

  let sum = 0;
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(samples[i])) {
      sum += samples[i];
      validCount++;
    }
  }
  if (validCount < 4) return 0;
  const mean = sum / validCount;

  let upwardCrossings = 0;
  let prev = Number.isFinite(samples[0]) ? samples[0] - mean : 0;
  for (let i = 1; i < n; i++) {
    const cur = Number.isFinite(samples[i]) ? samples[i] - mean : 0;
    if (prev <= 0 && cur > 0) upwardCrossings++;
    prev = cur;
  }

  const span = Math.abs(xValues[n - 1] - xValues[0]);
  if (span <= 1e-9 || upwardCrossings === 0) return 0;

  if (domain === 'dt') {
    // Normalize DT pattern repetitions into an audible cycle rate (~200 Hz base)
    return (upwardCrossings / Math.max(1, n)) * 200;
  }
  return upwardCrossings / span;
}

/** Picks an integer time-compression factor so sub-audible textbook waveforms (0.5–10 Hz) land in a comfortable ~180–440 Hz ear range. */
export function computeRecommendedTimeScale(estimatedHz: number, referenceRateHz?: number): number {
  const ref = Math.max(estimatedHz, referenceRateHz ? referenceRateHz * 0.45 : 0);
  if (ref >= 45) return 1;
  const basis = estimatedHz > 0.15 ? estimatedHz : 1.5;
  for (const candidate of TIME_SCALE_CANDIDATES) {
    if (basis * candidate >= 180) return candidate;
  }
  return 400;
}

/**
 * Converts evaluated CT/DT arrays into a peak-normalized, click-free Float32Array PCM buffer.
 */
export function synthesizeAudioSamples(opts: AudioSynthesisOptions): AudioSynthesisResult {
  const audioRate = opts.audioRate ?? 44100;
  const durationSec = opts.durationSec ?? 1.35;
  const n = Math.min(opts.xValues.length, opts.samples.length);

  if (n < 2) {
    return { buffer: new Float32Array(0), sampleRate: audioRate, timeScale: 1, dominantHz: 0, peak: 0 };
  }

  let peak = 0;
  const clean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = opts.samples[i];
    if (Number.isFinite(v)) {
      clean[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
  }
  if (peak < 1e-8) {
    return { buffer: new Float32Array(0), sampleRate: audioRate, timeScale: 1, dominantHz: 0, peak: 0 };
  }

  const dominantHz = estimateDominantHz(opts.xValues, opts.samples, opts.domain);
  const timeScale =
    opts.forcedTimeScale && opts.forcedTimeScale > 0
      ? opts.forcedTimeScale
      : computeRecommendedTimeScale(dominantHz, opts.referenceFreqHz);

  const totalOut = Math.max(256, Math.round(durationSec * audioRate));
  const out = new Float32Array(totalOut);
  const tStart = opts.xValues[0];
  const tEnd = opts.xValues[n - 1];
  const span = Math.max(1e-6, tEnd - tStart);

  if (opts.domain === 'ct') {
    const loopLenSec = span / timeScale;
    const seamFadeSec = Math.min(0.004, loopLenSec * 0.08);
    for (let i = 0; i < totalOut; i++) {
      const u = i / audioRate;
      const localSec = u % loopLenSec;
      const tVirtual = tStart + localSec * timeScale;
      const pos = Math.min(n - 1.0001, Math.max(0, ((tVirtual - tStart) / span) * (n - 1)));
      const idx = Math.floor(pos);
      const frac = pos - idx;
      let val = clean[idx] + frac * (clean[idx + 1] - clean[idx]);

      // Gentle raised seam fade if loop length is >= 12 ms so non-periodic endpoints don't buzz
      if (seamFadeSec > 0.0005 && loopLenSec >= 0.012) {
        if (localSec < seamFadeSec) {
          val *= localSec / seamFadeSec;
        } else if (loopLenSec - localSec < seamFadeSec) {
          val *= (loopLenSec - localSec) / seamFadeSec;
        }
      }
      out[i] = val;
    }
  } else {
    // DT wavetable playback: hold discrete steps cleanly across a comfortable ~180 Hz cycle
    const cycleSamples = Math.max(n, Math.round(audioRate / 180));
    const stepSamples = Math.max(1, Math.round(cycleSamples / n));
    for (let i = 0; i < totalOut; i++) {
      const dtIdx = Math.floor((i % (stepSamples * n)) / stepSamples);
      out[i] = clean[Math.min(n - 1, dtIdx)];
    }
  }

  // Safe peak normalization (~0.22 max) + 20 ms fade-in / 30 ms fade-out envelope
  const fadeInCount = Math.min(Math.floor(totalOut * 0.2), Math.round(0.02 * audioRate));
  const fadeOutCount = Math.min(Math.floor(totalOut * 0.25), Math.round(0.03 * audioRate));
  let maxOut = 0;
  for (let i = 0; i < totalOut; i++) {
    maxOut = Math.max(maxOut, Math.abs(out[i]));
  }
  const scale = maxOut > 1e-8 ? 0.22 / maxOut : 0;

  for (let i = 0; i < totalOut; i++) {
    let env = 1;
    if (i < fadeInCount) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeInCount));
    } else if (i >= totalOut - fadeOutCount) {
      const rem = totalOut - 1 - i;
      env = 0.5 * (1 - Math.cos((Math.PI * rem) / fadeOutCount));
    }
    out[i] = out[i] * scale * env;
  }

  return { buffer: out, sampleRate: audioRate, timeScale, dominantHz, peak };
}

let sharedAudioCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let activeEndedTimer: number | null = null;

export function stopAudioPlayback(): void {
  if (activeEndedTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeEndedTimer);
    activeEndedTimer = null;
  }
  if (activeSource) {
    try {
      activeSource.onended = null;
      activeSource.stop();
      activeSource.disconnect();
    } catch {
      // Ignore already-stopped source errors
    }
    activeSource = null;
  }
}

export async function playSynthesizedAudio(
  opts: AudioSynthesisOptions,
  onEnded?: () => void
): Promise<{ started: boolean; timeScale: number; dominantHz: number; error?: string }> {
  stopAudioPlayback();

  if (typeof window === 'undefined') {
    return { started: false, timeScale: 1, dominantHz: 0, error: 'Audio playback requires a browser.' };
  }
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { started: false, timeScale: 1, dominantHz: 0, error: 'Web Audio API is unavailable in this browser.' };
  }

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      await sharedAudioCtx.resume();
    }

    const synth = synthesizeAudioSamples({ ...opts, audioRate: sharedAudioCtx.sampleRate });
    if (synth.buffer.length === 0) {
      return {
        started: false,
        timeScale: synth.timeScale,
        dominantHz: synth.dominantHz,
        error: 'Signal amplitude is zero over this window.',
      };
    }

    const audioBuf = sharedAudioCtx.createBuffer(1, synth.buffer.length, synth.sampleRate);
    audioBuf.copyToChannel(new Float32Array(synth.buffer), 0);

    const src = sharedAudioCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(sharedAudioCtx.destination);
    activeSource = src;

    const durationMs = Math.ceil((synth.buffer.length / synth.sampleRate) * 1000) + 60;
    src.onended = () => {
      if (activeSource === src) {
        activeSource = null;
        if (activeEndedTimer !== null) {
          window.clearTimeout(activeEndedTimer);
          activeEndedTimer = null;
        }
        onEnded?.();
      }
    };
    activeEndedTimer = window.setTimeout(() => {
      if (activeSource === src) {
        activeSource = null;
        activeEndedTimer = null;
        onEnded?.();
      }
    }, durationMs);

    src.start();
    return { started: true, timeScale: synth.timeScale, dominantHz: synth.dominantHz };
  } catch (err) {
    return {
      started: false,
      timeScale: 1,
      dominantHz: 0,
      error: err instanceof Error ? err.message : 'Unable to start audio playback.',
    };
  }
}
