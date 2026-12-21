// src/components/SopPdfCanvasViewer.tsx
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  FileText,
  Lock,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { fetchSopPdfBuffer } from '../lib/sopPdfStorageService';

interface SopPdfCanvasViewerProps {
  storagePath?: string;
  documentUrl?: string;
  fileName?: string;
  watermarkLabel: string;
  requireReadAllPages?: boolean;
  onAllPagesViewed?: (totalPages: number) => void;
  onPageCountResolved?: (totalPages: number) => void;
  compact?: boolean;
}

/**
 * View-Only PDF Canvas Viewer berbasis pdfjs-dist (di-lazy-load saat dibutuhkan).
 * - Memuat biner PDF langsung ke memori (ArrayBuffer) dari Supabase Private Bucket (tanpa URL download/iframe).
 * - Tidak menyediakan tombol download/print, memblokir klik-kanan & Ctrl+S/Ctrl+P, serta menyembunyikan saat print.
 * - Melukis watermark dinamis (Nama · NIK · Timestamp) langsung di atas pixel <canvas>.
 */
export const SopPdfCanvasViewer: React.FC<SopPdfCanvasViewerProps> = ({
  storagePath,
  documentUrl,
  fileName = 'Dokumen SOP Resmi.pdf',
  watermarkLabel,
  requireReadAllPages = true,
  onAllPagesViewed,
  onPageCountResolved,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<any>(null);
  const renderTaskRef = useRef<any>(null);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [numPages, setNumPages] = useState<number>(0);
  const [scale, setScale] = useState<number>(1.0);
  const [viewportWidth, setViewportWidth] = useState<number>(0);
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);
  const [visitedPages, setVisitedPages] = useState<Set<number>>(() => new Set([1]));
  const [reloadSeed, setReloadSeed] = useState<number>(0);
  const allViewedNotifiedRef = useRef<boolean>(false);

  // Hitung ulang lebar viewport saat HP/PDA diputar (portrait ↔ landscape) dengan debounce 150ms
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncWidth = () => {
      const nextWidth = el.clientWidth;
      if (nextWidth > 0) {
        setViewportWidth((prev) => (Math.abs(prev - nextWidth) > 4 ? nextWidth : prev));
      }
    };
    const scheduleSync = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(syncWidth, 150);
    };

    syncWidth();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(scheduleSync);
      observer.observe(el);
    }
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('orientationchange', scheduleSync);

    return () => {
      if (timer) clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
    };
  }, []);

  // Blokir pintasan Ctrl+S / Ctrl+P saat viewer aktif
  useEffect(() => {
    const handleKeyBlock = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', handleKeyBlock, true);
    return () => window.removeEventListener('keydown', handleKeyBlock, true);
  }, []);

  // Muat dokumen PDF ke memori
  useEffect(() => {
    let cancelled = false;
    allViewedNotifiedRef.current = false;
    setStatus('loading');
    setErrorMsg('');
    setPageNumber(1);
    setNumPages(0);
    setVisitedPages(new Set([1]));

    const loadPdf = async () => {
      try {
        const [pdfjsLib, workerMod] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);

        if (pdfjsLib.GlobalWorkerOptions) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
        }

        let buffer: ArrayBuffer;
        if (storagePath) {
          buffer = await fetchSopPdfBuffer(storagePath);
        } else if (documentUrl) {
          const resp = await fetch(documentUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status} saat memuat dokumen.`);
          buffer = await resp.arrayBuffer();
        } else {
          throw new Error('Berkas PDF belum diunggah pada slide ini.');
        }

        if (cancelled) return;

        // Salin Uint8Array agar aman di-transfer ke PDF.js worker
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;

        if (cancelled) {
          doc.destroy?.();
          return;
        }

        if (pdfDocRef.current && pdfDocRef.current !== doc) {
          pdfDocRef.current.destroy?.();
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setStatus('ready');
        onPageCountResolved?.(doc.numPages);

        if (doc.numPages <= 1 && !allViewedNotifiedRef.current) {
          allViewedNotifiedRef.current = true;
          onAllPagesViewed?.(doc.numPages);
        }
      } catch (err: any) {
        if (cancelled) return;
        console.error('[SopPdfCanvasViewer] Gagal memuat PDF:', err);
        setErrorMsg(err?.message || 'Gagal memuat dokumen PDF.');
        setStatus('error');
      }
    };

    loadPdf();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        try {
          pdfDocRef.current.destroy();
        } catch {
          // ignore
        }
        pdfDocRef.current = null;
      }
    };
  }, [storagePath, documentUrl, reloadSeed]);

  // Render halaman aktif ke canvas + lukis watermark langsung pada pixel canvas
  const renderPage = useCallback(async () => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || status !== 'ready' || pageNumber < 1 || pageNumber > numPages) return;

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore
      }
    }

    setIsRenderingPage(true);
    try {
      const page = await doc.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const measuredWidth =
        viewportWidth || viewportContainerRef.current?.clientWidth || canvas.parentElement?.clientWidth;
      const containerWidth = measuredWidth
        ? Math.max(240, measuredWidth - 20)
        : 640;
      const fitScale = Math.min(1.6, containerWidth / baseViewport.width);
      const effectiveScale = Math.max(0.5, fitScale * scale);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const viewport = page.getViewport({ scale: effectiveScale });
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewport.width, viewport.height);

      const task = page.render({ canvasContext: ctx, viewport });
      renderTaskRef.current = task;
      await task.promise;

      // Lukis Watermark View-Only diagonal berulang di atas pixel canvas
      ctx.save();
      ctx.fillStyle = 'rgba(100, 116, 139, 0.16)';
      ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const stamp = `VIEW ONLY · ${watermarkLabel}`;
      const stepX = 280;
      const stepY = 170;
      for (let y = 60; y < viewport.height + 120; y += stepY) {
        for (let x = 80; x < viewport.width + 160; x += stepX) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate((-24 * Math.PI) / 180);
          ctx.fillText(stamp, 0, 0);
          ctx.restore();
        }
      }
      ctx.restore();
    } catch (err: any) {
      if (err?.name !== 'RenderingCancelledException') {
        console.warn('[SopPdfCanvasViewer] Render page warning:', err);
      }
    } finally {
      setIsRenderingPage(false);
    }
  }, [status, pageNumber, numPages, scale, watermarkLabel, viewportWidth]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  // Catat halaman yang sudah dibuka; buka kunci jika sudah menyentuh halaman terakhir
  useEffect(() => {
    if (status !== 'ready' || numPages <= 0) return;
    setVisitedPages((prev) => {
      if (prev.has(pageNumber)) return prev;
      const next = new Set(prev);
      next.add(pageNumber);
      if (
        !allViewedNotifiedRef.current &&
        (pageNumber === numPages || next.size >= numPages)
      ) {
        allViewedNotifiedRef.current = true;
        onAllPagesViewed?.(numPages);
      }
      return next;
    });
  }, [pageNumber, numPages, status, onAllPagesViewed]);

  const hasReadToEnd = numPages > 0 && (visitedPages.has(numPages) || visitedPages.size >= numPages);

  return (
    <div
      className="space-y-2.5 bg-zinc-950 border border-zinc-800 rounded-xl p-3 select-none print:hidden"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Top Toolbar: Info Dokumen + Badge View-Only + Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="text-xs font-bold text-white truncate max-w-[220px] sm:max-w-[320px]" title={fileName}>
            {fileName}
          </span>
          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/50 inline-flex items-center gap-1 shrink-0">
            <Lock className="w-2.5 h-2.5" /> View-Only
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.75, Number((s - 0.25).toFixed(2))))}
            disabled={status !== 'ready' || scale <= 0.75}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 text-zinc-300 border border-zinc-700/70"
            title="Perkecil"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono text-zinc-400 w-10 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(1.75, Number((s + 0.25).toFixed(2))))}
            disabled={status !== 'ready' || scale >= 1.75}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 text-zinc-300 border border-zinc-700/70"
            title="Perbesar"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div
        ref={viewportContainerRef}
        className={`relative w-full overflow-auto overscroll-contain rounded-lg bg-zinc-900/90 border border-zinc-800 flex items-start justify-center p-2.5 custom-scrollbar ${
          compact ? 'max-h-[340px] min-h-[220px]' : 'max-h-[460px] min-h-[280px]'
        }`}
      >
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center py-14 text-center space-y-2.5">
            <Loader2 className="w-7 h-7 text-blue-400 animate-spin" />
            <p className="text-xs font-bold text-zinc-300">Memuat Dokumen PDF Terproteksi...</p>
            <p className="text-[10px] text-zinc-500">Merender halaman langsung ke kanvas (tanpa unduh)</p>
          </div>
        )}

        {status === 'error' && (
          <div className="flex flex-col items-center justify-center py-10 text-center space-y-2.5 max-w-sm">
            <AlertTriangle className="w-7 h-7 text-rose-400" />
            <p className="text-xs font-bold text-white">Gagal Membuka Dokumen PDF</p>
            <p className="text-[11px] text-zinc-400">{errorMsg}</p>
            <button
              type="button"
              onClick={() => setReloadSeed((s) => s + 1)}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Muat Ulang
            </button>
          </div>
        )}

        {status === 'ready' && (
          <div className="relative inline-block">
            <canvas
              ref={canvasRef}
              className="block rounded shadow-xl bg-white pointer-events-none"
            />
            {isRenderingPage && (
              <div className="absolute inset-0 bg-zinc-950/40 flex items-center justify-center rounded">
                <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Page Navigator & Read Progress */}
      {status === 'ready' && numPages > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 text-zinc-200 border border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Hal Prev
            </button>
            <span className="text-[11px] font-mono text-zinc-300 px-2">
              Hal <strong>{pageNumber}</strong> / {numPages}
            </span>
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              disabled={pageNumber >= numPages}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-30 text-white text-[11px] font-bold inline-flex items-center gap-1"
            >
              Hal Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {requireReadAllPages && (
            <span
              className={`text-[10px] font-bold inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                hasReadToEnd
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                  : 'bg-amber-950/70 text-amber-300 border-amber-700/50'
              }`}
            >
              {hasReadToEnd ? (
                <>
                  <CheckCircle2 className="w-3 h-3" /> Seluruh halaman terbaca
                </>
              ) : (
                <>Baca sampai Hal {numPages} untuk melanjutkan</>
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
