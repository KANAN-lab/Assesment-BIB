import { supabase } from './supabaseClient';
import { getTodayWibDateString, getWibDateString } from './dateUtils';
import type {
  WorkerProfile,
  CompetencyAuditSession,
  AuditIntegrityRatingsSnapshot,
  AuditCategorySummarySnapshot,
} from '../types/assessment';

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const AUDIT_SESSIONS_UPDATED_EVENT = 'gappy_audit_sessions_updated';

export function isBackdatedSession(session: Pick<CompetencyAuditSession, 'supervisorNotes'>): boolean {
  return Boolean(session.supervisorNotes && /^\[BACKDATE\s+\d{4}-\d{2}-\d{2}/i.test(session.supervisorNotes.trim()));
}

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('competency_audit_sessions') && (msg.includes('does not exist') || msg.includes('not find') || msg.includes('schema cache'))
  );
}

export function getWibPeriodMonth(dateInput?: Date | string): string {
  const dateStr = dateInput ? getWibDateString(dateInput) : getTodayWibDateString();
  return dateStr.slice(0, 7); // 'YYYY-MM'
}

/** Konversi YYYY-MM-DD (WIB) ke ISO timestamp pukul 12:00 WIB agar bebas geser tanggal lintas zona waktu. */
export function toWibNoonIso(yyyyMmDd: string): string {
  const clean = yyyyMmDd.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error('Format tanggal audit backdate harus YYYY-MM-DD.');
  }
  const d = new Date(`${clean}T12:00:00+07:00`);
  if (isNaN(d.getTime())) {
    throw new Error('Tanggal audit backdate tidak valid.');
  }
  return d.toISOString();
}

/**
 * Pengaman data live: menentukan apakah skor aktif pekerja (workers & worker_competency_scores)
 * boleh ikut diperbarui saat menyimpan sesi audit.
 * - Audit normal (hari ini): selalu true.
 * - Audit backdate: hanya true bila tidak ada sesi arsip yang lebih baru DAN (bila arsip kosong)
 *   pekerja belum memiliki skor audit live yang lebih baru.
 */
export function shouldUpdateLiveProfileForAudit(params: {
  isBackdated: boolean;
  targetAuditedAtIso: string;
  latestExistingAuditedAtIso?: string | null;
  workerAlreadyOfficiallyAudited: boolean;
}): boolean {
  if (!params.isBackdated) return true;
  if (params.latestExistingAuditedAtIso) {
    const targetMs = new Date(params.targetAuditedAtIso).getTime();
    const latestMs = new Date(params.latestExistingAuditedAtIso).getTime();
    if (!isNaN(targetMs) && !isNaN(latestMs)) {
      return targetMs >= latestMs;
    }
    return false;
  }
  return !params.workerAlreadyOfficiallyAudited;
}

export function formatBackdateAuditNote(params: {
  backdateDate: string;
  backdateReason: string;
  enteredOnWibDate: string;
  supervisorNotes?: string;
}): string {
  const header = `[BACKDATE ${params.backdateDate} · Alasan: ${params.backdateReason.trim()} · Diinput ${params.enteredOnWibDate}]`;
  const extra = params.supervisorNotes?.trim();
  return extra ? `${header}\n${extra}` : header;
}

export function formatPeriodMonthLabel(periodMonth: string, includeYear = false): string {
  const [yr, mo] = periodMonth.split('-').map(Number);
  if (!yr || !mo || mo < 1 || mo > 12) return periodMonth;
  const short = MONTH_SHORT_ID[mo - 1];
  return includeYear ? `${short} ${String(yr).slice(-2)}` : short;
}

export function generateMonthRange(mode: 'last6' | 'year', year?: number): string[] {
  const todayWib = getTodayWibDateString();
  const [curY, curM] = todayWib.split('-').map(Number);
  if (mode === 'year') {
    const targetY = year || curY;
    return Array.from({ length: 12 }, (_, idx) => `${targetY}-${String(idx + 1).padStart(2, '0')}`);
  }
  const months: string[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(Date.UTC(curY, curM - 1 - offset, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

function rowToAuditSession(row: any): CompetencyAuditSession {
  return {
    id: String(row.id),
    workerId: String(row.worker_id),
    workerName: String(row.worker_name || ''),
    employeeId: row.employee_id ? String(row.employee_id) : undefined,
    roleSnapshot: String(row.role_snapshot || ''),
    divisionSnapshot: String(row.division_snapshot || ''),
    auditedAt: String(row.audited_at),
    periodMonth: String(row.period_month || getWibPeriodMonth(row.audited_at)),
    auditorId: row.auditor_id ? String(row.auditor_id) : undefined,
    auditorName: String(row.auditor_name || 'Pengawas Operasional'),
    bibBehavior: Number(row.bib_behavior ?? 0),
    bibIntegrity: Number(row.bib_integrity ?? 0),
    bibBenchmark: Number(row.bib_benchmark ?? 0),
    bibTotalScore: Number(row.bib_total_score ?? 0),
    matrixScoreAchieved: Number(row.matrix_score_achieved ?? 0),
    matrixScoreMax: Number(row.matrix_score_max ?? 0),
    matrixPercentage: Number(row.matrix_percentage ?? 0),
    integrityRatings: row.integrity_ratings ?? null,
    activeSanctionPenalty: Number(row.active_sanction_penalty ?? 0),
    integrityNotes: row.integrity_notes ? String(row.integrity_notes) : undefined,
    categorySummaries: Array.isArray(row.category_summaries) ? row.category_summaries : null,
    itemScores: row.item_scores && typeof row.item_scores === 'object' ? row.item_scores : null,
    supervisorNotes: row.supervisor_notes ? String(row.supervisor_notes) : undefined,
  };
}

export interface RecordAuditSessionInput {
  worker: WorkerProfile;
  auditorId?: string;
  auditorName?: string;
  bibBehavior: number;
  bibIntegrity: number;
  bibBenchmark: number;
  bibTotalScore: number;
  matrixScoreAchieved: number;
  matrixScoreMax: number;
  matrixPercentage: number;
  integrityRatings?: AuditIntegrityRatingsSnapshot | null;
  activeSanctionPenalty?: number;
  integrityNotes?: string;
  categorySummaries?: AuditCategorySummarySnapshot[] | null;
  itemScores: Record<string, number>;
  supervisorNotes?: string;
  /** Override waktu audit (dipakai hanya untuk Audit Backdate yang terverifikasi OTP Superuser). */
  auditedAtIso?: string;
  /** Jika true, lempar pesan error asli Supabase alih-alih mengembalikan null (dipakai jalur Audit Backdate). */
  throwOnError?: boolean;
}

export async function recordCompetencyAuditSession(
  input: RecordAuditSessionInput
): Promise<CompetencyAuditSession | null> {
  const effectiveIso = input.auditedAtIso || new Date().toISOString();
  const periodMonth = getWibPeriodMonth(effectiveIso);

  const payload = {
    worker_id: input.worker.id,
    worker_name: input.worker.name,
    employee_id: input.worker.employeeId || null,
    role_snapshot: input.worker.role,
    division_snapshot: input.worker.division,
    audited_at: effectiveIso,
    period_month: periodMonth,
    auditor_id: input.auditorId || null,
    auditor_name: input.auditorName || 'Pengawas Operasional',
    bib_behavior: input.bibBehavior,
    bib_integrity: input.bibIntegrity,
    bib_benchmark: input.bibBenchmark,
    bib_total_score: input.bibTotalScore,
    matrix_score_achieved: input.matrixScoreAchieved,
    matrix_score_max: input.matrixScoreMax,
    matrix_percentage: input.matrixPercentage,
    integrity_ratings: input.integrityRatings || null,
    active_sanction_penalty: input.activeSanctionPenalty ?? 0,
    integrity_notes: input.integrityNotes || null,
    category_summaries: input.categorySummaries || null,
    item_scores: input.itemScores,
    supervisor_notes: input.supervisorNotes?.trim() || null,
  };

  try {
    const { data, error } = await supabase
      .from('competency_audit_sessions')
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        if (input.throwOnError) {
          throw new Error('Tabel arsip competency_audit_sessions belum tersedia di Supabase. Jalankan sql/migration_audit_sessions.sql terlebih dahulu.');
        }
        console.warn('[AuditSessionService] Tabel competency_audit_sessions belum dimigrasi — dilewati secara aman.');
        return null;
      }
      console.warn('[AuditSessionService] Gagal menyimpan snapshot audit:', error.message);
      if (input.throwOnError) {
        throw new Error(`Gagal menyimpan arsip sesi audit: ${error.message}`);
      }
      return null;
    }
    const saved = rowToAuditSession(data);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUDIT_SESSIONS_UPDATED_EVENT, { detail: { workerId: input.worker.id, session: saved } }));
    }
    return saved;
  } catch (err: any) {
    if (input.throwOnError) throw err;
    console.warn('[AuditSessionService] Non-blocking error:', err?.message || err);
    return null;
  }
}

export interface FetchAuditSessionsResult {
  sessions: CompetencyAuditSession[];
  tableMissing: boolean;
}

export async function fetchWorkerAuditSessions(
  workerId: string,
  options: { days?: number; limit?: number } = {}
): Promise<FetchAuditSessionsResult> {
  try {
    let query = supabase
      .from('competency_audit_sessions')
      .select('*')
      .eq('worker_id', workerId)
      .order('audited_at', { ascending: false });

    if (options.days && options.days > 0) {
      const since = new Date();
      since.setDate(since.getDate() - options.days);
      query = query.gte('audited_at', since.toISOString());
    }
    if (options.limit && options.limit > 0) {
      query = query.limit(options.limit);
    } else {
      query = query.limit(200);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) return { sessions: [], tableMissing: true };
      console.warn('[AuditSessionService] Gagal memuat sesi pekerja:', error.message);
      return { sessions: [], tableMissing: false };
    }
    return { sessions: (data || []).map(rowToAuditSession), tableMissing: false };
  } catch {
    return { sessions: [], tableMissing: false };
  }
}

export async function fetchBatchAuditSessions(options: {
  startMonth?: string;
  endMonth?: string;
  workerIds?: string[];
} = {}): Promise<FetchAuditSessionsResult> {
  const PAGE_SIZE = 1000;
  const MAX_PAGES = 10;
  const allRows: any[] = [];

  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE_SIZE;
      let query = supabase
        .from('competency_audit_sessions')
        .select('*')
        .order('audited_at', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (options.startMonth) {
        query = query.gte('period_month', options.startMonth);
      }
      if (options.endMonth) {
        query = query.lte('period_month', options.endMonth);
      }
      if (options.workerIds && options.workerIds.length > 0) {
        query = query.in('worker_id', options.workerIds);
      }

      const { data, error } = await query;
      if (error) {
        if (isMissingTableError(error)) return { sessions: [], tableMissing: true };
        console.warn('[AuditSessionService] Gagal memuat sesi batch:', error.message);
        return { sessions: allRows.map(rowToAuditSession), tableMissing: false };
      }

      if (!Array.isArray(data) || data.length === 0) break;
      allRows.push(...data);
      if (data.length < PAGE_SIZE) break;
    }

    return { sessions: allRows.map(rowToAuditSession), tableMissing: false };
  } catch {
    return { sessions: [], tableMissing: false };
  }
}

export interface MonthlyBatchCell {
  periodMonth: string;
  latestSession: CompetencyAuditSession;
  allSessions: CompetencyAuditSession[]; // terbaru -> terlama di bulan tersebut
  sessionCount: number;
}

export interface MonthlyBatchRow {
  worker: WorkerProfile;
  months: Record<string, MonthlyBatchCell | null>;
  totalSessionsInPeriod: number;
  latestScore: number | null;
  deltaFromPreviousMonth: number | null;
}

/**
 * Membangun matriks rekap bulanan (Opsi A: nilai sesi terbaru per bulan + jumlah sesi + delta tren).
 */
export function buildMonthlyBatchMatrix(
  workers: WorkerProfile[],
  sessions: CompetencyAuditSession[],
  months: string[]
): MonthlyBatchRow[] {
  const monthSet = new Set(months);
  const byWorkerMonth = new Map<string, Map<string, CompetencyAuditSession[]>>();

  // Pastikan sesi terurut terbaru -> terlama agar indeks 0 selalu sesi akhir bulan
  const sorted = [...sessions].sort(
    (a, b) => new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime()
  );

  for (const s of sorted) {
    if (!monthSet.has(s.periodMonth)) continue;
    let wMap = byWorkerMonth.get(s.workerId);
    if (!wMap) {
      wMap = new Map();
      byWorkerMonth.set(s.workerId, wMap);
    }
    const list = wMap.get(s.periodMonth) ?? [];
    list.push(s);
    wMap.set(s.periodMonth, list);
  }

  return workers.map((worker) => {
    const wMap = byWorkerMonth.get(worker.id);
    const monthCells: Record<string, MonthlyBatchCell | null> = {};
    const chronologicalLatestScores: number[] = [];
    let totalSessionsInPeriod = 0;

    for (const m of months) {
      const list = wMap?.get(m);
      if (list && list.length > 0) {
        monthCells[m] = {
          periodMonth: m,
          latestSession: list[0],
          allSessions: list,
          sessionCount: list.length,
        };
        totalSessionsInPeriod += list.length;
        chronologicalLatestScores.push(list[0].bibTotalScore);
      } else {
        monthCells[m] = null;
      }
    }

    const latestScore =
      chronologicalLatestScores.length > 0
        ? chronologicalLatestScores[chronologicalLatestScores.length - 1]
        : null;
    const deltaFromPreviousMonth =
      chronologicalLatestScores.length >= 2
        ? Number(
            (
              chronologicalLatestScores[chronologicalLatestScores.length - 1] -
              chronologicalLatestScores[chronologicalLatestScores.length - 2]
            ).toFixed(1)
          )
        : null;

    return {
      worker,
      months: monthCells,
      totalSessionsInPeriod,
      latestScore,
      deltaFromPreviousMonth,
    };
  });
}

export function exportMonthlyBatchCSV(rows: MonthlyBatchRow[], months: string[]): void {
  const headers = [
    'NIP',
    'Nama Personel',
    'Role',
    'Divisi',
    ...months.map((m) => formatPeriodMonthLabel(m, true)),
    'Total Sesi',
    'Skor Terakhir',
    'Tren Delta',
  ];

  const csvRows = rows.map((row) => [
    `"${row.worker.employeeId || ''}"`,
    `"${(row.worker.name || '').replace(/"/g, '""')}"`,
    `"${(row.worker.role || '').replace(/"/g, '""')}"`,
    `"${(row.worker.division || '').replace(/"/g, '""')}"`,
    ...months.map((m) => {
      const cell = row.months[m];
      return cell ? cell.latestSession.bibTotalScore.toFixed(1) : '-';
    }),
    row.totalSessionsInPeriod,
    row.latestScore !== null ? row.latestScore.toFixed(1) : '-',
    row.deltaFromPreviousMonth !== null
      ? `${row.deltaFromPreviousMonth > 0 ? '+' : ''}${row.deltaFromPreviousMonth.toFixed(1)}`
      : '-',
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Rekap_Batch_Penilaian_BIB_${months[0]}_sd_${months[months.length - 1]}_${getTodayWibDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
