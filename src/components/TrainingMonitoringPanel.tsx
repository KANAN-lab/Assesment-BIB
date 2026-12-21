import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  GraduationCap,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Bell,
  RefreshCw,
  User,
  Calendar,
  TrendingUp,
  Plus,
  CalendarPlus,
  Ban,
  Unlock,
  ClipboardCheck,
  X,
  Loader2,
  BellRing,
  ClipboardList,
  Users,
  Grid3X3,
  Sliders,
} from 'lucide-react';
import {
  TrainingAssignmentService,
  TrainingAssignmentRecord,
  TrainingAssignmentType,
  TrainingCompletionMode,
  TrainingSourceType,
} from '../domain/TrainingAssignmentService';
import { WorkerProfile } from '../types/assessment';
import { SopModule } from '../types/sop';
import { NotificationEngine } from '../domain/NotificationEngine';
import { supabase } from '../lib/supabaseClient';
import { fetchAllSopModules } from '../lib/sopService';
import {
  OfflineTrainingSession,
  TrainingOfflineService,
} from '../lib/trainingOfflineService';
import { PaginationBar } from './ui/PaginationBar';
import { ManualTrainingAssignModal } from './ManualTrainingAssignModal';
import {
  TrainingPrePostHubTab,
  SopEffectivenessRecord,
} from './TrainingPrePostHubTab';
import { TrainingOfflineTab } from './TrainingOfflineTab';
import { TrainingMatrixTab } from './TrainingMatrixTab';
import { SopMappingConfigModal } from './SopMappingConfigModal';

type MonitoringTab = 'assignments' | 'prepost' | 'offline' | 'matrix';

interface TrainingMonitoringPanelProps {
  workers?: WorkerProfile[];
  currentUserName?: string;
}

type StatusFilter = 'all' | 'active' | 'needs_coaching' | 'overdue' | 'completed' | 'cancelled';
type TypeFilter = 'all' | TrainingAssignmentType;

type RowActionDialog =
  | { kind: 'coaching'; item: TrainingAssignmentRecord }
  | { kind: 'extend'; item: TrainingAssignmentRecord }
  | { kind: 'verify'; item: TrainingAssignmentRecord }
  | { kind: 'cancel'; item: TrainingAssignmentRecord };

const SOURCE_LABELS: Record<TrainingSourceType, string> = {
  manual: 'Manual',
  audit_gap: 'Audit Gap',
  disciplinary_sp: 'SP K3',
  onboarding: 'Onboarding',
  refresher: 'Refresher',
};

const COMPLETION_MODE_LABELS: Record<TrainingCompletionMode, string> = {
  online_lms: 'Online LMS',
  offline_class: 'Kelas Offline',
  ojt: 'OJT Lapangan',
  admin_override: 'Override Admin',
};

export const TrainingMonitoringPanel: React.FC<TrainingMonitoringPanelProps> = ({
  workers = [],
  currentUserName = 'Supervisor Logistik',
}) => {
  const [activeTab, setActiveTab] = useState<MonitoringTab>('assignments');
  const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);
  const [assignments, setAssignments] = useState<TrainingAssignmentRecord[]>([]);
  const [sopProgressList, setSopProgressList] = useState<SopEffectivenessRecord[]>([]);
  const [offlineSessions, setOfflineSessions] = useState<OfflineTrainingSession[]>(() =>
    TrainingOfflineService.getLocalSessions()
  );
  const [sopModules, setSopModules] = useState<SopModule[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal penugasan manual
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);

  // Dialog aksi per baris (tercatat & teraudit)
  const [activeDialog, setActiveDialog] = useState<RowActionDialog | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [coachingNotes, setCoachingNotes] = useState('');
  const [extendDays, setExtendDays] = useState<number>(7);
  const [verifyMode, setVerifyMode] = useState<'offline_class' | 'ojt' | 'admin_override'>('offline_class');
  const [verifyPostScore, setVerifyPostScore] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, statusFilter, divisionFilter]);

  useEffect(() => {
    if (!activeDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dialogBusy) setActiveDialog(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDialog, dialogBusy]);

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
          .limit(1000),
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
      const [list, , fetchedSessions, fetchedModules] = await Promise.all([
        TrainingAssignmentService.fetchFromSupabase(),
        fetchSopEffectiveness(),
        TrainingOfflineService.fetchSessions(),
        fetchAllSopModules(),
      ]);
      setAssignments(list);
      setOfflineSessions(fetchedSessions);
      setSopModules(fetchedModules);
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

    const handleOfflineUpdate = () => {
      setOfflineSessions(TrainingOfflineService.getLocalSessions());
    };

    const refreshFromRealtime = () => {
      TrainingAssignmentService.fetchFromSupabase()
        .then(setAssignments)
        .catch(() => {});
    };

    window.addEventListener('bib_training_assignments_updated', handleUpdate);
    window.addEventListener('bib_training_offline_updated', handleOfflineUpdate);

    // Subscribe ke tabel relasional v2 (training_assignments) DAN legacy system_settings
    const channel = supabase
      .channel('realtime_training_monitoring_panel')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TrainingAssignmentService.TABLE_NAME,
        },
        refreshFromRealtime
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'system_settings',
          filter: `key=eq.${TrainingAssignmentService.CLOUD_SETTINGS_KEY}`,
        },
        refreshFromRealtime
      )
      .subscribe();

    return () => {
      window.removeEventListener('bib_training_assignments_updated', handleUpdate);
      window.removeEventListener('bib_training_offline_updated', handleOfflineUpdate);
      supabase.removeChannel(channel);
    };
  }, []);

  const showNotification = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const workerMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  const isInactiveWorker = (workerId: string): boolean => {
    const w = workerMap.get(workerId);
    return w?.status === 'resigned' || w?.status === 'inactive';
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

  // Daftar overdue bersih (hanya pekerja aktif, bukan resigned/inactive)
  const overdueActiveItems = useMemo(
    () =>
      assignments.filter(
        (a) => TrainingAssignmentService.isOverdue(a) && !isInactiveWorker(a.workerId)
      ),
    [assignments, workerMap]
  );

  // Metric Tiles Summary (KPI bersih dari pekerja resigned/inactive & penugasan dibatalkan)
  const stats = useMemo(() => {
    const completed = assignments.filter((a) => a.isCompleted && a.status !== 'cancelled').length;
    const active = assignments.filter(
      (a) => !a.isCompleted && a.status !== 'cancelled' && !isInactiveWorker(a.workerId)
    ).length;
    const overdue = overdueActiveItems.length;
    const needsCoaching = assignments.filter(
      (a) => a.status === 'needs_coaching' && !isInactiveWorker(a.workerId)
    ).length;
    const total = active + completed;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 100;
    const gainItems = prePostRecords.filter((p) => p.learningGain !== undefined);
    const avgLearningGain =
      gainItems.length > 0
        ? Math.round(gainItems.reduce((s, r) => s + (r.learningGain || 0), 0) / gainItems.length)
        : null;
    return {
      total,
      completed,
      active,
      overdue,
      needsCoaching,
      completionRate,
      avgLearningGain,
      gainSampleCount: gainItems.length,
    };
  }, [assignments, overdueActiveItems, prePostRecords, workerMap]);

  // Unique Divisions
  const divisions = useMemo(() => {
    const set = new Set<string>();
    assignments.forEach((a) => {
      if (a.division) set.add(a.division);
    });
    return Array.from(set).sort();
  }, [assignments]);

  // Filtered Assignments
  const filteredAssignments = useMemo(() => {
    return assignments.filter((a) => {
      const isOverdue = TrainingAssignmentService.isOverdue(a);
      const inactive = isInactiveWorker(a.workerId);

      // Type filter
      if (typeFilter !== 'all' && a.assignmentType !== typeFilter) return false;

      // Status filter
      if (statusFilter === 'active' && (a.isCompleted || a.status === 'cancelled' || inactive)) {
        return false;
      }
      if (statusFilter === 'needs_coaching' && (a.status !== 'needs_coaching' || inactive)) {
        return false;
      }
      if (statusFilter === 'overdue' && (!isOverdue || inactive)) {
        return false;
      }
      if (statusFilter === 'completed' && (!a.isCompleted || a.status === 'cancelled')) {
        return false;
      }
      if (statusFilter === 'cancelled' && a.status !== 'cancelled') {
        return false;
      }

      // Division filter
      if (divisionFilter !== 'all' && a.division !== divisionFilter) return false;

      // Search query
      if (search.trim()) {
        const q = search.toLowerCase();
        const w = workerMap.get(a.workerId);
        const matchWorker =
          (a.workerName || '').toLowerCase().includes(q) ||
          (a.workerId || '').toLowerCase().includes(q) ||
          (w?.employeeId || '').toLowerCase().includes(q);
        const matchModule =
          (a.moduleTitle || '').toLowerCase().includes(q) ||
          (a.moduleCode || '').toLowerCase().includes(q);
        const matchCategory = (a.category || '').toLowerCase().includes(q);
        return matchWorker || matchModule || matchCategory;
      }

      return true;
    });
  }, [assignments, typeFilter, statusFilter, divisionFilter, search, workerMap]);

  // Reminder individual
  const handleSendReminder = (item: TrainingAssignmentRecord) => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const labelJenis = item.assignmentType === 'training' ? 'Training' : 'Re-Training';
    NotificationEngine.addNotification({
      recipientId: item.workerId,
      recipientRole: 'worker',
      title: `⏰ Pengingat ${labelJenis} SOP: ${item.moduleCode}`,
      message: `Peringatan: ${labelJenis} modul ${item.moduleTitle} ditugaskan sampai ${item.deadlineDate}. Segera selesaikan sebelum batas waktu berakhir.`,
      type: 'audit',
      metadata: {
        dedupeKey: `reminder:${item.workerId}:${item.moduleCode}:${todayKey}`,
        assignmentId: item.id,
        moduleCode: item.moduleCode,
      },
    });
    showNotification(`Pengingat terkirim ke ${item.workerName || 'Pekerja'} (${item.moduleCode}).`);
  };

  // Bulk reminder khusus overdue pekerja aktif
  const handleBulkOverdueReminder = () => {
    if (overdueActiveItems.length === 0) return;
    const sent = TrainingAssignmentService.sendBulkOverdueReminders(
      overdueActiveItems,
      currentUserName
    );
    showNotification(`Pengingat mendesak berhasil dikirim ke ${sent} penugasan overdue.`);
  };

  // Open row dialogs
  const openCoachingDialog = (item: TrainingAssignmentRecord) => {
    setCoachingNotes('');
    setActiveDialog({ kind: 'coaching', item });
  };

  const openExtendDialog = (item: TrainingAssignmentRecord) => {
    setExtendDays(7);
    setActiveDialog({ kind: 'extend', item });
  };

  const openVerifyDialog = (item: TrainingAssignmentRecord) => {
    setVerifyMode('offline_class');
    setVerifyPostScore('');
    setVerifyNotes('');
    setActiveDialog({ kind: 'verify', item });
  };

  const openCancelDialog = (item: TrainingAssignmentRecord) => {
    setCancelReason('');
    setActiveDialog({ kind: 'cancel', item });
  };

  // Dialog submit handlers
  const handleSubmitCoachingUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDialog || activeDialog.kind !== 'coaching') return;
    setDialogBusy(true);
    try {
      const ok = await TrainingAssignmentService.unlockAfterCoaching(
        activeDialog.item.id,
        coachingNotes,
        currentUserName
      );
      if (ok) {
        loadAssignments();
        showNotification(
          `Akses Post-Test ${activeDialog.item.moduleCode} dibuka ulang untuk ${activeDialog.item.workerName || 'Pekerja'}.`
        );
        setActiveDialog(null);
      }
    } finally {
      setDialogBusy(false);
    }
  };

  const handleSubmitExtendDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDialog || activeDialog.kind !== 'extend') return;
    setDialogBusy(true);
    try {
      const updated = await TrainingAssignmentService.extendDeadline(
        activeDialog.item.id,
        extendDays,
        currentUserName
      );
      if (updated) {
        loadAssignments();
        showNotification(
          `Tenggat ${activeDialog.item.moduleCode} diperpanjang +${extendDays} hari hingga ${updated.deadlineDate}.`
        );
        setActiveDialog(null);
      }
    } finally {
      setDialogBusy(false);
    }
  };

  const handleSubmitVerifyOffline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDialog || activeDialog.kind !== 'verify') return;
    const parsedScore =
      verifyPostScore.trim() !== ''
        ? Math.max(0, Math.min(100, Math.round(Number(verifyPostScore))))
        : undefined;
    const scoreValue = parsedScore !== undefined && !Number.isNaN(parsedScore) ? parsedScore : undefined;

    const ok = TrainingAssignmentService.markAssignmentCompleted(
      activeDialog.item.workerId,
      activeDialog.item.id,
      activeDialog.item.workerName,
      {
        completionMode: verifyMode,
        postTestScore: scoreValue,
        notes: verifyNotes.trim() || `Verifikasi ${COMPLETION_MODE_LABELS[verifyMode]} oleh ${currentUserName}`,
        verifiedBy: currentUserName,
      }
    );

    if (ok) {
      loadAssignments();
      showNotification(
        `Modul ${activeDialog.item.moduleCode} terverifikasi selesai (${COMPLETION_MODE_LABELS[verifyMode]}) untuk ${activeDialog.item.workerName || 'Pekerja'}.`
      );
      setActiveDialog(null);
    }
  };

  const handleSubmitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDialog || activeDialog.kind !== 'cancel') return;
    if (!cancelReason.trim()) return;
    setDialogBusy(true);
    try {
      const ok = await TrainingAssignmentService.cancelAssignment(
        activeDialog.item.id,
        cancelReason,
        currentUserName
      );
      if (ok) {
        loadAssignments();
        showNotification(
          `Penugasan ${activeDialog.item.moduleCode} untuk ${activeDialog.item.workerName || 'Pekerja'} dibatalkan.`
        );
        setActiveDialog(null);
      }
    } finally {
      setDialogBusy(false);
    }
  };

  const renderDeadlineBadge = (item: TrainingAssignmentRecord, isOverdue: boolean) => {
    if (item.isCompleted || item.status === 'cancelled') return null;
    const daysRemaining = TrainingAssignmentService.getDaysRemaining(item);

    if (isOverdue) {
      const text =
        daysRemaining < 0
          ? `Terlambat ${Math.abs(daysRemaining)} hr`
          : 'Lewat tenggat hari ini';
      return (
        <span className="inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
          {text}
        </span>
      );
    }

    const isUrgent = daysRemaining <= 2;
    const text = daysRemaining <= 0 ? 'Jatuh tempo hari ini' : `Sisa ${daysRemaining} hr`;
    return (
      <span
        className={`inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
          isUrgent
            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            : 'bg-zinc-900 text-zinc-400 border-zinc-800'
        }`}
      >
        {text}
      </span>
    );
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
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-lg">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                  Monitoring & Penugasan Training / Re-Training SOP
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  BIB Engine
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Kelola penugasan onboarding, SOP baru, refresher, dan re-training perbaikan kompetensi secara teraudit.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsAssignModalOpen(true)}
              className="px-3.5 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition inline-flex items-center gap-1.5 shadow"
            >
              <Plus className="w-4 h-4" />
              <span>Tugaskan Training</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMappingModalOpen(true)}
              className="px-3 py-2.5 sm:py-2 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5"
              title="Atur mapping 15 kategori matriks ke modul SOP/PDF tujuan & pengecualian per Role/Divisi"
            >
              <Sliders className="w-3.5 h-3.5 text-cyan-300" />
              <span>Mapping SOP</span>
            </button>

            {stats.overdue > 0 && (
              <button
                type="button"
                onClick={handleBulkOverdueReminder}
                className="px-3.5 py-2.5 sm:py-2 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Ingatkan Overdue ({stats.overdue})</span>
              </button>
            )}

            <button
              type="button"
              onClick={syncFromCloud}
              disabled={isSyncing}
              className="px-3 py-2.5 sm:py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-60 text-zinc-300 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border border-zinc-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-400' : ''}`} />
              <span>{isSyncing ? 'Menyinkronkan...' : 'Segarkan Cloud'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4-Tab Training Monitoring Hub Navigation */}
      <div
        role="tablist"
        aria-label="Navigasi Monitoring Pelatihan"
        className="flex items-center gap-1.5 overflow-x-auto bg-zinc-950 p-1.5 rounded-xl border border-zinc-800"
      >
        {(
          [
            {
              id: 'assignments' as MonitoringTab,
              label: `Penugasan (${stats.total})`,
              icon: ClipboardList,
            },
            {
              id: 'prepost' as MonitoringTab,
              label: 'Pre-Test & Post-Test',
              icon: TrendingUp,
            },
            {
              id: 'offline' as MonitoringTab,
              label: `Training Offline / OJT (${offlineSessions.length})`,
              icon: Users,
            },
            {
              id: 'matrix' as MonitoringTab,
              label: 'Matriks Pelatihan',
              icon: Grid3X3,
            },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2.5 sm:py-2 rounded-lg text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition shrink-0 ${
                isActive
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'assignments' && (
        <>
          {/* Summary KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-zinc-500 mb-1">Total Penugasan</div>
          <div className="text-2xl font-black text-white">{stats.total}</div>
          <p className="text-[10px] text-zinc-500 mt-1">Aktif & selesai (non-batal)</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-amber-500 mb-1">Sedang Berjalan</div>
          <div className="text-2xl font-black text-amber-400">{stats.active}</div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {stats.needsCoaching > 0
              ? `${stats.needsCoaching} menunggu coaching`
              : 'Pekerja aktif dalam proses'}
          </p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-emerald-500 mb-1">Selesai Dituntaskan</div>
          <div className="text-2xl font-black text-emerald-400">{stats.completed}</div>
          <p className="text-[10px] text-emerald-500/80 mt-1">{stats.completionRate}% Tingkat Kepatuhan</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-rose-500 mb-1">Lewat Tenggat (Overdue)</div>
          <div className="text-2xl font-black text-rose-400">{stats.overdue}</div>
          <p className="text-[10px] text-rose-500/80 mt-1">Khusus pekerja berstatus aktif</p>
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
      <div className="space-y-3 bg-zinc-950 p-3.5 rounded-xl border border-zinc-800">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari pekerja, NIP, atau modul..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Division Filter */}
            {divisions.length > 0 && (
              <select
                value={divisionFilter}
                onChange={(e) => setDivisionFilter(e.target.value)}
                aria-label="Filter divisi"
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

            {/* Type Filter: Semua Jenis | Training | Re-Training */}
            <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
              {(
                [
                  { id: 'all', label: 'Semua Jenis' },
                  { id: 'training', label: 'Training' },
                  { id: 'retraining', label: 'Re-Training' },
                ] as Array<{ id: TypeFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    typeFilter === tab.id
                      ? 'bg-cyan-600 text-white shadow'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Status Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'active', label: 'Aktif' },
              { id: 'needs_coaching', label: 'Perlu Coaching', count: stats.needsCoaching },
              { id: 'overdue', label: 'Overdue', count: stats.overdue },
              { id: 'completed', label: 'Selesai' },
              { id: 'cancelled', label: 'Dibatalkan' },
            ] as Array<{ id: StatusFilter; label: string; count?: number }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 ${
                statusFilter === tab.id
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                    statusFilter === tab.id
                      ? 'bg-black/25 text-white'
                      : tab.id === 'overdue'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Assignment Table / List */}
      <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
        {filteredAssignments.length === 0 ? (
          <div className="text-center py-16 px-4 text-xs text-zinc-500">
            <GraduationCap className="w-8 h-8 text-zinc-700 mx-auto mb-2 opacity-50" />
            <p>Tidak ada catatan penugasan training yang sesuai dengan filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800/80 bg-zinc-900/60 text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
                  <th className="py-3 px-4">Pekerja</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Modul & Jenis</th>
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
                  const isOverdue = TrainingAssignmentService.isOverdue(item);
                  const isActiveRow = !item.isCompleted && item.status !== 'cancelled';
                  const workerInfo = workerMap.get(item.workerId);
                  const inactiveWorker = isInactiveWorker(item.workerId);
                  const eff =
                    (item.moduleId ? effectivenessMap.get(`${item.workerId}::${item.moduleId}`) : undefined) ||
                    effectivenessMap.get(`${item.workerId}::${(item.moduleCode || '').toUpperCase()}`);

                  const preScore = item.preTestScore ?? eff?.preTestScore;
                  const postScore = item.postTestScore ?? eff?.postTestScore;
                  const gainScore = item.learningGain ?? eff?.learningGain;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-zinc-900/40 transition ${
                        item.status === 'cancelled' ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                          <User className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>{item.workerName || workerInfo?.name || item.workerId}</span>
                          {inactiveWorker && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                              {workerInfo?.status === 'resigned' ? 'Resign' : 'Non-Aktif'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">
                          {workerInfo?.employeeId ? `NIP: ${workerInfo.employeeId}` : `ID: ${item.workerId}`}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                          {item.division || workerInfo?.division || '-'}
                        </span>
                      </td>

                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                          <span
                            className={`text-[9px] font-black px-1.5 py-0.5 rounded border uppercase ${
                              item.assignmentType === 'training'
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {item.assignmentType === 'training' ? 'Training' : 'Re-Training'}
                          </span>
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-400 border border-zinc-800">
                            {SOURCE_LABELS[item.sourceType] || item.sourceType}
                          </span>
                        </div>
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
                        {preScore !== undefined && postScore !== undefined ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-[11px] font-bold text-white">
                              {preScore}% → <span className="text-emerald-400">{postScore}%</span>
                            </div>
                            {gainScore !== undefined && (
                              <span
                                className={`inline-block text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                  gainScore > 0
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                                    : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                }`}
                              >
                                {gainScore > 0 ? `+${gainScore}% Gain` : `${gainScore}%`}
                              </span>
                            )}
                          </div>
                        ) : postScore !== undefined || (eff?.isCompleted && eff.quizScore !== undefined) ? (
                          <span className="font-mono text-[11px] font-bold text-cyan-300">
                            Post {postScore ?? eff?.quizScore}%
                          </span>
                        ) : (
                          <span className="text-zinc-600 text-[11px]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1 text-zinc-300 text-xs font-semibold">
                          <Calendar className="w-3 h-3 text-zinc-500 shrink-0" />
                          <span>{item.deadlineDate}</span>
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Ditugaskan: {new Date(item.assignedAt).toLocaleDateString('id-ID')}
                        </div>
                        {renderDeadlineBadge(item, isOverdue)}
                      </td>

                      <td className="py-3 px-4">
                        {item.status === 'cancelled' ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-400 border border-zinc-700">
                              <Ban className="w-3 h-3" /> Dibatalkan
                            </span>
                            {item.cancelledReason && (
                              <div
                                className="text-[10px] text-zinc-500 max-w-[160px] truncate"
                                title={item.cancelledReason}
                              >
                                {item.cancelledReason}
                              </div>
                            )}
                          </div>
                        ) : item.isCompleted ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              <CheckCircle2 className="w-3 h-3" /> Selesai
                            </span>
                            {item.completionMode && (
                              <div className="text-[10px] text-zinc-500">
                                {COMPLETION_MODE_LABELS[item.completionMode] || item.completionMode}
                              </div>
                            )}
                          </div>
                        ) : item.status === 'needs_coaching' ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/40">
                              <AlertTriangle className="w-3 h-3" /> Perlu Coaching
                            </span>
                            <div className="text-[10px] text-zinc-400">
                              Gagal {item.postTestAttempts ?? 3}/{item.maxAttempts ?? 3}× Post-Test
                            </div>
                          </div>
                        ) : isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                            <AlertTriangle className="w-3 h-3" /> Overdue
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            <Clock className="w-3 h-3" /> Dalam Proses
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        {isActiveRow ? (
                          <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-[200px]">
                            {item.status === 'needs_coaching' && (
                              <button
                                type="button"
                                onClick={() => openCoachingDialog(item)}
                                className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[11px] font-bold transition inline-flex items-center gap-1"
                                title="Catat Coaching & Buka Ulang Post-Test"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Buka Ulang (Coaching)</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSendReminder(item)}
                              className="px-2 py-1.5 min-h-[32px] min-w-[32px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400 border border-zinc-700 transition inline-flex items-center justify-center"
                              title="Kirim Pengingat ke Akun Pekerja"
                              aria-label={`Ingatkan ${item.workerName || item.workerId}`}
                            >
                              <Bell className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => openExtendDialog(item)}
                              className="px-2 py-1.5 min-h-[32px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-cyan-300 border border-zinc-700 text-[11px] font-bold transition inline-flex items-center gap-1"
                              title="Perpanjang Tenggat Waktu (+3 / +7 / +14 hari)"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              <span>+7 Hr</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openVerifyDialog(item)}
                              className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white text-[11px] font-bold transition inline-flex items-center gap-1"
                              title="Verifikasi Penyelesaian Offline / OJT / Admin"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Verifikasi Offline/OJT</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openCancelDialog(item)}
                              className="px-2 py-1.5 min-h-[32px] rounded-lg bg-zinc-900 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 border border-zinc-800 hover:border-rose-500/40 text-[11px] font-bold transition inline-flex items-center gap-1"
                              title="Batalkan Penugasan dengan Alasan"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Batal</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-zinc-600">—</span>
                        )}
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
        </>
      )}

      {activeTab === 'prepost' && (
        <TrainingPrePostHubTab
          workers={workers}
          sopProgressList={sopProgressList}
          offlineSessions={offlineSessions}
          assignments={assignments}
          currentUserName={currentUserName}
          onRefreshData={syncFromCloud}
          onToast={showNotification}
        />
      )}

      {activeTab === 'offline' && (
        <TrainingOfflineTab
          workers={workers}
          sopModules={sopModules}
          sessions={offlineSessions}
          currentUserName={currentUserName}
          onRefreshData={syncFromCloud}
          onToast={showNotification}
        />
      )}

      {activeTab === 'matrix' && (
        <TrainingMatrixTab
          workers={workers}
          sopModules={sopModules}
          sopProgressList={sopProgressList}
          assignments={assignments}
          currentUserName={currentUserName}
        />
      )}

      {/* Modal Penugasan Manual (TRN-02) */}
      <ManualTrainingAssignModal
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        workers={workers}
        currentUserName={currentUserName}
        onAssigned={({ assignedCount, skippedCount, assignmentType }) => {
          loadAssignments();
          const labelJenis = assignmentType === 'training' ? 'Training' : 'Re-Training';
          const skippedPart =
            skippedCount > 0 ? ` (${skippedCount} dilewati karena sudah aktif)` : '';
          showNotification(
            `${assignedCount} penugasan ${labelJenis} berhasil dibuat${skippedPart}.`
          );
        }}
      />

      {/* Dialog Aksi Baris via Portal */}
      {activeDialog &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget && !dialogBusy) setActiveDialog(null);
            }}
          >
            <div className="w-full sm:max-w-md bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
              {/* Dialog Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-white truncate">
                    {activeDialog.kind === 'coaching' && 'Buka Ulang Akses (Pasca-Coaching)'}
                    {activeDialog.kind === 'extend' && 'Perpanjang Tenggat Waktu'}
                    {activeDialog.kind === 'verify' && 'Verifikasi Penyelesaian Offline / OJT'}
                    {activeDialog.kind === 'cancel' && 'Batalkan Penugasan Training'}
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {activeDialog.item.workerName || activeDialog.item.workerId} ·{' '}
                    <span className="font-mono text-cyan-400">{activeDialog.item.moduleCode}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDialog(null)}
                  disabled={dialogBusy}
                  aria-label="Tutup dialog"
                  className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 1. Dialog Coaching Unlock */}
              {activeDialog.kind === 'coaching' && (
                <form onSubmit={handleSubmitCoachingUnlock} className="p-4 sm:p-5 space-y-4">
                  <p className="text-xs text-zinc-300">
                    Reset hitungan percobaan Post-Test agar pekerja dapat mengulang setelah sesi coaching langsung.
                  </p>
                  <div className="space-y-1.5">
                    <label htmlFor="coaching-notes-input" className="text-[11px] font-bold text-zinc-400 block">
                      Catatan Sesi Coaching
                    </label>
                    <textarea
                      id="coaching-notes-input"
                      rows={3}
                      value={coachingNotes}
                      onChange={(e) => setCoachingNotes(e.target.value)}
                      placeholder="Contoh: Sudah dibriefing ulang prosedur K3 forklift di area staging..."
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500 resize-none"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveDialog(null)}
                      disabled={dialogBusy}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5"
                    >
                      {dialogBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Buka Ulang Akses</span>
                    </button>
                  </div>
                </form>
              )}

              {/* 2. Dialog Extend Deadline */}
              {activeDialog.kind === 'extend' && (
                <form onSubmit={handleSubmitExtendDeadline} className="p-4 sm:p-5 space-y-4">
                  <div className="text-xs text-zinc-400">
                    Tenggat saat ini: <strong className="text-white">{activeDialog.item.deadlineDate}</strong>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[3, 7, 14].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setExtendDays(d)}
                        className={`py-2.5 rounded-xl text-xs font-black border transition ${
                          extendDays === d
                            ? 'bg-cyan-600 text-white border-cyan-500'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        +{d} Hari
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveDialog(null)}
                      disabled={dialogBusy}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy}
                      className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5"
                    >
                      {dialogBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Perpanjang +{extendDays} Hari</span>
                    </button>
                  </div>
                </form>
              )}

              {/* 3. Dialog Verify Offline / OJT / Admin Override */}
              {activeDialog.kind === 'verify' && (
                <form onSubmit={handleSubmitVerifyOffline} className="p-4 sm:p-5 space-y-4">
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-zinc-400 block">Metode Verifikasi</span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {(
                        [
                          { id: 'offline_class', label: 'Kelas Tatap Muka / Briefing (Offline)' },
                          { id: 'ojt', label: 'On-the-Job Training / Praktik Lapangan (OJT)' },
                          { id: 'admin_override', label: 'Verifikasi Khusus / Admin Override' },
                        ] as Array<{ id: 'offline_class' | 'ojt' | 'admin_override'; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVerifyMode(opt.id)}
                          className={`text-left px-3 py-2.5 rounded-xl border text-xs font-bold transition ${
                            verifyMode === opt.id
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
                              : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="verify-post-score" className="text-[11px] font-bold text-zinc-400 block">
                      Skor Post-Test / Evaluasi (Opsional, 0–100)
                    </label>
                    <input
                      id="verify-post-score"
                      type="number"
                      min={0}
                      max={100}
                      value={verifyPostScore}
                      onChange={(e) => setVerifyPostScore(e.target.value)}
                      placeholder="Contoh: 85"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="verify-notes" className="text-[11px] font-bold text-zinc-400 block">
                      Catatan Trainer / Bukti Verifikasi
                    </label>
                    <textarea
                      id="verify-notes"
                      rows={3}
                      value={verifyNotes}
                      onChange={(e) => setVerifyNotes(e.target.value)}
                      placeholder="Contoh: Hadir sesi briefing shift pagi & lulus praktik lapangan..."
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 resize-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveDialog(null)}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black"
                    >
                      Simpan Verifikasi
                    </button>
                  </div>
                </form>
              )}

              {/* 4. Dialog Cancel Assignment (Alasan Wajib) */}
              {activeDialog.kind === 'cancel' && (
                <form onSubmit={handleSubmitCancel} className="p-4 sm:p-5 space-y-4">
                  <p className="text-xs text-zinc-300">
                    Riwayat penugasan tetap disimpan dengan status <strong className="text-zinc-100">Dibatalkan</strong> untuk jejak audit.
                  </p>
                  <div className="space-y-1.5">
                    <label htmlFor="cancel-reason-input" className="text-[11px] font-bold text-rose-300 block">
                      Alasan Pembatalan (Wajib)
                    </label>
                    <textarea
                      id="cancel-reason-input"
                      rows={3}
                      required
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Contoh: Pekerja sudah mutasi divisi / salah pilih modul..."
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-rose-500 resize-none"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveDialog(null)}
                      disabled={dialogBusy}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy || !cancelReason.trim()}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5"
                    >
                      {dialogBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Konfirmasi Batal</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Modal Pengaturan Mapping Kategori Matriks -> Modul SOP */}
      {isMappingModalOpen && (
        <SopMappingConfigModal
          currentUserName={currentUserName}
          availableRoles={Array.from(new Set(workers.map((w) => w.role).filter(Boolean)))}
          availableDivisions={Array.from(new Set(workers.map((w) => w.division).filter(Boolean)))}
          onClose={() => setIsMappingModalOpen(false)}
          onSaved={(msg) => showNotification(msg)}
        />
      )}
    </div>
  );
};
