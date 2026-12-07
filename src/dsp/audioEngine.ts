// Client-side Web Audio API engine for signal playback, WAV export, and microphone capture

let sharedAudioCtx: AudioContext | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;

function getAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

export function stopActiveAudio(): void {
  if (activeSourceNode) {
    try {
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already-stopped source
    }
    activeSourceNode = null;
  }
}

/**
 * Plays a Float64Array signal through Web Audio API.
 * - Tiles short windows seamlessly to reach `targetDurationSec` (default 1.5s)
 * - Removes DC offset if desired or normalizes safely to 0.75 peak to avoid clipping
 * - Applies 15 ms fade-in / fade-out envelope
 */
export function playSignalAudio(
  samples: Float64Array,
  sampleRate: number,
  options?: {
    targetDurationSec?: number;
    playbackRateMultiplier?: number;
    removeDc?: boolean;
    onEnded?: () => void;
  }
): void {
  stopActiveAudio();
  if (samples.length === 0 || sampleRate <= 0) return;

  const ctx = getAudioContext();
  const targetDuration = options?.targetDurationSec ?? 1.6;
  const multiplier = options?.playbackRateMultiplier ?? 1;
  const effectiveRate = Math.max(8000, Math.min(96000, Math.round(sampleRate * multiplier)));
  const totalOutSamples = Math.max(samples.length, Math.round(effectiveRate * targetDuration));

  // Compute mean & max amplitude for safe normalization
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  const mean = options?.removeDc !== false ? sum / samples.length : 0;

  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i] - mean);
    if (v > maxAbs) maxAbs = v;
  }
  const scale = maxAbs > 1e-6 ? 0.72 / maxAbs : 0;

  const buffer = ctx.createBuffer(1, totalOutSamples, effectiveRate);
  const channel = buffer.getChannelData(0);
  const fadeSamples = Math.min(Math.floor(effectiveRate * 0.015), Math.floor(totalOutSamples / 6));

  for (let i = 0; i < totalOutSamples; i++) {
    const srcIdx = i % samples.length;
    let val = (samples[srcIdx] - mean) * scale;
    if (i < fadeSamples) {
      val *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (i >= totalOutSamples - fadeSamples) {
      const rem = totalOutSamples - 1 - i;
      val *= 0.5 * (1 - Math.cos((Math.PI * rem) / fadeSamples));
    }
    channel[i] = val;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => {
    if (activeSourceNode === source) {
      activeSourceNode = null;
    }
    options?.onEnded?.();
  };
  activeSourceNode = source;
  source.start();
}

/**
 * Exports a signal to a standard 16-bit PCM .wav file.
 */
export function exportSignalToWav(
  samples: Float64Array,
  sampleRate: number,
  filename: string,
  targetDurationSec = 1.5
): void {
  if (samples.length === 0 || sampleRate <= 0) return;
  const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate)));
  const totalSamples = Math.max(samples.length, Math.round(safeRate * targetDurationSec));

  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-6 ? 0.85 / maxAbs : 0;

  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  for (let i = 0; i < totalSamples; i++) {
    const val = Math.max(-1, Math.min(1, samples[i % samples.length] * scale));
    view.setInt16(44 + i * 2, Math.round(val * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Decodes an uploaded audio File (.wav, .mp3, .ogg, .webm) into mono Float64Array + sampleRate.
 */
export async function decodeAudioFile(file: File, maxDurationSec = 4): Promise<{ samples: Float64Array; sampleRate: number }> {
  const ctx = getAudioContext();
  const arrayBuf = await file.arrayBuffer();
  const decoded = await ctx.decodeAudioData(arrayBuf);
  const ch0 = decoded.getChannelData(0);
  const maxSamples = Math.min(ch0.length, Math.round(decoded.sampleRate * maxDurationSec));
  const out = new Float64Array(maxSamples);
  for (let i = 0; i < maxSamples; i++) {
    out[i] = ch0[i];
  }
  return { samples: out, sampleRate: decoded.sampleRate };
}

/**
 * Captures raw mono PCM audio from the user's microphone.
 */
export class MicrophoneCapture {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 44100;

  async start(onLevel?: (rms: number) => void): Promise<number> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Votre navigateur ne supporte pas l’enregistrement audio via microphone.');
    }
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new Ctx();
    this.sampleRate = this.audioCtx.sampleRate;
    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.processor = this.audioCtx.createScriptProcessor(2048, 1, 1);

    this.processor.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);

      if (onLevel) {
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        onLevel(Math.sqrt(sumSq / input.length));
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
    return this.sampleRate;
  }

  stop(): { samples: Float64Array; sampleRate: number } {
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }

    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Float64Array(totalLen);
    let offset = 0;
    for (const chunk of this.chunks) {
      for (let i = 0; i < chunk.length; i++) {
        out[offset + i] = chunk[i];
      }
      offset += chunk.length;
    }
    return { samples: out, sampleRate: this.sampleRate };
  }
}

export interface AudioHarmonicPeak {
  frequency: number;
  amplitude: number;
  phaseRad: number;
}

/**
 * Extracts the top N sinusoidal peaks (with exact phase) from an audio spectrum
 * so the sound can be resynthesized via Fourier sum of sinusoids.
 */
export function extractAudioFourierComponents(
  frequencies: Float64Array,
  magnitudes: Float64Array,
  phases: Float64Array,
  maxComponents = 15,
  minFreqHz = 50,
  maxFreqHz = 6000
): AudioHarmonicPeak[] {
  const candidates: AudioHarmonicPeak[] = [];
  for (let i = 1; i < magnitudes.length - 1; i++) {
    const f = frequencies[i];
    if (f < minFreqHz || f > maxFreqHz) continue;
    const m = magnitudes[i];
    if (m >= magnitudes[i - 1] && m >= magnitudes[i + 1] && m > 1e-5) {
      // Phase adjustment: FFT computes cos(wt + phi), convert to sin(wt + phi + pi/2)
      candidates.push({
        frequency: f,
        amplitude: m,
        phaseRad: phases[i] + Math.PI / 2,
      });
    }
  }
  candidates.sort((a, b) => b.amplitude - a.amplitude);
  return candidates.slice(0, maxComponents);
}
