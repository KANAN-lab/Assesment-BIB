import { supabase } from './supabaseClient';
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from './storageSanitizer';
import { logActivity } from './supabaseService';
import { TrainingAssignmentService } from '../domain/TrainingAssignmentService';

export type OfflineSessionType = 'offline_class' | 'ojt' | 'briefing' | 'practical_test';

export interface OfflineTrainingAttendee {
  id: string;
  sessionId: string;
  workerId: string;
  workerName: string;
  division: string;
  preTestScore?: number | null;
  postTestScore?: number | null;
  learningGain?: number | null;
  passed: boolean;
  notes?: string;
}

export interface OfflineTrainingSession {
  id: string;
  title: string;
  sessionType: OfflineSessionType;
  category: string;
  moduleId?: string;
  moduleCode?: string;
  trainerName: string;
  division: string;
  sessionDate: string; // YYYY-MM-DD
  durationMinutes: number;
  location?: string;
  notes?: string;
  attendancePhotoUrl?: string;
  createdBy?: string;
  createdAt: string;
  attendees: OfflineTrainingAttendee[];
}

export interface CreateOfflineSessionInput {
  title: string;
  sessionType: OfflineSessionType;
  category: string;
  moduleId?: string;
  moduleCode?: string;
  trainerName: string;
  division?: string;
  sessionDate: string;
  durationMinutes: number;
  location?: string;
  notes?: string;
  attendancePhotoUrl?: string;
  createdBy: string;
  attendees: Array<{
    workerId: string;
    workerName: string;
    division: string;
    preTestScore?: number | null;
    postTestScore?: number | null;
    passed?: boolean;
    notes?: string;
  }>;
}

export interface AdjustPrePostScoreInput {
  source: 'online_sop' | 'offline_session';
  workerId: string;
  workerName: string;
  sopId?: string;
  sopCode?: string;
  attendeeId?: string;
  assignmentId?: string;
  preTestScore: number | null;
  postTestScore: number | null;
  reason: string;
  actorName: string;
}

const LOCAL_SESSIONS_KEY = 'bib_training_offline_sessions_v1';

function isMissingTableErr(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('training_offline_') && (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

export const OFFLINE_SESSION_TYPE_LABEL: Record<OfflineSessionType, string> = {
  offline_class: 'Kelas Tatap Muka',
  ojt: 'OJT Lapangan',
  briefing: 'Briefing K3 / Toolbox',
  practical_test: 'Uji Praktik Lapangan',
};

export class TrainingOfflineService {
  static getLocalSessions(): OfflineTrainingSession[] {
    const raw = safeLocalStorageGetItem<OfflineTrainingSession[]>(LOCAL_SESSIONS_KEY, []);
    return Array.isArray(raw) ? raw : [];
  }

  private static saveLocalSessions(list: OfflineTrainingSession[]): void {
    safeLocalStorageSetItem(LOCAL_SESSIONS_KEY, list.slice(0, 300));
    window.dispatchEvent(new CustomEvent('bib_training_offline_updated'));
  }

  static async fetchSessions(): Promise<OfflineTrainingSession[]> {
    const local = this.getLocalSessions();
    try {
      const [{ data: sessRows, error: sErr }, { data: attRows, error: aErr }] = await Promise.all([
        supabase
          .from('training_offline_sessions')
          .select('*')
          .order('session_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(300),
        supabase.from('training_offline_attendees').select('*').limit(3000),
      ]);

      if (sErr || aErr) {
        if (!isMissingTableErr(sErr) && !isMissingTableErr(aErr)) {
          console.warn('[TrainingOfflineService] fetch warning:', sErr?.message || aErr?.message);
        }
        return local;
      }

      const attBySession = new Map<string, OfflineTrainingAttendee[]>();
      (attRows || []).forEach((r: any) => {
        const list = attBySession.get(r.session_id) || [];
        list.push({
          id: r.id,
          sessionId: r.session_id,
          workerId: r.worker_id,
          workerName: r.worker_name || r.worker_id,
          division: r.division || '-',
          preTestScore: r.pre_test_score !== null && r.pre_test_score !== undefined ? Number(r.pre_test_score) : null,
          postTestScore: r.post_test_score !== null && r.post_test_score !== undefined ? Number(r.post_test_score) : null,
          learningGain: r.learning_gain !== null && r.learning_gain !== undefined ? Number(r.learning_gain) : null,
          passed: r.passed !== false,
          notes: r.notes || undefined,
        });
        attBySession.set(r.session_id, list);
      });

      const mapped: OfflineTrainingSession[] = (sessRows || []).map((s: any) => ({
        id: s.id,
        title: s.title,
        sessionType: (s.session_type || 'offline_class') as OfflineSessionType,
        category: s.category || 'K3 & Safety',
        moduleId: s.module_id || undefined,
        moduleCode: s.module_code || undefined,
        trainerName: s.trainer_name || 'Trainer',
        division: s.division || 'ALL',
        sessionDate: s.session_date,
        durationMinutes: Number(s.duration_minutes || 60),
        location: s.location || undefined,
        notes: s.notes || undefined,
        attendancePhotoUrl: s.attendance_photo_url || undefined,
        createdBy: s.created_by || undefined,
        createdAt: s.created_at || new Date().toISOString(),
        attendees: attBySession.get(s.id) || [],
      }));

      this.saveLocalSessions(mapped);
      return mapped;
    } catch (err) {
      console.warn('[TrainingOfflineService] Exception fetchSessions:', err);
      return local;
    }
  }

  static async createSession(input: CreateOfflineSessionInput): Promise<OfflineTrainingSession> {
    if (!input.title.trim()) throw new Error('Judul sesi training wajib diisi.');
    if (!input.trainerName.trim()) throw new Error('Nama Trainer / Instruktur wajib diisi.');
    if (!input.attendees || input.attendees.length === 0) {
      throw new Error('Pilih minimal 1 peserta sesi training.');
    }

    const sessionId = `offtrn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    const attendees: OfflineTrainingAttendee[] = input.attendees.map((a, idx) => {
      const pre = a.preTestScore !== undefined && a.preTestScore !== null && !Number.isNaN(Number(a.preTestScore))
        ? Math.max(0, Math.min(100, Math.round(Number(a.preTestScore))))
        : null;
      const post = a.postTestScore !== undefined && a.postTestScore !== null && !Number.isNaN(Number(a.postTestScore))
        ? Math.max(0, Math.min(100, Math.round(Number(a.postTestScore))))
        : null;
      const gain = pre !== null && post !== null ? post - pre : null;
      return {
        id: `offatt-${Date.now()}-${idx}-${a.workerId.slice(0, 6)}`,
        sessionId,
        workerId: a.workerId,
        workerName: a.workerName,
        division: a.division || '-',
        preTestScore: pre,
        postTestScore: post,
        learningGain: gain,
        passed: a.passed !== false,
        notes: a.notes?.trim() || undefined,
      };
    });

    const session: OfflineTrainingSession = {
      id: sessionId,
      title: input.title.trim(),
      sessionType: input.sessionType,
      category: input.category || 'K3 & Safety',
      moduleId: input.moduleId || undefined,
      moduleCode: input.moduleCode || undefined,
      trainerName: input.trainerName.trim(),
      division: input.division || 'ALL',
      sessionDate: input.sessionDate,
      durationMinutes: Math.max(5, Math.round(Number(input.durationMinutes) || 60)),
      location: input.location?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      attendancePhotoUrl: input.attendancePhotoUrl || undefined,
      createdBy: input.createdBy,
      createdAt: nowIso,
      attendees,
    };

    // Simpan ke local cache segera
    const existing = this.getLocalSessions();
    this.saveLocalSessions([session, ...existing]);

    // Sync ke Supabase (non-blocking fallback bila tabel belum dimigrasi)
    try {
      const { error: sErr } = await supabase.from('training_offline_sessions').insert({
        id: session.id,
        title: session.title,
        session_type: session.sessionType,
        category: session.category,
        module_id: session.moduleId || null,
        module_code: session.moduleCode || null,
        trainer_name: session.trainerName,
        division: session.division,
        session_date: session.sessionDate,
        duration_minutes: session.durationMinutes,
        location: session.location || null,
        notes: session.notes || null,
        attendance_photo_url: session.attendancePhotoUrl || null,
        created_by: session.createdBy || null,
        created_at: session.createdAt,
      });

      if (!sErr) {
        const attRows = attendees.map((a) => ({
          id: a.id,
          session_id: session.id,
          worker_id: a.workerId,
          worker_name: a.workerName,
          division: a.division,
          pre_test_score: a.preTestScore,
          post_test_score: a.postTestScore,
          learning_gain: a.learningGain,
          passed: a.passed,
          notes: a.notes || null,
          created_at: nowIso,
        }));
        await supabase.from('training_offline_attendees').insert(attRows);
      } else if (!isMissingTableErr(sErr)) {
        console.warn('[TrainingOfflineService] insert session warning:', sErr.message);
      }
    } catch (err) {
      console.warn('[TrainingOfflineService] createSession sync warning:', err);
    }

    // Jika sesi ditautkan ke modul SOP tertentu, otomatis tandai tugas aktif peserta yang lulus
    if (session.moduleCode) {
      attendees.forEach((a) => {
        if (!a.passed) return;
        TrainingAssignmentService.markAssignmentCompleted(a.workerId, session.moduleCode!, a.workerName, {
          completionMode: session.sessionType === 'ojt' ? 'ojt' : 'offline_class',
          preTestScore: a.preTestScore ?? undefined,
          postTestScore: a.postTestScore ?? undefined,
          notes: `${OFFLINE_SESSION_TYPE_LABEL[session.sessionType]} oleh ${session.trainerName} (${session.sessionDate})`,
          verifiedBy: input.createdBy,
        });
      });
    }

    logActivity(
      attendees[0].workerId,
      input.createdBy,
      'training_offline_recorded',
      `Mencatat ${OFFLINE_SESSION_TYPE_LABEL[session.sessionType]} "${session.title}" (${attendees.length} peserta, ${session.durationMinutes} mnt, Trainer: ${session.trainerName})`
    ).catch(() => {});

    return session;
  }

  static async deleteSession(sessionId: string): Promise<void> {
    const next = this.getLocalSessions().filter((s) => s.id !== sessionId);
    this.saveLocalSessions(next);
    try {
      await supabase.from('training_offline_sessions').delete().eq('id', sessionId);
    } catch {
      // ignore if table not migrated
    }
  }

  /**
   * Koreksi / pengelolaan nilai Pre-Test & Post-Test teraudit (TRN-08).
   * Wajib menyertakan alasan dan dicatat permanen ke Activity Log.
   */
  static async adjustPrePostScore(input: AdjustPrePostScoreInput): Promise<{ ok: boolean; error?: string }> {
    const reason = input.reason.trim();
    if (!reason) {
      return { ok: false, error: 'Alasan koreksi/pembaruan nilai wajib diisi untuk jejak audit.' };
    }

    const pre =
      input.preTestScore !== null && input.preTestScore !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(input.preTestScore))))
        : null;
    const post =
      input.postTestScore !== null && input.postTestScore !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(input.postTestScore))))
        : null;
    const gain = pre !== null && post !== null ? post - pre : null;

    try {
      if (input.source === 'online_sop' && input.sopId) {
        const { error } = await supabase
          .from('worker_sop_progress')
          .update({
            pre_test_score: pre,
            post_test_score: post,
            learning_gain: gain,
            quiz_score: post ?? undefined,
            updated_at: new Date().toISOString(),
          })
          .eq('worker_id', input.workerId)
          .eq('sop_id', input.sopId);

        if (error) {
          return { ok: false, error: `Gagal memperbarui nilai di database: ${error.message}` };
        }

        // Sinkronkan juga ke tabel training_assignments jika ada assignmentId
        if (input.assignmentId) {
          await supabase
            .from('training_assignments')
            .update({
              pre_test_score: pre,
              post_test_score: post,
              learning_gain: gain,
              updated_at: new Date().toISOString(),
            })
            .eq('id', input.assignmentId);
        }
      } else if (input.source === 'offline_session' && input.attendeeId) {
        const { error } = await supabase
          .from('training_offline_attendees')
          .update({
            pre_test_score: pre,
            post_test_score: post,
            learning_gain: gain,
          })
          .eq('id', input.attendeeId);

        if (error && !isMissingTableErr(error)) {
          return { ok: false, error: `Gagal memperbarui nilai sesi offline: ${error.message}` };
        }

        // Update local cache
        const sessions = this.getLocalSessions().map((s) => ({
          ...s,
          attendees: s.attendees.map((a) =>
            a.id === input.attendeeId
              ? { ...a, preTestScore: pre, postTestScore: post, learningGain: gain }
              : a
          ),
        }));
        this.saveLocalSessions(sessions);
      }

      logActivity(
        input.workerId,
        input.actorName,
        'training_score_adjusted',
        `Koreksi nilai Pre/Post ${input.sopCode || 'Sesi Offline'} (${input.workerName}): Pre=${pre ?? '-'}%, Post=${post ?? '-'}%, Gain=${gain !== null ? `${gain >= 0 ? '+' : ''}${gain}%` : '-'} | Alasan: ${reason}`
      ).catch(() => {});

      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Gagal menyimpan koreksi nilai.' };
    }
  }
}
