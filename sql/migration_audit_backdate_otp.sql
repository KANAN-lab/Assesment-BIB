-- =============================================================================
-- MIGRATION ADDITIVE (100% AMAN DATA LIVE):
-- Kunci Keamanan Audit Backdate (OTP Email + Auto-Lock Server-Side)
-- =============================================================================
-- PRASYARAT:
--   sql/migration_data_maintenance.sql sudah dijalankan (tabel admin_otp_requests,
--   admin_maintenance_log, dan fungsi maint_scope_hash/maint_code_hash/maint_verify_otp).
-- SIFAT:
--   100% ADDITIVE & IDEMPOTENT. Tidak menghapus atau mengubah data live.
--   Aman dijalankan ulang kapan saja di Supabase Dashboard > SQL Editor.
-- KEAMANAN:
--   - Tabel admin_feature_locks memakai RLS aktif TANPA policy publik + REVOKE
--     dari anon/authenticated sehingga tidak bisa di-bypass dari browser/DevTools.
--   - Membuka kunci (OFF -> ON) WAJIB melewati OTP email server-side
--     (maint_verify_otp) dengan scope terikat pada durasi (1 / 4 / 24 jam).
--   - Mengunci kembali (ON -> OFF) dapat dilakukan 1 klik tanpa OTP, dan otomatis
--     terkunci kembali berdasarkan jam server (now() >= unlocked_until).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERLUAS CHECK CONSTRAINT admin_otp_requests.action (AMAN & IDEMPOTENT)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  FOR v_con_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'admin_otp_requests'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%action%'
  LOOP
    EXECUTE format('ALTER TABLE public.admin_otp_requests DROP CONSTRAINT IF EXISTS %I', v_con_name);
  END LOOP;

  ALTER TABLE public.admin_otp_requests
    ADD CONSTRAINT admin_otp_requests_action_check
    CHECK (action IN ('reset', 'restore', 'unlock_backdate'));
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PERBARUI maint_register_otp AGAR MENDUKUNG 'unlock_backdate'
--    (Tetap hanya boleh dipanggil service_role / Edge Function)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maint_register_otp(
  p_action     TEXT,
  p_worker_ids TEXT[],
  p_parts      TEXT[],
  p_backup_id  UUID,
  p_code       TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id    UUID := gen_random_uuid();
  v_scope TEXT;
BEGIN
  IF p_action NOT IN ('reset', 'restore', 'unlock_backdate') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Aksi tidak valid.');
  END IF;

  IF EXISTS (SELECT 1 FROM admin_otp_requests WHERE created_at > now() - interval '60 seconds') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tunggu 60 detik sebelum meminta kode baru.');
  END IF;

  IF (SELECT count(*) FROM admin_otp_requests WHERE created_at > now() - interval '1 hour') >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Batas permintaan kode tercapai (5 per jam). Coba lagi nanti.');
  END IF;

  v_scope := maint_scope_hash(p_action, p_worker_ids, p_parts, p_backup_id);

  -- Kode lama yang belum terpakai dibatalkan; hanya kode terbaru yang berlaku.
  UPDATE admin_otp_requests SET used = true WHERE used = false;

  INSERT INTO admin_otp_requests (id, action, scope_hash, code_hash, expires_at)
  VALUES (v_id, p_action, v_scope, maint_code_hash(p_code, v_id, v_scope), now() + interval '5 minutes');

  RETURN jsonb_build_object('ok', true, 'expires_in_sec', 300);
END;
$$;

REVOKE ALL ON FUNCTION public.maint_register_otp(TEXT, TEXT[], TEXT[], UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maint_register_otp(TEXT, TEXT[], TEXT[], UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. TABEL KUNCI FITUR SERVER-SIDE (TERPROTEKSI RLS TANPA POLICY PUBLIK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_feature_locks (
  feature_key    TEXT PRIMARY KEY,
  enabled        BOOLEAN NOT NULL DEFAULT false,
  unlocked_until TIMESTAMPTZ,
  unlocked_by    TEXT,
  unlocked_at    TIMESTAMPTZ,
  duration_hours INTEGER,
  reason         TEXT
);

ALTER TABLE public.admin_feature_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_feature_locks FROM PUBLIC, anon, authenticated;

-- Default: audit_backdate TERKUNCI (enabled = false)
INSERT INTO public.admin_feature_locks (feature_key, enabled)
VALUES ('audit_backdate', false)
ON CONFLICT (feature_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. RPC PUBLIK: CEK STATUS, BUKA KUNCI (WAJIB OTP), DAN KUNCI MANUAL
-- -----------------------------------------------------------------------------

-- 4a. Ambil status kunci audit backdate berdasarkan jam server (auto-lock akurat).
CREATE OR REPLACE FUNCTION public.maint_get_backdate_status()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row       admin_feature_locks%ROWTYPE;
  v_active    BOOLEAN := false;
  v_remaining BIGINT  := 0;
BEGIN
  SELECT * INTO v_row
  FROM admin_feature_locks
  WHERE feature_key = 'audit_backdate';

  IF FOUND AND v_row.enabled = true AND v_row.unlocked_until IS NOT NULL AND v_row.unlocked_until > now() THEN
    v_active := true;
    v_remaining := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_row.unlocked_until - now())))::bigint);
  END IF;

  RETURN jsonb_build_object(
    'active',         v_active,
    'enabled',        COALESCE(v_row.enabled, false),
    'unlocked_until', CASE WHEN v_active THEN v_row.unlocked_until ELSE NULL END,
    'unlocked_by',    v_row.unlocked_by,
    'unlocked_at',    v_row.unlocked_at,
    'duration_hours', CASE WHEN v_active THEN v_row.duration_hours ELSE NULL END,
    'reason',         CASE WHEN v_active THEN v_row.reason ELSE NULL END,
    'remaining_sec',  v_remaining,
    'server_now',     now()
  );
END;
$$;

-- 4b. Buka kunci fitur audit backdate (WAJIB OTP email, durasi whitelist 1/4/24 jam).
CREATE OR REPLACE FUNCTION public.maint_unlock_backdate(
  p_actor          TEXT,
  p_duration_hours INTEGER,
  p_reason         TEXT,
  p_code           TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_err      TEXT;
  v_part_key TEXT;
  v_until    TIMESTAMPTZ;
  v_reason   TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_actor    TEXT := COALESCE(NULLIF(trim(p_actor), ''), 'System Administrator');
BEGIN
  IF p_duration_hours NOT IN (1, 4, 24) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Durasi tidak valid. Pilih 1, 4, atau 24 jam.');
  END IF;

  v_part_key := 'backdate_' || p_duration_hours::text || 'h';
  v_err := maint_verify_otp('unlock_backdate', NULL, ARRAY[v_part_key], NULL, p_code);
  IF v_err IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', v_err);
  END IF;

  v_until := now() + make_interval(hours => p_duration_hours);

  INSERT INTO admin_feature_locks (
    feature_key, enabled, unlocked_until, unlocked_by, unlocked_at, duration_hours, reason
  )
  VALUES (
    'audit_backdate', true, v_until, v_actor, now(), p_duration_hours, left(v_reason, 240)
  )
  ON CONFLICT (feature_key) DO UPDATE SET
    enabled        = true,
    unlocked_until = EXCLUDED.unlocked_until,
    unlocked_by    = EXCLUDED.unlocked_by,
    unlocked_at    = EXCLUDED.unlocked_at,
    duration_hours = EXCLUDED.duration_hours,
    reason         = EXCLUDED.reason;

  INSERT INTO admin_maintenance_log (action, actor, detail)
  VALUES (
    'unlock_backdate',
    v_actor,
    jsonb_build_object(
      'duration_hours', p_duration_hours,
      'unlocked_until', v_until,
      'reason', left(COALESCE(v_reason, ''), 240)
    )
  );

  RETURN jsonb_build_object(
    'ok',             true,
    'active',         true,
    'unlocked_until', v_until,
    'duration_hours', p_duration_hours,
    'remaining_sec',  p_duration_hours * 3600
  );
END;
$$;

-- 4c. Kunci kembali fitur audit backdate seketika (tanpa OTP karena defensif/aman).
CREATE OR REPLACE FUNCTION public.maint_lock_backdate(p_actor TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor TEXT := COALESCE(NULLIF(trim(p_actor), ''), 'System Administrator');
BEGIN
  INSERT INTO admin_feature_locks (feature_key, enabled, unlocked_until)
  VALUES ('audit_backdate', false, NULL)
  ON CONFLICT (feature_key) DO UPDATE SET
    enabled        = false,
    unlocked_until = NULL,
    duration_hours = NULL,
    reason         = NULL;

  INSERT INTO admin_maintenance_log (action, actor, detail)
  VALUES (
    'lock_backdate',
    v_actor,
    jsonb_build_object('locked_at', now())
  );

  RETURN jsonb_build_object('ok', true, 'active', false);
END;
$$;

REVOKE ALL ON FUNCTION public.maint_get_backdate_status()                      FROM PUBLIC;
REVOKE ALL ON FUNCTION public.maint_unlock_backdate(TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.maint_lock_backdate(TEXT)                        FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.maint_get_backdate_status()                      TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maint_unlock_backdate(TEXT, INTEGER, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maint_lock_backdate(TEXT)                        TO anon, authenticated;

-- =============================================================================
-- VERIFIKASI SETELAH DIJALANKAN:
--   select public.maint_get_backdate_status();
--   select relname, relrowsecurity from pg_class where relname = 'admin_feature_locks';
-- =============================================================================
