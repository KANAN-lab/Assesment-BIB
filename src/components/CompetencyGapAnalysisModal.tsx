import React, { useState, useMemo } from 'react';
import SearchableSelect, { SelectOption } from './ui/SearchableSelect';
import { createPortal } from 'react-dom';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid, Cell
} from 'recharts';
import {
  X,
  BarChart3,
  AlertTriangle,
  ShieldCheck,
  Download,
  Award,
  Zap,
  Users,
  CheckCircle2,
  Loader2
} from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { matrixEngine } from '../domain/CompetencyMatrixEngine';
import { RoleEntity } from '../domain/RoleEntity';
import { WorkerEntity } from '../domain/WorkerEntity';
import { TrainingAssignmentService, TrainingAssignmentResult, CATEGORY_SOP_MAP } from '../domain/TrainingAssignmentService';
import { SwalService } from '../domain/SwalService';

interface CompetencyGapAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  workers: WorkerProfile[];
}

export const CompetencyGapAnalysisModal: React.FC<CompetencyGapAnalysisModalProps> = ({
  isOpen,
  onClose,
  workers,
}) => {
  const [selectedDiv, setSelectedDiv] = useState<string>('Semua');
  const [selectedCatForAssignment, setSelectedCatForAssignment] = useState<string | null>(null);
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<Set<string>>(new Set());
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignmentResult, setAssignmentResult] = useState<TrainingAssignmentResult | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose();
        }
      };
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        document.body.style.overflow = 'unset';
        window.removeEventListener('keydown', handleKeyDown);
      };
    } else {
      document.body.style.overflow = 'unset';
    }
  }, [isOpen, onClose]);

  // Filter operational workers
  const opWorkers = useMemo(() => {
    return workers.filter(
      (w) => RoleEntity.isOperationalWorker(w.role) && w.division.toUpperCase() !== 'SYSTEM'
    );
  }, [workers]);

  const availableDivisions = useMemo(() => {
    const set = new Set<string>();
    opWorkers.forEach((w) => set.add(w.division));
    return Array.from(set);
  }, [opWorkers]);

  const filteredWorkers = useMemo(() => {
    if (selectedDiv === 'Semua') return opWorkers;
    return opWorkers.filter((w) => w.division === selectedDiv);
  }, [opWorkers, selectedDiv]);

  // Hanya hitung gap dari staf yang sudah ter-audit resmi agar staf 0.0 (belum audit) tidak memicu alert Re-Training palsu
  const auditedFilteredWorkers = useMemo(() => {
    const audited = filteredWorkers.filter((w) => WorkerEntity.isOfficiallyAudited(w));
    return audited.length > 0 ? audited : filteredWorkers;
  }, [filteredWorkers]);

  const auditedCount = useMemo(
    () => filteredWorkers.filter((w) => WorkerEntity.isOfficiallyAudited(w)).length,
    [filteredWorkers]
  );

  // Hitung skor per kategori untuk tiap pekerja agar Re-Training hanya menyasar personel yang relevan (< 75%)
  const workerCategoryBreakdown = useMemo(() => {
    const map: Record<string, Array<{ worker: WorkerProfile; percentage: number; hasGap: boolean }>> = {};
    for (const w of filteredWorkers) {
      const isAudited = WorkerEntity.isOfficiallyAudited(w);
      const summaries = matrixEngine.calculateCategorySummaries(
        w.role,
        w.competencyAuditScores || {},
        w.bibScores.totalScore
      );
      for (const s of summaries) {
        if (s.maxScore <= 0) continue;
        if (!map[s.category]) map[s.category] = [];
        map[s.category].push({
          worker: w,
          percentage: s.percentage,
          hasGap: isAudited && s.percentage < 75,
        });
      }
    }
    Object.keys(map).forEach((cat) => {
      map[cat].sort((a, b) => a.percentage - b.percentage);
    });
    return map;
  }, [filteredWorkers]);

  const activeAssignedWorkerIdsForSelectedCat = useMemo(() => {
    if (!selectedCatForAssignment) return new Set<string>();
    const targetCode = CATEGORY_SOP_MAP[selectedCatForAssignment.trim().toUpperCase()];
    const active = TrainingAssignmentService.getAssignments().filter((a) => !a.isCompleted);
    return new Set(
      active
        .filter((a) =>
          targetCode
            ? a.moduleCode.toUpperCase() === targetCode
            : a.category.toLowerCase() === selectedCatForAssignment.toLowerCase()
        )
        .map((a) => a.workerId)
    );
  }, [selectedCatForAssignment, assignmentResult]);

  const candidateWorkersForSelectedCat = useMemo(() => {
    if (!selectedCatForAssignment) return [];
    const entries = workerCategoryBreakdown[selectedCatForAssignment] || [];
    if (entries.length > 0) return entries;
    return filteredWorkers.map((w) => ({ worker: w, percentage: 0, hasGap: true }));
  }, [selectedCatForAssignment, workerCategoryBreakdown, filteredWorkers]);

  const openAssignmentModal = (category: string) => {
    setSelectedCatForAssignment(category);
    const entries = workerCategoryBreakdown[category] || [];
    const targetCode = CATEGORY_SOP_MAP[category.trim().toUpperCase()];
    const activeSet = new Set(
      TrainingAssignmentService.getAssignments()
        .filter(
          (a) =>
            !a.isCompleted &&
            (targetCode
              ? a.moduleCode.toUpperCase() === targetCode
              : a.category.toLowerCase() === category.toLowerCase())
        )
        .map((a) => a.workerId)
    );
    // Default centang HANYA personel yang benar-benar punya gap < 75% & belum memiliki tugas aktif
    const gapEligible = entries
      .filter((e) => e.hasGap && !activeSet.has(e.worker.id))
      .map((e) => e.worker.id);
    setSelectedWorkerIds(new Set(gapEligible));
  };

  const toggleWorkerSelection = (workerId: string) => {
    setSelectedWorkerIds((prev) => {
      const next = new Set(prev);
      if (next.has(workerId)) next.delete(workerId);
      else next.add(workerId);
      return next;
    });
  };

  // Aggregate Category Gap Data across audited workers
  const gapData = useMemo(() => {
    const catScores: Record<string, { auditedSum: number; maxSum: number; count: number }> = {};

    for (const w of auditedFilteredWorkers) {
      const summaries = matrixEngine.calculateCategorySummaries(
        w.role,
        w.competencyAuditScores || {},
        w.bibScores.totalScore
      );

      for (const s of summaries) {
        if (!catScores[s.category]) {
          catScores[s.category] = { auditedSum: 0, maxSum: 0, count: 0 };
        }
        catScores[s.category].auditedSum += s.auditedScore;
        catScores[s.category].maxSum += s.maxScore;
        catScores[s.category].count += 1;
      }
    }

    return Object.entries(catScores).map(([cat, val]) => {
      const targetPct = 100;
      const actualPct = val.maxSum > 0 ? Math.round((val.auditedSum / val.maxSum) * 100) : 0;
      const gapPct = Math.max(0, targetPct - actualPct);
      const gapWorkerCount = (workerCategoryBreakdown[cat] || []).filter((e) => e.hasGap).length;

      return {
        category: cat,
        targetPct,
        actualPct,
        gapPct,
        auditedSum: Math.round(val.auditedSum * 10) / 10,
        maxSum: val.maxSum,
        itemCount: val.count,
        gapWorkerCount,
        needTraining: gapPct >= 25 || gapWorkerCount > 0,
      };
    }).sort((a, b) => b.gapPct - a.gapPct);
  }, [auditedFilteredWorkers, workerCategoryBreakdown]);

  React.useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      setAssignmentResult(null);
      setSelectedCatForAssignment(null);
      setSelectedWorkerIds(new Set());
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  const handleConfirmAssignment = async () => {
    if (!selectedCatForAssignment || selectedWorkerIds.size === 0) return;
    const chosenWorkers = filteredWorkers.filter((w) => selectedWorkerIds.has(w.id));
    if (chosenWorkers.length === 0) return;

    setIsAssigning(true);
    try {
      const result = await TrainingAssignmentService.assignGapTraining({
        category: selectedCatForAssignment,
        division: selectedDiv,
        targetWorkers: chosenWorkers,
        assignedBy: 'Supervisor Logistik & HSE',
      });
      setAssignmentResult(result);
      setSelectedCatForAssignment(null);
      setSelectedWorkerIds(new Set());
    } catch (err: any) {
      SwalService.error('Gagal Menugaskan Training', err.message || 'Gagal menugaskan training.');
    } finally {
      setIsAssigning(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-0 sm:p-4 flex items-center justify-center min-h-screen animate-fade-in"
    >
      <div
        className="relative w-full max-w-5xl h-[100dvh] sm:h-auto sm:max-h-[90dvh] m-auto bg-zinc-900 border border-zinc-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-zinc-950/60 shrink-0">
          <div className="flex items-start sm:items-center justify-between gap-3 min-w-0 flex-1">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white leading-snug">Analisis Kesenjangan Kompetensi (Gap Analysis)</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Perbandingan Target Standar Kompetensi vs pencapaian audit aktual tim operasional
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="sm:hidden min-w-[40px] min-h-[40px] shrink-0 rounded-lg bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-400 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto shrink-0">
            {/* Division Filter */}
            <div className="w-full sm:w-56">
              <SearchableSelect
                value={selectedDiv}
                onChange={setSelectedDiv}
                placeholder="Pilih Divisi"
                searchPlaceholder="Cari divisi..."
                options={[
                  { value: 'Semua', label: `Semua Divisi (${opWorkers.length} Staf)` },
                  ...availableDivisions.map((div) => ({ value: div, label: div })),
                ]}
              />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="hidden sm:flex min-w-[40px] min-h-[40px] shrink-0 rounded-lg bg-zinc-800 hover:bg-zinc-700 items-center justify-center text-zinc-400 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-6 flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar">
          
          {/* Success Banner if Training Assigned */}
          {assignmentResult && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-3 animate-fade-in">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-white">
                  Berhasil Menugaskan Re-Training K3!
                </div>
                <p className="mt-0.5 text-zinc-300">
                  Modul <strong>{assignmentResult.moduleTitle}</strong> ({assignmentResult.moduleCode}) telah ditugaskan khusus kepada <strong>{assignmentResult.assignedCount} personel terpilih</strong> di Divisi {selectedDiv}
                  {assignmentResult.skippedCount && assignmentResult.skippedCount > 0
                    ? ` (${assignmentResult.skippedCount} personel dilewati karena sudah memiliki tugas aktif)`
                    : ''}.
                </p>
                <div className="mt-1 text-[11px] text-emerald-400 font-mono">
                  Batas Waktu Penyelesaian: {assignmentResult.deadlineDate} · Notifikasi dikirim hanya ke akun penerima terpilih.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignmentResult(null)}
                className="text-zinc-500 hover:text-white"
              >
                ✕
              </button>
            </div>
          )}

          {/* Visual Bar Chart Comparison */}
          <div className="card p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-white">
              <span>Grafik Perbandingan Ketercapaian Kompetensi (%)</span>
              <span className="text-zinc-400 font-normal">
                Basis: {auditedCount}/{filteredWorkers.length} staf ter-audit · Target: 100%
              </span>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={gapData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="category" tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                  <Tooltip
                    content={({ active, payload }: any) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        return (
                          <div className="bg-zinc-950 border border-zinc-800 p-2.5 rounded-xl text-xs shadow-xl space-y-1">
                            <div className="font-bold text-white">{data.category}</div>
                            <div className="text-emerald-400">Audited Actual: {data.actualPct}%</div>
                            <div className="text-rose-400">Competency Gap: {data.gapPct}%</div>
                            <div className="text-zinc-400 text-[10px]">
                              Total Skor: {data.auditedSum} / {data.maxSum}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="actualPct" name="Pencapaian Audit (%)" radius={[6, 6, 0, 0]}>
                    {gapData.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.actualPct >= 80 ? '#10b981' : entry.actualPct >= 65 ? '#f59e0b' : '#ef4444'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Detailed Category Gap Breakdown Grid */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Prioritas Modul Pelatihan & Re-Sertifikasi K3
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {gapData.map((item) => (
                <div key={item.category} className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <div className="font-bold text-white text-xs">{item.category}</div>
                        <div className="text-[10px] text-zinc-500">{item.itemCount} Item Modul Uji</div>
                      </div>
                      {item.needTraining ? (
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Re-Training K3
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" /> Terpenuhi
                        </span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-zinc-400 text-[10px]">Capaian Actual vs Gap</span>
                        <span className="font-bold text-white">{item.actualPct}% <span className="text-rose-400 font-normal">(-{item.gapPct}%)</span></span>
                      </div>
                      <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden flex">
                        <div className="bg-emerald-500 h-full transition-all" style={{ width: `${item.actualPct}%` }} />
                        <div className="bg-rose-500/50 h-full transition-all" style={{ width: `${item.gapPct}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Operational Action Button for Training Assignment */}
                  {item.needTraining && (
                    <button
                      type="button"
                      onClick={() => openAssignmentModal(item.category)}
                      className="mt-3 w-full py-2 px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        Pilih &amp; Tugaskan Re-Training ({item.gapWorkerCount > 0 ? `${item.gapWorkerCount} Gap <75%` : `${filteredWorkers.length} Personel`})
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Confirmation Modal Overlay dengan Pemilih Personel Spesifik (Anti-Spam) */}
        {selectedCatForAssignment && (
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center z-50 animate-fade-in">
            <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 sm:p-5 max-w-lg w-full space-y-3.5 shadow-2xl max-h-[92dvh] flex flex-col">
              <div className="flex items-center gap-3 shrink-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Pilih Penerima Re-Training (Terarah)</h4>
                  <p className="text-xs text-zinc-400">
                    Kategori: <strong className="text-zinc-200">{selectedCatForAssignment}</strong> · Tenggat 7 hari
                  </p>
                </div>
              </div>

              {/* Quick Select Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-zinc-950 px-3 py-2 rounded-xl border border-zinc-800 shrink-0">
                <span className="text-zinc-300">
                  Dipilih: <strong className="text-cyan-400">{selectedWorkerIds.size}</strong> / {candidateWorkersForSelectedCat.length} personel
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedWorkerIds(
                        new Set(
                          candidateWorkersForSelectedCat
                            .filter((e) => e.hasGap && !activeAssignedWorkerIdsForSelectedCat.has(e.worker.id))
                            .map((e) => e.worker.id)
                        )
                      )
                    }
                    className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold text-[10px]"
                  >
                    Hanya Gap &lt;75%
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedWorkerIds(
                        new Set(
                          candidateWorkersForSelectedCat
                            .filter((e) => !activeAssignedWorkerIdsForSelectedCat.has(e.worker.id))
                            .map((e) => e.worker.id)
                        )
                      )
                    }
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-[10px]"
                  >
                    Pilih Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWorkerIds(new Set())}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 font-bold text-[10px]"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              {/* Scrollable Worker Checklist */}
              <div className="overflow-y-auto overscroll-contain custom-scrollbar space-y-1.5 min-h-0 flex-1 pr-1">
                {candidateWorkersForSelectedCat.map(({ worker, percentage, hasGap }) => {
                  const alreadyActive = activeAssignedWorkerIdsForSelectedCat.has(worker.id);
                  const isChecked = selectedWorkerIds.has(worker.id);
                  return (
                    <label
                      key={worker.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition ${
                        alreadyActive
                          ? 'bg-zinc-950/50 border-zinc-800/60 opacity-60 cursor-not-allowed'
                          : isChecked
                          ? 'bg-amber-500/10 border-amber-500/40 cursor-pointer'
                          : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={alreadyActive}
                          checked={isChecked}
                          onChange={() => toggleWorkerSelection(worker.id)}
                          className="rounded border-zinc-600 bg-zinc-900 text-amber-500"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">{worker.name}</div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            {worker.employeeId} · {worker.division} · {worker.role}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {alreadyActive ? (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                            Sudah Ditugaskan
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                              hasGap
                                ? 'bg-rose-950/70 text-rose-300 border-rose-700/50'
                                : 'bg-emerald-950/60 text-emerald-300 border-emerald-700/40'
                            }`}
                          >
                            {percentage}%
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="text-[11px] text-zinc-400 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2 shrink-0">
                Notifikasi hanya dikirim secara privat ke akun <strong>{selectedWorkerIds.size} personel terpilih</strong> di atas (tidak masuk ke pekerja lain maupun lonceng Admin).
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-1 shrink-0">
                <button
                  type="button"
                  disabled={isAssigning}
                  onClick={() => setSelectedCatForAssignment(null)}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isAssigning || selectedWorkerIds.size === 0}
                  onClick={handleConfirmAssignment}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-lg shadow-amber-950 disabled:opacity-40"
                >
                  {isAssigning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  <span>Kirim ke {selectedWorkerIds.size} Personel</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="text-zinc-500 text-[11px]">
            Menampilkan data gap analisis untuk {filteredWorkers.length} personel operasional ({selectedDiv}).
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold transition"
          >
            Tutup
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
};
