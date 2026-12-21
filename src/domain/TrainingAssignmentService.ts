import { WorkerProfile } from '../types/assessment';
import { NotificationEngine } from './NotificationEngine';
import { logActivity } from '../lib/supabaseService';
import { supabase } from '../lib/supabaseClient';
import { safeLocalStorageSetItem } from '../lib/storageSanitizer';
import { fetchAllSopModules } from '../lib/sopService';
import { SopModule } from '../types/sop';
import { matrixEngine } from './CompetencyMatrixEngine';
import { formatIndonesianDate } from '../lib/dateUtils';
import { SopMappingService } from '../lib/sopMappingService';

export type TrainingAssignmentType = 'training' | 'retraining';
export type TrainingSourceType = 'manual' | 'audit_gap' | 'disciplinary_sp' | 'onboarding' | 'refresher';
export type TrainingAssignmentStatus = 'assigned' | 'in_progress' | 'completed' | 'needs_coaching' | 'cancelled';
export type TrainingCompletionMode = 'online_lms' | 'offline_class' | 'ojt' | 'admin_override';

export interface AssignGapTrainingParams {
  category: string;
  division: string;
  targetWorkers: WorkerProfile[];
  assignedBy?: string;
  gapScore?: number;
}

export interface CreateManualTrainingParams {
  assignmentType: TrainingAssignmentType;
  sourceType?: TrainingSourceType;
  sourceRefId?: string;
  modules: Array<{ id: string; code: string; title: string; category?: string }>;
  targetWorkers: WorkerProfile[];
  deadlineAt: string; // ISO timestamp
  assignedBy: string;
  notes?: string;
  maxAttempts?: number;
}

export interface TrainingAssignmentResult {
  success: boolean;
  assignedCount: number;
  skippedCount?: number;
  category: string;
  moduleCode: string;
  moduleTitle: string;
  deadlineDate: string;
}

export interface TrainingAssignmentRecord {
  id: string;
  category: string;
  division: string;
  moduleCode: string;
  moduleTitle: string;
  moduleId?: string;
  workerId: string;
  workerName?: string;
  assignmentType: TrainingAssignmentType;
  sourceType: TrainingSourceType;
  sourceRefId?: string;
  gapPercentage?: number;
  status: TrainingAssignmentStatus;
  assignedAt: string;
  assignedBy: string;
  deadlineAt: string; // ISO timestamp (source of truth untuk Overdue)
  deadlineDate: string; // Tampilan tanggal bahasa Indonesia
  isCompleted: boolean;
  completedAt?: string;
  completionMode?: TrainingCompletionMode;
  preTestScore?: number;
  postTestScore?: number;
  learningGain?: number;
  postTestAttempts?: number;
  maxAttempts?: number;
  coachingUnlockedAt?: string;
  coachingNotes?: string;
  notes?: string;
  cancelledReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
}

/**
 * Fallback pemetaan kategori audit kompetensi ke kode SOP default
 * (prioritas 1 kini memakai field dinamis sop_modules.audit_categories).
 */
export const CATEGORY_SOP_MAP: Record<string, string> = {
  EHS: 'SOP-HSE-03',
  K3: 'SOP-HSE-03',
  AM: 'SOP-MHE-01',
  MHE: 'SOP-MHE-01',
  FORKLIFT: 'SOP-MHE-01',
  ENG: 'SOP-MHE-01',
  WRH: 'SOP-WRH-02',
  WAREHOUSE: 'SOP-WRH-02',
  QC: 'SOP-WRH-02',
  MUTU: 'SOP-WRH-02',
  PRD: 'SOP-WRH-02',
  PD: 'SOP-WRH-02',
  LOG: 'SOP-INB-04',
  LOGISTIK: 'SOP-INB-04',
  INBOUND: 'SOP-INB-04',
  TIMBANGAN: 'SOP-INB-04',
  '5S': 'SOP-5S-05',
  GENERAL: 'SOP-5S-05',
  FI: 'SOP-5S-05',
  OUTBOUND: 'SOP-OUT-06',
  EKSPEDISI: 'SOP-OUT-06',
  EXPEDISI: 'SOP-OUT-06',
  ADMINISTRASI: 'SOP-OUT-06',
  MANAGERIAL: 'SOP-WRH-02',
  'SALES & SERVICE': 'SOP-OUT-06',
  HRD: 'SOP-5S-05',
};

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('training_assignments') && (msg.includes('does not exist') || msg.includes('could not find'))
  );
}

function computeDefaultDeadlineIso(fromIso?: string, days = 7): string {
  const base = fromIso ? new Date(fromIso) : new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + days);
    return fallback.toISOString();
  }
  base.setDate(base.getDate() + days);
  return base.toISOString();
}

function normalizeRecord(raw: any): TrainingAssignmentRecord {
  const assignedAt = raw.assignedAt || raw.assigned_at || new Date().toISOString();
  const deadlineAt = raw.deadlineAt || raw.deadline_at || computeDefaultDeadlineIso(assignedAt, 7);
  const isCompleted = Boolean(raw.isCompleted ?? raw.is_completed ?? raw.status === 'completed');
  const rawStatus = raw.status as TrainingAssignmentStatus | undefined;
  const status: TrainingAssignmentStatus =
    rawStatus && ['assigned', 'in_progress', 'completed', 'needs_coaching', 'cancelled'].includes(rawStatus)
      ? rawStatus
      : isCompleted
      ? 'completed'
      : 'assigned';

  return {
    id: String(raw.id),
    category: raw.category || 'Umum',
    division: raw.division || '-',
    moduleCode: raw.moduleCode || raw.module_code || 'SOP-GENERAL',
    moduleTitle: raw.moduleTitle || raw.module_title || 'Modul SOP',
    moduleId: raw.moduleId || raw.module_id || undefined,
    workerId: String(raw.workerId || raw.worker_id || ''),
    workerName: raw.workerName || raw.worker_name || undefined,
    assignmentType:
      raw.assignmentType === 'training' || raw.assignment_type === 'training' ? 'training' : 'retraining',
    sourceType: (raw.sourceType || raw.source_type || (String(raw.id || '').startsWith('assign-auto-') ? 'audit_gap' : 'manual')) as TrainingSourceType,
    sourceRefId: raw.sourceRefId || raw.source_ref_id || undefined,
    gapPercentage:
      raw.gapPercentage !== undefined && raw.gapPercentage !== null
        ? Number(raw.gapPercentage)
        : raw.gap_percentage !== undefined && raw.gap_percentage !== null
        ? Number(raw.gap_percentage)
        : undefined,
    status,
    assignedAt,
    assignedBy: raw.assignedBy || raw.assigned_by || 'Sistem',
    deadlineAt,
    deadlineDate: raw.deadlineDate || raw.deadline_date || formatIndonesianDate(deadlineAt, true),
    isCompleted: isCompleted || status === 'completed',
    completedAt: raw.completedAt || raw.completed_at || undefined,
    completionMode: (raw.completionMode || raw.completion_mode || 'online_lms') as TrainingCompletionMode,
    preTestScore:
      raw.preTestScore !== undefined && raw.preTestScore !== null
        ? Number(raw.preTestScore)
        : raw.pre_test_score !== undefined && raw.pre_test_score !== null
        ? Number(raw.pre_test_score)
        : undefined,
    postTestScore:
      raw.postTestScore !== undefined && raw.postTestScore !== null
        ? Number(raw.postTestScore)
        : raw.post_test_score !== undefined && raw.post_test_score !== null
        ? Number(raw.post_test_score)
        : undefined,
    learningGain:
      raw.learningGain !== undefined && raw.learningGain !== null
        ? Number(raw.learningGain)
        : raw.learning_gain !== undefined && raw.learning_gain !== null
        ? Number(raw.learning_gain)
        : undefined,
    postTestAttempts: Number(raw.postTestAttempts ?? raw.post_test_attempts ?? 0),
    maxAttempts: Number(raw.maxAttempts ?? raw.max_attempts ?? 3),
    coachingUnlockedAt: raw.coachingUnlockedAt || raw.coaching_unlocked_at || undefined,
    coachingNotes: raw.coachingNotes || raw.coaching_notes || undefined,
    notes: raw.notes || undefined,
    cancelledReason: raw.cancelledReason || raw.cancelled_reason || undefined,
    cancelledBy: raw.cancelledBy || raw.cancelled_by || undefined,
    cancelledAt: raw.cancelledAt || raw.cancelled_at || undefined,
  };
}

function toDbRow(r: TrainingAssignmentRecord): Record<string, any> {
  return {
    id: r.id,
    worker_id: r.workerId,
    worker_name: r.workerName || null,
    division: r.division || null,
    category: r.category || 'Umum',
    module_id: r.moduleId || null,
    module_code: r.moduleCode,
    module_title: r.moduleTitle,
    assignment_type: r.assignmentType || 'retraining',
    source_type: r.sourceType || 'manual',
    source_ref_id: r.sourceRefId || null,
    gap_percentage: r.gapPercentage ?? null,
    status: r.status || (r.isCompleted ? 'completed' : 'assigned'),
    is_completed: Boolean(r.isCompleted || r.status === 'completed'),
    assigned_by: r.assignedBy || 'Sistem',
    assigned_at: r.assignedAt,
    deadline_at: r.deadlineAt,
    deadline_date: r.deadlineDate,
    completed_at: r.completedAt || null,
    completion_mode: r.completionMode || 'online_lms',
    pre_test_score: r.preTestScore ?? null,
    post_test_score: r.postTestScore ?? null,
    learning_gain: r.learningGain ?? null,
    post_test_attempts: r.postTestAttempts ?? 0,
    max_attempts: r.maxAttempts ?? 3,
    coaching_unlocked_at: r.coachingUnlockedAt || null,
    coaching_notes: r.coachingNotes || null,
    notes: r.notes || null,
    cancelled_reason: r.cancelledReason || null,
    cancelled_by: r.cancelledBy || null,
    cancelled_at: r.cancelledAt || null,
    updated_at: new Date().toISOString(),
  };
}

/**
 * TrainingAssignmentService (v2 — Relational Table + Zero-Downtime Fallback)
 * Mengelola seluruh siklus Training & Re-Training lintas Audit BIB, Manual HR/SPV,
 * SP K3, dan Onboarding tanpa batas 200 record.
 */
export class TrainingAssignmentService {
  private static STORAGE_KEY = 'bib_gap_training_assignments_v1';
  public static readonly CLOUD_SETTINGS_KEY = 'bib_training_assignments_v1';
  public static readonly TABLE_NAME = 'training_assignments';

  /**
   * Cek akurat apakah penugasan sudah melewati batas waktu (berdasarkan deadlineAt aktual).
   */
  public static isOverdue(assignment: TrainingAssignmentRecord): boolean {
    if (!assignment) return false;
    if (assignment.isCompleted || assignment.status === 'completed' || assignment.status === 'cancelled') {
      return false;
    }
    const ts = new Date(assignment.deadlineAt || computeDefaultDeadlineIso(assignment.assignedAt, 7)).getTime();
    if (Number.isNaN(ts)) return false;
    return Date.now() > ts;
  }

  /**
   * Hitung sisa hari menuju deadline (negatif = terlambat N hari).
   */
  public static getDaysRemaining(assignment: TrainingAssignmentRecord): number {
    const ts = new Date(assignment.deadlineAt || computeDefaultDeadlineIso(assignment.assignedAt, 7)).getTime();
    if (Number.isNaN(ts)) return 0;
    return Math.ceil((ts - Date.now()) / (24 * 60 * 60 * 1000));
  }

  private static mergeAssignments(
    primary: TrainingAssignmentRecord[],
    secondary: TrainingAssignmentRecord[]
  ): TrainingAssignmentRecord[] {
    const map = new Map<string, TrainingAssignmentRecord>();
    for (const raw of [...primary, ...secondary]) {
      if (!raw || !raw.id) continue;
      const item = normalizeRecord(raw);
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const mergedCompleted = Boolean(existing.isCompleted || item.isCompleted);
        const mergedCancelled = existing.status === 'cancelled' || item.status === 'cancelled';
        const mergedStatus: TrainingAssignmentStatus = mergedCancelled
          ? 'cancelled'
          : mergedCompleted
          ? 'completed'
          : item.status || existing.status;

        map.set(item.id, {
          ...existing,
          ...item,
          status: mergedStatus,
          isCompleted: mergedCompleted && !mergedCancelled,
          completedAt: item.completedAt || existing.completedAt,
          postTestAttempts: Math.max(existing.postTestAttempts ?? 0, item.postTestAttempts ?? 0),
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.assignedAt || 0).getTime() - new Date(a.assignedAt || 0).getTime()
    );
  }

  /**
   * Tarik seluruh penugasan dari tabel relasional public.training_assignments
   * (fallback otomatis ke system_settings bila migration_training_v2.sql belum dijalankan).
   */
  public static async fetchFromSupabase(): Promise<TrainingAssignmentRecord[]> {
    const localList = this.getAssignments();
    try {
      const { data, error } = await supabase
        .from(this.TABLE_NAME)
        .select('*')
        .order('assigned_at', { ascending: false })
        .limit(2000);

      if (!error && Array.isArray(data)) {
        const remoteNormalized = data.map(normalizeRecord);
        safeLocalStorageSetItem(this.STORAGE_KEY, remoteNormalized);
        window.dispatchEvent(new CustomEvent('bib_training_assignments_updated'));
        return remoteNormalized;
      }

      if (!isMissingTableError(error)) {
        console.warn('[TrainingAssignmentService] Gagal memuat training_assignments:', error?.message);
        return localList;
      }
    } catch (err) {
      console.warn('[TrainingAssignmentService] Exception tabel training_assignments:', err);
    }

    // Fallback transisi ke legacy system_settings (zero downtime sebelum SQL v2 dijalankan)
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', this.CLOUD_SETTINGS_KEY)
        .maybeSingle();

      if (!error && data?.value) {
        const parsed = JSON.parse(data.value);
        if (Array.isArray(parsed)) {
          const merged = this.mergeAssignments(parsed.map(normalizeRecord), localList);
          safeLocalStorageSetItem(this.STORAGE_KEY, merged);
          window.dispatchEvent(new CustomEvent('bib_training_assignments_updated'));
          return merged;
        }
      }
    } catch {
      // ignore fallback error
    }
    return localList;
  }

  private static async pushLegacyBlob(list: TrainingAssignmentRecord[]): Promise<void> {
    await supabase.from('system_settings').upsert(
      {
        key: this.CLOUD_SETTINGS_KEY,
        value: JSON.stringify(list.slice(0, 500)),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  }

  private static async upsertRecordsToSupabase(changedRecords: TrainingAssignmentRecord[]): Promise<void> {
    if (changedRecords.length === 0) return;
    try {
      const rows = changedRecords.map(toDbRow);
      const { error } = await supabase
        .from(this.TABLE_NAME)
        .upsert(rows, { onConflict: 'id' });

      if (!error) {
        return;
      }

      if (!isMissingTableError(error)) {
        console.warn('[TrainingAssignmentService] Upsert training_assignments gagal:', error.message);
        return;
      }

      // Fallback legacy system_settings bila tabel v2 belum dimigrasi
      const { data } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', this.CLOUD_SETTINGS_KEY)
        .maybeSingle();

      let remoteList: TrainingAssignmentRecord[] = [];
      if (data?.value) {
        const parsed = JSON.parse(data.value);
        if (Array.isArray(parsed)) remoteList = parsed.map(normalizeRecord);
      }
      const merged = this.mergeAssignments(remoteList, changedRecords);
      await this.pushLegacyBlob(merged);
      safeLocalStorageSetItem(this.STORAGE_KEY, merged);
    } catch (err) {
      console.warn('[TrainingAssignmentService] Non-blocking cloud sync warning:', err);
    }
  }

  /**
   * Cari modul SOP paling cocok berdasarkan kategori audit, Role, & Divisi pekerja
   * melalui 4 lapis SopMappingService (TANPA fallback asal pilih allModules[0]).
   */
  public static findMatchingSopModule(
    category: string,
    allModules: SopModule[],
    workerRole?: string,
    workerDivision?: string
  ): SopModule | null {
    const res = SopMappingService.resolveSopModuleForCategory({
      category,
      allModules,
      workerRole,
      workerDivision,
      legacyFallbackMap: CATEGORY_SOP_MAP,
    });
    return res.module;
  }

  /**
   * Penugasan Training / Re-Training Manual Fleksibel (TRN-02)
   * Mendukung multi-modul, multi-pekerja, jenis Training vs Re-Training, & deadline bebas.
   */
  public static async createManualAssignments(
    params: CreateManualTrainingParams
  ): Promise<{ assignedCount: number; skippedCount: number; records: TrainingAssignmentRecord[] }> {
    const {
      assignmentType,
      sourceType = 'manual',
      sourceRefId,
      modules,
      targetWorkers,
      deadlineAt,
      assignedBy,
      notes,
      maxAttempts = 3,
    } = params;

    if (!modules || modules.length === 0) {
      throw new Error('Pilih minimal satu modul SOP / PDF untuk ditugaskan.');
    }
    if (!targetWorkers || targetWorkers.length === 0) {
      throw new Error('Pilih minimal satu pekerja penerima tugas.');
    }

    const parsedDeadline = new Date(deadlineAt);
    const validDeadlineIso = Number.isNaN(parsedDeadline.getTime())
      ? computeDefaultDeadlineIso(undefined, 7)
      : parsedDeadline.toISOString();
    const deadlineDateLabel = formatIndonesianDate(validDeadlineIso, true);

    const existingList = this.getAssignments();
    const activeKeySet = new Set(
      existingList
        .filter((a) => !a.isCompleted && a.status !== 'cancelled')
        .map((a) => `${a.workerId}::${a.moduleCode.toUpperCase()}`)
    );

    const newRecords: TrainingAssignmentRecord[] = [];
    const newNotifications: Array<{
      recipientId: string;
      recipientRole: 'worker';
      title: string;
      message: string;
      type: 'audit';
      metadata: Record<string, any>;
    }> = [];

    const seenPairs = new Set<string>();
    let skippedCount = 0;
    const baseTs = Date.now();
    const labelJenis = assignmentType === 'training' ? 'Training Wajib' : 'Re-Training Kompetensi';

    modules.forEach((mod, mIdx) => {
      targetWorkers.forEach((w, wIdx) => {
        if (!w?.id) return;
        const pairKey = `${w.id}::${mod.code.toUpperCase()}`;
        if (seenPairs.has(pairKey)) return;
        seenPairs.add(pairKey);

        if (activeKeySet.has(pairKey)) {
          skippedCount++;
          return;
        }

        const seq = mIdx * targetWorkers.length + wIdx;
        const record: TrainingAssignmentRecord = {
          id: `assign-${assignmentType === 'training' ? 'trn' : 'rtr'}-${baseTs + seq}-${w.id.slice(0, 6)}`,
          category: mod.category || 'Umum',
          division: w.division || '-',
          moduleId: mod.id,
          moduleCode: mod.code,
          moduleTitle: mod.title,
          workerId: w.id,
          workerName: w.name,
          assignmentType,
          sourceType,
          sourceRefId,
          status: 'assigned',
          isCompleted: false,
          assignedAt: new Date(baseTs + seq).toISOString(),
          assignedBy: assignedBy || 'HR & Trainer',
          deadlineAt: validDeadlineIso,
          deadlineDate: deadlineDateLabel,
          completionMode: 'online_lms',
          postTestAttempts: 0,
          maxAttempts,
          notes: notes?.trim() || undefined,
        };

        newRecords.push(record);
        newNotifications.push({
          recipientId: w.id,
          recipientRole: 'worker',
          title: `${assignmentType === 'training' ? '📘' : '🚨'} Penugasan ${labelJenis}: ${mod.code}`,
          message: `${assignedBy} menugaskan modul ${mod.title} (${mod.code}).${notes?.trim() ? ` Catatan: ${notes.trim()}.` : ''} Batas waktu: ${deadlineDateLabel}.`,
          type: 'audit',
          metadata: {
            dedupeKey: `${assignmentType}:${w.id}:${mod.code}:${validDeadlineIso.slice(0, 10)}`,
            assignmentId: record.id,
            assignmentType,
            sourceType,
            moduleId: mod.id,
            moduleCode: mod.code,
            moduleTitle: mod.title,
            deadlineDate: deadlineDateLabel,
            assignedBy,
          },
        });
      });
    });

    if (newRecords.length > 0) {
      await this.recordAssignmentsBatch(newRecords);
      NotificationEngine.addNotificationsBatch(newNotifications);

      logActivity(
        newRecords[0].workerId,
        assignedBy,
        'training_assigned',
        `Menugaskan ${labelJenis} (${modules.map((m) => m.code).join(', ')}) kepada ${newRecords.length} penugasan (tenggat ${deadlineDateLabel})`
      ).catch(() => {});
    }

    window.dispatchEvent(new CustomEvent('bib_training_assignments_updated'));
    return { assignedCount: newRecords.length, skippedCount, records: newRecords };
  }

  /**
   * Penugasan Re-Training Otomatis 100% pasca-audit (kategori < 75%)
   */
  public static async evaluateAndAutoAssign(
    worker: WorkerProfile,
    auditedScores: Record<string, number>,
    assignedBy: string = 'Sistem Audit Otomatis (BIB Engine)'
  ): Promise<TrainingAssignmentResult[]> {
    if (!worker || !auditedScores) return [];

    try {
      const summaries = matrixEngine.calculateCategorySummaries(worker.role, auditedScores);
      const weakCategories = summaries.filter((s) => s.maxScore > 0 && s.percentage < 75);
      if (weakCategories.length === 0) return [];

      const [allModules] = await Promise.all([
        fetchAllSopModules().catch(() => []),
        SopMappingService.fetchFromSupabase().catch(() => null),
      ]);
      if (!allModules || allModules.length === 0) return [];

      const activeAssignments = this.getActiveAssignmentsForWorker(worker.id);
      const results: TrainingAssignmentResult[] = [];
      const newRecords: TrainingAssignmentRecord[] = [];
      const newNotifications: Array<{
        recipientId: string;
        recipientRole: 'worker';
        title: string;
        message: string;
        type: 'audit';
        metadata: Record<string, any>;
      }> = [];

      for (const weak of weakCategories) {
        const resolution = SopMappingService.resolveSopModuleForCategory({
          category: weak.category,
          allModules,
          workerRole: worker.role,
          workerDivision: worker.division,
          legacyFallbackMap: CATEGORY_SOP_MAP,
        });
        const matchingModule = resolution.module;

        // Anti-salah-tunjuk: jika kategori belum punya mapping SOP, jangan asal pilih modul lain
        if (!matchingModule) {
          if (resolution.matchSource === 'unmapped') {
            const todayKey = new Date().toISOString().slice(0, 10);
            NotificationEngine.addNotification({
              recipientId: 'supervisor',
              recipientRole: 'supervisor',
              title: `⚠️ Mapping SOP Belum Diatur: Kategori ${weak.category}`,
              message: `Audit ${worker.name} (${worker.role} · ${worker.division}) memiliki gap di kategori ${weak.category} (${weak.percentage}%), namun belum ada modul SOP yang ditautkan. Atur di "Pengaturan Mapping SOP" atau tugaskan manual.`,
              type: 'audit',
              metadata: {
                dedupeKey: `unmapped_sop:${weak.category.toUpperCase()}:${worker.id}:${todayKey}`,
                category: weak.category,
                workerId: worker.id,
              },
            });
          }
          continue;
        }

        const isAlreadyAssigned =
          activeAssignments.some(
            (a) => a.moduleCode === matchingModule.code && !a.isCompleted && a.status !== 'cancelled'
          ) || newRecords.some((r) => r.moduleCode === matchingModule.code);
        if (isAlreadyAssigned) continue;

        const deadlineIso = computeDefaultDeadlineIso(undefined, 7);
        const deadlineDateStr = formatIndonesianDate(deadlineIso, true);

        const record: TrainingAssignmentRecord = {
          id: `assign-auto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          category: weak.category,
          division: worker.division,
          moduleCode: matchingModule.code,
          moduleTitle: matchingModule.title,
          moduleId: matchingModule.id,
          workerId: worker.id,
          workerName: worker.name,
          assignmentType: 'retraining',
          sourceType: 'audit_gap',
          gapPercentage: Math.round(100 - weak.percentage),
          status: 'assigned',
          assignedAt: new Date().toISOString(),
          assignedBy,
          deadlineAt: deadlineIso,
          deadlineDate: deadlineDateStr,
          isCompleted: false,
          completionMode: 'online_lms',
          postTestAttempts: 0,
          maxAttempts: (matchingModule as any).maxPostTestAttempts ?? 3,
        };

        newRecords.push(record);
        newNotifications.push({
          recipientId: worker.id,
          recipientRole: 'worker',
          title: `🚨 Penugasan Re-Training Wajib: ${weak.category}`,
          message: `Berdasarkan hasil evaluasi audit Divisi ${worker.division}, skor kategori ${weak.category} (${weak.percentage}%) berada di bawah standar. Anda wajib menyelesaikan ${matchingModule.title} (${matchingModule.code}) sebelum ${deadlineDateStr}.`,
          type: 'audit',
          metadata: {
            dedupeKey: `retrain:${worker.id}:${matchingModule.code}`,
            assignmentId: record.id,
            category: weak.category,
            division: worker.division,
            moduleId: matchingModule.id,
            moduleCode: matchingModule.code,
            moduleTitle: matchingModule.title,
            deadlineDate: deadlineDateStr,
            assignedBy,
            gapPercentage: Math.round(100 - weak.percentage),
          },
        });

        logActivity(
          worker.id,
          worker.name,
          'training_assigned',
          `Otomatis ditugaskan Re-Training: ${matchingModule.title} (Kategori ${weak.category} - ${weak.percentage}%)`
        ).catch(() => {});

        results.push({
          success: true,
          assignedCount: 1,
          category: weak.category,
          moduleCode: matchingModule.code,
          moduleTitle: matchingModule.title,
          deadlineDate: deadlineDateStr,
        });
      }

      if (newRecords.length > 0) {
        await this.recordAssignmentsBatch(newRecords);
        NotificationEngine.addNotificationsBatch(newNotifications);
      }

      if (results.length > 0) {
        window.dispatchEvent(new CustomEvent('bib_training_assignments_updated', { detail: { workerId: worker.id } }));
      }

      return results;
    } catch (err) {
      console.warn('[TrainingAssignmentService] Gagal memproses auto-assign training:', err);
      return [];
    }
  }

  /**
   * Penugasan batch dari modal Gap Analysis (kompatibel penuh dengan caller existing)
   */
  public static async assignGapTraining(params: AssignGapTrainingParams): Promise<TrainingAssignmentResult> {
    const { category, division, targetWorkers, assignedBy = 'Supervisor Logistik & HSE' } = params;

    if (!targetWorkers || targetWorkers.length === 0) {
      throw new Error('Tidak ada personel pekerja yang dipilih untuk penugasan training.');
    }

    const [allModules] = await Promise.all([
      fetchAllSopModules().catch(() => []),
      SopMappingService.fetchFromSupabase().catch(() => null),
    ]);
    const sampleWorker = targetWorkers[0];
    const matchingModule = this.findMatchingSopModule(
      category,
      allModules,
      sampleWorker?.role,
      sampleWorker?.division || division
    );
    if (!matchingModule) {
      throw new Error(
        `Belum ada modul SOP yang dipetakan untuk kategori "${category}". Atur terlebih dahulu di menu "Mapping Kategori SOP" atau gunakan tombol "+ Tugaskan Training" untuk memilih modul secara manual.`
      );
    }
    const moduleCode = matchingModule.code;
    const moduleTitle = matchingModule.title;
    const deadlineIso = computeDefaultDeadlineIso(undefined, 7);
    const deadlineDate = formatIndonesianDate(deadlineIso, true);

    const res = await this.createManualAssignments({
      assignmentType: 'retraining',
      sourceType: 'audit_gap',
      modules: [
        {
          id: matchingModule?.id || moduleCode,
          code: moduleCode,
          title: moduleTitle,
          category,
        },
      ],
      targetWorkers,
      deadlineAt: deadlineIso,
      assignedBy,
      notes: `Gap kategori ${category} (${division})`,
    });

    return {
      success: true,
      assignedCount: res.assignedCount,
      skippedCount: res.skippedCount,
      category,
      moduleCode,
      moduleTitle,
      deadlineDate,
    };
  }

  /**
   * Perpanjang tenggat waktu satu penugasan (+N hari atau tanggal kustom)
   */
  public static async extendDeadline(
    assignmentId: string,
    extraDays: number,
    actorName: string
  ): Promise<TrainingAssignmentRecord | null> {
    const list = this.getAssignments();
    const target = list.find((a) => a.id === assignmentId);
    if (!target || target.isCompleted || target.status === 'cancelled') return null;

    const baseDate = new Date(Math.max(Date.now(), new Date(target.deadlineAt || Date.now()).getTime()));
    baseDate.setDate(baseDate.getDate() + Math.max(1, extraDays));
    target.deadlineAt = baseDate.toISOString();
    target.deadlineDate = formatIndonesianDate(target.deadlineAt, true);

    safeLocalStorageSetItem(this.STORAGE_KEY, list);
    await this.upsertRecordsToSupabase([target]);

    NotificationEngine.addNotification({
      recipientId: target.workerId,
      recipientRole: 'worker',
      title: `📅 Tenggat ${target.assignmentType === 'training' ? 'Training' : 'Re-Training'} Diperpanjang`,
      message: `Tenggat modul ${target.moduleTitle} (${target.moduleCode}) diperpanjang oleh ${actorName} hingga ${target.deadlineDate}.`,
      type: 'audit',
      metadata: {
        dedupeKey: `extend:${target.id}:${target.deadlineAt.slice(0, 10)}`,
        assignmentId: target.id,
        moduleCode: target.moduleCode,
      },
    });

    logActivity(
      target.workerId,
      actorName,
      'training_deadline_extended',
      `Perpanjang tenggat ${target.moduleCode} (+${extraDays} hari → ${target.deadlineDate})`
    ).catch(() => {});

    window.dispatchEvent(new CustomEvent('bib_training_assignments_updated', { detail: { id: assignmentId } }));
    return target;
  }

  /**
   * Batalkan penugasan dengan alasan teraudit (tidak menghapus riwayat diam-diam)
   */
  public static async cancelAssignment(
    assignmentId: string,
    reason: string,
    actorName: string
  ): Promise<boolean> {
    const cleanReason = reason.trim();
    if (!cleanReason) return false;

    const list = this.getAssignments();
    const target = list.find((a) => a.id === assignmentId);
    if (!target || target.isCompleted || target.status === 'cancelled') return false;

    target.status = 'cancelled';
    target.isCompleted = false;
    target.cancelledReason = cleanReason;
    target.cancelledBy = actorName;
    target.cancelledAt = new Date().toISOString();

    safeLocalStorageSetItem(this.STORAGE_KEY, list);
    await this.upsertRecordsToSupabase([target]);

    logActivity(
      target.workerId,
      actorName,
      'training_cancelled',
      `Membatalkan penugasan ${target.moduleCode} (${target.workerName || target.workerId}): ${cleanReason}`
    ).catch(() => {});

    window.dispatchEvent(new CustomEvent('bib_training_assignments_updated', { detail: { id: assignmentId } }));
    return true;
  }

  /**
   * Ingatkan massal khusus penugasan yang Overdue (terisolasi per pekerja + dedupe harian anti-spam)
   */
  public static sendBulkOverdueReminders(
    overdueItems: TrainingAssignmentRecord[],
    actorName: string
  ): number {
    if (!overdueItems || overdueItems.length === 0) return 0;
    const todayKey = new Date().toISOString().slice(0, 10);
    const batch = overdueItems
      .filter((item) => !item.isCompleted && item.status !== 'cancelled')
      .map((item) => ({
        recipientId: item.workerId,
        recipientRole: 'worker' as const,
        title: `⏰ Pengingat Mendesak (Overdue): ${item.moduleCode}`,
        message: `Penugasan ${item.assignmentType === 'training' ? 'Training' : 'Re-Training'} "${item.moduleTitle}" telah melewati tenggat (${item.deadlineDate}). Harap segera selesaikan hari ini. — ${actorName}`,
        type: 'audit' as const,
        metadata: {
          dedupeKey: `overdue_reminder:${item.workerId}:${item.moduleCode}:${todayKey}`,
          assignmentId: item.id,
          moduleCode: item.moduleCode,
        },
      }));

    if (batch.length > 0) {
      NotificationEngine.addNotificationsBatch(batch);
    }
    return batch.length;
  }

  /**
   * Catat kegagalan Post-Test pada penugasan aktif (untuk batas 3x percobaan & eskalasi coaching)
   */
  public static async recordPostTestAttempt(params: {
    workerId: string;
    moduleCodeOrId: string;
    preTestScore?: number;
    postTestScore: number;
    passed: boolean;
    workerName?: string;
  }): Promise<{ lockedForCoaching: boolean; attempts: number; maxAttempts: number }> {
    const list = this.getAssignments();
    const target = list.find(
      (a) =>
        a.workerId === params.workerId &&
        !a.isCompleted &&
        a.status !== 'cancelled' &&
        (a.moduleCode === params.moduleCodeOrId || a.moduleId === params.moduleCodeOrId)
    );

    if (!target) {
      return { lockedForCoaching: false, attempts: 0, maxAttempts: 3 };
    }

    const maxAttempts = target.maxAttempts || 3;
    const nextAttempts = (target.postTestAttempts || 0) + 1;
    target.postTestAttempts = nextAttempts;
    if (params.preTestScore !== undefined) target.preTestScore = params.preTestScore;
    target.postTestScore = params.postTestScore;
    if (target.preTestScore !== undefined) {
      target.learningGain = params.postTestScore - target.preTestScore;
    }

    let lockedForCoaching = false;
    if (!params.passed) {
      if (nextAttempts >= maxAttempts) {
        target.status = 'needs_coaching';
        lockedForCoaching = true;
        NotificationEngine.addNotification({
          recipientId: 'supervisor',
          recipientRole: 'supervisor',
          title: `🎓 Eskalasi Coaching: Gagal Post-Test ${nextAttempts}×`,
          message: `${params.workerName || target.workerName || 'Pekerja'} gagal Post-Test ${target.moduleCode} sebanyak ${nextAttempts}/${maxAttempts} kali (skor terakhir ${params.postTestScore}%). Mohon lakukan coaching langsung lalu buka ulang akses tes di panel Monitoring Training.`,
          type: 'audit',
          metadata: {
            dedupeKey: `coaching_lock:${target.id}:${nextAttempts}`,
            assignmentId: target.id,
            workerId: target.workerId,
            moduleCode: target.moduleCode,
          },
        });
      } else {
        target.status = 'in_progress';
      }
      safeLocalStorageSetItem(this.STORAGE_KEY, list);
      await this.upsertRecordsToSupabase([target]);
      window.dispatchEvent(new CustomEvent('bib_training_assignments_updated', { detail: { id: target.id } }));
    }

    return { lockedForCoaching, attempts: nextAttempts, maxAttempts };
  }

  /**
   * Buka kembali akses Post-Test setelah Supervisor/Trainer melakukan coaching langsung
   */
  public static async unlockAfterCoaching(
    assignmentId: string,
    coachingNotes: string,
    actorName: string
  ): Promise<boolean> {
    const list = this.getAssignments();
    const target = list.find((a) => a.id === assignmentId);
    if (!target || target.isCompleted || target.status === 'cancelled') return false;

    target.status = 'in_progress';
    target.postTestAttempts = 0;
    target.coachingUnlockedAt = new Date().toISOString();
    target.coachingNotes = coachingNotes.trim() || `Coaching tatap muka oleh ${actorName}`;

    safeLocalStorageSetItem(this.STORAGE_KEY, list);
    await this.upsertRecordsToSupabase([target]);

    NotificationEngine.addNotification({
      recipientId: target.workerId,
      recipientRole: 'worker',
      title: `🔓 Akses Post-Test ${target.moduleCode} Dibuka Kembali`,
      message: `${actorName} telah mencatat sesi coaching Anda. Anda mendapat kesempatan ulang Post-Test modul ${target.moduleTitle}.`,
      type: 'audit',
      metadata: {
        dedupeKey: `coaching_unlock:${target.id}:${Date.now()}`,
        assignmentId: target.id,
        moduleCode: target.moduleCode,
      },
    });

    logActivity(
      target.workerId,
      actorName,
      'training_coaching_unlocked',
      `Membuka ulang Post-Test ${target.moduleCode} pasca-coaching: ${target.coachingNotes}`
    ).catch(() => {});

    window.dispatchEvent(new CustomEvent('bib_training_assignments_updated', { detail: { id: assignmentId } }));
    return true;
  }

  /**
   * Mengambil daftar tugas pelatihan aktif untuk pekerja tertentu (tidak termasuk selesai & dibatalkan)
   */
  public static getActiveAssignmentsForWorker(workerId: string): TrainingAssignmentRecord[] {
    try {
      const list = this.getAssignments();
      return list.filter((a) => a.workerId === workerId && !a.isCompleted && a.status !== 'cancelled');
    } catch {
      return [];
    }
  }

  /**
   * Menandai penugasan sebagai selesai (Online LMS maupun Verifikasi Offline/OJT teraudit)
   */
  public static markAssignmentCompleted(
    workerId: string,
    moduleCodeOrId: string,
    workerName?: string,
    meta?: {
      completionMode?: TrainingCompletionMode;
      preTestScore?: number;
      postTestScore?: number;
      postTestAttempts?: number;
      notes?: string;
      verifiedBy?: string;
    }
  ): boolean {
    try {
      const list = this.getAssignments();
      const updatedRecords: TrainingAssignmentRecord[] = [];

      for (const item of list) {
        if (
          item.workerId === workerId &&
          !item.isCompleted &&
          item.status !== 'cancelled' &&
          (item.moduleCode === moduleCodeOrId || item.moduleId === moduleCodeOrId || item.id === moduleCodeOrId)
        ) {
          item.isCompleted = true;
          item.status = 'completed';
          item.completedAt = new Date().toISOString();
          item.completionMode = meta?.completionMode || 'online_lms';
          if (meta?.preTestScore !== undefined) item.preTestScore = meta.preTestScore;
          if (meta?.postTestScore !== undefined) item.postTestScore = meta.postTestScore;
          if (item.preTestScore !== undefined && item.postTestScore !== undefined) {
            item.learningGain = item.postTestScore - item.preTestScore;
          }
          if (meta?.postTestAttempts !== undefined) {
            item.postTestAttempts = Math.max(item.postTestAttempts || 0, meta.postTestAttempts);
          }
          if (meta?.notes?.trim()) {
            item.notes = item.notes ? `${item.notes} · ${meta.notes.trim()}` : meta.notes.trim();
          }

          updatedRecords.push(item);

          NotificationEngine.addNotification({
            recipientId: 'supervisor',
            recipientRole: 'supervisor',
            title: `✅ ${item.assignmentType === 'training' ? 'Training' : 'Re-Training'} Selesai`,
            message: `${workerName || item.workerName || 'Pekerja'} telah menyelesaikan modul ${item.moduleTitle} (${item.moduleCode})${item.postTestScore !== undefined ? ` dengan skor Post-Test ${item.postTestScore}%` : ''}.`,
            type: 'audit',
            metadata: {
              assignmentId: item.id,
              workerId,
              moduleCode: item.moduleCode,
              category: item.category,
              completedAt: item.completedAt,
            },
          });

          logActivity(
            workerId,
            meta?.verifiedBy || workerName || item.workerName || 'Pekerja',
            'training_completed',
            `Menyelesaikan ${item.assignmentType} ${item.moduleCode} (${item.completionMode}${item.postTestScore !== undefined ? `, Post-Test ${item.postTestScore}%` : ''})`
          ).catch(() => {});
        }
      }

      if (updatedRecords.length > 0) {
        safeLocalStorageSetItem(this.STORAGE_KEY, list);
        this.upsertRecordsToSupabase(updatedRecords).catch(() => {});
        window.dispatchEvent(
          new CustomEvent('bib_training_assignments_updated', {
            detail: { workerId, moduleCodeOrId },
          })
        );
        return true;
      }

      return false;
    } catch (e) {
      console.warn('[TrainingAssignmentService] Gagal menandai tugas selesai:', e);
      return false;
    }
  }

  public static getAssignments(): TrainingAssignmentRecord[] {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(normalizeRecord) : [];
    } catch {
      return [];
    }
  }

  private static async recordAssignmentsBatch(assignments: TrainingAssignmentRecord[]): Promise<void> {
    if (!assignments || assignments.length === 0) return;
    try {
      const list = this.getAssignments();
      const merged = this.mergeAssignments(assignments, list);
      safeLocalStorageSetItem(this.STORAGE_KEY, merged);
      await this.upsertRecordsToSupabase(assignments);
    } catch (e) {
      console.warn('[TrainingAssignmentService] Failed to cache batch assignments:', e);
    }
  }
}
