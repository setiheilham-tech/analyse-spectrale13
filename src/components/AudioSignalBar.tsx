import React, { useEffect, useState } from 'react';
import { Download, Square, Volume2 } from 'lucide-react';
import { exportSignalToWav, playSignalAudio, stopActiveAudio } from '../dsp/audioEngine';

interface AudioSignalBarProps {
  label: string;
  samples: Float64Array;
  sampleRate: number;
  secondarySamples?: Float64Array;
  secondaryLabel?: string;
  wavFilename?: string;
  defaultMultiplier?: number;
  allowMultiplier?: boolean;
}

export const AudioSignalBar: React.FC<AudioSignalBarProps> = ({
  label,
  samples,
  sampleRate,
  secondarySamples,
  secondaryLabel,
  wavFilename = 'signal_spectralab.wav',
  defaultMultiplier = 1,
  allowMultiplier = false,
}) => {
  const [playingTarget, setPlayingTarget] = useState<'primary' | 'secondary' | null>(null);
  const [multiplier, setMultiplier] = useState(defaultMultiplier);

  useEffect(() => {
    return () => {
      stopActiveAudio();
    };
  }, []);

  const handlePlay = (target: 'primary' | 'secondary') => {
    if (playingTarget === target) {
      stopActiveAudio();
      setPlayingTarget(null);
      return;
    }
    const data = target === 'secondary' && secondarySamples ? secondarySamples : samples;
    setPlayingTarget(target);
    playSignalAudio(data, sampleRate, {
      targetDurationSec: 1.6,
      playbackRateMultiplier: multiplier,
      onEnded: () => setPlayingTarget(null),
    });
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Volume2 className="w-4 h-4 text-blue-500" />
          Sortie Audio :
        </span>

        <button
          type="button"
          onClick={() => handlePlay('primary')}
          disabled={samples.length === 0}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            playingTarget === 'primary'
              ? 'bg-rose-600 text-white hover:bg-rose-500'
              : 'bg-gradient-to-r from-blue-600 to-violet-600 text-white hover:from-blue-500 hover:to-violet-500'
          }`}
        >
          {playingTarget === 'primary' ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              Stop {label}
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" />
              Écouter {label}
            </>
          )}
        </button>

        {secondarySamples && secondaryLabel && (
          <button
            type="button"
            onClick={() => handlePlay('secondary')}
            disabled={secondarySamples.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              playingTarget === 'secondary'
                ? 'border-rose-500 bg-rose-600 text-white'
                : 'border-violet-500/60 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20'
            }`}
          >
            {playingTarget === 'secondary' ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Stop {secondaryLabel}
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                Écouter {secondaryLabel}
              </>
            )}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {allowMultiplier && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Transposition audible :</span>
            {[1, 10, 20].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMultiplier(m)}
                className={`rounded-md px-2 py-1 font-mono text-xs border cursor-pointer ${
                  multiplier === m
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                ×{m}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() =>
            exportSignalToWav(
              playingTarget === 'secondary' && secondarySamples ? secondarySamples : samples,
              Math.max(8000, sampleRate * multiplier),
              wavFilename
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-blue-500" />
          WAV
        </button>
      </div>
    </div>
  );
};
