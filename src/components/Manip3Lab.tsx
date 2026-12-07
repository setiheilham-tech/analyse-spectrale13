import React, { useMemo, useState } from 'react';
import { ArrowRight, Download, FileSpreadsheet, RotateCcw, Sliders } from 'lucide-react';
import { computeUnilateralSpectrum, WindowType } from '../dsp/fft';
import { applyLowPassFilter, computeFilterMagnitudeResponse, FilterTopology } from '../dsp/filters';
import {
  buildHarmonicComparisonTable,
  generatePeriodicSignal,
  synthesizeFourierSignal,
  SynthesisTerm,
  WaveformType,
} from '../dsp/signals';
import { exportRowsToCsv, exportRowsToExcelHtml } from '../utils/exporters';
import { AudioSignalBar } from './AudioSignalBar';
import { SignalChart } from './SignalChart';

export type Manip3SubTab = 'fft' | 'synthesis' | 'lpf';

export interface Manip3State {
  subTab: Manip3SubTab;
  waveform: WaveformType;
  f0: number;
  amplitude: number;
  fs: number;
  numSamples: number;
  windowType: WindowType;
  fc: number;
  filterTopology: FilterTopology;
}

interface Manip3LabProps {
  state: Manip3State;
  onChange: (next: Manip3State) => void;
  isDark: boolean;
}

const WAVEFORM_LABELS: Record<WaveformType, string> = {
  square: 'Square Wave (Carré)',
  triangle: 'Triangle Wave (Triangle)',
  sawtooth: 'Sawtooth Wave (Dent de scie)',
  sine: 'Sine Wave (Sinus)',
};

const DEFAULT_TERMS: SynthesisTerm[] = [
  { id: 't0', frequency: 10, amplitude: 1.27345, phaseRad: 0 },
  { id: 't1', frequency: 30, amplitude: 0.425, phaseRad: 0 },
  { id: 't2', frequency: 50, amplitude: 0.2556, phaseRad: 0 },
  { id: 't3', frequency: 70, amplitude: 0.1833, phaseRad: 0 },
  { id: 't4', frequency: 90, amplitude: 0.1433, phaseRad: 0 },
  { id: 't5', frequency: 110, amplitude: 0.118, phaseRad: 0 },
];

export const Manip3Lab: React.FC<Manip3LabProps> = ({ state, onChange, isDark }) => {
  const [harmonicCount, setHarmonicCount] = useState(6);
  const [customTerms, setCustomTerms] = useState<SynthesisTerm[]>(DEFAULT_TERMS);
  const [useCustomTerms, setUseCustomTerms] = useState(false);

  // Partie 1: Generate periodic signal and compute FFT
  const baseData = useMemo(() => {
    const { time, samples } = generatePeriodicSignal(
      state.waveform,
      state.f0,
      state.amplitude,
      state.fs,
      state.numSamples
    );
    const spectrum = computeUnilateralSpectrum(samples, state.fs, state.windowType);
    const harmonics = buildHarmonicComparisonTable(
      state.waveform,
      state.f0,
      state.amplitude,
      spectrum.frequencies,
      spectrum.magnitudes,
      8
    );
    return { time, samples, spectrum, harmonics };
  }, [state.waveform, state.f0, state.amplitude, state.fs, state.numSamples, state.windowType]);

  // Visible time span (~4 periods or 0.4s max)
  const visibleCount = useMemo(() => {
    const targetSec = Math.min(1.0, Math.max(0.08, 5 / Math.max(1, state.f0)));
    return Math.min(baseData.time.length, Math.max(80, Math.round(targetSec * state.fs)));
  }, [baseData.time.length, state.f0, state.fs]);

  // Visible spectrum span (up to Nyquist or min(500, Nyquist))
  const spectrumMaxHz = Math.min(state.fs / 2, Math.max(200, state.f0 * 20));

  // Partie 2: Fourier Synthesis
  const synthesisData = useMemo(() => {
    const autoTerms: SynthesisTerm[] = [];
    const maxRank = state.waveform === 'sine' ? 1 : harmonicCount * 2;
    for (let r = 1; autoTerms.length < harmonicCount && r <= 60; r++) {
      if ((state.waveform === 'square' || state.waveform === 'triangle') && r % 2 === 0) continue;
      let amp = 0;
      let phaseRad = 0;
      if (state.waveform === 'sine') {
        amp = r === 1 ? state.amplitude : 0;
      } else if (state.waveform === 'square') {
        amp = (4 * state.amplitude) / (r * Math.PI);
      } else if (state.waveform === 'triangle') {
        amp = (8 * state.amplitude) / (r * r * Math.PI * Math.PI);
        phaseRad = r % 4 === 3 ? Math.PI : 0;
      } else {
        amp = (2 * state.amplitude) / (r * Math.PI);
        phaseRad = r % 2 === 0 ? Math.PI : 0;
      }
      if (amp > 0) {
        autoTerms.push({ id: `auto-${r}`, frequency: r * state.f0, amplitude: amp, phaseRad });
      }
      if (r > maxRank + 30) break;
    }

    const activeTerms = useCustomTerms ? customTerms : autoTerms;
    const synth = synthesizeFourierSignal(activeTerms, state.fs, Math.min(state.numSamples, 2500));
    const synthSpec = computeUnilateralSpectrum(synth.samples, state.fs, 'rectangular');
    const idealRef = generatePeriodicSignal(state.waveform, state.f0, state.amplitude, state.fs, synth.samples.length);

    return {
      terms: activeTerms,
      time: synth.time,
      samples: synth.samples,
      ideal: idealRef.samples,
      peakValue: synth.peakValue,
      gibbsOvershootPct: synth.gibbsOvershootPct,
      spectrum: synthSpec,
    };
  }, [
    state.waveform,
    state.f0,
    state.amplitude,
    state.fs,
    state.numSamples,
    harmonicCount,
    useCustomTerms,
    customTerms,
  ]);

  // Partie 3: Low-Pass Filter (LPF)
  const lpfData = useMemo(() => {
    const filtered = applyLowPassFilter(baseData.samples, state.fs, state.fc, state.filterTopology);
    const outSpectrum = computeUnilateralSpectrum(filtered, state.fs, state.windowType);
    const filterResponse = computeFilterMagnitudeResponse(
      baseData.spectrum.frequencies,
      state.fc,
      state.filterTopology
    );
    return { filtered, outSpectrum, filterResponse };
  }, [baseData.samples, baseData.spectrum.frequencies, state.fs, state.fc, state.filterTopology, state.windowType]);

  // LPF fc sweep table (from f0 down to 1 Hz or f0 up to 200 Hz as requested in report Section 3.3)
  const lpfSweepRows = useMemo(() => {
    const cutoffs = [1, 5, 10, 20, 30, 50, 70, 90, 110, 150, 200];
    return cutoffs
      .filter((c) => c < state.fs / 2)
      .map((fcVal) => {
        const respF0 =
          state.filterTopology === 'ideal-lpf'
            ? state.f0 <= fcVal
              ? 1
              : 0
            : 1 / Math.sqrt(1 + Math.pow(state.f0 / fcVal, state.filterTopology === 'rc-1' ? 2 : state.filterTopology === 'butterworth-2' ? 4 : 8));
        const resp3F0 =
          state.filterTopology === 'ideal-lpf'
            ? 3 * state.f0 <= fcVal
              ? 1
              : 0
            : 1 / Math.sqrt(1 + Math.pow((3 * state.f0) / fcVal, state.filterTopology === 'rc-1' ? 2 : state.filterTopology === 'butterworth-2' ? 4 : 8));
        return {
          fc: fcVal,
          gainF0Pct: (respF0 * 100).toFixed(1),
          gain3F0Pct: (resp3F0 * 100).toFixed(1),
          effect:
            fcVal < state.f0
              ? 'Fondamentale atténuée'
              : fcVal < 3 * state.f0
                ? 'Sinusoïde quasi-pure'
                : 'Fronts arrondis · Gibbs modéré',
        };
      });
  }, [state.f0, state.fs, state.filterTopology]);

  const handleExportHarmonics = (format: 'xls' | 'csv') => {
    const headers = ['Fréquence (Hz)', 'Rang n', 'Amplitude mesurée', 'Amplitude théorique', 'Écart relatif (%)'];
    const rows = baseData.harmonics.map((h) => [
      h.frequency,
      h.rank,
      Number(h.measuredAmplitude.toFixed(5)),
      Number(h.theoreticalAmplitude.toFixed(4)),
      `${h.relativeErrorPct >= 0 ? '+' : ''}${h.relativeErrorPct.toFixed(2)}%`,
    ]);
    if (format === 'xls') {
      exportRowsToExcelHtml(
        `manip3_fft_${state.waveform}_${state.f0}Hz.xls`,
        `Tableau 2 - ${WAVEFORM_LABELS[state.waveform]} (f0=${state.f0} Hz)`,
        headers,
        rows
      );
    } else {
      exportRowsToCsv(`manip3_fft_${state.waveform}_${state.f0}Hz.csv`, headers, rows);
    }
  };

  const handleSendToSynthesis = () => {
    const transferred: SynthesisTerm[] = baseData.harmonics.slice(0, 6).map((h, idx) => ({
      id: `meas-${idx}`,
      frequency: h.frequency,
      amplitude: Number(h.measuredAmplitude.toFixed(5)),
      phaseRad: h.phaseRad,
    }));
    setCustomTerms(transferred);
    setUseCustomTerms(true);
    onChange({ ...state, subTab: 'synthesis' });
  };

  const subTabs: { id: Manip3SubTab; label: string }[] = [
    { id: 'fft', label: '1. FFT (FGEN)' },
    { id: 'synthesis', label: '2. Synthesis · Gibbs' },
    { id: 'lpf', label: '3. Filtre Passe-Bas (LPF)' },
  ];

  return (
    <div className="space-y-6">
      {/* LabVIEW-style Sub-Tab Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
        <div className="flex items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#080C18] border border-slate-200/80 dark:border-[#1E2945]">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChange({ ...state, subTab: t.id })}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                state.subTab === t.id
                  ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono">
          <span>Signal : {WAVEFORM_LABELS[state.waveform].split(' ')[0]}</span>
          <span aria-hidden="true">·</span>
          <span>f₀ = {state.f0} Hz</span>
          <span aria-hidden="true">·</span>
          <span>A = {state.amplitude.toFixed(2)}</span>
          <span aria-hidden="true">·</span>
          <span>fs = {state.fs} Hz</span>
        </div>
      </div>

      {/* Shared FGEN Control Rail + Active Tab Stage */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-violet-500" />
              Générateur FGEN
            </h2>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...state,
                  waveform: 'square',
                  f0: 10,
                  amplitude: 1,
                  fs: 1000,
                  numSamples: 10000,
                  fc: 110,
                  filterTopology: 'butterworth-4',
                })
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-500 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              TP Défaut
            </button>
          </div>

          {/* Signal Type */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Type de signal
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(WAVEFORM_LABELS) as WaveformType[]).map((wf) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => onChange({ ...state, waveform: wf })}
                  className={`rounded-lg px-2.5 py-2 text-xs font-medium border text-left transition-colors cursor-pointer ${
                    state.waveform === wf
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500/50'
                  }`}
                >
                  {WAVEFORM_LABELS[wf].split(' (')[0]}
                </button>
              ))}
            </div>
          </div>

          {/* Fundamental frequency f0 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="f0-manip3" className="font-medium text-slate-700 dark:text-slate-300">
                Fréquence f₀
              </label>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                {state.f0} Hz
              </span>
            </div>
            <input
              id="f0-manip3"
              type="range"
              min={5}
              max={100}
              step={5}
              value={state.f0}
              onChange={(e) => onChange({ ...state, f0: Number(e.target.value) })}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
            <div className="flex items-center gap-1.5">
              {[10, 20, 40, 60].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChange({ ...state, f0: val })}
                  className={`flex-1 rounded-md py-1 text-xs font-mono border cursor-pointer ${
                    state.f0 === val
                      ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {val} Hz
                </button>
              ))}
            </div>
          </div>

          {/* Amplitude */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="amp-manip3" className="font-medium text-slate-700 dark:text-slate-300">
                Amplitude A
              </label>
              <span className="font-mono font-semibold text-violet-600 dark:text-violet-400">
                {state.amplitude.toFixed(2)} V
              </span>
            </div>
            <input
              id="amp-manip3"
              type="range"
              min={0.25}
              max={5}
              step={0.25}
              value={state.amplitude}
              onChange={(e) => onChange({ ...state, amplitude: Number(e.target.value) })}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          {/* Sub-tab specific controls */}
          {state.subTab === 'synthesis' && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E2945] space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Mode de synthèse
                </span>
                <button
                  type="button"
                  onClick={() => setUseCustomTerms(!useCustomTerms)}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {useCustomTerms ? 'Passer en série auto' : 'Éditer couples (fi, Ai)'}
                </button>
              </div>

              {!useCustomTerms ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="harm-count" className="font-medium text-slate-700 dark:text-slate-300">
                      Nombre d’harmoniques
                    </label>
                    <span className="font-mono font-semibold text-violet-500">{harmonicCount}</span>
                  </div>
                  <input
                    id="harm-count"
                    type="range"
                    min={1}
                    max={25}
                    step={1}
                    value={harmonicCount}
                    onChange={(e) => setHarmonicCount(Number(e.target.value))}
                    className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 text-[11px] text-slate-500 font-medium">
                    <span className="col-span-2">Rang</span>
                    <span className="col-span-5">fi (Hz)</span>
                    <span className="col-span-5">Ai</span>
                  </div>
                  {customTerms.map((term, idx) => (
                    <div key={term.id} className="grid grid-cols-12 gap-2 items-center">
                      <span className="col-span-2 text-xs font-mono text-slate-500">f{idx}</span>
                      <input
                        type="number"
                        value={term.frequency}
                        onChange={(e) => {
                          const next = [...customTerms];
                          next[idx] = { ...term, frequency: Number(e.target.value) };
                          setCustomTerms(next);
                        }}
                        className="col-span-5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-2 py-1 text-xs font-mono"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={term.amplitude}
                        onChange={(e) => {
                          const next = [...customTerms];
                          next[idx] = { ...term, amplitude: Number(e.target.value) };
                          setCustomTerms(next);
                        }}
                        className="col-span-5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-2 py-1 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {state.subTab === 'lpf' && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E2945] space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="fc-lpf" className="font-medium text-slate-700 dark:text-slate-300">
                    Fréquence de coupure fc
                  </label>
                  <span className="font-mono font-semibold text-violet-600 dark:text-violet-400">
                    {state.fc} Hz
                  </span>
                </div>
                <input
                  id="fc-lpf"
                  type="range"
                  min={1}
                  max={Math.floor(state.fs / 2) - 20}
                  step={1}
                  value={state.fc}
                  onChange={(e) => onChange({ ...state, fc: Number(e.target.value) })}
                  className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
                />
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onChange({ ...state, fc: Math.max(1, state.fc - 1) })}
                    className="rounded border border-slate-200 dark:border-slate-700 py-1 text-xs font-mono hover:border-blue-500 cursor-pointer"
                  >
                    −1 Hz
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...state, fc: Math.min(450, state.fc + 1) })}
                    className="rounded border border-slate-200 dark:border-slate-700 py-1 text-xs font-mono hover:border-blue-500 cursor-pointer"
                  >
                    +1 Hz
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...state, fc: 110 })}
                    className="rounded border border-slate-200 dark:border-slate-700 py-1 text-xs font-mono text-violet-500 hover:border-violet-500 cursor-pointer"
                  >
                    110 Hz
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ ...state, fc: Math.min(450, state.fc + 10) })}
                    className="rounded border border-slate-200 dark:border-slate-700 py-1 text-xs font-mono hover:border-violet-500 cursor-pointer"
                  >
                    +10 Hz
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Modèle de filtre
                </label>
                <select
                  value={state.filterTopology}
                  onChange={(e) => onChange({ ...state, filterTopology: e.target.value as FilterTopology })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  <option value="butterworth-4">LPF Réel (Butterworth 4e ordre)</option>
                  <option value="butterworth-2">LPF Réel (Butterworth 2e ordre)</option>
                  <option value="rc-1">LPF RC 1er ordre (−20 dB/déc)</option>
                  <option value="ideal-lpf">LPF Idéal (coupure abrupte)</option>
                </select>
              </div>
            </div>
          )}

          {/* Sampling parameters footer */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#1E2945] grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">fs (Hz)</label>
              <input
                type="number"
                min={200}
                max={10000}
                step={100}
                value={state.fs}
                onChange={(e) => onChange({ ...state, fs: Math.max(200, Number(e.target.value)) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">N échantillons</label>
              <input
                type="number"
                min={500}
                max={10000}
                step={500}
                value={state.numSamples}
                onChange={(e) => onChange({ ...state, numSamples: Math.max(500, Math.min(10000, Number(e.target.value))) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>
        </aside>

        {/* Right Stage */}
        <div className="xl:col-span-8 space-y-5">
          {state.subTab === 'fft' && (
            <>
              <SignalChart
                title={`Signal ${WAVEFORM_LABELS[state.waveform]} — Domaine Temporel`}
                subtitle={`f₀ = ${state.f0} Hz · A = ${state.amplitude.toFixed(2)} · fs = ${state.fs} Hz`}
                mode="time"
                xData={baseData.time.subarray(0, visibleCount)}
                yData={baseData.samples.subarray(0, visibleCount)}
                primaryLabel="x(t)"
                xUnit="Temps (s)"
                yUnit="Amplitude"
                primaryColor="#3B82F6"
                exportFileName={`manip3_fgen_temps_${state.waveform}.png`}
                height={240}
                isDark={isDark}
              />

              <AudioSignalBar
                label={`x(t) (${state.waveform})`}
                samples={baseData.samples}
                sampleRate={state.fs}
                wavFilename={`manip3_${state.waveform}_${state.f0}Hz.wav`}
                defaultMultiplier={state.f0 < 40 ? 20 : 1}
                allowMultiplier
              />

              <SignalChart
                title="Spectre d’Amplitude Unilatéral |X(f)| — Fondamentale & Harmoniques"
                subtitle={`Résolution Δf = ${(state.fs / state.numSamples).toFixed(2)} Hz · Plage [0 ; ${spectrumMaxHz} Hz]`}
                mode="spectrum"
                xData={baseData.spectrum.frequencies}
                yData={baseData.spectrum.magnitudes}
                xMin={0}
                xMax={spectrumMaxHz}
                primaryLabel="|X(f)|"
                xUnit="Fréquence (Hz)"
                yUnit="Amplitude"
                primaryColor="#8B5CF6"
                peaks={baseData.harmonics.slice(0, 6).map((h) => ({
                  x: h.frequency,
                  y: h.measuredAmplitude,
                  label: `${h.frequency} Hz (${h.measuredAmplitude.toFixed(3)})`,
                }))}
                exportFileName={`manip3_fgen_spectre_${state.waveform}.png`}
                height={270}
                isDark={isDark}
              />

              {/* Tableau 2: Harmonics Comparison */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-[#1E2945]">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Tableau 2 — Fondamentale et harmoniques mesurés comparés à la théorie
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Prêt à exporter sous Excel (.xls) ou transférer directement vers l’onglet Synthèse.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendToSynthesis}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:from-blue-500 hover:to-violet-500 cursor-pointer"
                    >
                      Synthétiser ces raies
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportHarmonics('xls')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportHarmonics('csv')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-violet-400" />
                      CSV
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-[#141D35] text-slate-700 dark:text-slate-300 font-semibold">
                      <tr>
                        <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Fréquence (Hz)</th>
                        <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Rang n</th>
                        <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Amplitude mesurée</th>
                        <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Amplitude théorique</th>
                        <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Écart relatif</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2945] font-mono tabular-nums">
                      {baseData.harmonics.map((h) => (
                        <tr key={h.rank} className="text-slate-700 dark:text-slate-200">
                          <td className="py-2 px-4 font-semibold">{h.frequency}</td>
                          <td className="py-2 px-4">{h.rank}</td>
                          <td className="py-2 px-4 text-violet-600 dark:text-violet-400 font-semibold">
                            {h.measuredAmplitude.toFixed(5)}
                          </td>
                          <td className="py-2 px-4">{h.theoreticalAmplitude.toFixed(4)}</td>
                          <td className="py-2 px-4 text-emerald-600 dark:text-emerald-400">
                            {h.relativeErrorPct >= 0 ? '+' : ''}
                            {h.relativeErrorPct.toFixed(2)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {state.subTab === 'synthesis' && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Composantes sommées</div>
                  <div className="mt-1 text-xl font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {synthesisData.terms.length}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Crête synthétisée</div>
                  <div className="mt-1 text-xl font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {synthesisData.peakValue.toFixed(3)} V
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Dépassement de Gibbs</div>
                  <div className="mt-1 text-xl font-mono font-semibold text-violet-600 dark:text-violet-400">
                    ~{synthesisData.gibbsOvershootPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              <SignalChart
                title="Synthèse de Fourier : Somme de sinusoïdes vs Signal idéal"
                subtitle="Observation du phénomène de Gibbs au voisinage des discontinuités (~9 % de la hauteur du saut)"
                mode="time"
                xData={synthesisData.time.subarray(0, Math.min(synthesisData.time.length, visibleCount))}
                yData={synthesisData.ideal.subarray(0, Math.min(synthesisData.ideal.length, visibleCount))}
                secondaryYData={synthesisData.samples.subarray(0, Math.min(synthesisData.samples.length, visibleCount))}
                primaryLabel="Original"
                secondaryLabel="Synthèse Fourier"
                xUnit="Temps (s)"
                yUnit="Amplitude"
                primaryColor="rgba(148, 163, 184, 0.55)"
                secondaryColor="#8B5CF6"
                exportFileName="manip3_synthese_gibbs.png"
                height={270}
                isDark={isDark}
              />

              <AudioSignalBar
                label="Synthèse Fourier"
                samples={synthesisData.samples}
                secondarySamples={synthesisData.ideal}
                secondaryLabel="Original"
                sampleRate={state.fs}
                wavFilename="manip3_synthese_fourier.wav"
                defaultMultiplier={state.f0 < 40 ? 20 : 1}
                allowMultiplier
              />

              <SignalChart
                title="Spectre Unilatéral de la Synthèse |X_synth(f)|"
                subtitle="Troncature spectrale aux harmoniques sélectionnés"
                mode="spectrum"
                xData={synthesisData.spectrum.frequencies}
                yData={synthesisData.spectrum.magnitudes}
                xMin={0}
                xMax={spectrumMaxHz}
                primaryLabel="|X_synth(f)|"
                xUnit="Fréquence (Hz)"
                yUnit="Amplitude"
                primaryColor="#3B82F6"
                exportFileName="manip3_synthese_spectre.png"
                height={240}
                isDark={isDark}
              />
            </>
          )}

          {state.subTab === 'lpf' && (
            <>
              <SignalChart
                title={`Filtrage Passe-Bas (fc = ${state.fc} Hz) — Comparaison Temporelle`}
                subtitle="x_in(t) vs x_out(t) : arrondissement des fronts et lissage des hautes fréquences"
                mode="time"
                xData={baseData.time.subarray(0, visibleCount)}
                yData={baseData.samples.subarray(0, visibleCount)}
                secondaryYData={lpfData.filtered.subarray(0, visibleCount)}
                primaryLabel="x_in(t)"
                secondaryLabel="x_out(t) filtré"
                xUnit="Temps (s)"
                yUnit="Amplitude"
                primaryColor="rgba(59, 130, 246, 0.45)"
                secondaryColor="#A855F7"
                exportFileName={`manip3_lpf_temps_fc_${state.fc}.png`}
                height={255}
                isDark={isDark}
              />

              <AudioSignalBar
                label="Entrée x_in(t)"
                samples={baseData.samples}
                secondarySamples={lpfData.filtered}
                secondaryLabel={`Filtré x_out(t) (fc=${state.fc} Hz)`}
                sampleRate={state.fs}
                wavFilename={`manip3_lpf_fc_${state.fc}.wav`}
                defaultMultiplier={state.f0 < 40 ? 20 : 1}
                allowMultiplier
              />

              <SignalChart
                title="Comparaison Spectrale : |X_in(f)| vs |X_out(f)| & Gabarit |H(f)|"
                subtitle={`Coupure fc = ${state.fc} Hz · Atténuation progressive au-delà de fc`}
                mode="spectrum"
                xData={baseData.spectrum.frequencies}
                yData={baseData.spectrum.magnitudes}
                secondaryYData={lpfData.outSpectrum.magnitudes}
                filterCurve={lpfData.filterResponse}
                xMin={0}
                xMax={spectrumMaxHz}
                primaryLabel="|X_in(f)|"
                secondaryLabel="|X_out(f)|"
                xUnit="Fréquence (Hz)"
                yUnit="Amplitude"
                primaryColor="#3B82F6"
                secondaryColor="#A855F7"
                markers={[{ x: state.fc, label: `fc = ${state.fc} Hz`, color: '#38BDF8' }]}
                exportFileName={`manip3_lpf_spectre_fc_${state.fc}.png`}
                height={265}
                isDark={isDark}
              />

              {/* fc sweep table */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 dark:border-[#1E2945]">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Effet du balayage de fc (1 Hz → 200 Hz) sur le signal et son spectre
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-[#141D35] text-slate-700 dark:text-slate-300 font-semibold">
                      <tr>
                        <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">fc (Hz)</th>
                        <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Gain à f₀</th>
                        <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Gain à 3f₀</th>
                        <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Observation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2945] font-mono tabular-nums">
                      {lpfSweepRows.map((r) => (
                        <tr
                          key={r.fc}
                          onClick={() => onChange({ ...state, fc: r.fc })}
                          className={`cursor-pointer transition-colors ${
                            state.fc === r.fc
                              ? 'bg-violet-500/15 text-violet-900 dark:text-violet-100'
                              : 'hover:bg-slate-50 dark:hover:bg-[#141D35]/70 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <td className="py-2 px-4 font-semibold">{r.fc} Hz</td>
                          <td className="py-2 px-4 text-blue-600 dark:text-blue-400">{r.gainF0Pct}%</td>
                          <td className="py-2 px-4 text-violet-600 dark:text-violet-400">{r.gain3F0Pct}%</td>
                          <td className="py-2 px-4 font-sans text-xs">{r.effect}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
