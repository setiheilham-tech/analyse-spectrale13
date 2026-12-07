export type WaveformType = 'sine' | 'square' | 'triangle' | 'sawtooth';

export interface HarmonicComponent {
  rank: number;
  frequency: number;
  measuredAmplitude: number;
  theoreticalAmplitude: number;
  relativeErrorPct: number;
  phaseRad: number;
}

export interface SynthesisTerm {
  id: string;
  frequency: number;
  amplitude: number;
  phaseRad?: number;
}

export function generatePeriodicSignal(
  type: WaveformType,
  f0: number,
  amplitude: number,
  fs: number,
  numSamples: number
): { time: Float64Array; samples: Float64Array } {
  const time = new Float64Array(numSamples);
  const samples = new Float64Array(numSamples);
  const dt = 1 / fs;

  for (let n = 0; n < numSamples; n++) {
    const t = n * dt;
    time[n] = t;
    const phase = 2 * Math.PI * f0 * t;

    switch (type) {
      case 'sine':
        samples[n] = amplitude * Math.sin(phase);
        break;
      case 'square':
        samples[n] = Math.sin(phase) >= 0 ? amplitude : -amplitude;
        break;
      case 'triangle':
        samples[n] = ((2 * amplitude) / Math.PI) * Math.asin(Math.sin(phase));
        break;
      case 'sawtooth': {
        const cyc = f0 * t;
        samples[n] = 2 * amplitude * (cyc - Math.floor(0.5 + cyc));
        break;
      }
    }
  }

  return { time, samples };
}

export function getTheoreticalHarmonicAmplitude(
  type: WaveformType,
  amplitude: number,
  rank: number
): number {
  if (rank < 1) return 0;
  switch (type) {
    case 'sine':
      return rank === 1 ? amplitude : 0;
    case 'square':
      return rank % 2 === 1 ? (4 * amplitude) / (rank * Math.PI) : 0;
    case 'triangle':
      return rank % 2 === 1 ? (8 * amplitude) / (rank * rank * Math.PI * Math.PI) : 0;
    case 'sawtooth':
      return (2 * amplitude) / (rank * Math.PI);
  }
}

export function buildHarmonicComparisonTable(
  type: WaveformType,
  f0: number,
  amplitude: number,
  frequencies: Float64Array,
  magnitudes: Float64Array,
  maxHarmonics = 6
): HarmonicComponent[] {
  const rows: HarmonicComponent[] = [];
  if (frequencies.length < 2 || f0 <= 0) return rows;
  const df = frequencies[1] - frequencies[0];
  const nyquist = frequencies[frequencies.length - 1];

  let rank = 1;
  while (rows.length < maxHarmonics && rank <= 30) {
    const targetFreq = rank * f0;
    if (targetFreq > nyquist) break;

    const theoretical = getTheoreticalHarmonicAmplitude(type, amplitude, rank);
    if (theoretical > 0 || (type === 'sine' && rank === 1)) {
      const centerBin = Math.round(targetFreq / df);
      // Search ±2 bins for exact peak under discretization
      let bestBin = Math.max(0, Math.min(magnitudes.length - 1, centerBin));
      let bestMag = magnitudes[bestBin];
      for (let b = Math.max(0, centerBin - 2); b <= Math.min(magnitudes.length - 1, centerBin + 2); b++) {
        if (magnitudes[b] > bestMag) {
          bestMag = magnitudes[b];
          bestBin = b;
        }
      }

      const relErr = theoretical > 1e-9 ? ((bestMag - theoretical) / theoretical) * 100 : 0;
      const phaseSign =
        type === 'triangle' && rank % 4 === 3
          ? Math.PI
          : type === 'sawtooth' && rank % 2 === 0
            ? Math.PI
            : 0;

      rows.push({
        rank,
        frequency: Number(frequencies[bestBin].toFixed(2)),
        measuredAmplitude: bestMag,
        theoreticalAmplitude: theoretical,
        relativeErrorPct: relErr,
        phaseRad: phaseSign,
      });
    }
    rank++;
  }

  return rows;
}

export function synthesizeFourierSignal(
  terms: SynthesisTerm[],
  fs: number,
  numSamples: number
): { time: Float64Array; samples: Float64Array; peakValue: number; gibbsOvershootPct: number } {
  const time = new Float64Array(numSamples);
  const samples = new Float64Array(numSamples);
  const dt = 1 / fs;
  let peakValue = 0;

  for (let n = 0; n < numSamples; n++) {
    const t = n * dt;
    time[n] = t;
    let sum = 0;
    for (let k = 0; k < terms.length; k++) {
      const term = terms[k];
      if (term.amplitude !== 0 && term.frequency >= 0) {
        sum += term.amplitude * Math.sin(2 * Math.PI * term.frequency * t + (term.phaseRad ?? 0));
      }
    }
    samples[n] = sum;
    const absSum = Math.abs(sum);
    if (absSum > peakValue) peakValue = absSum;
  }

  // Approximate overshoot relative to first term's steady-state square amplitude (A_target ≈ A1 * pi / 4)
  const targetA = terms.length > 0 ? (terms[0].amplitude * Math.PI) / 4 : 1;
  const gibbsOvershootPct = targetA > 1e-6 ? Math.max(0, ((peakValue - targetA) / (2 * targetA)) * 100) : 0;

  return { time, samples, peakValue, gibbsOvershootPct };
}
