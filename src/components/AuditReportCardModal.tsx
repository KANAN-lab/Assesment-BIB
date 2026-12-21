import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Award,
  Calendar,
  UserCheck,
  ShieldCheck,
  BarChart3,
  Target,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronDown,
  ChevronUp,
  Download,
  AlertTriangle,
  MessageSquare,
  FileCheck,
  Loader2,
} from 'lucide-react';
import type { CompetencyAuditSession, AuditCategorySummarySnapshot } from '../types/assessment';
import { matrixEngine } from '../domain/CompetencyMatrixEngine';
import { isBackdatedSession } from '../lib/auditSessionService';

interface AuditReportCardModalProps {
  session: CompetencyAuditSession;
  siblingSessions?: CompetencyAuditSession[]; // Sesi lain dalam bulan yang sama (untuk switcher tanggal)
  previousSession?: CompetencyAuditSession | null; // Sesi tepat sebelumnya untuk hitung delta
  onClose: () => void;
}

const INTEGRITY_LABELS: { key: 'honesty' | 'punctuality' | 'compliance' | 'accountability'; label: string }[] = [
  { key: 'honesty', label: 'Kejujuran Data & Laporan' },
  { key: 'punctuality', label: 'Disiplin Waktu & Shift' },
  { key: 'compliance', label: 'Kepatuhan SOP Mandiri' },
  { key: 'accountability', label: 'Tanggung Jawab & Shift' },
];

function formatDateTimeWib(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return (
    d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }) + ' WIB'
  );
}

function formatShortDateWib(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  });
}

function getGradeMeta(score: number) {
  if (score >= 90) return { label: 'Excellent · A+', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', scoreCls: 'text-emerald-400' };
  if (score >= 80) return { label: 'Kompeten · A', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', scoreCls: 'text-indigo-400' };
  if (score >= 70) return { label: 'Pengawasan · B', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', scoreCls: 'text-amber-400' };
  return { label: 'Perlu Evaluasi · C', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30', scoreCls: 'text-rose-400' };
}

export const AuditReportCardModal: React.FC<AuditReportCardModalProps> = ({
  session,
  siblingSessions,
  previousSession,
  onClose,
}) => {
  const [activeSession, setActiveSession] = useState<CompetencyAuditSession>(session);
  const [showItemDetails, setShowItemDetails] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setActiveSession(session);
  }, [session]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 50);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const sortedSiblings = useMemo(() => {
    if (!siblingSessions || siblingSessions.length <= 1) return [];
    return [...siblingSessions].sort(
      (a, b) => new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime()
    );
  }, [siblingSessions]);

  // Delta dibandingkan sesi sebelumnya (jika melihat sesi lain di bulan yang sama, bandingkan dengan sesi tepat sebelumnya di daftar sibling jika ada)
  const effectivePrevSession = useMemo(() => {
    if (sortedSiblings.length > 1) {
      const idx = sortedSiblings.findIndex((s) => s.id === activeSession.id);
      if (idx >= 0 && idx < sortedSiblings.length - 1) {
        return sortedSiblings[idx + 1];
      }
    }
    return previousSession ?? null;
  }, [sortedSiblings, activeSession.id, previousSession]);

  const deltaScore = useMemo(() => {
    if (!effectivePrevSession) return null;
    return Number((activeSession.bibTotalScore - effectivePrevSession.bibTotalScore).toFixed(1));
  }, [activeSession.bibTotalScore, effectivePrevSession]);

  const roleKey = useMemo(
    () => matrixEngine.resolveRoleColumnKey(activeSession.roleSnapshot),
    [activeSession.roleSnapshot]
  );

  // Gunakan categorySummaries tersimpan, atau hitung langsung dari itemScores snapshot (penting untuk data baseline)
  const categorySummaries = useMemo<AuditCategorySummarySnapshot[]>(() => {
    if (activeSession.categorySummaries && activeSession.categorySummaries.length > 0) {
      return activeSession.categorySummaries;
    }
    if (activeSession.itemScores && Object.keys(activeSession.itemScores).length > 0) {
      return matrixEngine
        .calculateCategorySummaries(
          activeSession.roleSnapshot,
          activeSession.itemScores,
          activeSession.bibTotalScore
        )
        .map((c) => ({
          category: c.category,
          auditedScore: c.auditedScore,
          maxScore: c.maxScore,
          percentage: c.percentage,
          itemCount: c.itemCount,
        }));
    }
    return [];
  }, [activeSession]);

  const roleMatrixItems = useMemo(() => {
    if (!activeSession.itemScores || Object.keys(activeSession.itemScores).length === 0) return [];
    return matrixEngine
      .getItems()
      .filter((item) => (item.maxScores[roleKey] ?? 0) > 0)
      .map((item) => {
        const max = item.maxScores[roleKey] ?? 0;
        const score = Number(activeSession.itemScores?.[item.id] ?? 0);
        return {
          id: item.id,
          category: item.category,
          title: item.title,
          score,
          max,
          isBelowTarget: score < max,
        };
      });
  }, [activeSession.itemScores, roleKey]);

  const grade = getGradeMeta(activeSession.bibTotalScore);
  // Deteksi bobot arsip (rumus baru 30/30/40 vs arsip historis lama 35/30/35) agar kontribusi selalu cocok dengan total
  const diffNew = Math.abs(
    activeSession.bibTotalScore -
      (activeSession.bibBehavior * 0.30 + activeSession.bibIntegrity * 0.30 + activeSession.bibBenchmark * 0.40)
  );
  const diffLegacy = Math.abs(
    activeSession.bibTotalScore -
      (activeSession.bibBehavior * 0.35 + activeSession.bibIntegrity * 0.30 + activeSession.bibBenchmark * 0.35)
  );
  const isLegacyWeights = diffLegacy + 0.15 < diffNew;
  const wB = isLegacyWeights ? 0.35 : 0.30;
  const wI = 0.30;
  const wBn = isLegacyWeights ? 0.35 : 0.40;
  const wBLabel = isLegacyWeights ? '35%' : '30%';
  const wBnLabel = isLegacyWeights ? '35%' : '40%';

  const bContrib = (activeSession.bibBehavior * wB).toFixed(2);
  const iContrib = (activeSession.bibIntegrity * wI).toFixed(2);
  const bnContrib = (activeSession.bibBenchmark * wBn).toFixed(2);

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const doc = new jsPDF('p', 'mm', 'a4');
      const pw = doc.internal.pageSize.getWidth();

      // Header
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pw, 28, 'F');
      doc.setFillColor(16, 185, 129);
      doc.rect(0, 27, pw, 1.2, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('PT. DAYA ANUGRAH MULYA — KARTU HASIL PENILAIAN KOMPETENSI (BIB)', 14, 11);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      doc.text(`Tanggal Audit: ${formatDateTimeWib(activeSession.auditedAt)} | Pengawas: ${activeSession.auditorName}`, 14, 18);
      doc.text(`Periode: ${activeSession.periodMonth} | ID Sesi: ${activeSession.id.slice(0, 12)}`, 14, 23.5);

      // Worker Info Box
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(14, 33, pw - 28, 22, 2, 2, 'FD');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`${activeSession.workerName} (${activeSession.employeeId || '-'})`, 18, 40.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Peran Saat Dinilai: ${activeSession.roleSnapshot} · Divisi ${activeSession.divisionSnapshot}`, 18, 46.5);
      doc.text(`Predikat Kelayakan: ${grade.label}`, 18, 52);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(5, 150, 105);
      doc.text(`${activeSession.bibTotalScore.toFixed(1)} / 100`, pw - 18, 45, { align: 'right' });
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `B:${activeSession.bibBehavior.toFixed(0)} · I:${activeSession.bibIntegrity.toFixed(0)} · Bn:${activeSession.bibBenchmark.toFixed(0)}`,
        pw - 18,
        51,
        { align: 'right' }
      );

      // 3 Pillars Table
      autoTable(doc, {
        startY: 60,
        head: [['PILAR BIB', 'BOBOT', 'SKOR', 'KONTRIBUSI', 'KETERANGAN']],
        body: [
          [
            isLegacyWeights ? 'Behavior (Kompetensi Matriks — Arsip Lama)' : 'Behavior (Kebiasaan PDA/Kiosk & SOP)',
            wBLabel,
            activeSession.bibBehavior.toFixed(1),
            `+${bContrib}`,
            isLegacyWeights ? `Pencapaian matriks ${activeSession.matrixPercentage.toFixed(0)}%` : 'Pre-Shift (40%) + Kuis Safety (30%) + Modul SOP (30%)',
          ],
          [
            'Integrity (Integritas Universal)',
            '30%',
            activeSession.bibIntegrity.toFixed(1),
            `+${iContrib}`,
            activeSession.integrityNotes || (activeSession.activeSanctionPenalty > 0 ? `Penalti sanksi aktif -${activeSession.activeSanctionPenalty}` : '4 Indikator Universal'),
          ],
          [
            'Benchmark (Standar Kompetensi Matriks)',
            wBnLabel,
            activeSession.bibBenchmark.toFixed(1),
            `+${bnContrib}`,
            `Pencapaian matriks riil ${activeSession.matrixPercentage.toFixed(0)}%`,
          ],
        ],
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2.5 },
      });

      let nextY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 7 : 100;

      if (activeSession.supervisorNotes) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text('Catatan Evaluasi Pengawas:', 14, nextY);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        const splitNotes = doc.splitTextToSize(activeSession.supervisorNotes, pw - 28);
        doc.text(splitNotes, 14, nextY + 5);
        nextY += 6 + splitNotes.length * 4.5;
      }

      if (categorySummaries.length > 0) {
        autoTable(doc, {
          startY: nextY,
          head: [['KATEGORI KOMPETENSI', 'JUMLAH ITEM', 'SKOR AKTUAL', 'SKOR MAKS', 'CAPAIAN (%)', 'STATUS']],
          body: categorySummaries.map((c) => [
            c.category,
            String(c.itemCount),
            String(c.auditedScore),
            String(c.maxScore),
            `${c.percentage}%`,
            c.percentage >= 80 ? 'Kompeten' : c.percentage >= 65 ? 'Pengawasan' : 'Perlu Training',
          ]),
          theme: 'striped',
          headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8 },
          styles: { fontSize: 8, cellPadding: 2.2 },
        });
      }

      const safeName = activeSession.workerName.replace(/[^a-zA-Z0-9_-]/g, '_');
      doc.save(`Rapor_BIB_${safeName}_${activeSession.periodMonth}.pdf`);
    } catch (err) {
      console.warn('[AuditReportCardModal] Gagal ekspor PDF:', err);
    } finally {
      setExportingPdf(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-sm p-0 sm:p-4 flex items-center justify-center animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-report-card-title"
        className="relative w-full max-w-3xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-zinc-900 border border-zinc-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-950/80 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
              <FileCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="audit-report-card-title" className="text-sm sm:text-base font-black text-white truncate">
                  Kartu Hasil Penilaian — {activeSession.workerName}
                </h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 shrink-0">
                  {activeSession.employeeId || activeSession.workerId}
                </span>
                {isBackdatedSession(activeSession) && (
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0">
                    Audit Backdate
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400 mt-1">
                <span>{activeSession.roleSnapshot} · Divisi {activeSession.divisionSnapshot}</span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <Calendar className="w-3 h-3 text-emerald-400" />
                  {formatDateTimeWib(activeSession.auditedAt)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <UserCheck className="w-3 h-3 text-indigo-400" />
                  Penilai: <strong className="text-zinc-200">{activeSession.auditorName}</strong>
                </span>
              </div>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup kartu hasil penilaian"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Month Session Date Switcher (jika ada >1 sesi audit dalam bulan yang sama) */}
        {sortedSiblings.length > 1 && (
          <div className="px-5 py-2.5 bg-zinc-950 border-b border-zinc-800 flex items-center gap-2 overflow-x-auto custom-scrollbar shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 shrink-0">
              Sesi di {activeSession.periodMonth} ({sortedSiblings.length}x):
            </span>
            {sortedSiblings.map((sib) => {
              const isCurrent = sib.id === activeSession.id;
              return (
                <button
                  key={sib.id}
                  type="button"
                  onClick={() => setActiveSession(sib)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition shrink-0 inline-flex items-center gap-1.5 ${
                    isCurrent
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-600 hover:text-white'
                  }`}
                >
                  <span>{formatShortDateWib(sib.auditedAt)}</span>
                  <span className="font-mono text-[10px] opacity-90">{sib.bibTotalScore.toFixed(1)}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 custom-scrollbar text-xs">
          {/* Score Hero Card */}
          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                  <Award className={`w-6 h-6 ${grade.scoreCls}`} />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    Skor BIB Hasil Audit
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-2xl sm:text-3xl font-black font-mono ${grade.scoreCls}`}>
                      {activeSession.bibTotalScore.toFixed(1)}
                    </span>
                    <span className="text-xs text-zinc-500">/ 100</span>
                    {deltaScore !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                          deltaScore > 0
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : deltaScore < 0
                            ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                            : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                        }`}
                      >
                        {deltaScore > 0 ? <TrendingUp className="w-3 h-3" /> : deltaScore < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        {deltaScore > 0 ? `+${deltaScore.toFixed(1)}` : deltaScore.toFixed(1)} vs {formatShortDateWib(effectivePrevSession!.auditedAt)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <span className={`px-3 py-1 rounded-lg border text-xs font-bold ${grade.cls}`}>
                {grade.label}
              </span>
            </div>

            {/* 3 Pillars Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
                    <BarChart3 className="w-3.5 h-3.5 text-emerald-400" /> Behavior ({wBLabel})
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">+{bContrib}</span>
                </div>
                <div className="text-lg font-black font-mono text-emerald-400">{activeSession.bibBehavior.toFixed(1)}</div>
                <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, activeSession.bibBehavior)}%` }} />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" /> Integrity (30%)
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">+{iContrib}</span>
                </div>
                <div className="text-lg font-black font-mono text-cyan-400">{activeSession.bibIntegrity.toFixed(1)}</div>
                <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div className="h-full bg-cyan-500 rounded-full" style={{ width: `${Math.min(100, activeSession.bibIntegrity)}%` }} />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
                    <Target className="w-3.5 h-3.5 text-amber-400" /> Benchmark ({wBnLabel})
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">+{bnContrib}</span>
                </div>
                <div className="text-lg font-black font-mono text-amber-400">{activeSession.bibBenchmark.toFixed(1)}</div>
                <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-500 rounded-full" style={{ width: `${Math.min(100, activeSession.bibBenchmark)}%` }} />
                </div>
              </div>
            </div>

            {/* 4-Indicator Integrity Breakdown */}
            {activeSession.integrityRatings ? (
              <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    Rincian 4 Indikator Integritas Universal
                  </span>
                  {activeSession.activeSanctionPenalty > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      <AlertTriangle className="w-3 h-3" />
                      Potongan Sanksi Aktif: -{activeSession.activeSanctionPenalty} poin
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {INTEGRITY_LABELS.map((item) => {
                    const val = activeSession.integrityRatings?.[item.key] ?? 0;
                    return (
                      <div key={item.key} className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800">
                        <div className="text-[10px] text-zinc-400 leading-tight">{item.label}</div>
                        <div className="mt-1 flex items-baseline justify-between">
                          <span className={`text-sm font-black font-mono ${val >= 4 ? 'text-emerald-400' : val === 3 ? 'text-amber-400' : 'text-rose-400'}`}>
                            {val} <span className="text-[10px] text-zinc-500">/ 5</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : activeSession.integrityNotes ? (
              <div className="pt-2 border-t border-zinc-800/80 text-[11px] text-zinc-400">
                <strong className="text-zinc-300">Detail Integritas:</strong> {activeSession.integrityNotes}
              </div>
            ) : null}
          </div>

          {/* Supervisor Evaluation Notes */}
          {activeSession.supervisorNotes && (
            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start gap-2.5">
              <MessageSquare className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Catatan Evaluasi Pengawas
                </div>
                <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                  {activeSession.supervisorNotes}
                </p>
              </div>
            </div>
          )}

          {/* Category Summaries */}
          {categorySummaries.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Capaian Matriks per Kategori ({categorySummaries.length} Kategori)
                </h3>
                {activeSession.matrixScoreMax > 0 && (
                  <span className="text-[11px] font-mono text-zinc-400">
                    Skor: <strong className="text-white">{activeSession.matrixScoreAchieved}</strong> / {activeSession.matrixScoreMax} ({activeSession.matrixPercentage.toFixed(0)}%)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {categorySummaries.map((cat) => {
                  const pct = Math.round(cat.percentage);
                  const barCls = pct >= 80 ? 'bg-emerald-500' : pct >= 65 ? 'bg-amber-500' : 'bg-rose-500';
                  const txtCls = pct >= 80 ? 'text-emerald-400' : pct >= 65 ? 'text-amber-400' : 'text-rose-400';
                  return (
                    <div key={cat.category} className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white truncate">{cat.category}</span>
                        <span className={`font-mono font-black ${txtCls}`}>{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${barCls}`} style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <div className="text-[10px] text-zinc-500 flex justify-between">
                        <span>{cat.auditedScore} / {cat.maxScore}</span>
                        <span>{cat.itemCount} item</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Item-by-Item Breakdown */}
          {roleMatrixItems.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowItemDetails((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-zinc-200 hover:bg-zinc-900 transition"
              >
                <span>
                  Rincian Skor per Item Kompetensi ({roleMatrixItems.length} Item ·{' '}
                  {roleMatrixItems.filter((i) => i.isBelowTarget).length} perlu peningkatan)
                </span>
                {showItemDetails ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
              </button>

              {showItemDetails && (
                <div className="border-t border-zinc-800 divide-y divide-zinc-800/60">
                  {roleMatrixItems.map((item) => (
                    <div key={item.id} className="px-4 py-2 flex items-center justify-between gap-3 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 mr-2">
                          {item.category}
                        </span>
                        <span className="text-zinc-200 font-medium">{item.title}</span>
                      </div>
                      <span
                        className={`font-mono font-bold shrink-0 px-2 py-0.5 rounded ${
                          item.isBelowTarget
                            ? 'bg-amber-500/10 text-amber-300 border border-amber-500/25'
                            : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                        }`}
                      >
                        {item.score} / {item.max}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/80 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-zinc-200 font-bold text-xs transition inline-flex items-center gap-1.5"
          >
            {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{exportingPdf ? 'Menyiapkan PDF…' : 'Unduh Rapor PDF'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
