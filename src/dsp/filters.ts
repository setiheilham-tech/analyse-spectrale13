import { fftArbitrary } from './fft';

export type FilterTopology = 'butterworth-4' | 'butterworth-2' | 'rc-1' | 'ideal-lpf';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designButterworthBiquad(fc: number, fs: number, q: number): BiquadCoeffs {
  const omega = 2 * Math.PI * Math.min(fc, fs * 0.49);
  const T = 1 / fs;
  // Pre-warped analog cutoff
  const K = Math.tan((omega * T) / 2);
  const K2 = K * K;
  const norm = 1 / (1 + K / q + K2);

  return {
    b0: K2 * norm,
    b1: 2 * K2 * norm,
    b2: K2 * norm,
    a1: 2 * (K2 - 1) * norm,
    a2: (1 - K / q + K2) * norm,
  };
}

function applyBiquad(input: Float64Array, c: BiquadCoeffs): Float64Array {
  const out = new Float64Array(input.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;

  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Applies a real IIR or ideal Low-Pass Filter to the input signal.
 * Matches LabVIEW's "LPF real" progressive attenuation behavior around fc.
 */
export function applyLowPassFilter(
  samples: Float64Array,
  fs: number,
  fc: number,
  topology: FilterTopology = 'butterworth-4'
): Float64Array {
  if (samples.length === 0 || fs <= 0) return new Float64Array(samples);
  if (fc >= fs * 0.495) return new Float64Array(samples);
  const safeFc = Math.max(0.5, fc);

  if (topology === 'ideal-lpf') {
    const n = samples.length;
    const { re, im } = fftArbitrary(samples);
    const df = fs / n;
    for (let k = 0; k < n; k++) {
      const freq = k <= n / 2 ? k * df : (n - k) * df;
      if (freq > safeFc) {
        re[k] = 0;
        im[k] = 0;
      }
    }
    const inv = fftArbitrary(re, im, true);
    return inv.re;
  }

  if (topology === 'rc-1') {
    const rc = 1 / (2 * Math.PI * safeFc);
    const dt = 1 / fs;
    const alpha = dt / (rc + dt);
    const out = new Float64Array(samples.length);
    out[0] = alpha * samples[0];
    for (let i = 1; i < samples.length; i++) {
      out[i] = out[i - 1] + alpha * (samples[i] - out[i - 1]);
    }
    return out;
  }

  if (topology === 'butterworth-2') {
    const bq = designButterworthBiquad(safeFc, fs, Math.SQRT1_2);
    return applyBiquad(samples, bq);
  }

  // 4th-order Butterworth: cascade two 2nd-order sections with exact pole Q factors
  const q1 = 1 / (2 * Math.cos(Math.PI / 8)); // 0.541196
  const q2 = 1 / (2 * Math.cos((3 * Math.PI) / 8)); // 1.306563
  const stage1 = applyBiquad(samples, designButterworthBiquad(safeFc, fs, q1));
  return applyBiquad(stage1, designButterworthBiquad(safeFc, fs, q2));
}

/**
 * Computes theoretical filter magnitude response |H(f)| in linear scale for overlay display.
 */
export function computeFilterMagnitudeResponse(
  frequencies: Float64Array,
  fc: number,
  topology: FilterTopology
): Float64Array {
  const resp = new Float64Array(frequencies.length);
  const safeFc = Math.max(0.5, fc);

  for (let i = 0; i < frequencies.length; i++) {
    const f = frequencies[i];
    const ratio = f / safeFc;
    if (topology === 'ideal-lpf') {
      resp[i] = f <= safeFc ? 1 : 0;
    } else if (topology === 'rc-1') {
      resp[i] = 1 / Math.sqrt(1 + ratio * ratio);
    } else if (topology === 'butterworth-2') {
      resp[i] = 1 / Math.sqrt(1 + Math.pow(ratio, 4));
    } else {
      resp[i] = 1 / Math.sqrt(1 + Math.pow(ratio, 8));
    }
  }
  return resp;
}
