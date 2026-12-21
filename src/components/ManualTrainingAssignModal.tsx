import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  GraduationCap,
  Search,
  BookOpen,
  Users,
  Calendar,
  CheckCircle2,
  AlertCircle,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { SopModule } from '../types/sop';
import { fetchAllSopModules } from '../lib/sopService';
import {
  TrainingAssignmentService,
  TrainingAssignmentType,
  TrainingSourceType,
} from '../domain/TrainingAssignmentService';

interface ManualTrainingAssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  workers: WorkerProfile[];
  currentUserName: string;
  onAssigned?: (result: {
    assignedCount: number;
    skippedCount: number;
    assignmentType: TrainingAssignmentType;
  }) => void;
}

const DEADLINE_PRESETS = [
  { days: 3, label: '3 Hari' },
  { days: 7, label: '7 Hari' },
  { days: 14, label: '14 Hari' },
  { days: 30, label: '30 Hari' },
];

function formatDateInputValue(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateInputToEndOfDayIso(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    const localEnd = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
    if (!Number.isNaN(localEnd.getTime())) {
      return localEnd.toISOString();
    }
  }
  const fallback = new Date();
  fallback.setDate(fallback.getDate() + 7);
  return fallback.toISOString();
}

export const ManualTrainingAssignModal: React.FC<ManualTrainingAssignModalProps> = ({
  isOpen,
  onClose,
  workers,
  currentUserName,
  onAssigned,
}) => {
  const [assignmentType, setAssignmentType] = useState<TrainingAssignmentType>('training');
  const [sourceType, setSourceType] = useState<TrainingSourceType>('manual');

  // SOP Modules state
  const [modules, setModules] = useState<SopModule[]>([]);
  const [loadingModules, setLoadingModules] = useState(false);
  const [moduleSearch, setModuleSearch] = useState('');
  const [selectedModuleIds, setSelectedModuleIds] = useState<string[]>([]);

  // Workers state
  const [workerSearch, setWorkerSearch] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);

  // Deadline & notes
  const [activePresetDays, setActivePresetDays] = useState<number | null>(7);
  const [deadlineDateInput, setDeadlineDateInput] = useState<string>(() => formatDateInputValue(7));
  const [notes, setNotes] = useState('');

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const todayInputMin = useMemo(() => formatDateInputValue(0), []);

  // Load SOP modules when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const load = async () => {
      setLoadingModules(true);
      setErrorMsg(null);
      try {
        const list = await fetchAllSopModules();
        if (!cancelled) {
          setModules((list || []).filter((m) => m && m.isActive !== false));
        }
      } catch {
        if (!cancelled) {
          setErrorMsg('Gagal memuat daftar modul SOP. Coba muat ulang.');
        }
      } finally {
        if (!cancelled) setLoadingModules(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Reset form when closing
  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      setIsSubmitting(false);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  // Active workers only (exclude resigned & inactive)
  const activeWorkers = useMemo(
    () => workers.filter((w) => w.status !== 'resigned' && w.status !== 'inactive'),
    [workers]
  );

  const divisions = useMemo(() => {
    const set = new Set<string>();
    activeWorkers.forEach((w) => {
      if (w.division) set.add(w.division);
    });
    return Array.from(set).sort();
  }, [activeWorkers]);

  const roles = useMemo(() => {
    const set = new Set<string>();
    activeWorkers.forEach((w) => {
      if (divisionFilter !== 'all' && w.division !== divisionFilter) return;
      if (w.role) set.add(w.role);
    });
    return Array.from(set).sort();
  }, [activeWorkers, divisionFilter]);

  // Reset role filter if selected role is no longer in division
  useEffect(() => {
    if (roleFilter !== 'all' && !roles.includes(roleFilter)) {
      setRoleFilter('all');
    }
  }, [roles, roleFilter]);

  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    if (!q) return modules;
    return modules.filter(
      (m) =>
        m.code.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q)
    );
  }, [modules, moduleSearch]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return activeWorkers.filter((w) => {
      if (divisionFilter !== 'all' && w.division !== divisionFilter) return false;
      if (roleFilter !== 'all' && w.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.employeeId || '').toLowerCase().includes(q) ||
        (w.id || '').toLowerCase().includes(q)
      );
    });
  }, [activeWorkers, divisionFilter, roleFilter, workerSearch]);

  const selectedModuleSet = useMemo(() => new Set(selectedModuleIds), [selectedModuleIds]);
  const selectedWorkerSet = useMemo(() => new Set(selectedWorkerIds), [selectedWorkerIds]);

  const toggleModule = (id: string) => {
    setSelectedModuleIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleWorker = (id: string) => {
    setSelectedWorkerIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllFilteredWorkers = () => {
    setSelectedWorkerIds((prev) => {
      const next = new Set(prev);
      filteredWorkers.forEach((w) => next.add(w.id));
      return Array.from(next);
    });
  };

  const handleClearWorkers = () => {
    setSelectedWorkerIds([]);
  };

  const handleSelectPresetDays = (days: number) => {
    setActivePresetDays(days);
    setDeadlineDateInput(formatDateInputValue(days));
  };

  const handleCustomDateChange = (val: string) => {
    setDeadlineDateInput(val);
    setActivePresetDays(null);
  };

  const handleResetAndClose = () => {
    setSelectedModuleIds([]);
    setSelectedWorkerIds([]);
    setModuleSearch('');
    setWorkerSearch('');
    setDivisionFilter('all');
    setRoleFilter('all');
    setNotes('');
    setActivePresetDays(7);
    setDeadlineDateInput(formatDateInputValue(7));
    setErrorMsg(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const chosenModules = modules.filter((m) => selectedModuleSet.has(m.id));
    const chosenWorkers = activeWorkers.filter((w) => selectedWorkerSet.has(w.id));

    if (chosenModules.length === 0) {
      setErrorMsg('Pilih minimal 1 modul SOP untuk ditugaskan.');
      return;
    }
    if (chosenWorkers.length === 0) {
      setErrorMsg('Pilih minimal 1 pekerja aktif sebagai target penugasan.');
      return;
    }
    if (!deadlineDateInput) {
      setErrorMsg('Tentukan tenggat waktu penyelesaian terlebih dahulu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await TrainingAssignmentService.createManualAssignments({
        assignmentType,
        sourceType,
        modules: chosenModules.map((m) => ({
          id: m.id,
          code: m.code,
          title: m.title,
          category: m.category,
        })),
        targetWorkers: chosenWorkers,
        deadlineAt: dateInputToEndOfDayIso(deadlineDateInput),
        assignedBy: currentUserName || 'HR & Trainer',
        notes: notes.trim() || undefined,
        maxAttempts: 3,
      });

      onAssigned?.({
        assignedCount: result.assignedCount,
        skippedCount: result.skippedCount,
        assignmentType,
      });
      handleResetAndClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyimpan penugasan training.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const totalPairs = selectedModuleIds.length * selectedWorkerIds.length;
  const deadlinePreview = deadlineDateInput
    ? new Date(`${deadlineDateInput}T12:00:00`).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-training-assign-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="w-full sm:max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[90dvh] bg-zinc-950 border-t sm:border border-zinc-800 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="manual-training-assign-title"
                className="text-sm sm:text-base font-black text-white tracking-tight truncate"
              >
                Tugaskan Training / Re-Training SOP
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                Pilih modul SOP/PDF, pekerja aktif secara presisi, dan tenggat waktu fleksibel.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal penugasan"
            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center justify-center transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Step 1: Jenis Penugasan & Sumber */}
            <section className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                <span>1. Jenis & Sumber Penugasan</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAssignmentType('training')}
                  className={`text-left p-3.5 rounded-xl border transition ${
                    assignmentType === 'training'
                      ? 'bg-cyan-500/10 border-cyan-500/50 text-white'
                      : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-cyan-300">Training</span>
                    {assignmentType === 'training' && (
                      <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1">
                    Onboarding karyawan baru, sosialisasi SOP baru, atau penyegaran berkala (Refresher).
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setAssignmentType('retraining')}
                  className={`text-left p-3.5 rounded-xl border transition ${
                    assignmentType === 'retraining'
                      ? 'bg-amber-500/10 border-amber-500/50 text-white'
                      : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-amber-300">Re-Training</span>
                    {assignmentType === 'retraining' && (
                      <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1">
                    Perbaikan kompetensi, tindakan korektif pasca-insiden, atau tindak lanjut deviasi SOP.
                  </p>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-zinc-500 font-semibold">Sumber:</span>
                {(
                  [
                    { id: 'manual', label: 'Manual (HR/SPV)' },
                    { id: 'onboarding', label: 'Onboarding' },
                    { id: 'refresher', label: 'Refresher Berkala' },
                  ] as Array<{ id: TrainingSourceType; label: string }>
                ).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setSourceType(src.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      sourceType === src.id
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Step 2 & 3 Grid on Desktop */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Step 2: Pilih Modul SOP */}
              <section className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
                    <span>2. Modul SOP ({selectedModuleIds.length} dipilih)</span>
                  </div>
                  {selectedModuleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedModuleIds([])}
                      className="text-[11px] font-bold text-zinc-400 hover:text-rose-300 transition"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={moduleSearch}
                    onChange={(e) => setModuleSearch(e.target.value)}
                    placeholder="Cari kode SOP, judul, atau kategori..."
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-zinc-800/70 border border-zinc-800 rounded-lg bg-zinc-950">
                  {loadingModules ? (
                    <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-zinc-500">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                      <span>Memuat modul SOP aktif...</span>
                    </div>
                  ) : filteredModules.length === 0 ? (
                    <div className="py-8 px-3 text-center text-xs text-zinc-500 space-y-2">
                      <p>Tidak ada modul SOP yang cocok.</p>
                      {modules.length === 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            setLoadingModules(true);
                            try {
                              const list = await fetchAllSopModules();
                              setModules((list || []).filter((m) => m && m.isActive !== false));
                            } finally {
                              setLoadingModules(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-200 text-[11px] font-bold"
                        >
                          <RefreshCw className="w-3 h-3" /> Muat Ulang
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredModules.map((mod) => {
                      const checked = selectedModuleSet.has(mod.id);
                      const isPdf = mod.presentationFormat === 'document_reader';
                      return (
                        <label
                          key={mod.id}
                          className={`flex items-start gap-2.5 p-2.5 cursor-pointer transition ${
                            checked ? 'bg-emerald-500/10' : 'hover:bg-zinc-900/70'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleModule(mod.id)}
                            className="mt-0.5 w-4 h-4 rounded accent-emerald-500 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-mono font-bold text-cyan-400">
                                {mod.code}
                              </span>
                              {isPdf && (
                                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                                  <FileText className="w-2.5 h-2.5" /> PDF
                                </span>
                              )}
                              <span className="text-[10px] text-zinc-500">{mod.category}</span>
                            </div>
                            <div className="text-xs font-semibold text-zinc-200 line-clamp-1 mt-0.5">
                              {mod.title}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Step 3: Pilih Target Pekerja */}
              <section className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    <span>3. Pekerja Aktif ({selectedWorkerIds.length} dipilih)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllFilteredWorkers}
                      disabled={filteredWorkers.length === 0}
                      className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 disabled:opacity-40 transition"
                    >
                      Pilih Semua Terfilter ({filteredWorkers.length})
                    </button>
                    {selectedWorkerIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearWorkers}
                        className="text-[11px] font-bold text-zinc-400 hover:text-rose-300 transition"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={divisionFilter}
                    onChange={(e) => setDivisionFilter(e.target.value)}
                    aria-label="Filter divisi pekerja"
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="all">Semua Divisi</option>
                    {divisions.map((d) => (
                      <option key={d} value={d}>
                        Divisi {d}
                      </option>
                    ))}
                  </select>

                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    aria-label="Filter role pekerja"
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="all">Semua Role</option>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={workerSearch}
                    onChange={(e) => setWorkerSearch(e.target.value)}
                    placeholder="Cari nama atau NIP pekerja..."
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-zinc-800/70 border border-zinc-800 rounded-lg bg-zinc-950">
                  {filteredWorkers.length === 0 ? (
                    <div className="py-8 px-3 text-center text-xs text-zinc-500">
                      Tidak ada pekerja aktif yang sesuai filter.
                    </div>
                  ) : (
                    filteredWorkers.map((w) => {
                      const checked = selectedWorkerSet.has(w.id);
                      return (
                        <label
                          key={w.id}
                          className={`flex items-center gap-2.5 p-2.5 cursor-pointer transition ${
                            checked ? 'bg-emerald-500/10' : 'hover:bg-zinc-900/70'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleWorker(w.id)}
                            className="w-4 h-4 rounded accent-emerald-500 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-white truncate">{w.name}</div>
                            <div className="text-[10px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-zinc-500">{w.employeeId || w.id}</span>
                              <span>·</span>
                              <span className="text-zinc-300 font-semibold">{w.division}</span>
                              <span>·</span>
                              <span className="truncate">{w.role}</span>
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </section>
            </div>

            {/* Step 4 & 5: Tenggat & Catatan */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-amber-400" />
                  <span>4. Tenggat Waktu Penyelesaian</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {DEADLINE_PRESETS.map((p) => (
                    <button
                      key={p.days}
                      type="button"
                      onClick={() => handleSelectPresetDays(p.days)}
                      className={`px-3 py-2 rounded-lg text-xs font-bold border transition ${
                        activePresetDays === p.days
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  <input
                    type="date"
                    min={todayInputMin}
                    value={deadlineDateInput}
                    onChange={(e) => handleCustomDateChange(e.target.value)}
                    aria-label="Tanggal tenggat kustom"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[11px] text-zinc-400">
                    Batas akhir: <strong className="text-zinc-200">{deadlinePreview}</strong>
                  </span>
                </div>
              </section>

              <section className="space-y-2">
                <label
                  htmlFor="manual-assign-notes"
                  className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 block"
                >
                  5. Catatan / Alasan Penugasan (Opsional)
                </label>
                <textarea
                  id="manual-assign-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Sosialisasi revisi SOP v2.2 sebelum audit eksternal ISO..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 resize-none"
                />
              </section>
            </div>
          </div>

          {/* Footer */}
          <div className="px-4 sm:px-6 py-3.5 border-t border-zinc-800 bg-zinc-900/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-zinc-400">
              Total penugasan:{' '}
              <strong className="text-white">
                {selectedModuleIds.length} modul × {selectedWorkerIds.length} pekerja = {totalPairs}
              </strong>
              <span className="block text-[10px] text-zinc-500">
                Pekerja yang sudah memiliki modul aktif serupa akan dilewati otomatis (anti-duplikat).
              </span>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700 transition"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting || totalPairs === 0}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black transition inline-flex items-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Tugaskan ({totalPairs})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
