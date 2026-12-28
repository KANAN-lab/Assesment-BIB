import {
  ShiftHandoverEntity,
  ShiftHandoverRead,
  HandoverStatus,
  ConditionStatus,
  HandoverTargetScope,
} from '../types/handover';
import { WorkerProfile } from '../types/assessment';
import { NotificationEngine } from './NotificationEngine';
import { RoleEntity } from './RoleEntity';

export interface HandoverReadAuditEntry extends ShiftHandoverRead {
  worker_name: string;
  worker_role: string;
  worker_division: string;
  worker_employee_id?: string;
  is_in_target: boolean;
  is_first_reader: boolean;
  elapsed_minutes_from_created: number;
}

export interface HandoverReadAuditSummary {
  targetScope: HandoverTargetScope;
  targetLabel: string;
  targetWorkers: WorkerProfile[];
  readers: HandoverReadAuditEntry[];
  unreadWorkers: WorkerProfile[];
  targetCount: number;
  targetReadCount: number;
  totalReadCount: number;
  completionPercent: number;
  isFullyRead: boolean;
}

/**
 * ShiftHandoverManager (OOP Domain Service & State Machine)
 * Encapsulates the business rules for operational shift handover:
 * valid status transitions, condition escalation, 90-minute overdue detection,
 * 24-hour auto-archival policies, and multi-reader audit calculation.
 */
export class ShiftHandoverManager {
  public static readonly ARCHIVE_EXPIRATION_HOURS = 24;
  public static readonly OVERDUE_MINUTES_THRESHOLD = 90;

  /**
   * Menghitung selisih durasi dalam menit sejak log handover dibuat hingga waktu tertentu (default: sekarang)
   */
  public static getElapsedMinutes(createdAtStr: string, referenceAtStr?: string): number {
    const itemTime = new Date(createdAtStr).getTime();
    const refTime = referenceAtStr ? new Date(referenceAtStr).getTime() : Date.now();
    if (isNaN(itemTime) || isNaN(refTime)) return 0;
    return Math.max(0, Math.floor((refTime - itemTime) / (60 * 1000)));
  }

  /**
   * Menentukan scope target penerima secara konsisten (mendukung data lama maupun baru)
   */
  public static resolveTargetScope(item: ShiftHandoverEntity): HandoverTargetScope {
    if (item.target_scope === 'division' || item.target_scope === 'specific' || item.target_scope === 'general') {
      return item.target_scope;
    }
    if ((item.target_worker_ids && item.target_worker_ids.length > 0) || item.next_supervisor_id) {
      return 'specific';
    }
    if (item.target_division && item.target_division.trim()) {
      return 'division';
    }
    return 'general';
  }

  /**
   * Daftar ID target spesifik (gabungan target_worker_ids dan next_supervisor_id lama)
   */
  public static getSpecificTargetIds(item: ShiftHandoverEntity): string[] {
    const ids = new Set<string>();
    if (Array.isArray(item.target_worker_ids)) {
      item.target_worker_ids.forEach((id) => {
        if (id && id.trim()) ids.add(id.trim());
      });
    }
    if (item.next_supervisor_id && item.next_supervisor_id.trim()) {
      ids.add(item.next_supervisor_id.trim());
    }
    return Array.from(ids);
  }

  /**
   * Daftar pembaca terdeduplikasi (gabungan shift_handover_reads + kolom legacy acknowledged_by)
   */
  public static getNormalizedReads(item: ShiftHandoverEntity): ShiftHandoverRead[] {
    const map = new Map<string, ShiftHandoverRead>();

    if (Array.isArray(item.reads)) {
      for (const r of item.reads) {
        if (!r?.worker_id) continue;
        const existing = map.get(r.worker_id);
        if (!existing || new Date(r.read_at).getTime() < new Date(existing.read_at).getTime()) {
          map.set(r.worker_id, r);
        }
      }
    }

    // Fallback data lama sebelum tabel shift_handover_reads
    if (item.acknowledged_by && !map.has(item.acknowledged_by)) {
      map.set(item.acknowledged_by, {
        handover_id: item.id,
        worker_id: item.acknowledged_by,
        read_at: item.acknowledged_at || item.created_at,
        worker_name: item.acknowledged_by_name,
      });
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(a.read_at).getTime() - new Date(b.read_at).getTime()
    );
  }

  /**
   * Mengecek apakah pekerja tertentu sudah tercatat membaca handover ini
   */
  public static hasWorkerRead(item: ShiftHandoverEntity, workerId?: string | null): boolean {
    if (!workerId) return false;
    if (item.acknowledged_by === workerId) return true;
    return Array.isArray(item.reads) && item.reads.some((r) => r.worker_id === workerId);
  }

  /**
   * Normalisasi pembandingan nama/kode divisi
   */
  private static isSameDivision(divA?: string | null, divB?: string | null): boolean {
    if (!divA || !divB) return false;
    return divA.trim().toLowerCase() === divB.trim().toLowerCase();
  }

  /**
   * Mengecek apakah seorang pekerja termasuk dalam target wajib baca handover ini
   */
  public static isWorkerInTarget(
    item: ShiftHandoverEntity,
    worker: { id: string; division?: string | null; role?: string | null; status?: string | null }
  ): boolean {
    if (!worker?.id) return false;
    if (worker.id === item.author_id) return false;
    if (worker.status && worker.status !== 'active') return false;

    const scope = ShiftHandoverManager.resolveTargetScope(item);
    const isAdmin = worker.role ? RoleEntity.resolveSystemRole(worker.role) === 'admin' : false;

    if (scope === 'specific') {
      return ShiftHandoverManager.getSpecificTargetIds(item).includes(worker.id);
    }

    // System Administrator tidak masuk target operasional divisi/general kecuali ditunjuk langsung
    if (isAdmin) return false;

    if (scope === 'division') {
      return ShiftHandoverManager.isSameDivision(item.target_division, worker.division);
    }

    return true;
  }

  /**
   * Label ringkas target penerima untuk tampilan kartu & audit
   */
  public static getTargetLabel(item: ShiftHandoverEntity, allWorkers: WorkerProfile[] = []): string {
    const scope = ShiftHandoverManager.resolveTargetScope(item);
    if (scope === 'division') {
      return `Divisi ${item.target_division || '-'}`;
    }
    if (scope === 'specific') {
      const ids = ShiftHandoverManager.getSpecificTargetIds(item);
      if (ids.length === 1) {
        const found = allWorkers.find((w) => w.id === ids[0]);
        return found ? `Khusus: ${found.name}` : '1 Orang Spesifik';
      }
      return `${ids.length} Orang Spesifik`;
    }
    return 'Semua Tim';
  }

  /**
   * Menyusun ringkasan audit lengkap: siapa yang sudah membaca, siapa yang belum membaca,
   * persentase ketercapaian, dan waktu respons masing-masing pembaca.
   */
  public static getReadAuditSummary(
    item: ShiftHandoverEntity,
    allWorkers: WorkerProfile[] = []
  ): HandoverReadAuditSummary {
    const targetScope = ShiftHandoverManager.resolveTargetScope(item);
    const workerById = new Map<string, WorkerProfile>();
    allWorkers.forEach((w) => workerById.set(w.id, w));

    const targetWorkers = allWorkers
      .filter((w) => ShiftHandoverManager.isWorkerInTarget(item, w))
      .sort((a, b) => {
        // Prioritaskan pengawas/manajemen di urutan atas agar mudah diaudit
        const aMgmt = RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(a.role)) ? 0 : 1;
        const bMgmt = RoleEntity.isManagementRole(RoleEntity.resolveSystemRole(b.role)) ? 0 : 1;
        if (aMgmt !== bMgmt) return aMgmt - bMgmt;
        return (a.name || '').localeCompare(b.name || '', 'id');
      });

    const targetIdSet = new Set(targetWorkers.map((w) => w.id));
    const normalizedReads = ShiftHandoverManager.getNormalizedReads(item);
    const readerIdSet = new Set(normalizedReads.map((r) => r.worker_id));

    const readers: HandoverReadAuditEntry[] = normalizedReads.map((r, idx) => {
      const profile = workerById.get(r.worker_id);
      return {
        ...r,
        worker_name: r.worker_name || profile?.name || 'Rekan Tim',
        worker_role: r.worker_role || profile?.role || '-',
        worker_division: r.worker_division || profile?.division || '-',
        worker_avatar: r.worker_avatar || profile?.avatar,
        worker_employee_id: profile?.employeeId,
        is_in_target: targetWorkers.length > 0 ? targetIdSet.has(r.worker_id) : true,
        is_first_reader: idx === 0,
        elapsed_minutes_from_created: ShiftHandoverManager.getElapsedMinutes(item.created_at, r.read_at),
      };
    });

    const unreadWorkers = targetWorkers.filter((w) => !readerIdSet.has(w.id));
    const targetCount = targetWorkers.length;
    const targetReadCount = targetCount - unreadWorkers.length;
    const totalReadCount = readers.length;
    const completionPercent =
      targetCount > 0
        ? Math.min(100, Math.round((targetReadCount / targetCount) * 100))
        : totalReadCount > 0
        ? 100
        : 0;
    const isFullyRead = targetCount > 0 && unreadWorkers.length === 0;

    return {
      targetScope,
      targetLabel: ShiftHandoverManager.getTargetLabel(item, allWorkers),
      targetWorkers,
      readers,
      unreadWorkers,
      targetCount,
      targetReadCount,
      totalReadCount,
      completionPercent,
      isFullyRead,
    };
  }

  /**
   * Evaluasi apakah handover belum dikonfirmasi siapa pun dan telah melewati batas toleransi 90 menit
   */
  public static isOverdue(item: ShiftHandoverEntity): boolean {
    const hasAnyRead = Boolean(item.acknowledged_at) || (Array.isArray(item.reads) && item.reads.length > 0);
    if (hasAnyRead) return false;
    if (item.status === 'Selesai') return false;
    const elapsed = ShiftHandoverManager.getElapsedMinutes(item.created_at);
    return elapsed >= ShiftHandoverManager.OVERDUE_MINUTES_THRESHOLD;
  }

  /**
   * Memeriksa daftar handover aktif dan mengirimkan notifikasi eskalasi otomatis ke Supervisor
   * Dilengkapi Cooldown Guard (4 jam) agar tidak membanjiri notifikasi pengguna.
   */
  public static checkAndEscalateOverdue(handovers: ShiftHandoverEntity[]): ShiftHandoverEntity[] {
    const overdueList = handovers.filter((h) => ShiftHandoverManager.isOverdue(h));

    overdueList.forEach((item) => {
      const cooldownKey = `bib_handover_escalated_${item.id}`;
      const lastEscalated = localStorage.getItem(cooldownKey);
      const now = Date.now();
      const fourHoursMs = 4 * 60 * 60 * 1000;

      if (!lastEscalated || now - Number(lastEscalated) > fourHoursMs) {
        try {
          const minutes = ShiftHandoverManager.getElapsedMinutes(item.created_at);
          const hours = Math.floor(minutes / 60);
          const remMin = minutes % 60;
          const timeText = hours > 0 ? `${hours} jam ${remMin} menit` : `${minutes} menit`;

          NotificationEngine.addNotification({
            recipientId: item.next_supervisor_id || 'supervisor',
            recipientRole: 'supervisor',
            title: '⚠️ Eskalasi Serah Terima: Belum Dikonfirmasi',
            message: `Catatan serah terima Shift ${item.shift_type} (${item.handover_category}) dari ${item.author_name || 'Petugas'} belum dikonfirmasi selama ${timeText} (Status: ${item.condition_status}). Harap tindak lanjuti serah terima shift ini.`,
            type: 'system',
            metadata: {
              handoverId: item.id,
              escalatedAt: new Date().toISOString(),
              elapsedMinutes: minutes,
            },
          });
          localStorage.setItem(cooldownKey, String(now));
        } catch (e) {
          console.warn('[ShiftHandoverManager] Non-blocking escalation warning:', e);
        }
      }
    });

    return overdueList;
  }

  /**
   * Evaluates if an archived completed handover is older than the expiration threshold.
   */
  public static isExpiredForArchival(
    createdAtStr: string,
    hoursThreshold: number = ShiftHandoverManager.ARCHIVE_EXPIRATION_HOURS
  ): boolean {
    const itemTime = new Date(createdAtStr).getTime();
    const thresholdMs = hoursThreshold * 60 * 60 * 1000;
    return Date.now() - itemTime > thresholdMs;
  }

  /**
   * Domain State Machine: Determines if a transition from currentStatus to targetStatus is valid.
   */
  public static canTransition(currentStatus: HandoverStatus, targetStatus: HandoverStatus): boolean {
    if (currentStatus === targetStatus) return true;

    switch (currentStatus) {
      case 'Tertunda':
        return targetStatus === 'Proses' || targetStatus === 'Selesai';
      case 'Proses':
        return targetStatus === 'Selesai' || targetStatus === 'Tertunda';
      case 'Selesai':
        return targetStatus === 'Proses';
      default:
        return false;
    }
  }

  /**
   * Filters active visible handover items versus archived items based on 24-hour rule.
   */
  public static partitionActiveAndArchived(
    items: ShiftHandoverEntity[],
    showArchived: boolean = false
  ): { visible: ShiftHandoverEntity[]; archivedCount: number } {
    let archivedCount = 0;

    const visible = items.filter((item) => {
      if (item.status === 'Selesai') {
        const isArchived = ShiftHandoverManager.isExpiredForArchival(item.created_at);
        if (isArchived) {
          archivedCount++;
          return showArchived;
        }
      }
      return true;
    });

    return { visible, archivedCount };
  }

  /**
   * Returns styling for condition status
   */
  public static getConditionBadge(condition: ConditionStatus): { label: string; badgeCls: string } {
    switch (condition) {
      case 'Aman':
        return { label: 'Kondisi Aman', badgeCls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' };
      case 'Perlu Perhatian':
        return { label: 'Perlu Perhatian', badgeCls: 'bg-amber-500/10 text-amber-400 border-amber-500/30' };
      case 'Urgent':
        return { label: 'URGENT PRIORITAS', badgeCls: 'bg-rose-500/10 text-rose-400 border-rose-500/30' };
      default:
        return { label: condition, badgeCls: 'bg-zinc-800 text-zinc-400 border-zinc-700' };
    }
  }
}
