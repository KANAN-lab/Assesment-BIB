-- =============================================================================
-- MIGRASI ADDITIVE (100% AMAN DATA LIVE / ZERO DOWNTIME):
-- Multi-Reader Audit & Target Scope untuk Papan Serah Terima Shift
-- =============================================================================
-- SIFAT:
--   100% ADDITIVE & IDEMPOTENT. Tidak menghapus kolom lama (acknowledged_by,
--   acknowledged_at, next_supervisor_id) sehingga data historis & query lama
--   tetap berjalan normal.
-- CAKUPAN:
--   1. Tambah kolom opsional target_scope, target_division, target_worker_ids
--      pada public.shift_handovers + backfill aman untuk data lama.
--   2. Buat tabel baru public.shift_handover_reads (UNIQUE handover_id, worker_id)
--      untuk mencatat seluruh pembaca beserta waktu bacanya.
--   3. Backfill 1x data acknowledged_by lama ke shift_handover_reads.
--   4. Aktifkan RLS & Supabase Realtime secara idempotent.
-- Jalankan di: Supabase Dashboard > SQL Editor.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. KOLOM TARGET PENERIMA PADA shift_handovers (ADDITIVE)
-- -----------------------------------------------------------------------------
ALTER TABLE public.shift_handovers
  ADD COLUMN IF NOT EXISTS target_scope TEXT NOT NULL DEFAULT 'general';

ALTER TABLE public.shift_handovers
  DROP CONSTRAINT IF EXISTS shift_handovers_target_scope_check;

ALTER TABLE public.shift_handovers
  ADD CONSTRAINT shift_handovers_target_scope_check
  CHECK (target_scope IN ('division', 'specific', 'general'));

ALTER TABLE public.shift_handovers
  ADD COLUMN IF NOT EXISTS target_division TEXT;

ALTER TABLE public.shift_handovers
  ADD COLUMN IF NOT EXISTS target_worker_ids TEXT[];

-- Backfill aman untuk catatan lama yang memiliki next_supervisor_id
UPDATE public.shift_handovers
SET
  target_scope = 'specific',
  target_worker_ids = ARRAY[next_supervisor_id]
WHERE next_supervisor_id IS NOT NULL
  AND (target_worker_ids IS NULL OR array_length(target_worker_ids, 1) IS NULL);

CREATE INDEX IF NOT EXISTS idx_shift_handovers_target_scope_division
  ON public.shift_handovers (target_scope, target_division, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. TABEL RELASIONAL MULTI-PEMBACA: shift_handover_reads
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shift_handover_reads (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  handover_id UUID NOT NULL REFERENCES public.shift_handovers(id) ON DELETE CASCADE,
  worker_id   TEXT NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  read_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (handover_id, worker_id)
);

CREATE INDEX IF NOT EXISTS idx_shift_handover_reads_handover_id
  ON public.shift_handover_reads (handover_id, read_at ASC);

CREATE INDEX IF NOT EXISTS idx_shift_handover_reads_worker_id
  ON public.shift_handover_reads (worker_id, read_at DESC);

ALTER TABLE public.shift_handover_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read all for shift_handover_reads" ON public.shift_handover_reads;
CREATE POLICY "Allow read all for shift_handover_reads"
  ON public.shift_handover_reads
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "Allow insert for shift_handover_reads" ON public.shift_handover_reads;
CREATE POLICY "Allow insert for shift_handover_reads"
  ON public.shift_handover_reads
  FOR INSERT TO public
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update for shift_handover_reads" ON public.shift_handover_reads;
CREATE POLICY "Allow update for shift_handover_reads"
  ON public.shift_handover_reads
  FOR UPDATE TO public
  USING (true)
  WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 3. BACKFILL 1X DATA PEMBACA LAMA KE shift_handover_reads (IDEMPOTENT)
-- -----------------------------------------------------------------------------
INSERT INTO public.shift_handover_reads (handover_id, worker_id, read_at)
SELECT
  sh.id,
  sh.acknowledged_by,
  COALESCE(sh.acknowledged_at, sh.created_at, now())
FROM public.shift_handovers sh
WHERE sh.acknowledged_by IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.workers w WHERE w.id = sh.acknowledged_by)
ON CONFLICT (handover_id, worker_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. SUPABASE REALTIME PUBLICATION (IDEMPOTENT)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.shift_handover_reads;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;
