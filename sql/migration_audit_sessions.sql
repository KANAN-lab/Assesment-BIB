-- =============================================================================
-- MIGRASI ADDITIVE (100% AMAN DATA LIVE): Arsip Sesi Audit Kompetensi & BIB
-- =============================================================================
-- TUJUAN:
--   1. Menyimpan snapshot lengkap setiap sesi Audit Matriks Kompetensi oleh Pengawas
--      (Behavior, Integrity 4 indikator, Benchmark, Total BIB, skor kategori/item,
--      nama pengawas, catatan evaluasi, dan periode bulan YYYY-MM).
--   2. Mendukung:
--      - Riwayat penilaian pribadi per pekerja + klik titik tren -> Kartu Rapor
--      - Rekap Bulk / Batch manpower bulan-ke-bulan (Supervisor, HR, Admin)
--   3. TIDAK mengubah atau menghapus tabel existing (workers, worker_competency_scores,
--      score_history tetap 100% utuh).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- LANGKAH 1: BUAT TABEL ARSIP BARU + INDEX + RLS POLICY
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.competency_audit_sessions (
  id                      TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  worker_id               TEXT NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  worker_name             TEXT NOT NULL,
  employee_id             TEXT,
  role_snapshot           TEXT NOT NULL,
  division_snapshot       TEXT NOT NULL,
  audited_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  period_month            TEXT NOT NULL, -- format 'YYYY-MM' (WIB) untuk agregasi batch bulanan
  auditor_id              TEXT,
  auditor_name            TEXT NOT NULL DEFAULT 'Pengawas Operasional',
  bib_behavior            NUMERIC(5,2) NOT NULL DEFAULT 0,
  bib_integrity           NUMERIC(5,2) NOT NULL DEFAULT 0,
  bib_benchmark           NUMERIC(5,2) NOT NULL DEFAULT 0,
  bib_total_score         NUMERIC(5,2) NOT NULL DEFAULT 0,
  matrix_score_achieved   NUMERIC(6,2) NOT NULL DEFAULT 0,
  matrix_score_max        NUMERIC(6,2) NOT NULL DEFAULT 0,
  matrix_percentage       NUMERIC(5,2) NOT NULL DEFAULT 0,
  integrity_ratings       JSONB,         -- { honesty, punctuality, compliance, accountability }
  active_sanction_penalty INTEGER NOT NULL DEFAULT 0,
  integrity_notes         TEXT,
  category_summaries      JSONB,         -- [{ category, auditedScore, maxScore, percentage, itemCount }]
  item_scores             JSONB,         -- { "<competency_id>": <score>, ... }
  supervisor_notes        TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_sessions_worker_date
  ON public.competency_audit_sessions (worker_id, audited_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_sessions_period_div
  ON public.competency_audit_sessions (period_month, division_snapshot);

CREATE INDEX IF NOT EXISTS idx_audit_sessions_audited_at
  ON public.competency_audit_sessions (audited_at DESC);

ALTER TABLE public.competency_audit_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read for competency_audit_sessions" ON public.competency_audit_sessions;
CREATE POLICY "Allow read for competency_audit_sessions"
  ON public.competency_audit_sessions
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "Allow manage for competency_audit_sessions" ON public.competency_audit_sessions;
CREATE POLICY "Allow manage for competency_audit_sessions"
  ON public.competency_audit_sessions
  FOR ALL TO public
  USING (true)
  WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- LANGKAH 2: BACKFILL BASELINE AMAN (IDEMPOTENT — HANYA STAF YANG SUDAH TER-AUDIT)
-- -----------------------------------------------------------------------------
-- Mengisi 1 snapshot awal (baseline bulan berjalan WIB) bagi pekerja live yang
-- sudah pernah diaudit matriks agar tampilan Riwayat & Rekap Bulanan langsung terisi.
-- Aman dijalankan ulang karena dicek NOT EXISTS terlebih dahulu.
-- -----------------------------------------------------------------------------
WITH item_agg AS (
  SELECT
    worker_id,
    jsonb_object_agg(competency_id, score) AS scores_json,
    SUM(score)::numeric(6,2) AS sum_score,
    MAX(updated_at) AS last_item_updated_at
  FROM public.worker_competency_scores
  GROUP BY worker_id
)
INSERT INTO public.competency_audit_sessions (
  worker_id,
  worker_name,
  employee_id,
  role_snapshot,
  division_snapshot,
  audited_at,
  period_month,
  auditor_name,
  bib_behavior,
  bib_integrity,
  bib_benchmark,
  bib_total_score,
  matrix_score_achieved,
  matrix_score_max,
  matrix_percentage,
  integrity_notes,
  item_scores,
  supervisor_notes
)
SELECT
  w.id,
  w.name,
  w.employee_id,
  w.role,
  w.division,
  COALESCE(ia.last_item_updated_at, w.updated_at, now()) AS audited_at,
  to_char(COALESCE(ia.last_item_updated_at, w.updated_at, now()) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS period_month,
  'Baseline Arsip Sistem' AS auditor_name,
  COALESCE(w.bib_behavior, 0),
  COALESCE(w.bib_integrity, 0),
  COALESCE(w.bib_benchmark, 0),
  COALESCE(w.bib_total_score, 0),
  COALESCE(ia.sum_score, 0),
  0,
  COALESCE(w.bib_behavior, 0),
  'Snapshot baseline awal dari data audit aktif',
  COALESCE(ia.scores_json, '{}'::jsonb),
  'Baseline otomatis saat aktivasi fitur Riwayat Penilaian & Rekap Bulanan (Phase 44).'
FROM public.workers w
LEFT JOIN item_agg ia ON ia.worker_id = w.id
WHERE (COALESCE(w.bib_behavior, 0) > 0 OR ia.worker_id IS NOT NULL)
  AND UPPER(COALESCE(w.division, '')) <> 'SYSTEM'
  AND NOT EXISTS (
    SELECT 1
    FROM public.competency_audit_sessions s
    WHERE s.worker_id = w.id
  );

-- Verifikasi jumlah baseline yang terbentuk:
SELECT
  period_month,
  COUNT(*) AS total_sessions,
  ROUND(AVG(bib_total_score)::numeric, 1) AS avg_bib
FROM public.competency_audit_sessions
GROUP BY period_month
ORDER BY period_month DESC;
