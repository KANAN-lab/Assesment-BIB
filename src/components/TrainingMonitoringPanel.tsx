import React, { useState, useEffect, useMemo } from 'react';
import {
  GraduationCap,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Bell,
  RefreshCw,
  BookOpen,
  User,
  Calendar,
  Layers,
  Filter,
  TrendingUp,
  Download,
} from 'lucide-react';
import { TrainingAssignmentService, TrainingAssignmentRecord } from '../domain/TrainingAssignmentService';
import { WorkerProfile } from '../types/assessment';
import { NotificationEngine } from '../domain/NotificationEngine';
import { supabase } from '../lib/supabaseClient';
import { PaginationBar } from './ui/PaginationBar';

interface SopEffectivenessRecord {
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

interface TrainingMonitoringPanelProps {
  workers?: WorkerProfile[];
  currentUserName?: string;
}

export const TrainingMonitoringPanel: React.FC<TrainingMonitoringPanelProps> = ({
  workers = [],
  currentUserName = 'Supervisor Logistik',
}) => {
  const [assignments, setAssignments] = useState<TrainingAssignmentRecord[]>([]);
  const [sopProgressList, setSopProgressList] = useState<SopEffectivenessRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed' | 'overdue'>('all');
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, divisionFilter]);

  const loadAssignments = () => {
    const list = TrainingAssignmentService.getAssignments();
    setAssignments(list);
  };

  const fetchSopEffectiveness = async () => {
    try {
      const [{ data: progData }, { data: modData }] = await Promise.all([
        supabase
          .from('worker_sop_progress')
          .select('worker_id, sop_id, quiz_score, pre_test_score, post_test_score, post_test_attempts, learning_gain, is_completed, completed_at')
          .order('completed_at', { ascending: false })
          .limit(300),
        supabase.from('sop_modules').select('id, code, title'),
      ]);

      if (!progData) return;
      const modMap = new Map<string, { code: string; title: string }>();
      (modData || []).forEach((m: any) => modMap.set(m.id, { code: m.code, title: m.title }));

      const parsed: SopEffectivenessRecord[] = progData.map((r: any) => {
        const mod = modMap.get(r.sop_id);
        return {
          workerId: r.worker_id,
          sopId: r.sop_id,
          sopCode: mod?.code || r.sop_id,
          sopTitle: mod?.title || r.sop_id,
          preTestScore: r.pre_test_score !== null && r.pre_test_score !== undefined ? Number(r.pre_test_score) : undefined,
          postTestScore: r.post_test_score !== null && r.post_test_score !== undefined ? Number(r.post_test_score) : undefined,
          postTestAttempts: r.post_test_attempts !== null && r.post_test_attempts !== undefined ? Number(r.post_test_attempts) : undefined,
          learningGain: r.learning_gain !== null && r.learning_gain !== undefined ? Number(r.learning_gain) : undefined,
          quizScore: r.quiz_score !== null && r.quiz_score !== undefined ? Number(r.quiz_score) : undefined,
          isCompleted: !!r.is_completed,
          completedAt: r.completed_at || undefined,
        };
      });
      setSopProgressList(parsed);
    } catch {
      // Non-blocking fallback jika kolom pre/post belum dimigrasi
    }
  };

  const syncFromCloud = async () => {
    setIsSyncing(true);
    try {
      const [list] = await Promise.all([
        TrainingAssignmentService.fetchFromSupabase(),
        fetchSopEffectiveness(),
      ]);
      setAssignments(list);
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    loadAssignments();
    syncFromCloud();

    const handleUpdate = () => {
      loadAssignments();
    };

    window.addEventListener('bib_training_assignments_updated', handleUpdate);

    const channel = supabase
      .channel('realtime_training_monitoring_panel')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'system_settings',
          filter: `key=eq.${TrainingAssignmentService.CLOUD_SETTINGS_KEY}`,
        },
        () => {
          TrainingAssignmentService.fetchFromSupabase()
            .then(setAssignments)
            .catch(() => { });
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('bib_training_assignments_updated', handleUpdate);
      supabase.removeChannel(channel);
    };
  }, []);

  const showNotification = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 3500);
  };

  // Helper untuk parsing deadline apakah sudah terlewat
  const checkIsOverdue = (assignment: TrainingAssignmentRecord): boolean => {
    if (assignment.isCompleted) return false;
    // Format deadlineDate bisa string atau timestamp
    try {
      const assignedTime = new Date(assignment.assignedAt).getTime();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      return Date.now() > assignedTime + sevenDaysMs;
    } catch {
      return false;
    }
  };

  // Peta cepat hasil Pre/Post-Test per (workerId, sopId/sopCode)
  const effectivenessMap = useMemo(() => {
    const map = new Map<string, SopEffectivenessRecord>();
    sopProgressList.forEach((p) => {
      map.set(`${p.workerId}::${p.sopId}`, p);
      if (p.sopCode) map.set(`${p.workerId}::${p.sopCode.toUpperCase()}`, p);
    });
    return map;
  }, [sopProgressList]);

  const prePostRecords = useMemo(
    () =>
      sopProgressList.filter(
        (p) => p.preTestScore !== undefined || p.postTestScore !== undefined
      ),
    [sopProgressList]
  );

  // Metric Tiles Summary
  const stats = useMemo(() => {
    const total = assignments.length;
    const completed = assignments.filter((a) => a.isCompleted).length;
    const active = assignments.filter((a) => !a.isCompleted).length;
    const overdue = assignments.filter((a) => checkIsOverdue(a)).length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 100;
    const gainItems = prePostRecords.filter((p) => p.learningGain !== undefined);
    const avgLearningGain =
      gainItems.length > 0
        ? Math.round(gainItems.reduce((s, r) => s + (r.learningGain || 0), 0) / gainItems.length)
        : null;
    return { total, completed, active, overdue, completionRate, avgLearningGain, gainSampleCount: gainItems.length };
  }, [assignments, prePostRecords]);

  const handleExportEffectivenessCsv = () => {
    if (prePostRecords.length === 0) return;
    const workerMap = new Map(workers.map((w) => [w.id, w]));
    const headers = ['Worker ID', 'Nama Pekerja', 'Divisi', 'Kode SOP', 'Judul SOP', 'Pre-Test (%)', 'Post-Test (%)', 'Learning Gain (%)', 'Percobaan', 'Selesai Pada'];
    const rows = prePostRecords.map((r) => {
      const w = workerMap.get(r.workerId);
      return [
        r.workerId,
        `"${(w?.name || r.workerId).replace(/"/g, '""')}"`,
        w?.division || '-',
        r.sopCode || r.sopId,
        `"${(r.sopTitle || r.sopId).replace(/"/g, '""')}"`,
        r.preTestScore ?? '',
        r.postTestScore ?? '',
        r.learningGain ?? '',
        r.postTestAttempts ?? 1,
        r.completedAt ? new Date(r.completedAt).toLocaleString('id-ID') : '-',
      ].join(',');
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Efektivitas_Training_PrePost_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Unique Divisions
  const divisions = useMemo(() => {
    const set = new Set<string>();
    assignments.forEach((a) => {
      if (a.division) set.add(a.division);
    });
    return Array.from(set);
  }, [assignments]);

  // Filtered Assignments
  const filteredAssignments = useMemo(() => {
    return assignments.filter((a) => {
      const isOverdue = checkIsOverdue(a);

      // Status filter
      if (statusFilter === 'active' && a.isCompleted) return false;
      if (statusFilter === 'completed' && !a.isCompleted) return false;
      if (statusFilter === 'overdue' && !isOverdue) return false;

      // Division filter
      if (divisionFilter !== 'all' && a.division !== divisionFilter) return false;

      // Search query
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchWorker = (a.workerName || '').toLowerCase().includes(q) || (a.workerId || '').toLowerCase().includes(q);
        const matchModule = (a.moduleTitle || '').toLowerCase().includes(q) || (a.moduleCode || '').toLowerCase().includes(q);
        const matchCategory = (a.category || '').toLowerCase().includes(q);
        return matchWorker || matchModule || matchCategory;
      }

      return true;
    });
  }, [assignments, statusFilter, divisionFilter, search]);

  // Reminder Action (dengan dedupeKey harian agar tidak spam notifikasi berlipat ke pekerja)
  const handleSendReminder = (item: TrainingAssignmentRecord) => {
    const todayKey = new Date().toISOString().slice(0, 10);
    NotificationEngine.addNotification({
      recipientId: item.workerId,
      recipientRole: 'worker',
      title: `⏰ Pengingat Re-Training K3: ${item.moduleCode}`,
      message: `Peringatan: Re-Training modul ${item.moduleTitle} ditugaskan sampai ${item.deadlineDate}. Segera selesaikan sebelum batas waktu berakhir.`,
      type: 'audit',
      metadata: {
        dedupeKey: `reminder:${item.workerId}:${item.moduleCode}:${todayKey}`,
        moduleCode: item.moduleCode,
      },
    });
    showNotification(`Notifikasi pengingat terkirim khusus ke ${item.workerName || 'Pekerja'}.`);
  };

  // Mark Completed Manually
  const handleMarkCompleted = (item: TrainingAssignmentRecord) => {
    const success = TrainingAssignmentService.markAssignmentCompleted(
      item.workerId,
      item.moduleCode,
      item.workerName
    );
    if (success) {
      loadAssignments();
      showNotification(`Modul ${item.moduleCode} berhasil ditandai selesai untuk ${item.workerName}.`);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Feedback banner */}
      {actionFeedback && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="card-elevated p-5 sm:p-6 border border-emerald-500/30 bg-gradient-to-br from-emerald-950/30 via-zinc-950 to-zinc-900 shadow-xl relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-lg">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                  Monitoring & Rekap Penugasan Re-Training SOP
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  BIB Engine
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Pemantauan penugasan modul perbaikan gap kompetensi otomatis pasca-audit K3 & operasional logistik.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={syncFromCloud}
            disabled={isSyncing}
            className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-60 text-zinc-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-center shrink-0 border border-zinc-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-400' : ''}`} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Segarkan Cloud'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-zinc-500 mb-1">Total Penugasan</div>
          <div className="text-2xl font-black text-white">{stats.total}</div>
          <p className="text-[10px] text-zinc-500 mt-1">Dikeluarkan oleh sistem/audit</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-amber-500 mb-1">Sedang Berjalan</div>
          <div className="text-2xl font-black text-amber-400">{stats.active}</div>
          <p className="text-[10px] text-zinc-500 mt-1">Tugas dalam proses belajar</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-emerald-500 mb-1">Selesai Dituntaskan</div>
          <div className="text-2xl font-black text-emerald-400">{stats.completed}</div>
          <p className="text-[10px] text-emerald-500/80 mt-1">{stats.completionRate}% Tingkat Kepatuhan</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-rose-500 mb-1">Lewat Tenggat (Overdue)</div>
          <div className="text-2xl font-black text-rose-400">{stats.overdue}</div>
          <p className="text-[10px] text-rose-500/80 mt-1">Perlu tindakan/briefing langsung</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-cyan-500/30 col-span-2 lg:col-span-1">
          <div className="text-[10px] uppercase font-bold text-cyan-400 mb-1 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Learning Gain
          </div>
          <div className="text-2xl font-black text-cyan-300">
            {stats.avgLearningGain !== null
              ? `${stats.avgLearningGain >= 0 ? '+' : ''}${stats.avgLearningGain}%`
              : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {stats.gainSampleCount > 0
              ? `Rata-rata Pre→Post (${stats.gainSampleCount} sesi)`
              : 'Belum ada data Pre/Post-Test'}
          </p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-zinc-950 p-3.5 rounded-xl border border-zinc-800">
        <div className="flex items-center gap-2 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari pekerja, NIP, atau modul..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Division Filter */}
          {divisions.length > 0 && (
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Divisi</option>
              {divisions.map((d) => (
                <option key={d} value={d}>
                  Divisi {d}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Status Filter Buttons */}
        <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800 self-start sm:self-center">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'active', label: 'Aktif' },
            { id: 'completed', label: 'Selesai' },
            { id: 'overdue', label: 'Overdue' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${statusFilter === tab.id
                ? 'bg-emerald-600 text-white shadow'
                : 'text-zinc-400 hover:text-white'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Assignment Table / List */}
      <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
        {filteredAssignments.length === 0 ? (
          <div className="text-center py-16 text-xs text-zinc-500">
            <GraduationCap className="w-8 h-8 text-zinc-700 mx-auto mb-2 opacity-50" />
            <p>Tidak ada catatan penugasan re-training yang sesuai dengan filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800/80 bg-zinc-900/60 text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
                  <th className="py-3 px-4">Pekerja</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Modul Penugasan</th>
                  <th className="py-3 px-4">Kategori & Gap</th>
                  <th className="py-3 px-4">Evaluasi Pre → Post</th>
                  <th className="py-3 px-4">Tenggat Waktu</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-xs">
                {(() => {
                  const safePage = Math.min(page, Math.max(1, Math.ceil(filteredAssignments.length / pageSize)));
                  return filteredAssignments.slice((safePage - 1) * pageSize, safePage * pageSize);
                })().map((item) => {
                  const isOverdue = checkIsOverdue(item);
                  const eff =
                    (item.moduleId ? effectivenessMap.get(`${item.workerId}::${item.moduleId}`) : undefined) ||
                    effectivenessMap.get(`${item.workerId}::${(item.moduleCode || '').toUpperCase()}`);

                  return (
                    <tr key={item.id} className="hover:bg-zinc-900/40 transition">
                      <td className="py-3 px-4">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{item.workerName || item.workerId}</span>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">ID: {item.workerId}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                          {item.division || 'WRM'}
                        </span>
                      </td>

                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-semibold text-zinc-200 line-clamp-1">{item.moduleTitle}</div>
                        <span className="text-[10px] font-mono font-bold text-cyan-400">{item.moduleCode}</span>
                      </td>

                      <td className="py-3 px-4">
                        <span className="font-bold text-zinc-300 block">{item.category}</span>
                        {item.gapPercentage !== undefined && (
                          <span className="text-[10px] text-rose-400 font-semibold">
                            Gap Skor: {item.gapPercentage}%
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {eff && eff.preTestScore !== undefined && eff.postTestScore !== undefined ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-[11px] font-bold text-white">
                              {eff.preTestScore}% → <span className="text-emerald-400">{eff.postTestScore}%</span>
                            </div>
                            {eff.learningGain !== undefined && (
                              <span
                                className={`inline-block text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                  eff.learningGain > 0
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                                    : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                }`}
                              >
                                {eff.learningGain > 0 ? `+${eff.learningGain}% Gain` : `${eff.learningGain}%`}
                              </span>
                            )}
                          </div>
                        ) : eff && (eff.postTestScore !== undefined || (eff.isCompleted && eff.quizScore !== undefined)) ? (
                          <span className="font-mono text-[11px] font-bold text-cyan-300">
                            Post {eff.postTestScore ?? eff.quizScore}%
                          </span>
                        ) : (
                          <span className="text-zinc-600 text-[11px]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1 text-zinc-300 text-xs font-semibold">
                          <Calendar className="w-3 h-3 text-zinc-500" />
                          <span>{item.deadlineDate}</span>
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Ditugaskan: {new Date(item.assignedAt).toLocaleDateString('id-ID')}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {item.isCompleted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" /> Selesai
                          </span>
                        ) : isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30 animate-pulse">
                            <AlertTriangle className="w-3 h-3" /> Overdue
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            <Clock className="w-3 h-3" /> Dalam Proses
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {!item.isCompleted && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSendReminder(item)}
                                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400 border border-zinc-700 transition"
                                title="Kirim Notifikasi Pengingat ke Akun Pekerja"
                              >
                                <Bell className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMarkCompleted(item)}
                                className="px-2 py-1 bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] font-bold rounded-lg transition"
                                title="Tandai Selesai (Jika Telah Dibriefing Manual)"
                              >
                                Verifikasi
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <PaginationBar
          currentPage={page}
          totalItems={filteredAssignments.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="penugasan training"
        />
      </div>

      {/* Rekap Efektivitas Pelatihan Pre-Test vs Post-Test (ISO 9001 Kl. 7.2) */}
      {prePostRecords.length > 0 && (
        <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
          <div className="p-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-900/50">
            <div>
              <h3 className="text-xs font-black text-white flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-cyan-400" />
                <span>Rekap Efektivitas Pelatihan SOP (Pre-Test vs Post-Test · ISO 9001 Kl. 7.2)</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Bukti terukur peningkatan pemahaman pekerja sebelum dan sesudah membaca dokumen SOP.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportEffectivenessCsv}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export CSV Efektivitas</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800/80 bg-zinc-900/40 text-[10px] uppercase font-bold text-zinc-400">
                  <th className="py-2.5 px-4">Pekerja</th>
                  <th className="py-2.5 px-4">Modul SOP</th>
                  <th className="py-2.5 px-4 text-center">Pre-Test</th>
                  <th className="py-2.5 px-4 text-center">Post-Test</th>
                  <th className="py-2.5 px-4 text-center">Learning Gain</th>
                  <th className="py-2.5 px-4 text-center">Percobaan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {prePostRecords.slice(0, 20).map((r) => {
                  const w = workers.find((x) => x.id === r.workerId);
                  return (
                    <tr key={`${r.workerId}-${r.sopId}`} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-white">{w?.name || r.workerId}</div>
                        <div className="text-[10px] text-zinc-500">{w?.division || '—'}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-zinc-200 line-clamp-1">{r.sopTitle}</div>
                        <div className="text-[10px] font-mono text-cyan-400">{r.sopCode}</div>
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono text-sky-300 font-bold">
                        {r.preTestScore !== undefined ? `${r.preTestScore}%` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono text-emerald-300 font-bold">
                        {r.postTestScore !== undefined ? `${r.postTestScore}%` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {r.learningGain !== undefined ? (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-black border ${
                              r.learningGain > 0
                                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                                : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                            }`}
                          >
                            {r.learningGain > 0 ? `+${r.learningGain}%` : `${r.learningGain}%`}
                          </span>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono text-zinc-400">
                        {r.postTestAttempts ?? 1}×
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
