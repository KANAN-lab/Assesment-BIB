// Edge Function: send-maintenance-otp
// Membuat kode OTP 6 digit untuk aksi Reset / Pulihkan di menu "Data & Pemeliharaan",
// menyimpan HASH-nya lewat fungsi SQL maint_register_otp (hanya service_role),
// lalu mengirim kode ke email pemilik lewat Resend.
//
// Secret yang dibutuhkan (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY   : API key Resend (JANGAN ditaruh di kode / repo)
//   MAINT_OTP_TO     : alamat email penerima OTP
//   MAINT_OTP_FROM   : (opsional) pengirim, default "Gappy Assessment <onboarding@resend.dev>"
//   ALLOWED_ORIGIN   : (opsional) origin aplikasi, mis. https://assesment-bib.vercel.app
// SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY otomatis tersedia di Edge Functions.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') || '*';
const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const VALID_PARTS = [
  'core',
  'points_only',
  'operational_points',
  'prestige_points',
  'tier',
  'bib_scores',
  'streak',
  'score_history',
  'competency',
  'audit_sessions',
  'badges',
  'daily_flags',
  'sop_scores',
];
const VALID_BACKDATE_PARTS = ['backdate_1h', 'backdate_4h', 'backdate_24h'];
const PART_LABEL: Record<string, string> = {
  core: 'Poin, tier, skor BIB & streak (paket lama)',
  points_only: 'Semua saldo poin (paket lama)',
  operational_points: 'Poin Operasional (Harian)',
  prestige_points: 'Poin Prestasi (Permanen)',
  tier: 'Tier Pekerja (kembali ke Novice)',
  bib_scores: 'Skor BIB (Behavior, Integrity, Benchmark & Total)',
  streak: 'Streak Harian',
  score_history: 'Riwayat skor (grafik tren harian)',
  competency: 'Skor matriks kompetensi aktif (54 item)',
  audit_sessions: 'Arsip sesi audit & backdate (Rapor Bulanan)',
  badges: 'Badge yang diraih',
  daily_flags: 'Flag kuis & checklist harian',
  sop_scores: 'Skor kuis SOP',
  backdate_1h: 'Audit Backdate aktif 1 Jam (auto-lock otomatis · khusus System Administrator)',
  backdate_4h: 'Audit Backdate aktif 4 Jam (auto-lock otomatis · khusus System Administrator)',
  backdate_24h: 'Audit Backdate aktif 24 Jam (auto-lock otomatis · khusus System Administrator)',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// 6 digit acak seragam (rejection sampling, tanpa bias modulo).
function generateCode(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  let n: number;
  do {
    crypto.getRandomValues(buf);
    n = buf[0];
  } while (n >= limit);
  return String(n % 1_000_000).padStart(6, '0');
}

function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  const head = user.slice(0, 1);
  const tail = user.length > 2 ? user.slice(-1) : '';
  return `${head}${'*'.repeat(Math.max(3, user.length - 2))}${tail}@${domain}`;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method tidak diizinkan.' }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'Permintaan tidak valid.' }, 400);
  }

  const action = body?.action;
  const parts: string[] = Array.isArray(body?.parts) ? body.parts : [];
  const rawWorkerIds: string[] | null = Array.isArray(body?.workerIds) ? body.workerIds : null;
  const rawBackupId: string | null = typeof body?.backupId === 'string' ? body.backupId : null;
  const reasonNote: string = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 240) : '';

  if (action !== 'reset' && action !== 'restore' && action !== 'unlock_backdate') {
    return json({ ok: false, error: 'Aksi tidak valid.' }, 400);
  }
  if (action === 'unlock_backdate') {
    if (parts.length !== 1 || !VALID_BACKDATE_PARTS.includes(parts[0])) {
      return json({ ok: false, error: 'Durasi aktivasi Audit Backdate tidak valid.' }, 400);
    }
  } else {
    if (parts.length === 0 || !parts.every((p) => VALID_PARTS.includes(p))) {
      return json({ ok: false, error: 'Pilih minimal satu jenis data yang valid.' }, 400);
    }
    if (action === 'reset' && rawWorkerIds !== null && rawWorkerIds.length === 0) {
      return json({ ok: false, error: 'Pilih minimal satu user.' }, 400);
    }
    if (action === 'restore' && !rawBackupId) {
      return json({ ok: false, error: 'Backup belum dipilih.' }, 400);
    }
  }

  const workerIds: string[] | null = action === 'unlock_backdate' ? null : rawWorkerIds;
  const backupId: string | null = action === 'unlock_backdate' ? null : rawBackupId;

  const resendKey = Deno.env.get('RESEND_API_KEY');
  const to = Deno.env.get('MAINT_OTP_TO');
  const from = Deno.env.get('MAINT_OTP_FROM') || 'Gappy Assessment <onboarding@resend.dev>';
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!resendKey || !to || !supabaseUrl || !serviceKey) {
    console.error('Konfigurasi secret belum lengkap.');
    return json({ ok: false, error: 'Layanan email belum dikonfigurasi di server.' }, 500);
  }

  const code = generateCode();
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // Verifikasi sesi System Administrator dari worker_sessions (SEC-03)
  const sessionToken = String(req.headers.get('x-session-token') || body?.sessionToken || '').trim();
  if (!sessionToken) {
    return json({ ok: false, error: 'Sesi System Administrator diperlukan. Silakan login ulang.' }, 401);
  }
  const { data: sess, error: sessErr } = await admin
    .from('worker_sessions')
    .select('worker_id, expires_at')
    .eq('token', sessionToken)
    .maybeSingle();
  if (sessErr) {
    console.error('worker_sessions lookup gagal:', sessErr.message);
    return json({ ok: false, error: 'Gagal memverifikasi sesi server. Pastikan migrasi keamanan sudah dijalankan.' }, 500);
  }
  if (!sess || new Date(sess.expires_at).getTime() <= Date.now()) {
    return json({ ok: false, error: 'Sesi login telah kedaluwarsa. Silakan login ulang.' }, 401);
  }
  const { data: actorWorker, error: actorErr } = await admin
    .from('workers')
    .select('id, employee_id, role, status')
    .eq('id', sess.worker_id)
    .maybeSingle();
  const isActiveAdmin =
    !actorErr &&
    actorWorker &&
    (actorWorker.status || 'active') === 'active' &&
    (actorWorker.role === 'System Administrator' || actorWorker.employee_id === 'SYS-ADMIN');
  if (!isActiveAdmin) {
    return json({ ok: false, error: 'Akses ditolak: hanya System Administrator aktif yang dapat meminta OTP.' }, 403);
  }

  // Daftarkan OTP (hash saja yang disimpan) + terapkan pembatasan laju di sisi database.
  const { data: reg, error: regErr } = await admin.rpc('maint_register_otp', {
    p_action: action,
    p_worker_ids: workerIds,
    p_parts: parts,
    p_backup_id: backupId,
    p_code: code,
  });
  if (regErr) {
    console.error('maint_register_otp gagal:', regErr.message);
    return json({ ok: false, error: 'Gagal membuat kode. Pastikan migrasi SQL sudah dijalankan.' }, 500);
  }
  if (!reg?.ok) {
    return json({ ok: false, error: reg?.error || 'Permintaan ditolak.' }, 429);
  }

  const summary =
    action === 'reset'
      ? `Reset nilai untuk ${workerIds === null ? 'SEMUA user' : workerIds.length + ' user terpilih'}`
      : action === 'restore'
        ? 'Pulihkan nilai dari backup'
        : 'Buka Kunci Fitur Audit Backdate (Khusus System Administrator)';
  const partsText = parts.map((p) => PART_LABEL[p] || p).join(', ');
  const emailSubject =
    action === 'reset'
      ? `Kode OTP Reset Nilai: ${code}`
      : action === 'restore'
        ? `Kode OTP Pulihkan Nilai: ${code}`
        : `Kode OTP Buka Kunci Audit Backdate: ${code}`;
  const reasonHtml =
    action === 'unlock_backdate' && reasonNote
      ? `<p style="margin:8px 0 4px;color:#444">Alasan aktivasi: <b>${escapeHtml(reasonNote)}</b></p>`
      : '';

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h2 style="margin:0 0 8px">${action === 'unlock_backdate' ? 'Kode verifikasi Kunci Audit Backdate' : 'Kode verifikasi Data &amp; Pemeliharaan'}</h2>
      <p style="margin:0 0 16px;color:#444">Seseorang meminta: <b>${escapeHtml(summary)}</b>.</p>
      <div style="font-size:34px;letter-spacing:10px;font-weight:700;background:#f4f4f5;border-radius:12px;padding:16px;text-align:center">${code}</div>
      <p style="margin:16px 0 4px;color:#444">${action === 'unlock_backdate' ? 'Konfigurasi kunci' : 'Data yang terdampak'}: ${escapeHtml(partsText)}</p>
      ${reasonHtml}
      <p style="margin:0 0 4px;color:#444">Berlaku <b>5 menit</b> dan hanya bisa dipakai <b>sekali</b>.</p>
      <p style="margin:16px 0 0;color:#b91c1c"><b>Jika bukan Anda yang meminta, abaikan email ini dan jangan bagikan kode.</b></p>
    </div>`;

  const mail = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: emailSubject,
      html,
    }),
  });

  if (!mail.ok) {
    console.error('Resend gagal:', mail.status, await mail.text());
    return json({ ok: false, error: 'Email gagal dikirim. Periksa konfigurasi Resend.' }, 502);
  }

  return json({ ok: true, maskedTo: maskEmail(to), expiresInSec: reg.expires_in_sec ?? 300 });
});
