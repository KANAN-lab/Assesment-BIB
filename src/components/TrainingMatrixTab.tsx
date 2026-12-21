import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  FileText,
  Download,
  Grid3X3,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { SopModule } from '../types/sop';
import {
  TrainingAssignmentRecord,
  TrainingAssignmentService,
} from '../domain/TrainingAssignmentService';
import { exportTrainingMatrixPdf } from '../lib/trainingReportPdf';
import { PaginationBar } from './ui/PaginationBar';
import type { SopEffectivenessRecord } from './TrainingPrePostHubTab';

interface TrainingMatrixTabProps {
  workers: WorkerProfile[];
  sopModules: SopModule[];
  sopProgressList: SopEffectivenessRecord[];
  assignments: TrainingAssignmentRecord[];
  currentUserName: string;
}

type CellKind = 'coaching' | 'overdue' | 'progress' | 'done' | 'none';

interface MatrixCell {
  kind: CellKind;
  label: string;
}

interface WorkerMatrixRow {
  worker: WorkerProfile;
  cells: MatrixCell[];
  completedCount: number;
  compliancePct: number;
}

export const TrainingMatrixTab: React.FC<TrainingMatrixTabProps> = ({
  workers,
  sopModules,
  sopProgressList,
  assignments,
  currentUserName,
}) => {
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  // 'auto' memilih 'mandatory' bila ada modul wajib, fallback ke 'all' bila modul wajib = 0
  const [moduleScope, setModuleScope] = useState<'auto' | 'mandatory' | 'all'>('auto');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  useEffect(() => {
    setPage(1);
  }, [divisionFilter, roleFilter, search, moduleScope]);

  const activeWorkers = useMemo(
    () =>
      workers
        .filter((w) => w.status !== 'resigned' && w.status !== 'inactive')
        .sort((a, b) => a.name.localeCompare(b.name)),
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
      if (w.role) set.add(w.role);
    });
    return Array.from(set).sort();
  }, [activeWorkers]);

  const mandatoryModules = useMemo(
    () => sopModules.filter((m) => m.isMandatory),
    [sopModules]
  );

  const effectiveScope: 'mandatory' | 'all' =
    moduleScope === 'auto'
      ? mandatoryModules.length > 0
        ? 'mandatory'
        : 'all'
      : moduleScope;

  const displayedModules = useMemo(() => {
    const base = effectiveScope === 'mandatory' ? mandatoryModules : sopModules;
    return [...base].sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  }, [effectiveScope, mandatoryModules, sopModules]);

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeWorkers.filter((w) => {
      if (divisionFilter !== 'all' && w.division !== divisionFilter) return false;
      if (roleFilter !== 'all' && w.role !== roleFilter) return false;
      if (q) {
        return (
          w.name.toLowerCase().includes(q) ||
          (w.employeeId || '').toLowerCase().includes(q) ||
          (w.division || '').toLowerCase().includes(q) ||
          (w.role || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeWorkers, divisionFilter, roleFilter, search]);

  // Index progress selesai per (workerId, sopId/sopCode)
  const progressMap = useMemo(() => {
    const map = new Map<string, SopEffectivenessRecord>();
    sopProgressList.forEach((p) => {
      if (!p.isCompleted) return;
      map.set(`${p.workerId}::${p.sopId}`, p);
      if (p.sopCode) map.set(`${p.workerId}::${p.sopCode.toUpperCase()}`, p);
    });
    return map;
  }, [sopProgressList]);

  // Index tugas aktif per (workerId, moduleId/moduleCode)
  const activeAssignmentMap = useMemo(() => {
    const map = new Map<string, TrainingAssignmentRecord[]>();
    const push = (key: string, rec: TrainingAssignmentRecord) => {
      const list = map.get(key) || [];
      list.push(rec);
      map.set(key, list);
    };
    assignments.forEach((a) => {
      if (a.isCompleted || a.status === 'cancelled') return;
      if (a.moduleId) push(`${a.workerId}::${a.moduleId}`, a);
      if (a.moduleCode) push(`${a.workerId}::${a.moduleCode.toUpperCase()}`, a);
    });
    return map;
  }, [assignments]);

  // Hitung matriks deterministik untuk seluruh pekerja terfilter
  const matrixRows = useMemo<WorkerMatrixRow[]>(() => {
    return filteredWorkers.map((w) => {
      let completedCount = 0;

      const cells: MatrixCell[] = displayedModules.map((mod) => {
        const codeKey = (mod.code || '').toUpperCase();
        const activeList = [
          ...(activeAssignmentMap.get(`${w.id}::${mod.id}`) || []),
          ...(codeKey ? activeAssignmentMap.get(`${w.id}::${codeKey}`) || [] : []),
        ];

        if (activeList.some((a) => a.status === 'needs_coaching')) {
          return { kind: 'coaching', label: 'Coaching' };
        }
        if (activeList.some((a) => TrainingAssignmentService.isOverdue(a))) {
          return { kind: 'overdue', label: 'Overdue' };
        }
        if (activeList.length > 0) {
          return { kind: 'progress', label: 'Proses' };
        }

        const prog =
          progressMap.get(`${w.id}::${mod.id}`) ||
          (codeKey ? progressMap.get(`${w.id}::${codeKey}`) : undefined);

        if (prog && prog.isCompleted) {
          completedCount += 1;
          const score = prog.postTestScore ?? prog.quizScore;
          return {
            kind: 'done',
            label: score !== undefined ? `✓ ${score}%` : '✓ Lulus',
          };
        }

        return { kind: 'none', label: '—' };
      });

      const compliancePct =
        displayedModules.length > 0
          ? Math.round((completedCount / displayedModules.length) * 100)
          : 0;

      return {
        worker: w,
        cells,
        completedCount,
        compliancePct,
      };
    });
  }, [filteredWorkers, displayedModules, activeAssignmentMap, progressMap]);

  // Rata-rata kepatuhan tim (keseluruhan & per modul)
  const summaryStats = useMemo(() => {
    const teamAvgCompliance =
      matrixRows.length > 0
        ? Math.round(
            matrixRows.reduce((sum, r) => sum + r.compliancePct, 0) / matrixRows.length
          )
        : 0;

    const perModulePct = displayedModules.map((_, idx) => {
      if (matrixRows.length === 0) return 0;
      const done = matrixRows.filter((r) => r.cells[idx]?.kind === 'done').length;
      return Math.round((done / matrixRows.length) * 100);
    });

    return { teamAvgCompliance, perModulePct };
  }, [matrixRows, displayedModules]);

  const paginatedRows = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(matrixRows.length / pageSize));
    const safePage = Math.min(page, totalPages);
    return matrixRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  }, [matrixRows, page, pageSize]);

  const handleExportPdf = () => {
    if (matrixRows.length === 0 || displayedModules.length === 0) return;
    exportTrainingMatrixPdf({
      divisionLabel: divisionFilter === 'all' ? 'Semua Divisi' : `Divisi ${divisionFilter}`,
      generatedBy: currentUserName,
      moduleHeaders: displayedModules.map((m) => ({ code: m.code, title: m.title })),
      rows: matrixRows.map((r) => ({
        workerName: r.worker.name,
        employeeId: r.worker.employeeId || '-',
        division: r.worker.division || '-',
        role: r.worker.role || '-',
        cells: r.cells.map((c) => c.label),
        compliancePct: r.compliancePct,
      })),
    });
  };

  const handleExportCsv = () => {
    if (matrixRows.length === 0 || displayedModules.length === 0) return;
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const headers = [
      'Nama Pekerja',
      'NIP',
      'Divisi',
      'Jabatan / Role',
      ...displayedModules.map((m) => `${m.code} (${m.title})`),
      'Kepatuhan (%)',
    ];
    const lines = matrixRows.map((r) =>
      [
        esc(r.worker.name),
        esc(r.worker.employeeId || '-'),
        esc(r.worker.division || '-'),
        esc(r.worker.role || '-'),
        ...r.cells.map((c) => esc(c.label)),
        r.compliancePct,
      ].join(',')
    );
    const summaryLine = [
      esc('RATA-RATA KEPATUHAN TIM'),
      esc(''),
      esc(''),
      esc(''),
      ...summaryStats.perModulePct.map((pct) => esc(`${pct}%`)),
      summaryStats.teamAvgCompliance,
    ].join(',');

    const csv = '\uFEFF' + [headers.map(esc).join(','), ...lines, summaryLine].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Matriks_Pelatihan_SOP_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCellBadge = (cell: MatrixCell) => {
    if (cell.kind === 'coaching') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40 whitespace-nowrap">
          <AlertTriangle className="w-3 h-3" /> {cell.label}
        </span>
      );
    }
    if (cell.kind === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-500/15 text-rose-300 border border-rose-500/35 whitespace-nowrap">
          {cell.label}
        </span>
      );
    }
    if (cell.kind === 'progress') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
          <Clock className="w-3 h-3" /> {cell.label}
        </span>
      );
    }
    if (cell.kind === 'done') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" /> {cell.label.replace(/^✓\s*/, '')}
        </span>
      );
    }
    return <span className="text-zinc-600 font-mono">—</span>;
  };

  return (
    <div className="space-y-4">
      {/* Filter & Export Bar */}
      <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari pekerja aktif (nama, NIP, divisi, role)..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              aria-label="Filter divisi matriks"
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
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
              aria-label="Filter role matriks"
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Role</option>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
              <button
                type="button"
                onClick={() => setModuleScope('mandatory')}
                disabled={mandatoryModules.length === 0}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-40 ${
                  effectiveScope === 'mandatory'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Modul Wajib Saja ({mandatoryModules.length})
              </button>
              <button
                type="button"
                onClick={() => setModuleScope('all')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  effectiveScope === 'all'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Semua Modul ({sopModules.length})
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
            <span>
              <strong className="text-zinc-100 font-mono">{matrixRows.length}</strong> pekerja aktif ×{' '}
              <strong className="text-zinc-100 font-mono">{displayedModules.length}</strong> modul
            </span>
            <span>
              Rata-rata Kepatuhan Tim:{' '}
              <strong
                className={`font-mono ${
                  summaryStats.teamAvgCompliance >= 80
                    ? 'text-emerald-400'
                    : summaryStats.teamAvgCompliance >= 50
                    ? 'text-amber-300'
                    : 'text-rose-400'
                }`}
              >
                {summaryStats.teamAvgCompliance}%
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={matrixRows.length === 0 || displayedModules.length === 0}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF Matriks</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={matrixRows.length === 0 || displayedModules.length === 0}
              className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 border border-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export CSV Matriks</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tabel Matriks */}
      <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
        {matrixRows.length === 0 || displayedModules.length === 0 ? (
          <div className="text-center py-14 px-4 text-xs text-zinc-500">
            <Grid3X3 className="w-8 h-8 text-zinc-700 mx-auto mb-2 opacity-60" />
            <p>
              {displayedModules.length === 0
                ? 'Belum ada modul SOP tersedia untuk ditampilkan dalam matriks.'
                : 'Tidak ada pekerja aktif yang sesuai dengan filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-900/70 text-[10px] uppercase font-bold text-zinc-400">
                  <th className="py-3 px-4 sticky left-0 z-10 bg-zinc-900 min-w-[200px] border-r border-zinc-800">
                    Pekerja Aktif
                  </th>
                  {displayedModules.map((mod) => (
                    <th
                      key={mod.id}
                      title={`${mod.code} — ${mod.title}`}
                      className="py-3 px-3 text-center min-w-[105px] max-w-[140px]"
                    >
                      <div className="font-mono text-cyan-400 font-black">{mod.code}</div>
                      <div className="text-[9px] font-medium text-zinc-400 line-clamp-1 normal-case mt-0.5">
                        {mod.title}
                      </div>
                    </th>
                  ))}
                  <th className="py-3 px-4 text-center min-w-[110px] border-l border-zinc-800 bg-zinc-900/90">
                    % Kepatuhan
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-800/60">
                {paginatedRows.map((row) => (
                  <tr key={row.worker.id} className="hover:bg-zinc-900/40 transition">
                    <td className="py-2.5 px-4 sticky left-0 z-10 bg-zinc-950 border-r border-zinc-800">
                      <div className="font-bold text-zinc-100 truncate max-w-[200px]">
                        {row.worker.name}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono truncate max-w-[200px]">
                        {row.worker.employeeId || '-'} · {row.worker.division || '-'} ·{' '}
                        {row.worker.role || '-'}
                      </div>
                    </td>
                    {row.cells.map((cell, idx) => (
                      <td key={`${row.worker.id}-${displayedModules[idx].id}`} className="py-2.5 px-2 text-center">
                        {renderCellBadge(cell)}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-center border-l border-zinc-800">
                      <div
                        className={`font-mono font-black text-xs ${
                          row.compliancePct >= 80
                            ? 'text-emerald-400'
                            : row.compliancePct >= 50
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {row.compliancePct}%
                      </div>
                      <div className="w-16 mx-auto h-1.5 bg-zinc-900 rounded-full overflow-hidden mt-1">
                        <div
                          className={`h-full rounded-full ${
                            row.compliancePct >= 80
                              ? 'bg-emerald-500'
                              : row.compliancePct >= 50
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                          }`}
                          style={{ width: `${row.compliancePct}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr className="border-t-2 border-zinc-700 bg-zinc-900/80 text-xs font-black">
                  <td className="py-3 px-4 sticky left-0 z-10 bg-zinc-900 border-r border-zinc-800 text-zinc-200">
                    Rata-rata Kepatuhan Tim ({matrixRows.length} org)
                  </td>
                  {summaryStats.perModulePct.map((pct, idx) => (
                    <td
                      key={`sum-${displayedModules[idx].id}`}
                      className="py-3 px-2 text-center font-mono text-[11px] text-zinc-300"
                    >
                      {pct}%
                    </td>
                  ))}
                  <td className="py-3 px-4 text-center border-l border-zinc-800 font-mono text-sm text-emerald-400">
                    {summaryStats.teamAvgCompliance}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <PaginationBar
          currentPage={page}
          totalItems={matrixRows.length}
          pageSize={pageSize}
          pageSizeOptions={[10, 20, 50, 100]}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="pekerja aktif"
        />
      </div>
    </div>
  );
};
