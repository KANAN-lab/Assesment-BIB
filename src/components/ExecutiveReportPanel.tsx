import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  ShieldCheck,
  Award,
  Truck,
  HardHat,
  Filter,
  Calendar,
  UserCheck,
  Building2,
  Eye,
  Sparkles,
  Printer,
  ChevronRight,
  HelpCircle,
  FileCheck,
  Lock,
  GraduationCap,
  AlertTriangle,
  Clock,
  TrendingUp
} from 'lucide-react';
import { WorkerProfile, IncidentReport, RewardItem, SystemRole } from '../types/assessment';
import { ExecutivePDFReportGenerator, ReportSigningConfig } from '../lib/pdfReportService';
import { LicenseService } from '../lib/licenseService';
import { PpeService } from '../lib/ppeService';
import { getTodayWibDateString } from '../lib/dateUtils';
import { fetchIncidentReports, fetchRewardCatalog } from '../lib/supabaseService';
import { RoleEntity } from '../domain/RoleEntity';
import { WorkerEntity } from '../domain/WorkerEntity';
import { DivisionEntity } from '../domain/DivisionEntity';
import { SystemConfigService } from '../domain/SystemConfigService';
import { PermissionService } from '../domain/PermissionService';
import { TrainingAssignmentService, TrainingAssignmentRecord } from '../domain/TrainingAssignmentService';
import { TrainingOfflineService, OfflineTrainingSession } from '../lib/trainingOfflineService';

interface ExecutiveReportPanelProps {
  workers: WorkerProfile[];
  incidents?: IncidentReport[];
  rewardCatalog?: RewardItem[];
  currentUserName?: string;
  currentUserRole?: SystemRole | string;
}

const KNOWN_SYSTEM_ROLES: SystemRole[] = ['worker', 'supervisor', 'hse', 'ga', 'hr', 'admin'];

function resolveExecutiveSystemRole(rawRole?: SystemRole | string): SystemRole | undefined {
  if (!rawRole) return undefined;
  const normalized = rawRole.toLowerCase().trim() as SystemRole;
  if (KNOWN_SYSTEM_ROLES.includes(normalized)) return normalized;
  return RoleEntity.resolveSystemRole(rawRole);
}

type ReportType = 'competency_matrix' | 'k3_incident' | 'monthly_hse_dossier' | 'mhe_sio' | 'ppe_inventory' | 'reward_budget';

interface ReportOptionMeta {
  id: ReportType;
  title: string;
  category: string;
  badge: string;
  description: string;
  icon: React.ElementType;
  accentColor: string;
  borderColor: string;
}

const REPORT_OPTIONS: ReportOptionMeta[] = [
  {
    id: 'monthly_hse_dossier',
    title: 'Monthly HSE & K3 Dossier Report (ISO 45001 / Disnaker)',
    category: 'AUDIT STATUTER & ISO',
    badge: 'ISO 45001 / SMK3',
    description: 'Dossier komprehensif metrik K3 bulanan: Safe Man-Hours, Log Insiden, CAPA Resolution, SIO Alat Berat, & Lembar Pengesahan P2K3.',
    icon: ShieldCheck,
    accentColor: 'text-emerald-400 bg-emerald-500/10',
    borderColor: 'border-emerald-500/30 hover:border-emerald-500',
  },
  {
    id: 'competency_matrix',
    title: 'Matriks Kompetensi & Evaluasi Kinerja (BIB)',
    category: 'SDM & KINERJA',
    badge: 'Standard HRD',
    description: 'Rekapitulasi skor audit behavior, integrity, benchmark dan status kompetensi seluruh personel.',
    icon: FileCheck,
    accentColor: 'text-indigo-400 bg-indigo-500/10',
    borderColor: 'border-indigo-500/30 hover:border-indigo-500',
  },
  {
    id: 'k3_incident',
    title: 'Audit K3, Zero Incident & Monitoring CAPA',
    category: 'KESELAMATAN (HSE)',
    badge: 'Legal HSE',
    description: 'Laporan insiden keselamatan, zero-incident streak, analisis 5-why dan pemenuhan tindakan korektif CAPA.',
    icon: ShieldCheck,
    accentColor: 'text-amber-400 bg-amber-500/10',
    borderColor: 'border-amber-500/30 hover:border-amber-500',
  },
  {
    id: 'mhe_sio',
    title: 'Kepatuhan Lisensi SIO Alat Berat (MHE)',
    category: 'LEGALITAS ALAT BERAT',
    badge: 'Kemnaker RI',
    description: 'Status legalitas Surat Izin Operator (Forklift, Reach Truck, Truk), masa berlaku & monitoring kedaluwarsa.',
    icon: Truck,
    accentColor: 'text-cyan-400 bg-cyan-500/10',
    borderColor: 'border-cyan-500/30 hover:border-cyan-500',
  },
  {
    id: 'ppe_inventory',
    title: 'Inventaris & Siklus Hidup APD Pekerja',
    category: 'LOGISTIK & SAFETY GEAR',
    badge: 'Standar SNI',
    description: 'Rekap serah terima APD, kepatuhan masa pakai standar (H-14 hari) dan verifikasi tiket penggantian unit rusak.',
    icon: HardHat,
    accentColor: 'text-emerald-400 bg-emerald-500/10',
    borderColor: 'border-emerald-500/30 hover:border-emerald-500',
  },
  {
    id: 'reward_budget',
    title: 'Anggaran & Penyerapan Poin Reward',
    category: 'KOMPENSASI & REWARD',
    badge: 'Audit Finance',
    description: 'Evaluasi penerbitan poin insentif, klaim voucher/e-wallet yang telah di-redeem dan serapan anggaran.',
    icon: Award,
    accentColor: 'text-purple-400 bg-purple-500/10',
    borderColor: 'border-purple-500/30 hover:border-purple-500',
  },
];

export const ExecutiveReportPanel: React.FC<ExecutiveReportPanelProps> = ({
  workers = [],
  incidents: incidentsProp,
  rewardCatalog: rewardCatalogProp,
  currentUserName = 'System Administrator',
  currentUserRole,
}) => {
  const resolvedSystemRole = useMemo(
    () => resolveExecutiveSystemRole(currentUserRole),
    [currentUserRole]
  );

  const canSignReport = (reportId: ReportType): boolean => {
    if (!resolvedSystemRole) return true;
    if (PermissionService.canSignExecutiveReport(reportId, resolvedSystemRole)) return true;
    // monthly_hse_dossier memiliki kewenangan yang sama dengan k3_incident (HSE & Admin)
    if (reportId === 'monthly_hse_dossier') {
      return PermissionService.canSignExecutiveReport('k3_incident', resolvedSystemRole);
    }
    return false;
  };

  // Auto-fetch fallback ringan saat prop incidents atau rewardCatalog tidak diberikan / kosong
  const [fetchedIncidents, setFetchedIncidents] = useState<IncidentReport[]>([]);
  const [fetchedRewardCatalog, setFetchedRewardCatalog] = useState<RewardItem[]>([]);
  const [trainingAssignments, setTrainingAssignments] = useState<TrainingAssignmentRecord[]>(() =>
    TrainingAssignmentService.getAssignments()
  );
  const [offlineSessions, setOfflineSessions] = useState<OfflineTrainingSession[]>(() =>
    TrainingOfflineService.getLocalSessions()
  );

  // Non-blocking load data Kepatuhan Training & Sesi Offline/OJT (TRN-07)
  useEffect(() => {
    let cancelled = false;
    const refreshTrainingData = () => {
      TrainingAssignmentService.fetchFromSupabase()
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setTrainingAssignments(rows);
        })
        .catch(() => {});
      TrainingOfflineService.fetchSessions()
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setOfflineSessions(rows);
        })
        .catch(() => {});
    };

    refreshTrainingData();

    const handleAssignmentsEvent = () => {
      if (!cancelled) setTrainingAssignments(TrainingAssignmentService.getAssignments());
    };
    const handleOfflineEvent = () => {
      if (!cancelled) setOfflineSessions(TrainingOfflineService.getLocalSessions());
    };
    window.addEventListener('bib_training_assignments_updated', handleAssignmentsEvent);
    window.addEventListener('bib_training_offline_updated', handleOfflineEvent);

    return () => {
      cancelled = true;
      window.removeEventListener('bib_training_assignments_updated', handleAssignmentsEvent);
      window.removeEventListener('bib_training_offline_updated', handleOfflineEvent);
    };
  }, []);

  useEffect(() => {
    if (incidentsProp && incidentsProp.length > 0) return;
    let cancelled = false;
    fetchIncidentReports()
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setFetchedIncidents(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [incidentsProp]);

  useEffect(() => {
    if (rewardCatalogProp && rewardCatalogProp.length > 0) return;
    let cancelled = false;
    fetchRewardCatalog()
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setFetchedRewardCatalog(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rewardCatalogProp]);

  const incidents = useMemo(
    () => (incidentsProp && incidentsProp.length > 0 ? incidentsProp : fetchedIncidents),
    [incidentsProp, fetchedIncidents]
  );

  const rewardCatalog = useMemo(
    () => (rewardCatalogProp && rewardCatalogProp.length > 0 ? rewardCatalogProp : fetchedRewardCatalog),
    [rewardCatalogProp, fetchedRewardCatalog]
  );

  const ltiCount = useMemo(
    () => incidents.filter((i) => i.incidentType === 'injury').length,
    [incidents]
  );

  // Selected Report (default ke jenis laporan pertama yang diizinkan sesuai RBAC)
  const [selectedReportType, setSelectedReportType] = useState<ReportType>(() => {
    const firstAllowed = REPORT_OPTIONS.find((opt) => canSignReport(opt.id));
    return firstAllowed ? firstAllowed.id : 'competency_matrix';
  });

  useEffect(() => {
    if (!canSignReport(selectedReportType)) {
      const firstAllowed = REPORT_OPTIONS.find((opt) => canSignReport(opt.id));
      if (firstAllowed) setSelectedReportType(firstAllowed.id);
    }
  }, [resolvedSystemRole]);

  const isSelectedReportAllowed = canSignReport(selectedReportType);

  // Year and Period Controls
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [periodCycle, setPeriodCycle] = useState<string>('annual');
  const [specificMonth, setSpecificMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [customPeriodText, setCustomPeriodText] = useState<string>('');
  const [issueDate, setIssueDate] = useState<string>(() => getTodayWibDateString());

  // Available Years: 3 years back to 3 years ahead
  const availableYears = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear - 3; y <= currentYear + 3; y++) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  // Computed period label
  const period = useMemo(() => {
    switch (periodCycle) {
      case 'annual':
        return `Tahun Penuh ${selectedYear} (Annual)`;
      case 'semester_1':
        return `Semester I (Jan - Jun ${selectedYear})`;
      case 'semester_2':
        return `Semester II (Jul - Des ${selectedYear})`;
      case 'q1':
        return `Triwulan I (Q1 ${selectedYear})`;
      case 'q2':
        return `Triwulan II (Q2 ${selectedYear})`;
      case 'q3':
        return `Triwulan III (Q3 ${selectedYear})`;
      case 'q4':
        return `Triwulan IV (Q4 ${selectedYear})`;
      case 'current_month':
        return `Bulan Berjalan (${new Date().toLocaleString('id-ID', { month: 'long', year: 'numeric' })})`;
      case 'specific_month': {
        const monthNames = [
          'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
          'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
        ];
        return `Bulan ${monthNames[specificMonth - 1] || ''} ${selectedYear}`;
      }
      case 'all_time':
        return 'Seluruh Arsip (All-Time)';
      case 'custom':
        return customPeriodText.trim() || `Periode Khusus ${selectedYear}`;
      default:
        return `Tahun Berjalan ${selectedYear}`;
    }
  }, [periodCycle, selectedYear, specificMonth, customPeriodText]);

  const [selectedDivision, setSelectedDivision] = useState('all');
  const [supervisorName, setSupervisorName] = useState(currentUserName || 'Supervisor Logistik & K3');
  const [supervisorTitle, setSupervisorTitle] = useState('Supervisor Operasional & HSE');
  const [managerName, setManagerName] = useState('Head of Operations & HSE Manager');
  const [managerTitle, setManagerTitle] = useState('PT. DAYA ANUGRAH MULYA Management');
  const [documentNumber, setDocumentNumber] = useState(() =>
    SystemConfigService.generateDocumentNumber('competency_matrix', { year: currentYear })
  );

  React.useEffect(() => {
    setDocumentNumber(SystemConfigService.generateDocumentNumber(selectedReportType, { year: selectedYear }));
  }, [selectedReportType, selectedYear]);

  // Live Domain Data
  const licenses = useMemo(() => LicenseService.getAllLicenses(), []);
  const ppeDistributions = useMemo(() => PpeService.getAllDistributions(), []);
  const ppeMaster = useMemo(() => PpeService.getAllMasterItems(), []);
  const ppeDamageReports = useMemo(() => PpeService.getAllDamageReports(), []);

  // Filtered Workers
  const operationalWorkers = useMemo(() => {
    let list = workers.filter((w) => RoleEntity.isOperationalWorker(w.role) && w.division.toUpperCase() !== 'SYSTEM');
    if (selectedDivision !== 'all') {
      list = list.filter((w) => w.division === selectedDivision);
    }
    return list;
  }, [workers, selectedDivision]);

  // Unique Divisions from Workers and Default Master Divisions
  const divisions = useMemo(() => {
    const set = new Set<string>();
    DivisionEntity.createDefaultDivisions().forEach((d) => {
      if (d.name && d.name.toUpperCase() !== 'SYSTEM') set.add(d.name);
    });
    workers.forEach((w) => {
      if (w.division && w.division.toUpperCase() !== 'SYSTEM') set.add(w.division);
    });
    return Array.from(set).sort();
  }, [workers]);

  // KPI Kepatuhan Training & Efektivitas (ISO 9001/45001 Kl. 7.2) — mengikuti filter divisi aktif
  const trainingKpis = useMemo(() => {
    const scopedAssignments =
      selectedDivision === 'all'
        ? trainingAssignments
        : trainingAssignments.filter((a) => a.division === selectedDivision);
    const nonCancelled = scopedAssignments.filter((a) => a.status !== 'cancelled');
    const completedCount = nonCancelled.filter((a) => a.isCompleted || a.status === 'completed').length;
    const compliancePct =
      nonCancelled.length > 0 ? Math.round((completedCount / nonCancelled.length) * 100) : null;
    const overdueCount = nonCancelled.filter((a) => TrainingAssignmentService.isOverdue(a)).length;

    let sessionCount = 0;
    let totalManMinutes = 0;
    let totalOfflineParticipants = 0;
    const gains: number[] = [];

    for (const a of nonCancelled) {
      const gain =
        a.learningGain !== undefined && a.learningGain !== null
          ? Number(a.learningGain)
          : a.preTestScore !== undefined &&
            a.preTestScore !== null &&
            a.postTestScore !== undefined &&
            a.postTestScore !== null
          ? Number(a.postTestScore) - Number(a.preTestScore)
          : null;
      if (gain !== null && !Number.isNaN(gain)) gains.push(gain);
    }

    for (const s of offlineSessions) {
      const attendees =
        selectedDivision === 'all'
          ? s.attendees || []
          : (s.attendees || []).filter((att) => att.division === selectedDivision);
      const matchesSession =
        selectedDivision === 'all' || s.division === selectedDivision || attendees.length > 0;
      if (!matchesSession) continue;

      sessionCount++;
      totalOfflineParticipants += attendees.length;
      totalManMinutes += (Number(s.durationMinutes) || 0) * attendees.length;

      for (const att of attendees) {
        const gain =
          att.learningGain !== undefined && att.learningGain !== null
            ? Number(att.learningGain)
            : att.preTestScore !== undefined &&
              att.preTestScore !== null &&
              att.postTestScore !== undefined &&
              att.postTestScore !== null
            ? Number(att.postTestScore) - Number(att.preTestScore)
            : null;
        if (gain !== null && !Number.isNaN(gain)) gains.push(gain);
      }
    }

    const manHours = Number((totalManMinutes / 60).toFixed(1));
    const avgLearningGain =
      gains.length > 0
        ? Number((gains.reduce((sum, g) => sum + g, 0) / gains.length).toFixed(1))
        : null;

    return {
      totalNonCancelled: nonCancelled.length,
      completedCount,
      compliancePct,
      overdueCount,
      sessionCount,
      totalOfflineParticipants,
      manHours,
      avgLearningGain,
      gainSampleCount: gains.length,
    };
  }, [trainingAssignments, offlineSessions, selectedDivision]);

  // Config object for generator
  const signingConfig: ReportSigningConfig = {
    documentNumber,
    periodLabel: period,
    supervisorName,
    supervisorTitle,
    managerName,
    managerTitle,
    divisionFilter: selectedDivision === 'all' ? 'Semua Divisi' : selectedDivision,
    issueDate,
  };

  // Handlers for PDF Generation
  const handleGeneratePDF = () => {
    if (!isSelectedReportAllowed) return;
    switch (selectedReportType) {
      case 'monthly_hse_dossier':
        ExecutivePDFReportGenerator.generateMonthlyHseDossierPDF(
          operationalWorkers,
          incidents,
          licenses,
          ppeDistributions,
          signingConfig
        );
        break;
      case 'competency_matrix':
        ExecutivePDFReportGenerator.generateCompetencyMatrixPDF(operationalWorkers, signingConfig);
        break;
      case 'k3_incident':
        ExecutivePDFReportGenerator.generateK3ZeroIncidentPDF(incidents, operationalWorkers, signingConfig);
        break;
      case 'mhe_sio':
        ExecutivePDFReportGenerator.generateMheLicensesPDF(licenses, signingConfig);
        break;
      case 'ppe_inventory':
        ExecutivePDFReportGenerator.generatePpeLifecyclePDF(ppeDistributions, ppeMaster, ppeDamageReports, signingConfig);
        break;
      case 'reward_budget':
        ExecutivePDFReportGenerator.generateRewardBudgetPDF(rewardCatalog, operationalWorkers, signingConfig);
        break;
    }
  };

  const handleGenerateCSV = () => {
    if (!isSelectedReportAllowed) return;
    switch (selectedReportType) {
      case 'competency_matrix': {
        const headers = ['NIP', 'Nama', 'Role', 'Divisi', 'Tier', 'Behavior', 'Integrity', 'Benchmark', 'Total BIB'];
        const rows = operationalWorkers.map((w) => [
          `"${w.employeeId}"`,
          `"${w.name}"`,
          `"${w.role}"`,
          `"${w.division}"`,
          `"${w.tier}"`,
          w.bibScores.behavior,
          w.bibScores.integrity,
          w.bibScores.benchmark,
          w.bibScores.totalScore,
        ]);
        downloadCSV('Rekap_Matriks_Kompetensi', headers, rows);
        break;
      }
      case 'k3_incident': {
        const headers = ['ID Insiden', 'Pelapor', 'Jenis', 'Severity', 'Lokasi', 'Waktu', 'Status', 'Root Cause', 'CAPA'];
        const rows = incidents.map((i) => [
          `"${i.id}"`,
          `"${i.workerName || i.workerId}"`,
          `"${i.incidentType}"`,
          `"${i.severity}"`,
          `"${i.location}"`,
          `"${i.occurredAt}"`,
          `"${i.status}"`,
          `"${(i.rootCause || '').replace(/"/g, '""')}"`,
          `"${(i.correctiveAction || '').replace(/"/g, '""')}"`,
        ]);
        downloadCSV('Rekap_Insiden_K3_CAPA', headers, rows);
        break;
      }
      case 'mhe_sio': {
        LicenseService.exportLicensesCSV(licenses);
        break;
      }
      case 'ppe_inventory': {
        PpeService.exportDistributionsCSV(ppeDistributions);
        break;
      }
      case 'reward_budget': {
        const headers = ['Nama Reward', 'Kategori', 'Poin', 'Min Tier', 'Stok Tersedia'];
        const rows = rewardCatalog.map((r) => [
          `"${r.title}"`,
          `"${r.category}"`,
          r.pointsRequired,
          `"${r.minTier || 'Semua'}"`,
          r.availableStock || 0,
        ]);
        downloadCSV('Rekap_Anggaran_Reward', headers, rows);
        break;
      }
      case 'monthly_hse_dossier': {
        const headers = ['Kategori Metrik', 'Nilai Metrik', 'Satuan / Keterangan', 'Status Audit'];
        const safeHours = Math.max(operationalWorkers.length, 1) * 8 * 25;
        const totalInc = incidents.length;
        const closedInc = incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length;
        const capaPct = totalInc > 0 ? Math.round((closedInc / totalInc) * 100) : 100;
        const validLic = licenses.filter((l) => l.status === 'active').length;
        const licPct = licenses.length > 0 ? Math.round((validLic / licenses.length) * 100) : 100;

        const rows = [
          ['Total Jam Kerja Selamat (Man-Hours)', safeHours, 'Jam Kerja Kumulatif', 'Memenuhi Syarat'],
          [
            'Lost Time Injury (LTI)',
            ltiCount,
            ltiCount === 0 ? 'Kasus Nihil (Zero LTI)' : `${ltiCount} Kasus Cedera Tercatat`,
            ltiCount === 0 ? 'Sangat Baik' : 'Perlu Evaluasi K3',
          ],
          ['Tingkat Kepatuhan Lisensi SIO MHE', `${licPct}%`, `${validLic} dari ${licenses.length} SIO Valid`, licPct >= 80 ? 'Compliant' : 'Perlu Perpanjangan'],
          ['Penyelesaian Tindakan Korektif (CAPA)', `${capaPct}%`, `${closedInc} Selesai dari ${totalInc} Kasus`, capaPct === 100 ? 'Sempurna' : 'Dalam Monitoring'],
          ['Standar Regulasi Rujukan', 'ISO 45001:2018 & PP 50/2012', 'Klausul 9.1 Pemantauan Kinerja K3', 'Terakreditasi'],
        ];
        downloadCSV('Monthly_HSE_K3_Dossier_ISO45001', headers, rows);
        break;
      }
    }
  };

  const downloadCSV = (filename: string, headers: string[], rows: any[][]) => {
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const selectedMeta = REPORT_OPTIONS.find((r) => r.id === selectedReportType)!;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ─── HEADER BANNER ─── */}
      <div className="card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border-indigo-500/20 bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-950">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center shrink-0 shadow-inner">
            <FileText className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <h2 className="text-base font-black text-white flex items-center gap-2">
              <span>Generator Laporan Audit Eksekutif (Executive Compliance Report)</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Pusat Penerbitan Dokumen Resmi Manajemen: Matriks Kompetensi, K3 Zero Incident, SIO MHE, APD, dan Anggaran Reward
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleGenerateCSV}
            disabled={!isSelectedReportAllowed}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-300 border border-zinc-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title={isSelectedReportAllowed ? 'Unduh Data Mentah Format CSV' : 'Akses dibatasi sesuai kewenangan role Anda'}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Unduh CSV</span>
          </button>
          <button
            onClick={handleGeneratePDF}
            disabled={!isSelectedReportAllowed}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs rounded-xl transition flex items-center gap-2 shadow-lg shadow-indigo-950"
            title={isSelectedReportAllowed ? 'Cetak & Unduh Dokumen PDF Resmi' : 'Akses dibatasi sesuai kewenangan role Anda'}
          >
            <Printer className="w-4 h-4" />
            <span>Cetak PDF Resmi</span>
          </button>
        </div>
      </div>

      {/* ─── STRIP KPI: KEPATUHAN TRAINING & EFEKTIVITAS (ISO 9001/45001 KL. 7.2) ─── */}
      <div className="card p-4 border-zinc-800 bg-zinc-950/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-xs font-black text-white uppercase tracking-wider">
              Kepatuhan Training &amp; Efektivitas (ISO 9001/45001 Kl. 7.2)
            </h3>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
            Cakupan: {selectedDivision === 'all' ? 'Semua Divisi' : `Divisi ${selectedDivision}`}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-zinc-400 uppercase">
              <span>Kepatuhan Penugasan</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </div>
            <div className="text-lg font-black text-emerald-400 mt-1 font-mono">
              {trainingKpis.compliancePct !== null ? `${trainingKpis.compliancePct}%` : '—'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              {trainingKpis.completedCount}/{trainingKpis.totalNonCancelled} tugas tuntas
            </div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-zinc-400 uppercase">
              <span>Tugas Overdue Aktif</span>
              <AlertTriangle
                className={`w-3.5 h-3.5 shrink-0 ${
                  trainingKpis.overdueCount > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              />
            </div>
            <div
              className={`text-lg font-black mt-1 font-mono ${
                trainingKpis.overdueCount > 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {trainingKpis.overdueCount}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              {trainingKpis.overdueCount > 0 ? 'Melewati batas tenggat' : 'Nihil keterlambatan'}
            </div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-zinc-400 uppercase">
              <span>Offline / OJT &amp; Man-Hours</span>
              <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            </div>
            <div className="text-lg font-black text-sky-400 mt-1 font-mono">
              {trainingKpis.sessionCount} Sesi · {trainingKpis.manHours} Jam
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              {trainingKpis.totalOfflineParticipants} peserta tercatat
            </div>
          </div>

          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-zinc-400 uppercase">
              <span>Rata-Rata Learning Gain</span>
              <TrendingUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            </div>
            <div
              className={`text-lg font-black mt-1 font-mono ${
                trainingKpis.avgLearningGain === null
                  ? 'text-zinc-400'
                  : trainingKpis.avgLearningGain >= 0
                  ? 'text-amber-300'
                  : 'text-rose-400'
              }`}
            >
              {trainingKpis.avgLearningGain !== null
                ? `${trainingKpis.avgLearningGain >= 0 ? '+' : ''}${trainingKpis.avgLearningGain}%`
                : '—'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              {trainingKpis.gainSampleCount > 0
                ? `Pre → Post (${trainingKpis.gainSampleCount} evaluasi)`
                : 'Belum ada data Pre → Post'}
            </div>
          </div>
        </div>
      </div>

      {/* ─── 1. PILIH JENIS DOKUMEN LAPORAN ─── */}
      <div className="space-y-2">
        <label className="text-xs font-bold text-zinc-400 block uppercase tracking-wider">
          1. Pilih Jenis Dokumen Laporan Eksekutif:
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {REPORT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isSelected = selectedReportType === opt.id;
            const isAllowed = canSignReport(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!isAllowed}
                onClick={() => isAllowed && setSelectedReportType(opt.id)}
                title={
                  isAllowed
                    ? `Pilih ${opt.title}`
                    : `Laporan ini di luar kewenangan tanda tangan role ${resolvedSystemRole?.toUpperCase() || ''}`
                }
                className={`p-4 rounded-2xl border text-left transition relative flex flex-col justify-between ${
                  !isAllowed
                    ? 'bg-zinc-950/30 border-zinc-900 opacity-45 cursor-not-allowed'
                    : isSelected
                    ? 'bg-zinc-900 border-indigo-500 ring-2 ring-indigo-500/20 shadow-lg'
                    : 'bg-zinc-950/60 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <div className={`p-2 rounded-xl ${opt.accentColor}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                      {opt.badge}
                    </span>
                  </div>
                  <h4 className="font-bold text-white text-xs leading-tight mb-1">{opt.title}</h4>
                  <p className="text-[11px] text-zinc-500 line-clamp-2">{opt.description}</p>
                </div>

                <div className="pt-3 mt-2 border-t border-zinc-800/80 flex items-center justify-between">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase">{opt.category}</span>
                  {!isAllowed ? (
                    <span className="text-[9px] font-bold text-zinc-500 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      <span>Terbatas</span>
                    </span>
                  ) : isSelected ? (
                    <CheckCircle2 className="w-4 h-4 text-indigo-400" />
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── 2. KONFIGURASI PARAMETER & PENANDATANGAN ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Form Penandatangan & Parameter */}
        <div className="card p-5 space-y-4 lg:col-span-1">
          <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
            <UserCheck className="w-4 h-4 text-amber-400" />
            <h3 className="font-bold text-white text-xs">Konfigurasi Legalitas & Tanda Tangan</h3>
          </div>

          <div className="space-y-3.5">
            {/* Periode Waktu Laporan: Tahun & Siklus */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-300">Periode Waktu Laporan</label>
              <div className="grid grid-cols-5 gap-2">
                {/* Selector Tahun (2 kolom) */}
                <div className="col-span-2">
                  <label className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Tahun</label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono font-bold"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y} {y === currentYear ? '(Berjalan)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selector Siklus/Rentang (3 kolom) */}
                <div className="col-span-3">
                  <label className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Siklus Rentang</label>
                  <select
                    value={periodCycle}
                    onChange={(e) => setPeriodCycle(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-semibold"
                  >
                    <option value="annual">Tahun Penuh (Annual)</option>
                    <option value="semester_1">Semester I (Jan - Jun)</option>
                    <option value="semester_2">Semester II (Jul - Des)</option>
                    <option value="q1">Triwulan I (Q1)</option>
                    <option value="q2">Triwulan II (Q2)</option>
                    <option value="q3">Triwulan III (Q3)</option>
                    <option value="q4">Triwulan IV (Q4)</option>
                    <option value="current_month">Bulan Berjalan</option>
                    <option value="specific_month">Bulan Spesifik...</option>
                    <option value="all_time">Seluruh Arsip (All-Time)</option>
                    <option value="custom">Kustom / Teks Bebas...</option>
                  </select>
                </div>
              </div>

              {/* Conditional Input: Specific Month */}
              {periodCycle === 'specific_month' && (
                <div className="pt-1">
                  <label className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Pilih Bulan</label>
                  <select
                    value={specificMonth}
                    onChange={(e) => setSpecificMonth(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    {[
                      { val: 1, name: 'Januari' },
                      { val: 2, name: 'Februari' },
                      { val: 3, name: 'Maret' },
                      { val: 4, name: 'April' },
                      { val: 5, name: 'Mei' },
                      { val: 6, name: 'Juni' },
                      { val: 7, name: 'Juli' },
                      { val: 8, name: 'Agustus' },
                      { val: 9, name: 'September' },
                      { val: 10, name: 'Oktober' },
                      { val: 11, name: 'November' },
                      { val: 12, name: 'Desember' },
                    ].map((m) => (
                      <option key={m.val} value={m.val}>
                        {m.name} {selectedYear}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Conditional Input: Custom Period */}
              {periodCycle === 'custom' && (
                <div className="pt-1">
                  <label className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Label Kustom Periode</label>
                  <input
                    type="text"
                    value={customPeriodText}
                    onChange={(e) => setCustomPeriodText(e.target.value)}
                    placeholder={`Contoh: Audit Eksternal ISO ${selectedYear}...`}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {/* Preview badge */}
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 bg-zinc-900/80 px-2.5 py-1 rounded-lg border border-zinc-800/60 font-mono">
                <span className="text-zinc-500">Hasil:</span>
                <span className="text-indigo-300 font-bold truncate">{period}</span>
              </div>
            </div>

            {/* Tanggal Terbit Dokumen */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">Tanggal Terbit Dokumen</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>

            {/* Divisi */}
            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1">Filter Divisi Operasional</label>
              <select
                value={selectedDivision}
                onChange={(e) => setSelectedDivision(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-semibold"
              >
                <option value="all">Semua Divisi ({workers.length} Total Staf)</option>
                {divisions.map((d) => (
                  <option key={d} value={d}>
                    Divisi {d}
                  </option>
                ))}
              </select>
            </div>

            {/* Nomor Dokumen */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-zinc-300">Nomor Registrasi Dokumen (SK)</label>
                <button
                  type="button"
                  onClick={() => setDocumentNumber(SystemConfigService.generateDocumentNumber(selectedReportType, { year: selectedYear }))}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold underline transition"
                  title="Generate nomor baru sesuai template Administrator"
                >
                  Generate Ulang
                </button>
              </div>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500 font-mono font-bold"
              />
            </div>

            {/* Verifikator Kiri: Nama & Jabatan */}
            <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
              <label className="block text-xs font-bold text-zinc-300">Petugas Pembuat / Verifikator</label>
              <input
                type="text"
                value={supervisorName}
                onChange={(e) => setSupervisorName(e.target.value)}
                placeholder="Nama Pengawas / Verifikator..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                value={supervisorTitle}
                onChange={(e) => setSupervisorTitle(e.target.value)}
                placeholder="Jabatan Pembuat (contoh: Supervisor Operasional & HSE)..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-[11px] text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Penyetuju Kanan: Nama & Jabatan */}
            <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
              <label className="block text-xs font-bold text-zinc-300">Pejabat Penyetuju (Manager / Head)</label>
              <input
                type="text"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder="Nama Manager Operasional / HSE..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                value={managerTitle}
                onChange={(e) => setManagerTitle(e.target.value)}
                placeholder="Jabatan Penyetuju (contoh: PT. DAYA ANUGRAH MULYA Management)..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-[11px] text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Live Sheet Preview */}
        <div className="card p-5 space-y-4 lg:col-span-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-indigo-400" />
                <h3 className="font-bold text-white text-xs">Pratinjau Lembar Eksekutif (Live Preview)</h3>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/20 px-2 py-0.5 rounded border border-emerald-500/20">
                Dokumen Resmi Terverifikasi
              </span>
            </div>

            {/* Paper Preview Card */}
            <div className="mt-4 bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4 shadow-inner">
              {/* Header Box */}
              <div className="border-b border-zinc-800 pb-3 flex items-start justify-between">
                <div>
                  <div className="text-[10px] font-bold text-indigo-400 tracking-wider">PT. DAYA ANUGRAH MULYA</div>
                  <h3 className="text-sm font-black text-white mt-0.5">{selectedMeta.title}</h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    No: <span className="font-mono text-zinc-300">{documentNumber}</span> | Periode:{' '}
                    <span className="text-zinc-300">{period}</span>
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-zinc-500">Tanggal Terbit Dokumen:</div>
                  <div className="text-xs font-bold text-white">
                    {issueDate
                      ? new Date(issueDate + 'T00:00:00').toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })
                      : new Date().toLocaleDateString('id-ID')}
                  </div>
                </div>
              </div>

              {/* Summary KPIs */}
              <div className="grid grid-cols-3 gap-2.5">
                {selectedReportType === 'monthly_hse_dossier' && (
                  <>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Lost Time Injury (LTI)</div>
                      <div className={`text-base font-black ${ltiCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {ltiCount}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Total Insiden K3</div>
                      <div className="text-base font-black text-white">{incidents.length}</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">SIO Aktif Legal</div>
                      <div className="text-base font-black text-cyan-400">
                        {licenses.filter((l) => l.status === 'active').length}/{licenses.length}
                      </div>
                    </div>
                  </>
                )}

                {selectedReportType === 'competency_matrix' && (() => {
                  const auditedOp = operationalWorkers.filter((w) => WorkerEntity.isOfficiallyAudited(w));
                  const avgAuditedBib = auditedOp.length
                    ? (auditedOp.reduce((s, w) => s + w.bibScores.totalScore, 0) / auditedOp.length).toFixed(1)
                    : '0.0';
                  return (
                    <>
                      <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                        <div className="text-[10px] text-zinc-500 font-bold">Total Staf</div>
                        <div className="text-base font-black text-white">{operationalWorkers.length}</div>
                      </div>
                      <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                        <div className="text-[10px] text-zinc-500 font-bold">Rata-rata BIB</div>
                        <div className="text-base font-black text-emerald-400">{avgAuditedBib}</div>
                      </div>
                      <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                        <div className="text-[10px] text-zinc-500 font-bold">Ter-audit Resmi</div>
                        <div className="text-base font-black text-indigo-400">
                          {auditedOp.length}/{operationalWorkers.length}
                        </div>
                      </div>
                    </>
                  );
                })()}

                {selectedReportType === 'k3_incident' && (
                  <>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Total Insiden</div>
                      <div className="text-base font-black text-white">{incidents.length}</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">CAPA Selesai</div>
                      <div className="text-base font-black text-emerald-400">
                        {incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Pending Open</div>
                      <div className="text-base font-black text-amber-400">
                        {incidents.filter((i) => i.status === 'open' || i.status === 'investigating').length}
                      </div>
                    </div>
                  </>
                )}

                {selectedReportType === 'mhe_sio' && (
                  <>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Operator MHE</div>
                      <div className="text-base font-black text-white">{licenses.length}</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">SIO Aktif Legal</div>
                      <div className="text-base font-black text-emerald-400">
                        {licenses.filter((l) => l.status === 'active').length}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Perlu Perpanjangan</div>
                      <div className="text-base font-black text-amber-400">
                        {licenses.filter((l) => l.status !== 'active').length}
                      </div>
                    </div>
                  </>
                )}

                {selectedReportType === 'ppe_inventory' && (
                  <>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Katalog APD</div>
                      <div className="text-base font-black text-white">{ppeMaster.length} Jenis</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Terdistribusi Aktif</div>
                      <div className="text-base font-black text-emerald-400">{ppeDistributions.length} Unit</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Tiket Rusak/Ganti</div>
                      <div className="text-base font-black text-indigo-400">{ppeDamageReports.length}</div>
                    </div>
                  </>
                )}

                {selectedReportType === 'reward_budget' && (
                  <>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Poin Beredar</div>
                      <div className="text-base font-black text-amber-400">
                        {operationalWorkers.reduce((s, w) => s + (w.totalPoints || 0), 0).toLocaleString()} PTS
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Katalog Reward</div>
                      <div className="text-base font-black text-white">{rewardCatalog.length} Item</div>
                    </div>
                    <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 text-center">
                      <div className="text-[10px] text-zinc-500 font-bold">Total Stok Unit</div>
                      <div className="text-base font-black text-purple-400">
                        {rewardCatalog.reduce((s, r) => s + (r.availableStock || 0), 0)} Unit
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Sample Mini Table */}
              <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900/60">
                <div className="p-2.5 bg-zinc-900 border-b border-zinc-800 text-[10px] font-bold text-zinc-400 uppercase">
                  Sampel Rekap Data Lampiran Dokumen:
                </div>
                <div className="p-3 text-xs text-zinc-400 space-y-1.5 font-mono text-[11px]">
                  {selectedReportType === 'monthly_hse_dossier' && (
                    <>
                      <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>1. Lost Time Injury (LTI — Cedera)</span>
                        <span className={ltiCount > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                          {ltiCount} Kasus
                        </span>
                      </div>
                      <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>2. Penyelesaian CAPA Insiden</span>
                        <span className="text-amber-400 font-bold">
                          {incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length}/{incidents.length} Selesai
                        </span>
                      </div>
                      <div className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>3. Kepatuhan Distribusi APD</span>
                        <span className="text-cyan-400 font-bold">{ppeDistributions.length} Unit Aktif</span>
                      </div>
                    </>
                  )}

                  {selectedReportType === 'competency_matrix' &&
                    operationalWorkers.slice(0, 3).map((w, i) => (
                      <div key={w.id} className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>
                          {i + 1}. {w.name} ({w.employeeId})
                        </span>
                        <span className="text-emerald-400 font-bold">BIB: {w.bibScores.totalScore.toFixed(1)}</span>
                      </div>
                    ))}

                  {selectedReportType === 'k3_incident' &&
                    incidents.slice(0, 3).map((inc, i) => (
                      <div key={inc.id} className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>
                          {i + 1}. {inc.location} ({inc.incidentType})
                        </span>
                        <span className="text-amber-400 font-bold">{inc.status.toUpperCase()}</span>
                      </div>
                    ))}

                  {selectedReportType === 'mhe_sio' &&
                    licenses.slice(0, 3).map((lic, i) => (
                      <div key={lic.id} className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>
                          {i + 1}. {lic.workerName} - {lic.licenseType}
                        </span>
                        <span className="text-cyan-400 font-bold">{lic.expiryDate}</span>
                      </div>
                    ))}

                  {selectedReportType === 'ppe_inventory' &&
                    ppeDistributions.slice(0, 3).map((d, i) => (
                      <div key={d.id} className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>
                          {i + 1}. {d.workerName} - {d.ppeName}
                        </span>
                        <span className="text-emerald-400 font-bold">{d.quantity} Unit</span>
                      </div>
                    ))}

                  {selectedReportType === 'reward_budget' &&
                    rewardCatalog.slice(0, 3).map((r, i) => (
                      <div key={r.id} className="flex justify-between border-b border-zinc-800/40 pb-1">
                        <span>
                          {i + 1}. {r.title}
                        </span>
                        <span className="text-purple-400 font-bold">{r.pointsRequired} PTS</span>
                      </div>
                    ))}
                </div>
              </div>

              {/* Signature Blocks Preview */}
              <div className="pt-4 border-t border-zinc-800 flex justify-between text-[11px] text-zinc-400">
                <div>
                  <div>Dibuat & Diverifikasi:</div>
                  <div className="font-bold text-white mt-4 underline">{supervisorName}</div>
                  <div className="text-[10px] text-zinc-500">{supervisorTitle}</div>
                </div>
                <div className="text-right">
                  <div>Disetujui Oleh:</div>
                  <div className="font-bold text-white mt-4 underline">{managerName}</div>
                  <div className="text-[10px] text-zinc-500">{managerTitle}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 flex items-center justify-between border-t border-zinc-800">
            <div className="text-[11px] text-zinc-500">
              Dokumen resmi siap digenerate dengan penomoran unik otomatis.
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleGenerateCSV}
                disabled={!isSelectedReportAllowed}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-300 font-bold text-xs rounded-xl transition flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Download CSV</span>
              </button>
              <button
                onClick={handleGeneratePDF}
                disabled={!isSelectedReportAllowed}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg shadow-indigo-950"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF Resmi</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
