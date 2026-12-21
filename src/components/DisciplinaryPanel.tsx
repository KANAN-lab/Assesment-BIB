import React, { useState, useEffect, useMemo } from 'react';
import SearchableSelect, { SelectOption } from './ui/SearchableSelect';
import { createPortal } from 'react-dom';
import {
  ShieldAlert,
  AlertTriangle,
  FileText,
  UserX,
  BookOpen,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Filter,
  Download,
  Trash2,
  Printer,
  ChevronRight,
  Sparkles,
  HelpCircle,
  Award,
  Calendar,
  Building2,
  UserCheck,
  RotateCcw,
  Eye,
  CheckCircle,
  Camera,
  Upload,
  Loader2,
  X
} from 'lucide-react';
import { uploadFileToGoogleDrive } from '../lib/googleDriveService';
import { WorkerProfile } from '../types/assessment';
import {
  DisciplinaryActionEntity,
  ViolationLevel,
  ViolationCategory,
  SanctionStatus,
} from '../types/disciplinary';
import {
  DisciplinaryService,
  DisciplinaryActionRecord,
  VIOLATION_META,
  CATEGORY_META,
} from '../lib/disciplinaryService';
import {
  TrainingAssignmentService,
  TrainingAssignmentRecord,
} from '../domain/TrainingAssignmentService';
import { IdempotencyEngine } from '../domain/IdempotencyEngine';
import { fetchAllSopModules } from '../lib/sopService';
import { SopModule } from '../types/sop';
import { SwalService } from '../domain/SwalService';
import { PaginationBar } from './ui/PaginationBar';

interface DisciplinaryPanelProps {
  workers: WorkerProfile[];
  currentUserName?: string;
  isSupervisor?: boolean;
}

export const DisciplinaryPanel: React.FC<DisciplinaryPanelProps> = ({
  workers = [],
  currentUserName = 'Petugas K3 & Pengawas',
  isSupervisor = false,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'list' | 'create' | 'matrix'>('list');
  const [actions, setActions] = useState<DisciplinaryActionEntity[]>([]);
  const [trainingAssignments, setTrainingAssignments] = useState<TrainingAssignmentRecord[]>([]);
  const [sopModules, setSopModules] = useState<SopModule[]>([]);
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(10);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [divisionFilter, setDivisionFilter] = useState('all');

  useEffect(() => {
    setListPage(1);
  }, [search, levelFilter, categoryFilter, statusFilter, divisionFilter]);

  // Form State
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [violationLevel, setViolationLevel] = useState<ViolationLevel | ''>('');
  const [violationCategory, setViolationCategory] = useState<ViolationCategory | ''>('');
  const [incidentDate, setIncidentDate] = useState(new Date().toISOString().slice(0, 10));
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [pointDeduction, setPointDeduction] = useState(25);
  const [mandatoryRetrainingSopId, setMandatoryRetrainingSopId] = useState('');
  const [actionPlan, setActionPlan] = useState('');
  const [evidencePhotoUrl, setEvidencePhotoUrl] = useState('');
  const [evidencePhotoFile, setEvidencePhotoFile] = useState<File | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [issuerName, setIssuerName] = useState(currentUserName);

  // Modal / Verification State
  const [verifyingAction, setVerifyingAction] = useState<DisciplinaryActionEntity | null>(null);
  const [verificationNotes, setVerificationNotes] = useState('');

  // Load Data
  const reloadData = () => {
    setActions(DisciplinaryService.getAllActions());
    setTrainingAssignments(TrainingAssignmentService.getAssignments());
  };

  useEffect(() => {
    reloadData();
    DisciplinaryService.fetchActionsFromSupabase().then(setActions).catch(() => {});
    TrainingAssignmentService.fetchFromSupabase().then(setTrainingAssignments).catch(() => {});
    fetchAllSopModules().then(setSopModules).catch(() => {});

    const handler = () => reloadData();
    window.addEventListener('gappy_disciplinary_updated', handler);
    window.addEventListener('bib_training_assignments_updated', handler);
    return () => {
      window.removeEventListener('gappy_disciplinary_updated', handler);
      window.removeEventListener('bib_training_assignments_updated', handler);
    };
  }, []);

  const getLinkedTrainingAssignment = (
    action: DisciplinaryActionEntity
  ): TrainingAssignmentRecord | undefined => {
    if (!action.mandatoryRetrainingSopId) return undefined;
    const byRef = trainingAssignments.find(
      (t) => t.sourceRefId === action.id && t.status !== 'cancelled'
    );
    if (byRef) return byRef;

    const titleUpper = (action.mandatoryRetrainingSopTitle || '').toUpperCase();
    return trainingAssignments.find(
      (t) =>
        t.workerId === action.workerId &&
        t.status !== 'cancelled' &&
        (t.moduleId === action.mandatoryRetrainingSopId ||
          (t.moduleCode && titleUpper.includes(`[${t.moduleCode.toUpperCase()}]`)))
    );
  };

  // Sync point deduction when violation level changes
  const handleLevelChange = (lvl: ViolationLevel) => {
    setViolationLevel(lvl);
    if (lvl) {
      setPointDeduction(DisciplinaryService.getDefaultPointDeduction(lvl));
    }
  };

  // KPI Stats
  const stats = useMemo(() => DisciplinaryService.getStats(), [actions]);

  // Unique Divisions
  const divisions = useMemo(() => {
    const set = new Set<string>();
    workers.forEach((w) => {
      if (w.division && w.division.toUpperCase() !== 'SYSTEM') set.add(w.division);
    });
    return Array.from(set);
  }, [workers]);

  // Filtered Actions
  const filteredActions = useMemo(() => {
    return actions.filter((a) => {
      if (levelFilter !== 'all' && a.violationLevel !== levelFilter) return false;
      if (categoryFilter !== 'all' && a.violationCategory !== categoryFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (divisionFilter !== 'all' && a.division !== divisionFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          a.workerName.toLowerCase().includes(q) ||
          a.employeeId.toLowerCase().includes(q) ||
          a.documentRefNumber.toLowerCase().includes(q) ||
          a.location.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [actions, levelFilter, categoryFilter, statusFilter, divisionFilter, search]);

  // Submit New Action
  const handleSubmitNewAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkerId) {
      SwalService.warning('Pilih Pekerja', 'Pilih pekerja logistik terlebih dahulu!');
      return;
    }
    if (!violationLevel) {
      SwalService.warning('Pilih Tingkat Sanksi', 'Pilih tingkat sanksi / pembinaan terlebih dahulu!');
      return;
    }
    if (!violationCategory) {
      SwalService.warning('Pilih Kategori Pelanggaran', 'Pilih kategori pelanggaran terlebih dahulu!');
      return;
    }
    if (!location.trim() || !description.trim()) {
      SwalService.warning('Data Tidak Lengkap', 'Isi lokasi kejadian dan kronologi pelanggaran secara lengkap!');
      return;
    }

    const worker = workers.find((w) => w.id === selectedWorkerId);
    if (!worker) return;

    const sop = sopModules.find((s) => s.id === mandatoryRetrainingSopId);

    let finalEvidenceUrl = evidencePhotoUrl.trim() || undefined;

    if (evidencePhotoFile) {
      setIsUploadingPhoto(true);
      try {
        const upRes = await uploadFileToGoogleDrive(evidencePhotoFile, {
          workerId: worker.id,
          workerName: worker.name,
          moduleCategory: 'Sanksi_Disiplin',
          customFilename: `SANKSI_${worker.employeeId || worker.id}_${Date.now()}.jpg`,
        });
        if (upRes.directUrl || upRes.webViewLink) {
          finalEvidenceUrl = upRes.directUrl || upRes.webViewLink;
        }
      } catch (err) {
        console.warn('Gagal upload bukti sanksi ke Google Drive:', err);
      } finally {
        setIsUploadingPhoto(false);
      }
    }

    // Generate idempotency key dari konten sanksi
    const idemp = IdempotencyEngine.generateKey(
      worker.id,
      'disciplinary',
      { workerId: worker.id, violationLevel, violationCategory, incidentDate, location, description }
    );
    const guard = IdempotencyEngine.guard(idemp);
    if (!guard.allowed) {
      SwalService.warning('Peringatan Idempotensi', guard.reason || 'Sanksi dengan data ini sudah diterbitkan. Harap tunggu sebelum mengirim ulang.');
      return;
    }

    try {
      DisciplinaryService.issueSanction({
        workerId: worker.id,
        workerName: worker.name,
        employeeId: worker.employeeId,
        division: worker.division,
        role: worker.role,
        violationLevel,
        violationCategory,
        incidentDate,
        location,
        description,
        pointDeduction: Number(pointDeduction) || 0,
        mandatoryRetrainingSopId: sop?.id,
        mandatoryRetrainingSopCode: sop?.code,
        mandatoryRetrainingSopCategory: sop?.category,
        mandatoryRetrainingSopTitle: sop ? `[${sop.code}] ${sop.title}` : undefined,
        issuedBy: issuerName || 'Supervisor HSE',
        actionPlan: actionPlan || undefined,
        evidencePhotoUrl: finalEvidenceUrl,
        idempotencyKey: idemp,
      });
      IdempotencyEngine.release(idemp, true);
    } catch (err) {
      IdempotencyEngine.release(idemp, false);
      throw err;
    }

    // Reset Form
    setSelectedWorkerId('');
    setViolationLevel('');
    setViolationCategory('');
    setLocation('');
    setDescription('');
    setMandatoryRetrainingSopId('');
    setActionPlan('');
    setEvidencePhotoUrl('');
    setEvidencePhotoFile(null);
    setSelectedWorkerId('');
    setActiveSubTab('list');
  };

  // Complete Retraining Action
  const handleVerifyRetraining = () => {
    if (!verifyingAction) return;
    DisciplinaryService.completeRetraining(verifyingAction.id, verificationNotes);
    setVerifyingAction(null);
    setVerificationNotes('');
    reloadData();
  };

  const handleDelete = async (id: string) => {
    const targetAction = actions.find((a) => a.id === id);
    const penaltyInfo = targetAction && targetAction.pointDeduction && targetAction.pointDeduction > 0
      ? ` Penalti sebesar ${targetAction.pointDeduction} PTS akan otomatis dipulihkan kembali ke saldo pekerja.`
      : '';

    const isConfirmed = await SwalService.confirm({
      title: 'Hapus & Batalkan Sanksi?',
      text: `Apakah Anda yakin ingin menghapus arsip sanksi ini? Data sanksi akan dihapus.${penaltyInfo}`,
      confirmButtonText: 'Ya, Hapus & Pulihkan',
      isDestructive: true,
    });
    if (isConfirmed) {
      DisciplinaryService.deleteAction(id);
      reloadData();
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ─── HEADER BANNER ─── */}
      <div className="card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border-rose-500/20 bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-950">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center shrink-0 shadow-inner">
            <ShieldAlert className="w-6 h-6 text-rose-400" />
          </div>
          <div>
            <h2 className="text-base font-black text-white flex items-center gap-2">
              <span>Konseling & Sanksi K3 (Safety Coaching & Disciplinary Matrix)</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Pusat Penegakan Kepatuhan K3, Penerbitan Surat Peringatan (SP 1/2/3), Konseling Lisan & Remedial Retraining SOP
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => DisciplinaryService.exportActionsCSV(actions)}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title="Unduh Rekap Sanksi Format CSV"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => setActiveSubTab('create')}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg shadow-rose-950"
          >
            <Plus className="w-4 h-4" />
            <span>Terbitkan Sanksi Baru</span>
          </button>
        </div>
      </div>

      {/* ─── KPI METRIC STATS CARDS ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="card p-3.5 bg-zinc-900/60 border-zinc-800">
          <div className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Total Tindakan</div>
          <div className="text-xl font-black text-white mt-1">{stats.totalActions}</div>
          <div className="text-[10px] text-zinc-400 mt-0.5">Seluruh Arsip</div>
        </div>

        <div className="card p-3.5 bg-zinc-900/60 border-amber-500/20">
          <div className="text-[10px] text-amber-400/80 font-bold uppercase tracking-wider">Sanksi Aktif</div>
          <div className="text-xl font-black text-amber-400 mt-1">{stats.activeSanctions}</div>
          <div className="text-[10px] text-zinc-500 mt-0.5">Dalam Pemantauan</div>
        </div>

        <div className="card p-3.5 bg-zinc-900/60 border-indigo-500/20">
          <div className="text-[10px] text-indigo-400/80 font-bold uppercase tracking-wider">Konseling Lisan</div>
          <div className="text-xl font-black text-indigo-400 mt-1">{stats.verbalCoachings}</div>
          <div className="text-[10px] text-zinc-500 mt-0.5">Pembinaan 1-on-1</div>
        </div>

        <div className="card p-3.5 bg-zinc-900/60 border-rose-500/20">
          <div className="text-[10px] text-rose-400/80 font-bold uppercase tracking-wider">Surat Peringatan</div>
          <div className="text-xl font-black text-rose-400 mt-1">{stats.warningLetters}</div>
          <div className="text-[10px] text-zinc-500 mt-0.5">SP 1 / SP 2 / SP 3</div>
        </div>

        <div className="card p-3.5 bg-zinc-900/60 border-cyan-500/20">
          <div className="text-[10px] text-cyan-400/80 font-bold uppercase tracking-wider">Wajib Retraining</div>
          <div className="text-xl font-black text-cyan-400 mt-1">{stats.pendingRetrainings}</div>
          <div className="text-[10px] text-zinc-500 mt-0.5">Modul SOP Belum Selesai</div>
        </div>

        <div className="card p-3.5 bg-zinc-900/60 border-red-500/20">
          <div className="text-[10px] text-red-400/80 font-bold uppercase tracking-wider">Poin Terpotong</div>
          <div className="text-xl font-black text-red-400 mt-1">-{stats.totalPointsDeducted}</div>
          <div className="text-[10px] text-zinc-500 mt-0.5">Akumulasi Penalti</div>
        </div>
      </div>

      {/* ─── SUB-TABS NAVIGATION ─── */}
      <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-3">
        <button
          onClick={() => setActiveSubTab('list')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
            activeSubTab === 'list'
              ? 'bg-rose-600 text-white shadow-lg shadow-rose-950'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Rekap Sanksi & Pembinaan ({actions.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('create')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
            activeSubTab === 'create'
              ? 'bg-rose-600 text-white shadow-lg shadow-rose-950'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <Plus className="w-4 h-4" />
          <span>Terbitkan Sanksi Baru</span>
        </button>

        <button
          onClick={() => setActiveSubTab('matrix')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
            activeSubTab === 'matrix'
              ? 'bg-rose-600 text-white shadow-lg shadow-rose-950'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          <span>Matriks Disiplin K3 & Aturan Sanksi</span>
        </button>
      </div>

      {/* ─── SUB-TAB 1: REKAP SANKSI & PEMBINAAN ─── */}
      {activeSubTab === 'list' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-zinc-900/60">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama pekerja, NIP, nomor SK, lokasi, atau deskripsi..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Filter Tingkat */}
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
              >
                <option value="all">Semua Tingkat Sanksi</option>
                <option value="coaching_verbal">Pembinaan Lisan</option>
                <option value="written_warning_1">Surat Peringatan 1 (SP1)</option>
                <option value="written_warning_2">Surat Peringatan 2 (SP2)</option>
                <option value="written_warning_3">Surat Peringatan 3 (SP3)</option>
                <option value="suspension">Skorsing</option>
                <option value="remedial_evaluation">Remedial Evaluasi</option>
              </select>

              {/* Filter Kategori */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
              >
                <option value="all">Semua Kategori</option>
                <option value="ppe_violation">Pelanggaran APD</option>
                <option value="mhe_reckless">MHE / Forklift Ceroboh</option>
                <option value="sop_breach">Penyimpangan SOP</option>
                <option value="unauthorized_area">Area Terlarang</option>
                <option value="hazard_negligence">Pembiaran Bahaya</option>
                <option value="cellphone_in_staging">Penggunaan HP</option>
                <option value="late_absent">Mangkir Briefing</option>
              </select>

              {/* Filter Status */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="in_retraining">Wajib Retraining</option>
                <option value="resolved">Selesai / Tuntas</option>
                <option value="appealed">Banding</option>
              </select>
            </div>
          </div>

          {/* Table List */}
          {filteredActions.length === 0 ? (
            <div className="card p-12 text-center text-zinc-500 space-y-2">
              <ShieldAlert className="w-10 h-10 mx-auto text-zinc-700" />
              <div className="text-sm font-bold text-zinc-400">Belum Ada Catatan Sanksi & Pembinaan K3</div>
              <p className="text-xs text-zinc-600">Semua personel saat ini mematuhi standar keselamatan kerja.</p>
            </div>
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 border-b border-zinc-800 font-bold uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="p-3.5">No SK & Waktu</th>
                      <th className="p-3.5">Pekerja & Divisi</th>
                      <th className="p-3.5">Tingkat & Kategori Pelanggaran</th>
                      <th className="p-3.5">Lokasi & Kronologi</th>
                      <th className="p-3.5">Penalti Poin</th>
                      <th className="p-3.5">Mandatory Retraining</th>
                      <th className="p-3.5">Status</th>
                      <th className="p-3.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {(() => {
                      const safePage = Math.min(listPage, Math.max(1, Math.ceil(filteredActions.length / listPageSize)));
                      return filteredActions.slice((safePage - 1) * listPageSize, safePage * listPageSize);
                    })().map((action) => {
                      const meta = VIOLATION_META[action.violationLevel];
                      const cat = CATEGORY_META[action.violationCategory];
                      return (
                        <tr key={action.id} className="hover:bg-zinc-900/40 transition">
                          <td className="p-3.5 align-top">
                            <div className="font-mono font-bold text-white text-xs">{action.documentRefNumber}</div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">{action.incidentDate}</div>
                            <div className="text-[10px] text-zinc-600">Oleh: {action.issuedBy}</div>
                          </td>

                          <td className="p-3.5 align-top">
                            <div className="font-bold text-white">{action.workerName}</div>
                            <div className="text-[11px] text-zinc-400 font-mono">{action.employeeId}</div>
                            <div className="text-[10px] text-zinc-500">
                              {action.division} · {action.role}
                            </div>
                          </td>

                          <td className="p-3.5 align-top space-y-1">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badgeCls}`}>
                              {meta.label}
                            </span>
                            <div className="text-xs text-zinc-300 flex items-center gap-1">
                              <span>{cat?.icon}</span>
                              <span>{cat?.label || action.violationCategory}</span>
                            </div>
                          </td>

                          <td className="p-3.5 align-top max-w-xs">
                            <div className="font-semibold text-zinc-300 text-xs">📍 {action.location}</div>
                            <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">{action.description}</p>
                            {action.actionPlan && (
                              <div className="text-[10px] text-indigo-400 mt-1">
                                Komitmen: {action.actionPlan.slice(0, 45)}...
                              </div>
                            )}
                          </td>

                          <td className="p-3.5 align-top">
                            <span className="font-black text-rose-400 font-mono text-xs">
                              -{action.pointDeduction} PTS
                            </span>
                          </td>

                          <td className="p-3.5 align-top">
                            {action.mandatoryRetrainingSopTitle ? (
                              (() => {
                                const linkedAssign = getLinkedTrainingAssignment(action);
                                const actionRec = action as DisciplinaryActionRecord;
                                const lmsPassed = Boolean(
                                  linkedAssign?.isCompleted || actionRec.lmsRetrainingPassedAt
                                );
                                const lmsScore =
                                  linkedAssign?.postTestScore ?? actionRec.lmsPostTestScore;
                                const needsCoaching = linkedAssign?.status === 'needs_coaching';

                                return (
                                  <div className="space-y-1">
                                    <div className="text-xs font-semibold text-cyan-300 line-clamp-1">
                                      {action.mandatoryRetrainingSopTitle}
                                    </div>
                                    {action.isRetrainingCompleted ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-500/20">
                                        <CheckCircle className="w-3 h-3" /> Selesai
                                      </span>
                                    ) : (
                                      <div className="flex flex-col items-start gap-1">
                                        {lmsPassed && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/40">
                                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                                            <span>
                                              {lmsScore !== undefined
                                                ? `LMS Lulus (Post-Test ${lmsScore}%) — Siap Verifikasi SPV`
                                                : 'LMS Lulus — Siap Verifikasi SPV'}
                                            </span>
                                          </span>
                                        )}
                                        {!lmsPassed && needsCoaching && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-300 bg-rose-950/60 px-2 py-0.5 rounded border border-rose-500/40">
                                            <AlertTriangle className="w-3 h-3 shrink-0" />
                                            <span>
                                              Perlu Coaching SPV ({linkedAssign?.postTestAttempts || 3}× gagal)
                                            </span>
                                          </span>
                                        )}
                                        <button
                                          onClick={() => setVerifyingAction(action)}
                                          className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 bg-amber-950/40 hover:bg-amber-900/60 px-2 py-0.5 rounded border border-amber-500/30 transition"
                                        >
                                          <Clock className="w-3 h-3" /> Verifikasi Lulus
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()
                            ) : (
                              <span className="text-zinc-600 text-[11px]">-</span>
                            )}
                          </td>

                          <td className="p-3.5 align-top">
                            {action.status === 'resolved' ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                Selesai
                              </span>
                            ) : action.status === 'in_retraining' ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                                Retraining
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                                Aktif
                              </span>
                            )}
                          </td>

                          <td className="p-3.5 align-top text-right space-x-1.5 whitespace-nowrap">
                            <button
                              onClick={() => DisciplinaryService.generateWarningLetterPDF(action)}
                              className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition inline-flex items-center"
                              title="Cetak Surat Peringatan / Berita Acara PDF"
                            >
                              <Printer className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                            <button
                              onClick={() => handleDelete(action.id)}
                              className="p-1.5 bg-zinc-800 hover:bg-rose-900/40 text-zinc-400 hover:text-rose-400 rounded-lg transition inline-flex items-center"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                currentPage={listPage}
                totalItems={filteredActions.length}
                pageSize={listPageSize}
                onPageChange={setListPage}
                onPageSizeChange={setListPageSize}
                itemLabel="catatan sanksi"
              />
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 2: FORM TERBITKAN SANKSI BARU ─── */}
      {activeSubTab === 'create' && (
        <form onSubmit={handleSubmitNewAction} className="card p-6 space-y-5 bg-zinc-950 border-rose-500/30 shadow-xl max-w-4xl mx-auto">
          <div className="border-b border-zinc-800 pb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              <h3 className="font-bold text-white text-sm">Form Penerbitan Konseling & Sanksi K3</h3>
            </div>
            <span className="text-[11px] text-zinc-500">Nomor SK akan digenerate otomatis</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Pilih Pekerja */}
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Pilih Personel Logistik yang Melakukan Pelanggaran <span className="text-rose-400">*</span>
              </label>
              <SearchableSelect
                id="disciplinary-worker-select"
                value={selectedWorkerId}
                onChange={setSelectedWorkerId}
                placeholder="-- Pilih Pekerja Logistik --"
                searchPlaceholder="Cari nama, NIP, atau divisi..."
                options={workers
                  .filter((w) => w.division.toUpperCase() !== 'SYSTEM')
                  .map((w): SelectOption => ({
                    value: w.id,
                    label: `${w.name} (${w.employeeId})`,
                    sublabel: `${w.division} / ${w.role}`,
                  }))}
              />
            </div>

            {/* 2. Tingkat Sanksi */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Tingkat Sanksi / Tindakan Disiplin <span className="text-rose-400">*</span>
              </label>
              <SearchableSelect
                id="disciplinary-level-select"
                value={violationLevel}
                onChange={(v) => handleLevelChange(v as ViolationLevel)}
                placeholder="-- Pilih Tingkat Sanksi / Pembinaan --"
                searchPlaceholder="Cari tingkat sanksi..."
                options={[
                  { value: 'coaching_verbal', label: 'Level 1: Pembinaan Lisan', sublabel: 'Konseling 1-on-1' },
                  { value: 'written_warning_1', label: 'Level 2: Surat Peringatan Pertama (SP 1)' },
                  { value: 'written_warning_2', label: 'Level 3: Surat Peringatan Kedua (SP 2)' },
                  { value: 'written_warning_3', label: 'Level 4: Surat Peringatan Ketiga (SP 3)' },
                  { value: 'suspension', label: 'Level 5: Skorsing Operasional Sementara' },
                  { value: 'remedial_evaluation', label: 'Level Khusus: Remedial & Uji Ulang Kompetensi' },
                ]}
              />
            </div>

            {/* 3. Kategori Pelanggaran */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Kategori Pelanggaran K3 <span className="text-rose-400">*</span>
              </label>
              <SearchableSelect
                id="disciplinary-category-select"
                value={violationCategory}
                onChange={(v) => setViolationCategory(v as ViolationCategory)}
                placeholder="-- Pilih Kategori Pelanggaran K3 --"
                searchPlaceholder="Cari kategori pelanggaran..."
                options={[
                  { value: 'ppe_violation', label: 'Pelanggaran APD Wajib', sublabel: 'Helm / Sepatu / Rompi / Harness' },
                  { value: 'mhe_reckless', label: 'Operasional MHE / Forklift Ceroboh', sublabel: 'Kecepatan tinggi & manuver berbahaya' },
                  { value: 'sop_breach', label: 'Penyimpangan SOP & Bypass Prosedur Keselamatan' },
                  { value: 'unauthorized_area', label: 'Masuk Area Terlarang / Staging Tanpa Izin' },
                  { value: 'hazard_negligence', label: 'Pembiaran Bahaya', sublabel: 'Tumpahan cairan & racking rusak' },
                  { value: 'cellphone_in_staging', label: 'Penggunaan Gadget / HP saat Mengoperasikan Alat' },
                  { value: 'late_absent', label: 'Mangkir Safety Briefing Pre-Shift / Terlambat' },
                  { value: 'other', label: 'Pelanggaran Operasional Lainnya' },
                ]}
              />
            </div>

            {/* 4. Tanggal & Lokasi */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">Tanggal Kejadian</label>
              <input
                type="date"
                value={incidentDate}
                onChange={(e) => setIncidentDate(e.target.value)}
                required
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Lokasi Kejadian di Gudang <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Misal: Loading Dock 3, Aisle B-12, Charging Station..."
                required
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            {/* 5. Penalti Poin & SOP Retraining */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Penalti Pengurangan Poin BIB (Points)
              </label>
              <input
                type="number"
                value={pointDeduction}
                onChange={(e) => setPointDeduction(Number(e.target.value))}
                min="0"
                max="1000"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-rose-400 font-bold font-mono focus:outline-none focus:border-rose-500"
              />
              <span className="text-[10px] text-zinc-500">Nilai rekomendasi berdasarkan tingkat sanksi</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Penugasan Mandatory Retraining Modul SOP (Opsional)
              </label>
              <SearchableSelect
                id="disciplinary-retraining-sop-select"
                value={mandatoryRetrainingSopId}
                onChange={setMandatoryRetrainingSopId}
                placeholder="-- Tidak Ada Penugasan Retraining --"
                searchPlaceholder="Cari modul SOP..."
                options={[
                  { value: '', label: '-- Tidak Ada Penugasan Retraining --' },
                  ...sopModules.map((sop) => ({
                    value: sop.id,
                    label: `[${sop.code}] ${sop.title}`,
                    sublabel: sop.category,
                  })),
                ]}
              />
            </div>

            {/* 6. Deskripsi Kronologi */}
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Deskripsi Kronologi Pelanggaran <span className="text-rose-400">*</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                required
                placeholder="Jelaskan secara detail tindakan tidak aman yang dilakukan pekerja dan dampaknya..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            {/* 7. Action Plan & Bukti */}
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-zinc-300 mb-1">
                Komitmen Tindakan Perbaikan Pekerja (Action Plan)
              </label>
              <input
                type="text"
                value={actionPlan}
                onChange={(e) => setActionPlan(e.target.value)}
                placeholder="Pekerja berjanji mematuhi SOP dan melakukan inspeksi pre-shift secara teliti..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">Nama Petugas Pemeriksa / Pengawas</label>
              <input
                type="text"
                value={issuerName}
                onChange={(e) => setIssuerName(e.target.value)}
                required
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-rose-500"
              />
            </div>

            {/* Bukti Foto Kejadian */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-zinc-300">
                Bukti Foto Kejadian <span className="text-zinc-500">(Opsional)</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center">
                <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-xs font-bold text-rose-300 transition shadow-sm shrink-0">
                  <Camera className="w-4 h-4 text-rose-400" />
                  <span>{evidencePhotoFile ? 'Ganti Foto' : 'Jepret / Unggah Bukti'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setEvidencePhotoFile(file);
                      setEvidencePhotoUrl(URL.createObjectURL(file));
                    }}
                  />
                </label>
                <div className="flex-1 w-full">
                  <input
                    type="text"
                    value={evidencePhotoUrl}
                    onChange={(e) => {
                      setEvidencePhotoUrl(e.target.value);
                      setEvidencePhotoFile(null);
                    }}
                    placeholder="Atau tempel link URL foto: https://..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>
              {evidencePhotoUrl && (
                <div className="flex items-center gap-2.5 p-2 bg-zinc-950/80 border border-zinc-800 rounded-xl">
                  <img loading="lazy" decoding="async"
                    src={evidencePhotoUrl}
                    alt="Preview Bukti"
                    className="w-12 h-12 object-cover rounded-lg border border-zinc-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-zinc-300 truncate">
                      {evidencePhotoFile ? evidencePhotoFile.name : 'Link foto bukti terpasang'}
                    </p>
                    <p className="text-[10px] text-rose-400">
                      {evidencePhotoFile ? '✓ Siap diunggah otomatis ke Google Drive (Sanksi_Disiplin)' : 'Pratinjau Foto Aktif'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEvidencePhotoFile(null);
                      setEvidencePhotoUrl('');
                    }}
                    className="text-zinc-500 hover:text-rose-400 p-1 rounded-lg"
                    title="Hapus foto"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveSubTab('list')}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs rounded-xl transition"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg shadow-rose-950"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Terbitkan Dokumen Sanksi</span>
            </button>
          </div>
        </form>
      )}

      {/* ─── SUB-TAB 3: MATRIKS DISIPLIN K3 & ATURAN ─── */}
      {activeSubTab === 'matrix' && (
        <div className="space-y-4">
          <div className="card p-5 bg-zinc-900/60 border-zinc-800 space-y-2">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-rose-400" />
              Panduan Matriks Eskalasi Disiplin & Sanksi K3 PT. DAYA ANUGRAH MULYA
            </h3>
            <p className="text-xs text-zinc-400">
              Sistem penegakan disiplin bertingkat berlandaskan prinsip pembinaan korektif, perbaikan kompetensi melalui retraining SOP, dan penyesuaian bobot poin penilaian BIB.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(VIOLATION_META).map(([key, val]) => (
              <div key={key} className="card p-4 space-y-3 bg-zinc-950 border-zinc-800">
                <div className="flex items-start justify-between">
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${val.badgeCls}`}>
                    {val.label}
                  </span>
                  <span className="text-xs font-mono font-black text-rose-400">
                    -{DisciplinaryService.getDefaultPointDeduction(key as ViolationLevel)} PTS
                  </span>
                </div>

                <div className="text-xs text-zinc-400 space-y-1.5 pt-1">
                  <div className="flex justify-between border-b border-zinc-800/60 pb-1">
                    <span className="text-zinc-500">Masa Berlaku SK:</span>
                    <span className="font-bold text-white">{val.validityMonths} Bulan</span>
                  </div>
                  <div className="flex justify-between border-b border-zinc-800/60 pb-1">
                    <span className="text-zinc-500">Tindakan Remedial:</span>
                    <span className="font-bold text-cyan-400">Wajib SOP Retraining</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Kewenangan SK:</span>
                    <span className="font-bold text-zinc-300">Supervisor & HSE</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── MODAL: VERIFIKASI SELESAI RETRAINING ─── */}
      {verifyingAction && createPortal(
        <div
          className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
        >
          <div
            className="card p-6 w-full max-w-md bg-zinc-950 border-cyan-500/30 space-y-4 shadow-2xl relative"
          >
            <div className="border-b border-zinc-800 pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-white text-sm">Verifikasi Selesai Retraining SOP</h3>
              </div>
              <button onClick={() => setVerifyingAction(null)} className="text-zinc-500 hover:text-white">✕</button>
            </div>

            <div className="bg-zinc-900/60 p-3 rounded-xl border border-zinc-800 text-xs space-y-1 text-zinc-300">
              <div>Pekerja: <span className="font-bold text-white">{verifyingAction.workerName}</span></div>
              <div>No SK: <span className="font-mono text-indigo-400">{verifyingAction.documentRefNumber}</span></div>
              <div>Modul SOP: <span className="font-semibold text-cyan-400">{verifyingAction.mandatoryRetrainingSopTitle}</span></div>
              {(() => {
                const linked = getLinkedTrainingAssignment(verifyingAction);
                const rec = verifyingAction as DisciplinaryActionRecord;
                const score = linked?.postTestScore ?? rec.lmsPostTestScore;
                if (!linked?.isCompleted && !rec.lmsRetrainingPassedAt) return null;
                return (
                  <div className="pt-1.5 mt-1.5 border-t border-zinc-800 text-[11px] text-emerald-300 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {score !== undefined
                        ? `LMS Lulus (Post-Test ${score}%) — Siap Verifikasi SPV`
                        : 'LMS Lulus — Siap Verifikasi SPV'}
                    </span>
                  </div>
                );
              })()}
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">Catatan Hasil Evaluasi / Konseling</label>
              <textarea
                value={verificationNotes}
                onChange={(e) => setVerificationNotes(e.target.value)}
                rows={3}
                placeholder="Pekerja telah mempelajari ulang materi SOP, lulus kuis checkpoints dan berkomitmen tidak mengulangi..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                onClick={() => setVerifyingAction(null)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs rounded-xl"
              >
                Batal
              </button>
              <button
                onClick={handleVerifyRetraining}
                className="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg shadow-cyan-950"
              >
                <CheckCircle className="w-4 h-4" />
                <span>Konfirmasi Lulus & Tutup Sanksi</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
