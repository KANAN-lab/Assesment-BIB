import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Award, ShieldCheck, BarChart3, Target, HelpCircle, CheckCircle2, Info } from 'lucide-react';
import type { WorkerProfile } from '../types/assessment';
import { WorkerEntity } from '../domain/WorkerEntity';
import { SystemConfigService } from '../domain/SystemConfigService';
import { computeWorkerBehaviorScore, type BehaviorScoreBreakdown } from '../lib/bibBehaviorService';

interface BibScoreInfoModalProps {
  worker: WorkerProfile;
  onClose: () => void;
}

const INTEGRITY_SCALE_LEGEND = [
  { level: '1', label: 'Sangat Kurang', desc: 'Pelanggaran berulang / abai prosedur', color: 'text-rose-300 bg-rose-500/15 border-rose-500/30' },
  { level: '2', label: 'Kurang', desc: 'Sering perlu ditegur / kurang konsisten', color: 'text-rose-200 bg-rose-500/10 border-rose-500/20' },
  { level: '3', label: 'Cukup (Standar)', desc: 'Memenuhi standar dasar kerja', color: 'text-amber-300 bg-amber-500/15 border-amber-500/30' },
  { level: '4', label: 'Baik', desc: 'Konsisten & patuh SOP secara mandiri', color: 'text-emerald-200 bg-emerald-500/10 border-emerald-500/25' },
  { level: '5', label: 'Teladan', desc: 'Sangat konsisten & jadi panutan tim', color: 'text-emerald-300 bg-emerald-500/20 border-emerald-400/35' },
];

const GRADE_SCALE = [
  { range: '90 – 100', label: 'Excellent (A+)', desc: 'Kompeten penuh, disiplin & konsisten menjadi teladan', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25' },
  { range: '80 – 89.9', label: 'Good (A · Kompeten)', desc: 'Memenuhi standar kompetensi & integritas operasional', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/25' },
  { range: '70 – 79.9', label: 'Fair (B · Pengawasan)', desc: 'Perlu pendampingan pengawas pada beberapa indikator', color: 'text-amber-400 bg-amber-500/10 border-amber-500/25' },
  { range: '< 70', label: 'Perlu Evaluasi (C)', desc: 'Wajib evaluasi & program Re-Training K3/SOP', color: 'text-rose-400 bg-rose-500/10 border-rose-500/25' },
];

export const BibScoreInfoModal: React.FC<BibScoreInfoModalProps> = ({ worker, onClose }) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [behaviorDetail, setBehaviorDetail] = useState<BehaviorScoreBreakdown | null>(null);
  const targetDays = SystemConfigService.getConfig().behaviorTargetWorkDays || 20;

  useEffect(() => {
    let cancelled = false;
    computeWorkerBehaviorScore(worker)
      .then((res) => {
        if (!cancelled) setBehaviorDetail(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [worker.id, worker.role, worker.division]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 50);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const behavior = Number(worker.bibScores?.behavior ?? 0);
  const integrity = Number(worker.bibScores?.integrity ?? 0);
  const benchmark = Number(worker.bibScores?.benchmark ?? 0);
  const totalScore = Number(worker.bibScores?.totalScore ?? 0);
  const isAudited = WorkerEntity.isOfficiallyAudited(worker);

  const behaviorContrib = Number((behavior * 0.30).toFixed(2));
  const integrityContrib = Number((integrity * 0.30).toFixed(2));
  const benchmarkContrib = Number((benchmark * 0.40).toFixed(2));

  const statusBadge = !isAudited
    ? { text: 'Belum Diaudit Resmi', cls: 'bg-zinc-800 text-zinc-300 border-zinc-700' }
    : totalScore >= 90
    ? { text: 'Excellent · A+', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
    : totalScore >= 80
    ? { text: 'Kompeten · A', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' }
    : totalScore >= 70
    ? { text: 'Pengawasan · B', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
    : { text: 'Perlu Evaluasi · C', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' };

  const pillars = [
    {
      code: 'B',
      name: 'Behavior (Kebiasaan Kerja Aman & SOP)',
      weight: '30%',
      score: behavior,
      contrib: behaviorContrib,
      icon: BarChart3,
      accent: 'text-emerald-400',
      barColor: 'bg-emerald-500',
      source: behaviorDetail
        ? `Otomatis dari aktivitas PDA/Kiosk (30 hari, target ${behaviorDetail.targetWorkDays} hari kerja): Pre-Shift ${behaviorDetail.checklistDays}/${behaviorDetail.targetWorkDays} hr (40%) · Kuis Safety ${behaviorDetail.quizDays}/${behaviorDetail.targetWorkDays} hr (30%) · Modul SOP Role ${behaviorDetail.sopCompleted}/${behaviorDetail.sopTotal} (30%).`
        : `Otomatis dari aktivitas PDA/Kiosk (target ${targetDays} hari kerja/30 hari): Pre-Shift Checklist (40%) + Kuis Safety Harian (30%) + Penyelesaian Modul SOP Role (30%).`,
    },
    {
      code: 'I',
      name: 'Integrity (Integritas Universal)',
      weight: '30%',
      score: integrity,
      contrib: integrityContrib,
      icon: ShieldCheck,
      accent: 'text-cyan-400',
      barColor: 'bg-cyan-500',
      source: 'Penilaian 4 indikator universal (Kejujuran Data & Laporan, Disiplin Waktu & Shift, Kepatuhan SOP Mandiri, Tanggung Jawab & Serah Terima) skala 1–5, dikurangi potongan otomatis jika ada sanksi K3 aktif.',
    },
    {
      code: 'Bn',
      name: 'Benchmark (Standar Kompetensi Jabatan)',
      weight: '40%',
      score: benchmark,
      contrib: benchmarkContrib,
      icon: Target,
      accent: 'text-amber-400',
      barColor: 'bg-amber-500',
      source: '100% murni dari hasil Audit Matriks Kompetensi 54 item sesuai peran oleh Pengawas/HR (nilai riil 0–100 tanpa floor).',
    },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] overflow-y-auto bg-black/85 backdrop-blur-sm p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bib-info-modal-title"
        className="relative w-full max-w-2xl max-h-[88vh] m-auto bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-950/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="bib-info-modal-title" className="text-sm sm:text-base font-black text-white truncate">
                Apa Itu Skor BIB & Cara Perhitungannya?
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                Rincian transparan untuk <strong className="text-zinc-200">{worker.name}</strong> ({worker.role} · {worker.division})
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan Skor BIB"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 custom-scrollbar text-xs">
          {/* Definisi Ringkas */}
          <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start gap-2.5">
            <HelpCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-zinc-300 leading-relaxed">
              <p>
                <strong className="text-white">Skor BIB</strong> adalah singkatan dari <strong className="text-emerald-400">Behavior</strong>, <strong className="text-cyan-400">Integrity</strong>, dan <strong className="text-amber-400">Benchmark</strong> — nilai mutu kompetensi &amp; kedisiplinan kerja berskala <strong className="text-white">0 – 100</strong>.
              </p>
              <p className="text-[11px] text-zinc-400">
                Berbeda dengan <strong className="text-zinc-200">Poin Reward (PTS)</strong> yang bisa ditukar hadiah, Skor BIB mencerminkan kelayakan kompetensi kerja Anda berdasarkan audit resmi Pengawas &amp; catatan K3.
              </p>
            </div>
          </div>

          {/* Kartu Skor Aktual & Rumus Live */}
          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Skor BIB Aktual Saat Ini</div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-black text-white font-mono">{totalScore.toFixed(1)}</span>
                  <span className="text-xs text-zinc-500">/ 100</span>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${statusBadge.cls}`}>
                {statusBadge.text}
              </span>
            </div>

            {!isAudited && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px] flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Profil ini <strong>belum menjalani Audit Matriks resmi</strong> oleh Pengawas (Benchmark masih 0). Setelah diaudit, ketiga pilar BIB akan terisi penuh secara otomatis.
                </span>
              </div>
            )}

            {/* Rumus Transparan */}
            <div className="p-3 rounded-lg bg-zinc-900/90 border border-zinc-800 font-mono text-[11px] text-zinc-300 space-y-1">
              <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-zinc-500">Rumus Perhitungan</div>
              <div className="text-zinc-200">
                Skor BIB = (Behavior × 30%) + (Integrity × 30%) + (Benchmark × 40%)
              </div>
              <div className="text-emerald-300">
                = ({behavior.toFixed(0)} × 0.30) + ({integrity.toFixed(0)} × 0.30) + ({benchmark.toFixed(0)} × 0.40)
                {' = '}
                {behaviorContrib.toFixed(2)} + {integrityContrib.toFixed(2)} + {benchmarkContrib.toFixed(2)}
                {' = '}
                <strong className="text-white">{totalScore.toFixed(1)}</strong>
              </div>
            </div>

            {/* 3 Pilar Breakdown */}
            <div className="space-y-2.5">
              {pillars.map((p) => {
                const Icon = p.icon;
                const pct = Math.max(0, Math.min(100, p.score));
                return (
                  <div key={p.code} className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${p.accent}`} />
                        <span className="font-bold text-white truncate">{p.name}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
                          Bobot {p.weight}
                        </span>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <span className="font-black text-white">{p.score.toFixed(1)}</span>
                        <span className="text-[10px] text-zinc-500 ml-1.5">(+{p.contrib.toFixed(1)})</span>
                      </div>
                    </div>
                    <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${p.barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">{p.source}</p>
                    {p.code === 'I' && (
                      <div className="pt-2 mt-1 border-t border-zinc-800/80 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-cyan-300 font-semibold">
                          <span>Acuan Skala 1–5 (Standar Likert 5-Tingkat · selaras Level 1–5 Matriks)</span>
                          <span className="font-mono text-zinc-400">(Total / 20) × 100 − Sanksi Aktif</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5">
                          {INTEGRITY_SCALE_LEGEND.map((s) => (
                            <div key={s.level} className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800/90 space-y-0.5">
                              <span className={`inline-block px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${s.color}`}>
                                {s.level} · {s.label}
                              </span>
                              <div className="text-[10px] text-zinc-400 leading-tight">{s.desc}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Skala Predikat */}
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Standar Predikat Kelayakan BIB</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {GRADE_SCALE.map((g) => (
                <div key={g.range} className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white text-[11px]">{g.label}</div>
                    <div className="text-[10px] text-zinc-400 mt-0.5">{g.desc}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold shrink-0 ${g.color}`}>
                    {g.range}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Tips Praktis */}
          <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-[11px] text-emerald-200/90 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              <strong>Cara menjaga Skor BIB tetap tinggi:</strong> penuhi standar kompetensi peran saat audit Pengawas, jaga kejujuran data &amp; ketepatan shift, patuhi SOP K3 tanpa pelanggaran aktif, dan selesaikan modul SOP yang ditugaskan.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/70 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition"
          >
            Saya Mengerti
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
