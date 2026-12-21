-- =============================================================================
-- MIGRATION TRAINING & RE-TRAINING V2 (Tahap 1 s/d Tahap 3)
-- =============================================================================
-- SIFAT: 100% ADDITIVE, IDEMPOTENT & LIVE-SAFE (ZERO DOWNTIME)
-- CAKUPAN:
--   1. Tabel relasional public.training_assignments (menghapus batas 200 record
--      JSON di system_settings + auto-migrasi data lama).
--   2. Kolom audit_categories & max_post_test_attempts pada public.sop_modules
--      untuk mapping kategori audit dinamis & batas percobaan Post-Test (default 3x).
--   3. Tabel public.training_offline_sessions & public.training_offline_attendees
--      untuk pencatatan sesi Training Offline / Kelas Tatap Muka / OJT + Pre/Post.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL RELASIONAL: training_assignments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_assignments (
  id                   TEXT PRIMARY KEY,
  worker_id            TEXT NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  worker_name          TEXT,
  division             TEXT,
  category             TEXT NOT NULL DEFAULT 'Umum',
  module_id            TEXT,
  module_code          TEXT NOT NULL,
  module_title         TEXT NOT NULL,
  assignment_type      TEXT NOT NULL DEFAULT 'retraining'
                         CHECK (assignment_type IN ('training', 'retraining')),
  source_type          TEXT NOT NULL DEFAULT 'audit_gap'
                         CHECK (source_type IN ('manual', 'audit_gap', 'disciplinary_sp', 'onboarding', 'refresher')),
  source_ref_id        TEXT,
  gap_percentage       INTEGER,
  status               TEXT NOT NULL DEFAULT 'assigned'
                         CHECK (status IN ('assigned', 'in_progress', 'completed', 'needs_coaching', 'cancelled')),
  is_completed         BOOLEAN NOT NULL DEFAULT false,
  assigned_by          TEXT NOT NULL DEFAULT 'Sistem',
  assigned_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deadline_at          TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
  deadline_date        TEXT,
  completed_at         TIMESTAMPTZ,
  completion_mode      TEXT NOT NULL DEFAULT 'online_lms'
                         CHECK (completion_mode IN ('online_lms', 'offline_class', 'ojt', 'admin_override')),
  pre_test_score       INTEGER,
  post_test_score      INTEGER,
  learning_gain        INTEGER,
  post_test_attempts   INTEGER NOT NULL DEFAULT 0,
  max_attempts         INTEGER NOT NULL DEFAULT 3,
  coaching_unlocked_at TIMESTAMPTZ,
  coaching_notes       TEXT,
  notes                TEXT,
  cancelled_reason     TEXT,
  cancelled_by         TEXT,
  cancelled_at         TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_training_assignments_worker_status
  ON public.training_assignments (worker_id, status);

CREATE INDEX IF NOT EXISTS idx_training_assignments_module_code
  ON public.training_assignments (module_code);

CREATE INDEX IF NOT EXISTS idx_training_assignments_deadline_at
  ON public.training_assignments (deadline_at);

CREATE INDEX IF NOT EXISTS idx_training_assignments_assigned_at
  ON public.training_assignments (assigned_at DESC);

CREATE INDEX IF NOT EXISTS idx_training_assignments_source_ref
  ON public.training_assignments (source_ref_id)
  WHERE source_ref_id IS NOT NULL;

ALTER TABLE public.training_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_anon_all_training_assignments" ON public.training_assignments;
CREATE POLICY "allow_anon_all_training_assignments"
  ON public.training_assignments
  FOR ALL TO public
  USING (true)
  WITH CHECK (true);

-- Auto-migrasi 1x data lama dari system_settings ('bib_training_assignments_v1')
DO $$
DECLARE
  v_raw  TEXT;
  v_arr  JSONB;
  v_elem JSONB;
  v_wid  TEXT;
  v_at   TIMESTAMPTZ;
  v_comp BOOLEAN;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'system_settings'
  ) THEN
    SELECT value INTO v_raw
    FROM public.system_settings
    WHERE key = 'bib_training_assignments_v1'
    LIMIT 1;

    IF v_raw IS NOT NULL AND left(btrim(v_raw), 1) = '[' THEN
      BEGIN
        v_arr := v_raw::jsonb;
      EXCEPTION WHEN others THEN
        v_arr := '[]'::jsonb;
      END;

      FOR v_elem IN SELECT * FROM jsonb_array_elements(v_arr)
      LOOP
        v_wid := COALESCE(v_elem->>'workerId', '');
        IF v_wid <> '' AND EXISTS (SELECT 1 FROM public.workers WHERE id = v_wid) THEN
          BEGIN
            v_at := COALESCE((v_elem->>'assignedAt')::timestamptz, now());
          EXCEPTION WHEN others THEN
            v_at := now();
          END;
          v_comp := COALESCE((v_elem->>'isCompleted')::boolean, false);

          INSERT INTO public.training_assignments (
            id, worker_id, worker_name, division, category,
            module_id, module_code, module_title,
            assignment_type, source_type, gap_percentage,
            status, is_completed, assigned_by, assigned_at,
            deadline_at, deadline_date, completed_at
          ) VALUES (
            COALESCE(NULLIF(v_elem->>'id', ''), 'mig-' || gen_random_uuid()::text),
            v_wid,
            v_elem->>'workerName',
            v_elem->>'division',
            COALESCE(NULLIF(v_elem->>'category', ''), 'Umum'),
            v_elem->>'moduleId',
            COALESCE(NULLIF(v_elem->>'moduleCode', ''), 'SOP-GENERAL'),
            COALESCE(NULLIF(v_elem->>'moduleTitle', ''), 'Modul SOP'),
            'retraining',
            CASE WHEN COALESCE(v_elem->>'id', '') LIKE 'assign-auto-%' THEN 'audit_gap' ELSE 'manual' END,
            CASE WHEN (v_elem->>'gapPercentage') ~ '^\d+$' THEN (v_elem->>'gapPercentage')::int ELSE NULL END,
            CASE WHEN v_comp THEN 'completed' ELSE 'assigned' END,
            v_comp,
            COALESCE(NULLIF(v_elem->>'assignedBy', ''), 'Sistem Audit Otomatis'),
            v_at,
            v_at + interval '7 days',
            v_elem->>'deadlineDate',
            CASE WHEN v_comp AND NULLIF(v_elem->>'completedAt', '') IS NOT NULL
              THEN (v_elem->>'completedAt')::timestamptz
              ELSE NULL
            END
          )
          ON CONFLICT (id) DO NOTHING;
        END IF;
      END LOOP;
    END IF;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. KOLOM MAPPING KATEGORI DINAMIS & BATAS PERCOBAAN PADA sop_modules
-- -----------------------------------------------------------------------------
ALTER TABLE public.sop_modules
  ADD COLUMN IF NOT EXISTS audit_categories TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS max_post_test_attempts INTEGER NOT NULL DEFAULT 3;

-- -----------------------------------------------------------------------------
-- 3. TABEL TRAINING OFFLINE / KELAS TATAP MUKA / OJT (Tahap 3)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_offline_sessions (
  id                   TEXT PRIMARY KEY,
  title                TEXT NOT NULL,
  session_type         TEXT NOT NULL DEFAULT 'offline_class'
                         CHECK (session_type IN ('offline_class', 'ojt', 'briefing', 'practical_test')),
  category             TEXT NOT NULL DEFAULT 'K3 & Safety',
  module_id            TEXT,
  module_code          TEXT,
  trainer_name         TEXT NOT NULL,
  division             TEXT DEFAULT 'ALL',
  session_date         DATE NOT NULL DEFAULT CURRENT_DATE,
  duration_minutes     INTEGER NOT NULL DEFAULT 60,
  location             TEXT,
  notes                TEXT,
  attendance_photo_url TEXT,
  created_by           TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.training_offline_attendees (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES public.training_offline_sessions(id) ON DELETE CASCADE,
  worker_id       TEXT NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  worker_name     TEXT,
  division        TEXT,
  pre_test_score  INTEGER,
  post_test_score INTEGER,
  learning_gain   INTEGER,
  passed          BOOLEAN NOT NULL DEFAULT true,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, worker_id)
);

CREATE INDEX IF NOT EXISTS idx_training_offline_sessions_date
  ON public.training_offline_sessions (session_date DESC);

CREATE INDEX IF NOT EXISTS idx_training_offline_attendees_worker
  ON public.training_offline_attendees (worker_id);

CREATE INDEX IF NOT EXISTS idx_training_offline_attendees_session
  ON public.training_offline_attendees (session_id);

ALTER TABLE public.training_offline_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_offline_attendees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_anon_all_training_offline_sessions" ON public.training_offline_sessions;
CREATE POLICY "allow_anon_all_training_offline_sessions"
  ON public.training_offline_sessions
  FOR ALL TO public
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "allow_anon_all_training_offline_attendees" ON public.training_offline_attendees;
CREATE POLICY "allow_anon_all_training_offline_attendees"
  ON public.training_offline_attendees
  FOR ALL TO public
  USING (true)
  WITH CHECK (true);

-- Tambahkan ke Supabase Realtime publication (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.training_assignments;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.training_offline_sessions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;
