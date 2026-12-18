-- =============================================================================
-- MIGRASI ADDITIVE (100% AMAN DATA LIVE):
-- Pembaruan Konsep BIB 30/30/40 (Nilai Riil 0-100, 0% Double-Counting)
-- =============================================================================
-- SIFAT:
--   100% AMAN & IDEMPOTENT. Tidak menghapus atau mengubah data historis live
--   (workers & competency_audit_sessions tetap utuh).
-- PERUBAHAN:
--   Memperbarui RPC rpc_complete_sop_module agar penyelesaian modul SOP K3
--   TIDAK lagi menambah bib_benchmark (+2.5). Dalam konsep BIB 30/30/40:
--     * Behavior (30%)  : Otomatis dari Pre-Shift (40%) + Kuis (30%) + SOP (30%)
--     * Integrity (30%) : 4 Indikator Universal - Penalti Sanksi K3 Aktif
--     * Benchmark (40%) : 100% Murni dari Audit Matriks Kompetensi 54 Item
-- Jalankan di: Supabase Dashboard > SQL Editor.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_complete_sop_module(
  p_worker_id TEXT,
  p_sop_id TEXT,
  p_time_spent INTEGER DEFAULT 180,
  p_quiz_score INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_points INTEGER;
  v_sop_title TEXT;
  v_sop_code TEXT;
  v_already_completed BOOLEAN;
  v_worker_exists BOOLEAN;
  v_worker_name TEXT;
BEGIN
  SELECT points_reward, title, code INTO v_points, v_sop_title, v_sop_code
  FROM sop_modules WHERE id = p_sop_id;

  IF NOT FOUND THEN
    v_points := 50;
    v_sop_title := 'Modul SOP Logistik';
    v_sop_code := p_sop_id;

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
    RETURN jsonb_build_object(
      'success', true,
      'already_completed', true,
      'points_added', 0,
      'message', 'Modul SOP ini sudah pernah diselesaikan sebelumnya.'
    );
  END IF;

  INSERT INTO worker_sop_progress (
    worker_id, sop_id, is_completed, completed_at, points_awarded, time_spent_seconds, quiz_score
  )
  VALUES (
    p_worker_id, p_sop_id, true, now(), true, p_time_spent, p_quiz_score
  )
  ON CONFLICT (worker_id, sop_id) DO UPDATE SET
    is_completed = true,
    completed_at = now(),
    points_awarded = true,
    time_spent_seconds = worker_sop_progress.time_spent_seconds + p_time_spent,
    quiz_score = p_quiz_score,
    updated_at = now();

  -- Selesai SOP memberi Poin Prestasi; Benchmark tetap 100% murni dari Audit Matriks.
  UPDATE workers
  SET total_points = total_points + v_points,
      prestige_points = COALESCE(prestige_points, 0) + v_points,
      updated_at = now()
  WHERE id = p_worker_id;

  SELECT name INTO v_worker_name FROM workers WHERE id = p_worker_id;

  INSERT INTO activity_log (worker_id, worker_name, action, detail)
  VALUES (
    p_worker_id,
    v_worker_name,
    'sop_completed',
    'Menyelesaikan modul SOP: ' || v_sop_code || ' — ' || v_sop_title || ' (+ ' || v_points || ' PTS)'
  );

  RETURN jsonb_build_object(
    'success', true,
    'points_added', v_points,
    'sop_title', v_sop_title,
    'message', 'Selamat! Anda telah menyelesaikan ' || v_sop_title || ' dan memperoleh +' || v_points || ' PTS.'
  );
END;
$$;
