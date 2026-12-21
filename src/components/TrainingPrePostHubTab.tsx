import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  TrendingUp,
  Search,
  Download,
  FileText,
  SlidersHorizontal,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  Award,
} from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { TrainingAssignmentRecord } from '../domain/TrainingAssignmentService';
import {
  OfflineTrainingSession,
  OFFLINE_SESSION_TYPE_LABEL,
  TrainingOfflineService,
} from '../lib/trainingOfflineService';
import {
  exportTrainingEffectivenessPdf,
  EffectivenessDivisionSummary,
  EffectivenessPdfRow,
} from '../lib/trainingReportPdf';
import { PaginationBar } from './ui/PaginationBar';

export interface SopEffectivenessRecord {
  workerId: string;
  sopId: string;
  sopCode?: string;
  sopTitle?: string;
  preTestScore?: number;
  postTestScore?: number;
  postTestAttempts?: number;
  learningGain?: number;
  quizScore?: number;
  isCompleted: boolean;
  completedAt?: string;
}

interface TrainingPrePostHubTabProps {
  workers: WorkerProfile[];
  sopProgressList: SopEffectivenessRecord[];
  offlineSessions: OfflineTrainingSession[];
  assignments: TrainingAssignmentRecord[];
  currentUserName: string;
  onRefreshData: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

type MethodFilter = 'all' | 'online' | 'offline';

interface UnifiedEvaluationRow {
  rowKey: string;
  source: 'online_sop' | 'offline_session';
  methodKind: 'online' | 'offline';
  methodLabel: string;
  workerId: string;
  workerName: string;
  employeeId: string;
  division: string;
  sopId?: string;
  attendeeId?: string;
  assignmentId?: string;
  moduleCode: string;
  moduleTitle: string;
  preTestScore: number | null;
  postTestScore: number | null;
  learningGain: number | null;
  attempts: number;
  dateIso: string;
  monthKey: string;
  dateLabel: string;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const year = Number(y);
  const month = Number(m);
  if (!year || !month) return monthKey;
  const dt = new Date(year, month - 1, 1);
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function formatDateLabel(dateIso?: string): string {
  if (!dateIso) return '—';
  const dt = new Date(dateIso);
  if (Number.isNaN(dt.getTime())) return dateIso.slice(0, 10);
  return dt.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function averageOrNull(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return Math.round(nums.reduce((s, v) => s + v, 0) / nums.length);
}

export const TrainingPrePostHubTab: React.FC<TrainingPrePostHubTabProps> = ({
  workers,
  sopProgressList,
  offlineSessions,
  assignments,
  currentUserName,
  onRefreshData,
  onToast,
}) => {
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Modal koreksi/kelola nilai teraudit
  const [editingRow, setEditingRow] = useState<UnifiedEvaluationRow | null>(null);
  const [editPre, setEditPre] = useState('');
  const [editPost, setEditPost] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [periodFilter, divisionFilter, methodFilter, search]);

  useEffect(() => {
    if (!editingRow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editBusy) setEditingRow(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingRow, editBusy]);

  const workerMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  // Index penugasan untuk menyinkronkan koreksi nilai ke training_assignments
  const assignmentIndex = useMemo(() => {
    const map = new Map<string, string>();
    assignments.forEach((a) => {
      if (a.status === 'cancelled') return;
      if (a.moduleId) map.set(`${a.workerId}::${a.moduleId}`, a.id);
      if (a.moduleCode) map.set(`${a.workerId}::${a.moduleCode.toUpperCase()}`, a.id);
    });
    return map;
  }, [assignments]);

  // Gabungan baris evaluasi Online LMS + Offline/OJT (tanpa batas 20 baris)
  const unifiedRows = useMemo<UnifiedEvaluationRow[]>(() => {
    const list: UnifiedEvaluationRow[] = [];

    sopProgressList.forEach((r) => {
      if (r.preTestScore === undefined && r.postTestScore === undefined && !r.isCompleted) {
        return;
      }
      const w = workerMap.get(r.workerId);
      const pre = r.preTestScore !== undefined ? r.preTestScore : null;
      const post =
        r.postTestScore !== undefined
          ? r.postTestScore
          : r.isCompleted && r.quizScore !== undefined
          ? r.quizScore
          : null;
      const gain =
        r.learningGain !== undefined
          ? r.learningGain
          : pre !== null && post !== null
          ? post - pre
          : null;
      const dateIso = r.completedAt || '';
      const monthKey = dateIso.length >= 7 ? dateIso.slice(0, 7) : '';
      const moduleCode = r.sopCode || r.sopId;
      const assignmentId =
        assignmentIndex.get(`${r.workerId}::${r.sopId}`) ||
        assignmentIndex.get(`${r.workerId}::${moduleCode.toUpperCase()}`);

      list.push({
        rowKey: `online::${r.workerId}::${r.sopId}`,
        source: 'online_sop',
        methodKind: 'online',
        methodLabel: 'Online LMS',
        workerId: r.workerId,
        workerName: w?.name || r.workerId,
        employeeId: w?.employeeId || '-',
        division: w?.division || '—',
        sopId: r.sopId,
        assignmentId,
        moduleCode,
        moduleTitle: r.sopTitle || moduleCode,
        preTestScore: pre,
        postTestScore: post,
        learningGain: gain,
        attempts: r.postTestAttempts ?? 1,
        dateIso,
        monthKey,
        dateLabel: formatDateLabel(dateIso),
      });
    });

    offlineSessions.forEach((s) => {
      const dateIso = s.sessionDate || s.createdAt || '';
      const monthKey = dateIso.length >= 7 ? dateIso.slice(0, 7) : '';
      const methodLabel = OFFLINE_SESSION_TYPE_LABEL[s.sessionType] || 'Offline / OJT';

      (s.attendees || []).forEach((a) => {
        const hasPre = a.preTestScore !== null && a.preTestScore !== undefined;
        const hasPost = a.postTestScore !== null && a.postTestScore !== undefined;
        if (!hasPre && !hasPost && !a.passed) return;

        const w = workerMap.get(a.workerId);
        const pre = hasPre ? Number(a.preTestScore) : null;
        const post = hasPost ? Number(a.postTestScore) : null;
        const gain =
          a.learningGain !== null && a.learningGain !== undefined
            ? Number(a.learningGain)
            : pre !== null && post !== null
            ? post - pre
            : null;

        list.push({
          rowKey: `offline::${s.id}::${a.id}`,
          source: 'offline_session',
          methodKind: 'offline',
          methodLabel,
          workerId: a.workerId,
          workerName: a.workerName || w?.name || a.workerId,
          employeeId: w?.employeeId || '-',
          division: a.division && a.division !== '-' ? a.division : w?.division || '—',
          attendeeId: a.id,
          moduleCode: s.moduleCode || 'OFFLINE',
          moduleTitle: s.title,
          preTestScore: pre,
          postTestScore: post,
          learningGain: gain,
          attempts: 1,
          dateIso,
          monthKey,
          dateLabel: formatDateLabel(dateIso),
        });
      });
    });

    return list.sort((a, b) => (b.dateIso || '').localeCompare(a.dateIso || ''));
  }, [sopProgressList, offlineSessions, workerMap, assignmentIndex]);

  const periodOptions = useMemo(() => {
    const set = new Set<string>();
    unifiedRows.forEach((r) => {
      if (r.monthKey) set.add(r.monthKey);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [unifiedRows]);

  const divisionOptions = useMemo(() => {
    const set = new Set<string>();
    unifiedRows.forEach((r) => {
      if (r.division && r.division !== '—') set.add(r.division);
    });
    return Array.from(set).sort();
  }, [unifiedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedRows.filter((r) => {
      if (periodFilter !== 'all' && r.monthKey !== periodFilter) return false;
      if (divisionFilter !== 'all' && r.division !== divisionFilter) return false;
      if (methodFilter !== 'all' && r.methodKind !== methodFilter) return false;
      if (q) {
        const hit =
          r.workerName.toLowerCase().includes(q) ||
          r.employeeId.toLowerCase().includes(q) ||
          r.workerId.toLowerCase().includes(q) ||
          r.moduleCode.toLowerCase().includes(q) ||
          r.moduleTitle.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [unifiedRows, periodFilter, divisionFilter, methodFilter, search]);

  // 4 KPI Manajemen
  const kpis = useMemo(() => {
    const preScores = filteredRows
      .map((r) => r.preTestScore)
      .filter((v): v is number => v !== null);
    const postScores = filteredRows
      .map((r) => r.postTestScore)
      .filter((v): v is number => v !== null);
    const gains = filteredRows
      .map((r) => r.learningGain)
      .filter((v): v is number => v !== null);

    const onlineWithPost = filteredRows.filter(
      (r) => r.methodKind === 'online' && r.postTestScore !== null
    );
    const firstAttemptPassed = onlineWithPost.filter(
      (r) => r.attempts === 1 && (r.postTestScore ?? 0) >= 75
    );
    const firstAttemptPassRate =
      onlineWithPost.length > 0
        ? Math.round((firstAttemptPassed.length / onlineWithPost.length) * 100)
        : null;

    return {
      totalRecords: filteredRows.length,
      avgPre: averageOrNull(preScores),
      avgPost: averageOrNull(postScores),
      avgGain: averageOrNull(gains),
      preCount: preScores.length,
      postCount: postScores.length,
      gainCount: gains.length,
      firstAttemptPassRate,
      onlineSampleCount: onlineWithPost.length,
    };
  }, [filteredRows]);

  // Ringkasan per Divisi (maks 8 divisi untuk visual)
  const divisionSummaries = useMemo<EffectivenessDivisionSummary[]>(() => {
    const buckets = new Map<
      string,
      { count: number; pre: number[]; post: number[]; gain: number[] }
    >();
    filteredRows.forEach((r) => {
      const key = r.division || '—';
      const cur = buckets.get(key) || { count: 0, pre: [], post: [], gain: [] };
      cur.count += 1;
      if (r.preTestScore !== null) cur.pre.push(r.preTestScore);
      if (r.postTestScore !== null) cur.post.push(r.postTestScore);
      if (r.learningGain !== null) cur.gain.push(r.learningGain);
      buckets.set(key, cur);
    });
    return Array.from(buckets.entries())
      .map(([division, b]) => ({
        division,
        count: b.count,
        avgPre: averageOrNull(b.pre),
        avgPost: averageOrNull(b.post),
        avgGain: averageOrNull(b.gain),
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredRows]);

  // Ringkasan per Modul SOP (top 6 modul)
  const moduleSummaries = useMemo(() => {
    const buckets = new Map<
      string,
      { code: string; title: string; count: number; pre: number[]; post: number[]; gain: number[] }
    >();
    filteredRows.forEach((r) => {
      const key = `${r.moduleCode}::${r.moduleTitle}`;
      const cur = buckets.get(key) || {
        code: r.moduleCode,
        title: r.moduleTitle,
        count: 0,
        pre: [],
        post: [],
        gain: [],
      };
      cur.count += 1;
      if (r.preTestScore !== null) cur.pre.push(r.preTestScore);
      if (r.postTestScore !== null) cur.post.push(r.postTestScore);
      if (r.learningGain !== null) cur.gain.push(r.learningGain);
      buckets.set(key, cur);
    });
    return Array.from(buckets.values())
      .map((b) => ({
        code: b.code,
        title: b.title,
        count: b.count,
        avgPre: averageOrNull(b.pre),
        avgPost: averageOrNull(b.post),
        avgGain: averageOrNull(b.gain),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredRows]);

  const paginatedRows = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    const safePage = Math.min(page, totalPages);
    return filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  }, [filteredRows, page, pageSize]);

  const openEditModal = (row: UnifiedEvaluationRow) => {
    setEditingRow(row);
    setEditPre(row.preTestScore !== null ? String(row.preTestScore) : '');
    setEditPost(row.postTestScore !== null ? String(row.postTestScore) : '');
    setEditReason('');
    setEditError(null);
  };

  const previewGain = useMemo(() => {
    const preNum = editPre.trim() !== '' ? Number(editPre) : null;
    const postNum = editPost.trim() !== '' ? Number(editPost) : null;
    if (
      preNum === null ||
      postNum === null ||
      Number.isNaN(preNum) ||
      Number.isNaN(postNum)
    ) {
      return null;
    }
    return Math.round(Math.max(0, Math.min(100, postNum)) - Math.max(0, Math.min(100, preNum)));
  }, [editPre, editPost]);

  const handleSaveScoreAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    if (!editReason.trim()) {
      setEditError('Alasan koreksi wajib diisi untuk jejak audit.');
      return;
    }

    const parsedPre = editPre.trim() !== '' ? Number(editPre) : null;
    const parsedPost = editPost.trim() !== '' ? Number(editPost) : null;
    if (
      (parsedPre !== null && (Number.isNaN(parsedPre) || parsedPre < 0 || parsedPre > 100)) ||
      (parsedPost !== null && (Number.isNaN(parsedPost) || parsedPost < 0 || parsedPost > 100))
    ) {
      setEditError('Nilai Pre-Test dan Post-Test harus berada di rentang 0 hingga 100.');
      return;
    }

    setEditBusy(true);
    setEditError(null);
    try {
      const res = await TrainingOfflineService.adjustPrePostScore({
        source: editingRow.source,
        workerId: editingRow.workerId,
        workerName: editingRow.workerName,
        sopId: editingRow.sopId,
        sopCode: editingRow.moduleCode,
        attendeeId: editingRow.attendeeId,
        assignmentId: editingRow.assignmentId,
        preTestScore: parsedPre,
        postTestScore: parsedPost,
        reason: editReason.trim(),
        actorName: currentUserName,
      });

      if (!res.ok) {
        setEditError(res.error || 'Gagal menyimpan koreksi nilai.');
        return;
      }

      await onRefreshData();
      onToast(
        `Nilai Pre/Post ${editingRow.workerName} (${editingRow.moduleCode}) berhasil diperbarui & dicatat ke audit log.`
      );
      setEditingRow(null);
    } finally {
      setEditBusy(false);
    }
  };

  const handleExportPdf = () => {
    if (filteredRows.length === 0) return;
    const pdfRows: EffectivenessPdfRow[] = filteredRows.map((r) => ({
      workerName: r.workerName,
      employeeId: r.employeeId,
      division: r.division,
      moduleCode: r.moduleCode,
      moduleTitle: r.moduleTitle,
      methodLabel: r.methodLabel,
      preTestScore: r.preTestScore,
      postTestScore: r.postTestScore,
      learningGain: r.learningGain,
      attempts: r.attempts,
      dateLabel: r.dateLabel,
    }));

    exportTrainingEffectivenessPdf({
      periodLabel: periodFilter === 'all' ? 'Semua Periode' : formatMonthLabel(periodFilter),
      divisionFilterLabel: divisionFilter === 'all' ? 'Semua Divisi' : `Divisi ${divisionFilter}`,
      generatedBy: currentUserName,
      kpis: {
        totalRecords: kpis.totalRecords,
        avgPre: kpis.avgPre,
        avgPost: kpis.avgPost,
        avgGain: kpis.avgGain,
        firstAttemptPassRate: kpis.firstAttemptPassRate,
      },
      divisionSummaries,
      rows: pdfRows,
    });
    onToast(`Laporan PDF Efektivitas Training (${filteredRows.length} baris) berhasil diunduh.`);
  };

  const handleExportCsv = () => {
    if (filteredRows.length === 0) return;
    const escapeCsv = (val: string | number | null | undefined) =>
      `"${String(val ?? '').replace(/"/g, '""')}"`;

    const headers = [
      'Nama Pekerja',
      'NIP',
      'Divisi',
      'Kode Modul',
      'Judul Modul / Sesi',
      'Metode',
      'Pre-Test (%)',
      'Post-Test (%)',
      'Learning Gain (%)',
      'Percobaan',
      'Tanggal',
    ];
    const lines = filteredRows.map((r) =>
      [
        escapeCsv(r.workerName),
        escapeCsv(r.employeeId),
        escapeCsv(r.division),
        escapeCsv(r.moduleCode),
        escapeCsv(r.moduleTitle),
        escapeCsv(r.methodLabel),
        r.preTestScore ?? '',
        r.postTestScore ?? '',
        r.learningGain ?? '',
        r.attempts,
        escapeCsv(r.dateLabel),
      ].join(',')
    );

    const csv = '\uFEFF' + [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Evaluasi_PrePost_Training_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Data CSV Efektivitas Training (${filteredRows.length} baris) berhasil diekspor.`);
  };

  return (
    <div className="space-y-5">
      {/* 4 KPI Manajemen */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-sky-400 mb-1">
            Rata-rata Pre-Test
          </div>
          <div className="text-2xl font-black text-sky-300 font-mono">
            {kpis.avgPre !== null ? `${kpis.avgPre}%` : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {kpis.preCount > 0 ? `Dari ${kpis.preCount} sampel Pre-Test` : 'Belum ada data Pre-Test'}
          </p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-emerald-400 mb-1">
            Rata-rata Post-Test
          </div>
          <div className="text-2xl font-black text-emerald-300 font-mono">
            {kpis.avgPost !== null ? `${kpis.avgPost}%` : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {kpis.postCount > 0
              ? `Dari ${kpis.postCount} sampel Post-Test`
              : 'Belum ada data Post-Test'}
          </p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-cyan-500/30">
          <div className="text-[10px] uppercase font-bold text-cyan-400 mb-1 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Rata-rata Learning Gain
          </div>
          <div className="text-2xl font-black text-cyan-300 font-mono">
            {kpis.avgGain !== null
              ? `${kpis.avgGain >= 0 ? '+' : ''}${kpis.avgGain}%`
              : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {kpis.gainCount > 0
              ? `Peningkatan terukur (${kpis.gainCount} sesi)`
              : 'Butuh pasangan nilai Pre & Post'}
          </p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-amber-400 mb-1 flex items-center gap-1">
            <Award className="w-3 h-3" /> First-Attempt Pass Rate
          </div>
          <div className="text-2xl font-black text-amber-300 font-mono">
            {kpis.firstAttemptPassRate !== null ? `${kpis.firstAttemptPassRate}%` : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {kpis.onlineSampleCount > 0
              ? `Online lulus percobaan ke-1 ≥75% (${kpis.onlineSampleCount} sesi)`
              : 'Belum ada sesi Online dinilai'}
          </p>
        </div>
      </div>

      {/* Ringkasan Visual Siap Rapat Manajemen */}
      {(divisionSummaries.length > 0 || moduleSummaries.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Pre vs Post per Divisi (maks 8) */}
          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black text-zinc-100 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-cyan-400" />
                <span>Perbandingan Pre-Test vs Post-Test per Divisi</span>
              </h3>
              <div className="flex items-center gap-3 text-[10px] text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-sky-500" /> Pre
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-emerald-500" /> Post
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {divisionSummaries.slice(0, 8).map((d) => (
                <div key={d.division} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-zinc-200 truncate">
                      {d.division}{' '}
                      <span className="font-normal text-zinc-500">({d.count} sesi)</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                      <span className="text-sky-300">
                        {d.avgPre !== null ? `${d.avgPre}%` : '—'}
                      </span>
                      <span className="text-zinc-600">→</span>
                      <span className="text-emerald-300 font-bold">
                        {d.avgPost !== null ? `${d.avgPost}%` : '—'}
                      </span>
                      {d.avgGain !== null && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-black ${
                            d.avgGain > 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {d.avgGain > 0 ? `+${d.avgGain}%` : `${d.avgGain}%`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-500/80 rounded-full transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, d.avgPre ?? 0))}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, d.avgPost ?? 0))}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pre vs Post per Modul SOP (top 6) */}
          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black text-zinc-100 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span>Efektivitas Top 6 Modul SOP / Sesi</span>
              </h3>
              <span className="text-[10px] text-zinc-500">Berdasarkan volume evaluasi</span>
            </div>

            <div className="space-y-2.5">
              {moduleSummaries.map((m) => (
                <div key={`${m.code}-${m.title}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-bold text-cyan-400 mr-1.5">{m.code}</span>
                      <span className="text-zinc-200">{m.title}</span>
                      <span className="text-zinc-500 ml-1">({m.count})</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                      <span className="text-sky-300">
                        {m.avgPre !== null ? `${m.avgPre}%` : '—'}
                      </span>
                      <span className="text-zinc-600">→</span>
                      <span className="text-emerald-300 font-bold">
                        {m.avgPost !== null ? `${m.avgPost}%` : '—'}
                      </span>
                      {m.avgGain !== null && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-black ${
                            m.avgGain > 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {m.avgGain > 0 ? `+${m.avgGain}%` : `${m.avgGain}%`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-500/80 rounded-full transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, m.avgPre ?? 0))}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, m.avgPost ?? 0))}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Filter & Export Bar */}
      <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pekerja, NIP, kode modul, atau judul sesi..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              aria-label="Filter periode bulan"
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Periode</option>
              {periodOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)} ({m})
                </option>
              ))}
            </select>

            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              aria-label="Filter divisi"
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Divisi</option>
              {divisionOptions.map((d) => (
                <option key={d} value={d}>
                  Divisi {d}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'online', label: 'Online LMS' },
                  { id: 'offline', label: 'Offline / OJT' },
                ] as Array<{ id: MethodFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMethodFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    methodFilter === tab.id
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
          <p className="text-[11px] text-zinc-400">
            Menampilkan <strong className="text-zinc-200 font-mono">{filteredRows.length}</strong>{' '}
            catatan evaluasi (gabungan Online LMS & Offline/OJT) — standar ISO 9001 Kl. 7.2.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={filteredRows.length === 0}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF (ISO 9001 Kl. 7.2)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRows.length === 0}
              className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 border border-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tabel Evaluasi Penuh + Paginasi */}
      <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="text-center py-14 px-4 text-xs text-zinc-500">
            <TrendingUp className="w-8 h-8 text-zinc-700 mx-auto mb-2 opacity-60" />
            <p>Belum ada catatan evaluasi Pre-Test / Post-Test sesuai filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-900/60 text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
                  <th className="py-3 px-4">Pekerja</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Modul / Sesi</th>
                  <th className="py-3 px-4">Metode</th>
                  <th className="py-3 px-4 text-center">Pre-Test</th>
                  <th className="py-3 px-4 text-center">Post-Test</th>
                  <th className="py-3 px-4 text-center">Learning Gain</th>
                  <th className="py-3 px-4 text-center">Coba</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {paginatedRows.map((row) => (
                  <tr key={row.rowKey} className="hover:bg-zinc-900/40 transition">
                    <td className="py-3 px-4">
                      <div className="font-bold text-zinc-100">{row.workerName}</div>
                      <div className="text-[10px] font-mono text-zinc-500">
                        NIP: {row.employeeId}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                        {row.division}
                      </span>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-semibold text-zinc-200 line-clamp-1">
                        {row.moduleTitle}
                      </div>
                      <div className="text-[10px] font-mono font-bold text-cyan-400">
                        {row.moduleCode}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                          row.methodKind === 'online'
                            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {row.methodLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-sky-300">
                      {row.preTestScore !== null ? `${row.preTestScore}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-emerald-300">
                      {row.postTestScore !== null ? `${row.postTestScore}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {row.learningGain !== null ? (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-black border ${
                            row.learningGain > 0
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                              : row.learningGain < 0
                              ? 'bg-rose-950/70 text-rose-300 border-rose-700/50'
                              : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                          }`}
                        >
                          {row.learningGain > 0 ? `+${row.learningGain}%` : `${row.learningGain}%`}
                        </span>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-zinc-400">
                      {row.attempts}×
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-400 text-[11px]">
                      {row.dateLabel}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Kelola</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          currentPage={page}
          totalItems={filteredRows.length}
          pageSize={pageSize}
          pageSizeOptions={[10, 15, 25, 50]}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="evaluasi Pre/Post"
        />
      </div>

      {/* Modal Kelola / Koreksi Nilai Teraudit */}
      {editingRow &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget && !editBusy) setEditingRow(null);
            }}
          >
            <div className="w-full sm:max-w-md bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-white truncate">
                    Kelola / Koreksi Nilai Pre & Post-Test
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {editingRow.workerName} ·{' '}
                    <span className="font-mono text-cyan-400">{editingRow.moduleCode}</span> (
                    {editingRow.methodLabel})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  disabled={editBusy}
                  aria-label="Tutup modal koreksi"
                  className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveScoreAdjustment} className="p-4 sm:p-5 space-y-4">
                {editError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{editError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-pre-score"
                      className="text-[11px] font-bold text-sky-300 block"
                    >
                      Pre-Test (0–100)
                    </label>
                    <input
                      id="edit-pre-score"
                      type="number"
                      min={0}
                      max={100}
                      value={editPre}
                      onChange={(e) => setEditPre(e.target.value)}
                      placeholder="Kosongkan jika N/A"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-post-score"
                      className="text-[11px] font-bold text-emerald-300 block"
                    >
                      Post-Test (0–100)
                    </label>
                    <input
                      id="edit-post-score"
                      type="number"
                      min={0}
                      max={100}
                      value={editPost}
                      onChange={(e) => setEditPost(e.target.value)}
                      placeholder="Contoh: 85"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Estimasi Learning Gain:</span>
                  <span
                    className={`font-mono font-black ${
                      previewGain === null
                        ? 'text-zinc-500'
                        : previewGain > 0
                        ? 'text-emerald-400'
                        : previewGain < 0
                        ? 'text-rose-400'
                        : 'text-zinc-300'
                    }`}
                  >
                    {previewGain !== null
                      ? `${previewGain > 0 ? '+' : ''}${previewGain}%`
                      : '—'}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-score-reason"
                    className="text-[11px] font-bold text-amber-300 block"
                  >
                    Alasan Koreksi / Pembaruan (Wajib · Tercatat di Audit Log)
                  </label>
                  <textarea
                    id="edit-score-reason"
                    rows={3}
                    required
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Contoh: Input hasil lembar ujian kertas Pre-Test sesi kelas tatap muka..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 resize-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingRow(null)}
                    disabled={editBusy}
                    className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={editBusy || !editReason.trim()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5"
                  >
                    {editBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>Simpan Koreksi</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
