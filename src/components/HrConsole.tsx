import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  BookOpen,
  AlertOctagon,
  FileCheck,
  Search,
  GraduationCap,
  HelpCircle,
  Loader2,
  History
} from 'lucide-react';
import { WorkerProfile, IncidentReport, RewardItem } from '../types/assessment';
import { RoleEntity } from '../domain/RoleEntity';
import { WorkerEntity } from '../domain/WorkerEntity';
import { WorkerAvatar } from './WorkerAvatar';
import { SystemConfigService } from '../domain/SystemConfigService';
import { PaginationBar } from './ui/PaginationBar';
import { lazyWithRetry } from '../lib/lazyWithRetry';

// Lazy-loaded specialized panels (chunk-safe retry)
const SopManagementPanel = lazyWithRetry(() =>
  import('./SopManagementPanel').then((m) => ({ default: m.SopManagementPanel }))
);
const QuizManagementPanel = lazyWithRetry(() =>
  import('./QuizManagementPanel').then((m) => ({ default: m.QuizManagementPanel }))
);
const DisciplinaryPanel = lazyWithRetry(() =>
  import('./DisciplinaryPanel').then((m) => ({ default: m.DisciplinaryPanel }))
);
const ExecutiveReportPanel = lazyWithRetry(() =>
  import('./ExecutiveReportPanel').then((m) => ({ default: m.ExecutiveReportPanel }))
);
const CompetencyGapAnalysisModal = lazyWithRetry(() =>
  import('./CompetencyGapAnalysisModal').then((m) => ({ default: m.CompetencyGapAnalysisModal }))
);
const TrainingMonitoringPanel = lazyWithRetry(() =>
  import('./TrainingMonitoringPanel').then((m) => ({ default: m.TrainingMonitoringPanel }))
);
const AuditHistoryBatchPanel = lazyWithRetry(() =>
  import('./AuditHistoryBatchPanel').then((m) => ({ default: m.AuditHistoryBatchPanel }))
);

interface HrConsoleProps {
  workers: WorkerProfile[];
  incidents?: IncidentReport[];
  rewardCatalog?: RewardItem[];
  currentHrId?: string;
  currentUserName?: string;
  onOpenMatrixAudit?: (worker: WorkerProfile) => void;
}

type HrTab = 'competency' | 'audit-history' | 'retraining' | 'sop-curriculum' | 'quiz-bank' | 'disciplinary' | 'reports';

export const HrConsole: React.FC<HrConsoleProps> = ({
  workers = [],
  incidents,
  rewardCatalog,
  currentHrId,
  currentUserName = 'HR Specialist',
  onOpenMatrixAudit,
}) => {
  const [activeTab, setActiveTab] = useState<HrTab>('competency');
  const [search, setSearch] = useState('');
  const [selectedDivision, setSelectedDivision] = useState('all');
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(10);
  const [isGapModalOpen, setIsGapModalOpen] = useState(false);

  useEffect(() => {
    setTablePage(1);
  }, [search, selectedDivision]);

  const operationalWorkers = useMemo(() => {
    return workers.filter((w) => RoleEntity.isOperationalWorker(w.role) && w.division.toUpperCase() !== 'SYSTEM');
  }, [workers]);

  const filteredWorkers = useMemo(() => {
    return operationalWorkers.filter((w) => {
      const matchSearch =
        w.name.toLowerCase().includes(search.toLowerCase()) ||
        w.employeeId.toLowerCase().includes(search.toLowerCase()) ||
        w.role.toLowerCase().includes(search.toLowerCase());
      const matchDiv = selectedDivision === 'all' || w.division === selectedDivision;
      return matchSearch && matchDiv;
    });
  }, [operationalWorkers, search, selectedDivision]);

  const pagedWorkers = useMemo(() => {
    const safePage = Math.min(tablePage, Math.max(1, Math.ceil(filteredWorkers.length / tablePageSize)));
    return filteredWorkers.slice((safePage - 1) * tablePageSize, safePage * tablePageSize);
  }, [filteredWorkers, tablePage, tablePageSize]);

  const divisions = useMemo(() => {
    const set = new Set<string>();
    operationalWorkers.forEach((w) => {
      if (w.division) set.add(w.division);
    });
    return Array.from(set).sort();
  }, [operationalWorkers]);

  const avgBibScore = useMemo(() => {
    const audited = operationalWorkers.filter((w) => WorkerEntity.isOfficiallyAudited(w));
    if (!audited.length) return '0.0';
    const sum = audited.reduce((acc, w) => acc + (w.bibScores?.totalScore || 0), 0);
    return (sum / audited.length).toFixed(1);
  }, [operationalWorkers]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* HR Header Banner */}
      <div className="card-elevated p-5 sm:p-6 border border-purple-500/30 bg-gradient-to-br from-purple-950/30 via-zinc-950 to-zinc-900 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-purple-500/15 border border-purple-500/40 flex items-center justify-center text-purple-400 shrink-0 shadow-lg">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  Konsol Personalia, Kompetensi & Disiplin (HR & Training)
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  People Development
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Pengembangan Kurikulum SOP, Pemantauan Matriks Kompetensi BIB, dan Ketertiban Tata Tertib Kerja.
              </p>
            </div>
          </div>

          {/* Quick Vital Stats Strip */}
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5 w-full lg:w-auto shrink-0">
            <div className="bg-zinc-900/90 border border-zinc-800 p-2.5 sm:p-3 rounded-xl text-center min-w-0">
              <div className="text-[9px] text-zinc-500 font-bold uppercase leading-tight">Total Karyawan</div>
              <div className="text-sm sm:text-base font-black text-purple-400 mt-0.5">
                {operationalWorkers.length} <span className="text-[10px] font-normal text-zinc-500">Staf</span>
              </div>
            </div>
            <div className="bg-zinc-900/90 border border-zinc-800 p-2.5 sm:p-3 rounded-xl text-center min-w-0">
              <div className="text-[9px] text-zinc-500 font-bold uppercase leading-tight">Rata-rata BIB</div>
              <div className="text-sm sm:text-base font-black text-emerald-400 mt-0.5">
                {avgBibScore} <span className="text-[10px] font-normal text-zinc-500">/ 100</span>
              </div>
            </div>
            <div className="bg-zinc-900/90 border border-zinc-800 p-2.5 sm:p-3 rounded-xl text-center min-w-0">
              <div className="text-[9px] text-zinc-500 font-bold uppercase leading-tight">Divisi Terdata</div>
              <div className="text-sm sm:text-base font-black text-indigo-400 mt-0.5">
                {divisions.length} <span className="text-[10px] font-normal text-zinc-500">Divisi</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* HR Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-zinc-800 pb-3 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('competency')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'competency'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Evaluasi Matriks & Kompetensi BIB</span>
        </button>

        <button
          onClick={() => setActiveTab('audit-history')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'audit-history'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Riwayat &amp; Tren Bulanan</span>
        </button>

        <button
          onClick={() => setActiveTab('retraining')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'retraining'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Monitoring Re-Training</span>
        </button>

        <button
          onClick={() => setActiveTab('sop-curriculum')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'sop-curriculum'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Pustaka SOP & Kurikulum K3</span>
        </button>

        <button
          onClick={() => setActiveTab('quiz-bank')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'quiz-bank'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span>Bank Soal Kuis Harian</span>
        </button>

        <button
          onClick={() => setActiveTab('disciplinary')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'disciplinary'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <AlertOctagon className="w-3.5 h-3.5" />
          <span>Tata Tertib & Sanksi Disipliner</span>
        </button>

        <button
          onClick={() => setActiveTab('reports')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition shrink-0 ${
            activeTab === 'reports'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800'
          }`}
        >
          <FileCheck className="w-3.5 h-3.5" />
          <span>Laporan SDM & Matriks Eksekutif</span>
        </button>
      </div>

      {/* Tab Panels */}
      <React.Suspense
        fallback={
          <div className="flex items-center justify-center py-20 text-zinc-500 gap-3 text-sm">
            <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
            <span>Memuat modul HR & Training...</span>
          </div>
        }
      >
        {activeTab === 'competency' && (
          <div className="space-y-4">
            {/* Filter & Search Bar */}
            <div className="card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari nama karyawan, NIP, atau jabatan operasional..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={selectedDivision}
                  onChange={(e) => setSelectedDivision(e.target.value)}
                  className="flex-1 min-w-0 sm:flex-initial bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                >
                  <option value="all">Semua Divisi ({operationalWorkers.length})</option>
                  {divisions.map((d) => (
                    <option key={d} value={d}>
                      Divisi {d}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setIsGapModalOpen(true)}
                  className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-xs rounded-xl transition shrink-0"
                >
                  Analisis Gap Tim
                </button>
              </div>
            </div>

            {/* Workers Competency List (Mobile Cards + Desktop Table) */}
            <div className="card overflow-hidden">
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-zinc-800/70">
                {pagedWorkers.map((w) => (
                  <div key={w.id} className="p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <WorkerAvatar src={w.avatar} name={w.name} className="w-9 h-9 rounded-xl ring-1 ring-zinc-700 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold text-white text-xs leading-snug break-words">{w.name}</div>
                          <div className="text-[10px] text-zinc-500 font-mono truncate">NIP: {w.employeeId}</div>
                          <div className="text-[11px] text-zinc-300 mt-0.5 break-words">
                            {w.role} · <span className="text-zinc-400">Divisi {w.division}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[9px] text-zinc-500 font-bold uppercase">Total BIB</div>
                        <div className="text-lg font-black text-emerald-400 font-mono leading-tight">
                          {(w.bibScores?.totalScore || 0).toFixed(1)}
                        </div>
                        <span
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded-md inline-block mt-1"
                          style={SystemConfigService.getTierBadgeStyle(w.tier)}
                        >
                          {w.tier}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center bg-zinc-950/80 border border-zinc-800/70 rounded-xl p-2">
                      <div>
                        <div className="text-[9px] text-zinc-500 uppercase font-bold">Behavior</div>
                        <div className="text-xs font-mono font-bold text-zinc-200">{w.bibScores?.behavior || 0}</div>
                      </div>
                      <div className="border-x border-zinc-800/70">
                        <div className="text-[9px] text-zinc-500 uppercase font-bold">Integrity</div>
                        <div className="text-xs font-mono font-bold text-zinc-200">{w.bibScores?.integrity || 0}</div>
                      </div>
                      <div>
                        <div className="text-[9px] text-zinc-500 uppercase font-bold">Benchmark</div>
                        <div className="text-xs font-mono font-bold text-zinc-200">{w.bibScores?.benchmark || 0}</div>
                      </div>
                    </div>

                    {onOpenMatrixAudit && (
                      <button
                        type="button"
                        onClick={() => onOpenMatrixAudit(w)}
                        className="min-h-[40px] w-full sm:w-auto px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl font-bold text-xs transition shadow-sm flex items-center justify-center"
                        title="Audit Matriks Kompetensi"
                      >
                        Audit Matriks
                      </button>
                    )}
                  </div>
                ))}
                {filteredWorkers.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-zinc-500">
                    Tidak ditemukan karyawan yang sesuai dengan kriteria pencarian.
                  </div>
                )}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-900/80 border-b border-zinc-800 text-zinc-400 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="px-4 py-3">Karyawan</th>
                      <th className="px-4 py-3">Divisi & Peran</th>
                      <th className="px-4 py-3">Tier</th>
                      <th className="px-4 py-3 text-center">Behavior</th>
                      <th className="px-4 py-3 text-center">Integrity</th>
                      <th className="px-4 py-3 text-center">Benchmark</th>
                      <th className="px-4 py-3 text-center">Total BIB</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {pagedWorkers.map((w) => (
                      <tr key={w.id} className="hover:bg-zinc-900/40 transition">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <WorkerAvatar src={w.avatar} name={w.name} className="w-8 h-8 rounded-xl ring-1 ring-zinc-700" />
                            <div>
                              <div className="font-bold text-white text-xs">{w.name}</div>
                              <div className="text-[10px] text-zinc-500 font-mono">NIP: {w.employeeId}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-zinc-300">{w.role}</div>
                          <div className="text-[10px] text-zinc-500">Divisi {w.division}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md inline-block"
                            style={SystemConfigService.getTierBadgeStyle(w.tier)}
                          >
                            {w.tier}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-zinc-300">
                          {w.bibScores?.behavior || 0}
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-zinc-300">
                          {w.bibScores?.integrity || 0}
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-zinc-300">
                          {w.bibScores?.benchmark || 0}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="text-sm font-black text-emerald-400 font-mono">
                            {(w.bibScores?.totalScore || 0).toFixed(1)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {onOpenMatrixAudit && (
                              <button
                                onClick={() => onOpenMatrixAudit(w)}
                                className="px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-bold text-[10px] transition shadow-sm"
                                title="Audit Matriks Kompetensi"
                              >
                                Audit Matriks
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredWorkers.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                          Tidak ditemukan karyawan yang sesuai dengan kriteria pencarian.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                currentPage={tablePage}
                totalItems={filteredWorkers.length}
                pageSize={tablePageSize}
                onPageChange={setTablePage}
                onPageSizeChange={setTablePageSize}
                itemLabel="karyawan"
              />
            </div>
          </div>
        )}

        {activeTab === 'audit-history' && (
          <AuditHistoryBatchPanel
            workers={operationalWorkers}
            title="Rekap Penilaian Bulanan & Tren Kompetensi (HR)"
          />
        )}

        {activeTab === 'retraining' && (
          <TrainingMonitoringPanel
            workers={operationalWorkers}
            currentUserName={currentUserName}
          />
        )}

        {activeTab === 'sop-curriculum' && <SopManagementPanel />}

        {activeTab === 'quiz-bank' && <QuizManagementPanel />}

        {activeTab === 'disciplinary' && (
          <DisciplinaryPanel
            workers={operationalWorkers}
            isSupervisor={true}
            currentUserName={currentUserName}
          />
        )}

        {activeTab === 'reports' && (
          <ExecutiveReportPanel
            workers={operationalWorkers}
            incidents={incidents}
            rewardCatalog={rewardCatalog}
            currentUserName={currentUserName}
            currentUserRole="hr"
          />
        )}
      </React.Suspense>

      {/* Gap Analysis Modal */}
      {isGapModalOpen && (
        <React.Suspense fallback={<div className="fixed inset-0 z-[9998] bg-black/60 flex items-center justify-center"><Loader2 className="w-6 h-6 text-purple-400 animate-spin" /></div>}>
          <CompetencyGapAnalysisModal
            isOpen={isGapModalOpen}
            workers={operationalWorkers}
            onClose={() => setIsGapModalOpen(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
};
