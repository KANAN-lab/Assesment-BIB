-- =============================================================================
-- MIGRASI PHASE 5 (SEC-01 & SEC-02): Server-Side Auth & Session Validation
-- =============================================================================
-- SIFAT: 100% IDEMPOTENT & ADDITIVE (ZERO DOWNTIME untuk data & aplikasi LIVE)
-- TUJUAN:
--   1. Mengaktifkan ekstensi pgcrypto untuk hashing & token acak kriptografis.
--   2. Membuat tabel public.worker_sessions (dilindungi RLS tanpa akses publik
--      langsung — hanya dapat diakses melalui fungsi SECURITY DEFINER).
--   3. Menyediakan 3 RPC SECURITY DEFINER:
--      - rpc_verify_worker_login(p_identifier, p_password)
--        Memverifikasi kredensial 100% di server (mendukung password plaintext
--        existing maupun hash pgcrypto crypt()), menerbitkan session_token
--        32-byte acak berlaku 8 jam, dan mengembalikan profil worker TANPA
--        kolom password.
--      - rpc_verify_worker_session(p_worker_id, p_token)
--        Memvalidasi apakah pasangan (worker_id, token) sah, belum kedaluwarsa,
--        dan akun masih aktif (mencegah spoofing localStorage di DevTools).
--      - rpc_revoke_worker_session(p_token)
--        Mencabut sesi secara eksplisit saat logout.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- LANGKAH 1: AKTIFKAN EKSTENSI PGCRYPTO
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- LANGKAH 2: TABEL SESI SERVER-SIDE (worker_sessions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.worker_sessions (
  token       TEXT PRIMARY KEY,
  worker_id   TEXT NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_worker_sessions_worker_id
  ON public.worker_sessions (worker_id);

CREATE INDEX IF NOT EXISTS idx_worker_sessions_expires_at
  ON public.worker_sessions (expires_at);

-- Aktifkan RLS tanpa policy publik agar tabel token tidak dapat dibaca/dimanipulasi
-- langsung via PostgREST oleh role anon maupun authenticated.
ALTER TABLE public.worker_sessions ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- LANGKAH 3: RPC VERIFIKASI LOGIN SERVER-SIDE (TANPA MENGIRIM KOLOM PASSWORD)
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

  -- 2. Pencarian case-insensitive: employee_id, id, email, name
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

  -- 3. Pencarian parsial digit NIK (backward compatibility untuk input NIK)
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

  -- 4. Penegakan status akun (sama dengan kebijakan otorisasi aplikasi)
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

  -- 5. Verifikasi password (mendukung plaintext existing & hash pgcrypto crypt())
  v_stored_pw := v_worker.password;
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

  -- Akun System Administrator wajib cocok dengan password tersimpan di database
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
      -- Pekerja belum mengganti password awal (default 123 atau password awal dari admin)
      IF NOT v_pw_match AND v_password <> '123' THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error_code', 'INVALID_CREDENTIALS',
          'message', 'Password salah. Password default awal adalah 123.'
        );
      END IF;
    END IF;
  END IF;

  -- 6. Housekeeping sesi kedaluwarsa & terbitkan token acak 32-byte (berlaku 8 jam)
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
-- LANGKAH 4: RPC VALIDASI SESI SERVER-SIDE (ANTI-SPOOFING LOCALSTORAGE)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_verify_worker_session(
  p_worker_id TEXT,
  p_token     TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_worker_id TEXT := btrim(COALESCE(p_worker_id, ''));
  v_token     TEXT := btrim(COALESCE(p_token, ''));
  v_valid     BOOLEAN := FALSE;
BEGIN
  IF v_worker_id = '' OR v_token = '' THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.worker_sessions s
    INNER JOIN public.workers w ON w.id = s.worker_id
    WHERE s.token = v_token
      AND s.worker_id = v_worker_id
      AND s.expires_at > now()
      AND COALESCE(w.status, 'active') = 'active'
  ) INTO v_valid;

  RETURN v_valid;
END;
$$;

-- -----------------------------------------------------------------------------
-- LANGKAH 5: RPC REVOKE SESI SAAT LOGOUT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_revoke_worker_session(
  p_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_token TEXT := btrim(COALESCE(p_token, ''));
BEGIN
  IF v_token = '' THEN
    RETURN FALSE;
  END IF;

  DELETE FROM public.worker_sessions
  WHERE token = v_token;

  RETURN FOUND;
END;
$$;

-- -----------------------------------------------------------------------------
-- LANGKAH 6: IZIN EKSEKUSI RPC UNTUK ROLE ANON & AUTHENTICATED
-- -----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.rpc_verify_worker_login(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_verify_worker_session(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_revoke_worker_session(TEXT) TO anon, authenticated;
