import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Mic,
  Square,
  Upload,
  Volume2,
  Waves,
} from 'lucide-react';
import {
  decodeAudioFile,
  exportSignalToWav,
  extractAudioFourierComponents,
  MicrophoneCapture,
  playSignalAudio,
  stopActiveAudio,
} from '../dsp/audioEngine';
import { computeUnilateralSpectrum, WindowType } from '../dsp/fft';
import { applyLowPassFilter, computeFilterMagnitudeResponse } from '../dsp/filters';
import { synthesizeFourierSignal } from '../dsp/signals';
import { exportRowsToCsv, exportRowsToExcelHtml } from '../utils/exporters';
import { SignalChart } from './SignalChart';

interface AudioSynthesisLabProps {
  isDark: boolean;
}

function buildDemoChordSignal(sampleRate = 16000, durationSec = 1.2): { samples: Float64Array; sampleRate: number } {
  const n = Math.round(sampleRate * durationSec);
  const samples = new Float64Array(n);
  // Harmonic-rich synthetic timbre (fundamental 220 Hz + harmonics 440, 660, 880, 1100, 1540 Hz)
  const components = [
    { f: 220, a: 0.55 },
    { f: 440, a: 0.32 },
    { f: 660, a: 0.24 },
    { f: 880, a: 0.16 },
    { f: 1100, a: 0.1 },
    { f: 1540, a: 0.06 },
  ];
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t * 18) * Math.exp(-0.85 * t);
    let val = 0;
    for (const c of components) {
      val += c.a * Math.sin(2 * Math.PI * c.f * t);
    }
    samples[i] = val * env;
  }
  return { samples, sampleRate };
}

export const AudioSynthesisLab: React.FC<AudioSynthesisLabProps> = ({ isDark }) => {
  const initialDemo = useMemo(() => buildDemoChordSignal(16000, 1.0), []);
  const [sourceName, setSourceName] = useState('Signal Démo (Accord Harmonique 220 Hz)');
  const [rawSamples, setRawSamples] = useState<Float64Array>(initialDemo.samples);
  const [sampleRate, setSampleRate] = useState<number>(initialDemo.sampleRate);

  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [numHarmonics, setNumHarmonics] = useState(12);
  const [windowType, setWindowType] = useState<WindowType>('hann');
  const [maxFreqView, setMaxFreqView] = useState(2500);
  const [lpfFc, setLpfFc] = useState(800);
  const [enableLpf, setEnableLpf] = useState(false);
  const [playingMode, setPlayingMode] = useState<'original' | 'synth' | 'filtered' | null>(null);

  const captureRef = useRef<MicrophoneCapture | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      stopActiveAudio();
      if (timerRef.current) window.clearInterval(timerRef.current);
      captureRef.current?.stop();
    };
  }, []);

  // Use an analysis slice (up to 8192 samples) for rapid exact FFT while keeping full audio for playback
  const analysisData = useMemo(() => {
    const maxAnalysisLen = Math.min(rawSamples.length, 8192);
    // Pick the segment with highest energy if recording is long (skips initial silence)
    let startOffset = 0;
    if (rawSamples.length > maxAnalysisLen) {
      let bestEnergy = -1;
      const step = Math.floor((rawSamples.length - maxAnalysisLen) / 8) || 1;
      for (let off = 0; off <= rawSamples.length - maxAnalysisLen; off += step) {
        let energy = 0;
        for (let j = 0; j < maxAnalysisLen; j += 8) {
          const s = rawSamples[off + j];
          energy += s * s;
        }
        if (energy > bestEnergy) {
          bestEnergy = energy;
          startOffset = off;
        }
      }
    }

    const slice = rawSamples.subarray(startOffset, startOffset + maxAnalysisLen);
    const timeAxis = new Float64Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      timeAxis[i] = i / sampleRate;
    }

    const spectrum = computeUnilateralSpectrum(slice, sampleRate, windowType);
    const extracted = extractAudioFourierComponents(
      spectrum.frequencies,
      spectrum.magnitudes,
      spectrum.phases,
      numHarmonics,
      40,
      Math.min(sampleRate / 2 - 20, 6000)
    );

    const synthTerms = extracted.map((c, idx) => ({
      id: `rec-${idx}`,
      frequency: c.frequency,
      amplitude: c.amplitude,
      phaseRad: c.phaseRad,
    }));

    const synth = synthesizeFourierSignal(synthTerms, sampleRate, slice.length);
    const synthFull = synthesizeFourierSignal(synthTerms, sampleRate, Math.min(rawSamples.length, sampleRate * 2));
    const filteredFull = applyLowPassFilter(rawSamples, sampleRate, lpfFc, 'butterworth-4');
    const filteredSlice = filteredFull.subarray(startOffset, startOffset + slice.length);
    const filteredSpec = computeUnilateralSpectrum(filteredSlice, sampleRate, windowType);
    const filterCurve = computeFilterMagnitudeResponse(spectrum.frequencies, lpfFc, 'butterworth-4');

    return {
      timeAxis,
      slice,
      spectrum,
      extracted,
      synthSlice: synth.samples,
      synthFull: synthFull.samples,
      filteredSlice,
      filteredFull,
      filteredSpec,
      filterCurve,
    };
  }, [rawSamples, sampleRate, windowType, numHarmonics, lpfFc]);

  const visibleTimeCount = Math.min(analysisData.timeAxis.length, Math.round(0.05 * sampleRate));

  const handleToggleRecord = async () => {
    setErrorMsg(null);
    if (isRecording) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const res = captureRef.current?.stop();
      setIsRecording(false);
      setMicLevel(0);
      if (res && res.samples.length > 512) {
        setRawSamples(res.samples);
        setSampleRate(res.sampleRate);
        setSourceName(`Enregistrement Micro (${(res.samples.length / res.sampleRate).toFixed(2)} s)`);
      } else {
        setErrorMsg('Enregistrement trop court. Parlez ou produisez un son pendant au moins 0,5 s.');
      }
      return;
    }

    try {
      stopActiveAudio();
      setPlayingMode(null);
      const cap = new MicrophoneCapture();
      captureRef.current = cap;
      await cap.start((rms) => setMicLevel(Math.min(1, rms * 6)));
      setIsRecording(true);
      setRecordElapsed(0);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const sec = (Date.now() - startedAt) / 1000;
        setRecordElapsed(sec);
        if (sec >= 5) {
          // Auto-stop at 5 seconds to keep memory & FFT instant
          window.clearInterval(timerRef.current!);
          timerRef.current = null;
          const res = captureRef.current?.stop();
          setIsRecording(false);
          setMicLevel(0);
          if (res && res.samples.length > 512) {
            setRawSamples(res.samples);
            setSampleRate(res.sampleRate);
            setSourceName(`Enregistrement Micro (${(res.samples.length / res.sampleRate).toFixed(2)} s)`);
          }
        }
      }, 100);
    } catch (err) {
      setIsRecording(false);
      setErrorMsg(
        err instanceof Error
          ? `Accès microphone refusé ou indisponible : ${err.message}`
          : 'Impossible d’accéder au microphone.'
      );
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const decoded = await decodeAudioFile(file, 4);
      setRawSamples(decoded.samples);
      setSampleRate(decoded.sampleRate);
      setSourceName(`Fichier : ${file.name}`);
    } catch {
      setErrorMsg('Format audio non reconnu. Utilisez un fichier .wav, .mp3 ou .ogg.');
    }
    e.target.value = '';
  };

  const handlePlay = (mode: 'original' | 'synth' | 'filtered') => {
    if (playingMode === mode) {
      stopActiveAudio();
      setPlayingMode(null);
      return;
    }
    const audioBuf =
      mode === 'original'
        ? rawSamples
        : mode === 'synth'
          ? analysisData.synthFull
          : analysisData.filteredFull;

    setPlayingMode(mode);
    playSignalAudio(audioBuf, sampleRate, {
      targetDurationSec: Math.min(3.5, Math.max(1.2, audioBuf.length / sampleRate)),
      onEnded: () => setPlayingMode(null),
    });
  };

  const handleExportExtracted = (format: 'xls' | 'csv') => {
    const headers = ['Composante', 'Fréquence fi (Hz)', 'Amplitude Ai', 'Phase (rad)'];
    const rows = analysisData.extracted.map((c, idx) => [
      idx + 1,
      Number(c.frequency.toFixed(2)),
      Number(c.amplitude.toFixed(5)),
      Number(c.phaseRad.toFixed(4)),
    ]);
    if (format === 'xls') {
      exportRowsToExcelHtml('audio_synthese_fourier.xls', `Synthèse Audio - ${sourceName}`, headers, rows);
    } else {
      exportRowsToCsv('audio_synthese_fourier.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-6">
      {/* Capture & Audio Playback Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Acquisition Audio (Microphone / Fichier) &amp; Resynthèse de Fourier
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Source active : <span className="font-mono text-blue-600 dark:text-blue-400">{sourceName}</span> · fs = {sampleRate} Hz · {(rawSamples.length / sampleRate).toFixed(2)} s
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleRecord}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isRecording
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'bg-gradient-to-r from-blue-600 to-violet-600 text-white hover:from-blue-500 hover:to-violet-500'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Arrêter ({recordElapsed.toFixed(1)} s)
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  Enregistrer Micro
                </>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-blue-500" />
              Importer Audio
            </button>

            <button
              type="button"
              onClick={() => {
                const demo = buildDemoChordSignal(16000, 1.0);
                setRawSamples(demo.samples);
                setSampleRate(demo.sampleRate);
                setSourceName('Signal Démo (Accord Harmonique 220 Hz)');
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer whitespace-nowrap"
            >
              <Waves className="w-3.5 h-3.5 text-violet-500" />
              Son Démo
            </button>
          </div>
        </div>

        {/* Live Microphone Level Bar when recording */}
        {isRecording && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-mono text-rose-500">
              <span>● Enregistrement en cours (max 5 s)...</span>
              <span>Niveau : {Math.round(micLevel * 100)}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-75"
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
        )}

        {/* Playback & WAV Export Row */}
        <div className="pt-3 border-t border-slate-200 dark:border-[#1E2945] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handlePlay('original')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                playingMode === 'original'
                  ? 'bg-rose-600 text-white'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {playingMode === 'original' ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
              {playingMode === 'original' ? 'Stop Original' : 'Écouter Original'}
            </button>

            <button
              type="button"
              onClick={() => handlePlay('synth')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                playingMode === 'synth'
                  ? 'bg-rose-600 text-white'
                  : 'bg-violet-600 text-white hover:bg-violet-500'
              }`}
            >
              {playingMode === 'synth' ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
              {playingMode === 'synth' ? 'Stop Synthèse' : `Écouter Synthèse (${analysisData.extracted.length} sinus)`}
            </button>

            <button
              type="button"
              onClick={() => handlePlay('filtered')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium border cursor-pointer transition-colors ${
                playingMode === 'filtered'
                  ? 'border-rose-500 bg-rose-600 text-white'
                  : 'border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20'
              }`}
            >
              {playingMode === 'filtered' ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
              {playingMode === 'filtered' ? 'Stop LPF' : `Écouter Filtré (fc=${lpfFc} Hz)`}
            </button>
          </div>

          <button
            type="button"
            onClick={() => exportSignalToWav(analysisData.synthFull, sampleRate, 'synthese_fourier_audio.wav')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-violet-500" />
            Télécharger Synthèse (.wav)
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5 space-y-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Paramètres de Synthèse &amp; LPF
          </h3>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="audio-harm" className="font-medium text-slate-700 dark:text-slate-300">
                Nombre de sinusoïdes (Synthèse)
              </label>
              <span className="font-mono font-semibold text-violet-600 dark:text-violet-400">
                {numHarmonics} raies
              </span>
            </div>
            <input
              id="audio-harm"
              type="range"
              min={1}
              max={30}
              step={1}
              value={numHarmonics}
              onChange={(e) => setNumHarmonics(Number(e.target.value))}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="audio-maxf" className="font-medium text-slate-700 dark:text-slate-300">
                Plage spectrale affichée
              </label>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                0 – {maxFreqView} Hz
              </span>
            </div>
            <input
              id="audio-maxf"
              type="range"
              min={500}
              max={Math.min(8000, Math.floor(sampleRate / 2))}
              step={250}
              value={maxFreqView}
              onChange={(e) => setMaxFreqView(Number(e.target.value))}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-700 dark:text-slate-300">
                Appliquer filtre LPF sur les graphes
              </label>
              <input
                type="checkbox"
                checked={enableLpf}
                onChange={(e) => setEnableLpf(e.target.checked)}
                className="h-4 w-4 accent-violet-600 cursor-pointer"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="audio-fc" className="font-medium text-slate-700 dark:text-slate-300">
                Fréquence de coupure fc
              </label>
              <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                {lpfFc} Hz
              </span>
            </div>
            <input
              id="audio-fc"
              type="range"
              min={80}
              max={Math.min(6000, Math.floor(sampleRate / 2) - 50)}
              step={20}
              value={lpfFc}
              onChange={(e) => setLpfFc(Number(e.target.value))}
              className="w-full dsp-slider bg-slate-200 dark:bg-slate-800"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Fenêtre FFT
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['hann', 'hamming', 'blackman', 'rectangular'] as WindowType[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowType(w)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium capitalize border cursor-pointer ${
                    windowType === w
                      ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {w === 'rectangular' ? 'Rectangulaire' : w}
                </button>
              ))}
            </div>
          </div>
        </aside>

        <div className="xl:col-span-8 space-y-4">
          <SignalChart
            title="Comparaison Temporelle : Son enregistré vs Synthèse de Fourier"
            subtitle="Zoom sur 50 ms du segment actif · Superposition du signal original et de la somme des sinusoïdes"
            mode="time"
            xData={analysisData.timeAxis.subarray(0, visibleTimeCount)}
            yData={analysisData.slice.subarray(0, visibleTimeCount)}
            secondaryYData={
              enableLpf
                ? analysisData.filteredSlice.subarray(0, visibleTimeCount)
                : analysisData.synthSlice.subarray(0, visibleTimeCount)
            }
            primaryLabel="Original"
            secondaryLabel={enableLpf ? `Filtré LPF (${lpfFc} Hz)` : `Synthèse (${analysisData.extracted.length} sinus)`}
            xUnit="Temps (s)"
            yUnit="Amplitude"
            primaryColor="#3B82F6"
            secondaryColor="#A855F7"
            exportFileName="audio_comparaison_temps.png"
            height={250}
            isDark={isDark}
          />

          <SignalChart
            title="Spectre Unilatéral |X(f)| du Son Enregistré"
            subtitle={`Raies principales extraites pour la resynthèse · Δf = ${analysisData.spectrum.df.toFixed(2)} Hz`}
            mode="spectrum"
            xData={analysisData.spectrum.frequencies}
            yData={analysisData.spectrum.magnitudes}
            secondaryYData={enableLpf ? analysisData.filteredSpec.magnitudes : undefined}
            filterCurve={enableLpf ? analysisData.filterCurve : undefined}
            xMin={0}
            xMax={maxFreqView}
            primaryLabel="|X_rec(f)|"
            secondaryLabel="|X_LPF(f)|"
            xUnit="Fréquence (Hz)"
            yUnit="Amplitude"
            primaryColor="#8B5CF6"
            secondaryColor="#38BDF8"
            markers={enableLpf ? [{ x: lpfFc, label: `fc = ${lpfFc} Hz`, color: '#38BDF8' }] : []}
            peaks={analysisData.extracted.slice(0, 6).map((p) => ({
              x: p.frequency,
              y: p.amplitude,
              label: `${p.frequency.toFixed(0)} Hz`,
            }))}
            exportFileName="audio_spectre_fft.png"
            height={270}
            isDark={isDark}
          />
        </div>
      </div>

      {/* Extracted Fourier Components Table */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-[#1E2945]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Composantes sinusoïdales extraites (fi, Ai, φi) pour la synthèse audio
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ces fréquences sont additionnées pour reconstruire le timbre sonore enregistré.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportExtracted('xls')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => handleExportExtracted('csv')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-violet-400" />
              CSV
            </button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-100 dark:bg-[#141D35] text-slate-700 dark:text-slate-300 font-semibold">
              <tr>
                <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">#</th>
                <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Fréquence fi (Hz)</th>
                <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Amplitude Ai</th>
                <th className="py-2 px-4 border-b border-slate-200 dark:border-[#1E2945]">Phase φi (rad)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E2945] font-mono tabular-nums">
              {analysisData.extracted.map((c, idx) => (
                <tr key={`${c.frequency}-${idx}`} className="text-slate-700 dark:text-slate-200">
                  <td className="py-2 px-4">{idx + 1}</td>
                  <td className="py-2 px-4 font-semibold text-blue-600 dark:text-blue-400">{c.frequency.toFixed(2)}</td>
                  <td className="py-2 px-4 font-semibold text-violet-600 dark:text-violet-400">{c.amplitude.toFixed(5)}</td>
                  <td className="py-2 px-4">{c.phaseRad.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
