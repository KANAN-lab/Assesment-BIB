import React, { useState, useEffect } from 'react';
import SearchableSelect, { SelectOption } from './ui/SearchableSelect';
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  X,
  Loader2,
  User,
  MapPin,
  Clock,
  FileText,
  AlertTriangle,
  Award,
  Download,
  ExternalLink,
  ImageIcon,
  Sparkles,
  GitFork,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { IncidentReport, WorkerProfile } from '../types/assessment';
import { NotificationEngine } from '../domain/NotificationEngine';
import { SystemConfigService } from '../domain/SystemConfigService';
import { IncidentManager } from '../domain/IncidentManager';
import { IncidentEntity } from '../domain/IncidentEntity';
import { updateIncidentCapaAndStatus } from '../lib/supabaseService';
import { ExecutivePDFReportGenerator } from '../lib/pdfReportService';
import { GDRIVE_FOLDER_URL } from '../lib/googleDriveService';
import { generateIncidentCapaCopilot } from '../lib/geminiService';

import { createPortal } from 'react-dom';

interface SupervisorIncidentValidationModalProps {
  incident: IncidentReport;
  workers: WorkerProfile[];
  onClose: () => void;
  onSuccess: () => void;
}

export const SupervisorIncidentValidationModal: React.FC<SupervisorIncidentValidationModalProps> = ({
  incident,
  workers,
  onClose,
  onSuccess,
}) => {
  const [status, setStatus] = useState<IncidentReport['status']>(
    incident.status === 'open' ? 'investigating' : incident.status
  );
  const [rootCause, setRootCause] = useState(incident.rootCause || '');
  const [correctiveAction, setCorrectiveAction] = useState(incident.correctiveAction || '');
  const [assignedPic, setAssignedPic] = useState(incident.assignedPic || 'Supervisor HSEQ');
  const [picWorkerId, setPicWorkerId] = useState<string | undefined>(incident.picWorkerId);
  const [dueDate, setDueDate] = useState(
    incident.dueDate || new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)
  );
  const [afterPhotoUrl, setAfterPhotoUrl] = useState(incident.afterPhotoUrl || '');
  const [capaStatus, setCapaStatus] = useState<IncidentReport['capaStatus']>(
    incident.capaStatus || (incident.status === 'resolved' || incident.status === 'closed' ? 'verified_closed' : 'pending_action')
  );
  const [resolutionNote, setResolutionNote] = useState(incident.resolutionNote || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 5-Why & Fishbone Advanced Root Cause State
  const [use5Why, setUse5Why] = useState(false);
  const [fishboneCategory, setFishboneCategory] = useState<'man' | 'machine' | 'method' | 'material' | 'environment'>('man');
  const [why1, setWhy1] = useState('');
  const [why2, setWhy2] = useState('');
  const [why3, setWhy3] = useState('');
  const [why4, setWhy4] = useState('');
  const [why5, setWhy5] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);

  const handleRunAiCopilot = async () => {
    setAiLoading(true);
    setAiFeedback(null);
    try {
      const copilot = await generateIncidentCapaCopilot({
        type: incident.incidentType,
        description: incident.description,
        location: incident.location,
        severity: incident.severity,
      });

      setUse5Why(true);
      setFishboneCategory(copilot.fishboneCategory);
      setWhy1(copilot.why1);
      setWhy2(copilot.why2);
      setWhy3(copilot.why3);
      setWhy4(copilot.why4);
      setWhy5(copilot.why5);
      setRootCause(copilot.rootCause);
      setCorrectiveAction(copilot.correctiveAction);
      if (copilot.recommendedPic && !assignedPic) {
        setAssignedPic(copilot.recommendedPic);
      }
      setAiFeedback('✨ Rekomendasi 5-Why & CAPA berhasil disematkan oleh Gappy AI.');
    } catch (err: any) {
      setAiFeedback('Gagal memproses AI Copilot, silakan isi manual.');
    } finally {
      setAiLoading(false);
    }
  };

  const generate5WhySummary = () => {
    const categoryLabels: Record<string, string> = {
      man: 'Man (Manusia / Perilaku / Kompetensi)',
      machine: 'Machine (Armada / Alat / Malfungsi)',
      method: 'Method (SOP / Prosedur / Standar Kerja)',
      material: 'Material (Kualitas Palet / Muatan / Beban)',
      environment: 'Environment (Lantai / Penerangan / Cuaca)',
    };
    const parts: string[] = [];
    parts.push(`[Kategori 4M+1E: ${categoryLabels[fishboneCategory]}]`);
    if (why1.trim()) parts.push(`1. Why: ${why1.trim()}`);
    if (why2.trim()) parts.push(`2. Why: ${why2.trim()}`);
    if (why3.trim()) parts.push(`3. Why: ${why3.trim()}`);
    if (why4.trim()) parts.push(`4. Why: ${why4.trim()}`);
    if (why5.trim()) parts.push(`5. Akar Masalah Hakiki: ${why5.trim()}`);
    return parts.join('\n');
  };

  const handleAfterPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.8);
        setAfterPhotoUrl(compressedBase64);
        if (capaStatus === 'pending_action') {
          setCapaStatus('action_taken');
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const picSelectOptions: SelectOption[] = [
    { value: 'Supervisor HSEQ', label: 'Supervisor HSEQ', sublabel: 'Koordinator Keselamatan' },
    { value: 'Tim SHE / K3 Lapangan', label: 'Tim SHE / K3 Lapangan', sublabel: 'Patroli K3 & Gemba' },
    { value: 'Teknisi / Workshop MHE', label: 'Teknisi / Workshop MHE', sublabel: 'Perbaikan Armada/Fasilitas' },
    ...workers.map((w) => ({
      value: `worker:${w.id}`,
      label: w.name,
      sublabel: `${w.employeeId} · ${w.role} · ${w.division}`,
    })),
  ];

  const reporterWorker = workers.find((w) => w.id === incident.workerId || w.employeeId === incident.workerId);

  const handleValidateAndSave = async (approved: boolean) => {
    setLoading(true);
    setError(null);

    let finalRootCause = rootCause.trim();
    if (use5Why && (why1.trim() || why5.trim())) {
      const summary = generate5WhySummary();
      finalRootCause = finalRootCause ? `${finalRootCause}\n\n${summary}` : summary;
    }

    if (approved && (status === 'resolved' || status === 'closed')) {
      if (!finalRootCause.trim()) {
        setError('Akar masalah (Root Cause) wajib diisi sebelum insiden diselesaikan atau ditutup.');
        setLoading(false);
        return;
      }
      if (!correctiveAction.trim()) {
        setError('Rencana tindakan korektif & preventif (CAPA) wajib diisi sebelum insiden diselesaikan atau ditutup.');
        setLoading(false);
        return;
      }
    }

    try {
      await IncidentManager.validateAndApplyCapa({
        incidentId: incident.id,
        workerId: incident.workerId,
        location: incident.location,
        incidentType: incident.incidentType,
        approved,
        rootCause: finalRootCause,
        correctiveAction,
        assignedPic,
        dueDate,
        afterPhotoUrl: afterPhotoUrl.trim() || undefined,
        capaStatus: approved ? (status === 'resolved' || status === 'closed' ? 'verified_closed' : capaStatus) : 'verified_closed',
        picWorkerId,
        resolutionNote,
        validatorName: 'Supervisor HSEQ',
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan validasi insiden.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const cfg = SystemConfigService.getConfig();
  const rewardPointsDisplay = (incident.incidentType === 'near_miss' || (incident as any).type === 'near_miss')
    ? cfg.nearMissRewardPoints
    : cfg.incidentValidRewardPoints;

  const displayPhotoUrl =
    incident.photoUrl || 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
    >
      <div
        className="relative w-full max-w-5xl max-h-[82vh] sm:max-h-[85vh] m-auto bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden border-orange-500/30"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/80 relative z-10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-orange-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-white">Validasi Insiden K3 & Form Action Plan (CAPA)</h3>
                <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 uppercase">
                  STATUS: {incident.status}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Pengawasan & Verifikasi Poin Reward (+{rewardPointsDisplay} PTS) Pelapor
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-white p-2 rounded-xl hover:bg-zinc-800 transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Column Responsive Body Grid */}
        <div className="p-6 overflow-y-auto flex-1 min-h-0 custom-scrollbar grid grid-cols-1 lg:grid-cols-12 gap-6 bg-zinc-950/40">
          
          {/* LEFT COLUMN: Incident Details & Photo Evidence (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* Reporter Card */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
                <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">Identitas Pelapor</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  {reporterWorker?.division || 'WRM/WFG'}
                </span>
              </div>

              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <User className="w-4 h-4 text-emerald-400" />
                  {incident.workerName || reporterWorker?.name || incident.workerId}
                </h4>
                {reporterWorker && (
                  <p className="text-[11px] font-mono text-zinc-400">
                    NIP: {reporterWorker.employeeId} · Role: {reporterWorker.role}
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-zinc-800/60 text-xs text-zinc-400 space-y-1.5">
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Lokasi: <strong className="text-white">{incident.location}</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Waktu: <strong className="text-white">{new Date(incident.occurredAt).toLocaleString('id-ID')}</strong></span>
                </div>
              </div>
            </div>

            {/* Incident Description */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2">
              <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider block">Kronologi Kejadian</span>
              <p className="text-xs text-zinc-300 leading-relaxed bg-zinc-900/80 p-3 rounded-xl border border-zinc-800/80 font-normal">
                "{incident.description}"
              </p>
            </div>

            {/* Photo Evidence Box */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-orange-400" /> Bukti Foto Terlampir
                </span>
                <a
                  href={GDRIVE_FOLDER_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 transition"
                >
                  <ExternalLink className="w-3 h-3" /> GDrive Folder
                </a>
              </div>

              <div className="relative rounded-xl overflow-hidden border border-zinc-800 bg-black max-h-56 flex items-center justify-center group">
                <img loading="lazy" decoding="async"
                  src={displayPhotoUrl}
                  alt="Bukti Foto Insiden K3"
                  className="w-full max-h-56 object-cover transition-transform duration-300 group-hover:scale-105"
                  onError={(e) => {
                    e.currentTarget.src =
                      'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop&q=80';
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent flex items-end justify-between p-2 text-[10px] text-white font-bold">
                  <span>Bukti Lapangan HD</span>
                  <span className="text-emerald-400 font-mono">Tersimpan Permanen</span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Validation Form & CAPA (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            {error && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {/* Reward Points Banner */}
            <div className="bg-amber-500/10 border border-amber-500/30 p-3.5 rounded-xl flex items-start gap-3 text-xs">
              <Award className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-amber-300 font-bold text-xs mb-0.5">
                  Aturan Poin Reward Laporan Valid (+{rewardPointsDisplay} PTS):
                </strong>
                <p className="text-amber-200/90 text-[11px] leading-relaxed">
                  Insiden yang diverifikasi <strong className="text-emerald-400">VALID / DISETUJUI</strong> akan mentransfer <strong className="text-emerald-400">+{rewardPointsDisplay} PTS Reward</strong> langsung ke akun poin worker pelapor.
                </p>
              </div>
            </div>

            {/* Form Fields */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1">Status Penanganan Insiden</label>
                <SearchableSelect
                  value={status}
                  onChange={(v) => setStatus(v as IncidentReport['status'])}
                  placeholder="Pilih Status Penanganan"
                  searchPlaceholder="Cari status penanganan..."
                  options={[
                    { value: 'investigating', label: 'INVESTIGATING', sublabel: 'Sedang Diinvestigasi Tim K3' },
                    { value: 'resolved', label: 'RESOLVED', sublabel: 'Tindakan Korektif Selesai' },
                    { value: 'closed', label: 'CLOSED', sublabel: 'Insiden Resmi Ditutup' },
                  ]}
                />
              </div>

              {/* Gappy AI Copilot Action Box */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-950 border border-emerald-500/30">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-emerald-300">Gappy AI Copilot (K3 & CAPA)</h4>
                    <p className="text-[10px] text-zinc-400">Analisis otomatis 5-Why, Fishbone & rekomendasi tindakan pencegahan.</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleRunAiCopilot}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 transition shadow-sm shrink-0 cursor-pointer"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Menganalisis...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate Rekomendasi</span>
                    </>
                  )}
                </button>
              </div>

              {aiFeedback && (
                <div className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{aiFeedback}</span>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-zinc-300">
                    Akar Masalah (Root Cause Analysis)
                  </label>
                  <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setUse5Why(false)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                        !use5Why ? 'bg-zinc-700 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Format Bebas
                    </button>
                    <button
                      type="button"
                      onClick={() => setUse5Why(true)}
                      className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold transition ${
                        use5Why ? 'bg-emerald-600 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <GitFork className="w-3 h-3" />
                      <span>5-Why & Fishbone</span>
                    </button>
                  </div>
                </div>

                {use5Why ? (
                  <div className="bg-zinc-900/90 border border-emerald-500/30 p-3 rounded-xl space-y-3">
                    {/* Fishbone 4M+1E Category Selector */}
                    <div>
                      <span className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider block mb-1.5 flex items-center gap-1">
                        <GitFork className="w-3 h-3" /> Faktor Utama Fishbone (4M + 1E):
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                        {[
                          { id: 'man', label: 'Man', sub: 'Manusia/Skill' },
                          { id: 'machine', label: 'Machine', sub: 'Alat/MHE' },
                          { id: 'method', label: 'Method', sub: 'SOP/Prosedur' },
                          { id: 'material', label: 'Material', sub: 'Muatan/Palet' },
                          { id: 'environment', label: 'Environment', sub: 'Lantai/Area' },
                        ].map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setFishboneCategory(cat.id as any)}
                            className={`p-1.5 rounded-lg border text-left transition ${
                              fishboneCategory === cat.id
                                ? 'bg-emerald-500/20 border-emerald-500 text-white'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                            }`}
                          >
                            <div className="text-[10px] font-bold">{cat.label}</div>
                            <div className="text-[8px] text-zinc-500 truncate">{cat.sub}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 5-Why Progressive Inputs */}
                    <div className="space-y-2">
                      <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider block">
                        Runtutan Kausalitas 5-Why (Metode Kenichi Ohno):
                      </span>
                      {[
                        { num: 1, val: why1, setVal: setWhy1, label: 'Why 1: Mengapa insiden langsung terjadi?' },
                        { num: 2, val: why2, setVal: setWhy2, label: 'Why 2: Mengapa kondisi tersebut bisa muncul?' },
                        { num: 3, val: why3, setVal: setWhy3, label: 'Why 3: Mengapa tidak terdeteksi saat pre-shift?' },
                        { num: 4, val: why4, setVal: setWhy4, label: 'Why 4: Mengapa sistem kontrol belum mencegahnya?' },
                        { num: 5, val: why5, setVal: setWhy5, label: 'Why 5: Apa akar masalah hakiki (Root Cause)?' },
                      ].map((w, idx) => (
                        <div key={w.num} className="flex items-start gap-2">
                          <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                            {w.num}
                          </span>
                          <input
                            type="text"
                            value={w.val}
                            onChange={(e) => w.setVal(e.target.value)}
                            placeholder={w.label}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const summary = generate5WhySummary();
                        setRootCause(summary);
                      }}
                      className="text-[10px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 underline pt-1"
                    >
                      <Sparkles className="w-3 h-3" /> Salin Struktur 5-Why ke Catatan Teks
                    </button>
                  </div>
                ) : null}

                <textarea
                  rows={2}
                  value={rootCause}
                  onChange={(e) => setRootCause(e.target.value)}
                  placeholder="Jelaskan analisis penyebab utama timbulnya insiden keselamatan ini (atau gunakan mode 5-Why di atas)..."
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1">
                  Rencana Tindakan Korektif & Pencegahan (CAPA)
                </label>
                <textarea
                  rows={2}
                  value={correctiveAction}
                  onChange={(e) => setCorrectiveAction(e.target.value)}
                  placeholder="Jelaskan tindakan perbaikan perbaikan konkret yang harus dijalankan..."
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-300 mb-1">PIC Penanggung Jawab</label>
                  <SearchableSelect
                    value={picWorkerId ? `worker:${picWorkerId}` : assignedPic}
                    onChange={(val) => {
                      if (val.startsWith('worker:')) {
                        const wId = val.replace('worker:', '');
                        const w = workers.find((x) => x.id === wId);
                        setPicWorkerId(wId);
                        setAssignedPic(w?.name || 'Pekerja Lapangan');
                      } else {
                        setPicWorkerId(undefined);
                        setAssignedPic(val);
                      }
                    }}
                    placeholder="Pilih PIC Penanggung Jawab..."
                    searchPlaceholder="Cari personil K3 / teknisi / pekerja..."
                    options={picSelectOptions}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-zinc-300">Target Selesai (Due Date)</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDueDate(new Date(Date.now() + 86400000).toISOString().slice(0, 10))}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700"
                        title="Tenggat 24 Jam untuk Kritis / Darurat"
                      >
                        +24 Jam
                      </button>
                      <button
                        type="button"
                        onClick={() => setDueDate(new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10))}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700"
                        title="Tenggat 3 Hari Standar"
                      >
                        +3 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => setDueDate(new Date(Date.now() + 86400000 * 7).toISOString().slice(0, 10))}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700"
                        title="Tenggat 7 Hari Lanjut"
                      >
                        +7 Hari
                      </button>
                    </div>
                  </div>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Status Pelaksanaan CAPA */}
              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Status Pelaksanaan Tindakan CAPA Fisik
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'pending_action', label: '1. Dalam Proses', desc: 'Belum Ada Tindakan' },
                    { id: 'action_taken', label: '2. Tindakan Selesai', desc: 'Fisik Sudah Diperbaiki' },
                    { id: 'verified_closed', label: '3. Terverifikasi Tuntas', desc: 'Selesai & Diverifikasi' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCapaStatus(item.id as any)}
                      className={`p-2 rounded-xl border text-left transition ${
                        capaStatus === item.id
                          ? 'bg-emerald-500/15 border-emerald-500 text-white shadow-sm'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-[11px] font-bold">{item.label}</div>
                      <div className="text-[9px] text-zinc-500">{item.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Bukti Foto Penyelesaian (After Photo) */}
              <div className="p-3 bg-zinc-900/80 rounded-xl border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                    Bukti Foto Sesudah Perbaikan (After Photo)
                  </span>
                  {afterPhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setAfterPhotoUrl('')}
                      className="text-[10px] text-rose-400 hover:underline"
                    >
                      Hapus Foto
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <label className="cursor-pointer px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-bold text-zinc-200 flex items-center gap-1.5 transition shrink-0">
                    <Download className="w-3.5 h-3.5 rotate-180 text-emerald-400" />
                    <span>Unggah Bukti Selesai</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAfterPhotoUpload}
                    />
                  </label>

                  {afterPhotoUrl ? (
                    <div className="flex items-center gap-2">
                      <div className="w-12 h-12 rounded-lg overflow-hidden border border-emerald-500/40 bg-black shrink-0">
                        <img loading="lazy" decoding="async"
                          src={afterPhotoUrl}
                          alt="After Foto CAPA"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span className="text-[11px] text-emerald-400 font-semibold">
                        ✓ Foto perbaikan terlampir (HD terkompresi)
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-zinc-500 italic">
                      Opsional: Lampirkan foto kondisi area setelah diperbaiki.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Actions Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-zinc-800 bg-zinc-950 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ExecutivePDFReportGenerator.exportIncidentReportPDF(incident, reporterWorker)}
              className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs rounded-xl transition flex items-center gap-1.5 border border-zinc-700 shadow-sm"
              title="Cetak Formulir Berita Acara Pemeriksaan (BAP) Resmi K3"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              Cetak BAP Resmi K3 (PDF)
            </button>

            <a
              href={GDRIVE_FOLDER_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 bg-cyan-950/40 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-500/30 text-xs font-bold rounded-xl transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Google Drive
            </a>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleValidateAndSave(false)}
              className="px-4 py-2 bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-500/30 font-bold text-xs rounded-xl transition flex items-center gap-1.5 disabled:opacity-50"
            >
              <XCircle className="w-4 h-4 text-rose-400" />
              Tolak / Tidak Valid
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => handleValidateAndSave(true)}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg shadow-emerald-950 disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Setujui & Validasi (+{rewardPointsDisplay} PTS)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
