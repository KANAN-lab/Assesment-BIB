import { supabase } from './supabaseClient';
import { AuthSessionService } from './authSessionService';

/**
 * Layanan "Data & Pemeliharaan" (Backup / Reset / Pulihkan nilai).
 * Semua operasi destruktif dijalankan di SERVER (fungsi SQL maint_*) dan
 * mewajibkan OTP yang dikirim ke email pemilik oleh Edge Function.
 * Browser tidak pernah menerima kode OTP.
 */

export type MaintPart =
  | 'operational_points'
  | 'prestige_points'
  | 'tier'
  | 'bib_scores'
  | 'streak'
  | 'competency'
  | 'audit_sessions'
  | 'score_history'
  | 'badges'
  | 'daily_flags'
  | 'sop_scores';

export type MaintPartGroup = 'points' | 'assessment' | 'activity';

export type BackdateDurationHours = 1 | 4 | 24;

export interface AuditBackdateStatus {
  active: boolean;
  enabled: boolean;
  unlockedUntil: string | null;
  unlockedBy: string | null;
  unlockedAt: string | null;
  durationHours: number | null;
  reason: string | null;
  remainingSec: number;
  migrationMissing?: boolean;
}

export const AUDIT_BACKDATE_LOCK_EVENT = 'gappy_backdate_lock_updated';

export const MAINT_PARTS: { key: MaintPart; group: MaintPartGroup; label: string; hint: string }[] = [
  // Saldo Poin & Tier (independen per dompet/field)
  { key: 'operational_points', group: 'points', label: 'Poin Operasional (Harian)', hint: 'Reset saldo poin harian ke 0; Poin Prestasi, Tier, BIB & Streak tetap utuh' },
  { key: 'prestige_points', group: 'points', label: 'Poin Prestasi (Permanen)', hint: 'Reset saldo poin prestasi (Kaizen/SIO/K3) ke 0; Poin Operasional tetap utuh' },
  { key: 'tier', group: 'points', label: 'Tier Pekerja', hint: 'Kembalikan pangkat tier ke Novice Operational tanpa mengubah saldo poin atau BIB' },
  { key: 'streak', group: 'points', label: 'Streak Harian', hint: 'Reset jumlah hari streak beruntun ke 0 tanpa menyentuh poin atau skor BIB' },

  // Skor BIB & Audit Kompetensi
  { key: 'bib_scores', group: 'assessment', label: 'Skor BIB Aktif (B · I · Bn)', hint: 'Reset Behavior, Integrity, Benchmark & Total BIB di profil ke 0 (poin & arsip tetap aman)' },
  { key: 'competency', group: 'assessment', label: 'Skor Matriks Kompetensi (54 Item)', hint: 'Menghapus rincian nilai item audit kompetensi aktif per pekerja' },
  { key: 'audit_sessions', group: 'assessment', label: 'Arsip Sesi Audit & Backdate (Rapor)', hint: 'Menghapus riwayat sesi audit bulanan & backdate (competency_audit_sessions)' },
  { key: 'score_history', group: 'assessment', label: 'Riwayat Skor Harian (Grafik Tren)', hint: 'Menghapus log titik grafik tren poin & skor harian (score_history)' },

  // Aktivitas Harian, Badge & SOP
  { key: 'daily_flags', group: 'activity', label: 'Flag Kuis & Checklist Harian', hint: 'Pekerja dapat mengisi ulang Kuis Safety dan Pre-Shift Checklist hari ini' },
  { key: 'badges', group: 'activity', label: 'Badge yang Diraih', hint: 'Menghapus lencana milik pekerja (master katalog badge tetap aman)' },
  { key: 'sop_scores', group: 'activity', label: 'Skor Kuis & Pre/Post SOP', hint: 'Nilai kuis, Pre-Test, Post-Test, Learning Gain & penanda poin SOP direset (status selesai tetap)' },
];

export interface BackupMeta {
  id: string;
  created_at: string;
  created_by: string | null;
  label: string | null;
  kind: 'manual' | 'auto_before_reset' | 'auto_before_restore';
  worker_count: number;
  total_points: number;
}

export interface MaintLogEntry {
  id: string;
  created_at: string;
  action: string;
  actor: string | null;
  detail: Record<string, unknown>;
}

export interface MaintResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

const GENERIC_ERROR = 'Terjadi kesalahan. Pastikan migrasi SQL "Data & Pemeliharaan" sudah dijalankan.';

function isMissingSignatureError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  const details = String(error.details || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    details.includes('could not find the function')
  );
}

export class DataMaintenanceService {
  static async listBackups(): Promise<BackupMeta[]> {
    const token = AuthSessionService.getSessionToken();
    let { data, error } = await supabase.rpc('maint_list_backups', {
      p_session_token: token,
    });
    if (error && isMissingSignatureError(error)) {
      ({ data, error } = await supabase.rpc('maint_list_backups'));
    }
    if (error) throw new Error(error.message || GENERIC_ERROR);
    return (data as BackupMeta[]) || [];
  }

  static async listLog(limit = 15): Promise<MaintLogEntry[]> {
    const token = AuthSessionService.getSessionToken();
    let { data, error } = await supabase.rpc('maint_list_log', {
      p_limit: limit,
      p_session_token: token,
    });
    if (error && isMissingSignatureError(error)) {
      ({ data, error } = await supabase.rpc('maint_list_log', { p_limit: limit }));
    }
    if (error) throw new Error(error.message || GENERIC_ERROR);
    return (data as MaintLogEntry[]) || [];
  }

  static async createBackup(actor: string, label?: string): Promise<MaintResult> {
    const token = AuthSessionService.getSessionToken();
    const cleanLabel = label?.trim() || null;
    let { data, error } = await supabase.rpc('maint_create_backup', {
      p_actor: actor,
      p_label: cleanLabel,
      p_session_token: token,
    });
    if (error && isMissingSignatureError(error)) {
      ({ data, error } = await supabase.rpc('maint_create_backup', {
        p_actor: actor,
        p_label: cleanLabel,
      }));
    }
    if (error) return { ok: false, error: error.message || GENERIC_ERROR };
    return data as MaintResult;
  }

  /** Meminta server mengirim OTP ke email pemilik. Kode TIDAK dikembalikan ke browser. */
  static async requestOtp(params: {
    action: 'reset' | 'restore' | 'unlock_backdate';
    workerIds: string[] | null;
    parts: string[];
    backupId?: string | null;
    reason?: string;
  }): Promise<{ ok: boolean; error?: string; maskedTo?: string; expiresInSec?: number }> {
    const token = AuthSessionService.getSessionToken();
    const { data, error } = await supabase.functions.invoke('send-maintenance-otp', {
      headers: token ? { 'x-session-token': token } : undefined,
      body: {
        action: params.action,
        workerIds: params.workerIds,
        parts: params.parts,
        backupId: params.backupId ?? null,
        reason: params.reason?.trim() || undefined,
        sessionToken: token || undefined,
      },
    });
    if (error) {
      // Tampilkan penyebab asli: jenis error, kode HTTP, dan pesan dari server (jika ada).
      const err = error as any;
      const ctx = err?.context;
      const status: number | undefined = typeof ctx?.status === 'number' ? ctx.status : undefined;
      let serverMsg = '';
      try {
        if (ctx && typeof ctx.text === 'function') {
          const raw: string = await (typeof ctx.clone === 'function' ? ctx.clone() : ctx).text();
          try {
            const parsed = JSON.parse(raw);
            serverMsg = String(parsed?.error ?? parsed?.message ?? '');
          } catch {
            serverMsg = raw.slice(0, 160);
          }
        }
      } catch {
        /* isi respons tidak terbaca; lanjut dengan info yang ada */
      }
      const kind = err?.name || 'Error';
      const detail = serverMsg || err?.message || 'tidak ada detail';
      return {
        ok: false,
        error: `Gagal meminta kode OTP [${kind}${status ? ` · HTTP ${status}` : ''}]: ${detail}`,
      };
    }

    // Jaga-jaga bila respons 200 tiba sebagai teks, bukan objek.
    let result: any = data;
    if (typeof result === 'string') {
      try {
        result = JSON.parse(result);
      } catch {
        return { ok: false, error: 'Respons server tidak dapat dibaca.' };
      }
    }
    if (!result || typeof result !== 'object') {
      return { ok: false, error: 'Respons server kosong. Coba lagi.' };
    }
    return result as { ok: boolean; error?: string; maskedTo?: string; expiresInSec?: number };
  }

  static async reset(params: {
    actor: string;
    workerIds: string[] | null;
    parts: MaintPart[];
    code: string;
  }): Promise<MaintResult> {
    const { data, error } = await supabase.rpc('maint_reset', {
      p_actor: params.actor,
      p_worker_ids: params.workerIds,
      p_parts: params.parts,
      p_code: params.code,
    });
    if (error) return { ok: false, error: error.message || GENERIC_ERROR };
    return data as MaintResult;
  }

  static async restore(params: {
    actor: string;
    backupId: string;
    parts: MaintPart[];
    code: string;
  }): Promise<MaintResult> {
    const { data, error } = await supabase.rpc('maint_restore', {
      p_actor: params.actor,
      p_backup_id: params.backupId,
      p_parts: params.parts,
      p_code: params.code,
    });
    if (error) return { ok: false, error: error.message || GENERIC_ERROR };
    return data as MaintResult;
  }

  /** Cek status kunci fitur Audit Backdate langsung dari jam server (fail-closed -> terkunci). */
  static async getBackdateStatus(): Promise<AuditBackdateStatus> {
    const fallback: AuditBackdateStatus = {
      active: false,
      enabled: false,
      unlockedUntil: null,
      unlockedBy: null,
      unlockedAt: null,
      durationHours: null,
      reason: null,
      remainingSec: 0,
    };
    try {
      const { data, error } = await supabase.rpc('maint_get_backdate_status');
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        const missing =
          error.code === 'PGRST202' ||
          error.code === '42883' ||
          msg.includes('maint_get_backdate_status');
        return { ...fallback, migrationMissing: missing };
      }
      if (!data || typeof data !== 'object') return fallback;
      const d = data as Record<string, any>;
      return {
        active: Boolean(d.active),
        enabled: Boolean(d.enabled),
        unlockedUntil: d.unlocked_until ? String(d.unlocked_until) : null,
        unlockedBy: d.unlocked_by ? String(d.unlocked_by) : null,
        unlockedAt: d.unlocked_at ? String(d.unlocked_at) : null,
        durationHours: typeof d.duration_hours === 'number' ? d.duration_hours : null,
        reason: d.reason ? String(d.reason) : null,
        remainingSec: Math.max(0, Number(d.remaining_sec ?? 0)),
        migrationMissing: false,
      };
    } catch {
      return fallback;
    }
  }

  /** Minta OTP email untuk membuka kunci Audit Backdate (terikat pada durasi). */
  static async requestBackdateOtp(
    durationHours: BackdateDurationHours,
    reason?: string
  ): Promise<{ ok: boolean; error?: string; maskedTo?: string; expiresInSec?: number }> {
    return this.requestOtp({
      action: 'unlock_backdate',
      workerIds: null,
      parts: [`backdate_${durationHours}h`],
      backupId: null,
      reason,
    });
  }

  /** Verifikasi OTP server-side dan buka kunci Audit Backdate selama durasi terpilih. */
  static async unlockBackdate(params: {
    actor: string;
    durationHours: BackdateDurationHours;
    reason?: string;
    code: string;
  }): Promise<MaintResult> {
    const { data, error } = await supabase.rpc('maint_unlock_backdate', {
      p_actor: params.actor,
      p_duration_hours: params.durationHours,
      p_reason: params.reason?.trim() || null,
      p_code: params.code,
    });
    if (error) {
      return {
        ok: false,
        error: error.message || 'Gagal membuka kunci Audit Backdate. Pastikan sql/migration_audit_backdate_otp.sql sudah dijalankan.',
      };
    }
    const res = data as MaintResult;
    if (res?.ok && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUDIT_BACKDATE_LOCK_EVENT));
    }
    return res;
  }

  /** Kunci kembali Audit Backdate seketika tanpa OTP (tindakan defensif). */
  static async lockBackdate(actor: string): Promise<MaintResult> {
    const token = AuthSessionService.getSessionToken();
    let { data, error } = await supabase.rpc('maint_lock_backdate', {
      p_actor: actor,
      p_session_token: token,
    });
    if (error && isMissingSignatureError(error)) {
      ({ data, error } = await supabase.rpc('maint_lock_backdate', {
        p_actor: actor,
      }));
    }
    if (error) {
      return {
        ok: false,
        error: error.message || 'Gagal mengunci Audit Backdate.',
      };
    }
    const res = data as MaintResult;
    if (res?.ok && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUDIT_BACKDATE_LOCK_EVENT));
    }
    return res;
  }

  /** Unduh CSV ringkasan nilai pekerja dari satu backup. */
  static async downloadBackupCsv(backupId: string): Promise<void> {
    const token = AuthSessionService.getSessionToken();
    let { data, error } = await supabase.rpc('maint_get_backup', {
      p_id: backupId,
      p_session_token: token,
    });
    if (error && isMissingSignatureError(error)) {
      ({ data, error } = await supabase.rpc('maint_get_backup', { p_id: backupId }));
    }
    if (error || !data) throw new Error(error?.message || 'Backup tidak ditemukan.');

    const rows: any[] = data.payload?.workers || [];
    const cols = [
      'employee_id', 'name', 'division', 'total_points', 'operational_points', 'prestige_points',
      'tier', 'bib_behavior', 'bib_integrity', 'bib_benchmark', 'bib_total_score', 'streak_days',
    ];
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      // Cegah formula injection di Excel/Sheets.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');

    const stamp = String(data.created_at || '').slice(0, 19).replace(/[:T]/g, '-');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-nilai-${stamp || backupId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}
