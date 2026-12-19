-- ============================================================================
-- MIGRATION FASE 2: Reward Multi-Stage Status, Activity Log Actions & Safe Config Seed
-- Jalankan 1x di Supabase SQL Editor (Idempotent / aman dijalankan ulang)
-- ============================================================================

-- 1. Perluas CHECK constraint redemption_history.status agar mendukung
--    status 'processing' (Sedang Disiapkan GA) & 'ready_for_pickup' (Siap Diambil)
DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.redemption_history'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.redemption_history DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

ALTER TABLE public.redemption_history
  ADD CONSTRAINT redemption_history_status_check
  CHECK (status IN ('pending', 'processing', 'ready_for_pickup', 'completed', 'cancelled'));

-- 2. Perluas CHECK constraint activity_log.action agar menerima 'reward_redeemed'
--    dan 'training_assigned' tanpa error constraint 23514
DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.activity_log'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%action%'
  LOOP
    EXECUTE format('ALTER TABLE public.activity_log DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

ALTER TABLE public.activity_log
  ADD CONSTRAINT activity_log_action_check
  CHECK (action IN (
    'login', 'login_failed', 'logout', 'quiz_completed', 'checklist_done',
    'audit_submitted', 'competency_audit_backdate', 'reward_claimed', 'reward_redeemed',
    'reward_cancelled', 'incident_reported', 'incident_verified', 'sop_completed',
    'training_assigned', 'kaizen_submitted', 'kaizen_approved', 'kudo_sent',
    'sio_registered', 'sio_renewed', 'ppe_distributed', 'audit_5s_submitted',
    'disciplinary_issued', 'handover_created', 'handover_acknowledged',
    'role_mutated', 'worker_offboarded', 'points_adjusted', 'points_deducted',
    'monthly_points_reset', 'notification_broadcast', 'system_config_updated',
    'admin_action'
  ));

-- 3. Pastikan tabel ppe_items tersedia dan dapat disinkronkan dari GA Console
CREATE TABLE IF NOT EXISTS public.ppe_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'APD Umum',
  unit TEXT NOT NULL DEFAULT 'Pcs',
  stock_available INTEGER NOT NULL DEFAULT 0,
  minimum_stock_threshold INTEGER NOT NULL DEFAULT 5,
  standard_lifespan_days INTEGER NOT NULL DEFAULT 180,
  icon_name TEXT DEFAULT 'HardHat',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ppe_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all ppe_items" ON public.ppe_items;
CREATE POLICY "Allow all ppe_items" ON public.ppe_items FOR ALL TO public USING (true) WITH CHECK (true);

-- 4. Pastikan ppe_damage_reports.reviewed_by tidak gagal FK saat menyimpan nama petugas
DO $$
DECLARE
  v_con TEXT;
BEGIN
  IF to_regclass('public.ppe_damage_reports') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.ppe_damage_reports'::regclass
        AND contype = 'f'
        AND pg_get_constraintdef(oid) ILIKE '%reviewed_by%'
    LOOP
      EXECUTE format('ALTER TABLE public.ppe_damage_reports DROP CONSTRAINT IF EXISTS %I', v_con);
    END LOOP;
  END IF;
END $$;
