import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Play, RotateCcw } from 'lucide-react';
import { sampleFormulaSignal } from '../dsp/expressionParser';
import {
  computeAliasedFrequency,
  computeUnilateralSpectrum,
  extractSpectralPeaks,
  WindowType,
} from '../dsp/fft';
import { exportRowsToCsv, exportRowsToExcelHtml } from '../utils/exporters';
import { AudioSignalBar } from './AudioSignalBar';
import { SignalChart } from './SignalChart';

export interface Manip2State {
  formula: string;
  fs: number;
  numSamples: number;
  windowType: WindowType;
  viewMs: number;
}

interface Manip2LabProps {
  state: Manip2State;
  onChange: (next: Manip2State) => void;
  isDark: boolean;
}

const PRESETS: { id: string; label: string; formula: string; fs: number; numSamples: number; viewMs: number }[] = [
  {
    id: 'x1',
    label: 'x₁(t) · 1 kHz',
    formula: 'cos(2*pi*1000*t)',
    fs: 20000,
    numSamples: 1000,
    viewMs: 5,
  },
  {
    id: 'x2',
    label: 'x₂(t) · 1 + 2 kHz',
    formula: 'cos(2*pi*1000*t) + 2*cos(2*pi*2000*t)',
    fs: 20000,
    numSamples: 1000,
    viewMs: 5,
  },
  {
    id: 'x_full',
    label: 'x(t) · 1, 2, 8 kHz',
    formula: 'cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)',
    fs: 20000,
    numSamples: 1000,
    viewMs: 5,
  },
  {
    id: 'shannon_8k',
    label: 'Repliement fs = 8 kHz',
    formula: 'cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)',
    fs: 8000,
    numSamples: 1000,
    viewMs: 5,
  },
];

export const Manip2Lab: React.FC<Manip2LabProps> = ({ state, onChange, isDark }) => {
  const [draftFormula, setDraftFormula] = useState(state.formula);

  // Sync draft when preset updates state.formula externally
  React.useEffect(() => {
    setDraftFormula(state.formula);
  }, [state.formula]);

  const computation = useMemo(() => {
    try {
      const { time, samples } = sampleFormulaSignal(state.formula, state.fs, state.numSamples);
      const spectrum = computeUnilateralSpectrum(samples, state.fs, state.windowType);
      const peaks = extractSpectralPeaks(spectrum, 0.05, 8);
      return { time, samples, spectrum, peaks, error: null as string | null };
    } catch (err) {
      return {
        time: new Float64Array(0),
        samples: new Float64Array(0),
        spectrum: {
          frequencies: new Float64Array(0),
          magnitudes: new Float64Array(0),
          phases: new Float64Array(0),
          df: 0,
          nyquist: state.fs / 2,
        },
        peaks: [],
        error: err instanceof Error ? err.message : 'Erreur dans la formule.',
      };
    }
  }, [state.formula, state.fs, state.numSamples, state.windowType]);

  // Slice time domain to viewMs for legible waveform inspection
  const visibleTime = useMemo(() => {
    const maxCount = Math.min(
      computation.time.length,
      Math.max(16, Math.round((state.viewMs / 1000) * state.fs))
    );
    return {
      t: computation.time.subarray(0, maxCount),
      x: computation.samples.subarray(0, maxCount),
    };
  }, [computation.time, computation.samples, state.viewMs, state.fs]);

  // Theoretical + Simulated Aliasing sweep table (20 kHz down to 1 kHz)
  const aliasingSweep = useMemo(() => {
    const rows = [];
    for (let fsKhz = 20; fsKhz >= 1; fsKhz--) {
      const fsHz = fsKhz * 1000;
      const a1 = computeAliasedFrequency(1000, fsHz);
      const a2 = computeAliasedFrequency(2000, fsHz);
      const a8 = computeAliasedFrequency(8000, fsHz);

      const aliasedList: string[] = [];
      if (a1.isAliased) aliasedList.push('1 kHz');
      if (a2.isAliased) aliasedList.push('2 kHz');
      if (a8.isAliased) aliasedList.push('8 kHz');

      let remarque = 'Aucun repliement';
      if (fsKhz === 16) remarque = 'Limite de Nyquist pour 8 kHz';
      else if (fsKhz === 4) remarque = 'Repliement 8 kHz · Limite Nyquist 2 kHz';
      else if (fsKhz === 2) remarque = 'Repliement 2, 8 kHz · Limite Nyquist 1 kHz';
      else if (aliasedList.length > 0) remarque = `Repliement de ${aliasedList.join(', ')}`;

      rows.push({
        fsKhz,
        fsHz,
        f1App: Number((a1.apparentFreq / 1000).toFixed(2)),
        f2App: Number((a2.apparentFreq / 1000).toFixed(2)),
        f8App: Number((a8.apparentFreq / 1000).toFixed(2)),
        remarque,
        hasAliasing: aliasedList.length > 0,
      });
    }
    return rows;
  }, []);

  const nyquistHz = state.fs / 2;
  const fMaxRef = 8000;
  const isShannonOk = state.fs >= 2 * fMaxRef;
  const dominantPeak = computation.peaks[0];

  const handleApplyFormula = (e: React.FormEvent) => {
    e.preventDefault();
    onChange({ ...state, formula: draftFormula });
  };

  const handleExportSweep = (format: 'xls' | 'csv') => {
    const headers = ['fs (kHz)', '1 kHz -> (kHz)', '2 kHz -> (kHz)', '8 kHz -> (kHz)', 'Remarque'];
    const rows = aliasingSweep.map((r) => [r.fsKhz, r.f1App, r.f2App, r.f8App, r.remarque]);
    if (format === 'xls') {
      exportRowsToExcelHtml('manip2_tableau1_shannon.xls', 'Tableau 1 - Repliement Spectral (Manip. 2)', headers, rows);
    } else {
      exportRowsToCsv('manip2_tableau1_shannon.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-6">
      {/* Editable Formula Bar (replaces LabVIEW Signal Input formula bar) */}
      <form
        onSubmit={handleApplyFormula}
        className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Formule x(t) =
            </span>
          </div>
          <div className="flex-1 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={draftFormula}
              onChange={(e) => setDraftFormula(e.target.value)}
              placeholder="cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)"
              aria-label="Formule du signal x(t)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3.5 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2 text-sm font-medium text-white hover:from-blue-500 hover:to-violet-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Calculer Spectre
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Signaux du TP :</span>
          {PRESETS.map((p) => {
            const active = state.formula === p.formula && state.fs === p.fs;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDraftFormula(p.formula);
                  onChange({
                    ...state,
                    formula: p.formula,
                    fs: p.fs,
                    numSamples: p.numSamples,
                    viewMs: p.viewMs,
                  });
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                    : 'border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:border-blue-500/50'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {computation.error && (
          <p className="mt-2.5 text-xs font-medium text-rose-600 dark:text-rose-400">
            Syntaxe invalide : {computation.error}
          </p>
        )}
      </form>

      {/* Main Split Console */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Control Column */}
        <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Banc ARB · SCOPE · DSA
            </h2>
            <button
              type="button"
              onClick={() =>
                onChange({
                  formula: 'cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)',
                  fs: 20000,
                  numSamples: 1000,
                  windowType: 'rectangular',
                  viewMs: 5,
                })
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-500 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Réinitialiser
            </button>
          </div>

          {/* Sampling rate fs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="fs-manip2" className="font-medium text-slate-700 dark:text-slate-300">
                Fréquence d’échantillonnage (fs)
              </label>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                {state.fs.toLocaleString('fr-FR')} Hz
              </span>
            </div>
            <input
              id="fs-manip2"
              type="range"
              min={1000}
              max={24000}
              step={500}
              value={state.fs}
              onChange={(e) => onChange({ ...state, fs: Number(e.target.value) })}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onChange({ ...state, fs: Math.max(1000, state.fs - 1000) })}
                className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-mono font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer"
              >
                −1 kHz
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...state, fs: 8000 })}
                className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-mono font-medium text-amber-600 dark:text-amber-400 hover:border-amber-500 cursor-pointer"
              >
                8 kHz
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...state, fs: Math.min(24000, state.fs + 1000) })}
                className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-mono font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
              >
                +1 kHz
              </button>
            </div>
          </div>

          {/* Number of samples N */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="n-manip2" className="font-medium text-slate-700 dark:text-slate-300">
                Nombre d’échantillons (N)
              </label>
              <span className="font-mono font-semibold text-violet-600 dark:text-violet-400">
                {state.numSamples} pts
              </span>
            </div>
            <input
              id="n-manip2"
              type="range"
              min={200}
              max={4000}
              step={100}
              value={state.numSamples}
              onChange={(e) => onChange({ ...state, numSamples: Number(e.target.value) })}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          {/* Time window */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="viewms-manip2" className="font-medium text-slate-700 dark:text-slate-300">
                Fenêtre temporelle affichée
              </label>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {state.viewMs} ms
              </span>
            </div>
            <input
              id="viewms-manip2"
              type="range"
              min={1}
              max={20}
              step={1}
              value={state.viewMs}
              onChange={(e) => onChange({ ...state, viewMs: Number(e.target.value) })}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          {/* FFT Windowing */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Fenêtre spectrale FFT
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['rectangular', 'hann', 'hamming', 'blackman'] as WindowType[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChange({ ...state, windowType: w })}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium capitalize border transition-colors cursor-pointer ${
                    state.windowType === w
                      ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {w === 'rectangular' ? 'Rectangulaire' : w}
                </button>
              ))}
            </div>
          </div>

          {/* Measured Spectral Peaks */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#1E2945]">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
              Raies détectées |X(f)|
            </h3>
            {computation.peaks.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune raie significative détectée.</p>
            ) : (
              <div className="space-y-1.5">
                {computation.peaks.slice(0, 5).map((pk) => (
                  <div
                    key={pk.binIndex}
                    className="flex items-center justify-between text-xs font-mono py-1 px-2.5 rounded-md bg-slate-50 dark:bg-[#080C18] border border-slate-200/70 dark:border-slate-800"
                  >
                    <span className="text-slate-700 dark:text-slate-200">
                      {pk.frequency.toFixed(1)} Hz
                    </span>
                    <span className="font-semibold text-violet-600 dark:text-violet-400">
                      A = {pk.amplitude.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Stage */}
        <div className="xl:col-span-8 space-y-4">
          {/* 4-Column Telemetry Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Fréquence de Nyquist
              </div>
              <div className="mt-1 text-xl font-mono font-semibold text-slate-900 dark:text-slate-100">
                {(nyquistHz / 1000).toFixed(2)} <span className="text-xs text-slate-400">kHz</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Résolution Δf = fs/N
              </div>
              <div className="mt-1 text-xl font-mono font-semibold text-slate-900 dark:text-slate-100">
                {computation.spectrum.df.toFixed(1)} <span className="text-xs text-slate-400">Hz</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Raie Dominante
              </div>
              <div className="mt-1 text-xl font-mono font-semibold text-violet-600 dark:text-violet-400">
                {dominantPeak ? `${dominantPeak.frequency.toFixed(0)} Hz` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Critère de Shannon (8 kHz)
              </div>
              <div
                className={`mt-1.5 inline-flex items-center gap-1.5 text-sm font-semibold ${
                  isShannonOk
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {isShannonOk ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Respecté (fs ≥ 16 kHz)</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Repliement spectral</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <SignalChart
            title="Signal Input x(t) — Domaine Temporel"
            subtitle={`fs = ${state.fs} Hz · N = ${state.numSamples} échantillons · Fenêtre ${state.viewMs} ms`}
            mode="time"
            xData={visibleTime.t}
            yData={visibleTime.x}
            primaryLabel="x(t)"
            xUnit="Temps (s)"
            yUnit="Amplitude"
            primaryColor="#3B82F6"
            exportFileName={`manip2_signal_fs_${state.fs}.png`}
            height={250}
            isDark={isDark}
          />

          <AudioSignalBar
            label="x(t)"
            samples={computation.samples}
            sampleRate={state.fs}
            wavFilename={`manip2_x_fs_${state.fs}.wav`}
          />

          <SignalChart
            title="Spectre Linéaire Unilatéral (FFT)"
            subtitle={`Plage utile [0 ; ${(nyquistHz / 1000).toFixed(1)} kHz] · Δf = ${computation.spectrum.df.toFixed(1)} Hz`}
            mode="spectrum"
            xData={computation.spectrum.frequencies}
            yData={computation.spectrum.magnitudes}
            primaryLabel="|X(f)|"
            xUnit="Fréquence (Hz)"
            yUnit="Amplitude"
            primaryColor="#8B5CF6"
            markers={[
              {
                x: nyquistHz,
                label: `Nyquist ${(nyquistHz / 1000).toFixed(1)} kHz`,
                color: '#F59E0B',
              },
            ]}
            peaks={computation.peaks.slice(0, 5).map((pk) => ({
              x: pk.frequency,
              y: pk.amplitude,
              label: `${pk.frequency >= 1000 ? `${(pk.frequency / 1000).toFixed(1)}k` : pk.frequency.toFixed(0)} (${pk.amplitude.toFixed(2)})`,
            }))}
            exportFileName={`manip2_spectre_fs_${state.fs}.png`}
            height={280}
            isDark={isDark}
          />
        </div>
      </div>

      {/* Bottom Table 1: Aliasing Sweep (20 kHz -> 1 kHz) */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#1E2945]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tableau 1 — Balayage de fs de 20 kHz à 1 kHz : Fréquences apparentes f_app = |f − k·fs|
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cliquez sur une ligne pour appliquer immédiatement sa fréquence fs au simulateur et vérifier le spectre.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportSweep('xls')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
              Exporter Excel (.xls)
            </button>
            <button
              type="button"
              onClick={() => handleExportSweep('csv')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-violet-400" />
              CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-100 dark:bg-[#141D35] text-slate-700 dark:text-slate-300 font-semibold">
              <tr>
                <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">fs (kHz)</th>
                <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">1 kHz → (kHz)</th>
                <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">2 kHz → (kHz)</th>
                <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">8 kHz → (kHz)</th>
                <th className="py-2.5 px-4 border-b border-slate-200 dark:border-[#1E2945]">Observation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2945] font-mono tabular-nums">
              {aliasingSweep.map((row) => {
                const isSelected = state.fs === row.fsHz;
                return (
                  <tr
                    key={row.fsKhz}
                    onClick={() => onChange({ ...state, fs: row.fsHz })}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-violet-500/15 text-violet-900 dark:text-violet-100'
                        : 'hover:bg-slate-50 dark:hover:bg-[#141D35]/70 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <td className="py-2 px-4 font-semibold">{row.fsKhz}</td>
                    <td className="py-2 px-4">{row.f1App}</td>
                    <td className="py-2 px-4">{row.f2App}</td>
                    <td className={`py-2 px-4 font-semibold ${row.hasAliasing ? 'text-amber-600 dark:text-amber-400' : 'text-blue-600 dark:text-blue-400'}`}>
                      {row.f8App}
                    </td>
                    <td className="py-2 px-4 font-sans text-xs">{row.remarque}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
