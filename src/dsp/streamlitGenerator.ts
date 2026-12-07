export interface StreamlitTemplateConfig {
  formula: string;
  manip2Fs: number;
  manip2N: number;
  waveform: string;
  f0: number;
  amplitude: number;
  manip3Fs: number;
  manip3N: number;
  fc: number;
}

export function generateStreamlitPythonCode(cfg: StreamlitTemplateConfig): string {
  const safeFormula = cfg.formula.replace(/"/g, '\\"');
  return `# -*- coding: utf-8 -*-
"""
Plateforme Interactive d'Analyse Spectrale — TP Traitement du Signal (GSTR1)
ENSA Tétouan · Université Abdelmalek Essaâdi · Dépt. Télécoms
Généré à partir du Compte Rendu : Manip. 2 (NI ELVIS II+ / Shannon) & Manip. 3 (FFT / Synthèse / LPF)

Exécution locale (hors-ligne) :
    pip install -r requirements.txt
    streamlit run app.py

Déploiement Cloud (Streamlit Community Cloud / Docker / Render) :
    streamlit run app.py --server.port 8501 --server.address 0.0.0.0
"""

import io
import math
import numpy as np
import pandas as pd
import plotly.graph_objects as go
from scipy import signal as sp_signal
from scipy.io import wavfile
import streamlit as st

# -----------------------------------------------------------------------------
# Configuration de la page & Thème Moderne Bleu / Violet
# -----------------------------------------------------------------------------
st.set_page_config(
    page_title="SpectraLab GSTR1 · Analyse Spectrale",
    page_icon="📡",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
    <style>
    .stApp {
        background: linear-gradient(160deg, #080C18 0%, #0E152B 55%, #13112B 100%);
        color: #F1F5F9;
    }
    h1, h2, h3 {
        color: #E2E8F0;
        font-family: 'Plus Jakarta Sans', 'Segoe UI', sans-serif;
    }
    .stTabs [data-baseweb="tab-list"] {
        gap: 8px;
        background-color: #0F1629;
        padding: 6px;
        border-radius: 10px;
        border: 1px solid #1E2945;
    }
    .stTabs [aria-selected="true"] {
        background: linear-gradient(90deg, #2563EB, #7C3AED) !important;
        color: #FFFFFF !important;
        border-radius: 8px;
    }
    div[data-testid="stMetric"] {
        background-color: #0F1629;
        border: 1px solid #1E2945;
        padding: 12px 16px;
        border-radius: 10px;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

# -----------------------------------------------------------------------------
# Fonctions DSP (FFT Unilatérale, Évaluation Sécurisée, Filtre Passe-Bas)
# -----------------------------------------------------------------------------
SAFE_ENV = {
    "np": np,
    "sin": np.sin,
    "cos": np.cos,
    "tan": np.tan,
    "abs": np.abs,
    "sqrt": np.sqrt,
    "exp": np.exp,
    "pi": np.pi,
    "e": np.e,
}


def compute_unilateral_fft(x: np.ndarray, fs: float, window: str = "Rectangulaire"):
    n = len(x)
    if window == "Hann":
        w = np.hanning(n)
    elif window == "Hamming":
        w = np.hamming(n)
    elif window == "Blackman":
        w = np.blackman(n)
    else:
        w = np.ones(n)

    cg = np.mean(w)
    xw = x * w
    fft_vals = np.fft.rfft(xw)
    freqs = np.fft.rfftfreq(n, d=1.0 / fs)
    mags = np.abs(fft_vals) / (n * cg)
    if n > 2:
        mags[1:-1 if n % 2 == 0 else None] *= 2.0
    return freqs, mags


def eval_formula(formula: str, t: np.ndarray, f1=1000.0, f2=2000.0, f3=8000.0) -> np.ndarray:
    expr = formula.replace("x(t)=", "").replace("x(t) =", "").replace("^", "**").strip()
    local_ctx = {**SAFE_ENV, "t": t, "w": 2 * np.pi * f1, "f1": f1, "f2": f2, "f3": f3}
    res = eval(expr, {"__builtins__": {}}, local_ctx)
    return np.broadcast_to(np.asarray(res, dtype=float), t.shape).copy()


def plot_trace(x_vals, y_vals, title, x_label, y_label, color="#3B82F6", fill=False, y2=None, name1="Signal", name2="Sortie"):
    fig = go.Figure()
    fig.add_trace(
        go.Scatter(
            x=x_vals,
            y=y_vals,
            mode="lines",
            name=name1,
            line=dict(color=color, width=2),
            fill="tozeroy" if fill else None,
            fillcolor="rgba(139, 92, 246, 0.16)" if fill else None,
        )
    )
    if y2 is not None:
        fig.add_trace(
            go.Scatter(
                x=x_vals,
                y=y2,
                mode="lines",
                name=name2,
                line=dict(color="#8B5CF6", width=2.2),
            )
        )
    fig.update_layout(
        title=title,
        xaxis_title=x_label,
        yaxis_title=y_label,
        template="plotly_dark",
        paper_bgcolor="#0F1629",
        plot_bgcolor="#080C18",
        height=340,
        margin=dict(l=40, r=20, t=42, b=36),
        xaxis=dict(gridcolor="#1E2945"),
        yaxis=dict(gridcolor="#1E2945"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
    )
    return fig


def to_excel_bytes(df: pd.DataFrame) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="Releves_TP")
    return buf.getvalue()


def to_wav_bytes(x: np.ndarray, fs: int, duration_sec: float = 1.5) -> bytes:
    safe_fs = max(8000, min(96000, int(fs)))
    total = max(len(x), int(safe_fs * duration_sec))
    tiled = np.resize(x - np.mean(x), total)
    peak = np.max(np.abs(tiled))
    norm = (tiled / peak * 0.75) if peak > 1e-6 else tiled
    pcm = np.int16(np.clip(norm, -1.0, 1.0) * 32767)
    buf = io.BytesIO()
    wavfile.write(buf, safe_fs, pcm)
    return buf.getvalue()


# -----------------------------------------------------------------------------
# En-tête de l'application
# -----------------------------------------------------------------------------
st.title("SpectraLab GSTR1 — Analyse Spectrale & Traitement du Signal")
st.caption("ENSA Tétouan · Dépt. Télécoms · Plateforme Interactive NI ELVIS II+ / LabVIEW (Offline & Cloud)")

tab_m2, tab_m3_fft, tab_m3_syn, tab_m3_lpf, tab_audio = st.tabs([
    "Manip. 2 · Échantillonnage & Shannon",
    "Manip. 3 · Spectre FFT (FGEN)",
    "Manip. 3 · Synthèse de Fourier (Gibbs)",
    "Manip. 3 · Filtre Passe-Bas (LPF)",
    "Audio & Synthèse Micro",
])

# =============================================================================
# MANIP. 2 : Acquisition, Formule Éditable & Repliement de Shannon
# =============================================================================
with tab_m2:
    col_ctrl, col_viz = st.columns([1, 2.2], gap="large")
    with col_ctrl:
        st.subheader("Paramètres ARB & DSA")
        preset = st.selectbox(
            "Signal prédéfini du TP",
            [
                "x(t) = cos(2*pi*1000*t) + 2*cos(2*pi*2000*t) + 5*cos(2*pi*8000*t)",
                "x1(t) = cos(2*pi*1000*t)",
                "x2(t) = cos(2*pi*1000*t) + 2*cos(2*pi*2000*t)",
                "Personnalisé",
            ],
        )
        formula = st.text_input("Formule éditable x(t)", value="${safeFormula}" if preset == "Personnalisé" else preset.split("=", 1)[1].strip())
        fs_m2 = st.slider("Fréquence d'échantillonnage fs (Hz)", min_value=1000, max_value=25000, value=${cfg.manip2Fs}, step=1000)
        n_m2 = st.number_input("Nombre d'échantillons N", min_value=128, max_value=20000, value=${cfg.manip2N}, step=100)
        window_m2 = st.selectbox("Fenêtre FFT", ["Rectangulaire", "Hann", "Hamming", "Blackman"], key="win_m2")

    with col_viz:
        t_m2 = np.arange(int(n_m2)) / float(fs_m2)
        try:
            x_m2 = eval_formula(formula, t_m2)
            freqs_m2, mags_m2 = compute_unilateral_fft(x_m2, float(fs_m2), window_m2)

            m1, m2, m3, m4 = st.columns(4)
            m1.metric("Nyquist (fs/2)", f"{fs_m2/2:,.0f} Hz")
            m2.metric("Résolution Δf", f"{fs_m2/n_m2:.2f} Hz")
            m3.metric("Pic Principal", f"{freqs_m2[np.argmax(mags_m2)]:.1f} Hz")
            shannon_ok = fs_m2 >= 16000
            m4.metric("Critère Shannon (8 kHz)", "Respecté" if shannon_ok else "Repliement")

            st.plotly_chart(
                plot_trace(t_m2[:min(300, len(t_m2))] * 1000, x_m2[:min(300, len(t_m2))], "Signal d'entrée x(t) (Domaine Temporel)", "Temps (ms)", "Amplitude", "#3B82F6"),
                use_container_width=True,
            )
            st.plotly_chart(
                plot_trace(freqs_m2, mags_m2, "Spectre Linéaire Unilatéral |X(f)|", "Fréquence (Hz)", "Amplitude", "#8B5CF6", fill=True),
                use_container_width=True,
            )

            # Tableau dynamique de repliement fs = 20 kHz -> 1 kHz
            alias_rows = []
            for f_step in range(20, 0, -1):
                fs_hz = f_step * 1000
                f_app = [abs(f - round(f / fs_hz) * fs_hz) / 1000.0 for f in (1000.0, 2000.0, 8000.0)]
                alias_rows.append({
                    "fs (kHz)": f_step,
                    "1 kHz -> (kHz)": round(f_app[0], 2),
                    "2 kHz -> (kHz)": round(f_app[1], 2),
                    "8 kHz -> (kHz)": round(f_app[2], 2),
                    "Statut": "Actuel" if fs_hz == fs_m2 else ("Shannon OK" if fs_hz >= 16000 else "Repliement"),
                })
            df_alias = pd.DataFrame(alias_rows)
            with st.expander("Tableau 1 — Balayage fs de 20 kHz à 1 kHz (Repliement théorique)"):
                st.dataframe(df_alias, use_container_width=True)
                st.download_button("Exporter Tableau Repliement (Excel)", data=to_excel_bytes(df_alias), file_name="manip2_repliement_shannon.xlsx")
        except Exception as err:
            st.error(f"Erreur dans la formule : {err}")

# =============================================================================
# MANIP. 3 PARTIE 1 : FFT (FGEN)
# =============================================================================
with tab_m3_fft:
    c1, c2 = st.columns([1, 2.2], gap="large")
    with c1:
        st.subheader("Générateur FGEN")
        wave_type = st.selectbox("Type de signal", ["Square Wave", "Triangle Wave", "Sawtooth Wave", "Sine Wave"], index=["square", "triangle", "sawtooth", "sine"].index("${cfg.waveform}"))
        f0_m3 = st.slider("Fréquence fondamentale f0 (Hz)", 5, 100, ${cfg.f0}, step=5)
        amp_m3 = st.slider("Amplitude A", 0.5, 5.0, float(${cfg.amplitude}), step=0.25)
        fs_m3 = st.number_input("fs (Hz)", 200, 10000, ${cfg.manip3Fs}, step=100)
        n_m3 = st.number_input("Échantillons N", 500, 20000, ${cfg.manip3N}, step=500)

    t_m3 = np.arange(int(n_m3)) / float(fs_m3)
    if wave_type == "Square Wave":
        x_m3 = amp_m3 * sp_signal.square(2 * np.pi * f0_m3 * t_m3)
    elif wave_type == "Triangle Wave":
        x_m3 = amp_m3 * sp_signal.sawtooth(2 * np.pi * f0_m3 * t_m3, width=0.5)
    elif wave_type == "Sawtooth Wave":
        x_m3 = amp_m3 * sp_signal.sawtooth(2 * np.pi * f0_m3 * t_m3)
    else:
        x_m3 = amp_m3 * np.sin(2 * np.pi * f0_m3 * t_m3)

    freqs_m3, mags_m3 = compute_unilateral_fft(x_m3, float(fs_m3))
    with c2:
        vis_samples = min(len(t_m3), int(0.35 * fs_m3))
        st.plotly_chart(plot_trace(t_m3[:vis_samples], x_m3[:vis_samples], f"{wave_type} — Domaine Temporel", "Temps (s)", "Amplitude", "#3B82F6"), use_container_width=True)
        st.plotly_chart(plot_trace(freqs_m3, mags_m3, "Spectre d'Amplitude Unilatéral |X(f)|", "Fréquence (Hz)", "Amplitude", "#8B5CF6", fill=True), use_container_width=True)

        # Relevé des harmoniques
        harm_rows = []
        df_bin = float(fs_m3) / float(n_m3)
        for n_rank in range(1, 14):
            f_h = n_rank * f0_m3
            if f_h >= fs_m3 / 2:
                break
            if wave_type == "Square Wave":
                theo = (4 * amp_m3) / (n_rank * np.pi) if n_rank % 2 == 1 else 0.0
            elif wave_type == "Triangle Wave":
                theo = (8 * amp_m3) / ((n_rank ** 2) * (np.pi ** 2)) if n_rank % 2 == 1 else 0.0
            elif wave_type == "Sawtooth Wave":
                theo = (2 * amp_m3) / (n_rank * np.pi)
            else:
                theo = amp_m3 if n_rank == 1 else 0.0
            if theo > 0:
                idx = int(round(f_h / df_bin))
                meas = float(np.max(mags_m3[max(0, idx - 1):min(len(mags_m3), idx + 2)]))
                err = ((meas - theo) / theo) * 100.0
                harm_rows.append({"Fréquence (Hz)": f_h, "Rang n": n_rank, "Amplitude mesurée": round(meas, 5), "Théorique": round(theo, 4), "Écart (%)": f"{err:+.2f}%"})
        df_harm = pd.DataFrame(harm_rows)
        st.dataframe(df_harm, use_container_width=True)
        st.download_button("Télécharger Relevés FFT (Excel)", data=to_excel_bytes(df_harm), file_name="manip3_releves_fft.xlsx")

# =============================================================================
# MANIP. 3 PARTIE 2 : Synthèse de Fourier (Phénomène de Gibbs)
# =============================================================================
with tab_m3_syn:
    st.subheader("Synthèse par somme de sinusoïdes & Phénomène de Gibbs")
    n_harm_syn = st.slider("Nombre d'harmoniques additionnés", 1, 25, 6)
    x_syn = np.zeros_like(t_m3)
    for k in range(1, n_harm_syn * 2, 2):
        amp_k = (4 * amp_m3) / (k * np.pi)
        x_syn += amp_k * np.sin(2 * np.pi * k * f0_m3 * t_m3)
    vis = min(len(t_m3), int(0.35 * fs_m3))
    st.plotly_chart(plot_trace(t_m3[:vis], x_syn[:vis], f"Synthèse de Fourier ({n_harm_syn} composantes impaires)", "Temps (s)", "Amplitude", "#8B5CF6", y2=amp_m3 * sp_signal.square(2 * np.pi * f0_m3 * t_m3[:vis]), name1="Synthèse", name2="Carré idéal"), use_container_width=True)

# =============================================================================
# MANIP. 3 PARTIE 3 : Filtre Passe-Bas (LPF real)
# =============================================================================
with tab_m3_lpf:
    st.subheader("Filtrage Passe-Bas (LPF réel Butterworth d'ordre 4)")
    fc_lpf = st.slider("Fréquence de coupure fc (Hz)", 1, int(fs_m3 // 2 - 5), ${cfg.fc})
    b, a = sp_signal.butter(4, fc_lpf / (fs_m3 / 2.0), btype="low")
    x_out = sp_signal.lfilter(b, a, x_m3)
    f_in, mag_in = compute_unilateral_fft(x_m3, float(fs_m3))
    f_out, mag_out = compute_unilateral_fft(x_out, float(fs_m3))
    vis = min(len(t_m3), int(0.45 * fs_m3))
    st.plotly_chart(plot_trace(t_m3[:vis], x_m3[:vis], "Comparaison Temporelle : x_in(t) vs x_out(t)", "Temps (s)", "Amplitude", "#3B82F6", y2=x_out[:vis], name1="Entrée x_in(t)", name2="Sortie filtrée x_out(t)"), use_container_width=True)
    st.plotly_chart(plot_trace(f_in, mag_in, "Comparaison Spectrale : |X_in(f)| vs |X_out(f)|", "Fréquence (Hz)", "Amplitude", "#3B82F6", y2=mag_out, name1="|X_in(f)|", name2="|X_out(f)|"), use_container_width=True)
    col_a1, col_a2 = st.columns(2)
    with col_a1:
        st.caption("Écouter Entrée x_in(t) (transposé ×20 si f0 < 40 Hz)")
        st.audio(to_wav_bytes(x_m3, int(fs_m3 * (20 if f0_m3 < 40 else 1))), format="audio/wav")
    with col_a2:
        st.caption(f"Écouter Sortie Filtrée x_out(t) (fc={fc_lpf} Hz)")
        st.audio(to_wav_bytes(x_out, int(fs_m3 * (20 if f0_m3 < 40 else 1))), format="audio/wav")

# =============================================================================
# ONGLET 5 : Enregistrement Audio & Resynthèse de Fourier
# =============================================================================
with tab_audio:
    st.subheader("Enregistrement Audio (Micro / WAV) & Synthèse par somme de sinusoïdes")
    audio_rec = st.audio_input("Enregistrer un son au microphone")
    audio_file = st.file_uploader("Ou importer un fichier WAV", type=["wav"])
    k_harm = st.slider("Nombre de sinusoïdes pour la resynthèse", 1, 30, 12)

    audio_source = audio_rec or audio_file
    if audio_source is not None:
        fs_rec, data_rec = wavfile.read(audio_source)
        if data_rec.ndim > 1:
            data_rec = data_rec[:, 0]
        x_rec = data_rec.astype(float)
        x_rec = x_rec / max(1.0, np.max(np.abs(x_rec)))
        n_fft = min(len(x_rec), 8192)
        seg = x_rec[:n_fft]
        freqs_rec, mags_rec = compute_unilateral_fft(seg, float(fs_rec), "Hann")
        phases_rec = np.angle(np.fft.rfft(seg * np.hanning(n_fft))) + np.pi / 2.0

        peaks_idx, _ = sp_signal.find_peaks(mags_rec, height=np.max(mags_rec) * 0.02)
        top_idx = peaks_idx[np.argsort(mags_rec[peaks_idx])[::-1][:k_harm]]
        t_rec = np.arange(len(seg)) / float(fs_rec)
        x_resynth = np.zeros_like(t_rec)
        for idx_p in top_idx:
            x_resynth += mags_rec[idx_p] * np.sin(2 * np.pi * freqs_rec[idx_p] * t_rec + phases_rec[idx_p])

        st.plotly_chart(plot_trace(t_rec[:min(len(t_rec), int(0.05 * fs_rec))], seg[:min(len(seg), int(0.05 * fs_rec))], "Signal Audio vs Synthèse de Fourier", "Temps (s)", "Amplitude", "#3B82F6", y2=x_resynth[:min(len(x_resynth), int(0.05 * fs_rec))], name1="Original", name2="Synthèse"), use_container_width=True)
        st.plotly_chart(plot_trace(freqs_rec[freqs_rec <= 4000], mags_rec[freqs_rec <= 4000], "Spectre Audio |X(f)|", "Fréquence (Hz)", "Amplitude", "#8B5CF6", fill=True), use_container_width=True)
        ca, cb = st.columns(2)
        ca.caption("Audio Original")
        ca.audio(to_wav_bytes(seg, int(fs_rec)), format="audio/wav")
        cb.caption(f"Synthèse Fourier ({len(top_idx)} sinusoïdes)")
        cb.audio(to_wav_bytes(x_resynth, int(fs_rec)), format="audio/wav")
`;
}

export const STREAMLIT_REQUIREMENTS = `streamlit>=1.39.0
numpy>=1.26.0
scipy>=1.13.0
pandas>=2.2.0
plotly>=5.24.0
openpyxl>=3.1.5
`;

export const STREAMLIT_CONFIG_TOML = `[theme]
base = "dark"
primaryColor = "#7C3AED"
backgroundColor = "#080C18"
secondaryBackgroundColor = "#0F1629"
textColor = "#F1F5F9"
font = "sans serif"

[server]
headless = true
enableCORS = false
`;

export const STREAMLIT_DOCKERFILE = `FROM python:3.11-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
EXPOSE 8501

HEALTHCHECK CMD curl --fail http://localhost:8501/_stcore/health || exit 1

ENTRYPOINT ["streamlit", "run", "app.py", "--server.port=8501", "--server.address=0.0.0.0"]
`;
