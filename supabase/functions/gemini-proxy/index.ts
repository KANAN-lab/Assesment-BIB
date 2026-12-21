// Edge Function: gemini-proxy (SEC-04)
// Memindahkan seluruh pemanggilan Google Gemini API & manajemen gemini_api_key
// ke sisi server agar API Key TIDAK pernah dikirim ke browser.
//
// Sumber API Key (urutan prioritas):
//   1. Secret Edge Function: GEMINI_API_KEY (direkomendasikan)
//   2. Tabel terkunci server-side: public.private_secrets (key = 'gemini_api_key')
//   3. Transisi legacy sementara: public.system_settings (key = 'gemini_api_key')
//
// Secret opsional:
//   GEMINI_API_KEY  : API key Google Gemini
//   ALLOWED_ORIGIN  : mis. https://assesment-bib.vercel.app (default '*')
// SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY otomatis tersedia di Edge Functions.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') || '*';
const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DEFAULT_CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function maskApiKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 10) return '••••••';
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

async function verifyWorkerSession(
  admin: ReturnType<typeof createClient>,
  token: string,
  requireAdmin: boolean
): Promise<{ ok: boolean; status?: number; error?: string; workerId?: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return {
      ok: false,
      status: 401,
      error: 'Sesi login diperlukan. Silakan login ulang untuk menggunakan layanan Gappy AI.',
    };
  }

  const { data: sess, error: sessErr } = await admin
    .from('worker_sessions')
    .select('worker_id, expires_at')
    .eq('token', cleanToken)
    .maybeSingle();

  if (sessErr) {
    // Jika tabel worker_sessions belum ada (transisi sebelum migrasi Phase 5), hanya izinkan non-admin generate
    if (sessErr.code === '42P01' && !requireAdmin) {
      return { ok: true };
    }
    return { ok: false, status: 500, error: 'Gagal memverifikasi sesi server.' };
  }

  if (!sess || new Date(sess.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 401, error: 'Sesi login tidak valid atau telah kedaluwarsa. Silakan login ulang.' };
  }

  const { data: worker, error: workerErr } = await admin
    .from('workers')
    .select('id, employee_id, role, status')
    .eq('id', sess.worker_id)
    .maybeSingle();

  if (workerErr || !worker) {
    return { ok: false, status: 401, error: 'Akun sesi tidak ditemukan.' };
  }

  const status = (worker.status || 'active').toLowerCase();
  if (status !== 'active') {
    return { ok: false, status: 403, error: 'Akun tidak aktif.' };
  }

  if (requireAdmin) {
    const isAdmin = worker.role === 'System Administrator' || worker.employee_id === 'SYS-ADMIN';
    if (!isAdmin) {
      return {
        ok: false,
        status: 403,
        error: 'Akses ditolak: hanya System Administrator yang dapat mengubah konfigurasi API Key.',
      };
    }
  }

  return { ok: true, workerId: worker.id };
}

async function resolveServerApiKey(
  admin: ReturnType<typeof createClient>
): Promise<{ key: string | null; source: 'env' | 'private_secrets' | 'legacy' | 'none' }> {
  const envKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (envKey.length >= 10) {
    return { key: envKey, source: 'env' };
  }

  // Prioritas 2: tabel private_secrets (terkunci dari publik)
  const { data: privData, error: privErr } = await admin
    .from('private_secrets')
    .select('value')
    .eq('key', 'gemini_api_key')
    .maybeSingle();

  if (!privErr && privData?.value && String(privData.value).trim().length >= 10) {
    return { key: String(privData.value).trim(), source: 'private_secrets' };
  }

  // Fallback transisi bila SQL migration_phase6 belum dijalankan
  const { data: legacyData } = await admin
    .from('system_settings')
    .select('value')
    .eq('key', 'gemini_api_key')
    .maybeSingle();

  if (legacyData?.value && String(legacyData.value).trim().length >= 10) {
    return { key: String(legacyData.value).trim(), source: 'legacy' };
  }

  return { key: null, source: 'none' };
}

async function resolveCandidateModels(
  admin: ReturnType<typeof createClient>,
  fromClient?: unknown
): Promise<string[]> {
  if (Array.isArray(fromClient)) {
    const cleaned = fromClient
      .map((m) => (typeof m === 'string' ? m.trim().replace(/^models\//, '') : ''))
      .filter((m) => /^[a-zA-Z0-9._-]+$/.test(m));
    if (cleaned.length > 0) return cleaned.slice(0, 8);
  }

  const { data } = await admin
    .from('system_settings')
    .select('value')
    .eq('key', 'gemini_candidate_models')
    .maybeSingle();

  if (data?.value) {
    try {
      const parsed = JSON.parse(String(data.value));
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .map((m: unknown) => (typeof m === 'string' ? m.trim().replace(/^models\//, '') : ''))
          .filter((m: string) => /^[a-zA-Z0-9._-]+$/.test(m));
        if (cleaned.length > 0) return cleaned.slice(0, 8);
      }
    } catch {
      // Abaikan JSON rusak, pakai default
    }
  }

  return DEFAULT_CANDIDATE_MODELS;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method tidak diizinkan.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: 'Konfigurasi server Supabase belum lengkap.' }, 500);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
  }

  const action = String(body?.action || '').trim();
  const sessionToken = String(req.headers.get('x-session-token') || body?.sessionToken || '').trim();
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // 1. Cek status ketersediaan API Key (tanpa pernah mengirim raw key ke browser)
  if (action === 'key_status') {
    const auth = await verifyWorkerSession(admin, sessionToken, false);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);

    const resolved = await resolveServerApiKey(admin);
    return json({
      ok: true,
      configured: Boolean(resolved.key),
      source: resolved.source,
      maskedKey: resolved.key ? maskApiKey(resolved.key) : null,
    });
  }

  // 2. Simpan API Key ke public.private_secrets (khusus System Administrator)
  if (action === 'save_api_key') {
    const auth = await verifyWorkerSession(admin, sessionToken, true);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 403);

    const newKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (newKey.length < 15) {
      return json({ ok: false, error: 'Format Gemini API Key tidak valid (terlalu pendek).' }, 400);
    }

    const { error: upsertErr } = await admin.from('private_secrets').upsert({
      key: 'gemini_api_key',
      value: newKey,
      updated_at: new Date().toISOString(),
    });

    if (upsertErr) {
      console.error('[gemini-proxy] gagal simpan private_secrets:', upsertErr.message);
      return json(
        {
          ok: false,
          error: 'Gagal menyimpan API Key ke brankas server. Pastikan sql/migration_phase6_sec03_sec04.sql sudah dijalankan.',
        },
        500
      );
    }

    // Bersihkan salinan lama di tabel publik system_settings (best-effort)
    await admin.from('system_settings').delete().eq('key', 'gemini_api_key');

    return json({
      ok: true,
      configured: true,
      source: 'private_secrets',
      maskedKey: maskApiKey(newKey),
    });
  }

  // 3. Ambil daftar model aktif dari Gemini API (khusus sesi aktif)
  if (action === 'list_models') {
    const auth = await verifyWorkerSession(admin, sessionToken, false);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);

    const resolved = await resolveServerApiKey(admin);
    if (!resolved.key) {
      return json({ ok: false, error: 'API Key Gemini belum dikonfigurasi di server.' }, 400);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(resolved.key)}`;
    const response = await fetch(endpoint);
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      return json(
        { ok: false, error: errJson?.error?.message || `Gemini API menolak permintaan (${response.status})` },
        502
      );
    }

    const data = await response.json();
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const models = rawModels
      .filter((m: any) => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => {
        const cleanName = String(m.name || '').replace(/^models\//, '');
        return {
          name: cleanName,
          rawName: String(m.name || ''),
          displayName: String(m.displayName || cleanName),
          description: String(m.description || ''),
          isFlash: cleanName.toLowerCase().includes('flash'),
          supportedMethods: m.supportedGenerationMethods || [],
        };
      })
      .sort((a: any, b: any) => {
        if (a.isFlash && !b.isFlash) return -1;
        if (!a.isFlash && b.isFlash) return 1;
        return a.name.localeCompare(b.name);
      });

    return json({ ok: true, models });
  }

  // 4. Generate konten teks / multimodal (kuis, SOP Q&A, CAPA, ekstraksi SIO)
  if (action === 'generate') {
    const auth = await verifyWorkerSession(admin, sessionToken, false);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return json({ ok: false, error: 'Prompt tidak boleh kosong.' }, 400);
    }
    if (prompt.length > 60_000) {
      return json({ ok: false, error: 'Ukuran prompt melebihi batas maksimum server.' }, 400);
    }

    const resolved = await resolveServerApiKey(admin);
    if (!resolved.key) {
      return json({ ok: false, error: 'API Key Gemini belum dikonfigurasi di server.' }, 503);
    }

    const parts: any[] = [{ text: prompt }];
    if (body?.inlineData && typeof body.inlineData.data === 'string' && typeof body.inlineData.mimeType === 'string') {
      parts.push({
        inlineData: {
          mimeType: body.inlineData.mimeType,
          data: body.inlineData.data,
        },
      });
    }

    const candidateModels = await resolveCandidateModels(admin, body?.candidateModels);
    let lastError = 'Semua model Gemini gagal merespons.';

    for (const modelName of candidateModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(resolved.key)}`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
          }),
        });

        const payload = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          lastError = payload?.error?.message || `HTTP ${resp.status} pada model ${modelName}`;
          continue;
        }

        const candidateParts = payload?.candidates?.[0]?.content?.parts;
        const text = Array.isArray(candidateParts)
          ? candidateParts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim()
          : '';

        if (!text) {
          lastError = `Respon kosong dari model ${modelName}`;
          continue;
        }

        return json({ ok: true, text, model: modelName });
      } catch (err: any) {
        lastError = err?.message || `Gagal menghubungi model ${modelName}`;
      }
    }

    return json({ ok: false, error: lastError }, 502);
  }

  return json({ ok: false, error: 'Action tidak dikenali.' }, 400);
});
