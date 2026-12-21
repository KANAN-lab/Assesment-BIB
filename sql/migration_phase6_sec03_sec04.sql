-- =============================================================================
-- MIGRASI PHASE 6 (SEC-03 & SEC-04):
--   - SEC-03: Isolasi Kredensial Password ke worker_credentials (bcrypt),
--             Scrubbing kolom workers.password (tanpa memutus query live),
--             RPC ganti/reset password tervalidasi sesi, dan Hardening RPC Maintenance
--   - SEC-04: Tabel private_secrets terkunci (RLS 0 policy + REVOKE) untuk
--             menyimpan gemini_api_key di sisi server & proteksi system_settings
-- =============================================================================
-- PRASYARAT:
--   sql/migration_phase5_security_auth.sql sudah dijalankan (tabel worker_sessions
--   dan ekstensi pgcrypto tersedia).
-- SIFAT:
--   100% IDEMPOTENT & LIVE-SAFE (ZERO DOWNTIME).
--   Aman dijalankan ulang di Supabase Dashboard > SQL Editor.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- BAGIAN 1 (SEC-04): TABEL PRIVATE_SECRETS & PROTEKSI SYSTEM_SETTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.private_secrets (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.private_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_secrets FROM PUBLIC, anon, authenticated;

-- Migrasi otomatis gemini_api_key lama dari system_settings -> private_secrets
DO $$
DECLARE
  v_legacy_key TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'system_settings'
  ) THEN
    SELECT btrim(value) INTO v_legacy_key
    FROM public.system_settings
    WHERE key = 'gemini_api_key'
    LIMIT 1;

    IF v_legacy_key IS NOT NULL AND length(v_legacy_key) >= 10 THEN
      INSERT INTO public.private_secrets (key, value, updated_at)
      VALUES ('gemini_api_key', v_legacy_key, now())
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_at = now()
      WHERE btrim(public.private_secrets.value) = '';
    END IF;

    -- Hapus salinan kunci rahasia dari tabel publik system_settings
    DELETE FROM public.system_settings WHERE key = 'gemini_api_key';
  END IF;
END;
$$;

-- Perketat RLS system_settings agar key sensitif (*api_key*, *secret*, *password*, *token*)
-- tidak pernah dapat dibaca atau ditulis langsung oleh role publik/anon.
DO $$
DECLARE
  v_pol TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'system_settings'
  ) THEN
    ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

    FOR v_pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'system_settings'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.system_settings', v_pol);
    END LOOP;

    CREATE POLICY "system_settings_read_non_secret"
      ON public.system_settings
      FOR SELECT TO public
      USING (
        key NOT ILIKE '%api_key%'
        AND key NOT ILIKE '%secret%'
        AND key NOT ILIKE '%password%'
        AND key NOT ILIKE '%token%'
      );

    CREATE POLICY "system_settings_write_non_secret"
      ON public.system_settings
      FOR ALL TO public
      USING (
        key NOT ILIKE '%api_key%'
        AND key NOT ILIKE '%secret%'
        AND key NOT ILIKE '%password%'
        AND key NOT ILIKE '%token%'
      )
      WITH CHECK (
        key NOT ILIKE '%api_key%'
        AND key NOT ILIKE '%secret%'
        AND key NOT ILIKE '%password%'
        AND key NOT ILIKE '%token%'
      );
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- BAGIAN 2 (SEC-03): ISOLASI KREDENSIAL WORKER KE TABEL TERKUNCI (BCRYPT)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.worker_credentials (
  worker_id     TEXT PRIMARY KEY REFERENCES public.workers(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.worker_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_credentials FROM PUBLIC, anon, authenticated;

-- Migrasi satu kali seluruh password existing dari public.workers ke worker_credentials
-- dengan hash bcrypt (pgcrypto), lalu kosongkan kolom workers.password agar
-- query publik tidak pernah menerima plaintext/hash password apa pun.
DO $$
BEGIN
  INSERT INTO public.worker_credentials (worker_id, password_hash, updated_at)
  SELECT
    w.id,
    CASE
      WHEN w.password LIKE '$2a$%' OR w.password LIKE '$2b$%' OR w.password LIKE '$2y$%'
        OR w.password LIKE '$1$%'  OR w.password LIKE '$5$%'  OR w.password LIKE '$6$%'
      THEN w.password
      ELSE crypt(w.password, gen_salt('bf'))
    END,
    now()
  FROM public.workers w
  WHERE w.password IS NOT NULL
    AND btrim(w.password) <> ''
  ON CONFLICT (worker_id) DO NOTHING;

  -- Pastikan kolom workers.password tidak memiliki default plaintext '123' lagi
  ALTER TABLE public.workers ALTER COLUMN password SET DEFAULT NULL;

  -- Scrubbing kolom password pada tabel publik workers
  PERFORM set_config('app.allow_password_scrub', '1', true);
  UPDATE public.workers
  SET password = NULL
  WHERE password IS NOT NULL;
END;
$$;

-- Trigger AFTER INSERT: bila akun baru dibuat lewat INSERT biasa dengan kolom password,
-- otomatis hash ke worker_credentials lalu bersihkan workers.password menjadi NULL.
CREATE OR REPLACE FUNCTION public.trg_fn_workers_sync_credential_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_pw   TEXT := COALESCE(NEW.password, '');
  v_hash TEXT;
BEGIN
  IF btrim(v_pw) <> '' THEN
    IF v_pw LIKE '$2a$%' OR v_pw LIKE '$2b$%' OR v_pw LIKE '$2y$%'
       OR v_pw LIKE '$1$%' OR v_pw LIKE '$5$%' OR v_pw LIKE '$6$%' THEN
      v_hash := v_pw;
    ELSE
      v_hash := crypt(v_pw, gen_salt('bf'));
    END IF;

    INSERT INTO public.worker_credentials (worker_id, password_hash, updated_at)
    VALUES (NEW.id, v_hash, now())
    ON CONFLICT (worker_id) DO UPDATE
      SET password_hash = EXCLUDED.password_hash,
          updated_at = now();

    PERFORM set_config('app.allow_password_scrub', '1', true);
    UPDATE public.workers
    SET password = NULL
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workers_sync_credential_on_insert ON public.workers;
CREATE TRIGGER trg_workers_sync_credential_on_insert
  AFTER INSERT ON public.workers
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_workers_sync_credential_insert();

-- Trigger BEFORE UPDATE OF password: blokir penulisan langsung kolom workers.password
-- dari client publik (DevTools/anon). Perubahan password WAJIB lewat RPC resmi.
CREATE OR REPLACE FUNCTION public.trg_fn_workers_block_direct_password_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.password IS DISTINCT FROM OLD.password
     AND NEW.password IS NOT NULL
     AND COALESCE(current_setting('app.allow_password_scrub', true), '') <> '1'
     AND current_user IN ('anon', 'authenticated')
  THEN
    RAISE EXCEPTION 'Perubahan password langsung pada tabel workers ditolak. Gunakan RPC keamanan resmi.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workers_block_direct_password_update ON public.workers;
CREATE TRIGGER trg_workers_block_direct_password_update
  BEFORE UPDATE OF password ON public.workers
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_workers_block_direct_password_update();

-- -----------------------------------------------------------------------------
-- BAGIAN 3: PERBARUI rpc_verify_worker_login AGAR MEMBACA worker_credentials
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_verify_worker_login(
  p_identifier TEXT,
  p_password   TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_input        TEXT := btrim(COALESCE(p_identifier, ''));
  v_lower        TEXT := lower(btrim(COALESCE(p_identifier, '')));
  v_digits       TEXT := regexp_replace(btrim(COALESCE(p_identifier, '')), '\D', '', 'g');
  v_password     TEXT := COALESCE(p_password, '');
  v_worker       public.workers%ROWTYPE;
  v_found        BOOLEAN := FALSE;
  v_status       TEXT;
  v_stored_pw    TEXT;
  v_is_hash      BOOLEAN := FALSE;
  v_pw_match     BOOLEAN := FALSE;
  v_must_change  BOOLEAN := TRUE;
  v_token        TEXT;
  v_expires_at   TIMESTAMPTZ;
BEGIN
  IF v_input = '' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_INPUT',
      'message', 'NIK / Email tidak boleh kosong.'
    );
  END IF;

  -- 1. Pencarian presisi: employee_id, email, id
  SELECT * INTO v_worker
  FROM public.workers
  WHERE employee_id = v_input
     OR lower(COALESCE(email, '')) = v_lower
     OR id = v_input
  LIMIT 1;
  v_found := FOUND;

  -- 2. Pencarian case-insensitive
  IF NOT v_found THEN
    SELECT * INTO v_worker
    FROM public.workers
    WHERE lower(COALESCE(employee_id, '')) = v_lower
       OR lower(COALESCE(id, '')) = v_lower
       OR lower(COALESCE(email, '')) = v_lower
       OR lower(COALESCE(name, '')) = v_lower
    LIMIT 1;
    v_found := FOUND;
  END IF;

  -- 3. Pencarian parsial digit NIK
  IF NOT v_found AND length(v_digits) >= 4 THEN
    SELECT * INTO v_worker
    FROM public.workers
    WHERE employee_id ILIKE '%' || v_digits || '%'
    LIMIT 1;
    v_found := FOUND;
  END IF;

  IF NOT v_found THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_FOUND',
      'message', format('NIK / Email "%s" tidak ditemukan di database.', v_input)
    );
  END IF;

  -- 4. Penegakan status akun
  v_status := COALESCE(v_worker.status, 'active');
  IF v_status = 'pending_approval' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'PENDING_APPROVAL',
      'message', format(
        'Akun (%s) dengan peran "%s" saat ini masih dalam status MENUNGGU PERSETUJUAN (Pending Approval) oleh Administrator. Silakan hubungi Administrator untuk menyetujui permohonan akses Anda.',
        v_worker.name, v_worker.role
      )
    );
  ELSIF v_status = 'rejected' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'REJECTED',
      'message', format(
        'Permohonan akses untuk akun (%s) [%s] telah DITOLAK oleh Administrator. Hubungi Administrator jika ada pertanyaan.',
        v_worker.name, v_worker.role
      )
    );
  ELSIF v_status = 'inactive' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INACTIVE',
      'message', format(
        'Akun (%s) saat ini dinonaktifkan oleh Administrator. Silakan hubungi IT / Helpdesk.',
        v_worker.name
      )
    );
  ELSIF v_status = 'resigned' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'RESIGNED',
      'message', format(
        'Akun (%s) telah dinonaktifkan karena status Resign / Offboard. Silakan hubungi tim HR & HSE PT DAM untuk informasi lebih lanjut.',
        v_worker.name
      )
    );
  END IF;

  -- 5. Ambil hash kredensial dari worker_credentials (fallback ke kolom legacy bila belum termigrasi)
  SELECT wc.password_hash INTO v_stored_pw
  FROM public.worker_credentials wc
  WHERE wc.worker_id = v_worker.id
  LIMIT 1;

  IF v_stored_pw IS NULL OR btrim(v_stored_pw) = '' THEN
    v_stored_pw := v_worker.password;
  END IF;

  v_is_hash := (
    v_stored_pw IS NOT NULL AND (
      v_stored_pw LIKE '$2a$%' OR
      v_stored_pw LIKE '$2b$%' OR
      v_stored_pw LIKE '$2y$%' OR
      v_stored_pw LIKE '$1$%'  OR
      v_stored_pw LIKE '$5$%'  OR
      v_stored_pw LIKE '$6$%'
    )
  );

  IF v_stored_pw IS NOT NULL AND v_stored_pw <> '' THEN
    IF v_is_hash THEN
      v_pw_match := (crypt(v_password, v_stored_pw) = v_stored_pw);
    ELSE
      v_pw_match := (v_stored_pw = v_password);
    END IF;
  END IF;

  IF v_worker.employee_id = 'SYS-ADMIN' OR v_worker.role = 'System Administrator' THEN
    IF NOT v_pw_match THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'INVALID_CREDENTIALS',
        'message', 'Password System Administrator salah.'
      );
    END IF;
  ELSE
    v_must_change := COALESCE(v_worker.must_change_password, TRUE);

    IF NOT v_must_change THEN
      IF NOT v_pw_match THEN
        IF v_password = '123' THEN
          RETURN jsonb_build_object(
            'ok', false,
            'error_code', 'DEFAULT_PASSWORD_DISABLED',
            'message', 'Password default (123) sudah tidak berlaku. Silakan login menggunakan password baru Anda.'
          );
        END IF;
        RETURN jsonb_build_object(
          'ok', false,
          'error_code', 'INVALID_CREDENTIALS',
          'message', 'NIK/Email atau password salah.'
        );
      END IF;
    ELSE
      IF NOT v_pw_match AND v_password <> '123' THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error_code', 'INVALID_CREDENTIALS',
          'message', 'Password salah. Password default awal adalah 123.'
        );
      END IF;
    END IF;
  END IF;

  -- 6. Housekeeping sesi kedaluwarsa & terbitkan token 32-byte (berlaku 8 jam)
  DELETE FROM public.worker_sessions WHERE expires_at <= now();

  v_token := encode(gen_random_bytes(32), 'hex');
  v_expires_at := now() + interval '8 hours';

  INSERT INTO public.worker_sessions (token, worker_id, created_at, expires_at)
  VALUES (v_token, v_worker.id, now(), v_expires_at);

  RETURN jsonb_build_object(
    'ok', true,
    'session_token', v_token,
    'expires_at', v_expires_at,
    'worker', (to_jsonb(v_worker) - 'password')
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- BAGIAN 4: RPC GANTI PASSWORD MANDIRI & RESET PASSWORD ADMIN (TERVALIDASI SESI)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_change_worker_password(
  p_worker_id     TEXT,
  p_new_password  TEXT,
  p_email         TEXT DEFAULT NULL,
  p_session_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_worker_id   TEXT := btrim(COALESCE(p_worker_id, ''));
  v_new_pw      TEXT := COALESCE(p_new_password, '');
  v_email       TEXT := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_token       TEXT := btrim(COALESCE(p_session_token, ''));
  v_authorized  BOOLEAN := FALSE;
  v_updated     public.workers%ROWTYPE;
BEGIN
  IF v_worker_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Worker ID tidak valid.');
  END IF;

  IF length(btrim(v_new_pw)) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Password baru minimal 6 karakter.');
  END IF;

  IF v_token = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesi login tidak ditemukan. Silakan login ulang.');
  END IF;

  -- Validasi sesi: pemilik akun sendiri ATAU System Administrator aktif
  SELECT EXISTS (
    SELECT 1
    FROM public.worker_sessions s
    INNER JOIN public.workers actor ON actor.id = s.worker_id
    WHERE s.token = v_token
      AND s.expires_at > now()
      AND COALESCE(actor.status, 'active') = 'active'
      AND (
        s.worker_id = v_worker_id
        OR actor.role = 'System Administrator'
        OR actor.employee_id = 'SYS-ADMIN'
      )
  ) INTO v_authorized;

  IF NOT v_authorized THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesi tidak valid atau kedaluwarsa. Silakan login ulang.');
  END IF;

  -- Cek duplikasi email bila diisi
  IF v_email IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.workers
      WHERE lower(COALESCE(email, '')) = v_email
        AND id <> v_worker_id
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Email "%s" sudah digunakan oleh akun lain.', v_email));
    END IF;
  END IF;

  -- Simpan hash bcrypt di tabel terkunci worker_credentials
  INSERT INTO public.worker_credentials (worker_id, password_hash, updated_at)
  VALUES (v_worker_id, crypt(v_new_pw, gen_salt('bf')), now())
  ON CONFLICT (worker_id) DO UPDATE
    SET password_hash = EXCLUDED.password_hash,
        updated_at = now();

  -- Perbarui email & flag must_change_password pada tabel workers (kolom password tetap NULL)
  PERFORM set_config('app.allow_password_scrub', '1', true);
  UPDATE public.workers
  SET email = COALESCE(v_email, email),
      must_change_password = false,
      password = NULL,
      updated_at = now()
  WHERE id = v_worker_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Profil pekerja tidak ditemukan.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'worker', (to_jsonb(v_updated) - 'password')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_worker_password(
  p_admin_token      TEXT,
  p_target_worker_id TEXT,
  p_new_password     TEXT,
  p_must_change      BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_token      TEXT := btrim(COALESCE(p_admin_token, ''));
  v_target_id  TEXT := btrim(COALESCE(p_target_worker_id, ''));
  v_new_pw     TEXT := COALESCE(p_new_password, '');
  v_is_admin   BOOLEAN := FALSE;
BEGIN
  IF v_token = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Token sesi Administrator wajib disertakan.');
  END IF;

  IF length(btrim(v_new_pw)) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Password sementara minimal 6 karakter.');
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.worker_sessions s
    INNER JOIN public.workers w ON w.id = s.worker_id
    WHERE s.token = v_token
      AND s.expires_at > now()
      AND COALESCE(w.status, 'active') = 'active'
      AND (w.role = 'System Administrator' OR w.employee_id = 'SYS-ADMIN')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: hanya System Administrator dengan sesi aktif yang dapat mereset password.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.workers WHERE id = v_target_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Data pengguna target tidak ditemukan.');
  END IF;

  INSERT INTO public.worker_credentials (worker_id, password_hash, updated_at)
  VALUES (v_target_id, crypt(v_new_pw, gen_salt('bf')), now())
  ON CONFLICT (worker_id) DO UPDATE
    SET password_hash = EXCLUDED.password_hash,
        updated_at = now();

  PERFORM set_config('app.allow_password_scrub', '1', true);
  UPDATE public.workers
  SET must_change_password = COALESCE(p_must_change, true),
      password = NULL,
      updated_at = now()
  WHERE id = v_target_id;

  -- Cabut seluruh sesi aktif pengguna target agar wajib login ulang memakai password baru
  DELETE FROM public.worker_sessions WHERE worker_id = v_target_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reset_password_via_auth_session(
  p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_auth_email TEXT := lower(btrim(COALESCE(auth.jwt() ->> 'email', '')));
  v_new_pw     TEXT := COALESCE(p_new_password, '');
  v_worker_id  TEXT;
BEGIN
  IF v_auth_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesi verifikasi OTP email tidak valid. Silakan minta ulang kode OTP.');
  END IF;

  IF length(btrim(v_new_pw)) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Password baru minimal 6 karakter.');
  END IF;

  SELECT id INTO v_worker_id
  FROM public.workers
  WHERE lower(COALESCE(email, '')) = v_auth_email
  LIMIT 1;

  IF v_worker_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', format('Akun pekerja dengan email "%s" tidak ditemukan.', v_auth_email));
  END IF;

  INSERT INTO public.worker_credentials (worker_id, password_hash, updated_at)
  VALUES (v_worker_id, crypt(v_new_pw, gen_salt('bf')), now())
  ON CONFLICT (worker_id) DO UPDATE
    SET password_hash = EXCLUDED.password_hash,
        updated_at = now();

  PERFORM set_config('app.allow_password_scrub', '1', true);
  UPDATE public.workers
  SET must_change_password = false,
      password = NULL,
      updated_at = now()
  WHERE id = v_worker_id;

  DELETE FROM public.worker_sessions WHERE worker_id = v_worker_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_verify_worker_login(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_change_worker_password(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_worker_password(TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reset_password_via_auth_session(TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- BAGIAN 5 (SEC-03): HARDENING RPC MAINTENANCE DENGAN SESI SYSTEM ADMINISTRATOR
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maint_assert_admin_session(p_session_token TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_token    TEXT := btrim(COALESCE(p_session_token, ''));
  v_is_admin BOOLEAN := FALSE;
BEGIN
  IF v_token = '' THEN
    RETURN 'Akses ditolak: sesi System Administrator diperlukan. Silakan login ulang.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.worker_sessions s
    INNER JOIN public.workers w ON w.id = s.worker_id
    WHERE s.token = v_token
      AND s.expires_at > now()
      AND COALESCE(w.status, 'active') = 'active'
      AND (w.role = 'System Administrator' OR w.employee_id = 'SYS-ADMIN')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN 'Akses ditolak: sesi System Administrator tidak valid atau sudah kedaluwarsa. Silakan login ulang.';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.maint_assert_admin_session(TEXT) FROM PUBLIC, anon, authenticated;

-- Hanya pasang ulang RPC maintenance bila modul migration_data_maintenance sudah ada
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'admin_backups'
  ) THEN
    DROP FUNCTION IF EXISTS public.maint_create_backup(TEXT, TEXT);
    DROP FUNCTION IF EXISTS public.maint_create_backup(TEXT, TEXT, TEXT);
    DROP FUNCTION IF EXISTS public.maint_list_backups();
    DROP FUNCTION IF EXISTS public.maint_list_backups(TEXT);
    DROP FUNCTION IF EXISTS public.maint_get_backup(UUID);
    DROP FUNCTION IF EXISTS public.maint_get_backup(UUID, TEXT);
    DROP FUNCTION IF EXISTS public.maint_list_log(INT);
    DROP FUNCTION IF EXISTS public.maint_list_log(INT, TEXT);

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.maint_create_backup(
        p_actor         TEXT,
        p_label         TEXT DEFAULT NULL,
        p_session_token TEXT DEFAULT NULL
      ) RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_err TEXT;
        v_id  UUID;
      BEGIN
        v_err := public.maint_assert_admin_session(p_session_token);
        IF v_err IS NOT NULL THEN
          RETURN jsonb_build_object('ok', false, 'error', v_err);
        END IF;

        v_id := maint_store_backup(p_actor, NULLIF(trim(p_label), ''), 'manual', NULL);
        INSERT INTO admin_maintenance_log (action, actor, detail)
        VALUES ('backup', p_actor, jsonb_build_object('backup_id', v_id));
        RETURN jsonb_build_object('ok', true, 'backup_id', v_id);
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.maint_list_backups(
        p_session_token TEXT DEFAULT NULL
      ) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_err TEXT;
        v_res JSONB;
      BEGIN
        v_err := public.maint_assert_admin_session(p_session_token);
        IF v_err IS NOT NULL THEN
          RAISE EXCEPTION '%', v_err USING ERRCODE = '42501';
        END IF;

        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', id, 'created_at', created_at, 'created_by', created_by, 'label', label,
          'kind', kind, 'worker_count', worker_count, 'total_points', total_points
        ) ORDER BY created_at DESC), '[]'::jsonb)
        INTO v_res
        FROM admin_backups;

        RETURN v_res;
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.maint_get_backup(
        p_id            UUID,
        p_session_token TEXT DEFAULT NULL
      ) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_err TEXT;
        v_res JSONB;
      BEGIN
        v_err := public.maint_assert_admin_session(p_session_token);
        IF v_err IS NOT NULL THEN
          RAISE EXCEPTION '%', v_err USING ERRCODE = '42501';
        END IF;

        SELECT jsonb_build_object(
          'id', id, 'created_at', created_at, 'label', label,
          'kind', kind, 'payload', payload
        )
        INTO v_res
        FROM admin_backups
        WHERE id = p_id;

        RETURN v_res;
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.maint_list_log(
        p_limit         INT DEFAULT 20,
        p_session_token TEXT DEFAULT NULL
      ) RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_err TEXT;
        v_res JSONB;
      BEGIN
        v_err := public.maint_assert_admin_session(p_session_token);
        IF v_err IS NOT NULL THEN
          RAISE EXCEPTION '%', v_err USING ERRCODE = '42501';
        END IF;

        SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC), '[]'::jsonb)
        INTO v_res
        FROM (
          SELECT * FROM admin_maintenance_log
          ORDER BY created_at DESC
          LIMIT LEAST(GREATEST(p_limit, 1), 100)
        ) l;

        RETURN v_res;
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.maint_create_backup(TEXT, TEXT, TEXT) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.maint_list_backups(TEXT) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.maint_get_backup(UUID, TEXT) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.maint_list_log(INT, TEXT) FROM PUBLIC;

    GRANT EXECUTE ON FUNCTION public.maint_create_backup(TEXT, TEXT, TEXT) TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.maint_list_backups(TEXT) TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.maint_get_backup(UUID, TEXT) TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.maint_list_log(INT, TEXT) TO anon, authenticated;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'admin_feature_locks'
  ) THEN
    DROP FUNCTION IF EXISTS public.maint_lock_backdate(TEXT);
    DROP FUNCTION IF EXISTS public.maint_lock_backdate(TEXT, TEXT);

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.maint_lock_backdate(
        p_actor         TEXT,
        p_session_token TEXT DEFAULT NULL
      ) RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
      DECLARE
        v_err   TEXT;
        v_actor TEXT := COALESCE(NULLIF(trim(p_actor), ''), 'System Administrator');
      BEGIN
        v_err := public.maint_assert_admin_session(p_session_token);
        IF v_err IS NOT NULL THEN
          RETURN jsonb_build_object('ok', false, 'error', v_err);
        END IF;

        INSERT INTO admin_feature_locks (feature_key, enabled, unlocked_until)
        VALUES ('audit_backdate', false, NULL)
        ON CONFLICT (feature_key) DO UPDATE SET
          enabled        = false,
          unlocked_until = NULL,
          duration_hours = NULL,
          reason         = NULL;

        INSERT INTO admin_maintenance_log (action, actor, detail)
        VALUES ('lock_backdate', v_actor, jsonb_build_object('locked_at', now()));

        RETURN jsonb_build_object('ok', true, 'active', false);
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.maint_lock_backdate(TEXT, TEXT) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.maint_lock_backdate(TEXT, TEXT) TO anon, authenticated;
  END IF;
END;
$$;
