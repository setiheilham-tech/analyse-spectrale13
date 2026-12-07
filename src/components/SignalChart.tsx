import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { downloadCanvasPng } from '../utils/exporters';

export interface MarkerLine {
  x: number;
  label: string;
  color: string;
}

export interface PeakDot {
  x: number;
  y: number;
  label: string;
}

interface SignalChartProps {
  title: string;
  subtitle?: string;
  mode: 'time' | 'spectrum';
  xData: Float64Array;
  yData: Float64Array;
  secondaryYData?: Float64Array;
  secondaryLabel?: string;
  primaryLabel?: string;
  xUnit: string;
  yUnit: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  primaryColor?: string;
  secondaryColor?: string;
  markers?: MarkerLine[];
  peaks?: PeakDot[];
  filterCurve?: Float64Array;
  exportFileName?: string;
  height?: number;
  isDark?: boolean;
}

export const SignalChart: React.FC<SignalChartProps> = ({
  title,
  subtitle,
  mode,
  xData,
  yData,
  secondaryYData,
  secondaryLabel = 'Sortie',
  primaryLabel = 'Signal',
  xUnit,
  yUnit,
  xMin: propXMin,
  xMax: propXMax,
  yMin: propYMin,
  yMax: propYMax,
  primaryColor = mode === 'time' ? '#3B82F6' : '#8B5CF6',
  secondaryColor = '#A855F7',
  markers = [],
  peaks = [],
  filterCurve,
  exportFileName = 'spectre_tp.png',
  height = 290,
  isDark = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 700, height });
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; y2?: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50) {
        setSize({ width: Math.floor(rect.width), height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  // Compute bounds
  const len = Math.min(xData.length, yData.length);
  let xMin = propXMin ?? (len > 0 ? xData[0] : 0);
  let xMax = propXMax ?? (len > 0 ? xData[len - 1] : 1);
  if (xMax <= xMin) xMax = xMin + 1;

  let dataYMin = Infinity;
  let dataYMax = -Infinity;
  for (let i = 0; i < len; i++) {
    if (xData[i] < xMin || xData[i] > xMax) continue;
    const v = yData[i];
    if (v < dataYMin) dataYMin = v;
    if (v > dataYMax) dataYMax = v;
    if (secondaryYData && i < secondaryYData.length) {
      const v2 = secondaryYData[i];
      if (v2 < dataYMin) dataYMin = v2;
      if (v2 > dataYMax) dataYMax = v2;
    }
  }
  if (!Number.isFinite(dataYMin) || !Number.isFinite(dataYMax)) {
    dataYMin = mode === 'spectrum' ? 0 : -1;
    dataYMax = 1;
  }
  if (mode === 'spectrum') {
    dataYMin = 0;
    dataYMax = Math.max(0.1, dataYMax * 1.15);
  } else {
    const pad = Math.max(0.15, (dataYMax - dataYMin) * 0.14);
    if (Math.abs(dataYMax - dataYMin) < 1e-6) {
      dataYMin -= 1;
      dataYMax += 1;
    } else {
      dataYMin -= pad;
      dataYMax += pad;
    }
  }

  const yMin = propYMin ?? dataYMin;
  const yMax = propYMax ?? dataYMax;

  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const w = size.width;
    const h = size.height;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);

    // Background
    ctx.fillStyle = isDark ? '#070B16' : '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    const toPxX = (x: number) => padLeft + ((x - xMin) / (xMax - xMin)) * plotW;
    const toPxY = (y: number) => padTop + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

    // Grid lines
    const xTicks = 8;
    const yTicks = 5;
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';

    for (let i = 0; i <= xTicks; i++) {
      const gx = padLeft + (plotW * i) / xTicks;
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.08)';
      ctx.beginPath();
      ctx.moveTo(gx, padTop);
      ctx.lineTo(gx, padTop + plotH);
      ctx.stroke();

      const val = xMin + ((xMax - xMin) * i) / xTicks;
      const label = Math.abs(val) >= 1000 ? `${(val / 1000).toFixed(1)}k` : Number(val.toPrecision(3)).toString();
      ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
      ctx.textAlign = 'center';
      ctx.fillText(label, gx, padTop + plotH + 16);
    }

    for (let j = 0; j <= yTicks; j++) {
      const gy = padTop + (plotH * j) / yTicks;
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.08)';
      ctx.beginPath();
      ctx.moveTo(padLeft, gy);
      ctx.lineTo(padLeft + plotW, gy);
      ctx.stroke();

      const val = yMax - ((yMax - yMin) * j) / yTicks;
      ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
      ctx.textAlign = 'right';
      ctx.fillText(val.toFixed(2), padLeft - 8, gy + 4);
    }

    // Zero axis in time domain
    if (mode === 'time' && yMin < 0 && yMax > 0) {
      const zy = toPxY(0);
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.moveTo(padLeft, zy);
      ctx.lineTo(padLeft + plotW, zy);
      ctx.stroke();
    }

    // Plot area border
    ctx.strokeStyle = isDark ? '#1E2945' : '#CBD5E1';
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    // Clip to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();

    if (len > 0) {
      // Optional filter magnitude response overlay |H(f)|
      if (filterCurve && filterCurve.length === len) {
        ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(2, 132, 199, 0.55)';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < len; i++) {
          const x = xData[i];
          if (x < xMin || x > xMax) continue;
          const px = toPxX(x);
          const py = toPxY(filterCurve[i] * yMax * 0.85);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (mode === 'spectrum') {
        // Draw subtle area fill and crisp spectrum stems/lines
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        let started = false;
        let firstX = padLeft;
        let lastX = padLeft;
        for (let i = 0; i < len; i++) {
          const x = xData[i];
          if (x < xMin || x > xMax) continue;
          const px = toPxX(x);
          const py = toPxY(yData[i]);
          if (!started) {
            ctx.moveTo(px, py);
            firstX = px;
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
          lastX = px;
        }
        ctx.stroke();

        if (started) {
          ctx.lineTo(lastX, toPxY(0));
          ctx.lineTo(firstX, toPxY(0));
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
          grad.addColorStop(0, isDark ? 'rgba(139, 92, 246, 0.34)' : 'rgba(124, 58, 237, 0.22)');
          grad.addColorStop(1, 'rgba(59, 130, 246, 0.02)');
          ctx.fillStyle = grad;
          ctx.fill();
        }

        // Secondary spectrum overlay (e.g. |X_out(f)|)
        if (secondaryYData && secondaryYData.length === len) {
          ctx.strokeStyle = secondaryColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          let s2 = false;
          for (let i = 0; i < len; i++) {
            const x = xData[i];
            if (x < xMin || x > xMax) continue;
            const px = toPxX(x);
            const py = toPxY(secondaryYData[i]);
            if (!s2) {
              ctx.moveTo(px, py);
              s2 = true;
            } else {
              ctx.lineTo(px, py);
            }
          }
          ctx.stroke();
        }
      } else {
        // Time domain signal trace (downsampled min/max envelope if dense so peaks are never lost)
        const drawTrace = (arr: Float64Array, stroke: string, lineWidth: number, dashed = false) => {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lineWidth;
          if (dashed) ctx.setLineDash([5, 4]);
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < len; i++) {
            const x = xData[i];
            if (x < xMin || x > xMax) continue;
            const px = toPxX(x);
            const py = toPxY(arr[i]);
            if (!started) {
              ctx.moveTo(px, py);
              started = true;
            } else {
              ctx.lineTo(px, py);
            }
          }
          ctx.stroke();
          ctx.setLineDash([]);
        };

        drawTrace(yData, primaryColor, 1.9);
        if (secondaryYData && secondaryYData.length === len) {
          drawTrace(secondaryYData, secondaryColor, 2.0);
        }
      }
    }

    // Vertical reference markers (Nyquist, fc)
    for (const m of markers) {
      if (m.x >= xMin && m.x <= xMax) {
        const mx = toPxX(m.x);
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(mx, padTop);
        ctx.lineTo(mx, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = m.color;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = mx > padLeft + plotW - 90 ? 'right' : 'left';
        ctx.fillText(m.label, mx > padLeft + plotW - 90 ? mx - 5 : mx + 5, padTop + 14);
      }
    }

    // Spectral peak dots & labels
    for (const p of peaks) {
      if (p.x >= xMin && p.x <= xMax) {
        const px = toPxX(p.x);
        const py = toPxY(p.y);
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isDark ? '#E2E8F0' : '#0F172A';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.label, px, Math.max(padTop + 11, py - 8));
      }
    }

    // Crosshair hover
    if (hoverInfo) {
      ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverInfo.px, padTop);
      ctx.lineTo(hoverInfo.px, padTop + plotH);
      ctx.moveTo(padLeft, hoverInfo.py);
      ctx.lineTo(padLeft + plotW, hoverInfo.py);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // Axis unit labels
    ctx.fillStyle = isDark ? '#64748B' : '#64748B';
    ctx.font = '10px "DM Sans", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(xUnit, padLeft + plotW, h - 4);
    ctx.textAlign = 'left';
    ctx.fillText(yUnit, 8, 12);

    ctx.restore();
  }, [
    size,
    xData,
    yData,
    secondaryYData,
    filterCurve,
    xMin,
    xMax,
    yMin,
    yMax,
    mode,
    primaryColor,
    secondaryColor,
    markers,
    peaks,
    hoverInfo,
    isDark,
    xUnit,
    yUnit,
    len,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || len === 0) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const plotW = size.width - padLeft - padRight;
    const plotH = size.height - padTop - padBottom;
    if (px < padLeft || px > padLeft + plotW || py < padTop || py > padTop + plotH) {
      setHoverInfo(null);
      return;
    }

    const targetX = xMin + ((px - padLeft) / plotW) * (xMax - xMin);
    // Binary search nearest index
    let lo = 0;
    let hi = len - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xData[mid] < targetX) lo = mid + 1;
      else hi = mid;
    }
    const idx = lo > 0 && Math.abs(xData[lo - 1] - targetX) < Math.abs(xData[lo] - targetX) ? lo - 1 : lo;
    const snappedPx = padLeft + ((xData[idx] - xMin) / (xMax - xMin)) * plotW;
    const snappedPy = padTop + plotH - ((yData[idx] - yMin) / (yMax - yMin)) * plotH;

    setHoverInfo({
      x: xData[idx],
      y: yData[idx],
      y2: secondaryYData && idx < secondaryYData.length ? secondaryYData[idx] : undefined,
      px: snappedPx,
      py: Math.max(padTop, Math.min(padTop + plotH, snappedPy)),
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1E2945] bg-white dark:bg-[#0F1629] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-[#1E2945]">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{title}</h3>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-xs" style={{ backgroundColor: primaryColor }} />
              {primaryLabel}
            </span>
            {secondaryYData && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-xs" style={{ backgroundColor: secondaryColor }} />
                {secondaryLabel}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => downloadCanvasPng(canvasRef.current, exportFileName)}
            title="Télécharger une capture PNG pour le compte rendu"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080C18] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture PNG
          </button>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          className="block cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
        />
        {hoverInfo && (
          <div className="pointer-events-none absolute top-2.5 right-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#090D1A]/95 px-2.5 py-1 text-[11px] font-mono tabular-nums text-slate-800 dark:text-slate-200 shadow-sm">
            <span>{mode === 'time' ? 't' : 'f'} = {hoverInfo.x.toFixed(mode === 'time' ? 4 : 1)} {mode === 'time' ? 's' : 'Hz'}</span>
            <span className="mx-2 text-slate-400">|</span>
            <span className="text-blue-600 dark:text-blue-400">{primaryLabel}: {hoverInfo.y.toFixed(4)}</span>
            {hoverInfo.y2 !== undefined && (
              <>
                <span className="mx-2 text-slate-400">|</span>
                <span className="text-violet-600 dark:text-violet-400">{secondaryLabel}: {hoverInfo.y2.toFixed(4)}</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
