import { supabase } from './supabaseClient';
import { safeLocalStorageSetItem } from './storageSanitizer';
import { AuthSessionService } from './authSessionService';
import { getTodayWibDateString, getWibDateString } from './dateUtils';
import { WorkerEntity } from '../domain/WorkerEntity';
import { NotificationEngine } from '../domain/NotificationEngine';
import { RewardEntity } from '../domain/RewardEntity';
import { RoleEntity } from '../domain/RoleEntity';
import { SystemConfigService } from '../domain/SystemConfigService';
import type {
  WorkerProfile,
  LeaderboardEntry,
  RewardItem,
  RewardHistory,
  AuditInput,
  BibScores,
  TierType,
  ScoreHistoryEntry,
  Announcement,
  Badge,
  WorkerBadge,
  IncidentReport,
  IncidentReportHistory,
  ActivityLog,
  ActivityAction,
  DivisionStat,
  QuizQuestion,
} from '../types/assessment';

// ─── Row shapes from Supabase ────────────────────────────────────────────────

interface WorkerRow {
  id: string;
  user_id?: string | null;
  email?: string | null;
  name: string;
  employee_id: string;
  role: string;
  division: string;
  avatar: string;
  streak_days: number;
  total_points: number;
  operational_points?: number | null;
  prestige_points?: number | null;
  tier: string;
  bib_behavior: number;
  bib_integrity: number;
  bib_benchmark: number;
  bib_total_score: number;
  daily_quiz_completed: boolean;
  pre_shift_checklist_done: boolean;
  last_activity_date?: string | null;
  must_change_password?: boolean | null;
  password?: string | null;
  status?: string | null;
  resigned_at?: string | null;
  resignation_reason?: string | null;
  settlement_status?: string | null;
}

export const FALLBACK_SYSADMIN_ROW: WorkerRow = {
  id: 'w-sysadmin',
  user_id: 'sysadmin-id',
  email: 'admin@gappy.id',
  name: 'System Administrator',
  employee_id: 'SYS-ADMIN',
  role: 'System Administrator',
  division: 'SYSTEM',
  avatar: 'https://ui-avatars.com/api/?name=System+Admin&background=6B21A8&color=fff&bold=true',
  streak_days: 100,
  total_points: 0,
  operational_points: 0,
  prestige_points: 0,
  tier: 'Novice Operational',
  bib_behavior: 0,
  bib_integrity: 0,
  bib_benchmark: 0,
  bib_total_score: 0,
  daily_quiz_completed: true,
  pre_shift_checklist_done: true,
  must_change_password: false,
  status: 'active',
};

interface RewardCatalogRow {
  id: string;
  title: string;
  category: string;
  points_required: number;
  icon_name: string;
  description: string;
  available_stock: number;
  monthly_stock_limit?: number | null;
  badge_tag: string | null;
  min_tier?: string | null;
  max_claims_per_month?: number | null;
}

interface RedemptionRow {
  id: string;
  worker_id: string;
  item_title: string;
  points_spent: number;
  deducted_operational?: number | null;
  deducted_prestige?: number | null;
  redeemed_at: string;
  redemption_code: string;
  status?: string | null;
  expiry_date?: string | null;
  fulfilled_at?: string | null;
  fulfilled_by?: string | null;
  created_at?: string | null;
}

// ─── Mappers ─────────────────────────────────────────────────────────────────

function rowToWorkerProfile(row: WorkerRow): WorkerProfile {
  const calculatedTier = WorkerEntity.calculateTier(row.total_points);
  const finalTier = WorkerEntity.resolveHigherTier(row.tier, calculatedTier);
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    email: row.email ?? undefined,
    name: row.name,
    employeeId: row.employee_id,
    role: row.role as WorkerProfile['role'],
    accountType: RoleEntity.resolveSystemRole(row.role),
    division: row.division,
    avatar: row.avatar,
    streakDays: row.streak_days,
    totalPoints: row.total_points,
    operationalPoints: Number(row.operational_points ?? 0),
    prestigePoints: Number(row.prestige_points ?? (row.total_points || 0)),
    tier: finalTier,
    bibScores: {
      behavior: row.bib_behavior,
      integrity: row.bib_integrity,
      benchmark: row.bib_benchmark,
      totalScore: row.bib_total_score,
    },
    dailyQuizCompleted: row.daily_quiz_completed,
    preShiftChecklistDone: row.pre_shift_checklist_done,
    lastActivityDate: row.last_activity_date ?? undefined,
    mustChangePassword: row.must_change_password !== false,
    status: (() => {
      if (row.status === 'resigned') return 'resigned';
      if (row.status === 'inactive') return 'inactive';
      if (row.status === 'pending_approval') return 'pending_approval';
      if (row.status === 'rejected') return 'rejected';
      if (row.status === 'active') return 'active';

      // Fallback resolusi otomatis: Jika role adalah Supervisor/PIC Area dan memiliki user_id terdaftar (bukan data seed awal), set status pending_approval jika belum di-approve
      if ((row.role === 'PIC Area' || row.role === 'Supervisor') && row.user_id && row.employee_id !== '128000068') {
        return 'pending_approval';
      }
      return 'active';
    })(),
    resignedAt: row.resigned_at ?? undefined,
    resignationReason: row.resignation_reason ?? undefined,
    settlementStatus: (row.settlement_status as 'pending' | 'settled') ?? undefined,
  };
}

function rowToLeaderboardEntry(row: WorkerRow, index: number): LeaderboardEntry {
  const calculatedTier = WorkerEntity.calculateTier(row.total_points);
  const finalTier = WorkerEntity.resolveHigherTier(row.tier, calculatedTier);
  return {
    rank: index + 1,
    workerId: row.id,
    name: row.name,
    role: row.role as LeaderboardEntry['role'],
    division: row.division,
    avatar: row.avatar,
    totalScore: row.bib_total_score,
    streakDays: row.streak_days,
    tier: finalTier,
    totalPoints: row.total_points,
  };
}

function rowToRewardItem(row: RewardCatalogRow): RewardItem {
  return {
    id: row.id,
    title: row.title,
    category: row.category as RewardItem['category'],
    pointsRequired: row.points_required,
    iconName: row.icon_name,
    description: row.description,
    availableStock: row.available_stock,
    monthlyStockLimit: row.monthly_stock_limit ?? Math.max(row.available_stock, 25),
    badgeTag: row.badge_tag ?? undefined,
    minTier: (row.min_tier as TierType) || 'Novice Operational',
    maxClaimsPerMonth: row.max_claims_per_month ?? 1,
  };
}

export function resolveAdminWorkerId(adminId?: string): string {
  if (!adminId || adminId === 'SYS-ADMIN' || adminId === 'System Administrator') {
    return 'w-sysadmin';
  }
  return adminId;
}

function rowToRewardHistory(row: RedemptionRow): RewardHistory {
  let effectiveStatus: RewardHistory['status'] = (row.status as any) || 'pending';
  if (typeof window !== 'undefined') {
    if (row.status === 'processing' || row.status === 'ready_for_pickup') {
      effectiveStatus = row.status;
      localStorage.setItem(`gappy_reward_stage_${row.id}`, row.status);
    } else if (row.status === 'pending') {
      const stage = localStorage.getItem(`gappy_reward_stage_${row.id}`);
      if (stage === 'processing' || stage === 'ready_for_pickup') {
        effectiveStatus = stage;
      }
    } else {
      localStorage.removeItem(`gappy_reward_stage_${row.id}`);
    }
  }

  return {
    id: row.id,
    itemTitle: row.item_title,
    pointsSpent: row.points_spent,
    deductedOperational: row.deducted_operational ?? undefined,
    deductedPrestige: row.deducted_prestige ?? undefined,
    redeemedAt: row.redeemed_at,
    redemptionCode: row.redemption_code,
    status: effectiveStatus,
    expiryDate: row.expiry_date ?? undefined,
    fulfilledAt: row.fulfilled_at ?? undefined,
    fulfilledBy: row.fulfilled_by ?? undefined,
    createdAt: row.created_at ?? undefined,
  };
}

// ─── Sanitized Public Worker Columns (Keamanan Data: Tidak Pernah Men-Select Password) ───
export const PUBLIC_WORKER_FIELDS = [
  'id',
  'user_id',
  'email',
  'name',
  'employee_id',
  'role',
  'division',
  'avatar',
  'streak_days',
  'total_points',
  'operational_points',
  'prestige_points',
  'tier',
  'bib_behavior',
  'bib_integrity',
  'bib_benchmark',
  'bib_total_score',
  'daily_quiz_completed',
  'pre_shift_checklist_done',
  'last_activity_date',
  'must_change_password',
  'status',
  'resigned_at',
  'resignation_reason',
  'settlement_status',
  'created_at',
  'updated_at'
].join(', ');

// ─── Workers ─────────────────────────────────────────────────────────────────

export async function fetchAllWorkers(): Promise<WorkerProfile[]> {
  try {
    const fetchAllCompetencyScores = async (): Promise<
      { worker_id: string; competency_id: string; score: number }[]
    > => {
      // Paginasi eksplisit agar aman melewati batas default 1.000 baris PostgREST saat >=30 staf ter-audit
      const PAGE_SIZE = 1000;
      const MAX_PAGES = 10;
      const rows: { worker_id: string; competency_id: string; score: number }[] = [];

      for (let page = 0; page < MAX_PAGES; page++) {
        const from = page * PAGE_SIZE;
        const { data, error } = await supabase
          .from('worker_competency_scores')
          .select('worker_id, competency_id, score')
          .order('worker_id', { ascending: true })
          .order('competency_id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error || !Array.isArray(data) || data.length === 0) break;
        rows.push(...(data as { worker_id: string; competency_id: string; score: number }[]));
        if (data.length < PAGE_SIZE) break;
      }
      return rows;
    };

    const [workersRes, scoreRows] = await Promise.all([
      supabase
        .from('workers')
        .select(PUBLIC_WORKER_FIELDS)
        .order('bib_total_score', { ascending: false }),
      fetchAllCompetencyScores(),
    ]);

    if (workersRes.error) {
      console.warn('[fetchAllWorkers] Supabase error/unseeded table:', workersRes.error.message);
      return [rowToWorkerProfile(FALLBACK_SYSADMIN_ROW)];
    }

    // Peta skor audit item asli per pekerja agar Supervisor, HR, & Gap Analysis 100% sinkron dengan tampilan Pegawai
    const scoresByWorker = new Map<string, Record<string, number>>();
    for (const row of scoreRows) {
      if (!row.worker_id || !row.competency_id) continue;
      let map = scoresByWorker.get(row.worker_id);
      if (!map) {
        map = {};
        scoresByWorker.set(row.worker_id, map);
      }
      map[row.competency_id] = Number(row.score);
    }

    return (workersRes.data as unknown as WorkerRow[]).map((row) => {
      const profile = rowToWorkerProfile(row);
      const workerScores = scoresByWorker.get(profile.id);
      if (workerScores && Object.keys(workerScores).length > 0) {
        profile.competencyAuditScores = workerScores;
      }
      return profile;
    });
  } catch {
    return [rowToWorkerProfile(FALLBACK_SYSADMIN_ROW)];
  }
}

export async function fetchWorkerById(workerId: string): Promise<WorkerProfile | null> {
  try {
    const { data, error } = await supabase
      .from('workers')
      .select(PUBLIC_WORKER_FIELDS)
      .eq('id', workerId)
      .single();
    if (error) {
      if (workerId === 'w-sysadmin' || workerId === 'SYS-ADMIN') {
        return rowToWorkerProfile(FALLBACK_SYSADMIN_ROW);
      }
      if (error.code === 'PGRST116') return null; // not found
      return null;
    }
    return rowToWorkerProfile(data as unknown as WorkerRow);
  } catch {
    if (workerId === 'w-sysadmin' || workerId === 'SYS-ADMIN') {
      return rowToWorkerProfile(FALLBACK_SYSADMIN_ROW);
    }
    return null;
  }
}

export async function updateWorkerBibScores(
  workerId: string,
  bibScores: BibScores
): Promise<void> {
  const { error } = await supabase.from('workers').update({
    bib_behavior: bibScores.behavior,
    bib_integrity: bibScores.integrity,
    bib_benchmark: bibScores.benchmark,
    bib_total_score: bibScores.totalScore,
  }).eq('id', workerId);
  if (error) throw error;
}

export async function completeWorkerQuiz(
  workerId: string,
  basePointsEarned: number,
  newBibScores?: BibScores
): Promise<{ pointsEarned: number; tierChanged: boolean; newTier: TierType }> {
  // Fetch current worker to get streak and current total points
  const { data: worker, error: fetchErr } = await supabase
    .from('workers')
    .select('name, streak_days, total_points, operational_points, prestige_points, daily_quiz_completed, tier')
    .eq('id', workerId)
    .single();

  if (fetchErr) throw fetchErr;

  // Anti-double credit: jika kuis harian sudah selesai hari ini, hindari kredit poin ganda
  if (worker.daily_quiz_completed) {
    return {
      pointsEarned: 0,
      tierChanged: false,
      newTier: (worker.tier || 'Novice Operational') as TierType,
    };
  }

  const streakDays = worker.streak_days || 1;
  const pointsEarned = WorkerEntity.calculateStreakBonusPoints(streakDays, basePointsEarned);
  const currentOperational = Number(worker.operational_points || 0);
  const newOperational = currentOperational + pointsEarned;
  const newTotalPoints = (worker.total_points || 0) + pointsEarned;
  const newTier = WorkerEntity.calculateTier(newTotalPoints);

  const updateData: Record<string, any> = {
    daily_quiz_completed: true,
    operational_points: newOperational,
    total_points: newTotalPoints,
    tier: newTier,
  };

  if (newBibScores) {
    updateData.bib_behavior = newBibScores.behavior;
    updateData.bib_integrity = newBibScores.integrity;
    updateData.bib_benchmark = newBibScores.benchmark;
    updateData.bib_total_score = newBibScores.totalScore;
  }

  const { error } = await supabase.from('workers').update(updateData).eq('id', workerId);
  if (error) throw error;

  // Audit log
  try {
    await supabase.from('activity_log').insert({
      worker_id: workerId,
      worker_name: worker.name,
      action: 'quiz_completed',
      detail: `Kuis Keselamatan K3 Harian Selesai: +${pointsEarned} PTS Operasional (Streak: ${streakDays} Hari)`,
    });
  } catch (logErr) {
    console.warn('[completeWorkerQuiz] Gagal mencatat activity log:', logErr);
  }

  if (typeof window !== 'undefined' && pointsEarned > 0) {
    window.dispatchEvent(
      new CustomEvent('gappy_points_awarded', {
        detail: { workerId, pointsEarned, newTotalPoints },
      })
    );
  }

  return { pointsEarned, tierChanged: newTier !== worker.tier, newTier };
}

export async function completeWorkerChecklist(
  workerId: string,
  baseBonusPoints: number
): Promise<{ pointsEarned: number; newStreak: number; newTier: TierType }> {
  const { data: worker, error: fetchErr } = await supabase
    .from('workers')
    .select('name, streak_days, total_points, operational_points, prestige_points, pre_shift_checklist_done, tier')
    .eq('id', workerId)
    .single();

  if (fetchErr) throw fetchErr;

  // Anti-double credit: jika checklist pra-shift sudah diselesaikan hari ini, abaikan duplikasi
  if (worker.pre_shift_checklist_done) {
    return {
      pointsEarned: 0,
      newStreak: worker.streak_days || 0,
      newTier: (worker.tier || 'Novice Operational') as TierType,
    };
  }

  const newStreak = (worker.streak_days || 0) + 1;
  const pointsEarned = WorkerEntity.calculateStreakBonusPoints(newStreak, baseBonusPoints);
  const currentOperational = Number(worker.operational_points || 0);
  const newOperational = currentOperational + pointsEarned;
  const newTotalPoints = (worker.total_points || 0) + pointsEarned;
  const newTier = WorkerEntity.calculateTier(newTotalPoints);

  const { error } = await supabase.from('workers').update({
    pre_shift_checklist_done: true,
    streak_days: newStreak,
    operational_points: newOperational,
    total_points: newTotalPoints,
    tier: newTier,
  }).eq('id', workerId);

  if (error) throw error;

  // Audit log
  try {
    await supabase.from('activity_log').insert({
      worker_id: workerId,
      worker_name: worker.name,
      action: 'checklist_completed',
      detail: `Pre-Shift Inspection Checklist Selesai: +${pointsEarned} PTS (Streak: ${newStreak} Hari)`,
    });
  } catch (logErr) {
    console.warn('[completeWorkerChecklist] Gagal mencatat activity log:', logErr);
  }

  if (typeof window !== 'undefined' && pointsEarned > 0) {
    window.dispatchEvent(
      new CustomEvent('gappy_points_awarded', {
        detail: {
          workerId,
          pointsEarned,
          newTotalPoints,
          newOperationalPoints: newOperational,
          operationalPoints: newOperational,
          walletType: 'operational',
        },
      })
    );
  }

  return { pointsEarned, newStreak, newTier };
}

export async function supervisorAuditWorker(audit: AuditInput): Promise<void> {
  const newTotal = WorkerEntity.calculateBibTotal(
    audit.behaviorScore,
    audit.integrityScore,
    audit.benchmarkScore
  );

  const { error } = await supabase.from('workers').update({
    bib_behavior: audit.behaviorScore,
    bib_integrity: audit.integrityScore,
    bib_benchmark: audit.benchmarkScore,
    bib_total_score: newTotal,
  }).eq('id', audit.workerId);
  if (error) throw error;
}

export async function mutateWorkerRoleAndDivision(
  workerId: string,
  newRole: string,
  newDivision: string,
  mutatedBy?: string,
  reason?: string
): Promise<{ previousRole: string; previousDivision: string }> {
  // 1. Fetch current worker details
  const { data, error: fetchErr } = await supabase
    .from('workers')
    .select(PUBLIC_WORKER_FIELDS)
    .eq('id', workerId)
    .single();

  const worker = data as unknown as WorkerRow | null;

  if (fetchErr || !worker) {
    throw new Error('Data pekerja tidak ditemukan di database.');
  }

  const previousRole = worker.role;
  const previousDivision = worker.division;

  if (previousRole === newRole && previousDivision === newDivision) {
    throw new Error('Role dan Divisi baru sama dengan data pekerja saat ini.');
  }

  // 2. Snapshot current competency scores & BIB scores into worker_role_mutations archive
  const archivePayload = {
    worker_id: workerId,
    previous_role: previousRole,
    previous_division: previousDivision,
    new_role: newRole,
    new_division: newDivision,
    archived_bib_behavior: worker.bib_behavior || 0,
    archived_bib_integrity: worker.bib_integrity || 0,
    archived_bib_benchmark: worker.bib_benchmark || 0,
    archived_bib_total: worker.bib_total_score || 0,
    mutated_at: new Date().toISOString(),
    mutated_by: mutatedBy || 'System Admin',
    reason: reason || 'Mutasi Role & Divisi Operasional',
  };

  try {
    await supabase.from('worker_role_mutations').insert(archivePayload);
  } catch (archiveErr) {
    console.warn('Pengarsipan riwayat mutasi role:', archiveErr);
  }

  // 3. Reset BIB scores & update Role + Division on worker (Clean Slate Reset)
  const { error: updateErr } = await supabase
    .from('workers')
    .update({
      role: newRole,
      division: newDivision,
      bib_behavior: 0,
      bib_integrity: 0,
      bib_benchmark: 0,
      bib_total_score: 0,
    })
    .eq('id', workerId);

  if (updateErr) {
    throw new Error(`Gagal memperbarui role & divisi pekerja: ${updateErr.message}`);
  }

  // 4. Reset competency_audit_scores for this worker to prevent old role contamination
  try {
    await supabase.from('worker_competency_scores').delete().eq('worker_id', workerId);
  } catch (err) {
    console.warn('Reset skor audit kompetensi pada database:', err);
  }

  return { previousRole, previousDivision };
}

// ─── Leaderboard ─────────────────────────────────────────────────────────────

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const { data, error } = await supabase
      .from('workers')
      .select(PUBLIC_WORKER_FIELDS)
      .order('bib_total_score', { ascending: false })
      .limit(50);
    if (error || !data) return [];

    // Filter secara ketat: Hanya tampilkan pekerja operasional biasa yang aktif (bukan System Administrator, bukan Supervisor, dan bukan status non-aktif/resigned)
    const employeeOnly = (data as unknown as WorkerRow[]).filter((row) => {
      const sysRole = RoleEntity.resolveSystemRole(row.role);
      const isActive = !row.status || row.status === 'active';
      return sysRole === 'worker' && isActive;
    });

    return employeeOnly.map((row, idx) => rowToLeaderboardEntry(row, idx));
  } catch {
    return [];
  }
}

// ─── Reward Catalog ───────────────────────────────────────────────────────────

export async function fetchRewardCatalog(): Promise<RewardItem[]> {
  try {
    const { data, error } = await supabase.from('reward_catalog').select('*').order('points_required', { ascending: true });
    if (error || !data) return [];
    return (data as RewardCatalogRow[]).map(rowToRewardItem);
  } catch {
    return [];
  }
}

export async function decrementRewardStock(rewardId: string): Promise<void> {
  const { error } = await supabase.rpc('decrement_reward_stock', { p_reward_id: rewardId });
  if (error) throw error;
}

export async function createRewardCatalogItem(itemData: Omit<RewardItem, 'id'>): Promise<RewardItem> {
  const rewardEntity = RewardEntity.create(itemData);
  const payload = {
    id: rewardEntity.id,
    title: rewardEntity.title,
    category: rewardEntity.category,
    points_required: rewardEntity.pointsRequired,
    icon_name: rewardEntity.iconName,
    description: rewardEntity.description,
    available_stock: rewardEntity.availableStock,
    monthly_stock_limit: rewardEntity.monthlyStockLimit,
    badge_tag: rewardEntity.badgeTag || null,
    min_tier: rewardEntity.minTier || 'Novice Operational',
    max_claims_per_month: rewardEntity.maxClaimsPerMonth || 1,
  };

  const { data, error } = await supabase.from('reward_catalog').insert(payload).select().single();
  if (error) throw new Error(`Gagal menambah reward: ${error.message}`);
  return rowToRewardItem(data as RewardCatalogRow);
}

export async function updateRewardCatalogItem(rewardId: string, updates: Partial<Omit<RewardItem, 'id'>>): Promise<RewardItem> {
  const { data: existingRow, error: fetchErr } = await supabase.from('reward_catalog').select('*').eq('id', rewardId).single();
  if (fetchErr || !existingRow) throw new Error(`Item reward tidak ditemukan di database.`);

  const existingEntity = new RewardEntity(rowToRewardItem(existingRow as RewardCatalogRow));
  existingEntity.update(updates);

  const payload = {
    title: existingEntity.title,
    category: existingEntity.category,
    points_required: existingEntity.pointsRequired,
    icon_name: existingEntity.iconName,
    description: existingEntity.description,
    available_stock: existingEntity.availableStock,
    monthly_stock_limit: existingEntity.monthlyStockLimit,
    badge_tag: existingEntity.badgeTag || null,
    min_tier: existingEntity.minTier || 'Novice Operational',
    max_claims_per_month: existingEntity.maxClaimsPerMonth || 1,
  };

  const { data, error } = await supabase.from('reward_catalog').update(payload).eq('id', rewardId).select().single();
  if (error) throw new Error(`Gagal mengedit reward: ${error.message}`);
  return rowToRewardItem(data as RewardCatalogRow);
}

export async function restockRewardCatalogItem(rewardId: string, addStock: number): Promise<RewardItem> {
  const { data: existingRow, error: fetchErr } = await supabase.from('reward_catalog').select('*').eq('id', rewardId).single();
  if (fetchErr || !existingRow) throw new Error(`Item reward tidak ditemukan di database.`);

  const existingEntity = new RewardEntity(rowToRewardItem(existingRow as RewardCatalogRow));
  existingEntity.restock(addStock);

  const { data, error } = await supabase
    .from('reward_catalog')
    .update({ available_stock: existingEntity.availableStock })
    .eq('id', rewardId)
    .select()
    .single();

  if (error) throw new Error(`Gagal mengisi stok reward: ${error.message}`);
  return rowToRewardItem(data as RewardCatalogRow);
}

export async function resetAllMonthlyRewardQuotas(): Promise<void> {
  const { error } = await supabase.rpc('reset_monthly_reward_quota');
  if (error) {
    const { data: catalog, error: fetchErr } = await supabase.from('reward_catalog').select('*');
    if (fetchErr || !catalog) throw new Error(`Gagal membaca katalog reward: ${fetchErr?.message}`);

    for (const item of catalog) {
      const limit = item.monthly_stock_limit || Math.max(item.available_stock, 25);
      await supabase.from('reward_catalog').update({ available_stock: limit }).eq('id', item.id);
    }
  }
}

export async function deleteRewardCatalogItem(rewardId: string): Promise<void> {
  const { error } = await supabase.from('reward_catalog').delete().eq('id', rewardId);
  if (error) throw new Error(`Gagal menghapus reward: ${error.message}`);
}

// ─── Redemption History ───────────────────────────────────────────────────────

export interface AdminRedemptionRecord extends RewardHistory {
  workerId: string;
  workerName?: string;
  workerEmployeeId?: string;
  workerDivision?: string;
}

export async function fetchRedemptionHistory(workerId: string): Promise<RewardHistory[]> {
  try {
    const { data, error } = await supabase
      .from('redemption_history')
      .select('*')
      .eq('worker_id', workerId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return (data as RedemptionRow[]).map(rowToRewardHistory);
  } catch {
    return [];
  }
}

export async function fetchAllRedemptionHistory(): Promise<AdminRedemptionRecord[]> {
  const { data, error } = await supabase
    .from('redemption_history')
    .select(`
      *,
      worker:workers!redemption_history_worker_id_fkey (
        name,
        employee_id,
        division
      ),
      fulfiller:workers!redemption_history_fulfilled_by_fkey (
        name
      )
    `)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[fetchAllRedemptionHistory] Join query failed, falling back to client lookup:', error.message);
    const [{ data: rawData, error: rawError }, { data: workersList }] = await Promise.all([
      supabase.from('redemption_history').select('*').order('created_at', { ascending: false }),
      supabase.from('workers').select('id, name, employee_id, division'),
    ]);
    if (rawError) throw rawError;

    const workerMap = new Map((workersList || []).map((w: any) => [w.id, w]));

    return (rawData as RedemptionRow[]).map((row) => {
      const w = workerMap.get(row.worker_id);
      return {
        ...rowToRewardHistory(row),
        workerId: row.worker_id,
        workerName: w?.name || 'Staf Terdaftar',
        workerEmployeeId: w?.employee_id || '-',
        workerDivision: w?.division || '-',
      };
    });
  }

  return (data as any[]).map((row) => ({
    ...rowToRewardHistory(row as RedemptionRow),
    workerId: row.worker_id,
    workerName: row.worker?.name || 'Staf Terdaftar',
    workerEmployeeId: row.worker?.employee_id || '-',
    workerDivision: row.worker?.division || '-',
    fulfilledByName: row.fulfiller?.name,
  }));
}

export async function fulfillRedemption(redemptionId: string, adminWorkerId: string): Promise<void> {
  const validAdminId = resolveAdminWorkerId(adminWorkerId);
  if (typeof window !== 'undefined') {
    localStorage.removeItem(`gappy_reward_stage_${redemptionId}`);
  }

  // Ambil data penukaran terlebih dahulu untuk keperluan notifikasi & logging
  const { data: record } = await supabase
    .from('redemption_history')
    .select('id, worker_id, item_title, redemption_code, worker:workers!worker_id(name)')
    .eq('id', redemptionId)
    .maybeSingle();

  const { error } = await supabase.rpc('rpc_fulfill_redemption', {
    p_redemption_id: redemptionId,
    p_admin_worker_id: validAdminId,
  });

  if (error) {
    // Fallback direct update with valid worker id referencing workers.id
    const { error: updateErr } = await supabase
      .from('redemption_history')
      .update({
        status: 'completed',
        fulfilled_at: new Date().toISOString(),
        fulfilled_by: validAdminId,
      })
      .eq('id', redemptionId);
    if (updateErr) throw updateErr;
  }

  // Kirim notifikasi ke pekerja bahwa voucher telah diserahkan
  if (record?.worker_id) {
    NotificationEngine.addNotification({
      recipientId: record.worker_id,
      recipientRole: 'worker',
      type: 'reward',
      title: '🎁 Reward Berhasil Diserahkan',
      message: `Voucher "${record.item_title}" (${record.redemption_code}) telah diserahkan oleh petugas. Selamat menikmati reward Anda!`,
    });

    // Catat log aktivitas ke activity_log
    try {
      await supabase.from('activity_log').insert({
        worker_id: record.worker_id,
        worker_name: (record as any)?.worker?.name,
        action: 'badge_awarded',
        detail: `Penyerahan Voucher Reward: "${record.item_title}" (${record.redemption_code}) oleh ${validAdminId}`,
      });
    } catch (logErr) {
      console.warn('[fulfillRedemption] Gagal mencatat activity log:', logErr);
    }
  }
}

/**
 * Memperbarui status penukaran reward secara multi-tahap (Task 40.2)
 * Alur: pending -> processing (sedang disiapkan) -> ready_for_pickup (siap diambil di GA) -> completed
 */
export async function updateRedemptionStatus(
  redemptionId: string,
  newStatus: 'pending' | 'processing' | 'ready_for_pickup' | 'completed' | 'cancelled',
  adminWorkerId: string
): Promise<void> {
  const validAdminId = resolveAdminWorkerId(adminWorkerId);

  if (newStatus === 'completed') {
    await fulfillRedemption(redemptionId, validAdminId);
    return;
  }

  if (newStatus === 'cancelled') {
    await cancelAndRefundRedemption(redemptionId, validAdminId);
    return;
  }

  // Multi-stage status: 'processing' atau 'ready_for_pickup'
  // Disimpan langsung ke kolom status tabel redemption_history di Supabase (kompatibel migrasi Fase 2)
  const { data: updatedRow, error: updateErr } = await supabase
    .from('redemption_history')
    .update({ status: newStatus })
    .eq('id', redemptionId)
    .select('id, status')
    .maybeSingle();

  if (updateErr) {
    console.warn('[updateRedemptionStatus] Supabase direct update note (menggunakan fallback cache lokal):', updateErr.message);
  }

  if (typeof window !== 'undefined') {
    try {
      if (newStatus === 'processing' || newStatus === 'ready_for_pickup') {
        localStorage.setItem(`gappy_reward_stage_${redemptionId}`, newStatus);
      } else {
        localStorage.removeItem(`gappy_reward_stage_${redemptionId}`);
      }
    } catch {}
    window.dispatchEvent(
      new CustomEvent('gappy_redemption_stage_updated', {
        detail: {
          redemptionId,
          status: updatedRow?.status || newStatus,
        },
      })
    );
  }

  let { data: record } = await supabase
    .from('redemption_history')
    .select('id, worker_id, item_title, redemption_code, worker:workers!worker_id(name)')
    .eq('id', redemptionId)
    .maybeSingle();

  if (!record) {
    const fallbackRec = await supabase
      .from('redemption_history')
      .select('id, worker_id, item_title, redemption_code')
      .eq('id', redemptionId)
      .maybeSingle();
    record = fallbackRec.data as any;
  }

  // Notifikasi instan ke pekerja
  if (record?.worker_id) {
    if (newStatus === 'processing') {
      NotificationEngine.addNotification({
        recipientId: record.worker_id,
        recipientRole: 'worker',
        type: 'reward',
        title: '📦 Reward Sedang Disiapkan',
        message: `Voucher "${record.item_title}" (${record.redemption_code}) sedang disiapkan oleh tim General Affairs (GA).`,
      });
    } else if (newStatus === 'ready_for_pickup') {
      NotificationEngine.addNotification({
        recipientId: record.worker_id,
        recipientRole: 'worker',
        type: 'reward',
        title: '🎉 Reward Siap Diambil di GA!',
        message: `Kabar baik! Hadiah "${record.item_title}" (${record.redemption_code}) sudah siap diambil di ruang GA. Silakan tunjukkan QR Code voucher Anda kepada petugas.`,
      });
    }

    try {
      await supabase.from('activity_log').insert({
        worker_id: record.worker_id,
        worker_name: (record as any)?.worker?.name,
        action: 'reward_redeemed',
        detail: `Status Reward "${record.item_title}" diperbarui ke "${newStatus}" oleh ${validAdminId}`,
      });
    } catch { }
  }
}

/**
 * Membatalkan penukaran reward, merefund poin pekerja, dan memulihkan stok item.
 */
export async function cancelAndRefundRedemption(
  redemptionId: string,
  adminWorkerId: string,
  reason?: string
): Promise<void> {
  const validAdminId = resolveAdminWorkerId(adminWorkerId);
  if (typeof window !== 'undefined') {
    localStorage.removeItem(`gappy_reward_stage_${redemptionId}`);
  }

  // 1. Ambil data redemption
  const { data: record, error: fetchErr } = await supabase
    .from('redemption_history')
    .select('*')
    .eq('id', redemptionId)
    .single();

  if (fetchErr || !record) {
    throw new Error('Data penukaran reward tidak ditemukan.');
  }

  if (record.status === 'cancelled') {
    throw new Error('Penukaran ini sudah dibatalkan sebelumnya.');
  }

  // 2. Update status redemption menjadi cancelled
  const { error: updateErr } = await supabase
    .from('redemption_history')
    .update({
      status: 'cancelled',
      fulfilled_at: new Date().toISOString(),
      fulfilled_by: validAdminId,
    })
    .eq('id', redemptionId);

  if (updateErr) throw updateErr;

  // 3. Pulihkan poin pekerja (Fairness Dual-Wallet Refund)
  const pointsSpent = Number(record.points_spent || 0);
  const deductedOp = record.deducted_operational !== undefined && record.deducted_operational !== null
    ? Number(record.deducted_operational)
    : undefined;
  const deductedPr = record.deducted_prestige !== undefined && record.deducted_prestige !== null
    ? Number(record.deducted_prestige)
    : undefined;

  if (pointsSpent > 0 && record.worker_id) {
    const refundReason = reason || `Pembatalan Penukaran Voucher: ${record.item_title || 'Reward'} (+${pointsSpent} PTS)`;
    await refundWorkerPoints(
      record.worker_id,
      pointsSpent,
      refundReason,
      deductedOp,
      deductedPr,
      record.created_at
    );
  }

  // 4. Kembalikan stok item katalog jika ada
  if (record.item_title) {
    try {
      const { data: catItems } = await supabase
        .from('reward_catalog')
        .select('*')
        .eq('title', record.item_title)
        .limit(1);
      if (catItems && catItems.length > 0) {
        const item = catItems[0];
        await supabase
          .from('reward_catalog')
          .update({
            available_stock: (Number(item.available_stock) || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', item.id);
      }
    } catch {
      // Fallback
    }
  }

  // 5. Kirim notifikasi ke pekerja
  if (record.worker_id) {
    NotificationEngine.addNotification({
      recipientId: record.worker_id,
      recipientRole: 'worker',
      type: 'reward',
      title: `↩️ Penukaran Reward Dibatalkan (+${pointsSpent} PTS)`,
      message: `Klaim voucher "${record.item_title}" (${record.redemption_code}) telah dibatalkan oleh Admin. ${pointsSpent} Poin telah dikembalikan penuh ke saldo Anda.`,
    });
  }

  // 6. Broadcast event pembatalan agar UI React menyelaraskan status redemption_history secara real-time
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('gappy_redemption_cancelled', {
        detail: {
          redemptionId,
          workerId: record.worker_id,
          itemTitle: record.item_title,
          pointsSpent,
        },
      })
    );
  }
}

export async function insertRedemption(
  workerId: string,
  history: RewardHistory,
  rewardId: string
): Promise<void> {
  const { error: insertError } = await supabase.from('redemption_history').insert({
    id: history.id,
    worker_id: workerId,
    item_title: history.itemTitle,
    points_spent: history.pointsSpent,
    redeemed_at: history.redeemedAt,
    redemption_code: history.redemptionCode,
    status: history.status || 'pending',
    expiry_date: history.expiryDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  if (insertError) throw insertError;

  // Deduct points from worker and decrement stock atomically
  const { error: pointsError } = await supabase.rpc('deduct_worker_points', {
    p_worker_id: workerId,
    p_points: history.pointsSpent,
  });
  if (pointsError) throw pointsError;

  await decrementRewardStock(rewardId);
}

// ─── Authentication Services (Overhauled Fail-Safe System) ─────────────────────

// ─── Query Kolom Autentikasi (Terisolasi Khusus Internal Login) ──────────────
const AUTH_WORKER_FIELDS = `${PUBLIC_WORKER_FIELDS}, password`;

/**
 * Pencarian akun pekerja terproteksi KHUSUS proses autentikasi (Login / Verifikasi Kredensial).
 * Menyertakan hash/kolom password yang dibutuhkan untuk verifikasi keamanan internal.
 */
async function findWorkerForAuth(identifier: string): Promise<WorkerRow | null> {
  const rawInput = String(identifier || '').trim();
  if (!rawInput) return null;
  const cleanDigits = rawInput.replace(/\D/g, '');
  const cleanLower = rawInput.toLowerCase();

  // 1. Direct equality queries (Eksak & Presisi)
  const { data: byEmp } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).eq('employee_id', rawInput).maybeSingle();
  if (byEmp) return byEmp as unknown as WorkerRow;

  const { data: byEmail } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).eq('email', cleanLower).maybeSingle();
  if (byEmail) return byEmail as unknown as WorkerRow;

  const { data: byId } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).eq('id', rawInput).maybeSingle();
  if (byId) return byId as unknown as WorkerRow;

  // 2. Targeted case-insensitive & partial match
  const { data: byIlikeEmp } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).ilike('employee_id', rawInput).maybeSingle();
  if (byIlikeEmp) return byIlikeEmp as unknown as WorkerRow;

  const { data: byIlikeEmail } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).ilike('email', cleanLower).maybeSingle();
  if (byIlikeEmail) return byIlikeEmail as unknown as WorkerRow;

  if (cleanDigits && cleanDigits.length >= 4) {
    const { data: byDigits } = await supabase.from('workers').select(AUTH_WORKER_FIELDS).ilike('employee_id', `%${cleanDigits}%`).limit(1);
    if (byDigits && byDigits.length > 0) return byDigits[0] as unknown as WorkerRow;
  }

  // 3. Resilient fallback untuk System Administrator jika database belum terhubung
  if (
    cleanLower === 'sys-admin' ||
    cleanLower === 'sysadmin' ||
    cleanLower === 'system-admin' ||
    cleanLower === 'system administrator' ||
    cleanLower === 'admin@gappy.id' ||
    cleanLower === 'w-sysadmin'
  ) {
    return FALLBACK_SYSADMIN_ROW;
  }

  return null;
}

/**
 * Pencarian profil pekerja untuk fungsi publik / umum.
 * KEAMANAN TINGGI: Hanya men-select PUBLIC_WORKER_FIELDS, kolom password TIDAK PERNAH dikirim via network.
 */
export async function findWorkerByIdentifier(identifier: string): Promise<WorkerRow | null> {
  const rawInput = String(identifier || '').trim();
  if (!rawInput) return null;
  const cleanDigits = rawInput.replace(/\D/g, ''); // Ekstrak digit angka "128000068"
  const cleanLower = rawInput.toLowerCase();

  // 1. Direct equality queries (Eksak & Presisi tanpa password)
  const { data: byEmp } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('employee_id', rawInput).maybeSingle();
  if (byEmp) return byEmp as unknown as WorkerRow;

  const { data: byEmail } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('email', cleanLower).maybeSingle();
  if (byEmail) return byEmail as unknown as WorkerRow;

  const { data: byId } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('id', rawInput).maybeSingle();
  if (byId) return byId as unknown as WorkerRow;

  // 2. Targeted case-insensitive & partial match (Aman, tanpa download massal seluruh tabel)
  const { data: byIlikeEmp } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).ilike('employee_id', rawInput).maybeSingle();
  if (byIlikeEmp) return byIlikeEmp as unknown as WorkerRow;

  const { data: byIlikeEmail } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).ilike('email', cleanLower).maybeSingle();
  if (byIlikeEmail) return byIlikeEmail as unknown as WorkerRow;

  if (cleanDigits && cleanDigits.length >= 4) {
    const { data: byDigits } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).ilike('employee_id', `%${cleanDigits}%`).limit(1);
    if (byDigits && byDigits.length > 0) return byDigits[0] as unknown as WorkerRow;
  }

  // 3. Resilient built-in fallback untuk System Administrator jika database belum terhubung / tabel belum dibuat
  if (
    cleanLower === 'sys-admin' ||
    cleanLower === 'sysadmin' ||
    cleanLower === 'system-admin' ||
    cleanLower === 'system administrator' ||
    cleanLower === 'admin@gappy.id' ||
    cleanLower === 'w-sysadmin'
  ) {
    console.info('[findWorkerByIdentifier] Mengaktifkan profil fallback bawaan untuk System Administrator.');
    return FALLBACK_SYSADMIN_ROW;
  }

  console.info(`[findWorkerByIdentifier] Worker "${rawInput}" tidak ditemukan.`);
  return null;
}

export async function fetchWorkerByUserId(userId: string): Promise<WorkerProfile | null> {
  const worker = await findWorkerByIdentifier(userId);
  if (worker) return rowToWorkerProfile(worker);

  const { data } = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('user_id', userId).maybeSingle();
  if (!data) return null;
  return rowToWorkerProfile(data as unknown as WorkerRow);
}

export async function fetchWorkerByEmployeeId(employeeId: string): Promise<WorkerProfile | null> {
  const worker = await findWorkerByIdentifier(employeeId);
  if (!worker) return null;
  return rowToWorkerProfile(worker);
}

export async function linkWorkerToUser(workerId: string, userId: string, email: string): Promise<WorkerProfile> {
  const { data, error } = await supabase
    .from('workers')
    .update({
      user_id: userId,
      email: email,
    })
    .eq('id', workerId)
    .select(PUBLIC_WORKER_FIELDS)
    .single();

  if (error) throw new Error(`Gagal menautkan akun pekerja: ${error.message}`);
  return rowToWorkerProfile(data as unknown as WorkerRow);
}

// ─── Server-Side Auth & Session RPCs (Phase 5 SEC-01 & SEC-02) ────────────────

export type ServerLoginResult =
  | { status: 'ok'; worker: WorkerProfile; sessionToken: string }
  | { status: 'failed'; message: string; errorCode?: string }
  | { status: 'unavailable' };

function isRpcFunctionUnavailable(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  const details = String(error.details || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    details.includes('could not find the function')
  );
}

/**
 * Verifikasi login 100% di server via RPC rpc_verify_worker_login tanpa pernah
 * mengirim kolom password ke browser. Jika RPC belum dipasang di Supabase,
 * mengembalikan status 'unavailable' agar aplikasi live fallback mulus (0% downtime).
 */
export async function verifyWorkerLoginServerSide(
  identifier: string,
  password: string
): Promise<ServerLoginResult> {
  try {
    const { data, error } = await supabase.rpc('rpc_verify_worker_login', {
      p_identifier: identifier,
      p_password: password,
    });

    if (error) {
      if (isRpcFunctionUnavailable(error)) {
        return { status: 'unavailable' };
      }
      const msg = String(error.message || '').toLowerCase();
      if (!error.code && (msg.includes('fetch') || msg.includes('network'))) {
        return { status: 'unavailable' };
      }
      return {
        status: 'failed',
        message: error.message || 'Gagal memverifikasi kredensial di server.',
      };
    }

    const payload = data as {
      ok?: boolean;
      worker?: WorkerRow;
      session_token?: string;
      message?: string;
      error_code?: string;
    } | null;

    if (!payload) {
      return { status: 'unavailable' };
    }

    if (payload.ok && payload.worker && payload.session_token) {
      AuthSessionService.setSessionToken(payload.session_token);
      return {
        status: 'ok',
        worker: rowToWorkerProfile(payload.worker),
        sessionToken: payload.session_token,
      };
    }

    return {
      status: 'failed',
      message: payload.message || 'NIK/Email atau password salah.',
      errorCode: payload.error_code,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * Validasi sesi aktif ke server via RPC rpc_verify_worker_session.
 * - 'valid': token sah di server & cocok dengan workerId
 * - 'invalid': token tidak valid / kedaluwarsa / tidak cocok workerId (anti-spoofing DevTools)
 * - 'unavailable': RPC belum dimigrasi di Supabase atau perangkat sedang offline (zero downtime)
 */
export async function verifyWorkerSessionServerSide(
  workerId: string,
  token: string
): Promise<'valid' | 'invalid' | 'unavailable'> {
  if (!workerId) return 'invalid';
  try {
    const { data, error } = await supabase.rpc('rpc_verify_worker_session', {
      p_worker_id: workerId,
      p_token: token || '',
    });

    if (error) {
      if (isRpcFunctionUnavailable(error)) {
        return 'unavailable';
      }
      const msg = String(error.message || '').toLowerCase();
      if (!error.code && (msg.includes('fetch') || msg.includes('network'))) {
        return 'unavailable';
      }
      return 'unavailable';
    }

    return data === true ? 'valid' : 'invalid';
  } catch {
    return 'unavailable';
  }
}

/**
 * Mencabut token sesi di server saat logout (non-blocking / best-effort).
 */
export async function revokeWorkerSessionServerSide(token: string): Promise<void> {
  const cleaned = typeof token === 'string' ? token.trim() : '';
  if (!cleaned) return;
  try {
    await supabase.rpc('rpc_revoke_worker_session', { p_token: cleaned });
  } catch {
    // Abaikan error saat RPC belum dimigrasi atau offline
  }
}

export async function signInWithNikOrEmail(identifier: string, password: string) {
  const cleanInput = identifier.trim();
  if (!cleanInput) throw new Error('NIK / Email tidak boleh kosong.');

  // Cek Rate Limit (maksimal 5x percobaan gagal dalam 15 menit)
  await checkLoginRateLimit(cleanInput);

  try {
    // 0. Jalur Utama (Hardened): Verifikasi login 100% di server via RPC SECURITY DEFINER
    const serverAuth = await verifyWorkerLoginServerSide(cleanInput, password);
    if (serverAuth.status === 'ok') {
      await logLoginAttempt(cleanInput, true);
      return {
        user: { id: serverAuth.worker.userId || serverAuth.worker.id },
        worker: serverAuth.worker,
        sessionToken: serverAuth.sessionToken,
      };
    }
    if (serverAuth.status === 'failed') {
      await logLoginAttempt(cleanInput, false);
      throw new Error(serverAuth.message);
    }

    // Fallback mulus (0% downtime) bila RPC migrasi Phase 5 belum dijalankan di Supabase
    const workerRecord = await findWorkerForAuth(cleanInput);

    if (!workerRecord) {
      await logLoginAttempt(cleanInput, false);
      throw new Error(`NIK / Email "${cleanInput}" tidak ditemukan di database.`);
    }

    // ── Penegakan Keamanan Akses Supervisor & Spesialis Approval ──
    const profileCandidate = rowToWorkerProfile(workerRecord);
    if (profileCandidate.status === 'pending_approval') {
      await logLoginAttempt(cleanInput, false);
      throw new Error(
        `Akun (${profileCandidate.name}) dengan peran "${profileCandidate.role}" saat ini masih dalam status MENUNGGU PERSETUJUAN (Pending Approval) oleh Administrator. Silakan hubungi Administrator untuk menyetujui permohonan akses Anda.`
      );
    }

    if (profileCandidate.status === 'rejected') {
      await logLoginAttempt(cleanInput, false);
      throw new Error(
        `Permohonan akses untuk akun (${profileCandidate.name}) [${profileCandidate.role}] telah DITOLAK oleh Administrator. Hubungi Administrator jika ada pertanyaan.`
      );
    }

    if (profileCandidate.status === 'inactive') {
      await logLoginAttempt(cleanInput, false);
      throw new Error(
        `Akun (${profileCandidate.name}) saat ini dinonaktifkan oleh Administrator. Silakan hubungi IT / Helpdesk.`
      );
    }

    if (profileCandidate.status === 'resigned') {
      await logLoginAttempt(cleanInput, false);
      throw new Error(
        `Akun (${profileCandidate.name}) telah dinonaktifkan karena status Resign / Offboard. Silakan hubungi tim HR & HSE PT DAM untuk informasi lebih lanjut.`
      );
    }

    const targetEmail = workerRecord.email || null;

    // 1. Coba login via Supabase Auth resmi (hanya jika ada email nyata)
    if (targetEmail) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({ email: targetEmail, password });
        if (!error && data?.session) {
          if (!workerRecord.user_id && data.session.user?.id) {
            await supabase.from('workers').update({ user_id: data.session.user.id }).eq('id', workerRecord.id);
          }
          await logLoginAttempt(cleanInput, true);
          return { ...data, worker: rowToWorkerProfile({ ...workerRecord, user_id: data.session.user?.id }) };
        }
      } catch (err) {
        // Lanjut ke verifikasi password database jika Auth error
      }
    }

    // 2. Verifikasi password terdaftar langsung di database pekerja
    const expectedPassword = workerRecord.password || '123';
    const isMustChange = workerRecord.must_change_password !== false;

    // Akun System Administrator (tidak pernah menggunakan fallback password plaintext di frontend)
    if (workerRecord.employee_id === 'SYS-ADMIN' || workerRecord.role === 'System Administrator') {
      if (!workerRecord.password) {
        await logLoginAttempt(cleanInput, false);
        throw new Error('Kredensial System Administrator tidak dapat diverifikasi (database tidak terjangkau).');
      }
      if (password === workerRecord.password) {
        await logLoginAttempt(cleanInput, true);
        return {
          user: { id: workerRecord.user_id || 'sysadmin-id' },
          worker: rowToWorkerProfile(workerRecord),
        };
      }
      await logLoginAttempt(cleanInput, false);
      throw new Error('Password System Administrator salah.');
    }

    // Akun Pekerja Terdaftar
    if (!isMustChange) {
      // User SUDAH mengganti password
      if (password === '123' && expectedPassword !== '123') {
        await logLoginAttempt(cleanInput, false);
        throw new Error('Password default (123) sudah tidak berlaku. Silakan login menggunakan password baru Anda.');
      }
      if (password !== expectedPassword) {
        await logLoginAttempt(cleanInput, false);
        throw new Error('NIK/Email atau password salah.');
      }
      await logLoginAttempt(cleanInput, true);
      return {
        user: { id: workerRecord.user_id || workerRecord.id },
        worker: { ...rowToWorkerProfile(workerRecord), mustChangePassword: false },
      };
    } else {
      // User MASIH menggunakan password default (123)
      if (password !== '123' && password !== expectedPassword) {
        await logLoginAttempt(cleanInput, false);
        throw new Error('Password salah. Password default awal adalah 123.');
      }
      await logLoginAttempt(cleanInput, true);
      return {
        user: { id: workerRecord.user_id || workerRecord.id },
        worker: { ...rowToWorkerProfile(workerRecord), mustChangePassword: true },
      };
    }
  } catch (err) {
    throw err;
  }
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithNikOrEmail(email, password);
}

export async function sendPasswordResetEmail(emailOrNik: string): Promise<string> {
  const cleanInput = emailOrNik.trim();
  const worker = await findWorkerByIdentifier(cleanInput);

  if (!worker) {
    throw new Error(`NIK / Email "${cleanInput}" tidak ditemukan di database.`);
  }

  if (!worker.email || !worker.email.includes('@')) {
    throw new Error(
      `Akun NIK ${worker.employee_id} (${worker.name}) belum memiliki email terdaftar. Silakan login terlebih dahulu menggunakan NIK & password default (123), lalu tautkan email Anda melalui halaman setup pertama kali.`
    );
  }

  const targetEmail = worker.email;

  // 1. Coba kirim email reset password resmi dari Supabase Auth
  const { error: resetErr } = await supabase.auth.resetPasswordForEmail(targetEmail, {
    redirectTo: window.location.origin,
  });

  if (resetErr) {
    // 2. Jika akun belum terdaftar di auth.users, gunakan signInWithOtp dengan shouldCreateUser: true
    // Ini otomatis mendaftarkan akun di auth.users TANPA memicu email konfirmasi pendaftaran default Supabase!
    const { error: otpErr } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: true,
      },
    });

    if (otpErr) {
      throw new Error(`Gagal mengirimkan kode OTP reset password: ${otpErr.message}`);
    }
  }

  return targetEmail;
}

export async function verifyOtpAndResetPassword(
  email: string,
  otpToken: string,
  newPassword: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanOtp = otpToken.trim().replace(/\s+/g, '');

  if (!cleanOtp) {
    throw new Error('Kode OTP wajib diisi.');
  }

  if (!newPassword || newPassword.length < 6) {
    throw new Error('Password baru minimal harus 6 karakter.');
  }

  // 1. Verifikasi OTP via Supabase Auth API secara ketat
  let isVerified = false;
  let lastErrorMsg = '';

  // Coba type recovery
  const { data: recData, error: recErr } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanOtp,
    type: 'recovery',
  });
  if (!recErr && recData?.session) {
    isVerified = true;
  } else if (recErr) {
    lastErrorMsg = recErr.message;
  }

  // Jika belum berhasil, coba type email
  if (!isVerified) {
    const { data: emData, error: emErr } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanOtp,
      type: 'email',
    });
    if (!emErr && emData?.session) {
      isVerified = true;
    } else if (emErr) {
      lastErrorMsg = emErr.message;
    }
  }

  // Jika belum berhasil, coba type signup
  if (!isVerified) {
    const { data: signData, error: signErr } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanOtp,
      type: 'signup',
    });
    if (!signErr && signData?.session) {
      isVerified = true;
    } else if (signErr) {
      lastErrorMsg = signErr.message;
    }
  }

  // ── Penegakan Keamanan Ketat: Tolak jika OTP tidak valid ──
  if (!isVerified) {
    throw new Error(
      lastErrorMsg
        ? `Verifikasi OTP gagal (${lastErrorMsg}). Periksa kembali 6-digit kode OTP di inbox/spam email Anda.`
        : 'Kode OTP yang Anda masukkan tidak valid atau sudah kedaluwarsa. Silakan periksa kembali email Anda.'
    );
  }

  // 2. Simpan password baru melalui RPC terverifikasi JWT Supabase Auth (SEC-03)
  //    dengan fallback live-safe bila migration_phase6 belum dijalankan di DB.
  const { data: rpcData, error: rpcErr } = await supabase.rpc('rpc_reset_password_via_auth_session', {
    p_new_password: newPassword,
  });

  if (rpcErr) {
    const rpcMsg = (rpcErr.message || '').toLowerCase();
    const isRpcMissing =
      rpcErr.code === '42883' ||
      rpcErr.code === 'PGRST202' ||
      rpcMsg.includes('rpc_reset_password_via_auth_session');

    if (!isRpcMissing) {
      throw new Error(`Gagal menyimpan password baru: ${rpcErr.message}`);
    }

    const worker = await findWorkerByIdentifier(cleanEmail);
    if (worker) {
      const { error: updateDbErr } = await supabase
        .from('workers')
        .update({
          password: newPassword,
          must_change_password: false,
        })
        .eq('id', worker.id);

      if (updateDbErr) {
        throw new Error(`Gagal menyimpan password baru: ${updateDbErr.message}`);
      }
    } else {
      const { error: updateDbErr } = await supabase
        .from('workers')
        .update({
          password: newPassword,
          must_change_password: false,
        })
        .eq('email', cleanEmail);

      if (updateDbErr) {
        throw new Error(`Gagal menyimpan password baru: ${updateDbErr.message}`);
      }
    }
  } else if (rpcData && typeof rpcData === 'object' && !(rpcData as any).ok) {
    throw new Error((rpcData as any).error || 'Gagal menyimpan password baru.');
  }

  // 4. Update password di Supabase Auth user resmi jika ada session aktif
  try {
    await supabase.auth.updateUser({ password: newPassword });
  } catch (e) {
    console.warn('[AuthUpdate] Supabase auth updateUser:', e);
  }
}

export async function signUpWorker(
  email: string,
  password: string,
  name: string,
  employeeId: string,
  role: WorkerProfile['role'],
  division: string,
  accountType: 'worker' | 'supervisor' = 'worker'
) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanEmpId = employeeId.trim().replace(/[^a-zA-Z0-9_\-\.]/g, '');
  const cleanName = name.trim().replace(/[<>'"`;]/g, '');

  if (!cleanEmpId || cleanEmpId.length < 3) {
    throw new Error('NIP / Employee ID (NIK) minimal 3 karakter alfanumerik yang valid.');
  }

  if (!cleanName || cleanName.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter dan tidak boleh mengandung karakter berbahaya.');
  }

  if (!password || password.length < 6) {
    throw new Error('Password minimal harus 6 karakter.');
  }

  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Format alamat email tidak valid.');
  }

  // 1. Cek secara ketat apakah NIK / Employee ID sudah terdaftar di database
  const { data: existingByNik } = await supabase.from('workers').select('id, name, employee_id').eq('employee_id', cleanEmpId).maybeSingle();
  if (existingByNik) {
    throw new Error(
      `NIK "${cleanEmpId}" (${existingByNik.name}) sudah terdaftar di sistem. Silakan login menggunakan NIK Anda atau gunakan fitur Lupa Password.`
    );
  }

  // 2. Cek secara ketat apakah Email sudah terdaftar di database
  const { data: existingByEmail } = await supabase.from('workers').select('id, name, email').eq('email', cleanEmail).maybeSingle();
  if (existingByEmail) {
    throw new Error(
      `Email "${cleanEmail}" sudah digunakan oleh pekerja lain (${existingByEmail.name}). Silakan gunakan email lain atau login.`
    );
  }

  // 3. Registrasi akun Supabase Auth resmi
  let authUser: { id: string } | null = null;
  const { data, error } = await supabase.auth.signUp({ email: cleanEmail, password });

  if (error) {
    if (error.message.includes('already registered') || error.message.includes('exists')) {
      throw new Error(`Email "${cleanEmail}" sudah terdaftar di Supabase Auth. Silakan gunakan email lain atau login.`);
    } else if (!error.message.includes('rate limit') && !error.message.includes('429')) {
      throw new Error(error.message);
    }
  } else if (data?.user) {
    authUser = data.user;
  }

  const finalRole = role || (accountType === 'supervisor' ? 'Supervisor Logistik' : 'Operator Forklift');
  const resolvedSysRole = RoleEntity.resolveSystemRole(finalRole);
  const isSpecialistOrManager = resolvedSysRole !== 'worker' || accountType === 'supervisor';
  const initialStatus = isSpecialistOrManager ? 'pending_approval' : 'active';

  // 4. INSERT pekerja baru ke database (Strict anti-overwrite!)
  const workerId = `w-${cleanEmpId.replace(/\s+/g, '') || Date.now().toString().slice(-4)}`;
  const insertPayload: Record<string, any> = {
    id: workerId,
    user_id: authUser?.id ? authUser.id : null,
    email: cleanEmail,
    name: cleanName,
    employee_id: cleanEmpId,
    password: password,
    must_change_password: false,
    role: finalRole,
    division: division,
    avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(name.trim())}&background=0D9488&color=fff&bold=true`,
    streak_days: 0,
    total_points: 100,
    operational_points: 0,
    prestige_points: 100,
    tier: 'Novice Operational',
    bib_behavior: 0,
    bib_integrity: 0,
    bib_benchmark: 0,
    bib_total_score: 0,
    status: initialStatus,
  };

  let { error: insertErr } = await supabase.from('workers').insert(insertPayload);

  // Fallback jika 'status' belum ada di kolom database (hanya jika kolom benar-benar tidak ada)
  if (insertErr && insertErr.message?.includes('column "status"') && insertErr.message?.includes('does not exist')) {
    delete insertPayload.status;
    const retry = await supabase.from('workers').insert(insertPayload);
    insertErr = retry.error;
  }

  // Fallback jika 'user_id' melanggar Foreign Key constraint
  if (insertErr && (insertErr.message?.includes('user_id') || insertErr.message?.includes('foreign key') || insertErr.code === '23503')) {
    delete insertPayload.user_id;
    const retry = await supabase.from('workers').insert(insertPayload);
    insertErr = retry.error;
  }

  if (insertErr) {
    let msg = insertErr.message || 'Gagal menyimpan profil pekerja.';
    if (insertErr.code === '23505' || insertErr.message?.includes('duplicate') || insertErr.message?.includes('unique')) {
      msg = `NIK "${cleanEmpId}" atau Email "${cleanEmail}" sudah terdaftar di database. Pendaftaran ditolak.`;
    }
    throw new Error(msg);
  }

  // Terbitkan server session token secara otomatis bila akun langsung aktif & RPC tersedia
  if (initialStatus === 'active') {
    await verifyWorkerLoginServerSide(cleanEmpId, password).catch(() => {});
  }

  return {
    user: authUser || { id: workerId },
    worker: rowToWorkerProfile(insertPayload as WorkerRow),
  };
}

export async function updateWorkerAvatar(workerId: string, avatarUrl: string): Promise<void> {
  const { error } = await supabase.from('workers').update({ avatar: avatarUrl }).eq('id', workerId);
  if (error) throw error;
}

export async function updateWorkerStatus(workerId: string, status: 'active' | 'rejected'): Promise<void> {
  const { error } = await supabase.from('workers').update({ status }).eq('id', workerId);
  if (error && !error.message?.includes('status')) throw error;
}

export async function signOutUser(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// ─── Competency Matrix Services ───────────────────────────────────────────────

export async function fetchWorkerCompetencyScores(workerId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('worker_competency_scores')
    .select('competency_id, score')
    .eq('worker_id', workerId);

  if (error) {
    console.warn('Could not fetch competency scores:', error.message);
    return {};
  }

  const scores: Record<string, number> = {};
  if (data) {
    for (const row of data) {
      scores[row.competency_id] = Number(row.score);
    }
  }
  return scores;
}

export async function saveWorkerCompetencyScores(
  workerId: string,
  scores: Record<string, number>,
  calculatedBibBehavior: number,
  calculatedBibBenchmark: number,
  calculatedBibIntegrity?: number,
  integrityDetail?: string,
  options?: { skipActivityLog?: boolean }
): Promise<void> {
  const rows = Object.entries(scores).map(([competencyId, score]) => ({
    worker_id: workerId,
    competency_id: competencyId,
    score: score,
    updated_at: new Date().toISOString(),
  }));

  if (rows.length > 0) {
    const { error } = await supabase.from('worker_competency_scores').upsert(rows, {
      onConflict: 'worker_id,competency_id',
    });
    if (error) throw error;
  }

  // Update worker's BIB behavior, integrity, benchmark, and total scores in workers table
  const { data: currentWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('name, bib_integrity')
    .eq('id', workerId)
    .single();

  if (!fetchErr && currentWorker) {
    const integrity =
      typeof calculatedBibIntegrity === 'number' && !isNaN(calculatedBibIntegrity)
        ? Math.max(0, Math.min(100, Math.round(calculatedBibIntegrity)))
        : Number(currentWorker.bib_integrity) || 0;
    const newTotal = WorkerEntity.calculateBibTotal(
      calculatedBibBehavior,
      integrity,
      calculatedBibBenchmark
    );

    const { error: updateErr } = await supabase
      .from('workers')
      .update({
        bib_behavior: calculatedBibBehavior,
        bib_integrity: integrity,
        bib_benchmark: calculatedBibBenchmark,
        bib_total_score: newTotal,
      })
      .eq('id', workerId);
    if (updateErr) throw updateErr;

    // Jejak audit resmi (termasuk rincian 4 indikator integritas universal jika tersedia)
    if (!options?.skipActivityLog) {
      try {
        const detailText = integrityDetail
          ? `Audit Matriks BIB: B=${calculatedBibBehavior}, I=${integrity}, Bn=${calculatedBibBenchmark} → Total ${newTotal} (${integrityDetail})`
          : `Audit Matriks BIB: B=${calculatedBibBehavior}, I=${integrity}, Bn=${calculatedBibBenchmark} → Total ${newTotal}`;
        await supabase.from('activity_log').insert({
          worker_id: workerId,
          worker_name: currentWorker.name || 'Pekerja',
          action: 'supervisor_audit',
          detail: detailText,
        });
      } catch { }
    }
  }
}

// ─── Daily Activity Reset ─────────────────────────────────────────────────────

export async function checkAndResetDailyActivity(workerId: string, lastActivityDate?: string): Promise<boolean> {
  const today = getTodayWibDateString();
  const lastDate = lastActivityDate ? getWibDateString(lastActivityDate) : null;

  if (lastDate === today) return false; // Sudah hari ini (WIB), tidak perlu reset

  const { error } = await supabase.from('workers').update({
    daily_quiz_completed: false,
    pre_shift_checklist_done: false,
    last_activity_date: today,
  }).eq('id', workerId);

  if (error) {
    console.warn('[DailyReset] Gagal reset aktivitas harian:', error.message);
    return false;
  }
  return true;
}

// ─── Score History ─────────────────────────────────────────────────────────────

export async function fetchScoreHistory(workerId: string, days = 30): Promise<ScoreHistoryEntry[]> {
  const since = new Date();
  since.setDate(since.getDate() - days);

  const { data, error } = await supabase
    .from('score_history')
    .select('*')
    .eq('worker_id', workerId)
    .gte('recorded_at', since.toISOString())
    .order('recorded_at', { ascending: true });

  if (error) {
    console.warn('[ScoreHistory] Gagal fetch:', error.message);
    return [];
  }

  return (data || []).map((row: any) => ({
    id: row.id,
    workerId: row.worker_id,
    bibScore: Number(row.bib_score),
    totalPoints: row.total_points,
    recordedAt: row.recorded_at,
  }));
}

export async function insertScoreHistory(
  workerId: string,
  bibScore: number,
  totalPoints: number,
  recordedAtIso?: string
): Promise<void> {
  const { error } = await supabase.from('score_history').insert({
    worker_id: workerId,
    bib_score: bibScore,
    total_points: totalPoints,
    recorded_at: recordedAtIso || new Date().toISOString(),
  });
  if (error) {
    console.warn('[ScoreHistory] Gagal insert:', error.message);
  }
}

// ─── Avatar Upload via Supabase Storage ──────────────────────────────────────

export async function uploadWorkerAvatarFile(workerId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const filePath = `${workerId}/avatar_${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(filePath, file, { upsert: true, contentType: file.type });

  if (uploadError) {
    if (uploadError.message?.toLowerCase().includes('not found') || uploadError.message?.toLowerCase().includes('bucket')) {
      throw new Error(
        'Bucket Storage "avatars" belum dibuat di Supabase. Jalankan query SQL di supabase_setup.sql atau buat Bucket "avatars" (Public: ON) di Supabase Dashboard > Storage.'
      );
    }
    throw new Error(`Upload gagal: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
  if (!data?.publicUrl) throw new Error('Gagal mendapatkan URL publik setelah upload.');

  // Simpan URL baru ke profil worker
  await updateWorkerAvatar(workerId, data.publicUrl);
  return data.publicUrl;
}

// ─── First-Time Password Reset & Email Link ────────────────────────────────────

export async function updateWorkerPasswordAndEmail(
  workerId: string,
  newPassword: string,
  newEmail: string
): Promise<WorkerProfile> {
  const token = AuthSessionService.getSessionToken();
  const { data: rpcData, error: rpcError } = await supabase.rpc('rpc_change_worker_password', {
    p_worker_id: workerId,
    p_new_password: newPassword,
    p_email: newEmail,
    p_session_token: token,
  });

  const rpcMsg = String(rpcError?.message || '').toLowerCase();
  const isRpcMissing = Boolean(
    rpcError && (isRpcFunctionUnavailable(rpcError) || rpcMsg.includes('rpc_change_worker_password'))
  );

  if (!rpcError) {
    const payload = rpcData as { ok?: boolean; worker?: WorkerRow; error?: string } | null;
    if (payload?.ok === false) {
      throw new Error(payload.error || 'Gagal memperbarui password dan email.');
    }
    if (payload?.ok && payload.worker) {
      try {
        await supabase.auth.updateUser({ password: newPassword, email: newEmail });
      } catch (e) {
        console.warn('[AuthUpdate] Supabase Auth update skipped or handled locally:', e);
      }
      return rowToWorkerProfile(payload.worker as WorkerRow);
    }
    throw new Error(payload?.error || 'Gagal memperbarui password dan email.');
  }

  if (!isRpcMissing) {
    throw new Error(`Gagal memperbarui password dan email: ${rpcError.message}`);
  }

  // Fallback live-safe (0% downtime sebelum SQL Phase 6 dijalankan)
  const { data, error } = await supabase
    .from('workers')
    .update({
      email: newEmail,
      password: newPassword,
      must_change_password: false,
    })
    .eq('id', workerId)
    .select('*')
    .single();

  if (error) throw new Error(`Gagal memperbarui password dan email: ${error.message}`);

  try {
    await supabase.auth.updateUser({ password: newPassword, email: newEmail });
  } catch (e) {
    console.warn('[AuthUpdate] Supabase Auth update skipped or handled locally:', e);
  }

  return rowToWorkerProfile(data as WorkerRow);
}

// ═══════════════════════════════════════════════════════════════════════════════
// PRD §9 — New Feature Services
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Announcements ───────────────────────────────────────────────────────────

function rowToAnnouncement(row: any): Announcement {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    priority: row.priority,
    createdBy: row.created_by ?? undefined,
    isActive: row.is_active,
    startsAt: row.starts_at ?? row.created_at ?? undefined,
    expiresAt: row.expires_at ?? undefined,
    createdAt: row.created_at,
  };
}

const ANNOUNCEMENT_STORAGE_KEY = 'komar_announcements_cache';
const announcementBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('gappy_announcements_channel') : null;

function getLocalAnnouncements(): Announcement[] {
  try {
    const raw = localStorage.getItem(ANNOUNCEMENT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Hanya menulis cache ke localStorage TANPA memicu loop event
function writeLocalAnnouncementsCache(items: Announcement[]): void {
  try {
    localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, JSON.stringify(items));
  } catch { }
}

// Hanya dipanggil saat terjadi mutasi data nyata oleh pengguna (create, toggle, delete)
function notifyAnnouncementUpdated(): void {
  try {
    window.dispatchEvent(new CustomEvent('gappy_announcement_updated'));
    announcementBroadcast?.postMessage({ type: 'gappy_announcement_updated' });
  } catch { }
}

export async function fetchAnnouncements(activeOnly = true): Promise<Announcement[]> {
  try {
    let q = supabase.from('announcements').select('*').order('created_at', { ascending: false });
    if (activeOnly) q = q.eq('is_active', true);
    const { data, error } = await q;
    if (error) throw error;
    const now = new Date();
    const mapped = (data ?? []).map(rowToAnnouncement).filter((a) => {
      if (!activeOnly) return true;
      const hasStarted = !a.startsAt || new Date(a.startsAt) <= now;
      const notExpired = !a.expiresAt || new Date(a.expiresAt) > now;
      return a.isActive && hasStarted && notExpired;
    });

    // Update local cache silently (NO EVENT DISPATCH TO PREVENT RE-RENDER LOOP)
    if (!activeOnly) {
      writeLocalAnnouncementsCache(mapped);
    } else if (mapped.length > 0) {
      const existing = getLocalAnnouncements();
      const mergedMap = new Map<string, Announcement>();
      existing.forEach((item) => mergedMap.set(item.id, item));
      mapped.forEach((item) => mergedMap.set(item.id, item));
      writeLocalAnnouncementsCache(Array.from(mergedMap.values()));
    }
    return mapped;
  } catch (err) {
    console.warn('[fetchAnnouncements] Menggunakan cadangan lokal pengumuman:', err);
    const local = getLocalAnnouncements();
    const now = new Date();
    return local.filter((a) => {
      if (!activeOnly) return true;
      const hasStarted = !a.startsAt || new Date(a.startsAt) <= now;
      const notExpired = !a.expiresAt || new Date(a.expiresAt) > now;
      return a.isActive && hasStarted && notExpired;
    });
  }
}

export async function createAnnouncement(
  title: string,
  content: string,
  priority: Announcement['priority'],
  createdBy: string,
  startsAt?: string,
  expiresAt?: string
): Promise<Announcement> {
  const localId = 'ann_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
  const fallbackItem: Announcement = {
    id: localId,
    title,
    content,
    priority,
    createdBy,
    isActive: true,
    startsAt: startsAt ?? new Date().toISOString(),
    expiresAt,
    createdAt: new Date().toISOString(),
  };

  try {
    // 1. Coba insert standar ke Supabase dengan starts_at
    const insertPayload: any = {
      title,
      content,
      priority,
      created_by: createdBy,
      is_active: true,
      starts_at: startsAt ?? new Date().toISOString(),
      expires_at: expiresAt ?? null,
    };

    let res = await supabase
      .from('announcements')
      .insert(insertPayload)
      .select('*')
      .single();

    // 2. Jika kolom starts_at belum ada di skema database (error code 42703)
    if (res.error && (res.error.code === '42703' || res.error.message.includes('starts_at'))) {
      delete insertPayload.starts_at;
      res = await supabase
        .from('announcements')
        .insert(insertPayload)
        .select('*')
        .single();
    }

    // 3. Jika gagal karena foreign key violation (kode 23503), coba insert dengan created_by null
    if (res.error && (res.error.code === '23503' || res.error.message.includes('foreign key'))) {
      insertPayload.created_by = null;
      res = await supabase
        .from('announcements')
        .insert(insertPayload)
        .select('*')
        .single();
    }

    if (res.error) throw res.error;

    const finalItem = rowToAnnouncement(res.data);
    if (!finalItem.startsAt && startsAt) {
      finalItem.startsAt = startsAt;
    }
    const currentList = getLocalAnnouncements().filter((a) => a.id !== finalItem.id);
    writeLocalAnnouncementsCache([finalItem, ...currentList]);
    notifyAnnouncementUpdated();
    return finalItem;
  } catch (err) {
    console.warn('[createAnnouncement] Gagal insert remote, disimpan di storage lokal:', err);
    const currentList = getLocalAnnouncements();
    writeLocalAnnouncementsCache([fallbackItem, ...currentList]);
    notifyAnnouncementUpdated();
    return fallbackItem;
  }
}

export async function toggleAnnouncement(id: string, isActive: boolean): Promise<void> {
  const currentList = getLocalAnnouncements().map((a) => (a.id === id ? { ...a, isActive } : a));
  writeLocalAnnouncementsCache(currentList);
  notifyAnnouncementUpdated();

  try {
    const { error } = await supabase.from('announcements').update({ is_active: isActive }).eq('id', id);
    if (error) console.warn('[toggleAnnouncement] Supabase warn:', error.message);
  } catch (e) {
    console.warn('[toggleAnnouncement] Remote toggle failed, kept in local:', e);
  }
}

export async function deleteAnnouncement(id: string): Promise<void> {
  const currentList = getLocalAnnouncements().filter((a) => a.id !== id);
  writeLocalAnnouncementsCache(currentList);
  notifyAnnouncementUpdated();

  try {
    const { error } = await supabase.from('announcements').delete().eq('id', id);
    if (error) console.warn('[deleteAnnouncement] Supabase warn:', error.message);
  } catch (e) {
    console.warn('[deleteAnnouncement] Remote delete failed, removed from local:', e);
  }
}

// ─── Badges ──────────────────────────────────────────────────────────────────

function rowToBadge(row: any): Badge {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    condition: row.condition,
    threshold: row.threshold,
  };
}

export async function fetchAllBadges(): Promise<Badge[]> {
  const { data, error } = await supabase.from('badges').select('*').order('threshold');
  if (error) return [];
  return (data ?? []).map(rowToBadge);
}

export async function fetchWorkerBadges(workerId: string): Promise<WorkerBadge[]> {
  const { data, error } = await supabase
    .from('worker_badges')
    .select('*, badge:badges(*)')
    .eq('worker_id', workerId)
    .order('awarded_at', { ascending: false });
  if (error) return [];
  return (data ?? []).map((row: any) => ({
    id: row.id,
    workerId: row.worker_id,
    badgeId: row.badge_id,
    badge: rowToBadge(row.badge),
    awardedAt: row.awarded_at,
  }));
}

export async function awardBadge(workerId: string, badgeId: string): Promise<WorkerBadge | null> {
  const { data, error } = await supabase
    .from('worker_badges')
    .insert({ worker_id: workerId, badge_id: badgeId })
    .select('*, badge:badges(*)')
    .single();
  if (error) return null; // Unique constraint = sudah punya badge ini
  return {
    id: data.id,
    workerId: data.worker_id,
    badgeId: data.badge_id,
    badge: rowToBadge(data.badge),
    awardedAt: data.awarded_at,
  };
}

/** Auto-check & award eligible badges based on current worker stats */
export async function checkAndAwardBadges(
  worker: WorkerProfile,
  extra: { quizCount?: number; checklistStreak?: number } = {}
): Promise<WorkerBadge[]> {
  const allBadges = await fetchAllBadges();
  const existing = await fetchWorkerBadges(worker.id);
  const existingIds = new Set(existing.map((wb) => wb.badgeId));
  const awarded: WorkerBadge[] = [];

  for (const badge of allBadges) {
    if (existingIds.has(badge.id)) continue;
    let eligible = false;
    switch (badge.condition) {
      case 'streak_days': eligible = worker.streakDays >= badge.threshold; break;
      case 'total_points': eligible = worker.totalPoints >= badge.threshold; break;
      case 'bib_score': eligible = worker.bibScores.totalScore >= badge.threshold; break;
      case 'quiz_count': eligible = (extra.quizCount ?? 0) >= badge.threshold; break;
      case 'checklist_streak': eligible = (extra.checklistStreak ?? 0) >= badge.threshold; break;
      case 'kudo_safety_count': {
        try {
          const { count } = await supabase
            .from('worker_kudos')
            .select('*', { count: 'exact', head: true })
            .eq('receiver_id', worker.id)
            .eq('category', 'Kerja Aman');
          eligible = (count ?? 0) >= badge.threshold;
        } catch { }
        break;
      }
      case 'kudo_div_count': {
        try {
          const { data: kd } = await supabase
            .from('worker_kudos')
            .select('sender:workers!sender_id(division)')
            .eq('receiver_id', worker.id);
          const divSet = new Set<string>();
          if (kd) {
            for (const item of kd as any[]) {
              if (item.sender?.division) divSet.add(item.sender.division);
            }
          }
          eligible = divSet.size >= badge.threshold;
        } catch { }
        break;
      }
      case 'kudo_sent_count': {
        try {
          const { count } = await supabase
            .from('worker_kudos')
            .select('*', { count: 'exact', head: true })
            .eq('sender_id', worker.id);
          eligible = (count ?? 0) >= badge.threshold;
        } catch { }
        break;
      }
    }
    if (eligible) {
      const result = await awardBadge(worker.id, badge.id);
      if (result) {
        awarded.push(result);
        NotificationEngine.addNotification({
          recipientId: worker.id,
          recipientRole: 'worker',
          type: 'reward',
          title: `🏆 Lencana Baru Diraih: ${badge.name}`,
          message: `Selamat! Anda berhasil meraih lencana "${badge.name}": ${badge.description}`,
        });
      }
    }
  }
  return awarded;
}

/** Mengevaluasi dan memberikan badge yang berhak didapat oleh pekerja berdasarkan workerId */
export async function evaluateWorkerBadgesById(workerId: string): Promise<WorkerBadge[]> {
  try {
    const worker = await fetchWorkerById(workerId);
    if (!worker) return [];
    return await checkAndAwardBadges(worker);
  } catch {
    return [];
  }
}

// ─── Incident Reports ─────────────────────────────────────────────────────────

function rowToIncidentReport(row: any): IncidentReport {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.workers?.name ?? undefined,
    incidentType: row.incident_type,
    location: row.location,
    description: row.description,
    severity: row.severity,
    status: row.status,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? undefined,
    resolutionNote: row.resolution_note ?? undefined,
    photoUrl: row.photo_url ?? undefined,
    gdriveFolderId: row.gdrive_folder_id ?? undefined,
    originalSizeKb: row.original_size_kb ?? undefined,
    compressedSizeKb: row.compressed_size_kb ?? undefined,
    pointsAwarded: row.points_awarded ?? undefined,
    rootCause: row.root_cause ?? undefined,
    correctiveAction: row.corrective_action ?? undefined,
    assignedPic: row.assigned_pic ?? undefined,
    dueDate: row.due_date ?? undefined,
  };
}

// Persistent local photo cache for incident report evidence
const INCIDENT_PHOTO_CACHE_KEY = 'bib_incident_photos_cache_v1';

function getIncidentPhotoCache(): Record<string, { photoUrl: string; originalSizeKb?: number; compressedSizeKb?: number }> {
  try {
    const raw = localStorage.getItem(INCIDENT_PHOTO_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveIncidentPhotoCache(id: string, photoUrl: string, originalSizeKb?: number, compressedSizeKb?: number) {
  try {
    const cache = getIncidentPhotoCache();
    cache[id] = { photoUrl, originalSizeKb, compressedSizeKb };
    safeLocalStorageSetItem(INCIDENT_PHOTO_CACHE_KEY, cache);
  } catch (e) {
    console.warn('Gagal menyimpan cache foto insiden:', e);
  }
}

// Persistent local CAPA & History cache
const INCIDENT_CAPA_CACHE_KEY = 'bib_incident_capa_cache_v1';

export function getIncidentCapaCache(): Record<
  string,
  {
    rootCause?: string;
    correctiveAction?: string;
    assignedPic?: string;
    dueDate?: string;
    afterPhotoUrl?: string;
    capaStatus?: 'pending_action' | 'action_taken' | 'verified_closed';
    picWorkerId?: string;
    history?: IncidentReportHistory[];
  }
> {
  try {
    const raw = localStorage.getItem(INCIDENT_CAPA_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveIncidentCapaCache(
  id: string,
  capaData: {
    rootCause?: string;
    correctiveAction?: string;
    assignedPic?: string;
    dueDate?: string;
    afterPhotoUrl?: string;
    capaStatus?: 'pending_action' | 'action_taken' | 'verified_closed';
    picWorkerId?: string;
    newHistoryItem?: IncidentReportHistory;
  }
) {
  try {
    const cache = getIncidentCapaCache();
    const existing = cache[id] || { history: [] };
    const historyList = existing.history || [];

    if (capaData.newHistoryItem) {
      historyList.unshift(capaData.newHistoryItem);
    }

    cache[id] = {
      rootCause: capaData.rootCause !== undefined ? capaData.rootCause : existing.rootCause,
      correctiveAction: capaData.correctiveAction !== undefined ? capaData.correctiveAction : existing.correctiveAction,
      assignedPic: capaData.assignedPic !== undefined ? capaData.assignedPic : existing.assignedPic,
      dueDate: capaData.dueDate !== undefined ? capaData.dueDate : existing.dueDate,
      afterPhotoUrl: capaData.afterPhotoUrl !== undefined ? capaData.afterPhotoUrl : existing.afterPhotoUrl,
      capaStatus: capaData.capaStatus !== undefined ? capaData.capaStatus : existing.capaStatus,
      picWorkerId: capaData.picWorkerId !== undefined ? capaData.picWorkerId : existing.picWorkerId,
      history: historyList,
    };
    localStorage.setItem(INCIDENT_CAPA_CACHE_KEY, JSON.stringify(cache));
  } catch (e) {
    console.warn('Gagal menyimpan cache CAPA insiden:', e);
  }
}

export async function createIncidentReport(
  workerId: string,
  payload: Omit<IncidentReport, 'id' | 'workerId' | 'workerName' | 'createdAt' | 'resolvedAt' | 'resolutionNote' | 'status'>,
  idempotencyKey?: string
): Promise<IncidentReport> {
  const insertPayload: Record<string, any> = {
    worker_id: workerId,
    incident_type: payload.incidentType,
    location: payload.location,
    description: payload.description,
    severity: payload.severity,
    occurred_at: payload.occurredAt,
  };

  if (payload.photoUrl) {
    insertPayload.photo_url = payload.photoUrl;
  }
  if (idempotencyKey) {
    insertPayload.idempotency_key = idempotencyKey;
  }

  let { data, error } = await supabase
    .from('incident_reports')
    .insert(insertPayload)
    .select('*')
    .single();

  // Retry fallback jika kolom photo_url atau idempotency_key belum ada di skema
  if (error && (error.message.includes('photo_url') || error.message.includes('idempotency_key') || error.message.includes('column'))) {
    delete insertPayload.photo_url;
    delete insertPayload.idempotency_key;
    const retry = await supabase
      .from('incident_reports')
      .insert(insertPayload)
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
  }

  // Server-side duplicate rejection (UNIQUE constraint violation)
  if (error && error.code === '23505') {
    throw new Error('Laporan insiden dengan data ini sudah pernah dikirim. Harap cek riwayat laporan Anda.');
  }

  if (error) throw new Error(`Gagal membuat laporan insiden: ${error.message}`);
  const result = rowToIncidentReport(data);

  const initialHistory: IncidentReportHistory = {
    status: 'open',
    updatedBy: (payload as any).workerName || 'Pekerja',
    updatedAt: new Date().toISOString(),
    note: 'Laporan insiden dibuat',
  };

  saveIncidentCapaCache(result.id, { newHistoryItem: initialHistory });

  if (payload.photoUrl) {
    result.photoUrl = payload.photoUrl;
    result.gdriveFolderId = payload.gdriveFolderId;
    result.originalSizeKb = payload.originalSizeKb;
    result.compressedSizeKb = payload.compressedSizeKb;
    saveIncidentPhotoCache(result.id, payload.photoUrl, payload.originalSizeKb, payload.compressedSizeKb);
  }
  return result;
}

export async function fetchIncidentReports(workerId?: string): Promise<IncidentReport[]> {
  let q = supabase
    .from('incident_reports')
    .select('*')
    .order('created_at', { ascending: false });
  if (workerId) q = q.eq('worker_id', workerId);
  const { data, error } = await q;
  if (error) {
    console.warn('Gagal memuat laporan insiden:', error.message);
    return [];
  }

  const photoCache = getIncidentPhotoCache();
  const capaCache = getIncidentCapaCache();

  return (data ?? []).map((row) => {
    const report = rowToIncidentReport(row);
    if (!report.photoUrl && photoCache[report.id]) {
      report.photoUrl = photoCache[report.id].photoUrl;
      report.originalSizeKb = photoCache[report.id].originalSizeKb;
      report.compressedSizeKb = photoCache[report.id].compressedSizeKb;
    }
    if (!report.photoUrl) {
      report.photoUrl = 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80';
    }
    if (capaCache[report.id]) {
      report.rootCause = report.rootCause || capaCache[report.id].rootCause;
      report.correctiveAction = report.correctiveAction || capaCache[report.id].correctiveAction;
      report.assignedPic = report.assignedPic || capaCache[report.id].assignedPic;
      report.dueDate = report.dueDate || capaCache[report.id].dueDate;
      report.afterPhotoUrl = report.afterPhotoUrl || capaCache[report.id].afterPhotoUrl;
      report.capaStatus = report.capaStatus || capaCache[report.id].capaStatus;
      report.picWorkerId = report.picWorkerId || capaCache[report.id].picWorkerId;
      report.history = report.history || capaCache[report.id].history;
    }
    return report;
  });
}

export async function updateIncidentCapaAndStatus(
  id: string,
  payload: {
    status: IncidentReport['status'];
    rootCause?: string;
    correctiveAction?: string;
    assignedPic?: string;
    dueDate?: string;
    afterPhotoUrl?: string;
    capaStatus?: 'pending_action' | 'action_taken' | 'verified_closed';
    picWorkerId?: string;
    resolutionNote?: string;
    updatedBy: string;
    workerId?: string;
    forceAward?: boolean;
  }
): Promise<{ pointsAwarded: boolean; workerId?: string; pointsEarned?: number; newTotalPoints?: number }> {
  console.log(`🛡️ [GappyIncidentService] Memulai validasi insiden: ID=${id}, Status=${payload.status}`);

  // 1. Ambil data insiden untuk cek worker_id & status points_awarded
  const { data: incidentRow } = await supabase
    .from('incident_reports')
    .select('worker_id, points_awarded, status, incident_type')
    .eq('id', id)
    .maybeSingle();

  let pointsAwarded = false;
  let targetWorkerId = payload.workerId || incidentRow?.worker_id;

  // 2. Payload update status & CAPA
  const updatePayload: Record<string, any> = {
    status: payload.status,
    resolution_note: payload.resolutionNote ?? null,
    resolved_at: ['resolved', 'closed'].includes(payload.status) ? new Date().toISOString() : null,
  };

  if (payload.rootCause !== undefined) {
    updatePayload.root_cause = payload.rootCause;
  }
  if (payload.correctiveAction !== undefined) {
    updatePayload.corrective_action = payload.correctiveAction;
  }
  if (payload.assignedPic !== undefined) {
    updatePayload.assigned_pic = payload.assignedPic;
  }
  if (payload.dueDate !== undefined) {
    updatePayload.due_date = payload.dueDate || null;
  }

  const isValidatedStatus = ['investigating', 'resolved', 'closed'].includes(payload.status);
  const alreadyAwarded = Boolean(incidentRow?.points_awarded);

  // Jika status disetujui & belum pernah mendapat poin (atau force award), aktifkan penambahan poin reward dinamis (SystemConfigService)
  if (isValidatedStatus && (!alreadyAwarded || payload.forceAward || !incidentRow)) {
    updatePayload.points_awarded = true;
    pointsAwarded = true;
  }

  // Helper lookup worker sequential yang 100% aman PostgREST
  const lookupWorkerByIdentifier = async (identifier: string): Promise<any | null> => {
    const res1 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('id', identifier).maybeSingle();
    if (res1.data) return res1.data;
    const res2 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('employee_id', identifier).maybeSingle();
    if (res2.data) return res2.data;
    const res3 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('name', identifier).maybeSingle();
    return res3.data || null;
  };

  // Baca total_points sebelum UPDATE incident_reports untuk mendeteksi trigger DB trg_incident_reports_award_points
  let workerBefore: any = null;
  let pointsBefore: number | null = null;
  if (pointsAwarded && targetWorkerId) {
    try {
      workerBefore = await lookupWorkerByIdentifier(targetWorkerId);
      if (workerBefore) {
        pointsBefore = Number(workerBefore.total_points || 0);
      }
    } catch (err: any) {
      console.warn('[GappyIncidentService] Gagal membaca poin awal worker sebelum update:', err?.message);
    }
  }

  const { error } = await supabase
    .from('incident_reports')
    .update(updatePayload)
    .eq('id', id);

  if (error && error.message.includes('points_awarded')) {
    delete updatePayload.points_awarded;
    await supabase.from('incident_reports').update(updatePayload).eq('id', id);
  }

  let finalNewPoints = 0;
  let actualPointsEarned = 0;

  // 3. Verifikasi penambahan poin reward (anti-double-award bila trigger DB sudah menambah poin)
  if (pointsAwarded && targetWorkerId) {
    try {
      const cfg = SystemConfigService.getConfig();
      const pointsToAward = (incidentRow?.incident_type === 'near_miss' || (incidentRow as any)?.type === 'near_miss')
        ? cfg.nearMissRewardPoints
        : cfg.incidentValidRewardPoints;

      const workerAfter = workerBefore?.id
        ? (await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('id', workerBefore.id).maybeSingle()).data || await lookupWorkerByIdentifier(targetWorkerId)
        : await lookupWorkerByIdentifier(targetWorkerId);

      if (workerAfter) {
        const pointsAfterUpdate = Number(workerAfter.total_points || 0);
        const currentPrAfter = Number(workerAfter.prestige_points ?? pointsAfterUpdate);
        const triggerDelta = pointsBefore !== null ? (pointsAfterUpdate - pointsBefore) : 0;

        let newTotalPoints = pointsAfterUpdate;
        let newPrestigePoints = currentPrAfter;

        if (triggerDelta > 0) {
          // Trigger DB trg_incident_reports_award_points sudah menambahkan poin — hindari double-award!
          actualPointsEarned = triggerDelta;
          const newTier = WorkerEntity.calculateTier(newTotalPoints);
          if (newTier !== workerAfter.tier) {
            await supabase
              .from('workers')
              .update({
                tier: newTier,
                updated_at: new Date().toISOString(),
              })
              .eq('id', workerAfter.id);
          }
          console.log(`✅ [GappyIncidentService] Trigger DB sudah mengkreditkan +${triggerDelta} PTS untuk ${workerAfter.name} (total: ${newTotalPoints} PTS).`);
        } else {
          // Trigger tidak aktif / tidak menambah poin — lakukan penambahan via RPC dengan fallback manual
          console.log(`⚡ [GappyIncidentService] Memproses penambahan +${pointsToAward} PTS untuk Worker ID/NIP: ${workerAfter.id}`);
          actualPointsEarned = pointsToAward;

          let rpcSuccess = false;
          try {
            const { error: rpcErr } = await supabase.rpc('increment_worker_points', {
              p_worker_id: workerAfter.id,
              p_points: pointsToAward,
            });
            if (!rpcErr) {
              rpcSuccess = true;
            }
          } catch (err: any) {
            console.warn('RPC increment_worker_points fallback:', err?.message);
          }

          if (!rpcSuccess) {
            // Fallback manual: tambahkan total_points & prestige_points sekaligus
            newTotalPoints = pointsAfterUpdate + pointsToAward;
            newPrestigePoints = currentPrAfter + pointsToAward;
            const newTier = WorkerEntity.calculateTier(newTotalPoints);

            console.log(`✅ [GappyIncidentService] Fallback manual: Worker ${workerAfter.name}. Poin: ${pointsAfterUpdate} PTS ➔ ${newTotalPoints} PTS`);

            const { error: updErr } = await supabase
              .from('workers')
              .update({
                total_points: newTotalPoints,
                prestige_points: newPrestigePoints,
                tier: newTier,
                updated_at: new Date().toISOString(),
              })
              .eq('id', workerAfter.id);

            if (updErr && workerAfter.employee_id) {
              await supabase
                .from('workers')
                .update({
                  total_points: newTotalPoints,
                  prestige_points: newPrestigePoints,
                  tier: newTier,
                  updated_at: new Date().toISOString(),
                })
                .eq('employee_id', workerAfter.employee_id);
            }
          } else {
            // RPC berhasil mengkreditkan poin, baca ulang saldo terbaru & sinkronkan tier
            const refreshed = (await supabase.from('workers').select('total_points, prestige_points, tier').eq('id', workerAfter.id).maybeSingle()).data;
            newTotalPoints = refreshed ? Number(refreshed.total_points || 0) : (pointsAfterUpdate + pointsToAward);
            newPrestigePoints = refreshed ? Number(refreshed.prestige_points ?? newTotalPoints) : (currentPrAfter + pointsToAward);
            const newTier = WorkerEntity.calculateTier(newTotalPoints);
            if (newTier !== (refreshed?.tier ?? workerAfter.tier)) {
              await supabase
                .from('workers')
                .update({
                  tier: newTier,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', workerAfter.id);
            }
          }
        }

        finalNewPoints = newTotalPoints;

        // Catat ke activity_log audit trail
        try {
          await supabase.from('activity_log').insert({
            worker_id: workerAfter.id,
            worker_name: workerAfter.name,
            action: 'incident_verified',
            detail: `Verifikasi laporan ${incidentRow?.incident_type === 'near_miss' ? 'Near-Miss' : 'Insiden K3'} (${payload.status}): +${actualPointsEarned} PTS`,
          });
        } catch (logErr) {
          console.warn('[GappyIncidentService] Gagal mencatat activity_log incident_verified:', logErr);
        }

        // Trigger real-time UI refresh pada React memory
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('gappy_points_awarded', {
            detail: {
              workerId: workerAfter.id,
              employeeId: workerAfter.employee_id,
              newTotalPoints,
              newPrestigePoints,
              pointsEarned: actualPointsEarned,
              walletType: 'prestige',
            }
          }));
        }
      } else {
        console.warn(`⚠️ [GappyIncidentService] Worker dengan identifier "${targetWorkerId}" tidak ditemukan di database Supabase.`);
      }
    } catch (err: any) {
      console.warn('Gagal menambah poin reward pelapor insiden:', err?.message);
    }
  }

  const newHistoryItem: IncidentReportHistory = {
    status: payload.status,
    updatedBy: payload.updatedBy,
    updatedAt: new Date().toISOString(),
    note: payload.resolutionNote || payload.correctiveAction || `Status diperbarui menjadi ${payload.status}`,
  };

  saveIncidentCapaCache(id, {
    rootCause: payload.rootCause,
    correctiveAction: payload.correctiveAction,
    assignedPic: payload.assignedPic,
    dueDate: payload.dueDate,
    afterPhotoUrl: payload.afterPhotoUrl,
    capaStatus: payload.capaStatus,
    picWorkerId: payload.picWorkerId,
    newHistoryItem,
  });

  return { pointsAwarded, workerId: targetWorkerId, pointsEarned: pointsAwarded ? actualPointsEarned : 0, newTotalPoints: finalNewPoints };
}

export async function updateIncidentStatus(
  id: string,
  status: IncidentReport['status'],
  resolutionNote?: string
): Promise<void> {
  await updateIncidentCapaAndStatus(id, {
    status,
    resolutionNote,
    updatedBy: 'Supervisor / Admin',
  });
}

// ─── Rate Limiting ────────────────────────────────────────────────────────────

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 menit

export async function checkLoginRateLimit(identifier: string): Promise<void> {
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { data } = await supabase
    .from('login_attempts')
    .select('id')
    .eq('identifier', identifier)
    .eq('success', false)
    .gte('attempted_at', since);
  if ((data?.length ?? 0) >= RATE_LIMIT_MAX) {
    throw new Error(
      `Terlalu banyak percobaan login gagal. Silakan tunggu 15 menit sebelum mencoba kembali.`
    );
  }
}

export async function logLoginAttempt(identifier: string, success: boolean): Promise<void> {
  await supabase.from('login_attempts').insert({ identifier, success }).then(() => { });
}

// ─── Activity Log ─────────────────────────────────────────────────────────────

export async function logActivity(
  workerId: string | null,
  workerName: string | null,
  action: ActivityAction,
  detail?: string
): Promise<void> {
  await supabase.from('activity_log').insert({
    worker_id: workerId,
    worker_name: workerName,
    action,
    detail: detail ?? null,
  }).then(() => { });
}

export async function fetchActivityLog(limit = 50): Promise<ActivityLog[]> {
  const { data, error } = await supabase
    .from('activity_log')
    .select('*, workers(name)')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    // Fallback jika join schema cache belum reload
    const fallback = await supabase
      .from('activity_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (fallback.error) return [];
    return (fallback.data ?? []).map((row: any) => ({
      id: row.id,
      workerId: row.worker_id ?? undefined,
      workerName: row.worker_name ?? undefined,
      action: row.action as ActivityAction,
      detail: row.detail ?? undefined,
      createdAt: row.created_at,
    }));
  }

  return (data ?? []).map((row: any) => ({
    id: row.id,
    workerId: row.worker_id ?? undefined,
    workerName: row.worker_name || row.workers?.name || undefined,
    action: row.action as ActivityAction,
    detail: row.detail ?? undefined,
    createdAt: row.created_at,
  }));
}

// ─── Division Analytics ───────────────────────────────────────────────────────

export function computeDivisionStats(workers: WorkerProfile[]): DivisionStat[] {
  const divMap = new Map<string, WorkerProfile[]>();
  for (const w of workers) {
    if (!RoleEntity.isOperationalWorker(w.role) || w.division.toUpperCase() === 'SYSTEM') continue;
    const arr = divMap.get(w.division) ?? [];
    arr.push(w);
    divMap.set(w.division, arr);
  }
  return Array.from(divMap.entries()).map(([division, wks]) => {
    const count = wks.length;
    const auditedWks = wks.filter((w) => WorkerEntity.isOfficiallyAudited(w));
    const avgBib = auditedWks.length
      ? auditedWks.reduce((s, w) => s + w.bibScores.totalScore, 0) / auditedWks.length
      : 0;
    const avgPts = count ? wks.reduce((s, w) => s + w.totalPoints, 0) / count : 0;
    const tierDist: Record<string, number> = {};
    for (const w of wks) tierDist[w.tier] = (tierDist[w.tier] ?? 0) + 1;
    const quizDone = wks.filter((w) => w.dailyQuizCompleted).length;
    return {
      division,
      workerCount: count,
      avgBibScore: Math.round(avgBib * 10) / 10,
      avgTotalPoints: Math.round(avgPts),
      tierDistribution: tierDist,
      quizCompletionRate: count ? Math.round((quizDone / count) * 100) : 0,
    };
  }).sort((a, b) => b.avgBibScore - a.avgBibScore);
}

// ─── CSV Export ───────────────────────────────────────────────────────────────

export function exportWorkersCSV(workers: WorkerProfile[]): void {
  const headers = [
    'NIK', 'Nama', 'Divisi', 'Role', 'Total Poin', 'Poin Operasional (Harian)', 'Poin Prestasi (Abadi)', 'Tier',
    'BIB Behavior', 'BIB Integrity', 'BIB Benchmark', 'BIB Total',
    'Streak', 'Status', 'Email',
  ];
  const rows = workers.map((w) => [
    w.employeeId,
    `"${w.name}"`,
    w.division,
    `"${w.role}"`,
    w.totalPoints,
    w.operationalPoints ?? 0,
    w.prestigePoints ?? Math.max(0, w.totalPoints - (w.operationalPoints ?? 0)),
    w.tier,
    w.bibScores.behavior,
    w.bibScores.integrity,
    w.bibScores.benchmark,
    w.bibScores.totalScore,
    w.streakDays,
    w.status ?? 'active',
    w.email ?? '',
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Data_Pekerja_PT_DAYA_ANUGRAH_MULYA_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  URL.revokeObjectURL(url);
}

// ─── Batch Worker Import Service ─────────────────────────────────────────────

export interface BatchImportWorkerPayload {
  employeeId: string;
  name: string;
  role: string;
  division: string;
}

export async function batchImportWorkers(
  parsedList: BatchImportWorkerPayload[]
): Promise<{ successCount: number; failedCount: number; errors: string[] }> {
  let successCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (const p of parsedList) {
    try {
      const cleanEmpId = p.employeeId.trim();
      const cleanName = p.name.trim();
      if (!cleanEmpId || !cleanName) continue;

      const { data: existingWorker, error: lookupErr } = await supabase
        .from('workers')
        .select('id')
        .eq('employee_id', cleanEmpId)
        .maybeSingle();

      if (lookupErr) {
        failedCount++;
        errors.push(`${cleanName} (${cleanEmpId}): ${lookupErr.message}`);
        continue;
      }

      if (existingWorker) {
        // Hanya perbarui metadata non-password agar tidak menimpa password/poin existing
        // maupun memicu trigger blokir UPDATE kolom password (SEC-03).
        const { error } = await supabase
          .from('workers')
          .update({
            name: cleanName,
            role: p.role,
            division: p.division,
          })
          .eq('id', existingWorker.id);
        if (error) {
          failedCount++;
          errors.push(`${cleanName} (${cleanEmpId}): ${error.message}`);
        } else {
          successCount++;
        }
        continue;
      }

      const workerId = `w-${cleanEmpId.replace(/\s+/g, '')}`;
      const avatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=0D9488&color=fff&bold=true`;

      const row = {
        id: workerId,
        employee_id: cleanEmpId,
        name: cleanName,
        role: p.role,
        division: p.division,
        avatar: avatarUrl,
        streak_days: 0,
        total_points: 0,
        operational_points: 0,
        prestige_points: 0,
        tier: 'Novice Operational',
        bib_behavior: 0,
        bib_integrity: 0,
        bib_benchmark: 0,
        bib_total_score: 0,
        daily_quiz_completed: false,
        pre_shift_checklist_done: false,
        must_change_password: true,
        password: '123',
        status: 'active',
      };

      const { error } = await supabase.from('workers').insert(row);
      if (error) {
        failedCount++;
        errors.push(`${cleanName} (${cleanEmpId}): ${error.message}`);
      } else {
        successCount++;
      }
    } catch (err: any) {
      failedCount++;
      errors.push(`${p.name} (${p.employeeId}): ${err?.message || 'Gagal menyimpan'}`);
    }
  }

  return { successCount, failedCount, errors };
}

// ─── Badge CRUD (Admin) ───────────────────────────────────────────────────────

export async function createBadge(data: Omit<Badge, 'id'>): Promise<Badge> {
  const { data: row, error } = await supabase
    .from('badges')
    .insert({
      name: data.name,
      description: data.description,
      icon: data.icon,
      color: data.color,
      condition: data.condition,
      threshold: data.threshold,
    })
    .select('*')
    .single();
  if (error) throw new Error(`Gagal membuat badge: ${error.message}`);
  return rowToBadge(row);
}

export async function updateBadge(badgeId: string, data: Partial<Omit<Badge, 'id'>>): Promise<Badge> {
  const payload: Record<string, any> = {};
  if (data.name !== undefined) payload.name = data.name;
  if (data.description !== undefined) payload.description = data.description;
  if (data.icon !== undefined) payload.icon = data.icon;
  if (data.color !== undefined) payload.color = data.color;
  if (data.condition !== undefined) payload.condition = data.condition;
  if (data.threshold !== undefined) payload.threshold = data.threshold;

  const { data: row, error } = await supabase
    .from('badges')
    .update(payload)
    .eq('id', badgeId)
    .select('*')
    .single();
  if (error) throw new Error(`Gagal memperbarui badge: ${error.message}`);
  return rowToBadge(row);
}

export async function deleteBadge(badgeId: string): Promise<void> {
  // Hapus worker_badges dulu agar tidak ada FK violation
  await supabase.from('worker_badges').delete().eq('badge_id', badgeId);
  const { error } = await supabase.from('badges').delete().eq('id', badgeId);
  if (error) throw new Error(`Gagal menghapus badge: ${error.message}`);
}

// ─── Quiz Questions CRUD (Admin) ──────────────────────────────────────────────

function rowToQuizQuestion(row: any): QuizQuestion {
  return {
    id: row.id,
    question: row.question,
    options: row.options ?? [],
    correctAnswerIndex: row.correct_answer_index,
    explanation: row.explanation ?? '',
    pointsReward: row.points_reward,
    category: row.category as QuizQuestion['category'],
  };
}

export async function fetchQuizQuestions(): Promise<QuizQuestion[]> {
  const { data, error } = await supabase
    .from('quiz_questions')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    console.warn('[QuizQuestions] Tabel mungkin belum dibuat:', error.message);
    return [];
  }
  return (data ?? []).map(rowToQuizQuestion);
}

export async function createQuizQuestion(
  payload: Omit<QuizQuestion, 'id'>
): Promise<QuizQuestion> {
  const { data, error } = await supabase
    .from('quiz_questions')
    .insert({
      question: payload.question,
      options: payload.options,
      correct_answer_index: payload.correctAnswerIndex,
      explanation: payload.explanation,
      points_reward: payload.pointsReward,
      category: payload.category,
    })
    .select('*')
    .single();
  if (error) throw new Error(`Gagal membuat soal quiz: ${error.message}`);
  return rowToQuizQuestion(data);
}

export async function updateQuizQuestion(
  questionId: string,
  payload: Partial<Omit<QuizQuestion, 'id'>>
): Promise<QuizQuestion> {
  const updatePayload: Record<string, any> = {};
  if (payload.question !== undefined) updatePayload.question = payload.question;
  if (payload.options !== undefined) updatePayload.options = payload.options;
  if (payload.correctAnswerIndex !== undefined) updatePayload.correct_answer_index = payload.correctAnswerIndex;
  if (payload.explanation !== undefined) updatePayload.explanation = payload.explanation;
  if (payload.pointsReward !== undefined) updatePayload.points_reward = payload.pointsReward;
  if (payload.category !== undefined) updatePayload.category = payload.category;

  const { data, error } = await supabase
    .from('quiz_questions')
    .update(updatePayload)
    .eq('id', questionId)
    .select('*')
    .single();
  if (error) throw new Error(`Gagal memperbarui soal quiz: ${error.message}`);
  return rowToQuizQuestion(data);
}

export async function deleteQuizQuestion(questionId: string): Promise<void> {
  const { error } = await supabase.from('quiz_questions').delete().eq('id', questionId);
  if (error) throw new Error(`Gagal menghapus soal quiz: ${error.message}`);
}

// ─── Audit History (Supervisor) ───────────────────────────────────────────────

export interface AuditHistoryEntry {
  id: string;
  workerId: string;
  workerName?: string;
  bibScore: number;
  totalPoints: number;
  recordedAt: string;
}

export async function fetchAuditHistory(workerIds: string[]): Promise<AuditHistoryEntry[]> {
  if (workerIds.length === 0) return [];
  const { data, error } = await supabase
    .from('score_history')
    .select('*')
    .in('worker_id', workerIds)
    .order('recorded_at', { ascending: false })
    .limit(200);

  if (error) {
    console.warn('[AuditHistory] Gagal fetch:', error.message);
    return [];
  }

  return (data ?? []).map((row: any) => ({
    id: row.id,
    workerId: row.worker_id,
    bibScore: Number(row.bib_score),
    totalPoints: row.total_points,
    recordedAt: row.recorded_at,
  }));
}

// ─── Export Incidents CSV ─────────────────────────────────────────────────────

export function exportIncidentsCSV(incidents: IncidentReport[]): void {
  const headers = [
    'ID', 'Pelapor', 'Jenis Insiden', 'Lokasi', 'Severity', 'Status',
    'Tanggal Kejadian', 'Tanggal Laporan', 'Deskripsi', 'Root Cause', 'Corrective Action',
  ];
  const TYPE_LABELS: Record<string, string> = {
    near_miss: 'Near-Miss',
    injury: 'Cedera',
    property_damage: 'Kerusakan Properti',
    unsafe_condition: 'Kondisi Tidak Aman',
    other: 'Lainnya',
  };
  const rows = incidents.map((inc) => [
    inc.id,
    `"${inc.workerName ?? inc.workerId}"`,
    `"${TYPE_LABELS[inc.incidentType] ?? inc.incidentType}"`,
    `"${inc.location}"`,
    inc.severity,
    inc.status,
    new Date(inc.occurredAt).toLocaleDateString('id-ID'),
    new Date(inc.createdAt).toLocaleDateString('id-ID'),
    `"${inc.description.replace(/"/g, "'")}"`,
    `"${(inc.rootCause ?? '').replace(/"/g, "'")}"`,
    `"${(inc.correctiveAction ?? '').replace(/"/g, "'")}"`,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Laporan_Insiden_K3_PT_DAYA_ANUGRAH_MULYA_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  URL.revokeObjectURL(url);
}

// ═══════════════════════════════════════════════════════════════════════════════
// Administrator Management Services (RBAC)
// ═══════════════════════════════════════════════════════════════════════════════

export interface CreateAdminPayload {
  employeeId: string;
  name: string;
  email: string;
  password: string;
  requirePasswordChange?: boolean;
}

export async function createAdministrator(
  payload: CreateAdminPayload,
  creatorAdminId: string = 'SYS-ADMIN'
): Promise<WorkerProfile> {
  const cleanEmpId = payload.employeeId.trim();
  const cleanName = payload.name.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  const password = payload.password;
  const requireChange = payload.requirePasswordChange !== false;

  if (!cleanEmpId) throw new Error('NIK / Employee ID wajib diisi.');
  if (!cleanName) throw new Error('Nama Lengkap wajib diisi.');
  if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
    throw new Error('Alamat email valid wajib diisi.');
  }
  if (!password || password.length < 6) {
    throw new Error('Password awal minimal 6 karakter.');
  }

  // 1. Cek duplikasi NIK di tabel workers
  const { data: existingByNik } = await supabase
    .from('workers')
    .select('id, name, employee_id')
    .eq('employee_id', cleanEmpId)
    .maybeSingle();

  if (existingByNik) {
    throw new Error(`NIK "${cleanEmpId}" (${existingByNik.name}) sudah terdaftar di sistem.`);
  }

  // 2. Cek duplikasi Email di tabel workers
  const { data: existingByEmail } = await supabase
    .from('workers')
    .select('id, name, email')
    .eq('email', cleanEmail)
    .maybeSingle();

  if (existingByEmail) {
    throw new Error(`Email "${cleanEmail}" sudah digunakan oleh user lain (${existingByEmail.name}).`);
  }

  // 3. Daftarkan di Supabase Auth resmi (opsional/best-effort)
  let authUser: { id: string } | null = null;
  try {
    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password: password,
    });
    if (authErr) {
      console.warn('[createAdministrator] Supabase Auth signUp notice:', authErr.message);
    } else if (authData?.user) {
      authUser = authData.user;
    }
  } catch (authEx) {
    console.warn('[createAdministrator] Auth exception ignored for local DB insert:', authEx);
  }

  const workerId = `w-admin-${cleanEmpId.replace(/\s+/g, '') || Date.now().toString().slice(-4)}`;
  const avatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=7C3AED&color=fff&bold=true`;

  const insertPayload: Record<string, any> = {
    id: workerId,
    user_id: authUser?.id ? authUser.id : null,
    email: cleanEmail,
    name: cleanName,
    employee_id: cleanEmpId,
    password: password,
    must_change_password: requireChange,
    role: 'System Administrator',
    division: 'SYSTEM',
    avatar: avatarUrl,
    streak_days: 1,
    total_points: 0,
    tier: 'Novice Operational',
    bib_behavior: 100,
    bib_integrity: 100,
    bib_benchmark: 100,
    bib_total_score: 100,
    daily_quiz_completed: true,
    pre_shift_checklist_done: true,
    status: 'active',
  };

  let { error: insertErr } = await supabase.from('workers').insert(insertPayload);

  // Fallback jika user_id melanggar FK constraint
  if (insertErr && (insertErr.message?.includes('user_id') || insertErr.code === '23503')) {
    delete insertPayload.user_id;
    const retry = await supabase.from('workers').insert(insertPayload);
    insertErr = retry.error;
  }

  if (insertErr) {
    throw new Error(`Gagal menyimpan akun administrator ke database: ${insertErr.message}`);
  }

  // Audit log
  logActivity(
    creatorAdminId,
    'System Administrator',
    'admin_created',
    `Administrator baru didaftarkan: ${cleanName} (${cleanEmpId}) oleh ${creatorAdminId}`
  ).catch(() => { });

  return rowToWorkerProfile(insertPayload as WorkerRow);
}

export interface CreateWorkerProfileInput {
  employeeId: string;
  name: string;
  role: string;
  division: string;
  email?: string;
  password?: string;
  creatorAdminId?: string;
  status?: 'active' | 'pending_approval';
  mustChangePassword?: boolean;
}

export async function createWorkerProfile(input: CreateWorkerProfileInput): Promise<WorkerProfile> {
  const cleanEmpId = input.employeeId.trim();
  const cleanName = input.name.trim();
  const cleanEmail = input.email ? input.email.trim().toLowerCase() : null;
  const initialPassword = input.password?.trim() || '123';
  const creator = input.creatorAdminId || 'System Admin';

  if (!cleanEmpId || !cleanName) {
    throw new Error('NIP (Employee ID) dan Nama Lengkap wajib diisi.');
  }

  // 1. Cek duplikasi NIP di tabel workers
  const { data: existingByNik } = await supabase
    .from('workers')
    .select('id, name, employee_id')
    .eq('employee_id', cleanEmpId)
    .maybeSingle();

  if (existingByNik) {
    throw new Error(`NIK "${cleanEmpId}" (${existingByNik.name}) sudah terdaftar di sistem.`);
  }

  // 2. Cek duplikasi Email jika diisi
  if (cleanEmail) {
    const { data: existingByEmail } = await supabase
      .from('workers')
      .select('id, name, email')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (existingByEmail) {
      throw new Error(`Email "${cleanEmail}" sudah digunakan oleh user lain (${existingByEmail.name}).`);
    }
  }

  // 3. Daftarkan di Supabase Auth resmi (opsional/best-effort jika email tersedia)
  let authUser: { id: string } | null = null;
  if (cleanEmail) {
    try {
      const { data: authData, error: authErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password: initialPassword,
      });
      if (!authErr && authData?.user) {
        authUser = authData.user;
      }
    } catch {
      // Abaikan jika Auth offline, simpan ke database pekerja
    }
  }

  const workerId = `w-${cleanEmpId.replace(/\s+/g, '') || Date.now().toString().slice(-4)}`;
  const avatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=0D9488&color=fff&bold=true`;

  const insertPayload: Record<string, any> = {
    id: workerId,
    user_id: authUser?.id ? authUser.id : null,
    email: cleanEmail,
    name: cleanName,
    employee_id: cleanEmpId,
    password: initialPassword,
    must_change_password: input.mustChangePassword ?? false,
    role: input.role,
    division: input.division,
    avatar: avatarUrl,
    streak_days: 0,
    total_points: 100,
    operational_points: 0,
    prestige_points: 100,
    tier: 'Novice Operational',
    bib_behavior: 0,
    bib_integrity: 0,
    bib_benchmark: 0,
    bib_total_score: 0,
    daily_quiz_completed: false,
    pre_shift_checklist_done: false,
    status: input.status || 'active',
  };

  let { error: insertErr } = await supabase.from('workers').insert(insertPayload);

  // Fallback jika user_id melanggar FK constraint
  if (insertErr && (insertErr.message?.includes('user_id') || insertErr.code === '23503')) {
    delete insertPayload.user_id;
    const retry = await supabase.from('workers').insert(insertPayload);
    insertErr = retry.error;
  }

  if (insertErr) {
    throw new Error(`Gagal menyimpan data pegawai ke database: ${insertErr.message}`);
  }

  // Audit log
  logActivity(
    creator,
    input.role,
    'profile_update',
    `Staf baru didaftarkan: ${cleanName} (${cleanEmpId}) sebagai ${input.role} (${input.division}) oleh ${creator}`
  ).catch(() => { });

  return rowToWorkerProfile(insertPayload as WorkerRow);
}

export async function resetAdminPassword(
  adminWorkerId: string,
  newTempPassword: string,
  actionByAdminId: string
): Promise<void> {
  if (!newTempPassword || newTempPassword.length < 6) {
    throw new Error('Password sementara minimal 6 karakter.');
  }

  const { data: targetWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('id, name, employee_id, email, role')
    .eq('id', adminWorkerId)
    .single();

  if (fetchErr || !targetWorker) {
    throw new Error('Data administrator tidak ditemukan.');
  }

  const adminToken = AuthSessionService.getSessionToken();
  const { data: rpcData, error: rpcError } = await supabase.rpc('rpc_admin_set_worker_password', {
    p_admin_token: adminToken,
    p_target_worker_id: adminWorkerId,
    p_new_password: newTempPassword,
    p_must_change: true,
  });

  const rpcMsg = String(rpcError?.message || '').toLowerCase();
  const isRpcMissing = Boolean(
    rpcError && (isRpcFunctionUnavailable(rpcError) || rpcMsg.includes('rpc_admin_set_worker_password'))
  );

  if (!rpcError) {
    const payload = rpcData as { ok?: boolean; error?: string } | null;
    if (!payload?.ok) {
      throw new Error(payload?.error || 'Gagal mereset password.');
    }
  } else if (isRpcMissing) {
    // Fallback live-safe (0% downtime sebelum SQL Phase 6 dijalankan)
    const { error: updateErr } = await supabase
      .from('workers')
      .update({
        password: newTempPassword,
        must_change_password: true,
      })
      .eq('id', adminWorkerId);

    if (updateErr) {
      throw new Error(`Gagal mereset password: ${updateErr.message}`);
    }
  } else {
    throw new Error(`Gagal mereset password: ${rpcError.message}`);
  }

  // Audit log
  logActivity(
    actionByAdminId,
    'System Administrator',
    'password_reset',
    `Password administrator ${targetWorker.name} (${targetWorker.employee_id}) di-reset oleh ${actionByAdminId}`
  ).catch(() => { });
}

export async function toggleAdminStatus(
  adminWorkerId: string,
  newStatus: 'active' | 'inactive',
  actionByAdminId: string
): Promise<void> {
  const { data: targetWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('id, name, employee_id, role, status')
    .eq('id', adminWorkerId)
    .single();

  if (fetchErr || !targetWorker) {
    throw new Error('Data administrator tidak ditemukan.');
  }

  // Proteksi Superadmin bawaan
  if (targetWorker.employee_id === 'SYS-ADMIN' || targetWorker.id === 'w-sysadmin') {
    throw new Error('Akun Super Administrator bawaan (SYS-ADMIN) tidak dapat dinonaktifkan.');
  }

  // Proteksi Self-Deactivation
  if (targetWorker.id === actionByAdminId || targetWorker.employee_id === actionByAdminId) {
    throw new Error('Anda tidak dapat menonaktifkan akun Anda sendiri.');
  }

  const { error: updateErr } = await supabase
    .from('workers')
    .update({ status: newStatus })
    .eq('id', adminWorkerId);

  if (updateErr) {
    throw new Error(`Gagal memperbarui status administrator: ${updateErr.message}`);
  }

  // Audit log
  logActivity(
    actionByAdminId,
    'System Administrator',
    'admin_status_toggled',
    `Status akun ${targetWorker.name} (${targetWorker.employee_id}) diubah menjadi "${newStatus}" oleh ${actionByAdminId}`
  ).catch(() => { });
}

export async function promoteWorkerToAdmin(
  workerId: string,
  actionByAdminId: string,
  reason: string = 'Promosi Internal ke Administrator'
): Promise<WorkerProfile> {
  const { data: targetWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('*')
    .eq('id', workerId)
    .single();

  if (fetchErr || !targetWorker) {
    throw new Error('Data pegawai tidak ditemukan.');
  }

  const { data: updated, error: updateErr } = await supabase
    .from('workers')
    .update({
      role: 'System Administrator',
      division: 'SYSTEM',
      status: 'active',
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(targetWorker.name)}&background=7C3AED&color=fff&bold=true`,
    })
    .eq('id', workerId)
    .select('*')
    .single();

  if (updateErr) {
    throw new Error(`Gagal mempromosikan user menjadi administrator: ${updateErr.message}`);
  }

  // Audit log
  logActivity(
    actionByAdminId,
    'System Administrator',
    'role_mutated',
    `User ${targetWorker.name} (${targetWorker.employee_id}) dipromosikan menjadi System Administrator (${reason}) oleh ${actionByAdminId}`
  ).catch(() => { });

  return rowToWorkerProfile(updated as WorkerRow);
}

/**
 * Memotong poin pekerja secara atomic via RPC deduct_worker_points
 * dengan fallback query worker sequential dan direct update jika RPC belum termigrasi.
 * Mentrigger event gappy_points_awarded agar UI React langsung berkurang realtime.
 */
export async function deductWorkerPoints(
  workerId: string,
  pointsToDeduct: number,
  reason?: string
): Promise<{ success: boolean; newTotalPoints?: number }> {
  if (!workerId || pointsToDeduct <= 0) {
    return { success: false };
  }

  try {
    let rpcSuccess = false;
    try {
      const { error: rpcErr } = await supabase.rpc('deduct_worker_points', {
        p_worker_id: workerId,
        p_points: pointsToDeduct,
      });
      if (!rpcErr) {
        rpcSuccess = true;
      } else {
        console.warn('[supabaseService] RPC deduct_worker_points error, fallback to direct update:', rpcErr.message);
      }
    } catch (err: any) {
      console.warn('[supabaseService] RPC deduct_worker_points fallback exception:', err?.message);
    }

    // Lookup worker untuk verifikasi dan sinkronisasi state
    let worker: WorkerRow | null = null;
    const res1 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('id', workerId).maybeSingle();
    worker = res1.data as unknown as WorkerRow | null;

    if (!worker) {
      const res2 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('employee_id', workerId).maybeSingle();
      worker = res2.data as unknown as WorkerRow | null;
    }

    if (!worker) {
      const res3 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('name', workerId).maybeSingle();
      worker = res3.data as unknown as WorkerRow | null;
    }

    if (worker) {
      let newOp: number;
      let newPr: number;
      let newTotalPoints: number;
      let deductOp = 0;
      let deductPr = 0;

      if (rpcSuccess) {
        // RPC deduct_worker_points sudah memotong saldo secara atomik di DB — JANGAN potong ulang!
        newOp = Math.max(0, Number(worker.operational_points || 0));
        newPr = Math.max(0, Number(worker.prestige_points || 0));
        newTotalPoints = Math.max(0, Number(worker.total_points ?? (newOp + newPr)));
        const syncedTier = WorkerEntity.calculateTier(newTotalPoints);
        if (syncedTier !== worker.tier) {
          await supabase
            .from('workers')
            .update({ tier: syncedTier, updated_at: new Date().toISOString() })
            .eq('id', worker.id);
        }
      } else {
        // Fallback client-side hanya bila RPC gagal / belum tersedia
        const currentPts = Number(worker.total_points || 0);
        const currentOp = Number(worker.operational_points || 0);
        const currentPr = Number(worker.prestige_points ?? Math.max(0, currentPts - currentOp));

        deductOp = Math.min(currentOp, pointsToDeduct);
        deductPr = Math.min(currentPr, pointsToDeduct - deductOp);

        newOp = Math.max(0, currentOp - deductOp);
        newPr = Math.max(0, currentPr - deductPr);
        newTotalPoints = newOp + newPr;
        const newTier = WorkerEntity.calculateTier(newTotalPoints);

        await supabase
          .from('workers')
          .update({
            total_points: newTotalPoints,
            operational_points: newOp,
            prestige_points: newPr,
            tier: newTier,
            updated_at: new Date().toISOString(),
          })
          .eq('id', worker.id);
      }

      // Snapshot riwayat tren skor
      await insertScoreHistory(worker.id, Number(worker.bib_total_score || 0), newTotalPoints).catch(() => { });

      // Dispatch event realtime ke React memory
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('gappy_points_awarded', {
            detail: {
              workerId: worker.id,
              employeeId: worker.employee_id,
              newTotalPoints,
              newOperationalPoints: newOp,
              newPrestigePoints: newPr,
              deductedOperational: deductOp,
              deductedPrestige: deductPr,
              pointsEarned: -pointsToDeduct,
            },
          })
        );
      }

      console.info(
        `[supabaseService] Poin pekerja ${worker.name} (${worker.employee_id}) dipotong ${rpcSuccess ? 'via RPC' : `fallback (-${deductOp} Op, -${deductPr} Pr)`}. Sisa: ${newTotalPoints} PTS.`
      );
      return { success: true, newTotalPoints };
    }

    return { success: true };
  } catch (err: any) {
    console.warn('[supabaseService] Gagal memotong poin pekerja:', err?.message);
    return { success: false };
  }
}

/**
 * Mengembalikan / merefund poin pekerja (misal saat arsip sanksi dihapus, banding disetujui, atau voucher ditolak).
 * Mentrigger event gappy_points_awarded agar UI React langsung bertambah realtime dan tercatat di Buku Kas.
 */
export async function refundWorkerPoints(
  workerId: string,
  pointsToRefund: number,
  reason?: string,
  deductedOperational?: number,
  deductedPrestige?: number,
  redemptionCreatedAt?: string
): Promise<{ success: boolean; newTotalPoints?: number }> {
  if (!workerId || pointsToRefund <= 0) {
    return { success: false };
  }

  try {
    // 1. Lookup worker terlebih dahulu untuk sinkronisasi state yang akurat
    let worker: WorkerRow | null = null;
    const res1 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('id', workerId).maybeSingle();
    worker = res1.data as unknown as WorkerRow | null;

    if (!worker) {
      const res2 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('employee_id', workerId).maybeSingle();
      worker = res2.data as unknown as WorkerRow | null;
    }

    if (!worker) {
      const res3 = await supabase.from('workers').select(PUBLIC_WORKER_FIELDS).eq('name', workerId).maybeSingle();
      worker = res3.data as unknown as WorkerRow | null;
    }

    if (!worker) {
      // Fallback jika worker tidak dapat ditemukan di tabel
      await supabase.rpc('increment_worker_points', {
        p_worker_id: workerId,
        p_points: pointsToRefund,
      });
      return { success: true };
    }

    if (worker) {
      const currentPts = Number(worker.total_points || 0);
      const currentOp = Number(worker.operational_points || 0);
      const currentPr = Number(worker.prestige_points || Math.max(0, currentPts - currentOp));

      // Cek apakah bulan saat redemption dibuat sama dengan bulan berjalan
      const isSameMonth = redemptionCreatedAt
        ? new Date(redemptionCreatedAt).getMonth() === new Date().getMonth() &&
        new Date(redemptionCreatedAt).getFullYear() === new Date().getFullYear()
        : true;

      let refundOp = 0;
      let refundPr = 0;

      const hasValidDeductionBreakdown =
        deductedOperational !== undefined &&
        deductedPrestige !== undefined &&
        (deductedOperational + deductedPrestige >= pointsToRefund);

      if (hasValidDeductionBreakdown) {
        if (isSameMonth) {
          refundOp = deductedOperational;
          refundPr = deductedPrestige;
        } else {
          // Fairness Guarantee: refund setelah pergantian bulan dialihkan penuh ke prestige
          refundOp = 0;
          refundPr = pointsToRefund;
        }
      } else {
        refundOp = 0;
        refundPr = pointsToRefund;
      }

      const newOperational = currentOp + refundOp;
      const newPrestige = currentPr + refundPr;
      const newTotalPoints = newOperational + newPrestige;
      const newTier = WorkerEntity.calculateTier(newTotalPoints);

      // Eksekusi update langsung ke tabel workers untuk sync tier & dual-wallet
      const { error: updateErr } = await supabase
        .from('workers')
        .update({
          operational_points: newOperational,
          prestige_points: newPrestige,
          total_points: newTotalPoints,
          tier: newTier,
          updated_at: new Date().toISOString(),
        })
        .eq('id', worker.id);

      if (updateErr) {
        // Fallback ke RPC jika direct update gagal
        await supabase.rpc('increment_worker_points', {
          p_worker_id: worker.id,
          p_points: pointsToRefund,
        });
      }

      // Snapshot riwayat tren skor
      await insertScoreHistory(worker.id, Number(worker.bib_total_score || 0), newTotalPoints).catch(() => { });

      // Catat ke activity_log agar tercatat di audit trail & Buku Kas Poin
      const logDetail = reason
        ? (reason.includes('PTS') ? reason : `${reason} (+${pointsToRefund} PTS)`)
        : `Pemulihan Poin: +${pointsToRefund} PTS (Operasional: +${refundOp}, Prestasi: +${refundPr})`;

      await logActivity(
        worker.id,
        worker.name,
        'points_refunded',
        logDetail
      ).catch(() => { });

      // Dispatch event realtime ke React memory
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('gappy_points_awarded', {
            detail: {
              workerId: worker.id,
              employeeId: worker.employee_id,
              newTotalPoints,
              newOperationalPoints: newOperational,
              newPrestigePoints: newPrestige,
              pointsEarned: pointsToRefund,
              walletType: refundOp > 0 ? 'operational' : 'prestige',
            },
          })
        );
      }

      console.info(`[supabaseService] Poin pekerja ${worker.name} (${worker.employee_id}) dipulihkan +${pointsToRefund} PTS. Total baru: ${newTotalPoints} PTS.`);
      return { success: true, newTotalPoints };
    }

    return { success: true };
  } catch (err: any) {
    console.warn('[supabaseService] Gagal memulihkan poin pekerja:', err?.message);
    return { success: false };
  }
}

/**
 * Helper terpusat untuk menambahkan poin ke dompet tertentu (Operational vs Prestige).
 * Menjamin sinkronisasi otomatis total_points, tier, dan event bus realtime.
 */
export async function creditWorkerPoints(
  workerId: string,
  amount: number,
  walletType: 'operational' | 'prestige',
  reason: string
): Promise<{ newTotalPoints: number; newOperationalPoints: number; newPrestigePoints: number }> {
  const { data: worker, error: fetchErr } = await supabase
    .from('workers')
    .select('id, name, total_points, operational_points, prestige_points, tier')
    .or(`id.eq.${workerId},employee_id.eq.${workerId}`)
    .maybeSingle();

  if (fetchErr || !worker) throw new Error('Pekerja tidak ditemukan.');

  const currentTotal = Number(worker.total_points || 0);
  const currentOperational = Number(worker.operational_points || 0);
  const currentPrestige = Number(worker.prestige_points || Math.max(0, currentTotal - currentOperational));

  const newOperational = walletType === 'operational' ? currentOperational + amount : currentOperational;
  const newPrestige = walletType === 'prestige' ? currentPrestige + amount : currentPrestige;
  const newTotal = newOperational + newPrestige;
  const newTier = WorkerEntity.calculateTier(newTotal);

  const { error: updateErr } = await supabase
    .from('workers')
    .update({
      operational_points: newOperational,
      prestige_points: newPrestige,
      total_points: newTotal,
      tier: newTier,
      updated_at: new Date().toISOString(),
    })
    .eq('id', worker.id);

  if (updateErr) throw updateErr;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('gappy_points_awarded', {
        detail: { workerId: worker.id, pointsEarned: amount, newTotalPoints: newTotal },
      })
    );
  }

  return { newTotalPoints: newTotal, newOperationalPoints: newOperational, newPrestigePoints: newPrestige };
}

/**
 * Menghitung estimasi poin yang akan hangus pada akhir bulan berjalan untuk early warning (H-14).
 * Membantu manajemen mengendalikan liabilitas stok reward di gudang.
 */
export function getPointsExpiryInfo(
  totalPoints: number,
  operationalPoints?: number
): {
  pointsExpiring: number;
  expiryDate: string;
  daysRemaining: number;
  isWarningActive: boolean;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  // Hari terakhir bulan berjalan
  const endOfMonth = new Date(year, month + 1, 0, 23, 59, 59);
  const msRemaining = endOfMonth.getTime() - now.getTime();
  const daysRemaining = Math.max(0, Math.ceil(msRemaining / (1000 * 3600 * 24)));

  // Dalam sistem Dual-Wallet, poin yang dievaluasi hangus bulanan adalah Poin Operasional
  let pointsExpiring = 0;
  if (operationalPoints !== undefined) {
    pointsExpiring = operationalPoints;
  } else if (totalPoints > 50) {
    pointsExpiring = Math.min(totalPoints, Math.max(15, Math.round(totalPoints * 0.15)));
  }

  const expiryDate = endOfMonth.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return {
    pointsExpiring,
    expiryDate,
    daysRemaining,
    isWarningActive: daysRemaining <= 14 && pointsExpiring > 0,
  };
}

/**
 * Memproses siklus hangus poin (monthly point expiration).
 * PENTING: Tier pekerja tidak boleh terdegradasi karena masa kedaluwarsa poin.
 */
export async function processMonthlyPointsExpiry(
  workerId: string,
  expiredPoints: number,
  reason?: string
): Promise<{ success: boolean; newTotalPoints?: number }> {
  try {
    if (expiredPoints <= 0) return { success: true };

    const { data: worker, error: fetchErr } = await supabase
      .from('workers')
      .select('id, name, employee_id, total_points, operational_points, prestige_points, tier, bib_total_score')
      .eq('id', workerId)
      .maybeSingle();

    if (fetchErr || !worker) {
      return { success: false };
    }

    const currentOp = Number(worker.operational_points || 0);
    const actualDeduction = Math.min(currentOp, expiredPoints);
    if (actualDeduction <= 0) return { success: true, newTotalPoints: Number(worker.total_points || 0) };

    const newOp = currentOp - actualDeduction;
    const currentPr = Number(worker.prestige_points || 0);
    const newTotalPoints = newOp + currentPr;

    // Pertahankan tier pekerja agar tidak terdegradasi
    await supabase
      .from('workers')
      .update({
        operational_points: newOp,
        total_points: newTotalPoints,
        updated_at: new Date().toISOString(),
      })
      .eq('id', worker.id);

    await insertScoreHistory(worker.id, Number(worker.bib_total_score || 0), newTotalPoints).catch(() => { });

    const auditDetail =
      reason ||
      `Siklus Expired Poin Bulanan: -${actualDeduction} PTS Operasional (Evaluasi Liabilitas Stok). Saldo Prestasi (${currentPr} PTS) dan Tier ${worker.tier || 'Novice'} tetap dipertahankan.`;

    await logActivity(worker.id, worker.name, 'points_expired', auditDetail).catch(() => { });

    window.dispatchEvent(
      new CustomEvent('gappy_points_awarded', {
        detail: {
          workerId: worker.id,
          employeeId: worker.employee_id,
          newTotalPoints,
          pointsEarned: -actualDeduction,
        },
      })
    );

    console.info(
      `[supabaseService] Poin operasional pekerja ${worker.name} hangus berkala -${actualDeduction} PTS. Total baru: ${newTotalPoints} PTS.`
    );
    return { success: true, newTotalPoints };
  } catch (err: any) {
    console.warn('[supabaseService] Gagal memproses hangus poin:', err?.message);
    return { success: false };
  }
}

/**
 * Eksekusi massal siklus reset bulanan poin operasional seluruh pekerja gudang.
 */
export async function processMonthlyOperationalPointsReset(
  executedBy: string = 'System Automation'
): Promise<{ affectedWorkers: number; totalExpired: number }> {
  try {
    // 1. Coba panggil RPC atomic jika tersedia
    const { data: rpcData, error: rpcErr } = await supabase.rpc('rpc_process_monthly_points_reset');
    if (!rpcErr && rpcData && Array.isArray(rpcData) && rpcData.length > 0) {
      return {
        affectedWorkers: Number(rpcData[0].affected_workers || 0),
        totalExpired: Number(rpcData[0].total_points_expired || 0),
      };
    }

    // 2. Fallback client-side batch
    const { data: workersWithPoints, error: fetchErr } = await supabase
      .from('workers')
      .select('id, name, operational_points, prestige_points, total_points')
      .gt('operational_points', 0);

    if (fetchErr || !workersWithPoints || workersWithPoints.length === 0) {
      return { affectedWorkers: 0, totalExpired: 0 };
    }

    let totalExpired = 0;
    for (const w of workersWithPoints) {
      const expPts = Number(w.operational_points || 0);
      totalExpired += expPts;
      const prestigePts = Number(w.prestige_points || 0);

      await supabase
        .from('workers')
        .update({
          operational_points: 0,
          total_points: prestigePts,
          updated_at: new Date().toISOString(),
        })
        .eq('id', w.id);

      await logActivity(
        w.id,
        w.name,
        'points_expired',
        `Siklus Bulanan (${executedBy}): ${expPts} PTS Operasional hangus. Saldo Prestasi (${prestigePts} PTS) tetap aman.`
      ).catch(() => { });
    }

    return { affectedWorkers: workersWithPoints.length, totalExpired };
  } catch (err: any) {
    console.warn('[processMonthlyOperationalPointsReset] Exception:', err?.message);
    return { affectedWorkers: 0, totalExpired: 0 };
  }
}

// ─── Offboarding & Resignation Management Protocol (Phase 54) ────────────────

export interface OffboardWorkerResult {
  success: boolean;
  workerId: string;
  cancelledRedemptionsCount: number;
  message: string;
}

export async function offboardWorker(
  workerId: string,
  resignationReason: string,
  adminWorkerId: string,
  adminWorkerName: string = 'Administrator',
  cancelPendingRedemptions: boolean = true
): Promise<OffboardWorkerResult> {
  const { data: targetWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('id, name, employee_id, role, division, total_points, status')
    .eq('id', workerId)
    .single();

  if (fetchErr || !targetWorker) {
    throw new Error('Data pekerja tidak ditemukan di database.');
  }

  if (targetWorker.employee_id === 'SYS-ADMIN' || targetWorker.id === 'w-sysadmin') {
    throw new Error('Akun Super Administrator bawaan tidak dapat di-offboard.');
  }

  // 1. Batalkan klaim voucher fisik yang masih berstatus pending jika diminta
  let cancelledCount = 0;
  if (cancelPendingRedemptions) {
    try {
      const { data: pendings } = await supabase
        .from('redemption_history')
        .select('id')
        .eq('worker_id', workerId)
        .eq('status', 'pending');

      if (pendings && pendings.length > 0) {
        for (const p of pendings) {
          await cancelAndRefundRedemption(
            p.id,
            adminWorkerId,
            `Offboard Personel: ${resignationReason}`
          ).catch((e) => console.warn('[offboardWorker] Gagal membatalkan voucher:', e));
          cancelledCount++;
        }
      }
    } catch (err) {
      console.warn('[offboardWorker] Exception pembersihan voucher pending:', err);
    }
  }

  // 2. Soft-Deactivation: Update status pekerja menjadi 'resigned' beserta metadata
  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from('workers')
    .update({
      status: 'resigned',
      resigned_at: nowIso,
      resignation_reason: resignationReason,
      settlement_status: 'settled',
    })
    .eq('id', workerId);

  if (updateErr) {
    throw new Error(`Gagal memperbarui status offboard pekerja: ${updateErr.message}`);
  }

  // 3. Catat audit trail legal K3 / ISO 45001
  const detail = `Offboard / Resign Personel: ${targetWorker.name} (${targetWorker.employee_id}) [${targetWorker.division} - ${targetWorker.role}] oleh ${adminWorkerName}. Alasan: ${resignationReason}. ${cancelledCount} klaim voucher pending diselesaikan.`;
  await logActivity(
    targetWorker.id,
    targetWorker.name,
    'worker_offboarded',
    detail
  ).catch(() => { });

  return {
    success: true,
    workerId,
    cancelledRedemptionsCount: cancelledCount,
    message: `Pekerja ${targetWorker.name} berhasil di-offboard (Status: Resigned). Hak akses login diputus dan skor historis K3 dipertahankan secara utuh.`,
  };
}

export async function reactivateWorker(
  workerId: string,
  adminWorkerId: string,
  adminWorkerName: string = 'Administrator'
): Promise<void> {
  const { data: targetWorker, error: fetchErr } = await supabase
    .from('workers')
    .select('id, name, employee_id, role, division')
    .eq('id', workerId)
    .single();

  if (fetchErr || !targetWorker) {
    throw new Error('Data pekerja tidak ditemukan di database.');
  }

  const { error: updateErr } = await supabase
    .from('workers')
    .update({
      status: 'active',
      resigned_at: null,
      resignation_reason: null,
      settlement_status: 'settled',
    })
    .eq('id', workerId);

  if (updateErr) {
    throw new Error(`Gagal mengaktifkan kembali pekerja: ${updateErr.message}`);
  }

  await logActivity(
    targetWorker.id,
    targetWorker.name,
    'worker_reactivated',
    `Re-aktivasi Akun Pekerja: ${targetWorker.name} (${targetWorker.employee_id}) kembali aktif oleh ${adminWorkerName}`
  ).catch(() => { });
}



