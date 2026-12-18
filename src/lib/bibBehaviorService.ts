import { supabase } from './supabaseClient';
import { getTodayWibDateString, getWibDateString } from './dateUtils';
import { fetchAllSopModules, fetchWorkerSopProgress } from './sopService';
import type { WorkerSopProgress } from '../types/sop';
import { SystemConfigService } from '../domain/SystemConfigService';
import { WorkerEntity } from '../domain/WorkerEntity';

export interface BehaviorScoreBreakdown {
  /** Skor Behavior final (0–100 nilai riil, tanpa floor). */
  score: number;
  checklistDays: number;
  quizDays: number;
  targetWorkDays: number;
  sopCompleted: number;
  sopTotal: number;
  checklistScore: number; // 0-100 (bobot 40% dari Behavior)
  quizScore: number;      // 0-100 (bobot 30% dari Behavior)
  sopScore: number;       // 0-100 (bobot 30% dari Behavior)
  referenceDateWib: string;
  windowStartWib: string;
}

function shiftWibDate(yyyyMmDd: string, deltaDays: number): string {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Menghitung skor pilar Behavior (bobot 30% BIB) secara objektif & riil (0–100):
 *  - 40% Kepatuhan Pre-Shift Checklist (hari unik WIB / target hari kerja dalam 30 hari)
 *  - 30% Kepatuhan Kuis Safety Harian (hari unik WIB / target hari kerja dalam 30 hari)
 *  - 30% Penyelesaian Modul SOP K3 relevan sesuai divisi & peran
 *
 * Target default: 20 hari kerja / 30 hari (pola 4 grup 24 jam OFF-3-2-1 = 22.5 shift/30 hari
 * dengan toleransi 2–3 hari cuti/izin & pergeseran lintas tengah malam Shift 3).
 */
export async function computeWorkerBehaviorScore(
  worker: { id: string; role: string; division: string },
  options?: { referenceDateWib?: string }
): Promise<BehaviorScoreBreakdown> {
  const cfg = SystemConfigService.getConfig();
  const targetWorkDays = Math.max(1, Math.min(31, Math.round(Number(cfg.behaviorTargetWorkDays) || 20)));
  const refDate =
    options?.referenceDateWib && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDateWib.trim())
      ? options.referenceDateWib.trim()
      : getTodayWibDateString();
  const windowStartWib = shiftWibDate(refDate, -29);
  const startIso = new Date(`${windowStartWib}T00:00:00+07:00`).toISOString();
  const endIso = new Date(`${refDate}T23:59:59+07:00`).toISOString();
  const isHistoricalRef = refDate < getTodayWibDateString();

  const cleanId = worker.id.replace(/^w-/, '');

  const [activityRes, relevantSops, sopProgress] = await Promise.all([
    supabase
      .from('activity_log')
      .select('action, created_at')
      .or(`worker_id.eq.${worker.id},worker_id.eq.${cleanId}`)
      .in('action', ['checklist_completed', 'quiz_completed'])
      .gte('created_at', startIso)
      .lte('created_at', endIso)
      .limit(400),
    fetchAllSopModules(worker.division, worker.role).catch(() => []),
    fetchWorkerSopProgress(worker.id).catch(() => ({} as Record<string, WorkerSopProgress>)),
  ]);

  const checklistDateSet = new Set<string>();
  const quizDateSet = new Set<string>();

  if (!activityRes.error && Array.isArray(activityRes.data)) {
    for (const row of activityRes.data) {
      if (!row?.created_at) continue;
      const dayKey = getWibDateString(row.created_at);
      if (dayKey < windowStartWib || dayKey > refDate) continue;
      if (row.action === 'checklist_completed') checklistDateSet.add(dayKey);
      else if (row.action === 'quiz_completed') quizDateSet.add(dayKey);
    }
  }

  const checklistDays = checklistDateSet.size;
  const quizDays = quizDateSet.size;
  const activeSops = relevantSops.filter((m) => m.isActive !== false);
  const sopTotal = activeSops.length;
  const endMs = new Date(endIso).getTime();

  let sopCompleted = 0;
  for (const mod of activeSops) {
    const prog = sopProgress[mod.id];
    if (!prog?.isCompleted) continue;
    if (isHistoricalRef && prog.completedAt) {
      const compMs = new Date(prog.completedAt).getTime();
      if (!isNaN(compMs) && compMs > endMs) continue;
    }
    sopCompleted++;
  }

  const checklistScore = Math.min(100, Math.round((checklistDays / targetWorkDays) * 100));
  const quizScore = Math.min(100, Math.round((quizDays / targetWorkDays) * 100));
  const sopScore = sopTotal > 0 ? Math.min(100, Math.round((sopCompleted / sopTotal) * 100)) : 100;

  const score = Math.max(
    0,
    Math.min(100, Math.round(checklistScore * 0.4 + quizScore * 0.3 + sopScore * 0.3))
  );

  return {
    score,
    checklistDays,
    quizDays,
    targetWorkDays,
    sopCompleted,
    sopTotal,
    checklistScore,
    quizScore,
    sopScore,
    referenceDateWib: refDate,
    windowStartWib,
  };
}

/**
 * Menyelaraskan skor bib_behavior dan bib_total_score (rumus 30/30/40) di tabel workers
 * setelah pekerja menuntaskan Pre-Shift Checklist, Kuis Safety, atau Modul SOP.
 * Non-blocking agar tidak mengganggu alur utama apabila jaringan terganggu.
 */
export async function syncWorkerAutoBehavior(
  worker: { id: string; role: string; division: string }
): Promise<{ behavior: number; totalScore: number } | null> {
  try {
    const breakdown = await computeWorkerBehaviorScore(worker);
    const { data: row, error: fetchErr } = await supabase
      .from('workers')
      .select('bib_integrity, bib_benchmark')
      .eq('id', worker.id)
      .maybeSingle();

    if (fetchErr || !row) return null;

    const integrity = Number(row.bib_integrity ?? 0);
    const benchmark = Number(row.bib_benchmark ?? 0);
    const totalScore = WorkerEntity.calculateBibTotal(breakdown.score, integrity, benchmark);

    const { error: updateErr } = await supabase
      .from('workers')
      .update({
        bib_behavior: breakdown.score,
        bib_total_score: totalScore,
        updated_at: new Date().toISOString(),
      })
      .eq('id', worker.id);

    if (updateErr) {
      console.warn('[bibBehaviorService] Gagal update auto-behavior:', updateErr.message);
      return null;
    }

    return { behavior: breakdown.score, totalScore };
  } catch (err: any) {
    console.warn('[bibBehaviorService] syncWorkerAutoBehavior non-blocking error:', err?.message || err);
    return null;
  }
}
