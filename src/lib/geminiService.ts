import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase } from './supabaseClient';
import {
  generateGeminiViaProxy,
  checkGeminiKeyStatusViaProxy,
  saveGeminiKeyViaProxy,
  listGeminiModelsViaProxy,
  type GeminiKeySource,
} from './geminiProxyClient';
import type { QuizQuestion } from '../types/assessment';
import type { SopQuizQuestion } from '../types/sop';
import matrixData from '../data/matrixData.json';
import { getTodayWibDateString } from './dateUtils';
import { SystemConfigService } from '../domain/SystemConfigService';

function getPerQuestionPoints(questionCount = 5): number {
  const safeCount = Math.max(1, questionCount);
  const dailyQuizReward = SystemConfigService.getConfig().dailyQuizRewardPoints || 50;
  return Math.max(5, Math.round(dailyQuizReward / safeCount));
}

// ─── Gappy AI Safety & SOP Quiz Engine (100% Dynamic AI & Matrix Driven) ───────

const CACHE_KEY_PREFIX = 'bib_quiz_v3_';

function getTodayCacheKey(workerId?: string, role?: string, division?: string): string {
  const today = getTodayWibDateString();
  const wId = workerId ? workerId.replace(/[^a-zA-Z0-9_-]/g, '_') : 'default';
  const rKey = role ? role.replace(/[^a-zA-Z0-9_-]/g, '_') : 'role';
  const dKey = division ? division.replace(/[^a-zA-Z0-9_-]/g, '_') : 'div';
  return `${CACHE_KEY_PREFIX}${wId}_${rKey}_${dKey}_${today}`;
}

function getCachedQuiz(workerId?: string, role?: string, division?: string): QuizQuestion[] | null {
  try {
    const key = getTodayCacheKey(workerId, role, division);
    const cached = localStorage.getItem(key);
    if (!cached) return null;
    const parsed = JSON.parse(cached);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore parse errors
  }
  return null;
}

function setCachedQuiz(quizzes: QuizQuestion[], workerId?: string, role?: string, division?: string): void {
  try {
    const currentKey = getTodayCacheKey(workerId, role, division);
    // Clear old or outdated caches
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('bib_quiz') && key !== currentKey) {
        localStorage.removeItem(key);
      }
    }
    localStorage.setItem(currentKey, JSON.stringify(quizzes));
  } catch {
    // ignore storage errors
  }
}

let serverKeyConfiguredCache = false;

export interface GeminiServerKeyStatus {
  configured: boolean;
  source: GeminiKeySource | 'env_fallback';
  maskedKey: string | null;
  proxyUnavailable?: boolean;
  error?: string;
}

/**
 * Ekstraktor JSON tangguh dari respon model AI/LLM.
 * Mampu mengekstrak payload JSON terlepas dari adanya teks pengantar atau penutup markdown.
 */
export function extractJsonFromAiResponse<T = any>(text: string): T {
  if (!text || typeof text !== 'string') {
    throw new Error('Respon AI kosong');
  }

  // 1. Coba cari blok ```json ... ``` atau ``` ... ``` di dalam teks
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    try {
      return JSON.parse(codeBlockMatch[1].trim());
    } catch {
      // lanjut ke ekstraksi bracket jika parse codeblock gagal
    }
  }

  // 2. Coba cari substring array JSON [...]
  const arrayMatch = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (arrayMatch) {
    try {
      return JSON.parse(arrayMatch[0].trim());
    } catch {
      // lanjut ke ekstraksi object
    }
  }

  // 3. Coba cari substring object JSON {...}
  const objectMatch = text.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      return JSON.parse(objectMatch[0].trim());
    } catch {
      // fallback
    }
  }

  // 4. Bersihkan token markdown umum dan coba parse langsung
  const clean = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(clean);
}

export async function resolveGeminiApiKey(): Promise<string | undefined> {
  const envKey = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
  if (envKey && envKey.trim().length > 10) {
    return envKey.trim();
  }
  return undefined;
}

export async function checkGeminiServerKeyStatus(): Promise<GeminiServerKeyStatus> {
  const res = await checkGeminiKeyStatusViaProxy();
  if (res.ok) {
    serverKeyConfiguredCache = res.configured;
    return {
      configured: res.configured,
      source: res.source,
      maskedKey: res.maskedKey,
    };
  }

  if (res.proxyUnavailable) {
    const envKey = await resolveGeminiApiKey();
    const hasEnv = isValidGeminiApiKey(envKey);
    serverKeyConfiguredCache = hasEnv;
    return {
      configured: hasEnv,
      source: hasEnv ? 'env_fallback' : 'none',
      maskedKey: null,
      proxyUnavailable: true,
      error: res.error,
    };
  }

  return {
    configured: false,
    source: 'none',
    maskedKey: null,
    proxyUnavailable: false,
    error: res.error,
  };
}

export async function saveGeminiApiKeyToSupabase(apiKey: string): Promise<void> {
  const cleanKey = apiKey.trim();
  const res = await saveGeminiKeyViaProxy(cleanKey);

  if (res.proxyUnavailable) {
    throw new Error(
      'Edge Function "gemini-proxy" belum dideploy di Supabase. Deploy fungsi tersebut terlebih dahulu agar Gemini API Key tersimpan aman di brankas server (private_secrets).'
    );
  }

  if (!res.ok) {
    throw new Error(res.error || 'Gagal menyimpan Gemini API Key ke brankas server.');
  }

  serverKeyConfiguredCache = true;
}

async function generateTextWithProxyOrEnvFallback(
  prompt: string,
  candidateModels: string[],
  timeoutPerModelMs: number
): Promise<{ text: string; model: string }> {
  const proxyRes = await generateGeminiViaProxy({ prompt, candidateModels });
  if (proxyRes.ok && proxyRes.text) {
    serverKeyConfiguredCache = true;
    return {
      text: proxyRes.text.trim(),
      model: proxyRes.model || candidateModels[0] || 'gemini-proxy',
    };
  }

  if (!proxyRes.proxyUnavailable) {
    throw new Error(proxyRes.error || 'Layanan Gappy AI di server gagal merespons.');
  }

  // Fallback transisi HANYA jika Edge Function belum dideploy DAN VITE_GEMINI_API_KEY tersedia
  const envKey = await resolveGeminiApiKey();
  if (!isValidGeminiApiKey(envKey)) {
    throw new Error(
      proxyRes.error ||
        'Edge Function gemini-proxy belum tersedia dan VITE_GEMINI_API_KEY tidak dikonfigurasi.'
    );
  }

  const genAI = new GoogleGenerativeAI(envKey!.trim());
  let lastErrorMsg = 'Semua model Gemini gagal merespons.';

  for (const modelName of candidateModels) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Timeout model ${modelName} (${Math.round(timeoutPerModelMs / 1000)}s)`)),
          timeoutPerModelMs
        )
      );
      const result: any = await Promise.race([model.generateContent(prompt), timeoutPromise]);
      const text = result?.response?.text?.()?.trim();
      if (text) {
        return { text, model: modelName };
      }
    } catch (err: any) {
      lastErrorMsg = err?.message || String(err);
      console.warn(`[Gappy AI Fallback] Model ${modelName} gagal: ${lastErrorMsg}`);
    }
  }

  throw new Error(lastErrorMsg);
}

// ─── Dynamic Candidate Models Management (Multi-Selection & Live API) ───────

export const DEFAULT_GEMINI_CANDIDATE_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.7-flash',
  'gemini-3.5-flash-lite',
];

const STORAGE_KEY_CANDIDATE_MODELS = 'komar_gemini_candidate_models';
let activeCandidateModelsCache: string[] | null = null;

export function getCandidateModelsSync(): string[] {
  if (activeCandidateModelsCache && activeCandidateModelsCache.length > 0) {
    return activeCandidateModelsCache;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CANDIDATE_MODELS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        activeCandidateModelsCache = parsed;
        return parsed;
      }
    }
  } catch {}
  return [...DEFAULT_GEMINI_CANDIDATE_MODELS];
}

export async function resolveCandidateModels(): Promise<string[]> {
  if (activeCandidateModelsCache && activeCandidateModelsCache.length > 0) {
    return activeCandidateModelsCache;
  }

  // 1. Cek LocalStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CANDIDATE_MODELS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        activeCandidateModelsCache = parsed;
      }
    }
  } catch {}

  // 2. Cek Supabase system_settings
  try {
    const { data } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'gemini_candidate_models')
      .maybeSingle();

    if (data && data.value) {
      const parsed = JSON.parse(data.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        activeCandidateModelsCache = parsed;
        try {
          localStorage.setItem(STORAGE_KEY_CANDIDATE_MODELS, JSON.stringify(parsed));
        } catch {}
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Gagal membaca gemini_candidate_models dari Supabase:', err);
  }

  if (!activeCandidateModelsCache || activeCandidateModelsCache.length === 0) {
    activeCandidateModelsCache = [...DEFAULT_GEMINI_CANDIDATE_MODELS];
  }

  return activeCandidateModelsCache;
}

export async function saveCandidateModelsToSupabase(models: string[]): Promise<void> {
  const cleanModels = models.filter((m) => m && m.trim().length > 0).map((m) => m.trim());
  if (cleanModels.length === 0) {
    throw new Error('Minimal harus memilih 1 model AI.');
  }

  const { error } = await supabase.from('system_settings').upsert({
    key: 'gemini_candidate_models',
    value: JSON.stringify(cleanModels),
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(`Gagal menyimpan daftar model ke Supabase: ${error.message}`);
  }

  activeCandidateModelsCache = cleanModels;
  try {
    localStorage.setItem(STORAGE_KEY_CANDIDATE_MODELS, JSON.stringify(cleanModels));
  } catch {}

  window.dispatchEvent(new CustomEvent('gappy_gemini_models_updated', { detail: cleanModels }));
}

export interface AvailableGeminiModelInfo {
  name: string; // e.g. "gemini-3.6-flash"
  rawName: string; // e.g. "models/gemini-3.6-flash"
  displayName: string;
  description: string;
  isFlash: boolean;
  supportedMethods: string[];
}

export async function fetchAvailableGeminiModels(customKey?: string): Promise<AvailableGeminiModelInfo[]> {
  if (!customKey) {
    const proxyRes = await listGeminiModelsViaProxy();
    if (proxyRes.ok) {
      serverKeyConfiguredCache = true;
      return proxyRes.models;
    }

    if (!proxyRes.proxyUnavailable) {
      throw new Error(proxyRes.error || 'Gagal mengambil daftar model dari server Gappy AI.');
    }
  }

  // Fallback langsung HANYA jika customKey diberikan atau Edge Function belum dideploy & VITE_GEMINI_API_KEY tersedia
  const apiKey = customKey || (await resolveGeminiApiKey());
  if (!apiKey || apiKey.trim().length < 10) {
    throw new Error('Server Gappy AI (gemini-proxy) belum aktif dan VITE_GEMINI_API_KEY belum dikonfigurasi.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey.trim()}`;
  const response = await fetch(endpoint);
  if (!response.ok) {
    const errJson = await response.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Gagal mengambil daftar model dari Gemini API (${response.status})`);
  }

  const data = await response.json();
  if (!data.models || !Array.isArray(data.models)) {
    throw new Error('Format respon API Gemini tidak valid (tidak ada properti models).');
  }

  // Filter model yang mendukung generateContent
  const contentModels = data.models.filter(
    (m: any) => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent')
  );

  const formatted: AvailableGeminiModelInfo[] = contentModels.map((m: any) => {
    const cleanName = (m.name || '').replace(/^models\//, '');
    const isFlash = cleanName.toLowerCase().includes('flash');
    return {
      name: cleanName,
      rawName: m.name,
      displayName: m.displayName || cleanName,
      description: m.description || '',
      isFlash,
      supportedMethods: m.supportedGenerationMethods || [],
    };
  });

  // Urutkan model Flash / Lite di atas, lalu abjad
  formatted.sort((a, b) => {
    if (a.isFlash && !b.isFlash) return -1;
    if (!a.isFlash && b.isFlash) return 1;
    return a.name.localeCompare(b.name);
  });

  return formatted;
}

// ─── Dynamic Competency Matrix Extractor ─────────────────────────────────────

export function getCompetencyMatrixForRole(roleName: string): { title: string; definition: string }[] {
  try {
    const roleKey = roleName.toUpperCase().trim();
    const items = matrixData.competencyMatrix.filter((c: any) => {
      if (!c.maxScores) return false;
      const matchedKey = Object.keys(c.maxScores).find((k) => {
        const kLower = k.toLowerCase();
        const rLower = roleKey.toLowerCase();
        return rLower.includes(kLower) || kLower.includes(rLower);
      });
      return matchedKey ? c.maxScores[matchedKey] > 0 : false;
    });

    return items.map((c: any) => ({
      title: c.title,
      definition: c.definition,
    }));
  } catch {
    return [];
  }
}

// ─── Supabase Bank Storage Helpers ───────────────────────────────────────────

async function fetchQuizzesFromSupabase(division?: string, role?: string): Promise<QuizQuestion[]> {
  try {
    const { data, error } = await supabase
      .from('quiz_questions')
      .select('*');

    if (error || !data || data.length === 0) return [];

    const targetRole = (role || '').toLowerCase().trim();
    const targetDiv = (division || '').toLowerCase().trim();

    // 1. Ambil soal yang spesifik sesuai role dan divisi
    const specificMatches = data.filter((item: any) => {
      const itemRole = (item.role || '').toLowerCase().trim();
      const itemDiv = (item.division || '').toLowerCase().trim();
      const roleMatches = Boolean(targetRole && itemRole && (itemRole.includes(targetRole) || targetRole.includes(itemRole)));
      const divMatches = Boolean(targetDiv && itemDiv && (itemDiv.includes(targetDiv) || targetDiv.includes(itemDiv)));
      return roleMatches || divMatches;
    });

    // 2. Ambil soal umum K3/SOP gudang sebagai pelengkap
    const generalQuestions = data.filter((item: any) => {
      const itemRole = (item.role || 'general').toLowerCase().trim();
      const itemDiv = (item.division || 'general').toLowerCase().trim();
      return (itemRole === 'general' || itemDiv === 'general') && !specificMatches.some((s) => s.id === item.id);
    });

    const combined = [...specificMatches, ...generalQuestions];
    if (combined.length < 5) return [];

    const perQuestionPoints = getPerQuestionPoints(5);
    return combined.map((item: any) => ({
      id: item.id,
      question: item.question,
      options: typeof item.options === 'string' ? JSON.parse(item.options) : item.options,
      correctAnswerIndex: item.correct_answer_index,
      explanation: item.explanation,
      pointsReward: perQuestionPoints,
      category: item.category || 'Safety & APD',
    }));
  } catch (err) {
    console.warn('⚠️ [Gappy AI / Supabase] Gagal mengambil bank soal dari Supabase:', err);
    return [];
  }
}

async function saveQuizzesToSupabase(quizzes: QuizQuestion[], division?: string, role?: string): Promise<void> {
  try {
    const sanitizeOptions = (opts: any) => {
      if (Array.isArray(opts)) return opts;
      if (typeof opts === 'string') {
        try {
          return JSON.parse(opts);
        } catch {
          return [opts];
        }
      }
      return opts;
    };

    const rowsWithDiv = quizzes.map((q) => ({
      id: q.id,
      question: q.question,
      options: sanitizeOptions(q.options),
      correct_answer_index: q.correctAnswerIndex,
      explanation: q.explanation,
      points_reward: q.pointsReward,
      category: q.category,
      division: division || 'General',
      role: role || 'General',
    }));

    const { error: error1 } = await supabase.from('quiz_questions').upsert(rowsWithDiv, { onConflict: 'id' });

    if (!error1) {
      console.log(`💾 [Gappy AI / Supabase] Berhasil menyimpan ${quizzes.length} soal AI baru ke Supabase!`);
      return;
    }

    const baseRows = quizzes.map((q) => ({
      id: q.id,
      question: q.question,
      options: sanitizeOptions(q.options),
      correct_answer_index: q.correctAnswerIndex,
      explanation: q.explanation,
      points_reward: q.pointsReward,
      category: q.category,
    }));

    const { error: error2 } = await supabase.from('quiz_questions').upsert(baseRows, { onConflict: 'id' });
    if (error2) {
      console.warn('⚠️ [Gappy AI / Supabase] Error menyimpan kuis ke Supabase:', error2.message);
    }
  } catch (err) {
    console.warn('⚠️ [Gappy AI / Supabase] Exception menyimpan kuis ke Supabase:', err);
  }
}

// ─── AI Prompt Generator (Dynamic Competency Matrix Injected) ───────────────

const QUIZ_PROMPT = (
  division: string,
  role: string,
  workerName?: string,
  workerId?: string,
  tier?: string
) => {
  const matrixItems = getCompetencyMatrixForRole(role);
  const matrixSummary = matrixItems.length > 0
    ? matrixItems.map((c, i) => `${i + 1}. [${c.title}]: ${c.definition}`).join('\n')
    : `1. K3 Dasar dan SOP Operasional Logistik ${role}`;

  return `
Kamu adalah Gappy, pembuat kuis keselamatan & operasional logistik K3 profesional di gudang/distribusi logistik Indonesia.

Buat TEPAT 5 pertanyaan kuis harian K3 unik yang di-personalisasi KHUSUS BERDASARKAN ACUAN MATRIKS KOMPETENSI RESMI untuk pekerja berikut:
- Nama Pekerja: ${workerName || 'Pekerja Logistik'}
- NIP / ID Pekerja: ${workerId || 'N/A'}
- Divisi Pekerja: ${division}
- Peran / Job Role: ${role}
- Level Keterampilan (Tier): ${tier || 'Standard'}
- Entropy Seed: ${Date.now()}_${Math.random().toString(36).substring(2, 7)}

ACUAN STANDAR MATRIKS KOMPETENSI RESMI UNTUK PERAN "${role}" (DIVISI ${division}):
${matrixSummary}

PENTING ATURAN STRICT ROLE BOUNDARY (DILARANG HARDCODE / DILARANG CAMPUR ROLE):
1. Pertanyaan HARUS 100% dibuat mengacu pada daftar modul Matriks Kompetensi Resmi peran ${role} di atas!
2. DILARANG KERAS memberikan pertanyaan dari peran/tugas lain yang TIDAK ADA pada matriks kompetensi peran ini:
   - Jika peran = Checker (WFG/WRM), DILARANG MEMBUAT pertanyaan tentang mengemudikan/operasional forklift, jembatan timbangan WRM, atau TMS ekspedisi truk. Fokus pada inspeksi fisik loading dock, barcode scanner WMS, tag karantina barang rusak (Hold Area / Bad Stock / Returned Goods), dan SKU packing list.
   - Jika peran = Admin WFG, DILARANG MEMBUAT pertanyaan tentang pengiriman armada ekspedisi, jembatan timbangan WRM, atau mengendarai forklift. Fokus pada WMS/SAP Finished Goods, verifikasi Lot/Batch, Surat Jalan Outbound, 5S office, dan ergonomi monitor.
   - Jika peran = Admin Ekspedisi, DILARANG MEMBUAT pertanyaan tentang persediaan WFG internal gudang atau kalibrasi timbangan WRM. Fokus pada TMS pengiriman, manifest armada, segel kontainer, POD driver, dan batas beban sumbu roda (bebas ODOL).
   - Jika peran = Admin WRM / Admin Timbangan, DILARANG MEMBUAT pertanyaan tentang forklift atau ekspedisi. Fokus pada penimbangan jembatan timbangan (weighbridge), zero balance, BAK selisih tonase, dan tes kadar air.
   - Jika peran = Operator Forklift / Reachtruck, DILARANG MEMBUAT pertanyaan tentang administrasi office. Fokus pada pre-use inspection forklift, hidrolik/rem/garpu, Load Chart, garpu 15-20cm, dan pedestrian safety.
3. Dalam Bahasa Indonesia yang jelas, sopan, dan profesional.
4. Memiliki TEPAT 4 pilihan jawaban (A, B, C, D).
5. Hanya 1 jawaban benar per soal.
6. Kategori: "Safety & APD", "SOP Logistics", atau "Defensive Driving".

Format output HARUS berupa JSON array murni (tanpa markdown, tanpa kode block):
[
  {
    "id": "gappy-q-${workerId || 'user'}-${Date.now()}-1",
    "question": "teks pertanyaan spesifik matriks?",
    "options": ["pilihan A", "pilihan B", "pilihan C", "pilihan D"],
    "correctAnswerIndex": 0,
    "explanation": "penjelasan singkat mengapa jawaban ini benar berdasarkan SOP K3 dan matriks kompetensi",
    "pointsReward": ${getPerQuestionPoints(5)},
    "category": "Safety & APD"
  }
]

PENTING: Output hanya JSON array saja, tidak ada teks lain.
`;
};

export function isValidGeminiApiKey(key?: string): boolean {
  if (!key || key.trim().length === 0) return false;
  return key.trim().length >= 10;
}

export async function generateDailyQuiz(
  division: string = 'Gudang Logistik',
  role: string = 'Operator',
  workerId?: string,
  workerName?: string,
  tier?: string
): Promise<QuizQuestion[]> {
  // 1. Cek cache personal worker di LocalStorage
  const cached = getCachedQuiz(workerId, role, division);
  if (cached) {
    console.log(`ℹ️ [Gappy AI Engine] Menggunakan cache kuis harian personal (${role} - ${division}) untuk ${workerName || workerId || 'worker'}.`);
    const perQuestionPoints = getPerQuestionPoints(cached.length);
    return cached.map((q) => ({ ...q, pointsReward: perQuestionPoints }));
  }

  // 2. Cek Bank Soal Supabase (Penghematan Token API)
  const supabaseBank = await fetchQuizzesFromSupabase(division, role);
  if (supabaseBank.length >= 5) {
    console.log(`⚡ [Gappy AI Engine] Menggunakan ${supabaseBank.length} bank soal dari Supabase untuk role ${role} (Hemat Token AI API).`);

    const seed = workerId ? workerId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) : Math.random() * 100;
    const shuffledList = [...supabaseBank].sort(() => (Math.sin(seed + Math.random()) > 0 ? 1 : -1));
    const selected = shuffledList.slice(0, 5);
    const perQuestionPoints = getPerQuestionPoints(selected.length);

    const personalizedQuiz = selected.map((q, idx) => {
      const originalCorrect = q.options[q.correctAnswerIndex];
      const shuffledOptions = [...q.options].sort(() => Math.random() - 0.5);
      const newCorrectIndex = shuffledOptions.indexOf(originalCorrect);
      return {
        ...q,
        id: `sb-q-${workerId || 'user'}-${idx}-${Date.now()}`,
        options: shuffledOptions,
        correctAnswerIndex: newCorrectIndex >= 0 ? newCorrectIndex : 0,
        pointsReward: perQuestionPoints,
      };
    });

    setCachedQuiz(personalizedQuiz, workerId, role, division);
    return personalizedQuiz;
  }

  // 3. Generate via Gappy AI Server Proxy (fallback VITE_GEMINI_API_KEY hanya jika proxy belum dideploy)
  const candidateModels = await resolveCandidateModels();
  const promptText = QUIZ_PROMPT(division, role, workerName, workerId, tier);

  try {
    const { text, model: usedModel } = await generateTextWithProxyOrEnvFallback(
      promptText,
      candidateModels,
      7000
    );

    const parsed: QuizQuestion[] = extractJsonFromAiResponse<QuizQuestion[]>(text);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      console.warn('⚠️ [Gappy AI] Format respon kuis kosong/tidak valid.');
      return [];
    }

    const validated = parsed
      .filter(
        (q) =>
          q.question &&
          Array.isArray(q.options) &&
          q.options.length >= 2 &&
          typeof q.correctAnswerIndex === 'number'
      )
      .map((q) => ({
        ...q,
        category: q.category || 'Safety & APD',
      }));

    if (validated.length > 0) {
      // Acak opsi jawaban (A, B, C, D) per pekerja agar tidak bisa saling contek
      const perQuestionPoints = getPerQuestionPoints(validated.length);
      const shuffledValidated = validated.map((q, idx) => {
        const originalCorrect = q.options[q.correctAnswerIndex];
        const shuffledOptions = [...q.options].sort(() => Math.random() - 0.5);
        const newCorrectIndex = shuffledOptions.indexOf(originalCorrect);
        return {
          ...q,
          id: `gappy-q-${workerId || 'user'}-${idx}-${Date.now()}`,
          options: shuffledOptions,
          correctAnswerIndex: newCorrectIndex >= 0 ? newCorrectIndex : 0,
          pointsReward: perQuestionPoints,
        };
      });

      console.log(`✅ [Gappy AI] Berhasil membuat ${shuffledValidated.length} soal K3 personal untuk ${workerName || workerId} (${usedModel})!`);
      lastModelNameUsed = usedModel;
      setCachedQuiz(shuffledValidated, workerId, role, division);

      // Simpan soal buatan AI ke Supabase secara otomatis untuk memperkaya bank soal
      saveQuizzesToSupabase(shuffledValidated, division, role);

      return shuffledValidated;
    }
  } catch (err: any) {
    console.warn(`⚠️ [Gappy AI] Gagal membuat kuis harian: ${err?.message || err}`);
  }

  console.warn('⚠️ [Gappy AI] Gappy AI API tidak merespon.');
  return [];
}

// ─── Admin Audit & Monitoring Helpers ─────────────────────────────────────────

export interface QuizStatusMeta {
  apiKeyConfigured: boolean;
  todayCacheKey: string;
  isCached: boolean;
  cachedAt: string;
  isFresh: boolean;
  questionCount: number;
  source: 'Gappy AI Engine' | 'Supabase Bank (Saved AI Tokens)' | 'Tidak Tersedia (AI Offline)';
  questions: QuizQuestion[];
  lastModelUsed: string;
}

let lastModelNameUsed = 'gemini-3.6-flash';

export function clearQuizCache(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('bib_quiz')) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore errors
  }
}

export function getQuizStatusMeta(workerId?: string, role?: string, division?: string): QuizStatusMeta {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
  const apiKeyConfigured = serverKeyConfiguredCache || isValidGeminiApiKey(apiKey);
  const todayKey = getTodayCacheKey(workerId, role, division);
  const cachedQuestions = getCachedQuiz(workerId, role, division);

  const isCached = Boolean(cachedQuestions && cachedQuestions.length > 0);
  const questions = cachedQuestions || [];

  const source: 'Gappy AI Engine' | 'Supabase Bank (Saved AI Tokens)' | 'Tidak Tersedia (AI Offline)' =
    questions.length > 0
      ? questions.some((q) => q.id.startsWith('gappy-q-'))
        ? 'Gappy AI Engine'
        : 'Supabase Bank (Saved AI Tokens)'
      : 'Tidak Tersedia (AI Offline)';

  const todayStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return {
    apiKeyConfigured,
    todayCacheKey: todayKey,
    isCached,
    cachedAt: todayStr,
    isFresh: true,
    questionCount: questions.length,
    source,
    questions,
    lastModelUsed: questions.length > 0 ? lastModelNameUsed : 'Tidak Ada (AI Offline)',
  };
}

export async function forceRefreshDailyQuiz(
  division: string = 'WFG',
  role: string = 'Operator Forklift',
  workerId?: string,
  workerName?: string
): Promise<QuizStatusMeta> {
  clearQuizCache();

  const candidateModels = await resolveCandidateModels();
  const promptText = QUIZ_PROMPT(division, role, workerName, workerId);

  let lastErrorMsg = '';
  try {
    const { text, model: usedModel } = await generateTextWithProxyOrEnvFallback(
      promptText,
      candidateModels,
      7000
    );

    const parsed: QuizQuestion[] = extractJsonFromAiResponse<QuizQuestion[]>(text);

    if (Array.isArray(parsed) && parsed.length > 0) {
      const validated = parsed.filter(
        (q) =>
          q.question &&
          Array.isArray(q.options) &&
          q.options.length >= 2 &&
          typeof q.correctAnswerIndex === 'number'
      );

      if (validated.length > 0) {
        const perQuestionPoints = getPerQuestionPoints(validated.length);
        const normalized = validated.map((q) => ({ ...q, pointsReward: perQuestionPoints }));
        lastModelNameUsed = usedModel;
        setCachedQuiz(normalized, workerId, role, division);
        saveQuizzesToSupabase(normalized, division, role);
        return getQuizStatusMeta(workerId, role, division);
      }
    }
    lastErrorMsg = 'Format JSON kuis tidak valid';
  } catch (err: any) {
    lastErrorMsg = err?.message || String(err);
  }

  throw new Error(
    `API Gappy AI tidak merespon (${lastErrorMsg.slice(0, 120)}). Kuis harian gagal dibuat.`
  );
}

// ─── Gappy AI Incident Root Cause & CAPA Copilot (5-Why & Fishbone) ──────────

export interface IncidentCapaCopilotResult {
  fishboneCategory: 'man' | 'machine' | 'method' | 'material' | 'environment';
  why1: string;
  why2: string;
  why3: string;
  why4: string;
  why5: string;
  rootCause: string;
  correctiveAction: string;
  preventiveAction: string;
  recommendedPic?: string;
  source: 'ai' | 'fallback';
}

/**
 * Menghasilkan rekomendasi investigasi 5-Why dan tindakan korektif/preventif (CAPA)
 * berbasis AI untuk pengawas lapangan dan HSE Specialist (standar ISO 45001 / SMK3).
 */
export async function generateIncidentCapaCopilot(params: {
  type: string;
  location: string;
  description: string;
  severity?: string;
  workerRole?: string;
}): Promise<IncidentCapaCopilotResult> {
  const { type, location, description, severity = 'medium', workerRole = 'Operator' } = params;

  // Fallback domain-specific generator jika AI offline
  const createDomainFallback = (): IncidentCapaCopilotResult => {
    const isMhe = description.toLowerCase().includes('forklift') || description.toLowerCase().includes('reach') || description.toLowerCase().includes('pallet');
    const isSpill = description.toLowerCase().includes('tumpah') || description.toLowerCase().includes('bocor') || description.toLowerCase().includes('oli');
    const isFall = description.toLowerCase().includes('jatuh') || description.toLowerCase().includes('terpeleset') || description.toLowerCase().includes('tersandung');

    if (isMhe) {
      return {
        fishboneCategory: 'machine',
        why1: 'Armada material handling (MHE) menyenggol material/fasilitas saat bermanuver.',
        why2: 'Jarak pandang (blindspot) operator terhalang tumpukan muatan di area lorong kerja.',
        why3: 'Penataan stacking muatan melebihi garis batas aman visual gudang.',
        why4: 'Belum dilakukan pemasangan cermin cembung tikungan dan garis demarkasi jalur satu arah di area tersebut.',
        why5: 'Evaluasi berkala rute lalu lintas MHE (traffic management plan) belum diperbarui pasca restrukturisasi layout rak.',
        rootCause: 'Kelemahan pada traffic management plan gudang dan ketiadaan cermin blindspot di persimpangan lorong rak sempit.',
        correctiveAction: 'Pasang barikade pengaman sementara, bersihkan puing material yang tersenggol, dan lakukan inspeksi fisik MHE.',
        preventiveAction: 'Instalasi cermin cembung 360°, tandai ulang garis demarkasi lorong rak, dan briefing ulang batas muatan stacking maksimal.',
        source: 'fallback',
      };
    }

    if (isSpill) {
      return {
        fishboneCategory: 'environment',
        why1: 'Terdapat tumpahan cairan pelumas/oli pada permukaan lantai lintasan operasional.',
        why2: 'Kebocoran seal hidrolik dari selang unit penanganan material saat melintas.',
        why3: 'Pemeriksaan rutin harian (P2H) tidak mendeteksi rembesan mikro sebelum shift berjalan.',
        why4: 'Checklist P2H belum mencantumkan verifikasi visual sambungan selang tekanan tinggi.',
        why5: 'Siklus preventive maintenance komponen hidrolik terlewat karena pencatatan manual jam operasi unit.',
        rootCause: 'Tidak adanya sistem peringatan otomatis siklus jam operasional hidrolik dan lembar P2H yang kurang spesifik.',
        correctiveAction: 'Isolasi area tumpahan dengan absorbent pad/serbuk gergaji, pasang tanda awas licin, dan cuci permukaan lantai.',
        preventiveAction: 'Revisi formulir checklist P2H dengan item cek hidrolik mandatori serta perbarui jadwal PM vendor alat berat.',
        source: 'fallback',
      };
    }

    if (isFall) {
      return {
        fishboneCategory: 'method',
        why1: 'Personel tergelincir / tersandung saat melakukan mobilitas kerja.',
        why2: 'Terdapat kabel/pengikat pallet yang melintang di jalur pejalan kaki.',
        why3: 'Prinsip housekeeping 5R (Ringkas, Rapi, Resik) belum ditegakkan pada saat pergantian shift.',
        why4: 'Tidak ada tempat penampungan sementara sampah plastik wrapping di dekat zona unboxing.',
        why5: 'Protokol shift handover belum mengaudit kebersihan fisik lantai sebelum serah terima pekerjaan.',
        rootCause: 'Ketiadaan sarana penampungan limbah kemasan di titik kerja dan lemahnya verifikasi 5R saat pergantian shift.',
        correctiveAction: 'Bantu personel ke pos P3K jika ada cedera, singkirkan material penghalang dari koridor pedestrian.',
        preventiveAction: 'Sediakan tempat sampah pilah mobile di tiap gang, dan jadwalkan audit 5R mandatori 10 menit sebelum shift berakhir.',
        source: 'fallback',
      };
    }

    return {
      fishboneCategory: 'method',
      why1: `Terjadi anomali operasional (${type}) di lokasi ${location}.`,
      why2: 'Kondisi lingkungan kerja atau peralatan tidak berada dalam parameter standar normal.',
      why3: 'Prosedur pemantauan berkala belum mencakup mitigasi bahaya spesifik pada kondisi tersebut.',
      why4: 'Sosialisasi identifikasi bahaya risiko K3 (HIRADC) belum terserap merata ke lini operasional.',
      why5: 'Belum ada sistem kontrol visual terstandarisasi untuk mendeteksi deviasi secara instan.',
      rootCause: `Kelemahan kontrol rekayasa teknik dan kepatuhan prosedur operasional standar (SOP) di area ${location}.`,
      correctiveAction: 'Segera lakukan isolasi bahaya, amankan personel di lokasi, dan pastikan kondisi kembali stabil.',
      preventiveAction: 'Tinjau ulang Job Safety Analysis (JSA) area tersebut, perbarui visual hazard tag, dan berikan toolbox meeting tematik.',
      source: 'fallback',
    };
  };

  try {
    const candidateModels = await resolveCandidateModels();

    const prompt = `Anda adalah Ahli K3 Senior (HSE Specialist & Lead Auditor ISO 45001 / SMK3) pada perusahaan logistik pergudangan FMCG (PT. Daya Anugrah Mulya).
Lakukan investigasi terstruktur metode 5-Why Analysis dan Fishbone (4M+1E) untuk insiden operasional berikut:

DATA INSIDEN:
- Jenis Insiden: ${type}
- Tingkat Keparahan: ${severity}
- Lokasi: ${location}
- Peran Terkait: ${workerRole}
- Deskripsi Kejadian: "${description}"

PANDUAN INVESTIGASI:
1. Hindari menyalahkan individu (human error). Fokuslah pada akar masalah sistemik, engineering, sarana alat berat (MHE), lingkungan, atau prosedur kerja (SOP).
2. Tentukan satu kategori Fishbone yang paling dominan: 'man' | 'machine' | 'method' | 'material' | 'environment'.
3. Buat 5 runtutan pertanyaan-jawaban sebab-akibat (Why 1 sampai Why 5) yang logis dan mengerucut ke akar masalah sejati.
4. Simpulkan Akar Masalah Utama (Root Cause).
5. Buat Tindakan Perbaikan Langsung (Corrective Action) dan Tindakan Pencegahan Sistemik (Preventive Action) yang SMART dan relevan dengan dunia logistik.

Berikan jawaban HANYA dalam format JSON valid tanpa format markdown lain:
{
  "fishboneCategory": "man" | "machine" | "method" | "material" | "environment",
  "why1": "string penjelasan sebab tingkat 1",
  "why2": "string penjelasan sebab tingkat 2",
  "why3": "string penjelasan sebab tingkat 3",
  "why4": "string penjelasan sebab tingkat 4",
  "why5": "string akar masalah hakiki tingkat 5",
  "rootCause": "ringkasan akar masalah utama",
  "correctiveAction": "tindakan perbaikan jangka pendek",
  "preventiveAction": "tindakan pencegahan jangka panjang"
}`;

    const { text: rawText } = await generateTextWithProxyOrEnvFallback(prompt, candidateModels, 8000);
    const parsed = extractJsonFromAiResponse<any>(rawText);
    if (parsed.why1 && parsed.why5 && parsed.rootCause && parsed.correctiveAction) {
      return {
        fishboneCategory: parsed.fishboneCategory || 'method',
        why1: parsed.why1,
        why2: parsed.why2 || '',
        why3: parsed.why3 || '',
        why4: parsed.why4 || '',
        why5: parsed.why5,
        rootCause: parsed.rootCause,
        correctiveAction: parsed.correctiveAction,
        preventiveAction: parsed.preventiveAction || '',
        source: 'ai',
      };
    }

    return createDomainFallback();
  } catch (err) {
    console.warn('Gappy AI Copilot fallback digunakan:', err);
    return createDomainFallback();
  }
}

/**
 * Generate draf soal Pre-Test / Post-Test pilihan ganda 100% dari teks dokumen PDF SOP via Gemini AI.
 */
export async function generateSopQuestionsFromPdfText(
  pdfText: string,
  moduleTitle: string,
  count = 4
): Promise<SopQuizQuestion[]> {
  const cleanText = (pdfText || '').trim();
  if (cleanText.length < 40) {
    throw new Error('Teks di dalam PDF terlalu sedikit atau berbentuk hasil scan gambar sehingga tidak dapat diekstrak otomatis.');
  }

  const candidateModels = await resolveCandidateModels();
  const prompt = `Anda adalah Trainer K3 & Operasional Logistik profesional.
Buatkan tepat ${count} soal pilihan ganda (4 opsi A-D) dalam Bahasa Indonesia berdasarkan ISI DOKUMEN SOP berikut.
Judul Modul: ${moduleTitle || 'SOP Operasional'}

Aturan ketat:
- Setiap soal WAJIB bersumber langsung dari teks dokumen SOP di bawah (jangan mengarang aturan di luar teks).
- Soal harus konkret, menguji kepatuhan prosedur/batas aman/tindakan lapangan.
- Setiap soal punya tepat 4 opsi jawaban ("options") yang masuk akal, 1 indeks jawaban benar ("correctAnswerIndex": 0..3), dan 1 kalimat pembahasan singkat ("explanation").
- Keluarkan HANYA JSON Array valid tanpa teks tambahan:
[
  {
    "question": "...",
    "options": ["...", "...", "...", "..."],
    "correctAnswerIndex": 0,
    "explanation": "..."
  }
]

=== TEKS DOKUMEN SOP ===
${cleanText.slice(0, 10000)}`;

  const { text: rawText } = await generateTextWithProxyOrEnvFallback(prompt, candidateModels, 18000);
  const parsed = extractJsonFromAiResponse<any[]>(rawText);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Format respon AI tidak berupa daftar soal.');
  }

  const validQuestions: SopQuizQuestion[] = parsed
    .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 4)
    .slice(0, count)
    .map((q, idx) => ({
      id: `ai-sop-q-${Date.now()}-${idx + 1}`,
      question: String(q.question).trim(),
      options: q.options.slice(0, 4).map((o: any) => String(o).trim()),
      correctAnswerIndex: Math.min(3, Math.max(0, Number(q.correctAnswerIndex) || 0)),
      explanation: String(q.explanation || 'Sesuai standar dokumen SOP resmi.').trim(),
    }));

  if (validQuestions.length > 0) {
    return validQuestions;
  }

  throw new Error('Gagal menghasilkan soal dari PDF melalui Gemini AI.');
}

