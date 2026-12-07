import React, { useEffect, useState } from 'react';
import { Download, Moon, Sun } from 'lucide-react';
import { AudioSynthesisLab } from './components/AudioSynthesisLab';
import { Manip2Lab, Manip2State } from './components/Manip2Lab';
import { Manip3Lab, Manip3State } from './components/Manip3Lab';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { StreamlitStudio } from './components/StreamlitStudio';
import { generateStreamlitPythonCode } from './dsp/streamlitGenerator';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { downloadTextFile } from './utils/exporters';

type MainSection = 'manip2' | 'manip3' | 'audio' | 'streamlit';

export default function App() {
  const [activeSection, setActiveSection] = useState<MainSection>('manip2');
  const [isDark, setIsDark] = useState(true);
  const isOnline = useOnlineStatus();

  const [manip2, setManip2] = useState<Manip2State>({
    formula: 'cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)',
    fs: 20000,
    numSamples: 1000,
    windowType: 'rectangular',
    viewMs: 5,
  });

  const [manip3, setManip3] = useState<Manip3State>({
    subTab: 'fft',
    waveform: 'square',
    f0: 10,
    amplitude: 1,
    fs: 1000,
    numSamples: 10000,
    windowType: 'rectangular',
    fc: 110,
    filterTopology: 'butterworth-4',
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const streamlitConfig = {
    formula: manip2.formula,
    manip2Fs: manip2.fs,
    manip2N: manip2.numSamples,
    waveform: manip3.waveform,
    f0: manip3.f0,
    amplitude: manip3.amplitude,
    manip3Fs: manip3.fs,
    manip3N: manip3.numSamples,
    fc: manip3.fc,
  };

  const handleQuickDownloadPython = () => {
    const code = generateStreamlitPythonCode(streamlitConfig);
    downloadTextFile('app.py', code);
  };

  const handleSelectSection = (sec: MainSection) => {
    setActiveSection(sec);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#080C18] dark:text-slate-100 transition-colors">
      {/* Top Navigation Bar — Strict 3-Zone Contract */}
      <header className="border-b border-slate-200 dark:border-[#1E2945] bg-white/95 dark:bg-[#090D1A]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection('manip2');
            }}
            className="font-display text-lg font-bold tracking-tight bg-gradient-to-r from-blue-600 to-violet-600 dark:from-blue-400 dark:to-violet-400 bg-clip-text text-transparent whitespace-nowrap shrink-0"
          >
            SpectraLab GSTR1
          </a>

          {/* Zone 2: 4 concise single-line navigation links */}
          <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => handleSelectSection('manip2')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'manip2'
                  ? 'border-violet-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Manip. 2
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('manip3')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'manip3'
                  ? 'border-violet-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Manip. 3
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('audio')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'audio'
                  ? 'border-violet-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Audio &amp; Synthèse
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('streamlit')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'streamlit'
                  ? 'border-violet-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Python Streamlit
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleQuickDownloadPython}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2 text-xs font-medium text-white hover:from-blue-500 hover:to-violet-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Télécharger app.py
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <div className="md:hidden border-b border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#090D1A] px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'manip2', label: 'Manip. 2' },
            { id: 'manip3', label: 'Manip. 3' },
            { id: 'audio', label: 'Audio & Synthèse' },
            { id: 'streamlit', label: 'Python Streamlit' },
          ] as { id: MainSection; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectSection(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
              activeSection === item.id
                ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Workspace Context Header & Utility Toolbar */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#1E2945]">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Université Abdelmalek Essaâdi · ENSA Tétouan · Filière GSTR1 · NI ELVIS II+ &amp; LabVIEW
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              {activeSection === 'manip2' && 'Manip. 2 — Acquisition & Analyse Spectrale (Shannon)'}
              {activeSection === 'manip3' && 'Manip. 3 — FFT, Synthèse de Fourier & Filtre Passe-Bas'}
              {activeSection === 'audio' && 'Audio & Synthèse — Enregistrement Micro & Resynthèse de Fourier'}
              {activeSection === 'streamlit' && 'Programme Python Streamlit & Déploiement Local / Cloud'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {isOnline ? '● En ligne (prêt hors-ligne)' : '▲ Hors-ligne (calcul local)'}
            </span>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Activer le mode clair' : 'Activer le mode sombre'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1629] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-600" />}
              {isDark ? 'Mode Clair' : 'Mode Sombre'}
            </button>
          </div>
        </section>

        {/* Active View */}
        {activeSection === 'manip2' && (
          <Manip2Lab state={manip2} onChange={setManip2} isDark={isDark} />
        )}

        {activeSection === 'manip3' && (
          <Manip3Lab state={manip3} onChange={setManip3} isDark={isDark} />
        )}

        {activeSection === 'audio' && <AudioSynthesisLab isDark={isDark} />}

        {activeSection === 'streamlit' && <StreamlitStudio config={streamlitConfig} />}
      </main>

      <footer className="border-t border-slate-200 dark:border-[#1E2945] py-4 px-4 sm:px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>TP Traitement du Signal · ENSA Tétouan · Laboratoires RSAID / TST</span>
          <span>Calcul DSP embarqué (client-side) · Compatible Hors-Ligne PWA &amp; Python Streamlit</span>
        </div>
      </footer>

      <OfflineIndicator />
    </div>
  );
}
