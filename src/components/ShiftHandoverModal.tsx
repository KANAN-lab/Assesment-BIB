import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useIdempotentSubmit } from '../hooks/useIdempotentSubmit';
import {
  X,
  Save,
  AlertTriangle,
  Loader2,
  Package,
  SearchCheck,
  CheckSquare,
  Settings2,
  Trash2,
  ShieldAlert,
  Sparkles,
  HelpCircle,
  Building2,
  UserCheck,
  Globe2,
  Search,
  Check,
} from 'lucide-react';
import { HandoverManager } from '../lib/handoverService';
import {
  ShiftType,
  ConditionStatus,
  HandoverCategory,
  HandoverInput,
  HandoverTargetScope,
} from '../types/handover';
import { WorkerProfile } from '../types/assessment';
import { fetchAllWorkers } from '../lib/supabaseService';
import { RoleEntity } from '../domain/RoleEntity';
import { DivisionEntity } from '../domain/DivisionEntity';

let cachedHandoverWorkers: WorkerProfile[] = [];

interface ShiftHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWorkerId: string;
  currentWorkerDivision?: string;
  initialWorkers?: WorkerProfile[];
}

export function ShiftHandoverModal({
  isOpen,
  onClose,
  currentWorkerId,
  currentWorkerDivision,
  initialWorkers,
}: ShiftHandoverModalProps) {
  const [shiftType, setShiftType] = useState<ShiftType>('Pagi');
  const [handoverCategory, setHandoverCategory] = useState<HandoverCategory>('MHE & Peralatan');
  const [conditionStatus, setConditionStatus] = useState<ConditionStatus>('Aman');
  const [notes, setNotes] = useState('');
  const [targetScope, setTargetScope] = useState<HandoverTargetScope>(
    currentWorkerDivision ? 'division' : 'general'
  );
  const [targetDivision, setTargetDivision] = useState<string>(currentWorkerDivision || '');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);
  const [workerSearch, setWorkerSearch] = useState('');

  const notesRef = useRef<HTMLTextAreaElement>(null);
  const prevIsOpenRef = useRef(false);

  const filterEligibleWorkers = (list: WorkerProfile[]) =>
    list.filter(
      (w) =>
        w.id !== currentWorkerId &&
        !RoleEntity.isSystemAdmin(w) &&
        (!w.status || w.status === 'active')
    );

  const [workers, setWorkers] = useState<WorkerProfile[]>(() => {
    if (initialWorkers && initialWorkers.length > 0) {
      return filterEligibleWorkers(initialWorkers);
    }
    return filterEligibleWorkers(cachedHandoverWorkers);
  });

  const availableDivisions = useMemo(() => {
    const map = new Map<string, string>();
    DivisionEntity.createDefaultDivisions().forEach((d) => {
      map.set(d.code.toUpperCase(), d.code);
    });
    if (currentWorkerDivision && currentWorkerDivision.trim()) {
      map.set(currentWorkerDivision.trim().toUpperCase(), currentWorkerDivision.trim());
    }
    workers.forEach((w) => {
      if (w.division && w.division.trim()) {
        const key = w.division.trim().toUpperCase();
        if (!map.has(key)) map.set(key, w.division.trim());
      }
    });
    return Array.from(map.values());
  }, [workers, currentWorkerDivision]);

  const divisionStaffCount = useMemo(() => {
    if (!targetDivision) return 0;
    const norm = targetDivision.trim().toLowerCase();
    return workers.filter((w) => (w.division || '').trim().toLowerCase() === norm).length;
  }, [workers, targetDivision]);

  const filteredSpecificWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return workers
      .filter((w) => {
        if (!q) return true;
        return (
          (w.name || '').toLowerCase().includes(q) ||
          (w.role || '').toLowerCase().includes(q) ||
          (w.division || '').toLowerCase().includes(q) ||
          (w.employeeId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSelected = selectedWorkerIds.includes(a.id) ? 0 : 1;
        const bSelected = selectedWorkerIds.includes(b.id) ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        return (a.name || '').localeCompare(b.name || '', 'id');
      });
  }, [workers, workerSearch, selectedWorkerIds]);

  const { submit: idempSubmit, isSubmitting: loading, idempotencyError, clearIdempotencyError } =
    useIdempotentSubmit({
      workerId: currentWorkerId,
      formType: 'handover',
      getPayload: () => ({
        shiftType,
        handoverCategory,
        conditionStatus,
        notes: notes.trim(),
        targetScope,
        targetDivision: targetScope === 'division' ? targetDivision : null,
        targetWorkerIds: targetScope === 'specific' ? [...selectedWorkerIds].sort() : [],
      }),
    });
  const [error, setError] = useState<string | null>(null);

  // Inisialisasi modal HANYA 1x saat bertransisi dari false -> true
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      document.body.style.overflow = 'hidden';
      const timer = setTimeout(() => {
        notesRef.current?.focus();
      }, 50);

      if (initialWorkers && initialWorkers.length > 0) {
        const filtered = filterEligibleWorkers(initialWorkers);
        cachedHandoverWorkers = filtered;
        setWorkers(filtered);
      } else if (cachedHandoverWorkers.length > 0) {
        setWorkers(filterEligibleWorkers(cachedHandoverWorkers));
      } else {
        fetchAllWorkers()
          .then((data) => {
            const filtered = filterEligibleWorkers(data);
            cachedHandoverWorkers = filtered;
            setWorkers(filtered);
          })
          .catch((err) => {
            console.error('Error fetching workers:', err);
          });
      }

      // Reset form ke default hanya saat baru dibuka
      setShiftType('Pagi');
      setHandoverCategory('MHE & Peralatan');
      setConditionStatus('Aman');
      setNotes('');
      const defaultDiv = currentWorkerDivision?.trim() || 'WFG';
      setTargetScope(currentWorkerDivision?.trim() ? 'division' : 'general');
      setTargetDivision(defaultDiv);
      setSelectedWorkerIds([]);
      setWorkerSearch('');
      setError(null);

      prevIsOpenRef.current = true;
      return () => {
        clearTimeout(timer);
      };
    } else if (!isOpen && prevIsOpenRef.current) {
      document.body.style.overflow = 'unset';
      prevIsOpenRef.current = false;
    }
  }, [isOpen, currentWorkerId, currentWorkerDivision, initialWorkers]);

  // Listener tombol Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleWorkerSelection = (workerId: string) => {
    setSelectedWorkerIds((prev) =>
      prev.includes(workerId) ? prev.filter((id) => id !== workerId) : [...prev, workerId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) {
      setError('Catatan handover tidak boleh kosong.');
      return;
    }
    if (targetScope === 'division' && !targetDivision.trim()) {
      setError('Silakan pilih divisi target penerima.');
      return;
    }
    if (targetScope === 'specific' && selectedWorkerIds.length === 0) {
      setError('Pilih minimal 1 orang penerima pada mode Orang Spesifik.');
      return;
    }

    clearIdempotencyError();
    setError(null);

    await idempSubmit(async () => {
      const { IdempotencyEngine } = await import('../domain/IdempotencyEngine');
      const idemp = IdempotencyEngine.generateKey(currentWorkerId, 'handover', {
        shiftType,
        handoverCategory,
        conditionStatus,
        notes: notes.trim(),
        targetScope,
        targetDivision: targetScope === 'division' ? targetDivision.trim() : null,
        targetWorkerIds: targetScope === 'specific' ? [...selectedWorkerIds].sort() : [],
      });

      const input: HandoverInput = {
        shiftType,
        handoverCategory,
        conditionStatus,
        notes: notes.trim(),
        targetScope,
        targetDivision: targetScope === 'division' ? targetDivision.trim() : null,
        targetWorkerIds: targetScope === 'specific' ? selectedWorkerIds : [],
        nextSupervisorId: targetScope === 'specific' ? selectedWorkerIds[0] || null : null,
      };

      await HandoverManager.submitHandover(currentWorkerId, input, idemp);
      window.dispatchEvent(
        new CustomEvent('gappy_handover_submitted', { detail: { workerId: currentWorkerId } })
      );
      onClose();
    }).catch((err: any) => {
      setError(err.message || 'Gagal mengirim handover.');
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-xl sm:p-6 flex items-center justify-center animate-fade-in">
      <div
        className="bg-zinc-950 w-full sm:max-w-lg h-[100dvh] sm:h-auto sm:max-h-[90dvh] sm:rounded-3xl border-0 sm:border border-zinc-800 shadow-2xl flex flex-col overflow-hidden animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-indigo-500/10 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-indigo-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Log Serah Terima Shift</h2>
              <p className="text-[11px] text-zinc-400">Multi-pembaca & jejak audit otomatis</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-zinc-900 transition"
            aria-label="Tutup"
          >
            <X className="w-5 h-5 text-zinc-400" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto flex-1 custom-scrollbar">
          {idempotencyError && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{idempotencyError}</span>
            </div>
          )}
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
              {error}
            </div>
          )}

          <form id="handover-form" onSubmit={handleSubmit} className="space-y-4">
            {/* 3-Mode Target Penerima */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-400">Target Penerima (Untuk Audit Baca)</label>
              <div className="grid grid-cols-3 gap-1.5 bg-zinc-900/90 p-1 rounded-2xl border border-zinc-800">
                {(
                  [
                    { id: 'division', label: 'Per Divisi', icon: Building2 },
                    { id: 'specific', label: 'Orang Spesifik', icon: UserCheck },
                    { id: 'general', label: 'Semua Tim', icon: Globe2 },
                  ] as const
                ).map((mode) => {
                  const ModeIcon = mode.icon;
                  const active = targetScope === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        setTargetScope(mode.id);
                        setError(null);
                      }}
                      className={`py-2.5 px-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                      }`}
                    >
                      <ModeIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Detail Selector per Target Scope */}
              {targetScope === 'division' && (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {availableDivisions.map((divCode) => {
                      const active = targetDivision.toLowerCase() === divCode.toLowerCase();
                      return (
                        <button
                          key={divCode}
                          type="button"
                          onClick={() => setTargetDivision(divCode)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                            active
                              ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500'
                              : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                          }`}
                        >
                          {divCode}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    Wajib dibaca oleh <span className="text-indigo-300 font-bold">{divisionStaffCount} staf aktif</span> di divisi{' '}
                    <span className="text-zinc-200 font-bold">{targetDivision || '-'}</span> (termasuk Pengawas & Operator).
                  </p>
                </div>
              )}

              {targetScope === 'specific' && (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                  {selectedWorkerIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedWorkerIds.map((id) => {
                        const w = workers.find((item) => item.id === id);
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-500/40"
                          >
                            <span>{w?.name || id}</span>
                            <button
                              type="button"
                              onClick={() => toggleWorkerSelection(id)}
                              className="hover:text-white ml-0.5"
                              aria-label={`Hapus ${w?.name || id}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={workerSearch}
                      onChange={(e) => setWorkerSearch(e.target.value)}
                      placeholder="Cari nama, jabatan, atau divisi..."
                      className="w-full pl-9 pr-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="max-h-40 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                    {filteredSpecificWorkers.slice(0, 40).map((w) => {
                      const checked = selectedWorkerIds.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => toggleWorkerSelection(w.id)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 transition ${
                            checked
                              ? 'bg-indigo-600/20 border-indigo-500/50 text-white'
                              : 'bg-zinc-950/70 border-zinc-800/80 text-zinc-300 hover:bg-zinc-900'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{w.name}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {w.role} • {w.division}
                            </p>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                              checked
                                ? 'bg-indigo-500 border-indigo-400 text-white'
                                : 'bg-zinc-900 border-zinc-700'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      );
                    })}
                    {filteredSpecificWorkers.length === 0 && (
                      <p className="text-xs text-zinc-500 text-center py-3">Staf tidak ditemukan.</p>
                    )}
                  </div>
                </div>
              )}

              {targetScope === 'general' && (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3">
                  <p className="text-[11px] text-zinc-400">
                    Catatan umum lintas divisi: ditujukan ke seluruh{' '}
                    <span className="text-indigo-300 font-bold">{workers.length} staf operasional aktif</span>{' '}
                    (popup wajib baca berlaku 24 jam).
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-400">Tipe Shift</label>
              <div className="grid grid-cols-3 gap-2">
                {(['Pagi', 'Siang', 'Malam'] as ShiftType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setShiftType(type)}
                    className={`py-3 rounded-xl text-sm font-bold border transition ${
                      shiftType === type
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-400">Kategori Handover</label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    'MHE & Peralatan',
                    'Operasional & Target',
                    'Kebersihan & 5R',
                    'Administrasi & Dokumen',
                    'Infrastruktur Gudang',
                    'K3 & Insiden',
                    'Lainnya',
                  ] as HandoverCategory[]
                ).map((cat) => {
                  let Icon = Package;
                  if (cat === 'MHE & Peralatan') Icon = Settings2;
                  if (cat === 'Operasional & Target') Icon = SearchCheck;
                  if (cat === 'Kebersihan & 5R' || (cat as string) === 'Kebersihan & 5S') Icon = Sparkles;
                  if (cat === 'Administrasi & Dokumen') Icon = CheckSquare;
                  if (cat === 'Infrastruktur Gudang') Icon = Trash2;
                  if (cat === 'K3 & Insiden') Icon = ShieldAlert;
                  if (cat === 'Lainnya') Icon = HelpCircle;

                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setHandoverCategory(cat)}
                      className={`py-3 px-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-2 ${
                        handoverCategory === cat
                          ? 'bg-indigo-600 border-indigo-500 text-white'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-400">Skala Prioritas / Status Kondisi</label>
              <div className="grid grid-cols-3 gap-2">
                {(['Aman', 'Perlu Perhatian', 'Urgent'] as ConditionStatus[]).map((status) => {
                  const isActive = conditionStatus === status;
                  let colors = 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800';

                  if (isActive) {
                    if (status === 'Aman') colors = 'bg-emerald-600 border-emerald-500 text-white';
                    if (status === 'Perlu Perhatian') colors = 'bg-amber-600 border-amber-500 text-white';
                    if (status === 'Urgent') colors = 'bg-rose-600 border-rose-500 text-white';
                  }

                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setConditionStatus(status)}
                      className={`py-3 rounded-xl text-xs sm:text-sm font-bold border transition ${colors}`}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-400">Catatan Serah Terima / Tugas Tertunda</label>
              <textarea
                ref={notesRef}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tuliskan catatan penting, masalah peralatan, atau tugas yang belum selesai untuk shift selanjutnya..."
                className="w-full h-28 bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-white focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none resize-none"
                required
              />
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-950 shrink-0">
          <button
            type="submit"
            form="handover-form"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3.5 rounded-xl transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            {loading ? 'Mengirim...' : 'Kirim Log Serah Terima'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
