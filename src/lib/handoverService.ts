import { supabase } from './supabaseClient';
import {
  ShiftHandoverEntity,
  ShiftHandoverRead,
  HandoverInput,
  HandoverTargetScope,
} from '../types/handover';
import { NotificationEngine } from '../domain/NotificationEngine';
import { ShiftHandoverManager } from '../domain/ShiftHandoverManager';

function isMissingReadsTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('shift_handover_reads') && (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

export class HandoverManager {
  /**
   * Ambil daftar pembaca (multi-reader) untuk sekumpulan handover IDs.
   * Live-safe: jika tabel shift_handover_reads belum dimigrasi, mengembalikan Map kosong tanpa error.
   */
  private static async fetchReadsForHandovers(
    handoverIds: string[]
  ): Promise<Map<string, ShiftHandoverRead[]>> {
    const readsMap = new Map<string, ShiftHandoverRead[]>();
    if (!handoverIds || handoverIds.length === 0) return readsMap;

    try {
      let { data, error } = await supabase
        .from('shift_handover_reads')
        .select(`
          id,
          handover_id,
          worker_id,
          read_at,
          worker:workers!shift_handover_reads_worker_id_fkey (name, role, division, avatar)
        `)
        .in('handover_id', handoverIds)
        .order('read_at', { ascending: true });

      // Fallback jika foreign key hint berbeda di PostgREST
      if (error && !isMissingReadsTableError(error)) {
        const retry = await supabase
          .from('shift_handover_reads')
          .select('id, handover_id, worker_id, read_at')
          .in('handover_id', handoverIds)
          .order('read_at', { ascending: true });
        data = retry.data as any;
        error = retry.error;
      }

      if (error) {
        if (!isMissingReadsTableError(error)) {
          console.warn('[HandoverManager] Gagal memuat shift_handover_reads:', error.message);
        }
        return readsMap;
      }

      for (const row of data || []) {
        const workerObj = Array.isArray((row as any).worker) ? (row as any).worker[0] : (row as any).worker;
        const entry: ShiftHandoverRead = {
          id: row.id,
          handover_id: row.handover_id,
          worker_id: row.worker_id,
          read_at: row.read_at,
          worker_name: workerObj?.name,
          worker_role: workerObj?.role,
          worker_division: workerObj?.division,
          worker_avatar: workerObj?.avatar,
        };
        const list = readsMap.get(row.handover_id) || [];
        list.push(entry);
        readsMap.set(row.handover_id, list);
      }
    } catch (err) {
      console.warn('[HandoverManager] Non-blocking error fetchReadsForHandovers:', err);
    }

    return readsMap;
  }

  /**
   * Submit log serah terima baru (mendukung 3 mode target: division / specific / general)
   */
  static async submitHandover(
    authorId: string,
    input: HandoverInput,
    idempotencyKey?: string
  ): Promise<ShiftHandoverEntity> {
    const cleanSpecificIds = Array.from(
      new Set(
        [
          ...(Array.isArray(input.targetWorkerIds) ? input.targetWorkerIds : []),
          ...(input.nextSupervisorId ? [input.nextSupervisorId] : []),
        ]
          .map((id) => id.trim())
          .filter((id) => Boolean(id) && id !== authorId)
      )
    );

    const targetScope: HandoverTargetScope =
      input.targetScope ||
      (cleanSpecificIds.length > 0 ? 'specific' : input.targetDivision ? 'division' : 'general');

    const primarySupervisorId = targetScope === 'specific' ? cleanSpecificIds[0] || null : null;
    const targetDivision =
      targetScope === 'division' && input.targetDivision?.trim() ? input.targetDivision.trim() : null;
    const targetWorkerIds = targetScope === 'specific' && cleanSpecificIds.length > 0 ? cleanSpecificIds : null;

    const insertPayload: Record<string, any> = {
      author_id: authorId,
      shift_type: input.shiftType,
      next_supervisor_id: primarySupervisorId,
      target_scope: targetScope,
      target_division: targetDivision,
      target_worker_ids: targetWorkerIds,
      handover_category: input.handoverCategory,
      condition_status: input.conditionStatus,
      notes: input.notes,
    };

    if (idempotencyKey) {
      insertPayload.idempotency_key = idempotencyKey;
    }

    let { data, error } = await supabase
      .from('shift_handovers')
      .insert(insertPayload)
      .select(`
        *,
        author:workers!shift_handovers_author_id_fkey (name, avatar),
        acknowledged_by_worker:workers!shift_handovers_acknowledged_by_fkey (name)
      `)
      .single();

    // Live-safe fallback jika kolom baru (target_scope / target_division / target_worker_ids / idempotency_key) belum termigrasi
    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (
        msg.includes('idempotency_key') ||
        msg.includes('target_scope') ||
        msg.includes('target_division') ||
        msg.includes('target_worker_ids') ||
        msg.includes('column')
      ) {
        delete insertPayload.idempotency_key;
        delete insertPayload.target_scope;
        delete insertPayload.target_division;
        delete insertPayload.target_worker_ids;
      }
      const retry = await supabase
        .from('shift_handovers')
        .insert(insertPayload)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (error.code === '23505') {
        throw new Error('Log serah terima ini sudah pernah dikirim sebelumnya.');
      }
      console.error('Error submitting handover:', error);
      throw new Error(error.message);
    }

    const entity = this.mapToEntity(data, []);

    // Audit trail logging ke activity_log
    const scopeAuditLabel =
      targetScope === 'division'
        ? `Divisi ${targetDivision || '-'}`
        : targetScope === 'specific'
        ? `${cleanSpecificIds.length} Orang Spesifik`
        : 'Semua Tim';

    try {
      supabase
        .from('activity_log')
        .insert({
          worker_id: authorId,
          worker_name: entity.author_name || 'Supervisor Shift',
          action: 'shift_handover',
          detail: `Serah Terima Shift (${input.shiftType} - ${input.handoverCategory} | Target: ${scopeAuditLabel}): Status ${input.conditionStatus}. ${input.notes?.slice(0, 80) || ''}`,
        })
        .then(() => {}, () => {});
    } catch {}

    // Notifikasi ke target penerima
    if (targetScope === 'specific' && cleanSpecificIds.length > 0) {
      cleanSpecificIds.forEach((recipientId) => {
        NotificationEngine.addNotification({
          recipientId,
          recipientRole: 'supervisor',
          title: '📋 Serah Terima Shift Masuk',
          message: `${entity.author_name || 'Rekan Shift'} mengajukan serah terima shift (${input.shiftType} - ${input.handoverCategory}). Status: ${input.conditionStatus}.`,
          type: 'system',
        });
      });
    } else if (targetScope === 'division' && targetDivision) {
      NotificationEngine.addNotification({
        recipientId: 'supervisor',
        recipientRole: 'supervisor',
        title: `📋 Serah Terima Shift Divisi ${targetDivision}`,
        message: `${entity.author_name || 'Rekan Shift'} mengajukan serah terima untuk Divisi ${targetDivision} (${input.shiftType} - ${input.handoverCategory}). Status: ${input.conditionStatus}.`,
        type: 'system',
      });
    } else {
      NotificationEngine.addNotification({
        recipientId: 'supervisor',
        recipientRole: 'supervisor',
        title: '📋 Serah Terima Shift Baru',
        message: `${entity.author_name || 'Rekan Shift'} mengajukan serah terima shift umum (${input.shiftType} - ${input.handoverCategory}). Status: ${input.conditionStatus}.`,
        type: 'system',
      });
    }

    return entity;
  }

  /**
   * Dapatkan log handover yang BELUM dibaca oleh pekerja saat ini (per-user check).
   * Aturan agar audit akurat tanpa mengganggu produksi:
   * - Pembuat catatan (author_id === workerId) tidak pernah diblokir catatannya sendiri.
   * - Jika worker sudah tercatat di shift_handover_reads (atau acknowledged_by), tidak muncul lagi.
   * - Status 'Selesai' tidak memunculkan modal wajib baca.
   * - Target 'specific' (ditunjuk langsung): muncul selama belum selesai (jendela 7 hari).
   * - Target 'division' / 'general': muncul hanya untuk handover 24 jam terakhir agar staf pasca-libur tidak kebanjiran popup lama.
   */
  static async getUnacknowledgedHandovers(
    workerId: string,
    workerDivision?: string,
    workerRole?: string
  ): Promise<ShiftHandoverEntity[]> {
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;

    const { data, error } = await supabase
      .from('shift_handovers')
      .select(`
        *,
        author:workers!shift_handovers_author_id_fkey (name, avatar),
        acknowledged_by_worker:workers!shift_handovers_acknowledged_by_fkey (name)
      `)
      .neq('status', 'Selesai')
      .neq('author_id', workerId)
      .gte('created_at', sevenDaysAgoIso)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('Error fetching unacknowledged handovers:', error);
      return [];
    }

    const rows = data || [];
    if (rows.length === 0) return [];

    const readsMap = await this.fetchReadsForHandovers(rows.map((r: any) => r.id));
    const entities = rows.map((row: any) => this.mapToEntity(row, readsMap.get(row.id) || []));
    const now = Date.now();

    return entities.filter((item) => {
      // Sudah dibaca oleh pekerja ini
      if (ShiftHandoverManager.hasWorkerRead(item, workerId)) return false;

      // Cek apakah pekerja masuk dalam target penerima
      const inTarget = ShiftHandoverManager.isWorkerInTarget(item, {
        id: workerId,
        division: workerDivision,
        role: workerRole,
        status: 'active',
      });
      if (!inTarget) return false;

      // Untuk target divisi / general, batasi popup wajib baca ke 24 jam terakhir
      const scope = ShiftHandoverManager.resolveTargetScope(item);
      if (scope !== 'specific') {
        const ageMs = now - new Date(item.created_at).getTime();
        if (ageMs > twentyFourHoursMs) return false;
      }

      return true;
    });
  }

  /**
   * Dapatkan history handover lengkap beserta daftar multi-pembaca
   */
  static async getHandoverHistory(limit: number = 20): Promise<ShiftHandoverEntity[]> {
    const { data, error } = await supabase
      .from('shift_handovers')
      .select(`
        *,
        author:workers!shift_handovers_author_id_fkey (name, avatar),
        acknowledged_by_worker:workers!shift_handovers_acknowledged_by_fkey (name)
      `)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Error fetching handover history:', error);
      return [];
    }

    const rows = data || [];
    const readsMap = await this.fetchReadsForHandovers(rows.map((r: any) => r.id));
    return rows.map((row: any) => this.mapToEntity(row, readsMap.get(row.id) || []));
  }

  /**
   * Catat konfirmasi baca untuk pekerja saat ini (multi-reader).
   * - Upsert ke tabel shift_handover_reads (per user, idempotent).
   * - Kolom legacy acknowledged_at / acknowledged_by hanya diisi jika masih NULL
   *   agar pembaca pertama & metrik Overdue 90 menit tetap akurat.
   */
  static async acknowledgeHandover(handoverId: string, workerId: string): Promise<{ readAt: string }> {
    const nowIso = new Date().toISOString();

    const { data: currentHandover } = await supabase
      .from('shift_handovers')
      .select('author_id, shift_type, handover_category, created_at, acknowledged_at')
      .eq('id', handoverId)
      .maybeSingle();

    const isFirstAck = !currentHandover?.acknowledged_at;

    // 1. Catat ke tabel multi-reader shift_handover_reads (live-safe fallback bila tabel belum ada)
    const { error: readInsertErr } = await supabase
      .from('shift_handover_reads')
      .upsert(
        {
          handover_id: handoverId,
          worker_id: workerId,
          read_at: nowIso,
        },
        { onConflict: 'handover_id,worker_id', ignoreDuplicates: true }
      );

    const readsTableMissing = isMissingReadsTableError(readInsertErr);
    if (readInsertErr && !readsTableMissing) {
      console.error('Error inserting shift_handover_reads:', readInsertErr);
      throw new Error(readInsertErr.message);
    }

    // 2. Pertahankan kompatibilitas kolom legacy: isi hanya jika belum ada pembaca pertama
    if (isFirstAck || readsTableMissing) {
      const updateQuery = supabase
        .from('shift_handovers')
        .update({
          acknowledged_at: nowIso,
          acknowledged_by: workerId,
        })
        .eq('id', handoverId);

      // Lindungi timestamp pembaca pertama bila multi-reader sudah aktif
      const { error: legacyErr } = isFirstAck
        ? await updateQuery.is('acknowledged_at', null)
        : await updateQuery;

      if (legacyErr) {
        console.error('Error updating legacy acknowledged columns:', legacyErr);
        if (readsTableMissing) {
          throw new Error(legacyErr.message);
        }
      }
    }

    // 3. Catat ke activity_log audit trail
    try {
      const { data: ackWorker } = await supabase
        .from('workers')
        .select('name')
        .eq('id', workerId)
        .maybeSingle();

      let delayAudit = '';
      if (currentHandover?.created_at) {
        const elapsed = Math.floor(
          (Date.now() - new Date(currentHandover.created_at).getTime()) / (60 * 1000)
        );
        if (elapsed >= 90) {
          const hours = Math.floor(elapsed / 60);
          const remMin = elapsed % 60;
          delayAudit = ` [Respons: ${hours > 0 ? `${hours}j ` : ''}${remMin}m]`;
        }
      }

      supabase
        .from('activity_log')
        .insert({
          worker_id: workerId,
          worker_name: ackWorker?.name || 'Staf Shift',
          action: 'shift_handover',
          detail: `Konfirmasi Baca Serah Terima Shift (${currentHandover?.shift_type || 'Shift'} - ${currentHandover?.handover_category || 'Operasional'})${delayAudit}`,
        })
        .then(() => {}, () => {});

      // Notifikasi konfirmasi ke pembuat log hanya untuk konfirmasi pertama agar tidak spam
      if (isFirstAck && currentHandover?.author_id && currentHandover.author_id !== workerId) {
        NotificationEngine.addNotification({
          recipientId: currentHandover.author_id,
          recipientRole: 'worker',
          title: '✅ Serah Terima Mulai Dikonfirmasi',
          message: `Log serah terima shift (${currentHandover.shift_type} - ${currentHandover.handover_category}) Anda telah dibaca & dikonfirmasi oleh ${ackWorker?.name || 'rekan shift berikutnya'}.`,
          type: 'system',
        });
      }
    } catch {}

    return { readAt: nowIso };
  }

  /**
   * Update status penyelesaian handover (Untuk Kanban)
   */
  static async updateHandoverStatus(
    handoverId: string,
    status: 'Tertunda' | 'Proses' | 'Selesai'
  ): Promise<void> {
    const { error } = await supabase
      .from('shift_handovers')
      .update({ status })
      .eq('id', handoverId);

    if (error) {
      console.error('Error updating handover status:', error);
      throw new Error(error.message);
    }
  }

  private static mapToEntity(row: any, reads: ShiftHandoverRead[] = []): ShiftHandoverEntity {
    const entity: ShiftHandoverEntity = {
      id: row.id,
      shift_date: row.shift_date,
      shift_type: row.shift_type,
      author_id: row.author_id,
      next_supervisor_id: row.next_supervisor_id,
      target_scope: row.target_scope || undefined,
      target_division: row.target_division || null,
      target_worker_ids: Array.isArray(row.target_worker_ids) ? row.target_worker_ids : null,
      handover_category: row.handover_category || 'MHE & Peralatan',
      condition_status: row.condition_status || row.mhe_status || 'Aman',
      status: row.status || 'Tertunda',
      notes: row.notes,
      acknowledged_at: row.acknowledged_at,
      acknowledged_by: row.acknowledged_by,
      created_at: row.created_at,
      author_name: row.author?.name,
      author_avatar: row.author?.avatar,
      acknowledged_by_name: row.acknowledged_by_worker?.name,
      reads: [],
    };

    entity.reads = ShiftHandoverManager.getNormalizedReads({ ...entity, reads });
    return entity;
  }
}
