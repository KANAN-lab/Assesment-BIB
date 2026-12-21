import React, { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  ChevronRight,
  Clock,
  GraduationCap,
  Lock,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';
import {
  TrainingAssignmentService,
  TrainingAssignmentRecord,
} from '../domain/TrainingAssignmentService';
import { supabase } from '../lib/supabaseClient';

interface WorkerTrainingAssignmentCardProps {
  workerId: string;
  onOpenSopModule: (moduleCode: string) => void;
}

export const WorkerTrainingAssignmentCard: React.FC<WorkerTrainingAssignmentCardProps> = ({
  workerId,
  onOpenSopModule,
}) => {
  const [assignments, setAssignments] = useState<TrainingAssignmentRecord[]>([]);

  const loadAssignments = useCallback(() => {
    if (!workerId) return;
    const active = TrainingAssignmentService.getActiveAssignmentsForWorker(workerId);
    setAssignments(active);
  }, [workerId]);

  useEffect(() => {
    loadAssignments();
    // Tarik penugasan terbaru dari Supabase agar tugas dari PC Supervisor langsung tampil di HP Pekerja
    TrainingAssignmentService.fetchFromSupabase()
      .then(() => loadAssignments())
      .catch(() => {});

    const handleUpdate = () => {
      loadAssignments();
    };

    window.addEventListener('bib_training_assignments_updated', handleUpdate);
    window.addEventListener('gappy_notification_updated', handleUpdate);

    const refreshFromCloud = () => {
      TrainingAssignmentService.fetchFromSupabase()
        .then(() => loadAssignments())
        .catch(() => {});
    };

    // Realtime subscription pada tabel relasional `training_assignments` DAN legacy `system_settings`
    const channel = supabase
      .channel(`realtime_training_worker_${workerId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TrainingAssignmentService.TABLE_NAME,
          filter: `worker_id=eq.${workerId}`,
        },
        refreshFromCloud
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'system_settings',
          filter: `key=eq.${TrainingAssignmentService.CLOUD_SETTINGS_KEY}`,
        },
        refreshFromCloud
      )
      .subscribe();

    return () => {
      window.removeEventListener('bib_training_assignments_updated', handleUpdate);
      window.removeEventListener('gappy_notification_updated', handleUpdate);
      supabase.removeChannel(channel);
    };
  }, [loadAssignments, workerId]);

  if (!assignments || assignments.length === 0) {
    return null;
  }

  const getTypeBadge = (item: TrainingAssignmentRecord) => {
    if (item.sourceType === 'disciplinary_sp') {
      return {
        label: 'Wajib SP K3',
        cls: 'bg-red-950/90 text-red-200 border-red-500/60',
        icon: <ShieldAlert className="w-3 h-3 text-red-400 shrink-0" />,
      };
    }
    if (item.assignmentType === 'training') {
      return {
        label: 'Training Baru',
        cls: 'bg-sky-950/90 text-sky-200 border-sky-500/50',
        icon: <BookOpen className="w-3 h-3 text-sky-400 shrink-0" />,
      };
    }
    return {
      label: 'Re-Training Audit',
      cls: 'bg-amber-950/80 text-amber-200 border-amber-500/50',
      icon: <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />,
    };
  };

  const getCountdownBadge = (item: TrainingAssignmentRecord) => {
    if (item.status === 'needs_coaching') {
      return {
        label: 'Perlu Coaching SPV',
        cls: 'bg-rose-950 text-rose-200 border-rose-500/70',
        icon: <Lock className="w-3 h-3 text-rose-400 shrink-0" />,
      };
    }
    const overdue = TrainingAssignmentService.isOverdue(item);
    const daysRemaining = TrainingAssignmentService.getDaysRemaining(item);
    if (overdue) {
      const lateDays = Math.max(1, Math.abs(daysRemaining));
      return {
        label: `Terlambat ${lateDays} hari`,
        cls: 'bg-red-950/90 text-red-200 border-red-500/60',
        icon: <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />,
      };
    }
    if (daysRemaining <= 0) {
      return {
        label: 'Batas Akhir Hari Ini',
        cls: 'bg-amber-950/90 text-amber-200 border-amber-500/60',
        icon: <Clock className="w-3 h-3 text-amber-400 shrink-0" />,
      };
    }
    return {
      label: `Sisa ${daysRemaining} hari`,
      cls:
        daysRemaining <= 2
          ? 'bg-amber-950/80 text-amber-200 border-amber-500/50'
          : 'bg-zinc-950 text-cyan-300 border-cyan-700/50',
      icon: <Clock className="w-3 h-3 shrink-0" />,
    };
  };

  return (
    <div className="card-elevated p-4 sm:p-5 border border-rose-500/40 bg-gradient-to-br from-rose-950/40 via-zinc-950 to-zinc-900 shadow-xl relative overflow-hidden animate-fade-in mb-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-rose-500/20 relative z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0 shadow-lg">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white tracking-tight flex items-center gap-1.5 flex-wrap">
              <span>Tugas Training &amp; Re-Training Wajib</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40">
                {assignments.length} Modul
              </span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Selesaikan baca materi SOP &amp; lulus Post-Test sebelum tenggat waktu berakhir.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-3.5 space-y-2.5 relative z-10">
        {assignments.map((item) => {
          const typeBadge = getTypeBadge(item);
          const countdown = getCountdownBadge(item);
          const attempts = item.postTestAttempts ?? 0;
          const maxAttempts = item.maxAttempts || 3;
          const isLockedCoaching = item.status === 'needs_coaching';

          return (
            <div
              key={item.id}
              className={`bg-zinc-900/90 border rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition group ${
                isLockedCoaching || item.sourceType === 'disciplinary_sp'
                  ? 'border-red-500/40 hover:border-red-400/70'
                  : item.assignmentType === 'training'
                  ? 'border-sky-500/30 hover:border-sky-400/60'
                  : 'border-zinc-800 hover:border-rose-500/50'
              }`}
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                {/* Badges Row */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded border uppercase tracking-wide ${typeBadge.cls}`}
                  >
                    {typeBadge.icon}
                    <span>{typeBadge.label}</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border ${countdown.cls}`}
                  >
                    {countdown.icon}
                    <span>{countdown.label}</span>
                  </span>
                  {attempts > 0 && (
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        isLockedCoaching
                          ? 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                          : 'bg-zinc-950 text-amber-300 border-amber-700/40'
                      }`}
                    >
                      Post-Test {attempts}/{maxAttempts}×
                    </span>
                  )}
                </div>

                {/* Module Code & Title */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 shrink-0">
                    {item.moduleCode}
                  </span>
                  <span className="text-xs font-bold text-white group-hover:text-rose-200 transition">
                    {item.moduleTitle}
                  </span>
                </div>

                {/* Meta Row */}
                <div className="flex items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400 flex-wrap">
                  {item.gapPercentage !== undefined && (
                    <span className="flex items-center gap-1 text-amber-400/90">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>
                        Kategori: <strong>{item.category}</strong> (Gap {item.gapPercentage}%)
                      </span>
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-zinc-300">
                    <Calendar className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span>
                      Tenggat: <strong>{item.deadlineDate}</strong>
                    </span>
                  </span>
                </div>

                {/* Short Notes */}
                {item.notes && (
                  <p className="text-[11px] text-zinc-300/90 bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5 line-clamp-2">
                    <MessageSquare className="w-3 h-3 text-zinc-400 shrink-0 mt-0.5" />
                    <span>{item.notes}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => onOpenSopModule(item.moduleCode)}
                className={`px-3.5 py-2.5 min-h-[40px] rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shrink-0 self-stretch sm:self-center active:scale-[0.98] ${
                  isLockedCoaching
                    ? 'bg-zinc-800 hover:bg-zinc-700 text-amber-200 border border-amber-500/40'
                    : item.sourceType === 'disciplinary_sp'
                    ? 'bg-red-600 hover:bg-red-500 text-white shadow-red-950/40'
                    : item.assignmentType === 'training'
                    ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-950/40'
                    : 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-950/40'
                }`}
              >
                {isLockedCoaching ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Buka Materi</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Pelajari Modul</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
