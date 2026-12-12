-- =============================================================================
-- REKONSILIASI AMAN DATA LIVE: Skor BIB Integrity & Benchmark (Phase 42)
-- =============================================================================
-- TUJUAN:
--   Memperbaiki skor pekerja yang SUDAH diaudit matriks (bib_behavior > 0)
--   namun memiliki bib_integrity = 0 karena fitur Integrity sebelumnya belum aktif,
--   serta menyelaraskan bib_benchmark = 99 -> 100 bagi pekerja dengan bib_behavior = 100.
--
-- KEAMANAN DATA LIVE:
--   1. WAJIB buat backup terlebih dahulu lewat aplikasi:
--      Administrator Console -> Aturan & Config System -> Data & Pemeliharaan -> Buat backup sekarang.
--   2. Jalankan LANGKAH 1 (SELECT Preview) terlebih dahulu untuk memeriksa angka Sebelum vs Sesudah.
--   3. Hanya menyentuh pekerja dengan bib_behavior > 0 AND COALESCE(bib_integrity, 0) = 0.
--      Pekerja yang belum diaudit (bib_behavior = 0) TIDAK disentuh.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- LANGKAH 1: PREVIEW READ-ONLY (AMAN DIJALANKAN KAPAN SAJA, TIDAK MENGUBAH DATA)
-- -----------------------------------------------------------------------------
WITH sanction_penalties AS (
  SELECT
    worker_id,
    LEAST(100, SUM(
      CASE violation_level
        WHEN 'coaching_verbal'     THEN 5
        WHEN 'written_warning_1'   THEN 15
        WHEN 'written_warning_2'   THEN 30
        WHEN 'written_warning_3'   THEN 50
        WHEN 'suspension'          THEN 70
        WHEN 'remedial_evaluation' THEN 10
        ELSE 10
      END
    )) AS penalty
  FROM public.disciplinary_actions
  WHERE status IN ('active', 'in_retraining')
  GROUP BY worker_id
),
calc AS (
  SELECT
    w.id,
    w.employee_id,
    w.name,
    w.role,
    w.bib_behavior                                                              AS behavior_now,
    w.bib_integrity                                                             AS integrity_before,
    GREATEST(0, 100 - COALESCE(sp.penalty, 0))                                  AS integrity_after,
    w.bib_benchmark                                                             AS benchmark_before,
    CASE
      WHEN w.bib_behavior >= 100 AND w.bib_benchmark = 99 THEN 100
      ELSE w.bib_benchmark
    END                                                                         AS benchmark_after,
    w.bib_total_score                                                           AS total_before
  FROM public.workers w
  LEFT JOIN sanction_penalties sp ON sp.worker_id = w.id
  WHERE COALESCE(w.bib_behavior, 0) > 0
    AND COALESCE(w.bib_integrity, 0) = 0
)
SELECT
  employee_id,
  name,
  role,
  behavior_now,
  integrity_before,
  integrity_after,
  benchmark_before,
  benchmark_after,
  total_before,
  ROUND((behavior_now * 0.35 + integrity_after * 0.30 + benchmark_after * 0.35)::numeric, 2) AS total_after
FROM calc
ORDER BY total_after DESC, name ASC;


-- -----------------------------------------------------------------------------
-- LANGKAH 2: EKSEKUSI UPDATE AMAN (HAPUS TANDA KOMENTAR /* ... */ SETELAH PREVIEW COCOK)
-- -----------------------------------------------------------------------------
/*
BEGIN;

WITH sanction_penalties AS (
  SELECT
    worker_id,
    LEAST(100, SUM(
      CASE violation_level
        WHEN 'coaching_verbal'     THEN 5
        WHEN 'written_warning_1'   THEN 15
        WHEN 'written_warning_2'   THEN 30
        WHEN 'written_warning_3'   THEN 50
        WHEN 'suspension'          THEN 70
        WHEN 'remedial_evaluation' THEN 10
        ELSE 10
      END
    )) AS penalty
  FROM public.disciplinary_actions
  WHERE status IN ('active', 'in_retraining')
  GROUP BY worker_id
),
calc AS (
  SELECT
    w.id,
    w.bib_behavior                                                              AS new_behavior,
    GREATEST(0, 100 - COALESCE(sp.penalty, 0))                                  AS new_integrity,
    CASE
      WHEN w.bib_behavior >= 100 AND w.bib_benchmark = 99 THEN 100
      ELSE w.bib_benchmark
    END                                                                         AS new_benchmark
  FROM public.workers w
  LEFT JOIN sanction_penalties sp ON sp.worker_id = w.id
  WHERE COALESCE(w.bib_behavior, 0) > 0
    AND COALESCE(w.bib_integrity, 0) = 0
)
UPDATE public.workers w
SET
  bib_integrity   = c.new_integrity,
  bib_benchmark   = c.new_benchmark,
  bib_total_score = ROUND((c.new_behavior * 0.35 + c.new_integrity * 0.30 + c.new_benchmark * 0.35)::numeric, 2),
  updated_at      = NOW()
FROM calc c
WHERE w.id = c.id;

COMMIT;
*/
