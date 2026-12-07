import React, { useMemo, useState } from 'react';
import { Check, Cloud, Copy, Download, Laptop, Server, Terminal } from 'lucide-react';
import {
  generateStreamlitPythonCode,
  STREAMLIT_CONFIG_TOML,
  STREAMLIT_DOCKERFILE,
  STREAMLIT_REQUIREMENTS,
  StreamlitTemplateConfig,
} from '../dsp/streamlitGenerator';
import { downloadTextFile } from '../utils/exporters';

type CodeFileKey = 'app.py' | 'requirements.txt' | 'config.toml' | 'Dockerfile';

interface StreamlitStudioProps {
  config: StreamlitTemplateConfig;
}

export const StreamlitStudio: React.FC<StreamlitStudioProps> = ({ config }) => {
  const [selectedFile, setSelectedFile] = useState<CodeFileKey>('app.py');
  const [copied, setCopied] = useState(false);

  const pythonCode = useMemo(() => generateStreamlitPythonCode(config), [config]);

  const fileContents: Record<CodeFileKey, { code: string; downloadName: string; desc: string }> = {
    'app.py': {
      code: pythonCode,
      downloadName: 'app.py',
      desc: 'Programme Python Streamlit complet (Manip. 2 + Manip. 3 + Export Excel + Thème Bleu/Violet)',
    },
    'requirements.txt': {
      code: STREAMLIT_REQUIREMENTS,
      downloadName: 'requirements.txt',
      desc: 'Dépendances Python nécessaires pour exécution locale hors-ligne ou Cloud',
    },
    'config.toml': {
      code: STREAMLIT_CONFIG_TOML,
      downloadName: 'config.toml',
      desc: 'Placer dans .streamlit/config.toml pour le thème moderne sombre bleu & violet',
    },
    Dockerfile: {
      code: STREAMLIT_DOCKERFILE,
      downloadName: 'Dockerfile',
      desc: 'Conteneur portable pour déploiement flexible sur serveur local, Render, Railway ou Cloud Run',
    },
  };

  const active = fileContents[selectedFile];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(active.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Deployment Flexibility Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5">
          <div className="flex items-center gap-2.5 text-blue-600 dark:text-blue-400 font-semibold text-sm">
            <Laptop className="w-4 h-4" />
            Serveur Local / Hors-Ligne (Python)
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Exécutez le programme Streamlit directement sur votre PC sans connexion Internet après installation des paquets :
          </p>
          <pre className="mt-3 rounded-lg bg-slate-100 dark:bg-[#080C18] border border-slate-200 dark:border-slate-800 p-2.5 text-[11px] font-mono text-slate-800 dark:text-blue-300 overflow-x-auto">
            pip install -r requirements.txt{'\n'}streamlit run app.py
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5">
          <div className="flex items-center gap-2.5 text-violet-600 dark:text-violet-400 font-semibold text-sm">
            <Cloud className="w-4 h-4" />
            Déploiement Cloud (En ligne)
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Publiez gratuitement sur Streamlit Community Cloud, Hugging Face Spaces ou Render en poussant <code className="font-mono">app.py</code> et <code className="font-mono">requirements.txt</code> sur GitHub.
          </p>
          <pre className="mt-3 rounded-lg bg-slate-100 dark:bg-[#080C18] border border-slate-200 dark:border-slate-800 p-2.5 text-[11px] font-mono text-slate-800 dark:text-violet-300 overflow-x-auto">
            streamlit run app.py --server.port 8501 --server.address 0.0.0.0
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] p-5">
          <div className="flex items-center gap-2.5 text-sky-600 dark:text-sky-400 font-semibold text-sm">
            <Server className="w-4 h-4" />
            Docker &amp; Mode Web PWA Hors-Ligne
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Utilisez le <code className="font-mono">Dockerfile</code> ci-dessous pour conteneuriser l’app, ou installez cette interface Web directement en mode hors-ligne (PWA).
          </p>
          <pre className="mt-3 rounded-lg bg-slate-100 dark:bg-[#080C18] border border-slate-200 dark:border-slate-800 p-2.5 text-[11px] font-mono text-slate-800 dark:text-sky-300 overflow-x-auto">
            docker build -t spectralab .{'\n'}docker run -p 8501:8501 spectralab
          </pre>
        </div>
      </div>

      {/* Synchronized Code Viewer & Exporter */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1E2945]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['app.py', 'requirements.txt', 'config.toml', 'Dockerfile'] as CodeFileKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedFile(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer ${
                  selectedFile === key
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                    : 'bg-slate-100 dark:bg-[#080C18] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                {key}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copié' : 'Copier'}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(active.downloadName, active.code)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-3.5 py-1.5 text-xs font-medium text-white hover:from-blue-500 hover:to-violet-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Télécharger {active.downloadName}
            </button>
          </div>
        </div>

        <div className="px-4 py-2 bg-slate-50 dark:bg-[#0B1020] border-b border-slate-200 dark:border-[#1E2945] text-xs text-slate-600 dark:text-slate-400">
          {active.desc} · Synchronisé avec vos paramètres actuels (f₀ = {config.f0} Hz, fs = {config.manip2Fs} Hz, fc = {config.fc} Hz)
        </div>

        <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50/60 dark:bg-[#070B16] overflow-x-auto max-h-[540px]">
          <code>{active.code}</code>
        </pre>
      </div>
    </div>
  );
};
