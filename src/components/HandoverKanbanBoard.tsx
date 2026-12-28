import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  CheckCircle2,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  Archive,
  Sparkles,
  SearchCheck,
  CheckSquare,
  Trash2,
  ShieldAlert,
  HelpCircle,
  Settings2,
  ClipboardList,
  Loader2,
  Check,
  Users,
  Building2,
  UserCheck,
  Globe2,
} from 'lucide-react';
import { HandoverManager } from '../lib/handoverService';
import { ShiftHandoverEntity, HandoverStatus, HandoverCategory } from '../types/handover';
import { WorkerProfile } from '../types/assessment';
import { ShiftHandoverManager } from '../domain/ShiftHandoverManager';
import { RoleEntity } from '../domain/RoleEntity';
import { SwalService } from '../domain/SwalService';
import { fetchAllWorkers } from '../lib/supabaseService';
import { HandoverReadersModal } from './HandoverReadersModal';

interface HandoverKanbanBoardProps {
  currentWorkerId?: string;
  currentWorkerName?: string;
  currentWorkerRole?: string;
  currentWorkerDivision?: string;
  allWorkers?: WorkerProfile[];
  onHandoverAcknowledged?: (handoverId: string) => void;
}

export function HandoverKanbanBoard({
  currentWorkerId,
  currentWorkerName,
  currentWorkerRole,
  currentWorkerDivision,
  allWorkers,
  onHandoverAcknowledged,
}: HandoverKanbanBoardProps = {}) {
  const [handovers, setHandovers] = useState<ShiftHandoverEntity[]>([]);
  const [fallbackWorkers, setFallbackWorkers] = useState<WorkerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeMobileTab, setActiveMobileTab] = useState<HandoverStatus>('Tertunda');
  const [showArchived, setShowArchived] = useState(false); // false = 24h filter for 'Selesai'
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({});
  const [selectedAuditHandoverId, setSelectedAuditHandoverId] = useState<string | null>(null);

  const effectiveWorkers = useMemo(
    () => (allWorkers && allWorkers.length > 0 ? allWorkers : fallbackWorkers),
    [allWorkers, fallbackWorkers]
  );

  const isManagementUser = useMemo(() => {
    if (!currentWorkerRole) return false;
    return RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(currentWorkerRole));
  }, [currentWorkerRole]);

  const fetchHandovers = async () => {
    try {
      setLoading(true);
      const data = await HandoverManager.getHandoverHistory(100);
      setHandovers(data);
      // Deteksi dan auto-eskalasi handover yang belum dibaca siapa pun > 90 menit ke Supervisor
      ShiftHandoverManager.checkAndEscalateOverdue(data);
    } catch (err) {
      console.error('Failed to load handovers', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHandovers();
    const handleRefreshEvent = () => {
      fetchHandovers();
    };
    window.addEventListener('gappy_handover_submitted', handleRefreshEvent);
    window.addEventListener('gappy_handover_acknowledged', handleRefreshEvent);
    return () => {
      window.removeEventListener('gappy_handover_submitted', handleRefreshEvent);
      window.removeEventListener('gappy_handover_acknowledged', handleRefreshEvent);
    };
  }, []);

  // Fallback jika parent tidak meneruskan allWorkers agar perhitungan target & belum baca tetap akurat
  useEffect(() => {
    if (allWorkers && allWorkers.length > 0) return;
    fetchAllWorkers()
      .then((list) => setFallbackWorkers(list))
      .catch(() => {});
  }, [allWorkers]);

  const canQuickAcknowledge = (item: ShiftHandoverEntity): boolean => {
    if (!currentWorkerId) return false;
    // Pembuat catatan tidak boleh mengonfirmasi serah terimanya sendiri
    if (item.author_id === currentWorkerId) return false;
    // Jika pekerja ini sudah tercatat membaca, tombol tidak perlu muncul lagi
    if (ShiftHandoverManager.hasWorkerRead(item, currentWorkerId)) return false;

    const inTarget = ShiftHandoverManager.isWorkerInTarget(item, {
      id: currentWorkerId,
      division: currentWorkerDivision,
      role: currentWorkerRole,
      status: 'active',
    });

    if (inTarget) return true;
    // Pengawas / Manajemen lintas divisi/shift tetap dapat mengonfirmasi (supervisi / cover shift)
    return isManagementUser;
  };

  const handleQuickAcknowledge = async (item: ShiftHandoverEntity) => {
    if (!currentWorkerId || acknowledgingId === item.id) return;

    const isDirectTarget = ShiftHandoverManager.isWorkerInTarget(item, {
      id: currentWorkerId,
      division: currentWorkerDivision,
      role: currentWorkerRole,
      status: 'active',
    });
    const scope = ShiftHandoverManager.resolveTargetScope(item);

    // Jika serah terima ditujukan khusus ke orang lain dan user ini melakukan cover/supervisi
    if (scope === 'specific' && !isDirectTarget) {
      const confirmed = await SwalService.confirm({
        title: 'Konfirmasi Baca (Supervisi / Cover)?',
        text: `Catatan shift ${item.shift_type} (${item.handover_category}) ini ditujukan ke penerima spesifik lain. Catat konfirmasi pembacaan atas nama Anda (${currentWorkerName || 'Pengawas'})?`,
        confirmButtonText: 'Ya, Konfirmasi Baca',
        isDestructive: false,
      });
      if (!confirmed) return;
    }

    setAcknowledgingId(item.id);
    const optimisticAt = new Date().toISOString();

    // Optimistic UI update (append ke daftar reads; pertahankan pembaca pertama di kolom legacy)
    setHandovers((prev) =>
      prev.map((h) => {
        if (h.id !== item.id) return h;
        const existingReads = ShiftHandoverManager.getNormalizedReads(h);
        const alreadyInReads = existingReads.some((r) => r.worker_id === currentWorkerId);
        const updatedReads = alreadyInReads
          ? existingReads
          : [
              ...existingReads,
              {
                handover_id: h.id,
                worker_id: currentWorkerId,
                read_at: optimisticAt,
                worker_name: currentWorkerName || 'Anda',
                worker_role: currentWorkerRole,
                worker_division: currentWorkerDivision,
              },
            ];
        return {
          ...h,
          acknowledged_at: h.acknowledged_at || optimisticAt,
          acknowledged_by: h.acknowledged_by || currentWorkerId,
          acknowledged_by_name: h.acknowledged_by_name || currentWorkerName || 'Anda',
          reads: updatedReads,
        };
      })
    );

    try {
      await HandoverManager.acknowledgeHandover(item.id, currentWorkerId);
      onHandoverAcknowledged?.(item.id);
    } catch (err: any) {
      console.error('Failed to quick acknowledge handover:', err);
      fetchHandovers();
      await SwalService.error(
        'Gagal Konfirmasi Serah Terima',
        err?.message || 'Terjadi gangguan jaringan saat mengonfirmasi log serah terima. Silakan coba lagi.'
      );
    } finally {
      setAcknowledgingId(null);
    }
  };

  // Filter out 'Selesai' older than 24 hours unless showArchived is true (delegated to ShiftHandoverManager)
  const { visible: visibleHandovers, archivedCount } = useMemo(() => {
    return ShiftHandoverManager.partitionActiveAndArchived(handovers, showArchived);
  }, [handovers, showArchived]);

  const overdueCount = useMemo(() => {
    return handovers.filter((h) => ShiftHandoverManager.isOverdue(h)).length;
  }, [handovers]);

  const selectedAuditHandover = useMemo(
    () => (selectedAuditHandoverId ? handovers.find((h) => h.id === selectedAuditHandoverId) || null : null),
    [handovers, selectedAuditHandoverId]
  );

  // Handle Drag and Drop for Desktop
  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('handoverId', id);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent, newStatus: HandoverStatus) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('handoverId');
    if (!id) return;
    await updateStatus(id, newStatus);
  };

  // Direct Status Update (Mobile buttons + Drop fallback)
  const updateStatus = async (id: string, newStatus: HandoverStatus) => {
    const current = handovers.find((h) => h.id === id);
    if (current && !ShiftHandoverManager.canTransition(current.status, newStatus)) {
      console.warn(`[ShiftHandoverManager] Transisi ilegal dari ${current.status} ke ${newStatus}`);
      return;
    }

    setHandovers((prev) => prev.map((h) => (h.id === id ? { ...h, status: newStatus } : h)));

    try {
      await HandoverManager.updateHandoverStatus(id, newStatus);
    } catch (err) {
      console.error('Failed to update status', err);
      fetchHandovers(); // revert
    }
  };

  const getCategoryIcon = (category: HandoverCategory) => {
    switch (category) {
      case 'MHE & Peralatan':
        return <Settings2 className="w-3.5 h-3.5 text-blue-400" />;
      case 'Operasional & Target':
        return <SearchCheck className="w-3.5 h-3.5 text-amber-400" />;
      case 'Kebersihan & 5R':
      case 'Kebersihan & 5S':
        return <Sparkles className="w-3.5 h-3.5 text-emerald-400" />;
      case 'Administrasi & Dokumen':
        return <CheckSquare className="w-3.5 h-3.5 text-purple-400" />;
      case 'Infrastruktur Gudang':
        return <Trash2 className="w-3.5 h-3.5 text-rose-400" />;
      case 'K3 & Insiden':
        return <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />;
      default:
        return <HelpCircle className="w-3.5 h-3.5 text-zinc-400" />;
    }
  };

  const renderCard = (item: ShiftHandoverEntity) => {
    const isOverdue = ShiftHandoverManager.isOverdue(item);
    const elapsedMinutes = ShiftHandoverManager.getElapsedMinutes(item.created_at);
    const audit = ShiftHandoverManager.getReadAuditSummary(item, effectiveWorkers);
    const currentUserHasRead = ShiftHandoverManager.hasWorkerRead(item, currentWorkerId);

    const ScopeIcon =
      audit.targetScope === 'division'
        ? Building2
        : audit.targetScope === 'specific'
        ? UserCheck
        : Globe2;

    const firstReaderName = audit.readers[0]?.worker_name;
    const extraReaders = Math.max(0, audit.totalReadCount - 1);

    return (
      <div
        key={item.id}
        draggable
        onDragStart={(e) => handleDragStart(e, item.id)}
        className={`bg-zinc-900/90 rounded-2xl p-4 transition-all shadow-md hover:shadow-lg flex flex-col justify-between group cursor-grab active:cursor-grabbing border ${
          isOverdue
            ? 'border-rose-500/80 shadow-[0_0_15px_rgba(244,63,94,0.25)] ring-1 ring-rose-500/40'
            : 'border-zinc-800 hover:border-zinc-700'
        }`}
      >
        <div>
          {/* Header Card: Author & Timestamp */}
          <div className="flex justify-between items-start mb-2.5 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <img
                loading="lazy"
                decoding="async"
                src={item.author_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${item.author_id}`}
                alt="Author"
                className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-200 leading-tight truncate">{item.author_name || 'Staff'}</p>
                <p className="text-[10px] text-zinc-400">Shift {item.shift_type}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
              {isOverdue && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/50 animate-pulse"
                  title={`Serah terima belum dikonfirmasi siapa pun selama ${Math.floor(elapsedMinutes / 60)} jam ${elapsedMinutes % 60} menit`}
                >
                  <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                  <span>
                    OVERDUE {Math.floor(elapsedMinutes / 60)}j {elapsedMinutes % 60}m
                  </span>
                </span>
              )}
              <span className="text-[10px] font-medium text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded-full border border-zinc-700/50">
                {new Date(item.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
              </span>
            </div>
          </div>

          {/* Badges: Category, Condition & Target Scope */}
          <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-zinc-800 text-zinc-200 border border-zinc-700">
              {getCategoryIcon(item.handover_category)}
              {item.handover_category}
            </span>

            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                item.condition_status === 'Aman'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : item.condition_status === 'Perlu Perhatian'
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
              }`}
            >
              {item.condition_status}
            </span>

            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-500/10 text-indigo-300 border border-indigo-500/25"
              title={`Target penerima: ${audit.targetLabel}`}
            >
              <ScopeIcon className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[130px]">{audit.targetLabel}</span>
            </span>
          </div>

          {/* Notes Content */}
          <div className="bg-black/30 rounded-xl p-3 border border-zinc-800/80 mb-3">
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap break-words">
              {item.notes || 'Tidak ada catatan tambahan.'}
            </p>
          </div>
        </div>

        {/* Card Footer: Multi-Reader Audit Pill & Quick Move Buttons */}
        <div className="pt-2.5 border-t border-zinc-800/80 flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            {/* Multi-Reader Audit Trigger Button */}
            <button
              type="button"
              onClick={() => setSelectedAuditHandoverId(item.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition text-left max-w-full hover:brightness-110 active:scale-[0.98] ${
                audit.isFullyRead
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : audit.totalReadCount > 0
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                  : isOverdue
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/40 animate-pulse'
                  : 'bg-zinc-800/80 text-zinc-400 border-zinc-700/80 hover:text-zinc-200'
              }`}
              title="Klik untuk melihat detail siapa yang sudah & belum membaca (Audit Pembaca)"
            >
              {audit.totalReadCount > 0 ? (
                <>
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {audit.targetCount > 0
                      ? `Dibaca ${audit.targetReadCount}/${audit.targetCount}`
                      : `Dibaca ${audit.totalReadCount} orang`}
                    {firstReaderName
                      ? ` · ${firstReaderName}${extraReaders > 0 ? ` +${extraReaders}` : ''}`
                      : ''}
                  </span>
                </>
              ) : isOverdue ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    Belum Dibaca (0/{audit.targetCount || '?'})
                  </span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    Belum dibaca{audit.targetCount > 0 ? ` (0/${audit.targetCount})` : ''}
                  </span>
                </>
              )}
            </button>

            {/* Quick Acknowledge & Move Action Buttons */}
            <div className="flex items-center gap-1.5 self-end sm:self-auto flex-wrap justify-end">
              {canQuickAcknowledge(item) ? (
                <button
                  type="button"
                  onClick={() => handleQuickAcknowledge(item)}
                  disabled={acknowledgingId === item.id}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 transition active:scale-95 disabled:opacity-50 ${
                    isOverdue
                      ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-400/50 shadow-md shadow-rose-950/50'
                      : 'bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border-cyan-500/40'
                  }`}
                  title="Konfirmasi bahwa Anda telah membaca & memahami catatan serah terima ini"
                >
                  {acknowledgingId === item.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Check className="w-3 h-3" />
                  )}
                  <span>{acknowledgingId === item.id ? 'Menyimpan...' : 'Konfirmasi Baca'}</span>
                </button>
              ) : currentUserHasRead && item.author_id !== currentWorkerId ? (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Anda Sudah Baca</span>
                </span>
              ) : null}

              {item.status === 'Tertunda' && (
                <button
                  type="button"
                  onClick={() => updateStatus(item.id, 'Proses')}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 flex items-center gap-1 transition active:scale-95"
                  title="Mulai Kerjakan"
                >
                  <span>Proses</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}

              {item.status === 'Proses' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateStatus(item.id, 'Tertunda')}
                    className="px-2 py-1 rounded-lg text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-400 border border-zinc-700 flex items-center gap-0.5 transition active:scale-95"
                    title="Kembalikan ke Tertunda"
                  >
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStatus(item.id, 'Selesai')}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 transition active:scale-95"
                    title="Tandai Selesai"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Selesai</span>
                  </button>
                </div>
              )}

              {item.status === 'Selesai' && (
                <button
                  type="button"
                  onClick={() => updateStatus(item.id, 'Proses')}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-400 border border-zinc-700 flex items-center gap-1 transition active:scale-95"
                  title="Buka Kembali ke Proses"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Buka Lagi</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const getStatusItems = (status: HandoverStatus): ShiftHandoverEntity[] => {
    return visibleHandovers.filter((h: ShiftHandoverEntity) => h.status === status);
  };

  const columns: {
    title: string;
    shortTitle: string;
    status: HandoverStatus;
    icon: React.ReactNode;
    colorClass: string;
    badgeClass: string;
  }[] = [
    {
      title: 'Tertunda',
      shortTitle: 'Tertunda',
      status: 'Tertunda',
      icon: <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-400 shrink-0" />,
      colorClass: 'bg-rose-950/20 border-rose-900/30',
      badgeClass: 'bg-rose-500/20 text-rose-300 border border-rose-500/30',
    },
    {
      title: 'Sedang Diproses',
      shortTitle: 'Diproses',
      status: 'Proses',
      icon: <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />,
      colorClass: 'bg-amber-950/20 border-amber-900/30',
      badgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
    },
    {
      title: 'Selesai',
      shortTitle: 'Selesai',
      status: 'Selesai',
      icon: <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />,
      colorClass: 'bg-emerald-950/20 border-emerald-900/30',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30',
    },
  ];

  return (
    <div className="bg-zinc-950 rounded-3xl border border-zinc-800/80 p-3.5 sm:p-6 shadow-2xl flex flex-col space-y-3.5 sm:space-y-4">
      {/* Header Section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-zinc-800/60">
        <div className="flex items-start justify-between gap-2 w-full sm:w-auto">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-indigo-400 shrink-0" />
                <span>Papan Serah Terima Shift</span>
              </h2>
              <span className="bg-indigo-500/20 text-indigo-300 text-[10px] font-black px-2 py-0.5 rounded-full border border-indigo-500/30">
                Multi-Pembaca
              </span>
              {overdueCount > 0 && (
                <span
                  className="bg-rose-500/20 text-rose-300 text-[10px] font-black px-2 py-0.5 rounded-full border border-rose-500/40 flex items-center gap-1 animate-pulse"
                  title="Ada catatan serah terima yang belum dikonfirmasi lebih dari 90 menit"
                >
                  <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                  <span>{overdueCount} Overdue</span>
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Pantau catatan shift & klik indikator pembaca di kartu untuk audit siapa yang sudah/belum membaca.
            </p>
          </div>

          {/* Mobile Quick Action Controls (Right aligned next to Title) */}
          <div className="flex sm:hidden items-center gap-1.5 shrink-0 pt-0.5">
            {archivedCount > 0 && (
              <button
                onClick={() => setShowArchived(!showArchived)}
                className={`p-2 rounded-xl text-xs font-bold border transition ${
                  showArchived
                    ? 'bg-purple-600 text-white border-purple-500'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                }`}
                title={showArchived ? 'Semua Arsip' : `+${archivedCount} Selesai Lama`}
              >
                <Archive className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={fetchHandovers}
              disabled={loading}
              className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl hover:bg-zinc-800 transition text-zinc-400 hover:text-white"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Desktop Action Controls */}
        <div className="hidden sm:flex items-center gap-2">
          {archivedCount > 0 && (
            <button
              onClick={() => setShowArchived(!showArchived)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                showArchived
                  ? 'bg-purple-600 text-white border-purple-500'
                  : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
              }`}
              title="Tampilkan tugas selesai lama (>24 Jam)"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{showArchived ? 'Semua Arsip' : `+${archivedCount} Selesai Lama`}</span>
            </button>
          )}

          <button
            onClick={fetchHandovers}
            disabled={loading}
            className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl hover:bg-zinc-800 transition text-zinc-400 hover:text-white"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mobile Tab Switcher (Visible only on small screens < md) */}
      <div className="grid grid-cols-3 md:hidden bg-zinc-900/80 p-1 rounded-2xl border border-zinc-800 gap-1 w-full">
        {columns.map((col) => {
          const count = getStatusItems(col.status).length;
          const isActive = activeMobileTab === col.status;
          return (
            <button
              key={col.status}
              onClick={() => setActiveMobileTab(col.status)}
              className={`w-full min-w-0 py-2 px-1 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 sm:gap-1.5 ${
                isActive
                  ? 'bg-zinc-800 text-white shadow-sm border border-zinc-700'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              {col.icon}
              <span className="truncate text-[11px] sm:text-xs">{col.shortTitle}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-black shrink-0 ${
                  isActive ? 'bg-zinc-700 text-white' : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Kanban Content */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {columns.map((col) => {
          const items = getStatusItems(col.status);
          const isMobileVisible = activeMobileTab === col.status;

          return (
            <div
              key={col.status}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, col.status)}
              className={`${
                isMobileVisible ? 'flex' : 'hidden md:flex'
              } flex-col bg-zinc-900/40 rounded-2xl border border-zinc-800/60 overflow-hidden min-h-[380px] max-h-[580px]`}
            >
              {/* Column Header */}
              <div className={`p-3.5 border-b border-zinc-800 flex items-center justify-between ${col.colorClass}`}>
                <div className="flex items-center gap-2">
                  {col.icon}
                  <h3 className="font-bold text-xs sm:text-sm text-white tracking-wide">{col.title}</h3>
                </div>
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-black ${col.badgeClass}`}>
                  {items.length}
                </span>
              </div>

              {/* Cards Container with smooth scrolling */}
              <div className="p-3 flex-1 overflow-y-auto space-y-3 custom-scrollbar">
                {(() => {
                  const limit = columnLimits[col.status] ?? 10;
                  return (
                    <>
                      {items.slice(0, limit).map((item: ShiftHandoverEntity) => renderCard(item))}
                      {items.length > limit && (
                        <button
                          type="button"
                          onClick={() => setColumnLimits((prev) => ({ ...prev, [col.status]: limit + 10 }))}
                          className="w-full py-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-bold text-zinc-300 transition"
                        >
                          Muat +10 lainnya (sisa {items.length - limit})
                        </button>
                      )}
                    </>
                  );
                })()}

                {items.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-zinc-600 space-y-2 py-12 opacity-60">
                    <CheckCircle2 className="w-8 h-8 text-zinc-700" />
                    <p className="text-xs font-medium">Tidak ada tugas di kolom ini</p>
                    <p className="text-[10px] hidden md:block">
                      Tarik (Drag) kartu ke sini atau gunakan tombol aksi
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Auto-archive explanation footer */}
      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Tugas yang diselesaikan lebih dari 24 jam otomatis dirapikan ke arsip.</span>
        </span>
        <span>Klik badge pembaca untuk audit lengkap • Drag & drop aktif di PC</span>
      </div>

      {/* Modal Audit Pembaca */}
      {selectedAuditHandover && (
        <HandoverReadersModal
          handover={selectedAuditHandover}
          allWorkers={effectiveWorkers}
          canSendReminder={isManagementUser}
          onClose={() => setSelectedAuditHandoverId(null)}
        />
      )}
    </div>
  );
}
