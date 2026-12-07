export type WindowType = 'rectangular' | 'hann' | 'hamming' | 'blackman';

export interface SpectrumResult {
  frequencies: Float64Array;
  magnitudes: Float64Array;
  phases: Float64Array;
  df: number;
  nyquist: number;
}

export interface SpectralPeak {
  frequency: number;
  amplitude: number;
  binIndex: number;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT.
 * re and im must have length equal to a power of 2.
 */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (sign * 2 * Math.PI) / size;
    const wStepRe = Math.cos(angleStep);
    const wStepIm = Math.sin(angleStep);

    for (let i = 0; i < n; i += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
        const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Exact O(N log N) FFT for any arbitrary length N (e.g. N=1000, N=10000)
 * using Bluestein's Chirp Z-Transform algorithm.
 */
export function fftArbitrary(
  inputRe: Float64Array,
  inputIm?: Float64Array,
  inverse = false
): { re: Float64Array; im: Float64Array } {
  const n = inputRe.length;
  if (n === 0) {
    return { re: new Float64Array(0), im: new Float64Array(0) };
  }

  // If already power of 2, run Radix-2 directly
  if ((n & (n - 1)) === 0) {
    const re = new Float64Array(inputRe);
    const im = inputIm ? new Float64Array(inputIm) : new Float64Array(n);
    fftRadix2(re, im, inverse);
    return { re, im };
  }

  // Bluestein's algorithm
  const m = nextPowerOfTwo(2 * n + 1);
  const cosTable = new Float64Array(n);
  const sinTable = new Float64Array(n);
  const sign = inverse ? 1 : -1;

  for (let i = 0; i < n; i++) {
    const angle = (sign * Math.PI * ((i * i) % (2 * n))) / n;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }

  const aRe = new Float64Array(m);
  const aIm = new Float64Array(m);
  const bRe = new Float64Array(m);
  const bIm = new Float64Array(m);

  for (let i = 0; i < n; i++) {
    const xr = inputRe[i];
    const xi = inputIm ? inputIm[i] : 0;
    aRe[i] = xr * cosTable[i] - xi * sinTable[i];
    aIm[i] = xr * sinTable[i] + xi * cosTable[i];
  }

  bRe[0] = cosTable[0];
  bIm[0] = -sinTable[0];
  for (let i = 1; i < n; i++) {
    bRe[i] = cosTable[i];
    bIm[i] = -sinTable[i];
    bRe[m - i] = cosTable[i];
    bIm[m - i] = -sinTable[i];
  }

  fftRadix2(aRe, aIm, false);
  fftRadix2(bRe, bIm, false);

  const cRe = new Float64Array(m);
  const cIm = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    cRe[i] = aRe[i] * bRe[i] - aIm[i] * bIm[i];
    cIm[i] = aRe[i] * bIm[i] + aIm[i] * bRe[i];
  }

  fftRadix2(cRe, cIm, true);

  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  const scale = inverse ? 1 / n : 1;

  for (let i = 0; i < n; i++) {
    outRe[i] = (cRe[i] * cosTable[i] - cIm[i] * sinTable[i]) * scale;
    outIm[i] = (cRe[i] * sinTable[i] + cIm[i] * cosTable[i]) * scale;
  }

  return { re: outRe, im: outIm };
}

export function getWindowCoefficients(n: number, windowType: WindowType): { coeffs: Float64Array; coherentGain: number } {
  const coeffs = new Float64Array(n);
  if (windowType === 'rectangular' || n <= 1) {
    coeffs.fill(1);
    return { coeffs, coherentGain: 1 };
  }

  let sum = 0;
  for (let i = 0; i < n; i++) {
    const ratio = i / (n - 1);
    let w = 1;
    if (windowType === 'hann') {
      w = 0.5 * (1 - Math.cos(2 * Math.PI * ratio));
    } else if (windowType === 'hamming') {
      w = 0.54 - 0.46 * Math.cos(2 * Math.PI * ratio);
    } else if (windowType === 'blackman') {
      w = 0.42 - 0.5 * Math.cos(2 * Math.PI * ratio) + 0.08 * Math.cos(4 * Math.PI * ratio);
    }
    coeffs[i] = w;
    sum += w;
  }

  return { coeffs, coherentGain: sum / n };
}

/**
 * Computes the unilateral (single-sided) amplitude spectrum |X(f)|
 * matching NI ELVISmx / LabVIEW DSA linear amplitude display.
 */
export function computeUnilateralSpectrum(
  samples: Float64Array,
  fs: number,
  windowType: WindowType = 'rectangular'
): SpectrumResult {
  const n = samples.length;
  if (n < 2 || fs <= 0) {
    return {
      frequencies: new Float64Array(0),
      magnitudes: new Float64Array(0),
      phases: new Float64Array(0),
      df: 0,
      nyquist: 0,
    };
  }

  const { coeffs, coherentGain } = getWindowCoefficients(n, windowType);
  const windowed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    windowed[i] = samples[i] * coeffs[i];
  }

  const { re, im } = fftArbitrary(windowed);
  const halfN = Math.floor(n / 2) + 1;
  const frequencies = new Float64Array(halfN);
  const magnitudes = new Float64Array(halfN);
  const phases = new Float64Array(halfN);
  const df = fs / n;
  const norm = n * coherentGain;

  for (let k = 0; k < halfN; k++) {
    frequencies[k] = k * df;
    const rawMag = Math.hypot(re[k], im[k]) / norm;
    const isNyquist = n % 2 === 0 && k === halfN - 1;
    magnitudes[k] = k === 0 || isNyquist ? rawMag : 2 * rawMag;
    phases[k] = Math.atan2(im[k], re[k]);
  }

  return {
    frequencies,
    magnitudes,
    phases,
    df,
    nyquist: fs / 2,
  };
}

/**
 * Extracts dominant local spectral peaks sorted by amplitude descending.
 */
export function extractSpectralPeaks(
  spectrum: SpectrumResult,
  minAmplitude = 0.02,
  maxPeaks = 12
): SpectralPeak[] {
  const { frequencies, magnitudes } = spectrum;
  const peaks: SpectralPeak[] = [];
  const len = magnitudes.length;

  for (let i = 0; i < len; i++) {
    const val = magnitudes[i];
    if (val < minAmplitude) continue;
    const prev = i > 0 ? magnitudes[i - 1] : -1;
    const next = i < len - 1 ? magnitudes[i + 1] : -1;
    if (val >= prev && val >= next) {
      peaks.push({
        frequency: frequencies[i],
        amplitude: val,
        binIndex: i,
      });
    }
  }

  peaks.sort((a, b) => b.amplitude - a.amplitude);
  return peaks.slice(0, maxPeaks);
}

/**
 * Theoretical apparent frequency after sampling (Shannon aliasing formula):
 * f_app = |f - k * fs| where k is nearest integer to f / fs.
 */
export function computeAliasedFrequency(f: number, fs: number): { apparentFreq: number; k: number; isAliased: boolean; isNyquistBoundary: boolean } {
  if (fs <= 0) return { apparentFreq: 0, k: 0, isAliased: true, isNyquistBoundary: false };
  const k = Math.round(f / fs);
  const apparentFreq = Math.abs(f - k * fs);
  const isNyquistBoundary = Math.abs(fs - 2 * f) < 1e-6;
  const isAliased = fs < 2 * f - 1e-6;
  return { apparentFreq, k, isAliased, isNyquistBoundary };
}
