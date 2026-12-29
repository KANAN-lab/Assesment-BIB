import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  Clock,
  Users,
  Download,
  BellRing,
  Search,
  Building2,
  UserCheck,
  Globe2,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import { ShiftHandoverEntity } from '../types/handover';
import { WorkerProfile } from '../types/assessment';
import { ShiftHandoverManager } from '../domain/ShiftHandoverManager';
import { RoleEntity } from '../domain/RoleEntity';
import { NotificationEngine } from '../domain/NotificationEngine';
import { SwalService } from '../domain/SwalService';
import { formatIndonesianDateTime } from '../lib/dateUtils';

interface HandoverReadersModalProps {
  handover: ShiftHandoverEntity;
  allWorkers: WorkerProfile[];
  canSendReminder?: boolean;
  onClose: () => void;
}

function formatResponseDelta(minutes: number): string {
  if (minutes < 1) return '< 1 mnt';
  if (minutes < 60) return `+${minutes} mnt`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `+${h}j ${m}m` : `+${h}j`;
}

export function HandoverReadersModal({
  handover,
  allWorkers,
  canSendReminder = false,
  onClose,
}: HandoverReadersModalProps) {
  const [activeTab, setActiveTab] = useState<'read' | 'unread'>('read');
  const [roleFilter, setRoleFilter] = useState<'all' | 'mgmt' | 'staff'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [reminding, setReminding] = useState(false);

  const summary = useMemo(
    () => ShiftHandoverManager.getReadAuditSummary(handover, allWorkers),
    [handover, allWorkers]
  );

  // Jika belum ada yang baca sama sekali tetapi ada daftar target belum baca, buka tab "Belum Membaca"
  useEffect(() => {
    if (summary.readers.length === 0 && summary.unreadWorkers.length > 0) {
      setActiveTab('unread');
    }
  }, [handover.id]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow || 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const filteredReaders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.readers.filter((r) => {
      if (roleFilter !== 'all') {
        const isMgmt = RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(r.worker_role));
        if (roleFilter === 'mgmt' && !isMgmt) return false;
        if (roleFilter === 'staff' && isMgmt) return false;
      }
      if (!q) return true;
      return (
        r.worker_name.toLowerCase().includes(q) ||
        r.worker_role.toLowerCase().includes(q) ||
        r.worker_division.toLowerCase().includes(q) ||
        (r.worker_employee_id || '').toLowerCase().includes(q)
      );
    });
  }, [summary.readers, roleFilter, searchQuery]);

  const filteredUnread = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.unreadWorkers.filter((w) => {
      if (roleFilter !== 'all') {
        const isMgmt = RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(w.role));
        if (roleFilter === 'mgmt' && !isMgmt) return false;
        if (roleFilter === 'staff' && isMgmt) return false;
      }
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.role || '').toLowerCase().includes(q) ||
        (w.division || '').toLowerCase().includes(q) ||
        (w.employeeId || '').toLowerCase().includes(q)
      );
    });
  }, [summary.unreadWorkers, roleFilter, searchQuery]);

  const handleSendReminders = async () => {
    if (summary.unreadWorkers.length === 0 || reminding) return;

    const confirmed = await SwalService.confirm({
      title: 'Kirim Pengingat Baca?',
      text: `Kirim notifikasi pengingat serah terima Shift ${handover.shift_type} (${handover.handover_category}) ke ${summary.unreadWorkers.length} staf yang belum membaca?`,
      confirmButtonText: 'Ya, Kirim Pengingat',
      isDestructive: false,
    });
    if (!confirmed) return;

    setReminding(true);
    try {
      summary.unreadWorkers.forEach((w) => {
        const sysRole = RoleEntity.resolveSystemRole(w.role);
        NotificationEngine.addNotification({
          recipientId: w.id,
          recipientRole: sysRole === 'worker' ? 'worker' : 'supervisor',
          title: '🔔 Pengingat Baca Serah Terima Shift',
          message: `Mohon segera baca & konfirmasi catatan serah terima Shift ${handover.shift_type} (${handover.handover_category}) dari ${handover.author_name || 'Rekan Shift'}.`,
          type: 'system',
          metadata: { handoverId: handover.id, reminderAt: new Date().toISOString() },
        });
      });

      await SwalService.success(
        'Pengingat Terkirim',
        `Notifikasi pengingat telah dikirim ke ${summary.unreadWorkers.length} staf yang belum membaca.`
      );
    } catch (err: any) {
      await SwalService.error('Gagal Mengirim Pengingat', err?.message || 'Terjadi kesalahan saat mengirim notifikasi.');
    } finally {
      setReminding(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Handover ID',
      'Shift',
      'Kategori',
      'Kondisi',
      'Target',
      'Dibuat (WIB)',
      'Status Baca',
      'NIK',
      'Nama',
      'Role',
      'Divisi',
      'Waktu Baca (WIB)',
      'Selisih Respons',
      'Keterangan',
    ];

    const createdWib = formatIndonesianDateTime(handover.created_at);
    const rows: string[][] = [];

    summary.readers.forEach((r) => {
      rows.push([
        handover.id,
        handover.shift_type,
        handover.handover_category,
        handover.condition_status,
        summary.targetLabel,
        createdWib,
        'Sudah Membaca',
        r.worker_employee_id || r.worker_id,
        r.worker_name,
        r.worker_role,
        r.worker_division,
        formatIndonesianDateTime(r.read_at),
        formatResponseDelta(r.elapsed_minutes_from_created),
        r.is_first_reader ? 'Pembaca Pertama' : r.is_in_target ? 'Target' : 'Di Luar Target / Supervisi',
      ]);
    });

    summary.unreadWorkers.forEach((w) => {
      rows.push([
        handover.id,
        handover.shift_type,
        handover.handover_category,
        handover.condition_status,
        summary.targetLabel,
        createdWib,
        'Belum Membaca',
        w.employeeId || w.id,
        w.name,
        w.role,
        w.division,
        '-',
        '-',
        'Target Wajib Baca',
      ]);
    });

    const escapeCsv = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csvContent =
      '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-pembaca-handover-${handover.shift_type.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ScopeIcon =
    summary.targetScope === 'division'
      ? Building2
      : summary.targetScope === 'specific'
      ? UserCheck
      : Globe2;

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md sm:p-6 flex items-center justify-center animate-fade-in">
      <div
        className="bg-zinc-950 w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[88dvh] sm:rounded-3xl border-0 sm:border border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-zinc-800 bg-zinc-900/60 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-indigo-400" />
              </div>
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                Audit Pembaca Serah Terima
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs text-zinc-400">
              <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-200 font-bold border border-zinc-700">
                Shift {handover.shift_type}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 font-medium border border-zinc-700">
                {handover.handover_category}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 font-bold border border-indigo-500/30">
                <ScopeIcon className="w-3 h-3" />
                {summary.targetLabel}
              </span>
              <span className="text-zinc-500">• Dibuat {formatIndonesianDateTime(handover.created_at)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-white transition shrink-0"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Progress & Actions */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 bg-zinc-950 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-zinc-200">
                {summary.targetCount > 0
                  ? `${summary.targetReadCount} dari ${summary.targetCount} target sudah membaca`
                  : `${summary.totalReadCount} orang telah membaca`}
              </span>
              {summary.totalReadCount > summary.targetReadCount && summary.targetCount > 0 && (
                <span className="text-[11px] text-zinc-400">
                  (+{summary.totalReadCount - summary.targetReadCount} luar target)
                </span>
              )}
            </div>
            <span
              className={`font-black px-2 py-0.5 rounded-full text-[11px] border ${
                summary.isFullyRead
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : summary.targetReadCount > 0
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}
            >
              {summary.completionPercent}%
            </span>
          </div>

          <div className="w-full h-2 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
            <div
              className={`h-full transition-all duration-300 ${
                summary.isFullyRead
                  ? 'bg-emerald-500'
                  : summary.targetReadCount > 0
                  ? 'bg-amber-500'
                  : 'bg-rose-500/70'
              }`}
              style={{ width: `${summary.completionPercent}%` }}
            />
          </div>

          {/* Tabs + Search + Role Filter */}
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <div className="grid grid-cols-2 bg-zinc-900 p-1 rounded-xl border border-zinc-800 sm:w-72 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('read')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  activeTab === 'read'
                    ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Sudah ({summary.readers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('unread')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  activeTab === 'unread'
                    ? 'bg-rose-600/25 text-rose-300 border border-rose-500/40'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Belum ({summary.unreadWorkers.length})</span>
              </button>
            </div>

            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIK, role, atau divisi..."
                className="w-full pl-9 pr-3 py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'mgmt', label: 'Pengawas/Manajemen' },
                  { id: 'staff', label: 'Staf Lapangan' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoleFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                    roleFilter === f.id
                      ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {canSendReminder && summary.unreadWorkers.length > 0 && (
                <button
                  type="button"
                  onClick={handleSendReminders}
                  disabled={reminding}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>{reminding ? 'Mengirim...' : `Ingatkan (${summary.unreadWorkers.length})`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>CSV Audit</span>
              </button>
            </div>
          </div>
        </div>

        {/* List Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5 custom-scrollbar">
          {activeTab === 'read' ? (
            filteredReaders.length === 0 ? (
              <div className="py-12 text-center text-zinc-500 space-y-2">
                <Clock className="w-8 h-8 mx-auto text-zinc-700" />
                <p className="text-sm font-bold text-zinc-400">
                  {summary.readers.length === 0
                    ? 'Belum ada staf yang mengonfirmasi pembacaan.'
                    : 'Tidak ada pembaca yang cocok dengan filter.'}
                </p>
              </div>
            ) : (
              filteredReaders.map((r) => {
                const isLate = r.elapsed_minutes_from_created >= ShiftHandoverManager.OVERDUE_MINUTES_THRESHOLD;
                return (
                  <div
                    key={`${r.worker_id}-${r.read_at}`}
                    className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        loading="lazy"
                        decoding="async"
                        src={r.worker_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${r.worker_id}`}
                        alt={r.worker_name}
                        className="w-9 h-9 rounded-full bg-zinc-800 border border-zinc-700 object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-zinc-100 truncate">{r.worker_name}</p>
                          {r.is_first_reader && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Pertama
                            </span>
                          )}
                          {!r.is_in_target && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              Luar Target
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 truncate">
                          {r.worker_role} • {r.worker_division}
                          {r.worker_employee_id ? ` • ${r.worker_employee_id}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold text-emerald-400">{formatIndonesianDateTime(r.read_at)}</p>
                      <span
                        className={`inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isLate
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                        }`}
                      >
                        {isLate && <AlertTriangle className="w-2.5 h-2.5" />}
                        {formatResponseDelta(r.elapsed_minutes_from_created)}
                      </span>
                    </div>
                  </div>
                );
              })
            )
          ) : filteredUnread.length === 0 ? (
            <div className="py-12 text-center text-zinc-500 space-y-2">
              <ShieldCheck className="w-9 h-9 mx-auto text-emerald-500/70" />
              <p className="text-sm font-bold text-emerald-400">
                {summary.unreadWorkers.length === 0
                  ? 'Semua staf target sudah membaca & mengonfirmasi!'
                  : 'Tidak ada staf belum membaca yang cocok dengan filter.'}
              </p>
            </div>
          ) : (
            filteredUnread.map((w) => {
              const isMgmt = RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(w.role));
              return (
                <div
                  key={w.id}
                  className="p-3 rounded-2xl bg-zinc-900/50 border border-zinc-800/90 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      loading="lazy"
                      decoding="async"
                      src={w.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${w.id}`}
                      alt={w.name}
                      className="w-9 h-9 rounded-full bg-zinc-800 border border-zinc-700 object-cover shrink-0 opacity-85"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold text-zinc-200 truncate">{w.name}</p>
                        {isMgmt && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            Pengawas
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 truncate">
                        {w.role} • {w.division}
                        {w.employeeId ? ` • ${w.employeeId}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-500/10 text-rose-300 border border-rose-500/25 shrink-0">
                    Belum Baca
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-900/40 flex items-center justify-between gap-2 shrink-0">
          <p className="text-[11px] text-zinc-400">
            Pembuat catatan ({handover.author_name || 'Staf'}) otomatis dikecualikan dari daftar target.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white transition"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
