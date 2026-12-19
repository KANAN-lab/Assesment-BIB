// src/lib/sopPdfStorageService.ts
import { supabase } from './supabaseClient';
import { SopSlide } from '../types/sop';

export const SOP_PDF_BUCKET = 'sop-documents';
export const SOP_PDF_MAX_BYTES = 15 * 1024 * 1024; // 15 MB

export interface SopPdfUploadResult {
  success: boolean;
  storagePath?: string;
  fileName?: string;
  fileSizeBytes?: number;
  error?: string;
}

function sanitizeSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
}

/**
 * Validasi & unggah file PDF ke bucket privat Supabase Storage 'sop-documents'.
 * Jika previousStoragePath diberikan, file PDF lama otomatis dihapus setelah unggah baru berhasil.
 */
export async function uploadSopPdf(
  file: File,
  moduleCode: string,
  previousStoragePath?: string
): Promise<SopPdfUploadResult> {
  const isPdfMime = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfMime) {
    return { success: false, error: 'Format file tidak didukung. Hanya file PDF (.pdf) yang diperbolehkan.' };
  }

  if (file.size <= 0) {
    return { success: false, error: 'File PDF kosong (0 byte).' };
  }

  if (file.size > SOP_PDF_MAX_BYTES) {
    return { success: false, error: 'Ukuran file PDF melebihi batas maksimal 15 MB.' };
  }

  const safeCode = sanitizeSegment(moduleCode || 'SOP-DOC').toUpperCase();
  const safeName = sanitizeSegment(file.name.replace(/\.pdf$/i, '')) || 'dokumen';
  const storagePath = `modules/${safeCode}/${Date.now()}_${safeName}.pdf`;

  const { error } = await supabase.storage
    .from(SOP_PDF_BUCKET)
    .upload(storagePath, file, {
      contentType: 'application/pdf',
      cacheControl: '3600',
      upsert: false,
    });

  if (error) {
    const msg = error.message || String(error);
    const hint = msg.toLowerCase().includes('bucket') || msg.toLowerCase().includes('not found')
      ? ' (Pastikan migrasi sql/migration_sop_pdf_prepost.sql sudah dijalankan di Supabase)'
      : '';
    return { success: false, error: `Gagal mengunggah PDF ke Storage: ${msg}${hint}` };
  }

  // Bersihkan file PDF lama agar tidak meninggalkan file yatim di Storage
  if (previousStoragePath && previousStoragePath !== storagePath) {
    await deleteSopPdf(previousStoragePath);
  }

  return {
    success: true,
    storagePath,
    fileName: file.name,
    fileSizeBytes: file.size,
  };
}

/**
 * Mengambil biner PDF langsung ke ArrayBuffer (memori) dari bucket privat.
 * Tidak membuat URL download publik / iframe src di DOM.
 */
export async function fetchSopPdfBuffer(storagePath: string): Promise<ArrayBuffer> {
  const { data, error } = await supabase.storage
    .from(SOP_PDF_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(error?.message || 'Dokumen PDF tidak ditemukan di server.');
  }

  return await data.arrayBuffer();
}

/**
 * Hapus satu file PDF dari bucket privat Supabase Storage.
 */
export async function deleteSopPdf(storagePath: string): Promise<{ success: boolean; error?: string }> {
  if (!storagePath) return { success: true };
  try {
    const { error } = await supabase.storage
      .from(SOP_PDF_BUCKET)
      .remove([storagePath]);
    if (error) {
      console.warn('[SopPdfStorage] Gagal menghapus file PDF:', storagePath, error.message);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Kumpulkan seluruh path PDF unik yang terpasang pada daftar slide sebuah modul.
 */
export function extractModulePdfPaths(slides: SopSlide[] = []): string[] {
  const paths = new Set<string>();
  slides.forEach((s) => {
    const p = s.documentConfig?.storagePath;
    if (p && typeof p === 'string' && p.trim().length > 0) {
      paths.add(p.trim());
    }
  });
  return Array.from(paths);
}

/**
 * Hapus seluruh file PDF milik suatu modul SOP sekaligus saat modul dihapus oleh Admin/Trainer.
 */
export async function deleteSopModulePdfs(slides: SopSlide[] = []): Promise<void> {
  const paths = extractModulePdfPaths(slides);
  if (paths.length === 0) return;
  try {
    const { error } = await supabase.storage.from(SOP_PDF_BUCKET).remove(paths);
    if (error) {
      console.warn('[SopPdfStorage] Gagal membersihkan PDF modul:', paths, error.message);
    }
  } catch (err) {
    console.warn('[SopPdfStorage] Exception saat membersihkan PDF modul:', err);
  }
}

export function formatPdfBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Ekstrak teks mentah dari file PDF di bucket privat (maks maxPages halaman pertama)
 * untuk kebutuhan Auto-Generate Soal Pre-Test / Post-Test via Gemini AI.
 */
export async function extractSopPdfText(storagePath: string, maxPages = 6): Promise<string> {
  const [buffer, pdfjsLib, workerMod] = await Promise.all([
    fetchSopPdfBuffer(storagePath),
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  if (pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  }

  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  try {
    const pagesToRead = Math.min(doc.numPages, Math.max(1, maxPages));
    const chunks: string[] = [];
    for (let i = 1; i <= pagesToRead; i++) {
      const page = await doc.getPage(i);
      const textContent = await page.getTextContent();
      const pageStr = (textContent.items || [])
        .map((it: any) => (typeof it?.str === 'string' ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageStr) {
        chunks.push(`[Halaman ${i}] ${pageStr}`);
      }
      if (chunks.join('\n').length >= 12000) break;
    }
    return chunks.join('\n\n').slice(0, 12000);
  } finally {
    try {
      doc.destroy?.();
    } catch {
      // ignore
    }
  }
}
