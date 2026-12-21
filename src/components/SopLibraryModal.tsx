// src/components/SopLibraryModal.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Search,
  BookOpen,
  Award,
  Clock,
  CheckCircle2,
  AlertCircle,
  Truck,
  Flame,
  Scale,
  Boxes,
  Sparkles,
  ShieldCheck,
  Play,
  Check,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { SopModule, SopCategory, WorkerSopProgress, SopCompletionMeta } from '../types/sop';
import {
  fetchAllSopModules,
  fetchWorkerSopProgress,
  completeSopModule,
  calculateSopCompliance,
} from '../lib/sopService';
import { SystemConfigService } from '../domain/SystemConfigService';
import {
  TrainingAssignmentService,
  TrainingAssignmentRecord,
} from '../domain/TrainingAssignmentService';
import { DisciplinaryService } from '../lib/disciplinaryService';
import { lazyWithRetry } from '../lib/lazyWithRetry';
const SopSlideshowModal = lazyWithRetry(() => import('./SopSlideshowModal').then(m => ({ default: m.SopSlideshowModal })));

interface SopLibraryModalProps {
  workerId: string;
  workerName: string;
  workerDivision?: string;
  workerRole?: string;
  onClose: () => void;
  onRewardEarned?: (points: number, message: string) => void;
  initialModuleCode?: string;
}

export const SopLibraryModal: React.FC<SopLibraryModalProps> = ({
  workerId,
  workerName: _workerName,
  workerDivision,
  workerRole,
  onClose,
  onRewardEarned,
  initialModuleCode,
}) => {
  const [modules, setModules] = useState<SopModule[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WorkerSopProgress>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [filterMandatoryOnly, setFilterMandatoryOnly] = useState(false);
  const [activeReadingModule, setActiveReadingModule] = useState<SopModule | null>(null);
  const [activeAssignments, setActiveAssignments] = useState<TrainingAssignmentRecord[]>([]);

  const findActiveAssignmentForModule = (mod: SopModule | null): TrainingAssignmentRecord | null => {
    if (!mod) return null;
    const modCodeUpper = mod.code.toUpperCase();
    return (
      activeAssignments.find(
        (a) =>
          !a.isCompleted &&
          a.status !== 'cancelled' &&
          (a.moduleCode.toUpperCase() === modCodeUpper || a.moduleId === mod.id)
      ) || null
    );
  };

  // Load SOP modules & worker progress
  const loadData = async () => {
    setLoading(true);
    try {
      const [filteredMods, prog] = await Promise.all([
        fetchAllSopModules(workerDivision, workerRole),
        fetchWorkerSopProgress(workerId),
      ]);

      // Load active training / re-training assignments
      const currentActive = TrainingAssignmentService.getActiveAssignmentsForWorker(workerId);
      setActiveAssignments(currentActive);
      const assignedCodes = currentActive.map((a) => a.moduleCode.toUpperCase());

      // Pastikan modul tugas re-training atau initialModuleCode tetap muncul meski target divisi/role berbeda
      const requiredCodes = new Set<string>(assignedCodes);
      if (initialModuleCode) {
        requiredCodes.add(initialModuleCode.toUpperCase());
      }

      let finalMods = filteredMods;
      if (requiredCodes.size > 0) {
        const presentCodes = new Set(filteredMods.map((m) => m.code.toUpperCase()));
        const hasMissing = Array.from(requiredCodes).some((code) => !presentCodes.has(code));
        if (hasMissing) {
          const allMods = await fetchAllSopModules();
          const presentIds = new Set(filteredMods.map((m) => m.id));
          const extraMods = allMods.filter(
            (m) =>
              requiredCodes.has(m.code.toUpperCase()) &&
              !presentCodes.has(m.code.toUpperCase()) &&
              !presentIds.has(m.id)
          );
          if (extraMods.length > 0) {
            finalMods = [...extraMods, ...filteredMods];
          }
        }
      }

      setModules(finalMods);
      setProgressMap(prog);

      // Auto-open requested module if initialModuleCode is passed
      if (initialModuleCode && finalMods.length > 0) {
        const found = finalMods.find(
          (m) => m.code.toUpperCase() === initialModuleCode.toUpperCase()
        );
        if (found) {
          setActiveReadingModule(found);
        }
      }
    } catch (err) {
      console.error('Gagal memuat katalog SOP:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const handleAssignmentsSync = () => {
      setActiveAssignments(TrainingAssignmentService.getActiveAssignmentsForWorker(workerId));
    };
    window.addEventListener('bib_training_assignments_updated', handleAssignmentsSync);

    loadData();

    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('bib_training_assignments_updated', handleAssignmentsSync);
    };
  }, [workerId, workerDivision, workerRole, initialModuleCode, onClose]);

  // Handle completion callback from slideshow reader
  const handleCompleteModule = async (
    sopId: string,
    timeSpentSeconds: number,
    quizScore: number,
    meta?: SopCompletionMeta
  ) => {
    try {
      const res = await completeSopModule(workerId, sopId, timeSpentSeconds, quizScore, meta);
      // Refresh progress
      const updatedProg = await fetchWorkerSopProgress(workerId);
      setProgressMap(updatedProg);

      // Mark training / re-training assignment as completed dengan meta skor LMS & notify supervisor
      const completedModuleCode = activeReadingModule?.code || sopId;
      TrainingAssignmentService.markAssignmentCompleted(
        workerId,
        completedModuleCode,
        _workerName,
        {
          completionMode: 'online_lms',
          preTestScore: meta?.preTestScore,
          postTestScore: meta?.postTestScore,
          postTestAttempts: meta?.postTestAttempts,
        }
      );

      // Catat kelulusan Post-Test LMS untuk SP K3 terkait TANPA mengubah status aktif / penalti SP
      DisciplinaryService.markLmsRetrainingPassed(
        workerId,
        activeReadingModule?.id || sopId,
        meta?.postTestScore ?? quizScore,
        completedModuleCode
      );

      // Refresh assigned list
      setActiveAssignments(TrainingAssignmentService.getActiveAssignmentsForWorker(workerId));

      if (res.pointsAdded > 0 && onRewardEarned) {
        onRewardEarned(res.pointsAdded, res.message);
      }
    } catch (e) {
      console.error('Gagal mencatat penyelesaian SOP:', e);
    }
  };

  // Filtered module list
  const filteredModules = useMemo(() => {
    return modules.filter((m) => {
      const matchesSearch =
        m.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.description.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory =
        selectedCategory === 'Semua' || m.category === selectedCategory;

      const matchesMandatory = !filterMandatoryOnly || m.isMandatory;

      return matchesSearch && matchesCategory && matchesMandatory;
    });
  }, [modules, searchQuery, selectedCategory, filterMandatoryOnly]);

  // Compliance metrics
  const compliance = useMemo(() => {
    return calculateSopCompliance(modules, progressMap);
  }, [modules, progressMap]);

  // Category Icon helper
  const getCategoryIcon = (category: SopCategory) => {
    switch (category) {
      case 'Operasional MHE':
        return <Truck className="w-4 h-4 text-amber-400" />;
      case 'K3 & Safety':
        return <Flame className="w-4 h-4 text-rose-400" />;
      case 'Inbound & Timbangan':
        return <Scale className="w-4 h-4 text-cyan-400" />;
      case 'Warehouse & Staging':
        return <Boxes className="w-4 h-4 text-emerald-400" />;
      case '5S & Continuous Improvement':
        return <Sparkles className="w-4 h-4 text-purple-400" />;
      case 'Outbound & Ekspedisi':
        return <ShieldCheck className="w-4 h-4 text-blue-400" />;
      default:
        return <BookOpen className="w-4 h-4 text-zinc-400" />;
    }
  };

  const CATEGORIES = [
    'Semua',
    'Operasional MHE',
    'Warehouse & Staging',
    'K3 & Safety',
    'Inbound & Timbangan',
    '5S & Continuous Improvement',
    'Outbound & Ekspedisi',
  ];

  return createPortal(
    <div className="fixed inset-0 z-[9998] overflow-y-auto bg-black/85 backdrop-blur-md p-3 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in">
      <div className="card-elevated w-full max-w-5xl max-h-[92vh] flex flex-col p-4 sm:p-6 relative border border-zinc-700/80 shadow-2xl overflow-y-auto custom-scrollbar">
        
        {/* ─── 1. TOP HEADER ─── */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Pustaka SOP Micro-Deck & K3 Academy
                <span className="text-[10px] bg-purple-950 text-purple-300 font-bold px-2 py-0.5 rounded border border-purple-800/60">
                  Interactive Decks
                </span>
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Pelajari standar operasional & kaidah K3 dalam slide mikro 3 menit dan klaim <strong>+{SystemConfigService.getConfig().sopCompletionDefaultPoints || 50} PTS</strong> per modul
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ─── 2. STATS OVERVIEW TILES ─── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-4">
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Total Modul</div>
            <div className="text-lg font-black text-white mt-0.5">{compliance.totalModules} Decks</div>
            <div className="text-[10px] text-zinc-400">Tersedia untuk peran Anda</div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Sudah Selesai</div>
            <div className="text-lg font-black text-emerald-400 mt-0.5">
              {compliance.completedCount} / {compliance.totalModules}
            </div>
            <div className="text-[10px] text-emerald-300">
              {Math.round((compliance.completedCount / Math.max(1, compliance.totalModules)) * 100)}% Terselesaikan
            </div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Kepatuhan Wajib</div>
            <div className="text-lg font-black text-purple-400 mt-0.5">
              {Math.round(compliance.mandatoryCompletedRatio * 100)}%
            </div>
            <div className="text-[10px] text-purple-300">Mandatory compliance</div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Total Poin Diraih</div>
            <div className="text-lg font-black text-amber-300 mt-0.5 flex items-center gap-1">
              <Award className="w-4 h-4 text-amber-400" />
              <span>+{compliance.totalPointsEarnedFromSop} PTS</span>
            </div>
            <div className="text-[10px] text-amber-400/80">Poin Prestasi · 30% Pilar Behavior</div>
          </div>
        </div>

        {/* ─── 3. SEARCH & CATEGORY FILTER ─── */}
        <div className="space-y-3 mb-4">
          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            {/* Search Input */}
            <div className="relative flex-1 w-full">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode SOP, judul, atau kata kunci instruksi..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            {/* Filter Wajib Checkbox */}
            <button
              onClick={() => setFilterMandatoryOnly(!filterMandatoryOnly)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shrink-0 ${
                filterMandatoryOnly
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>Hanya Wajib Baca ({modules.filter((m) => m.isMandatory).length})</span>
            </button>
          </div>

          {/* Category Pill Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${
                  selectedCategory === cat
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-900/40'
                    : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                }`}
              >
                <span>{cat}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ─── 4. MODULE CARD GRID ─── */}
        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
          {loading ? (
            <div className="text-center py-16 text-xs text-zinc-500">
              <span className="animate-spin inline-block mr-2">⏳</span> Memuat katalog modul SOP...
            </div>
          ) : filteredModules.length === 0 ? (
            <div className="text-center py-14 text-xs text-zinc-500 bg-zinc-950/40 rounded-xl border border-zinc-800">
              Tidak ada modul SOP yang cocok dengan filter pencarian Anda.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredModules.map((item) => {
                const prog = progressMap[item.id];
                const isCompleted = prog?.isCompleted;
                const activeAssign = findActiveAssignmentForModule(item);

                return (
                  <div
                    key={item.id}
                    className={`bg-zinc-900/80 border rounded-xl p-4 flex flex-col justify-between relative transition group ${
                      activeAssign
                        ? activeAssign.status === 'needs_coaching' || activeAssign.sourceType === 'disciplinary_sp'
                          ? 'border-red-500/60 hover:border-red-400'
                          : activeAssign.assignmentType === 'training'
                          ? 'border-sky-500/50 hover:border-sky-400'
                          : 'border-rose-500/50 hover:border-rose-400'
                        : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    {/* Top Badges */}
                    <div>
                      <div className="flex items-center justify-between mb-2 gap-1">
                        <div className="flex items-center gap-1.5">
                          {getCategoryIcon(item.category)}
                          <span className="font-mono text-[10px] font-bold text-zinc-400">
                            {item.code}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 flex-wrap justify-end">
                          {activeAssign && (
                            <span
                              className={`text-[9px] font-black px-1.5 py-0.5 rounded border uppercase flex items-center gap-0.5 ${
                                activeAssign.status === 'needs_coaching'
                                  ? 'bg-rose-950 text-rose-200 border-rose-600/80'
                                  : activeAssign.sourceType === 'disciplinary_sp'
                                  ? 'bg-red-950/90 text-red-300 border-red-700/80 animate-pulse'
                                  : activeAssign.assignmentType === 'training'
                                  ? 'bg-sky-950/90 text-sky-300 border-sky-700/80'
                                  : 'bg-rose-950/90 text-rose-300 border-rose-800/80 animate-pulse'
                              }`}
                              title={activeAssign.notes || 'Penugasan aktif — wajib selesaikan siklus ini'}
                            >
                              {activeAssign.status === 'needs_coaching' ? (
                                <><Lock className="w-2.5 h-2.5" /> Perlu Coaching</>
                              ) : activeAssign.sourceType === 'disciplinary_sp' ? (
                                <><AlertTriangle className="w-2.5 h-2.5" /> Wajib SP K3</>
                              ) : activeAssign.assignmentType === 'training' ? (
                                <><BookOpen className="w-2.5 h-2.5" /> Training Baru</>
                              ) : (
                                <><AlertTriangle className="w-2.5 h-2.5" /> Re-Training</>
                              )}
                            </span>
                          )}
                          {item.slides?.some((s) => s.slideType === 'document_reader' && s.documentConfig?.storagePath) && (
                            <span className="bg-blue-950/80 text-blue-300 text-[9px] font-black px-1.5 py-0.5 rounded border border-blue-700/60 uppercase flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" /> PDF
                            </span>
                          )}
                          {item.isMandatory && (
                            <span className="bg-amber-950/80 text-amber-300 text-[9px] font-black px-1.5 py-0.5 rounded border border-amber-800/60 uppercase">
                              Wajib
                            </span>
                          )}
                          {isCompleted && !activeAssign ? (
                            <span className="bg-emerald-950/80 text-emerald-300 text-[9px] font-black px-1.5 py-0.5 rounded border border-emerald-800/60 flex items-center gap-0.5">
                              <Check className="w-2.5 h-2.5" /> Selesai
                            </span>
                          ) : (
                            <span className="bg-zinc-800 text-zinc-400 text-[9px] font-bold px-1.5 py-0.5 rounded">
                              {item.slides.length} Slide
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Title & Description */}
                      <h4 className="font-bold text-white text-xs mb-1.5 leading-snug group-hover:text-purple-300 transition">
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed mb-3">
                        {item.description}
                      </p>
                    </div>

                    {/* Footer Info & Read Button */}
                    <div className="pt-2 border-t border-zinc-800/80">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-2.5">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-zinc-500" />
                          ~{item.estimatedMinutes} menit baca
                        </span>
                        {progressMap[item.id]?.postTestScore !== undefined ? (
                          <span className="font-bold text-emerald-400 font-mono text-[10px]">
                            {progressMap[item.id]?.preTestScore !== undefined
                              ? `Pre ${progressMap[item.id].preTestScore}% → Post ${progressMap[item.id].postTestScore}%`
                              : `Post ${progressMap[item.id].postTestScore}%`}
                          </span>
                        ) : (
                          <span className="font-bold text-amber-400 flex items-center gap-0.5">
                            <Award className="w-3 h-3" />
                            +{item.pointsReward} PTS
                          </span>
                        )}
                      </div>

                      <button
                        onClick={() => setActiveReadingModule(item)}
                        className={`w-full py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md ${
                          activeAssign
                            ? activeAssign.sourceType === 'disciplinary_sp' || activeAssign.status === 'needs_coaching'
                              ? 'bg-red-600 hover:bg-red-500 text-white shadow-red-950/40'
                              : activeAssign.assignmentType === 'training'
                              ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-950/40'
                              : 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-950/40'
                            : isCompleted
                            ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700'
                            : 'bg-purple-600 hover:bg-purple-500 text-white shadow-purple-900/30'
                        }`}
                      >
                        {activeAssign ? (
                          <>
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>
                              {activeAssign.status === 'needs_coaching'
                                ? 'Buka Materi (Perlu Coaching)'
                                : isCompleted
                                ? 'Mulai Siklus Re-Training'
                                : 'Kerjakan Tugas Modul'}
                            </span>
                          </>
                        ) : isCompleted ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Buka Ulang Deck</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>Buka & Pelajari Deck</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>

      {/* ─── 5. ACTIVE SLIDESHOW READER MODAL ─── */}
      {activeReadingModule && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-[9999] bg-black/70 flex items-center justify-center">
              <div className="w-7 h-7 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
            </div>
          }
        >
          <SopSlideshowModal
            module={activeReadingModule}
            isAlreadyCompleted={progressMap[activeReadingModule.id]?.isCompleted}
            activeAssignment={findActiveAssignmentForModule(activeReadingModule)}
            workerId={workerId}
            workerName={_workerName}
            onClose={() => setActiveReadingModule(null)}
            onComplete={handleCompleteModule}
          />
        </React.Suspense>
      )}
    </div>,
    document.body
  );
};
