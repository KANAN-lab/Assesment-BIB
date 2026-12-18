-- ============================================================================
-- MIGRATION: SOP View-Only PDF Storage (Private Bucket) + Pre-Test & Post-Test
-- Jalankan 1x di Supabase SQL Editor (Idempotent / aman dijalankan ulang)
-- ============================================================================

-- 1. Bucket Privat Supabase Storage untuk Dokumen PDF SOP (Maks 15 MB, khusus PDF)
-- public = false memastikan tidak ada URL publik permanen yang bisa dibagikan bebas.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'sop-documents',
  'sop-documents',
  false,
  15728640,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = ARRAY['application/pdf'];

-- Policy akses Storage sesuai arsitektur autentikasi aplikasi (custom workers session)
DROP POLICY IF EXISTS "SOP Documents Bucket Access" ON storage.objects;
CREATE POLICY "SOP Documents Bucket Access" ON storage.objects
  FOR ALL TO public
  USING (bucket_id = 'sop-documents')
  WITH CHECK (bucket_id = 'sop-documents');

-- 2. Kolom Pre-Test, Post-Test, Attempts, & Learning Gain pada worker_sop_progress
ALTER TABLE worker_sop_progress
  ADD COLUMN IF NOT EXISTS pre_test_score INTEGER DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS post_test_score INTEGER DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS post_test_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS learning_gain INTEGER DEFAULT NULL;

-- 3. Upgrade RPC rpc_complete_sop_module (100% Backward Compatible via DEFAULT params)
DROP FUNCTION IF EXISTS rpc_complete_sop_module(TEXT, TEXT, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS rpc_complete_sop_module(TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION rpc_complete_sop_module(
  p_worker_id TEXT,
  p_sop_id TEXT,
  p_time_spent INTEGER DEFAULT 180,
  p_quiz_score INTEGER DEFAULT 100,
  p_pre_test_score INTEGER DEFAULT NULL,
  p_post_test_score INTEGER DEFAULT NULL,
  p_post_test_attempts INTEGER DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_points INTEGER := 50;
  v_sop_title TEXT := 'Modul SOP';
  v_sop_code TEXT := '';
  v_worker_name TEXT := 'Pekerja';
  v_worker_exists BOOLEAN := false;
  v_already_completed BOOLEAN := false;
  v_effective_score INTEGER := COALESCE(p_post_test_score, p_quiz_score, 100);
  v_learning_gain INTEGER := NULL;
  v_detail TEXT;
BEGIN
  IF p_pre_test_score IS NOT NULL AND p_post_test_score IS NOT NULL THEN
    v_learning_gain := p_post_test_score - p_pre_test_score;
  END IF;

  SELECT points_reward, title, code
  INTO v_points, v_sop_title, v_sop_code
  FROM sop_modules
  WHERE id = p_sop_id;

  IF NOT FOUND THEN
    v_points := 50;
    v_sop_title := 'Modul SOP Logistik';
    v_sop_code := p_sop_id;

    -- Self-heal: pastikan ID modul ada di sop_modules agar tidak melanggar FK (409)
    INSERT INTO sop_modules (id, code, title, category, description, points_reward)
    VALUES (p_sop_id, p_sop_id, v_sop_title, 'K3 & Safety', 'Modul Standar Operasional', v_points)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  SELECT EXISTS(SELECT 1 FROM workers WHERE id = p_worker_id) INTO v_worker_exists;
  IF NOT v_worker_exists THEN
    RETURN jsonb_build_object('success', false, 'message', 'Pekerja tidak ditemukan.');
  END IF;

  SELECT is_completed INTO v_already_completed
  FROM worker_sop_progress
  WHERE worker_id = p_worker_id AND sop_id = p_sop_id;

  IF v_already_completed = TRUE THEN
    -- Tetap perbarui rekor post-test terbaik bila mengulang modul, tanpa tambah poin lagi (anti-farming)
    UPDATE worker_sop_progress
    SET time_spent_seconds = worker_sop_progress.time_spent_seconds + GREATEST(p_time_spent, 0),
        quiz_score = GREATEST(COALESCE(worker_sop_progress.quiz_score, 0), v_effective_score),
        post_test_score = COALESCE(GREATEST(COALESCE(worker_sop_progress.post_test_score, 0), p_post_test_score), worker_sop_progress.post_test_score),
        post_test_attempts = worker_sop_progress.post_test_attempts + GREATEST(COALESCE(p_post_test_attempts, 1), 1),
        learning_gain = CASE
          WHEN COALESCE(worker_sop_progress.pre_test_score, p_pre_test_score) IS NOT NULL
               AND COALESCE(p_post_test_score, worker_sop_progress.post_test_score) IS NOT NULL
          THEN GREATEST(COALESCE(worker_sop_progress.post_test_score, 0), COALESCE(p_post_test_score, 0))
               - COALESCE(worker_sop_progress.pre_test_score, p_pre_test_score)
          ELSE worker_sop_progress.learning_gain
        END,
        updated_at = now()
    WHERE worker_id = p_worker_id AND sop_id = p_sop_id;

    RETURN jsonb_build_object(
      'success', true,
      'already_completed', true,
      'points_added', 0,
      'pre_test_score', p_pre_test_score,
      'post_test_score', p_post_test_score,
      'learning_gain', v_learning_gain,
      'message', 'Modul SOP ini sudah pernah diselesaikan sebelumnya (skor terbaru tercatat).'
    );
  END IF;

  INSERT INTO worker_sop_progress (
    worker_id, sop_id, is_completed, completed_at, points_awarded,
    time_spent_seconds, quiz_score, pre_test_score, post_test_score,
    post_test_attempts, learning_gain
  )
  VALUES (
    p_worker_id, p_sop_id, true, now(), true,
    GREATEST(p_time_spent, 0), v_effective_score, p_pre_test_score, p_post_test_score,
    GREATEST(COALESCE(p_post_test_attempts, 1), 1), v_learning_gain
  )
  ON CONFLICT (worker_id, sop_id) DO UPDATE SET
    is_completed = true,
    completed_at = now(),
    points_awarded = true,
    time_spent_seconds = worker_sop_progress.time_spent_seconds + GREATEST(p_time_spent, 0),
    quiz_score = v_effective_score,
    pre_test_score = COALESCE(worker_sop_progress.pre_test_score, p_pre_test_score),
    post_test_score = COALESCE(p_post_test_score, worker_sop_progress.post_test_score),
    post_test_attempts = worker_sop_progress.post_test_attempts + GREATEST(COALESCE(p_post_test_attempts, 1), 1),
    learning_gain = COALESCE(v_learning_gain, worker_sop_progress.learning_gain),
    updated_at = now();

  -- BIB 30/30/40: selesai SOP memberi Poin Prestasi (Behavior naik otomatis dari progress SOP)
  UPDATE workers
  SET total_points = total_points + v_points,
      prestige_points = COALESCE(prestige_points, 0) + v_points,
      updated_at = now()
  WHERE id = p_worker_id;

  SELECT name INTO v_worker_name FROM workers WHERE id = p_worker_id;

  v_detail := 'Menyelesaikan modul SOP: ' || v_sop_code || ' — ' || v_sop_title || ' (+' || v_points || ' PTS)';
  IF p_pre_test_score IS NOT NULL AND p_post_test_score IS NOT NULL THEN
    v_detail := v_detail || ' | Pre: ' || p_pre_test_score || '% → Post: ' || p_post_test_score || '%';
  ELSIF p_post_test_score IS NOT NULL THEN
    v_detail := v_detail || ' | Post-Test: ' || p_post_test_score || '%';
  END IF;

  INSERT INTO activity_log (worker_id, worker_name, action, detail)
  VALUES (p_worker_id, COALESCE(v_worker_name, 'Pekerja'), 'sop_completed', v_detail);

  RETURN jsonb_build_object(
    'success', true,
    'already_completed', false,
    'points_added', v_points,
    'pre_test_score', p_pre_test_score,
    'post_test_score', p_post_test_score,
    'learning_gain', v_learning_gain,
    'message', 'Selamat! Modul SOP selesai dan Anda memperoleh +' || v_points || ' PTS.'
  );
END;
$$;
