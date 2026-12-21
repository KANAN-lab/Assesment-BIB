import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Search,
  Users,
  Clock,
  TrendingUp,
  Calendar,
  MapPin,
  UserCheck,
  ChevronDown,
  ChevronUp,
  Trash2,
  X,
  Upload,
  Loader2,
  Image as ImageIcon,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { SopModule, SopCategory } from '../types/sop';
import {
  OfflineSessionType,
  OfflineTrainingSession,
  OFFLINE_SESSION_TYPE_LABEL,
  TrainingOfflineService,
} from '../lib/trainingOfflineService';
import {
  compressImageIfAppropriate,
  uploadFileToGoogleDrive,
} from '../lib/googleDriveService';
import { PaginationBar } from './ui/PaginationBar';

interface TrainingOfflineTabProps {
  workers: WorkerProfile[];
  sopModules: SopModule[];
  sessions: OfflineTrainingSession[];
  currentUserName: string;
  onRefreshData: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

interface DraftAttendee {
  workerId: string;
  workerName: string;
  employeeId: string;
  division: string;
  preScore: string;
  postScore: string;
  passed: boolean;
}

const CATEGORIES: SopCategory[] = [
  'K3 & Safety',
  'Operasional MHE',
  'Warehouse & Staging',
  'Inbound & Timbangan',
  'Outbound & Ekspedisi',
  '5S & Continuous Improvement',
  'Tanggap Darurat & Lingkungan',
];

const SESSION_TYPES: OfflineSessionType[] = [
  'offline_class',
  'ojt',
  'briefing',
  'practical_test',
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const TrainingOfflineTab: React.FC<TrainingOfflineTabProps> = ({
  workers,
  sopModules,
  sessions,
  currentUserName,
  onRefreshData,
  onToast,
}) => {
  // Daftar sesi: filter & paginasi
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | OfflineSessionType>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Modal Catat Sesi Offline / OJT
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [sessionType, setSessionType] = useState<OfflineSessionType>('offline_class');
  const [category, setCategory] = useState<string>('K3 & Safety');
  const [linkedModuleId, setLinkedModuleId] = useState<string>('');
  const [trainerName, setTrainerName] = useState(currentUserName);
  const [sessionDate, setSessionDate] = useState(getTodayIso());
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');

  // Upload foto daftar hadir
  const [attendancePhotoUrl, setAttendancePhotoUrl] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoStatusMsg, setPhotoStatusMsg] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Pemilih peserta
  const [workerDivFilter, setWorkerDivFilter] = useState('all');
  const [workerSearch, setWorkerSearch] = useState('');
  const [selectedMap, setSelectedMap] = useState<Record<string, DraftAttendee>>({});
  const [bulkPre, setBulkPre] = useState('');
  const [bulkPost, setBulkPost] = useState('');

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter]);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !photoUploading) setIsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, submitting, photoUploading]);

  const activeWorkers = useMemo(
    () =>
      workers
        .filter((w) => w.status !== 'resigned' && w.status !== 'inactive')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [workers]
  );

  const workerDivisions = useMemo(() => {
    const set = new Set<string>();
    activeWorkers.forEach((w) => {
      if (w.division) set.add(w.division);
    });
    return Array.from(set).sort();
  }, [activeWorkers]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return activeWorkers.filter((w) => {
      if (workerDivFilter !== 'all' && w.division !== workerDivFilter) return false;
      if (q) {
        return (
          w.name.toLowerCase().includes(q) ||
          (w.employeeId || '').toLowerCase().includes(q) ||
          (w.division || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeWorkers, workerDivFilter, workerSearch]);

  const selectedAttendees = useMemo(() => Object.values(selectedMap), [selectedMap]);

  // Header KPI
  const kpis = useMemo(() => {
    let totalAttendees = 0;
    let totalManHours = 0;
    const gains: number[] = [];

    sessions.forEach((s) => {
      const count = s.attendees?.length || 0;
      totalAttendees += count;
      totalManHours += ((s.durationMinutes || 60) / 60) * count;
      (s.attendees || []).forEach((a) => {
        if (a.learningGain !== null && a.learningGain !== undefined) {
          gains.push(a.learningGain);
        } else if (
          a.preTestScore !== null &&
          a.preTestScore !== undefined &&
          a.postTestScore !== null &&
          a.postTestScore !== undefined
        ) {
          gains.push(a.postTestScore - a.preTestScore);
        }
      });
    });

    const avgGain =
      gains.length > 0 ? Math.round(gains.reduce((sum, v) => sum + v, 0) / gains.length) : null;

    return {
      totalSessions: sessions.length,
      totalAttendees,
      totalManHours: Math.round(totalManHours * 10) / 10,
      avgGain,
      gainSamples: gains.length,
    };
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (typeFilter !== 'all' && s.sessionType !== typeFilter) return false;
      if (q) {
        const hitMeta =
          s.title.toLowerCase().includes(q) ||
          s.trainerName.toLowerCase().includes(q) ||
          (s.location || '').toLowerCase().includes(q) ||
          (s.moduleCode || '').toLowerCase().includes(q) ||
          (s.category || '').toLowerCase().includes(q);
        const hitAttendee = (s.attendees || []).some((a) =>
          a.workerName.toLowerCase().includes(q)
        );
        if (!hitMeta && !hitAttendee) return false;
      }
      return true;
    });
  }, [sessions, typeFilter, search]);

  const paginatedSessions = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize));
    const safePage = Math.min(page, totalPages);
    return filteredSessions.slice((safePage - 1) * pageSize, safePage * pageSize);
  }, [filteredSessions, page, pageSize]);

  const openCreateModal = () => {
    setTitle('');
    setSessionType('offline_class');
    setCategory('K3 & Safety');
    setLinkedModuleId('');
    setTrainerName(currentUserName);
    setSessionDate(getTodayIso());
    setDurationMinutes(60);
    setLocation('');
    setNotes('');
    setAttendancePhotoUrl('');
    setPhotoStatusMsg(null);
    setPhotoError(null);
    setWorkerDivFilter('all');
    setWorkerSearch('');
    setSelectedMap({});
    setBulkPre('');
    setBulkPost('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleModuleChange = (modId: string) => {
    setLinkedModuleId(modId);
    const mod = sopModules.find((m) => m.id === modId);
    if (mod) {
      setCategory(mod.category);
      if (!title.trim()) {
        setTitle(`${OFFLINE_SESSION_TYPE_LABEL[sessionType]}: ${mod.title}`);
      }
    }
  };

  const toggleWorker = (w: WorkerProfile) => {
    setSelectedMap((prev) => {
      if (prev[w.id]) {
        const copy = { ...prev };
        delete copy[w.id];
        return copy;
      }
      return {
        ...prev,
        [w.id]: {
          workerId: w.id,
          workerName: w.name,
          employeeId: w.employeeId || '-',
          division: w.division || '-',
          preScore: '',
          postScore: '',
          passed: true,
        },
      };
    });
  };

  const selectAllFiltered = () => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      filteredWorkers.forEach((w) => {
        if (!next[w.id]) {
          next[w.id] = {
            workerId: w.id,
            workerName: w.name,
            employeeId: w.employeeId || '-',
            division: w.division || '-',
            preScore: '',
            postScore: '',
            passed: true,
          };
        }
      });
      return next;
    });
  };

  const applyBulkScores = () => {
    setSelectedMap((prev) => {
      const next: Record<string, DraftAttendee> = {};
      Object.entries(prev).forEach(([id, att]) => {
        next[id] = {
          ...att,
          preScore: bulkPre.trim() !== '' ? bulkPre.trim() : att.preScore,
          postScore: bulkPost.trim() !== '' ? bulkPost.trim() : att.postScore,
        };
      });
      return next;
    });
  };

  const updateAttendee = (
    workerId: string,
    patch: Partial<Pick<DraftAttendee, 'preScore' | 'postScore' | 'passed'>>
  ) => {
    setSelectedMap((prev) => {
      const cur = prev[workerId];
      if (!cur) return prev;
      return { ...prev, [workerId]: { ...cur, ...patch } };
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;

    setPhotoUploading(true);
    setPhotoError(null);
    setPhotoStatusMsg('Mengompres gambar & mengunggah ke Google Drive...');
    try {
      const compressed = await compressImageIfAppropriate(rawFile);
      const uploadFile =
        compressed instanceof File
          ? compressed
          : new File([compressed], rawFile.name, { type: compressed.type || rawFile.type });

      const result = await uploadFileToGoogleDrive(uploadFile, {
        workerId: 'TRAINING_OFFLINE',
        workerName: trainerName.trim() || currentUserName,
        moduleCategory: 'Training_Offline_Absensi',
        compressImage: false,
      });

      if (result.success && (result.webViewLink || result.directUrl)) {
        const finalUrl = result.webViewLink || result.directUrl || '';
        setAttendancePhotoUrl(finalUrl);
        setPhotoStatusMsg('Foto bukti daftar hadir berhasil diunggah ke Google Drive.');
      } else {
        setPhotoError(
          result.error || 'Gagal mengunggah foto ke Google Drive. Periksa koneksi atau konfigurasi webhook.'
        );
        setPhotoStatusMsg(null);
      }
    } catch (err: any) {
      setPhotoError(err?.message || 'Terjadi kesalahan saat mengunggah foto daftar hadir.');
      setPhotoStatusMsg(null);
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSubmitSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Judul sesi wajib diisi.');
      return;
    }
    if (!trainerName.trim()) {
      setFormError('Nama Trainer / Instruktur wajib diisi.');
      return;
    }
    if (selectedAttendees.length === 0) {
      setFormError('Pilih minimal 1 peserta hadir.');
      return;
    }

    const linkedMod = sopModules.find((m) => m.id === linkedModuleId);
    const uniqueDivs = Array.from(
      new Set(selectedAttendees.map((a) => a.division).filter((d) => d && d !== '-'))
    );
    const sessionDivision = uniqueDivs.length === 1 ? uniqueDivs[0] : 'ALL';

    setSubmitting(true);
    try {
      await TrainingOfflineService.createSession({
        title: title.trim(),
        sessionType,
        category,
        moduleId: linkedMod?.id,
        moduleCode: linkedMod?.code,
        trainerName: trainerName.trim(),
        division: sessionDivision,
        sessionDate,
        durationMinutes: Math.max(5, Number(durationMinutes) || 60),
        location: location.trim() || undefined,
        notes: notes.trim() || undefined,
        attendancePhotoUrl: attendancePhotoUrl.trim() || undefined,
        createdBy: currentUserName,
        attendees: selectedAttendees.map((a) => ({
          workerId: a.workerId,
          workerName: a.workerName,
          division: a.division,
          preTestScore: a.preScore.trim() !== '' ? Number(a.preScore) : null,
          postTestScore: a.postScore.trim() !== '' ? Number(a.postScore) : null,
          passed: a.passed,
        })),
      });

      await onRefreshData();
      onToast(
        `Sesi ${OFFLINE_SESSION_TYPE_LABEL[sessionType]} "${title.trim()}" (${selectedAttendees.length} peserta) berhasil dicatat.${
          linkedMod ? ` Tugas aktif modul ${linkedMod.code} peserta lulus otomatis dituntaskan.` : ''
        }`
      );
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Gagal menyimpan sesi offline.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSession = async (session: OfflineTrainingSession) => {
    setDeletingId(session.id);
    try {
      await TrainingOfflineService.deleteSession(session.id);
      await onRefreshData();
      setConfirmDeleteId(null);
      onToast(`Sesi "${session.title}" berhasil dihapus.`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-zinc-400 mb-1">Total Sesi</div>
          <div className="text-2xl font-black text-white font-mono">{kpis.totalSessions}</div>
          <p className="text-[10px] text-zinc-500 mt-1">Kelas, OJT, Briefing & Uji Praktik</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-emerald-400 mb-1 flex items-center gap-1">
            <Users className="w-3 h-3" /> Total Peserta Hadir
          </div>
          <div className="text-2xl font-black text-emerald-300 font-mono">{kpis.totalAttendees}</div>
          <p className="text-[10px] text-zinc-500 mt-1">Akumulasi kehadiran seluruh sesi</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
          <div className="text-[10px] uppercase font-bold text-amber-400 mb-1 flex items-center gap-1">
            <Clock className="w-3 h-3" /> Total Jam Pelatihan
          </div>
          <div className="text-2xl font-black text-amber-300 font-mono">
            {kpis.totalManHours} <span className="text-xs font-bold text-amber-400/80">Jam</span>
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">Man-Hours (Durasi × Jumlah Peserta)</p>
        </div>

        <div className="bg-zinc-950 p-4 rounded-xl border border-cyan-500/30">
          <div className="text-[10px] uppercase font-bold text-cyan-400 mb-1 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Avg Gain Offline
          </div>
          <div className="text-2xl font-black text-cyan-300 font-mono">
            {kpis.avgGain !== null
              ? `${kpis.avgGain >= 0 ? '+' : ''}${kpis.avgGain}%`
              : '—'}
          </div>
          <p className="text-[10px] text-zinc-500 mt-1">
            {kpis.gainSamples > 0
              ? `Dari ${kpis.gainSamples} peserta ber-skor`
              : 'Isi Pre & Post saat mencatat sesi'}
          </p>
        </div>
      </div>

      {/* Action & Filter Bar */}
      <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul sesi, trainer, lokasi, modul, atau peserta..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | OfflineSessionType)}
            aria-label="Filter jenis sesi offline"
            className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="all">Semua Jenis Sesi</option>
            {SESSION_TYPES.map((t) => (
              <option key={t} value={t}>
                {OFFLINE_SESSION_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 shadow transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Catat Sesi Offline / OJT</span>
        </button>
      </div>

      {/* Daftar Riwayat Sesi */}
      <div className="bg-zinc-950 rounded-xl border border-zinc-800 overflow-hidden">
        {filteredSessions.length === 0 ? (
          <div className="text-center py-14 px-4 text-xs text-zinc-500">
            <Users className="w-8 h-8 text-zinc-700 mx-auto mb-2 opacity-60" />
            <p>Belum ada catatan sesi Training Offline / OJT / Briefing.</p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {paginatedSessions.map((s) => {
              const isExpanded = !!expandedIds[s.id];
              const preVals = (s.attendees || [])
                .map((a) => a.preTestScore)
                .filter((v): v is number => v !== null && v !== undefined);
              const postVals = (s.attendees || [])
                .map((a) => a.postTestScore)
                .filter((v): v is number => v !== null && v !== undefined);
              const avgPre =
                preVals.length > 0
                  ? Math.round(preVals.reduce((acc, v) => acc + v, 0) / preVals.length)
                  : null;
              const avgPost =
                postVals.length > 0
                  ? Math.round(postVals.reduce((acc, v) => acc + v, 0) / postVals.length)
                  : null;
              const avgGain = avgPre !== null && avgPost !== null ? avgPost - avgPre : null;
              const manHours = Math.round(((s.durationMinutes || 60) / 60) * (s.attendees?.length || 0) * 10) / 10;

              return (
                <div key={s.id} className="p-4 space-y-3 hover:bg-zinc-900/30 transition">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          {OFFLINE_SESSION_TYPE_LABEL[s.sessionType] || s.sessionType}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-800">
                          {s.category}
                        </span>
                        {s.moduleCode && (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 inline-flex items-center gap-1">
                            <BookOpen className="w-3 h-3" /> {s.moduleCode}
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-black text-zinc-100">{s.title}</h4>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                          {s.sessionDate}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                          Trainer: <strong className="text-zinc-200">{s.trainerName}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-400" />
                          {s.durationMinutes} mnt ({manHours} Man-Hrs)
                        </span>
                        {s.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-zinc-500" />
                            {s.location}
                          </span>
                        )}
                      </div>

                      {s.notes && (
                        <p className="text-[11px] text-zinc-400 bg-zinc-900/70 border border-zinc-800/80 rounded-lg px-2.5 py-1.5">
                          {s.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-center">
                        <div className="text-[9px] uppercase font-bold text-zinc-500">Peserta</div>
                        <div className="text-xs font-black text-white font-mono">
                          {s.attendees?.length || 0} org
                        </div>
                      </div>

                      <div className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-center">
                        <div className="text-[9px] uppercase font-bold text-zinc-500">
                          Rata-rata Pre → Post
                        </div>
                        <div className="text-xs font-mono font-bold text-zinc-200">
                          {avgPre !== null ? `${avgPre}%` : '—'} →{' '}
                          <span className="text-emerald-400">
                            {avgPost !== null ? `${avgPost}%` : '—'}
                          </span>
                          {avgGain !== null && (
                            <span className="ml-1 text-[10px] text-cyan-300">
                              ({avgGain >= 0 ? `+${avgGain}%` : `${avgGain}%`})
                            </span>
                          )}
                        </div>
                      </div>

                      {s.attendancePhotoUrl && (
                        <a
                          href={s.attendancePhotoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-2 min-h-[36px] rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-bold inline-flex items-center gap-1.5 transition"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Daftar Hadir</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                        }
                        className="px-3 py-2 min-h-[36px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <span>Peserta</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {confirmDeleteId === s.id ? (
                        <div className="inline-flex items-center gap-1.5 bg-rose-950/60 border border-rose-500/40 rounded-xl p-1">
                          <button
                            type="button"
                            disabled={deletingId === s.id}
                            onClick={() => handleDeleteSession(s)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black disabled:opacity-50"
                          >
                            {deletingId === s.id ? 'Menghapus...' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === s.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[11px] font-bold"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.id)}
                          aria-label={`Hapus sesi ${s.title}`}
                          className="p-2 min-w-[36px] min-h-[36px] rounded-xl bg-zinc-900 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 border border-zinc-800 hover:border-rose-500/40 inline-flex items-center justify-center transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded daftar peserta */}
                  {isExpanded && (
                    <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-zinc-800 text-[10px] uppercase font-bold text-zinc-400">
                            <th className="py-2 px-3">Nama Peserta</th>
                            <th className="py-2 px-3">Divisi</th>
                            <th className="py-2 px-3 text-center">Pre</th>
                            <th className="py-2 px-3 text-center">Post</th>
                            <th className="py-2 px-3 text-center">Gain</th>
                            <th className="py-2 px-3 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60">
                          {(s.attendees || []).map((a) => (
                            <tr key={a.id}>
                              <td className="py-2 px-3 font-semibold text-zinc-200">
                                {a.workerName}
                              </td>
                              <td className="py-2 px-3 text-zinc-400">{a.division}</td>
                              <td className="py-2 px-3 text-center font-mono text-sky-300">
                                {a.preTestScore !== null && a.preTestScore !== undefined
                                  ? `${a.preTestScore}%`
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-emerald-300">
                                {a.postTestScore !== null && a.postTestScore !== undefined
                                  ? `${a.postTestScore}%`
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-cyan-300">
                                {a.learningGain !== null && a.learningGain !== undefined
                                  ? `${a.learningGain > 0 ? '+' : ''}${a.learningGain}%`
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    a.passed
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  }`}
                                >
                                  {a.passed ? 'Lulus' : 'Belum Lulus'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <PaginationBar
          currentPage={page}
          totalItems={filteredSessions.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="sesi offline"
        />
      </div>

      {/* Modal Catat Sesi Offline / OJT */}
      {isModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget && !submitting && !photoUploading) {
                setIsModalOpen(false);
              }
            }}
          >
            <div className="w-full sm:max-w-3xl max-h-[92vh] bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h3 className="text-sm font-black text-white">
                    Catat Sesi Training Offline / OJT / Briefing
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Dokumentasi kehadiran tatap muka, man-hours, dan nilai Pre/Post lapangan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={submitting || photoUploading}
                  aria-label="Tutup modal catat sesi"
                  className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitSession} className="overflow-y-auto p-4 sm:p-5 space-y-4">
                {formError && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Detail Sesi */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="off-title" className="text-[11px] font-bold text-zinc-300">
                      Judul Sesi *
                    </label>
                    <input
                      id="off-title"
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Contoh: Briefing K3 Pengoperasian Forklift & Area Staging"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="off-type" className="text-[11px] font-bold text-zinc-300">
                      Jenis Pelatihan
                    </label>
                    <select
                      id="off-type"
                      value={sessionType}
                      onChange={(e) => setSessionType(e.target.value as OfflineSessionType)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      {SESSION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {OFFLINE_SESSION_TYPE_LABEL[t]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="off-cat" className="text-[11px] font-bold text-zinc-300">
                      Kategori
                    </label>
                    <select
                      id="off-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="off-module" className="text-[11px] font-bold text-cyan-300">
                      Tautkan Modul SOP (Opsional)
                    </label>
                    <select
                      id="off-module"
                      value={linkedModuleId}
                      onChange={(e) => handleModuleChange(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                    >
                      <option value="">— Tanpa Tautan Modul SOP —</option>
                      {sopModules.map((m) => (
                        <option key={m.id} value={m.id}>
                          [{m.code}] {m.title}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-zinc-500">
                      Jika modul SOP dipilih, tugas training aktif milik peserta yang ditandai{' '}
                      <strong className="text-emerald-400">Lulus</strong> otomatis selesai.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="off-trainer" className="text-[11px] font-bold text-zinc-300">
                      Nama Trainer / Instruktur *
                    </label>
                    <input
                      id="off-trainer"
                      type="text"
                      required
                      value={trainerName}
                      onChange={(e) => setTrainerName(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="off-date" className="text-[11px] font-bold text-zinc-300">
                        Tanggal Sesi *
                      </label>
                      <input
                        id="off-date"
                        type="date"
                        required
                        value={sessionDate}
                        onChange={(e) => setSessionDate(e.target.value)}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="off-duration" className="text-[11px] font-bold text-zinc-300">
                        Durasi (Menit)
                      </label>
                      <input
                        id="off-duration"
                        type="number"
                        min={5}
                        max={600}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value))}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="off-loc" className="text-[11px] font-bold text-zinc-300">
                      Lokasi (Opsional)
                    </label>
                    <input
                      id="off-loc"
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Contoh: Gudang WFG / Ruang Meeting"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="off-notes" className="text-[11px] font-bold text-zinc-300">
                      Catatan Sesi (Opsional)
                    </label>
                    <input
                      id="off-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ringkasan materi atau temuan lapangan..."
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Upload Foto Bukti Daftar Hadir */}
                <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-zinc-200 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                      Foto Bukti Daftar Hadir (Opsional)
                    </span>
                    <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1.5 transition">
                      {photoUploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-sky-400" />
                      )}
                      <span>{photoUploading ? 'Mengunggah...' : 'Pilih & Unggah Foto'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={photoUploading}
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {photoStatusMsg && (
                    <div className="text-[11px] text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{photoStatusMsg}</span>
                    </div>
                  )}

                  {photoError && (
                    <div className="text-[11px] text-rose-300 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{photoError}</span>
                    </div>
                  )}

                  {attendancePhotoUrl && (
                    <div className="flex items-center justify-between gap-2 text-[11px] bg-zinc-950 px-2.5 py-1.5 rounded-lg border border-zinc-800">
                      <a
                        href={attendancePhotoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-400 hover:underline truncate inline-flex items-center gap-1"
                      >
                        <span>Lihat Bukti Daftar Hadir</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setAttendancePhotoUrl('');
                          setPhotoStatusMsg(null);
                        }}
                        className="text-zinc-400 hover:text-rose-300 text-[10px] font-bold shrink-0"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>

                {/* Pemilih Peserta Hadir */}
                <div className="space-y-2.5 border border-zinc-800 rounded-xl p-3 bg-zinc-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-zinc-100">
                      Pilih Peserta Hadir ({selectedAttendees.length} terpilih)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllFiltered}
                        className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300"
                      >
                        Pilih Semua ({filteredWorkers.length})
                      </button>
                      {selectedAttendees.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedMap({})}
                          className="text-[11px] font-bold text-zinc-400 hover:text-rose-300"
                        >
                          Bersihkan
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={workerSearch}
                        onChange={(e) => setWorkerSearch(e.target.value)}
                        placeholder="Cari nama / NIP pekerja aktif..."
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <select
                      value={workerDivFilter}
                      onChange={(e) => setWorkerDivFilter(e.target.value)}
                      aria-label="Filter divisi peserta"
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="all">Semua Divisi</option>
                      {workerDivisions.map((d) => (
                        <option key={d} value={d}>
                          Divisi {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                    {filteredWorkers.map((w) => {
                      const checked = !!selectedMap[w.id];
                      return (
                        <label
                          key={w.id}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs transition ${
                            checked
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-white'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleWorker(w)}
                            className="accent-emerald-500 rounded"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold truncate">{w.name}</div>
                            <div className="text-[10px] text-zinc-500 font-mono truncate">
                              {w.employeeId || '-'} · {w.division || '-'}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                    {filteredWorkers.length === 0 && (
                      <div className="sm:col-span-2 text-center py-4 text-[11px] text-zinc-500">
                        Tidak ada pekerja aktif yang cocok.
                      </div>
                    )}
                  </div>

                  {/* Nilai Pre/Post Inline untuk Peserta Terpilih */}
                  {selectedAttendees.length > 0 && (
                    <div className="pt-2.5 border-t border-zinc-800 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-zinc-300">
                          Input Nilai Pre/Post & Kelulusan Peserta Terpilih (Opsional)
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={bulkPre}
                            onChange={(e) => setBulkPre(e.target.value)}
                            placeholder="Pre"
                            className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-white font-mono"
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={bulkPost}
                            onChange={(e) => setBulkPost(e.target.value)}
                            placeholder="Post"
                            className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-white font-mono"
                          />
                          <button
                            type="button"
                            onClick={applyBulkScores}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-cyan-300 border border-zinc-700 text-[11px] font-bold"
                          >
                            Set Pre/Post Massal
                          </button>
                        </div>
                      </div>

                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {selectedAttendees.map((a) => (
                          <div
                            key={a.workerId}
                            className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-zinc-200 truncate">{a.workerName}</div>
                              <div className="text-[10px] text-zinc-500">{a.division}</div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={a.preScore}
                                onChange={(e) =>
                                  updateAttendee(a.workerId, { preScore: e.target.value })
                                }
                                placeholder="Pre %"
                                aria-label={`Pre-Test ${a.workerName}`}
                                className="w-16 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-sky-300 font-mono"
                              />
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={a.postScore}
                                onChange={(e) =>
                                  updateAttendee(a.workerId, { postScore: e.target.value })
                                }
                                placeholder="Post %"
                                aria-label={`Post-Test ${a.workerName}`}
                                className="w-16 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-emerald-300 font-mono"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateAttendee(a.workerId, { passed: !a.passed })
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-black border transition ${
                                  a.passed
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                }`}
                              >
                                {a.passed ? 'Lulus' : 'Tidak'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedMap((prev) => {
                                    const copy = { ...prev };
                                    delete copy[a.workerId];
                                    return copy;
                                  })
                                }
                                aria-label={`Hapus ${a.workerName}`}
                                className="p-1 text-zinc-500 hover:text-rose-300"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Aksi */}
                <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    disabled={submitting || photoUploading}
                    className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || photoUploading || selectedAttendees.length === 0}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Simpan Sesi ({selectedAttendees.length} Peserta)</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
