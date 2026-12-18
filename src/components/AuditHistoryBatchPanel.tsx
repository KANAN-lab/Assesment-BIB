import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  History,
  Loader2,
  Search,
  TrendingUp,
  TrendingDown,
  Minus,
  Users,
  FileCheck,
  RefreshCw,
  AlertCircle,
  TableProperties,
  List,
  Activity,
} from 'lucide-react';
import type { WorkerProfile, CompetencyAuditSession } from '../types/assessment';
import { RoleEntity } from '../domain/RoleEntity';
import {
  AUDIT_SESSIONS_UPDATED_EVENT,
  fetchBatchAuditSessions,
  generateMonthRange,
  formatPeriodMonthLabel,
  buildMonthlyBatchMatrix,
  exportMonthlyBatchCSV,
  isBackdatedSession,
  type MonthlyBatchRow,
} from '../lib/auditSessionService';
import { fetchAuditHistory, type AuditHistoryEntry } from '../lib/supabaseService';
import { getTodayWibDateString } from '../lib/dateUtils';
import { PaginationBar } from './ui/PaginationBar';
import { CustomDataTable, type DataTableColumn } from './CustomDataTable';
import { WorkerAvatar } from './WorkerAvatar';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const AuditReportCardModal = lazyWithRetry(() =>
  import('./AuditReportCardModal').then((m) => ({ default: m.AuditReportCardModal }))
);

interface AuditHistoryBatchPanelProps {
  workers: WorkerProfile[];
  title?: string;
}

type ViewMode = 'monthly-batch' | 'session-log' | 'activity-log';

function getCellColorClass(score: number): string {
  if (score >= 90) return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25';
  if (score >= 80) return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/25';
  if (score >= 70) return 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25';
  return 'bg-rose-500/15 text-rose-300 border-rose-500/35 hover:bg-rose-500/25';
}

export const AuditHistoryBatchPanel: React.FC<AuditHistoryBatchPanelProps> = ({
  workers,
  title = 'Riwayat Penilaian & Rekap Bulanan Manpower',
}) => {
  const currentYear = Number(getTodayWibDateString().slice(0, 4)) || new Date().getFullYear();

  const [viewMode, setViewMode] = useState<ViewMode>('monthly-batch');
  const [rangeMode, setRangeMode] = useState<'last6' | 'year'>('last6');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  const [search, setSearch] = useState('');
  const [selectedDivision, setSelectedDivision] = useState<string>('all');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [onlyAudited, setOnlyAudited] = useState<boolean>(false);

  const [batchPage, setBatchPage] = useState<number>(1);
  const [batchPageSize, setBatchPageSize] = useState<number>(15);

  const [sessions, setSessions] = useState<CompetencyAuditSession[]>([]);
  const [tableMissing, setTableMissing] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  // Legacy score_history (aktivitas harian & poin) — dipisahkan rapi di sub-tab ke-3
  const [legacyHistory, setLegacyHistory] = useState<AuditHistoryEntry[]>([]);
  const [legacyLoading, setLegacyLoading] = useState<boolean>(false);
  const [legacyLoaded, setLegacyLoaded] = useState<boolean>(false);

  // Selected Report Card Modal state
  const [selectedCard, setSelectedCard] = useState<{
    session: CompetencyAuditSession;
    siblings?: CompetencyAuditSession[];
    previous?: CompetencyAuditSession | null;
  } | null>(null);

  const operationalWorkers = useMemo(
    () =>
      workers.filter(
        (w) => RoleEntity.isOperationalWorker(w.role) && w.division.toUpperCase() !== 'SYSTEM'
      ),
    [workers]
  );

  const months = useMemo(
    () => generateMonthRange(rangeMode, selectedYear),
    [rangeMode, selectedYear]
  );

  const loadSessions = async () => {
    setLoading(true);
    try {
      const res = await fetchBatchAuditSessions({
        startMonth: months[0],
        endMonth: months[months.length - 1],
      });
      setSessions(res.sessions);
      setTableMissing(res.tableMissing);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, [rangeMode, selectedYear]);

  useEffect(() => {
    const handleSessionsUpdated = () => {
      loadSessions();
    };
    window.addEventListener(AUDIT_SESSIONS_UPDATED_EVENT, handleSessionsUpdated);
    return () => window.removeEventListener(AUDIT_SESSIONS_UPDATED_EVENT, handleSessionsUpdated);
  }, [rangeMode, selectedYear]);

  // Lazy load legacy score_history hanya saat tab Aktivitas Harian diklik
  useEffect(() => {
    if (viewMode === 'activity-log' && !legacyLoaded && operationalWorkers.length > 0) {
      setLegacyLoading(true);
      const ids = operationalWorkers.map((w) => w.id);
      fetchAuditHistory(ids)
        .then((entries) => {
          const nameMap = new Map(operationalWorkers.map((w) => [w.id, w.name]));
          setLegacyHistory(entries.map((e) => ({ ...e, workerName: nameMap.get(e.workerId) ?? e.workerId })));
          setLegacyLoaded(true);
        })
        .catch(() => {})
        .finally(() => setLegacyLoading(false));
    }
  }, [viewMode, legacyLoaded, operationalWorkers]);

  const divisions = useMemo(() => {
    const s = new Set<string>();
    operationalWorkers.forEach((w) => {
      if (w.division) s.add(w.division);
    });
    return Array.from(s).sort();
  }, [operationalWorkers]);

  const roles = useMemo(() => {
    const s = new Set<string>();
    operationalWorkers.forEach((w) => {
      if (w.role) s.add(w.role);
    });
    return Array.from(s).sort();
  }, [operationalWorkers]);

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return operationalWorkers.filter((w) => {
      const matchDiv = selectedDivision === 'all' || w.division === selectedDivision;
      const matchRole = selectedRole === 'all' || w.role === selectedRole;
      const matchSearch =
        !q ||
        w.name.toLowerCase().includes(q) ||
        (w.employeeId || '').toLowerCase().includes(q) ||
        w.role.toLowerCase().includes(q) ||
        w.division.toLowerCase().includes(q);
      return matchDiv && matchRole && matchSearch;
    });
  }, [operationalWorkers, search, selectedDivision, selectedRole]);

  useEffect(() => {
    setBatchPage(1);
  }, [search, selectedDivision, selectedRole, onlyAudited, rangeMode, selectedYear]);

  const allBatchRows = useMemo<MonthlyBatchRow[]>(() => {
    const rows = buildMonthlyBatchMatrix(filteredWorkers, sessions, months);
    const finalRows = onlyAudited ? rows.filter((r) => r.totalSessionsInPeriod > 0) : rows;
    return finalRows.sort((a, b) => (b.latestScore ?? -1) - (a.latestScore ?? -1));
  }, [filteredWorkers, sessions, months, onlyAudited]);

  // KPI Summary untuk periode aktif
  const kpi = useMemo(() => {
    const auditedRows = allBatchRows.filter((r) => r.latestScore !== null);
    const avgLatest = auditedRows.length
      ? (auditedRows.reduce((s, r) => s + (r.latestScore ?? 0), 0) / auditedRows.length).toFixed(1)
      : '0.0';
    const improving = auditedRows.filter((r) => (r.deltaFromPreviousMonth ?? 0) > 0).length;
    const declining = auditedRows.filter((r) => (r.deltaFromPreviousMonth ?? 0) < 0).length;
    const totalSessions = allBatchRows.reduce((s, r) => s + r.totalSessionsInPeriod, 0);
    return {
      auditedWorkersCount: auditedRows.length,
      totalWorkers: allBatchRows.length,
      avgLatest,
      improving,
      declining,
      totalSessions,
    };
  }, [allBatchRows]);

  // Helper buka Kartu Rapor dengan konteks sesi sebelumnya
  const openReportCardForMonthCell = (row: MonthlyBatchRow, monthKey: string) => {
    const cell = row.months[monthKey];
    if (!cell) return;

    // Cari sesi terakhir di bulan sebelumnya (untuk menghitung delta pada kartu)
    const monthIdx = months.indexOf(monthKey);
    let prevSession: CompetencyAuditSession | null = null;
    for (let i = monthIdx - 1; i >= 0; i--) {
      const prevCell = row.months[months[i]];
      if (prevCell) {
        prevSession = prevCell.latestSession;
        break;
      }
    }

    setSelectedCard({
      session: cell.latestSession,
      siblings: cell.allSessions,
      previous: prevSession,
    });
  };

  const openReportCardForSession = (target: CompetencyAuditSession) => {
    const workerSessions = sessions
      .filter((s) => s.workerId === target.workerId)
      .sort((a, b) => new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime());
    const idx = workerSessions.findIndex((s) => s.id === target.id);
    const previous = idx >= 0 && idx < workerSessions.length - 1 ? workerSessions[idx + 1] : null;
    setSelectedCard({ session: target, previous });
  };

  // Filtered sessions untuk tab Log Sesi Audit (Per Tanggal)
  const filteredSessions = useMemo(() => {
    const allowedWorkerIds = new Set(filteredWorkers.map((w) => w.id));
    return sessions.filter((s) => allowedWorkerIds.has(s.workerId));
  }, [sessions, filteredWorkers]);

  const sessionColumns = useMemo<DataTableColumn<CompetencyAuditSession>[]>(
    () => [
      {
        key: 'auditedAt',
        header: 'Tanggal Audit',
        sortable: true,
        render: (s) => (
          <div className="whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-white">
                {new Date(s.auditedAt).toLocaleDateString('id-ID', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'Asia/Jakarta',
                })}
              </span>
              {isBackdatedSession(s) && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-500/15 text-amber-300 border border-amber-500/35">
                  Backdate
                </span>
              )}
            </div>
            <div className="text-[10px] text-zinc-500 font-mono">
              {new Date(s.auditedAt).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Jakarta',
              })}{' '}
              WIB
            </div>
          </div>
        ),
      },
      {
        key: 'workerName',
        header: 'Personel',
        sortable: true,
        render: (s) => (
          <div>
            <div className="font-bold text-white">{s.workerName}</div>
            <div className="text-[10px] text-zinc-500">
              {s.roleSnapshot} · {s.divisionSnapshot}
            </div>
          </div>
        ),
      },
      {
        key: 'bibBehavior',
        header: 'B (30%)',
        sortable: true,
        align: 'center',
        render: (s) => <span className="font-mono text-zinc-300">{s.bibBehavior.toFixed(0)}</span>,
      },
      {
        key: 'bibIntegrity',
        header: 'I (30%)',
        sortable: true,
        align: 'center',
        render: (s) => <span className="font-mono text-cyan-300">{s.bibIntegrity.toFixed(0)}</span>,
      },
      {
        key: 'bibBenchmark',
        header: 'Bn (40%)',
        sortable: true,
        align: 'center',
        render: (s) => <span className="font-mono text-amber-300">{s.bibBenchmark.toFixed(0)}</span>,
      },
      {
        key: 'bibTotalScore',
        header: 'Skor BIB',
        sortable: true,
        align: 'center',
        render: (s) => {
          const cls =
            s.bibTotalScore >= 90
              ? 'text-emerald-400'
              : s.bibTotalScore >= 80
              ? 'text-indigo-400'
              : s.bibTotalScore >= 70
              ? 'text-amber-400'
              : 'text-rose-400';
          return <span className={`font-black font-mono text-xs ${cls}`}>{s.bibTotalScore.toFixed(1)}</span>;
        },
      },
      {
        key: 'auditorName',
        header: 'Penilai',
        sortable: true,
        render: (s) => <span className="text-zinc-400 text-[11px]">{s.auditorName}</span>,
      },
      {
        key: 'id',
        header: 'Kartu Rapor',
        align: 'right',
        render: (s) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openReportCardForSession(s);
            }}
            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold transition inline-flex items-center gap-1"
          >
            <FileCheck className="w-3 h-3" />
            Lihat Rapor
          </button>
        ),
      },
    ],
    [sessions]
  );

  const legacyColumns = useMemo<DataTableColumn<AuditHistoryEntry>[]>(
    () => [
      {
        key: 'workerName',
        header: 'Nama Worker',
        sortable: true,
        render: (e) => <span className="font-semibold text-white">{e.workerName ?? e.workerId}</span>,
      },
      {
        key: 'bibScore',
        header: 'BIB Saat Itu',
        sortable: true,
        render: (e) => <span className="font-mono font-bold text-emerald-400">{e.bibScore.toFixed(1)}</span>,
      },
      {
        key: 'totalPoints',
        header: 'Total Poin',
        sortable: true,
        render: (e) => <span className="font-mono font-bold text-amber-300">{e.totalPoints.toLocaleString()}</span>,
      },
      {
        key: 'recordedAt',
        header: 'Waktu Tercatat',
        sortable: true,
        render: (e) => (
          <span className="text-zinc-400">
            {new Date(e.recordedAt).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        ),
      },
    ],
    []
  );

  const safeBatchPage = Math.min(batchPage, Math.max(1, Math.ceil(allBatchRows.length / batchPageSize)));
  const pagedBatchRows = allBatchRows.slice(
    (safeBatchPage - 1) * batchPageSize,
    safeBatchPage * batchPageSize
  );

  const availableYears = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1];

  return (
    <div className="space-y-4">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400" />
            <span>{title}</span>
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Klik sel bulan atau baris tanggal mana saja untuk membuka Kartu Hasil Penilaian lengkap (3 pilar BIB, integritas &amp; matriks).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('monthly-batch')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${
              viewMode === 'monthly-batch'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            <TableProperties className="w-3.5 h-3.5" />
            <span>Rekap Bulanan (Batch)</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('session-log')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${
              viewMode === 'session-log'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Log Sesi Audit ({filteredSessions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('activity-log')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${
              viewMode === 'activity-log'
                ? 'bg-zinc-700 text-white border-zinc-600'
                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Log Poin Harian</span>
          </button>
        </div>
      </div>

      {/* Info Banner jika SQL migrasi tabel arsip belum dijalankan di Supabase */}
      {tableMissing && viewMode !== 'activity-log' && (
        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold text-amber-300">
              Tabel arsip <code>competency_audit_sessions</code> belum diaktifkan di Supabase
            </div>
            <p className="text-[11px] text-amber-100/80 leading-relaxed">
              Jalankan file migrasi additive <code>sql/migration_audit_sessions.sql</code> di SQL Editor Supabase untuk mengaktifkan arsip sesi audit bulanan + backfill otomatis staf yang sudah ter-audit. Data live existing tetap 100% aman.
            </p>
          </div>
        </div>
      )}

      {viewMode !== 'activity-log' && (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Staf Ter-audit di Periode</div>
              <div className="text-lg font-black text-white mt-0.5">
                {kpi.auditedWorkersCount} <span className="text-xs font-normal text-zinc-500">/ {kpi.totalWorkers}</span>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Rata-rata BIB Periode</div>
              <div className="text-lg font-black text-emerald-400 font-mono mt-0.5">{kpi.avgLatest}</div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Total Sesi Tersimpan</div>
              <div className="text-lg font-black text-indigo-400 font-mono mt-0.5">{kpi.totalSessions}</div>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Tren Antar-Bulan</div>
              <div className="text-xs font-bold mt-1 flex items-center gap-2.5">
                <span className="text-emerald-400 inline-flex items-center gap-0.5">
                  <TrendingUp className="w-3.5 h-3.5" /> {kpi.improving} Naik
                </span>
                <span className="text-rose-400 inline-flex items-center gap-0.5">
                  <TrendingDown className="w-3.5 h-3.5" /> {kpi.declining} Turun
                </span>
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, NIP, role..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <select
              value={selectedDivision}
              onChange={(e) => setSelectedDivision(e.target.value)}
              aria-label="Filter divisi"
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Divisi</option>
              {divisions.map((d) => (
                <option key={d} value={d}>
                  Divisi {d}
                </option>
              ))}
            </select>

            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              aria-label="Filter role"
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Semua Role</option>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {/* Range Switcher */}
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
              <button
                type="button"
                onClick={() => setRangeMode('last6')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                  rangeMode === 'last6' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                6 Bulan Terakhir
              </button>
              <button
                type="button"
                onClick={() => setRangeMode('year')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                  rangeMode === 'year' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Jan–Des
              </button>
            </div>

            {rangeMode === 'year' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                aria-label="Pilih tahun"
                className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}

            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800">
              <input
                type="checkbox"
                checked={onlyAudited}
                onChange={(e) => setOnlyAudited(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Hanya yang ada sesi</span>
            </label>

            <button
              type="button"
              onClick={loadSessions}
              disabled={loading}
              title="Muat ulang data dari server"
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {viewMode === 'monthly-batch' && allBatchRows.length > 0 && (
              <button
                type="button"
                onClick={() => exportMonthlyBatchCSV(allBatchRows, months)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-bold text-xs transition inline-flex items-center gap-1.5 ml-auto"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>Export CSV Batch</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* MODE 1: REKAP BULANAN BATCH (PIVOT MATRIX) */}
      {viewMode === 'monthly-batch' && (
        <div className="card overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-zinc-400 gap-2 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
              <span>Memuat rekap penilaian bulanan manpower…</span>
            </div>
          ) : allBatchRows.length === 0 ? (
            <div className="text-center py-14 text-zinc-500 text-xs space-y-2">
              <Users className="w-8 h-8 mx-auto text-zinc-700" />
              <p>Tidak ada personel yang sesuai dengan filter.</p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-950 border-b border-zinc-800 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <th className="px-3.5 py-3 sticky left-0 bg-zinc-950 z-10 min-w-[200px]">
                        Personel &amp; Peran
                      </th>
                      {months.map((m) => (
                        <th key={m} className="px-2.5 py-3 text-center whitespace-nowrap min-w-[78px]">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-zinc-600" />
                            {formatPeriodMonthLabel(m, rangeMode === 'last6')}
                          </span>
                        </th>
                      ))}
                      <th className="px-3 py-3 text-center whitespace-nowrap">Tren Δ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {pagedBatchRows.map((row) => (
                      <tr key={row.worker.id} className="hover:bg-zinc-900/40 transition">
                        <td className="px-3.5 py-2.5 sticky left-0 bg-zinc-900/95 z-10 border-r border-zinc-800/60">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <WorkerAvatar
                              src={row.worker.avatar}
                              name={row.worker.name}
                              className="w-7 h-7 rounded-lg ring-1 ring-zinc-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate max-w-[165px]">
                                {row.worker.name}
                              </div>
                              <div className="text-[10px] text-zinc-500 truncate max-w-[165px]">
                                {row.worker.role} · {row.worker.division}
                              </div>
                            </div>
                          </div>
                        </td>

                        {months.map((m) => {
                          const cell = row.months[m];
                          if (!cell) {
                            return (
                              <td key={m} className="px-2 py-2.5 text-center text-zinc-700 font-mono">
                                —
                              </td>
                            );
                          }
                          const hasBackdateInCell = cell.allSessions.some((s) => isBackdatedSession(s));
                          return (
                            <td key={m} className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => openReportCardForMonthCell(row, m)}
                                title={`Klik untuk membuka Kartu Hasil Penilaian ${row.worker.name} (${formatPeriodMonthLabel(m, true)} · ${cell.sessionCount} sesi${hasBackdateInCell ? ' · memuat entri Backdate' : ''})`}
                                className={`inline-flex flex-col items-center justify-center min-w-[58px] px-2 py-1 rounded-lg border font-mono transition cursor-pointer ${getCellColorClass(
                                  cell.latestSession.bibTotalScore
                                )}`}
                              >
                                <span className="font-black text-xs leading-tight">
                                  {cell.latestSession.bibTotalScore.toFixed(1)}
                                </span>
                                {(cell.sessionCount > 1 || hasBackdateInCell) && (
                                  <span className="text-[9px] opacity-85 leading-none mt-0.5">
                                    {cell.sessionCount > 1 ? `${cell.sessionCount} sesi` : 'Backdate'}
                                  </span>
                                )}
                              </button>
                            </td>
                          );
                        })}

                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          {row.deltaFromPreviousMonth !== null ? (
                            <span
                              className={`inline-flex items-center gap-0.5 font-mono font-bold text-[11px] px-2 py-0.5 rounded-md border ${
                                row.deltaFromPreviousMonth > 0
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                  : row.deltaFromPreviousMonth < 0
                                  ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                  : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                              }`}
                            >
                              {row.deltaFromPreviousMonth > 0 ? (
                                <TrendingUp className="w-3 h-3" />
                              ) : row.deltaFromPreviousMonth < 0 ? (
                                <TrendingDown className="w-3 h-3" />
                              ) : (
                                <Minus className="w-3 h-3" />
                              )}
                              {row.deltaFromPreviousMonth > 0
                                ? `+${row.deltaFromPreviousMonth.toFixed(1)}`
                                : row.deltaFromPreviousMonth.toFixed(1)}
                            </span>
                          ) : (
                            <span className="text-zinc-600 text-[10px]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                currentPage={batchPage}
                totalItems={allBatchRows.length}
                pageSize={batchPageSize}
                onPageChange={setBatchPage}
                onPageSizeChange={setBatchPageSize}
                pageSizeOptions={[15, 25, 50]}
                itemLabel="personel"
              />
            </>
          )}
        </div>
      )}

      {/* MODE 2: LOG SESI AUDIT PER TANGGAL (KLIK BARIS -> KARTU RAPOR) */}
      {viewMode === 'session-log' && (
        loading ? (
          <div className="card flex items-center justify-center py-14 text-zinc-400 gap-2 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
            <span>Memuat log sesi audit…</span>
          </div>
        ) : (
          <CustomDataTable
            columns={sessionColumns}
            data={filteredSessions}
            searchPlaceholder="Cari nama personel, penilai, catatan..."
            searchFields={['workerName', 'employeeId', 'auditorName', 'divisionSnapshot', 'roleSnapshot']}
            defaultSortKey="auditedAt"
            defaultSortDir="desc"
            pageSizeOptions={[10, 25, 50, 100]}
            exportFileName="Log_Sesi_Audit_BIB"
            getRowId={(s) => s.id}
            onRowClick={(s) => openReportCardForSession(s)}
            emptyMessage="Belum ada sesi audit kompetensi tersimpan pada periode ini."
          />
        )
      )}

      {/* MODE 3: LOG POIN & AKTIVITAS HARIAN (LEGACY score_history) */}
      {viewMode === 'activity-log' && (
        legacyLoading ? (
          <div className="card flex items-center justify-center py-14 text-zinc-400 gap-2 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
            <span>Memuat log poin harian…</span>
          </div>
        ) : (
          <CustomDataTable
            columns={legacyColumns}
            data={legacyHistory}
            searchPlaceholder="Cari nama worker..."
            searchFields={['workerName', 'workerId']}
            defaultSortKey="recordedAt"
            defaultSortDir="desc"
            pageSizeOptions={[10, 25, 50, 100]}
            exportFileName="Log_Poin_Harian_BIB"
            getRowId={(e) => e.id}
            emptyMessage="Belum ada catatan log poin harian."
          />
        )
      )}

      {/* MODAL KARTU HASIL PENILAIAN */}
      {selectedCard && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-[10000] bg-black/60 flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
            </div>
          }
        >
          <AuditReportCardModal
            session={selectedCard.session}
            siblingSessions={selectedCard.siblings}
            previousSession={selectedCard.previous}
            onClose={() => setSelectedCard(null)}
          />
        </React.Suspense>
      )}
    </div>
  );
};
