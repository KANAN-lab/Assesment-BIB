import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Navbar } from './components/Navbar';
import { lazyWithRetry } from './lib/lazyWithRetry';
const BibRadarChart = lazyWithRetry(() => import('./components/BibRadarChart').then(m => ({ default: m.BibRadarChart })));
const DailyQuestModal = lazyWithRetry(() => import('./components/DailyQuestModal').then(m => ({ default: m.DailyQuestModal })));
const ChecklistDetailModal = lazyWithRetry(() => import('./components/ChecklistDetailModal').then(m => ({ default: m.ChecklistDetailModal })));
const RewardMarketplace = lazyWithRetry(() => import('./components/RewardMarketplace').then(m => ({ default: m.RewardMarketplace })));
import { LeaderboardSection } from './components/LeaderboardSection';
const HandoverKanbanBoard = lazyWithRetry(() => import('./components/HandoverKanbanBoard').then(m => ({ default: m.HandoverKanbanBoard })));
const SupervisorConsole = lazyWithRetry(() => import('./components/SupervisorConsole').then(m => ({ default: m.SupervisorConsole })));
const HseConsole = lazyWithRetry(() => import('./components/HseConsole').then(m => ({ default: m.HseConsole })));
const GaConsole = lazyWithRetry(() => import('./components/GaConsole').then(m => ({ default: m.GaConsole })));
const HrConsole = lazyWithRetry(() => import('./components/HrConsole').then(m => ({ default: m.HrConsole })));
import { LoginModal } from './components/LoginModal';
const CompetencyAuditModal = lazyWithRetry(() => import('./components/CompetencyAuditModal').then(m => ({ default: m.CompetencyAuditModal })));
const AdminConsole = lazyWithRetry(() => import('./components/AdminConsole').then(m => ({ default: m.AdminConsole })));
const ProfilePictureModal = lazyWithRetry(() => import('./components/ProfilePictureModal').then(m => ({ default: m.ProfilePictureModal })));
const ScoreHistoryChart = lazyWithRetry(() => import('./components/ScoreHistoryChart').then(m => ({ default: m.ScoreHistoryChart })));
import { TierUpToast } from './components/TierUpToast';
import { FirstTimePasswordModal } from './components/FirstTimePasswordModal';
import { LazySkeletonBoundary } from './components/LazySkeletonBoundary';
import { WorkerAvatar } from './components/WorkerAvatar';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { BadgeShowcase } from './components/BadgeShowcase';
const IncidentReportModal = lazyWithRetry(() => import('./components/IncidentReportModal').then(m => ({ default: m.IncidentReportModal })));
const SopLibraryModal = lazyWithRetry(() => import('./components/SopLibraryModal').then(m => ({ default: m.SopLibraryModal })));
const OnboardingModal = lazyWithRetry(() => import('./components/OnboardingModal').then(m => ({ default: m.OnboardingModal })));
import { PerformanceSummaryCard } from './components/PerformanceSummaryCard';
const WorkerCompetencyModal = lazyWithRetry(() => import('./components/WorkerCompetencyModal').then(m => ({ default: m.WorkerCompetencyModal })));
const BibScoreInfoModal = lazyWithRetry(() => import('./components/BibScoreInfoModal').then(m => ({ default: m.BibScoreInfoModal })));
const AuditReportCardModal = lazyWithRetry(() => import('./components/AuditReportCardModal').then(m => ({ default: m.AuditReportCardModal })));
import type { AuditSessionSaveMeta } from './components/CompetencyAuditModal';
import {
  recordCompetencyAuditSession,
  fetchWorkerAuditSessions,
  toWibNoonIso,
  shouldUpdateLiveProfileForAudit,
  formatBackdateAuditNote,
} from './lib/auditSessionService';
import { DataMaintenanceService } from './lib/dataMaintenanceService';
import { syncWorkerAutoBehavior } from './lib/bibBehaviorService';
const WorkerIncidentHistory = lazyWithRetry(() => import('./components/WorkerIncidentHistory').then(m => ({ default: m.WorkerIncidentHistory })));
const KudoWall = lazyWithRetry(() => import('./components/KudoWall').then(m => ({ default: m.KudoWall })));
import { IsoComplianceBanner } from './components/IsoComplianceBanner';
const KudoModal = lazyWithRetry(() => import('./components/KudoModal').then(m => ({ default: m.KudoModal })));
const ShiftHandoverModal = lazyWithRetry(() => import('./components/ShiftHandoverModal').then(m => ({ default: m.ShiftHandoverModal })));
const AcknowledgeHandoverModal = lazyWithRetry(() => import('./components/AcknowledgeHandoverModal').then(m => ({ default: m.AcknowledgeHandoverModal })));
const KaizenSubmissionModal = lazyWithRetry(() => import('./components/KaizenSubmissionModal').then(m => ({ default: m.KaizenSubmissionModal })));
const WorkerHistoryCenterModal = lazyWithRetry(() => import('./components/WorkerHistoryCenterModal').then(m => ({ default: m.WorkerHistoryCenterModal })));
const WorkerDigitalIdModal = lazyWithRetry(() => import('./components/WorkerDigitalIdModal').then(m => ({ default: m.WorkerDigitalIdModal })));
const WorkerSioUploadModal = lazyWithRetry(() => import('./components/WorkerSioUploadModal').then(m => ({ default: m.WorkerSioUploadModal })));
const OfflineQueueDrawer = lazyWithRetry(() => import('./components/OfflineQueueDrawer').then(m => ({ default: m.OfflineQueueDrawer })));
import { ShiftHandoverEntity } from './types/handover';
import { HandoverManager } from './lib/handoverService';
import { LicenseService } from './lib/licenseService';
import { DisciplinaryService } from './lib/disciplinaryService';
import { MheLicenseEntity } from './types/license';
import { OfflineQueueManager } from './lib/offlineQueueManager';


import {
  fetchWorkerById,
  fetchWorkerByUserId,
  fetchWorkerByEmployeeId,
  fetchAllWorkers,
  fetchLeaderboard,
  fetchRewardCatalog,
  createRewardCatalogItem,
  updateRewardCatalogItem,
  restockRewardCatalogItem,
  resetAllMonthlyRewardQuotas,
  deleteRewardCatalogItem,
  fetchRedemptionHistory,
  fulfillRedemption,
  completeWorkerQuiz,
  completeWorkerChecklist,
  insertRedemption,
  supervisorAuditWorker,
  signOutUser,
  fetchWorkerCompetencyScores,
  saveWorkerCompetencyScores,
  updateWorkerAvatar,
  updateWorkerStatus,
  checkAndResetDailyActivity,
  fetchScoreHistory,
  insertScoreHistory,
  fetchAnnouncements,
  fetchWorkerBadges,
  fetchAllBadges,
  checkAndAwardBadges,
  logActivity,
  checkLoginRateLimit,
  logLoginAttempt,
  verifyWorkerSessionServerSide,
} from './lib/supabaseService';
import { supabase } from './lib/supabaseClient';
import { AtomicTransactionManager } from './lib/atomicService';
import { cleanExistingLocalStorageQuota } from './lib/storageSanitizer';
import { AuthSessionService } from './lib/authSessionService';
import { getTodayWibDateString } from './lib/dateUtils';

import { WorkerProfile, RewardItem, RewardHistory, AuditInput, LeaderboardEntry, ScoreHistoryEntry, TierType, Announcement, WorkerBadge, Badge, IncidentReport, SystemRole, CompetencyAuditSession } from './types/assessment';
import { RoleEntity } from './domain/RoleEntity';
import { WorkerEntity } from './domain/WorkerEntity';
import { SystemConfigService } from './domain/SystemConfigService';
import { NotificationEngine } from './domain/NotificationEngine';
import { PermissionService } from './domain/PermissionService';
import { TrainingAssignmentService } from './domain/TrainingAssignmentService';
import { WorkerTrainingAssignmentCard } from './components/WorkerTrainingAssignmentCard';
import { SwalService } from './domain/SwalService';

import { Zap, ShieldCheck, Flame, Coins, Trophy, CheckCircle2, AlertCircle, Loader2, Camera, ShieldAlert, BookOpen, Award, Sparkles, Lightbulb, History, QrCode, Truck } from 'lucide-react';

export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<SystemRole>('worker');

  // ── Core state ──
  const [currentWorker, setCurrentWorker] = useState<WorkerProfile | null>(null);
  const [allWorkers, setAllWorkers] = useState<WorkerProfile[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [rewardCatalog, setRewardCatalog] = useState<RewardItem[]>([]);
  const [redemptionHistory, setRedemptionHistory] = useState<RewardHistory[]>([]);
  const [scoreHistory, setScoreHistory] = useState<ScoreHistoryEntry[]>([]);
  const [tierUpData, setTierUpData] = useState<{ oldTier: TierType; newTier: TierType; pointsAwarded: number } | null>(null);

  // ── PRD §9 New State ──
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [workerBadges, setWorkerBadges] = useState<WorkerBadge[]>([]);
  const [allBadges, setAllBadges] = useState<Badge[]>([]);
  const [showIncidentModal, setShowIncidentModal] = useState(false);
  const [showCompetencyModal, setShowCompetencyModal] = useState(false);
  const [showSopModal, setShowSopModal] = useState(false);
  const [initialSopModuleCode, setInitialSopModuleCode] = useState<string | undefined>(undefined);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showKudoModal, setShowKudoModal] = useState(false);
  const [showShiftHandoverModal, setShowShiftHandoverModal] = useState(false);
  const [showKaizenModal, setShowKaizenModal] = useState(false);
  const [showHistoryCenterModal, setShowHistoryCenterModal] = useState(false);
  const [historyCenterInitialTab, setHistoryCenterInitialTab] = useState<'ledger' | 'audits' | 'kaizen' | 'incidents' | 'disciplinary' | 'handovers' | 'kudos' | 'rewards' | 'sop'>('ledger');
  const [workerAuditSessions, setWorkerAuditSessions] = useState<CompetencyAuditSession[]>([]);
  const [selectedAuditCard, setSelectedAuditCard] = useState<{
    session: CompetencyAuditSession;
    previous: CompetencyAuditSession | null;
  } | null>(null);
  const [showDigitalIdModal, setShowDigitalIdModal] = useState(false);
  const [showWorkerSioModal, setShowWorkerSioModal] = useState(false);
  const [showBibInfoModal, setShowBibInfoModal] = useState(false);
  const [workerLicense, setWorkerLicense] = useState<MheLicenseEntity | undefined>(() =>
    currentWorker ? LicenseService.getLicenseByWorkerId(currentWorker.id, currentWorker.employeeId) : undefined
  );

  useEffect(() => {
    const updateLic = () => {
      if (currentWorker) {
        setWorkerLicense(LicenseService.getLicenseByWorkerId(currentWorker.id, currentWorker.employeeId));
      } else {
        setWorkerLicense(undefined);
      }
    };
    updateLic();
    window.addEventListener('gappy_licenses_updated', updateLic);
    return () => {
      window.removeEventListener('gappy_licenses_updated', updateLic);
    };
  }, [currentWorker]);

  const isMheOperator = useMemo(() => {
    if (!currentWorker?.role) return false;
    const r = currentWorker.role.toLowerCase();
    return r.includes('forklift') || r.includes('reach truck') || r.includes('timbangan') || r.includes('mhe');
  }, [currentWorker?.role]);

  const [unacknowledgedHandovers, setUnacknowledgedHandovers] = useState<ShiftHandoverEntity[]>([]);
  const lastActiveRef = useRef<number>(Date.now());

  // ── Auth & UI state ──
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [, setConfigRevision] = useState(0);
  const hasLoadedWorkersRef = useRef(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showDailyQuizModal, setShowDailyQuizModal] = useState(false);
  const [showChecklistModal, setShowChecklistModal] = useState(false);
  const [showProfilePicModal, setShowProfilePicModal] = useState(false);

  // ── Competency Matrix Audit state (terisolasi dari radar pekerja yang sedang login) ──
  const [matrixAuditWorker, setMatrixAuditWorker] = useState<WorkerProfile | null>(null);
  const [matrixInitialScores, setMatrixInitialScores] = useState<Record<string, number>>({});
  const [auditModalInitialScores, setAuditModalInitialScores] = useState<Record<string, number>>({});

  // ── Auto-Clean Bloated Base64 Storage & Boot Cloud Sync (SYS-02, SYS-03) ──
  useEffect(() => {
    cleanExistingLocalStorageQuota();

    const handleConfigUpdate = () => setConfigRevision((v) => v + 1);
    window.addEventListener('gappy_config_updated', handleConfigUpdate);

    Promise.all([
      SystemConfigService.fetchRemoteConfig().catch(() => {}),
      NotificationEngine.fetchRoutingPolicyFromRemote().catch(() => {}),
      LicenseService.fetchLicensesFromSupabase()
        .then(() => {
          window.dispatchEvent(new CustomEvent('gappy_licenses_updated'));
        })
        .catch(() => {}),
      DisciplinaryService.fetchActionsFromSupabase().catch(() => {}),
    ]).catch(() => {});

    return () => {
      window.removeEventListener('gappy_config_updated', handleConfigUpdate);
    };
  }, []);

  // Track apakah boot awal sudah memiliki data worker (untuk membedakan fatal vs toast error)
  useEffect(() => {
    hasLoadedWorkersRef.current = allWorkers.length > 0;
  }, [allWorkers.length]);

  // Auto-dismiss toast error aksi harian setelah 5 detik
  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), 5000);
    return () => window.clearTimeout(timer);
  }, [actionError]);

  // ── Strict RBAC Enforcement Effect ──
  useEffect(() => {
    if (!currentWorker) return;
    const sysRole = RoleEntity.resolveSystemRole(currentWorker.role);
    if (!PermissionService.canAccessView(sysRole, activeView)) {
      setActiveView(sysRole);
    }
  }, [currentWorker, activeView]);

  // ── Load data for specific worker ──
  const loadDataForWorker = useCallback(async (workerId: string, initialWorker?: WorkerProfile) => {
    setLoading(true);
    setFatalError(null);
    try {
      const [worker, workers, lb, catalog, history, competencyScores, scoresHist] = await Promise.all([
        initialWorker ? Promise.resolve(initialWorker) : fetchWorkerById(workerId).catch(() => AuthSessionService.getCachedWorker()),
        fetchAllWorkers().catch(() => []),
        fetchLeaderboard().catch(() => []),
        fetchRewardCatalog().catch(() => []),
        fetchRedemptionHistory(workerId).catch(() => []),
        fetchWorkerCompetencyScores(workerId).catch(() => ({})),
        fetchScoreHistory(workerId).catch(() => []),
      ]);

      const effectiveWorker = worker || AuthSessionService.getCachedWorker();
      if (!effectiveWorker) throw new Error(`Worker dengan ID ${workerId} tidak ditemukan di database.`);

      if (
        effectiveWorker.status === 'pending_approval' ||
        effectiveWorker.status === 'rejected' ||
        effectiveWorker.status === 'inactive' ||
        effectiveWorker.status === 'resigned'
      ) {
        AuthSessionService.clearSession();
        setCurrentWorker(null);
        setShowLoginModal(true);
        throw new Error(
          effectiveWorker.status === 'resigned'
            ? `Akun (${effectiveWorker.name}) telah dinonaktifkan karena status Resign / Offboard. Akses login dihentikan.`
            : effectiveWorker.status === 'inactive'
            ? `Akun (${effectiveWorker.name}) saat ini dinonaktifkan oleh Administrator. Akses login dihentikan.`
            : effectiveWorker.status === 'pending_approval'
            ? `Akun (${effectiveWorker.name}) dengan peran "${effectiveWorker.role}" saat ini masih dalam status MENUNGGU PERSETUJUAN (Pending Approval) oleh Administrator.`
            : `Permohonan akses (${effectiveWorker.name}) [${effectiveWorker.role}] telah DITOLAK oleh Administrator.`
        );
      }

      // Check & reset daily activity if date has rolled over
      const wasReset = await checkAndResetDailyActivity(effectiveWorker.id, effectiveWorker.lastActivityDate).catch(() => false);
      if (wasReset) {
        effectiveWorker.dailyQuizCompleted = false;
        effectiveWorker.preShiftChecklistDone = false;
      }

      AuthSessionService.saveCachedWorker(effectiveWorker);
      hasLoadedWorkersRef.current = true;
      setCurrentWorker(effectiveWorker);
      setAllWorkers(workers.length > 0 ? workers : [effectiveWorker]);
      setLeaderboard(lb);
      setRewardCatalog(catalog);
      setRedemptionHistory(history);
      setMatrixInitialScores(competencyScores);
      setScoreHistory(scoresHist);

      // Muat arsip sesi penilaian resmi untuk grafik tren interaktif & kartu rapor pribadi
      fetchWorkerAuditSessions(effectiveWorker.id, { limit: 120 })
        .then((res) => setWorkerAuditSessions(res.sessions))
        .catch(() => {});

      // Load announcements & badges & unacknowledged handovers
      fetchAnnouncements(true).then(setAnnouncements).catch(() => {});
      fetchWorkerBadges(effectiveWorker.id).then(setWorkerBadges).catch(() => {});
      fetchAllBadges().then(setAllBadges).catch(() => {});
      HandoverManager.getUnacknowledgedHandovers(
        effectiveWorker.id,
        effectiveWorker.division,
        effectiveWorker.role
      ).then(setUnacknowledgedHandovers).catch(() => {});

      // Log login activity dengan deduplikasi sesi & 30-menit cooldown (Skema 1 & 2)
      const sessionKey = `bib_login_logged_${effectiveWorker.id}`;
      const lastLogged = sessionStorage.getItem(sessionKey);
      const now = Date.now();
      if (!lastLogged || (now - Number(lastLogged) > 30 * 60 * 1000)) {
        logActivity(effectiveWorker.id, effectiveWorker.name, 'login').catch(() => {});
        sessionStorage.setItem(sessionKey, String(now));
      }

      // Perbarui tanggal aktivitas terakhir langsung di tabel workers (Skema 2, zona waktu WIB)
      const todayStr = getTodayWibDateString();
      if (effectiveWorker.lastActivityDate !== todayStr) {
        Promise.resolve(supabase.from('workers').update({ last_activity_date: todayStr }).eq('id', effectiveWorker.id)).catch(() => {});
      }

      // Auto-show onboarding tour if first time
      if (localStorage.getItem('komar_onboarding_done') !== 'true') {
        setShowOnboarding(true);
      }

      // Auto-set view mode to match user's authorized role
      const sysRole = RoleEntity.resolveSystemRole(effectiveWorker.role);
      setActiveView(sysRole);

      setShowLoginModal(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal terhubung ke database.';
      if (!hasLoadedWorkersRef.current) {
        setFatalError(msg);
      } else {
        setActionError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Refresh data live secara senyap (tanpa setLoading(true) / tanpa me-reset tab aktif di konsol)
  const refreshLiveDataSilently = useCallback(async (workerId: string) => {
    try {
      const [worker, workers, lb, catalog, history, competencyScores, scoresHist, auditSess] = await Promise.all([
        fetchWorkerById(workerId).catch(() => null),
        fetchAllWorkers().catch(() => []),
        fetchLeaderboard().catch(() => []),
        fetchRewardCatalog().catch(() => []),
        fetchRedemptionHistory(workerId).catch(() => []),
        fetchWorkerCompetencyScores(workerId).catch(() => ({})),
        fetchScoreHistory(workerId).catch(() => []),
        fetchWorkerAuditSessions(workerId, { limit: 120 }).catch(() => ({ sessions: [], tableMissing: false })),
      ]);

      if (worker) {
        AuthSessionService.saveCachedWorker(worker);
        setCurrentWorker(worker);
      }
      if (workers.length > 0) setAllWorkers(workers);
      if (lb.length > 0) setLeaderboard(lb);
      if (catalog.length > 0) setRewardCatalog(catalog);
      setRedemptionHistory(history);
      setMatrixInitialScores(competencyScores);
      setScoreHistory(scoresHist);
      setWorkerAuditSessions(auditSess.sessions);
    } catch (err) {
      console.warn('[refreshLiveDataSilently] Warning:', err);
    }
  }, []);

  // ── Handle Logout Terpusat ──
  const handleLogout = useCallback(async () => {
    try {
      if (currentWorker) {
        sessionStorage.removeItem(`bib_login_logged_${currentWorker.id}`);
        await logActivity(currentWorker.id, currentWorker.name, 'logout').catch(() => {});
      }
      await signOutUser().catch(() => {});
    } catch (e) {
      console.warn('Logout error:', e);
    }
    AuthSessionService.clearSession();
    AuthSessionService.broadcastLogout();
    setCurrentWorker(null);
    setAnnouncements([]);
    setWorkerBadges([]);
    setUnacknowledgedHandovers([]);
    setShowLoginModal(true);
  }, [currentWorker]);

  const handleCloseKudoModal = useCallback(() => {
    setShowKudoModal(false);
  }, []);

  const handleCloseShiftHandoverModal = useCallback(() => {
    setShowShiftHandoverModal(false);
  }, []);

  const handleCloseKaizenModal = useCallback(() => {
    setShowKaizenModal(false);
  }, []);

  const handleCloseIncidentModal = useCallback(() => {
    setShowIncidentModal(false);
  }, []);

  const handleCloseDailyQuizModal = useCallback(() => {
    setShowDailyQuizModal(false);
  }, []);

  const handleCloseChecklistModal = useCallback(() => {
    setShowChecklistModal(false);
  }, []);

  const handleCloseProfilePicModal = useCallback(() => {
    setShowProfilePicModal(false);
  }, []);

  const handleCloseDigitalIdModal = useCallback(() => {
    setShowDigitalIdModal(false);
  }, []);

  const handleCloseWorkerSioModal = useCallback(() => {
    setShowWorkerSioModal(false);
  }, []);

  const handleCloseHistoryCenterModal = useCallback(() => {
    setShowHistoryCenterModal(false);
  }, []);

  const handleCloseCompetencyModal = useCallback(() => {
    setShowCompetencyModal(false);
  }, []);

  const handleOpenAssignedSop = useCallback((moduleCode: string) => {
    setInitialSopModuleCode(moduleCode);
    setShowSopModal(true);
  }, []);

  const handleCloseSopModal = useCallback(() => {
    setShowSopModal(false);
    setInitialSopModuleCode(undefined);
  }, []);

  const handleCloseMatrixAuditModal = useCallback(() => {
    setMatrixAuditWorker(null);
  }, []);

  // ── Multi-Tab Cross-Tab Auth Synchronization ──
  useEffect(() => {
    const unsubscribe = AuthSessionService.onAuthChange((action, workerId) => {
      if (action === 'logout') {
        if (currentWorker) {
          setCurrentWorker(null);
          setAnnouncements([]);
          setWorkerBadges([]);
          setUnacknowledgedHandovers([]);
          setShowLoginModal(true);
        }
      } else if (action === 'login' && workerId) {
        if (!currentWorker || currentWorker.id !== workerId) {
          loadDataForWorker(workerId);
        }
      }
    });

    return () => unsubscribe();
  }, [currentWorker, loadDataForWorker]);

  // ── Session Expiry Timer (Kiosk: 30 menit, Personal: 8 jam tidak aktif → auto logout) ──
  useEffect(() => {
    if (!currentWorker) return;
    const updateActivity = () => { lastActiveRef.current = Date.now(); };
    window.addEventListener('click', updateActivity);
    window.addEventListener('keydown', updateActivity);

    const isShared = AuthSessionService.isSharedDeviceMode();
    const maxIdleMs = isShared ? 30 * 60 * 1000 : 8 * 60 * 60 * 1000;

    const expireCheck = setInterval(() => {
      const idleMs = Date.now() - lastActiveRef.current;
      if (idleMs > maxIdleMs) {
        const reason = isShared ? 'Kiosk Mode timeout (30m idle)' : 'Session expired (8h idle)';
        logActivity(currentWorker.id, currentWorker.name, 'logout', reason).catch(() => {});
        handleLogout();
      }
    }, 60 * 1000); // cek setiap 1 menit

    return () => {
      window.removeEventListener('click', updateActivity);
      window.removeEventListener('keydown', updateActivity);
      clearInterval(expireCheck);
    };
  }, [currentWorker, handleLogout]);

  // ── Auto background sync for all unified offline queue when network returns ──
  useEffect(() => {
    const handleOnline = () => {
      OfflineQueueManager.forceSyncAll().then((summary: { synced: number; failed: number }) => {
        if (summary.synced > 0) {
          console.log(`[OfflineSync] Berhasil mensinkronkan ${summary.synced} transaksi offline ke server.`);
        }
      }).catch((err: any) => {
        console.warn('[OfflineSync] Gagal sinkronisasi otomatis latar belakang:', err);
      });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // ── Auto-Sync Realtime Pengumuman Tim (Lintas View & Cross-Tab Broadcast) ──
  useEffect(() => {
    const refreshAnnouncements = () => {
      fetchAnnouncements(true).then(setAnnouncements).catch(() => {});
    };

    refreshAnnouncements();

    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('gappy_announcements_channel') : null;
    if (bc) {
      bc.onmessage = () => refreshAnnouncements();
    }

    window.addEventListener('gappy_announcement_updated', refreshAnnouncements);
    window.addEventListener('storage', refreshAnnouncements);

    return () => {
      if (bc) bc.close();
      window.removeEventListener('gappy_announcement_updated', refreshAnnouncements);
      window.removeEventListener('storage', refreshAnnouncements);
    };
  }, []);

  // ── Auto Sync Effect: Tarik poin & data worker terbaru dari Supabase berkala (30s) ──
  useEffect(() => {
    if (!currentWorker) return;

    const syncWorkerData = async () => {
      // Jeda sinkronisasi berkala jika ADA MODAL APAPUN yang sedang dibuka oleh user agar interaksi/input form tidak terganggu
      const isAnyModalOpen = Boolean(
        showHistoryCenterModal ||
        showShiftHandoverModal ||
        showKudoModal ||
        showKaizenModal ||
        showIncidentModal ||
        showDailyQuizModal ||
        showChecklistModal ||
        showProfilePicModal ||
        showDigitalIdModal ||
        showWorkerSioModal ||
        showBibInfoModal ||
        selectedAuditCard !== null ||
        showCompetencyModal ||
        showSopModal ||
        matrixAuditWorker
      );
      if (isAnyModalOpen) return;

      try {
        const [updatedWorker, updatedWorkers, updatedLb] = await Promise.all([
          fetchWorkerById(currentWorker.id).catch(() => null),
          fetchAllWorkers().catch(() => []),
          fetchLeaderboard().catch(() => []),
        ]);

        if (updatedWorker) {
          // Real-time Revocation Guard
          if (
            updatedWorker.status === 'inactive' ||
            updatedWorker.status === 'rejected' ||
            updatedWorker.status === 'pending_approval' ||
            updatedWorker.status === 'resigned'
          ) {
            setActionError(
              updatedWorker.status === 'resigned'
                ? 'Status akun Anda telah diubah menjadi Resign / Offboard oleh Administrator. Sesi diakhiri.'
                : updatedWorker.status === 'inactive'
                ? 'Akses akun Anda telah dinonaktifkan oleh Administrator. Sesi diakhiri.'
                : 'Status otorisasi akun Anda telah diubah oleh Administrator. Sesi diakhiri.'
            );
            handleLogout();
            return;
          }

          setCurrentWorker((prev) => {
            if (!prev) return updatedWorker;
            if (
              prev.totalPoints !== updatedWorker.totalPoints ||
              prev.operationalPoints !== updatedWorker.operationalPoints ||
              prev.prestigePoints !== updatedWorker.prestigePoints ||
              prev.tier !== updatedWorker.tier ||
              prev.streakDays !== updatedWorker.streakDays ||
              prev.dailyQuizCompleted !== updatedWorker.dailyQuizCompleted ||
              prev.preShiftChecklistDone !== updatedWorker.preShiftChecklistDone ||
              prev.name !== updatedWorker.name ||
              prev.avatar !== updatedWorker.avatar ||
              prev.role !== updatedWorker.role ||
              prev.status !== updatedWorker.status ||
              prev.bibScores.behavior !== updatedWorker.bibScores.behavior ||
              prev.bibScores.integrity !== updatedWorker.bibScores.integrity ||
              prev.bibScores.benchmark !== updatedWorker.bibScores.benchmark ||
              prev.bibScores.totalScore !== updatedWorker.bibScores.totalScore
            ) {
              AuthSessionService.saveCachedWorker(updatedWorker);
              return updatedWorker;
            }
            return prev;
          });
        }

        // Cek kesamaan allWorkers (termasuk skor BIB & skor audit matriks) agar audit dari perangkat lain tersinkron otomatis
        const isAuditMapEqual = (
          a?: Record<string, number>,
          b?: Record<string, number>
        ): boolean => {
          const keysA = a ? Object.keys(a) : [];
          const keysB = b ? Object.keys(b) : [];
          if (keysA.length !== keysB.length) return false;
          for (const k of keysA) {
            if (a![k] !== b![k]) return false;
          }
          return true;
        };

        if (updatedWorkers.length > 0) {
          setAllWorkers((prev) => {
            if (
              prev.length === updatedWorkers.length &&
              prev.every((w, i) => {
                const u = updatedWorkers[i];
                return (
                  u &&
                  w.id === u.id &&
                  w.totalPoints === u.totalPoints &&
                  w.operationalPoints === u.operationalPoints &&
                  w.prestigePoints === u.prestigePoints &&
                  w.status === u.status &&
                  w.name === u.name &&
                  w.tier === u.tier &&
                  w.bibScores.behavior === u.bibScores.behavior &&
                  w.bibScores.integrity === u.bibScores.integrity &&
                  w.bibScores.benchmark === u.bibScores.benchmark &&
                  w.bibScores.totalScore === u.bibScores.totalScore &&
                  isAuditMapEqual(w.competencyAuditScores, u.competencyAuditScores)
                );
              })
            ) {
              return prev; // data identik, pertahankan referensi state lama
            }
            return updatedWorkers;
          });

          // Sinkronkan juga Radar Kompetensi pegawai yang sedang login (termasuk saat skor direset ke kosong)
          const updatedSelf = updatedWorkers.find((w) => w.id === currentWorker.id);
          if (updatedSelf) {
            const nextScores = updatedSelf.competencyAuditScores ?? {};
            setMatrixInitialScores((prev) =>
              isAuditMapEqual(prev, nextScores) ? prev : nextScores
            );
          }
        }

        // Cek kesamaan leaderboard sebelum update state (termasuk totalScore BIB)
        if (updatedLb.length > 0) {
          setLeaderboard((prev) => {
            if (
              prev.length === updatedLb.length &&
              prev.every((item, i) => {
                const u = updatedLb[i];
                return (
                  u &&
                  item.workerId === u.workerId &&
                  item.totalPoints === u.totalPoints &&
                  item.rank === u.rank &&
                  item.totalScore === u.totalScore
                );
              })
            ) {
              return prev; // data identik, pertahankan referensi state lama
            }
            return updatedLb;
          });
        }

        // Sinkronisasi riwayat reward berkala
        if (currentWorker?.id) {
          const updatedHist = await fetchRedemptionHistory(currentWorker.id).catch(() => []);
          if (updatedHist.length > 0) {
            setRedemptionHistory((prev) => {
              if (
                prev.length === updatedHist.length &&
                prev.every((h, i) => h.id === updatedHist[i]?.id && h.status === updatedHist[i]?.status)
              ) {
                return prev;
              }
              return updatedHist;
            });
          }
        }
      } catch {
        // silent sync
      }
    };

    const interval = setInterval(syncWorkerData, 30000);
    return () => clearInterval(interval);
  }, [
    currentWorker,
    handleLogout,
    showHistoryCenterModal,
    showShiftHandoverModal,
    showKudoModal,
    showKaizenModal,
    showIncidentModal,
    showDailyQuizModal,
    showChecklistModal,
    showProfilePicModal,
    showDigitalIdModal,
    showWorkerSioModal,
    showCompetencyModal,
    showSopModal,
    matrixAuditWorker,
  ]);

  // Listen for real-time points_awarded events to update local React state instantly
  useEffect(() => {
    const handlePointsAwarded = (e: Event) => {
      const customEvt = e as CustomEvent;
      const {
        workerId,
        employeeId,
        newTotalPoints,
        newOperationalPoints,
        newPrestigePoints,
        pointsEarned,
        deductedOperational,
        deductedPrestige,
        walletType,
      } = customEvt.detail || {};

      if (currentWorker && (currentWorker.id === workerId || currentWorker.employeeId === employeeId || currentWorker.id === employeeId)) {
        setCurrentWorker((prev) => {
          if (!prev) return null;
          const updatedPts = typeof newTotalPoints === 'number'
            ? newTotalPoints
            : Math.max(0, prev.totalPoints + (typeof pointsEarned === 'number' ? pointsEarned : 0));

          const prevOp = prev.operationalPoints ?? 0;
          const prevPr = prev.prestigePoints ?? Math.max(0, prev.totalPoints - prevOp);

          let op = typeof newOperationalPoints === 'number' ? newOperationalPoints : prevOp;
          let pr = typeof newPrestigePoints === 'number' ? newPrestigePoints : prevPr;

          if (typeof newOperationalPoints !== 'number') {
            if (typeof deductedOperational === 'number') {
              op = Math.max(0, op - deductedOperational);
            } else if (walletType === 'operational' && typeof pointsEarned === 'number') {
              op = Math.max(0, op + pointsEarned);
            }
          }

          if (typeof newPrestigePoints !== 'number') {
            if (typeof deductedPrestige === 'number') {
              pr = Math.max(0, pr - deductedPrestige);
            } else if (walletType === 'prestige' && typeof pointsEarned === 'number') {
              pr = Math.max(0, pr + pointsEarned);
            }
          }

          return {
            ...prev,
            totalPoints: updatedPts,
            operationalPoints: op,
            prestigePoints: pr,
            tier: WorkerEntity.calculateTier(updatedPts),
          };
        });
      }
    };

    window.addEventListener('gappy_points_awarded', handlePointsAwarded);
    return () => window.removeEventListener('gappy_points_awarded', handlePointsAwarded);
  }, [currentWorker]);

  // Listen for real-time redemption stage & cancellation events to sync status
  useEffect(() => {
    const handleRedemptionCancelled = (e: Event) => {
      const customEvt = e as CustomEvent;
      const { redemptionId } = customEvt.detail || {};
      if (redemptionId) {
        setRedemptionHistory((prev) =>
          prev.map((r) => (r.id === redemptionId ? { ...r, status: 'cancelled' } : r))
        );
      }
    };

    const handleStageUpdate = (e: Event) => {
      const customEvt = e as CustomEvent;
      const { redemptionId, status } = customEvt.detail || {};
      if (redemptionId && status) {
        setRedemptionHistory((prev) =>
          prev.map((r) => (r.id === redemptionId ? { ...r, status } : r))
        );
      }
    };

    window.addEventListener('gappy_redemption_cancelled', handleRedemptionCancelled);
    window.addEventListener('gappy_redemption_stage_updated', handleStageUpdate);
    return () => {
      window.removeEventListener('gappy_redemption_cancelled', handleRedemptionCancelled);
      window.removeEventListener('gappy_redemption_stage_updated', handleStageUpdate);
    };
  }, []);

  // Initial load with session restoration & offline resilience fallback
  useEffect(() => {
    const initApp = async () => {
      try {
        // 1. Primary: Restore saved worker session from localStorage (dengan validasi sesi server-side)
        const savedWorkerId = localStorage.getItem('komar_active_worker_id');
        if (savedWorkerId) {
          const sessionStatus = await verifyWorkerSessionServerSide(
            savedWorkerId,
            AuthSessionService.getSessionToken() ?? ''
          );
          if (sessionStatus === 'invalid') {
            AuthSessionService.clearSession();
            setCurrentWorker(null);
            setShowLoginModal(true);
            const workers = await fetchAllWorkers().catch(() => []);
            setAllWorkers(workers);
            setLoading(false);
            return;
          }

          const savedWorker = await fetchWorkerById(savedWorkerId).catch(() => null);
          if (savedWorker) {
            await loadDataForWorker(savedWorker.id, savedWorker);
            return;
          }
          // Offline fallback jika jaringan terputus / area dead-zone gudang
          const cachedWorker = AuthSessionService.getCachedWorker();
          if (cachedWorker && (cachedWorker.id === savedWorkerId || cachedWorker.employeeId === savedWorkerId)) {
            setCurrentWorker(cachedWorker);
            setAllWorkers([cachedWorker]);
            const sysRole = RoleEntity.resolveSystemRole(cachedWorker.role);
            setActiveView(sysRole);
            setLoading(false);
            setShowLoginModal(false);
            return;
          }
        }

        // 2. Secondary: Restore from Supabase Auth session if linked
        const { data: { session } } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        if (session?.user) {
          const linkedWorker = await fetchWorkerByUserId(session.user.id).catch(() => null);
          if (linkedWorker) {
            await loadDataForWorker(linkedWorker.id, linkedWorker);
            return;
          }
        }

        // 2.5 Fallback cache: If session exists in cache and device is offline
        const cachedWorker = AuthSessionService.getCachedWorker();
        if (cachedWorker && !navigator.onLine) {
          setCurrentWorker(cachedWorker);
          setAllWorkers([cachedWorker]);
          const sysRole = RoleEntity.resolveSystemRole(cachedWorker.role);
          setActiveView(sysRole);
          setLoading(false);
          setShowLoginModal(false);
          return;
        }

        // 3. Fallback: Fetch worker list for LoginModal
        const workers = await fetchAllWorkers().catch(() => []);
        setAllWorkers(workers);
        setLoading(false);
      } catch (err) {
        // Cek apakah ada cache profil lokal sebelum menampilkan error koneksi gagal
        const cachedWorker = AuthSessionService.getCachedWorker();
        if (cachedWorker) {
          setCurrentWorker(cachedWorker);
          setAllWorkers([cachedWorker]);
          const sysRole = RoleEntity.resolveSystemRole(cachedWorker.role);
          setActiveView(sysRole);
          setLoading(false);
          setShowLoginModal(false);
        } else {
          setFatalError('Gagal menginisialisasi aplikasi.');
          setLoading(false);
        }
      }
    };

    initApp();
  }, [loadDataForWorker]);

  // ── Realtime Data Subscription ──
  useEffect(() => {
    const channel = supabase
      .channel('komar-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'workers' },
        () => {
          fetchLeaderboard().then(setLeaderboard).catch(console.warn);
          fetchAllWorkers().then(setAllWorkers).catch(console.warn);
          if (currentWorker?.id) {
            fetchWorkerById(currentWorker.id).then((updated) => {
              if (updated) {
                if (
                  updated.status === 'inactive' ||
                  updated.status === 'rejected' ||
                  updated.status === 'pending_approval' ||
                  updated.status === 'resigned'
                ) {
                  setActionError('Akses akun Anda telah dinonaktifkan atau berstatus Resign oleh Administrator. Sesi diakhiri.');
                  handleLogout();
                } else {
                  setCurrentWorker(updated);
                  AuthSessionService.saveCachedWorker(updated);
                }
              }
            }).catch(console.warn);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reward_catalog' },
        () => {
          fetchRewardCatalog().then(setRewardCatalog).catch(console.warn);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'announcements' },
        () => {
          fetchAnnouncements(true).then(setAnnouncements).catch(console.warn);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentWorker?.id, handleLogout]);

  // Profile Picture Update
  const handleSaveAvatar = async (newAvatarUrl: string) => {
    if (!currentWorker) return;
    const oldAvatar = currentWorker.avatar;
    
    // Optimistic update
    setCurrentWorker(prev => prev ? { ...prev, avatar: newAvatarUrl } : null);
    setAllWorkers(prev => prev.map(w => w.id === currentWorker.id ? { ...w, avatar: newAvatarUrl } : w));
    setLeaderboard(prev => prev.map(e => e.workerId === currentWorker.id ? { ...e, avatar: newAvatarUrl } : e));

    try {
      await updateWorkerAvatar(currentWorker.id, newAvatarUrl);
    } catch (err) {
      // Rollback on error
      setCurrentWorker(prev => prev ? { ...prev, avatar: oldAvatar } : null);
    }
  };

  // Supervisor Approvals
  const handleApproveWorker = async (workerId: string) => {
    try {
      await updateWorkerStatus(workerId, 'active');
      const updated = await fetchAllWorkers();
      setAllWorkers(updated);
    } catch (err) {
      setActionError('Gagal menyetujui pendaftaran supervisor.');
    }
  };

  const handleRejectWorker = async (workerId: string) => {
    try {
      await updateWorkerStatus(workerId, 'rejected');
      const updated = await fetchAllWorkers();
      setAllWorkers(updated);
    } catch (err) {
      setActionError('Gagal menolak pendaftaran.');
    }
  };

  // Daily Quiz Complete
  const handleCompleteQuiz = async (basePoints: number) => {
    if (!currentWorker || currentWorker.dailyQuizCompleted) return;

    const oldWorker = { ...currentWorker };
    const oldOp = currentWorker.operationalPoints ?? 0;

    // Tandai selesai terlebih dulu untuk mencegah klik ganda; poin disinkronkan dari respon server
    setCurrentWorker((prev) =>
      prev
        ? {
            ...prev,
            dailyQuizCompleted: true,
          }
        : null
    );

    try {
      const res = await completeWorkerQuiz(currentWorker.id, basePoints);
      const earned = res?.pointsEarned || 0;
      const serverTotal =
        typeof (res as any)?.newTotalPoints === 'number'
          ? (res as any).newTotalPoints
          : oldWorker.totalPoints + earned;
      const serverOp =
        typeof (res as any)?.newOperationalPoints === 'number'
          ? (res as any).newOperationalPoints
          : oldOp + earned;
      const resolvedTier = res?.newTier || WorkerEntity.calculateTier(serverTotal);

      if (earned > 0 && oldWorker.tier !== resolvedTier) {
        setTierUpData({ oldTier: oldWorker.tier, newTier: resolvedTier, pointsAwarded: earned });
      }

      setCurrentWorker((prev) =>
        prev
          ? {
              ...prev,
              dailyQuizCompleted: true,
              totalPoints: serverTotal,
              operationalPoints: serverOp,
              tier: resolvedTier,
            }
          : null
      );

      const syncedBeh = await syncWorkerAutoBehavior(currentWorker).catch(() => null);
      if (syncedBeh) {
        setCurrentWorker((prev) =>
          prev
            ? { ...prev, bibScores: { ...prev.bibScores, behavior: syncedBeh.behavior, totalScore: syncedBeh.totalScore } }
            : null
        );
      }
      // Insert score history snapshot
      await insertScoreHistory(currentWorker.id, syncedBeh?.totalScore ?? currentWorker.bibScores.totalScore, serverTotal).catch(() => {});
      const [lb, scoresHist] = await Promise.all([
        fetchLeaderboard(),
        fetchScoreHistory(currentWorker.id).catch(() => []),
      ]);
      setLeaderboard(lb);
      setScoreHistory(scoresHist);
    } catch (err) {
      setCurrentWorker(oldWorker);
      setActionError('Gagal menyinkronkan poin kuis ke server.');
    }
  };

  // Pre-Shift Checklist Complete
  const handleCompleteChecklist = async () => {
    if (!currentWorker || currentWorker.preShiftChecklistDone) return;

    const basePoints = SystemConfigService.getConfig().preShiftRewardPoints;
    const oldWorker = { ...currentWorker };
    const oldOp = currentWorker.operationalPoints ?? 0;
    const optimisticStreak = currentWorker.streakDays + 1;

    // Jangan menambah poin optimistik secara terpisah agar tidak double-count dengan event gappy_points_awarded
    setCurrentWorker((prev) =>
      prev
        ? {
            ...prev,
            preShiftChecklistDone: true,
            streakDays: optimisticStreak,
          }
        : null
    );

    try {
      const res = await completeWorkerChecklist(currentWorker.id, basePoints);
      const earned = res?.pointsEarned || 0;
      const serverTotal =
        typeof (res as any)?.newTotalPoints === 'number'
          ? (res as any).newTotalPoints
          : oldWorker.totalPoints + earned;
      const serverOp =
        typeof (res as any)?.newOperationalPoints === 'number'
          ? (res as any).newOperationalPoints
          : oldOp + earned;
      const resolvedStreak = res?.newStreak ?? optimisticStreak;
      const resolvedTier = res?.newTier || WorkerEntity.calculateTier(serverTotal);

      if (earned > 0 && oldWorker.tier !== resolvedTier) {
        setTierUpData({ oldTier: oldWorker.tier, newTier: resolvedTier, pointsAwarded: earned });
      }

      setCurrentWorker((prev) =>
        prev
          ? {
              ...prev,
              preShiftChecklistDone: true,
              streakDays: resolvedStreak,
              totalPoints: serverTotal,
              operationalPoints: serverOp,
              tier: resolvedTier,
            }
          : null
      );

      const syncedBeh = await syncWorkerAutoBehavior(currentWorker).catch(() => null);
      if (syncedBeh) {
        setCurrentWorker((prev) =>
          prev
            ? { ...prev, bibScores: { ...prev.bibScores, behavior: syncedBeh.behavior, totalScore: syncedBeh.totalScore } }
            : null
        );
      }
      await insertScoreHistory(currentWorker.id, syncedBeh?.totalScore ?? currentWorker.bibScores.totalScore, serverTotal).catch(() => {});
      const [lb, scoresHist] = await Promise.all([
        fetchLeaderboard(),
        fetchScoreHistory(currentWorker.id).catch(() => []),
      ]);
      setLeaderboard(lb);
      setScoreHistory(scoresHist);
    } catch (err) {
      setCurrentWorker(oldWorker);
      setActionError('Gagal menyinkronkan checklist safety ke server.');
    }
  };

  // Redeem Reward (Atomic ACID Transaction)
  const handleRedeemReward = async (item: RewardItem, _fallbackCode: string) => {
    if (!currentWorker) return;

    const baseOp = currentWorker.operationalPoints ?? 0;
    const basePr = currentWorker.prestigePoints ?? Math.max(0, currentWorker.totalPoints - baseOp);

    try {
      const result = await AtomicTransactionManager.redeemRewardAtomically(currentWorker.id, item.id);

      setCurrentWorker((prev) => {
        if (!prev) return null;
        const opDeducted =
          typeof result.deductedOperational === 'number' ? result.deductedOperational : undefined;
        const prDeducted =
          typeof result.deductedPrestige === 'number' ? result.deductedPrestige : undefined;

        return {
          ...prev,
          totalPoints: result.remainingPoints,
          operationalPoints:
            opDeducted !== undefined ? Math.max(0, baseOp - opDeducted) : prev.operationalPoints,
          prestigePoints:
            prDeducted !== undefined ? Math.max(0, basePr - prDeducted) : prev.prestigePoints,
          tier: WorkerEntity.calculateTier(result.remainingPoints),
        };
      });

      const [updatedCatalog, updatedHistory] = await Promise.all([
        fetchRewardCatalog(),
        fetchRedemptionHistory(currentWorker.id),
      ]);
      setRewardCatalog(updatedCatalog);
      setRedemptionHistory(updatedHistory);

      return result;
    } catch (err: any) {
      const msg = err.message || 'Gagal melakukan penukaran reward.';
      setActionError(msg);
      throw err;
    }
  };

  // Fulfill Redemption (Admin / Supervisor)
  const handleFulfillRedemption = async (redemptionId: string) => {
    if (!currentWorker) return;
    try {
      await fulfillRedemption(redemptionId, currentWorker.id);
      const updatedHistory = await fetchRedemptionHistory(currentWorker.id);
      setRedemptionHistory(updatedHistory);
    } catch (err: any) {
      setActionError(err.message || 'Gagal menandai penyerahan voucher.');
      throw err;
    }
  };

  // Admin Reward Catalog Actions
  const handleCreateReward = async (itemData: Omit<RewardItem, 'id'>) => {
    try {
      await createRewardCatalogItem(itemData);
      const updatedCatalog = await fetchRewardCatalog();
      setRewardCatalog(updatedCatalog);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat reward item.';
      setActionError(msg);
    }
  };

  const handleUpdateReward = async (rewardId: string, updates: Partial<Omit<RewardItem, 'id'>>) => {
    try {
      await updateRewardCatalogItem(rewardId, updates);
      const updatedCatalog = await fetchRewardCatalog();
      setRewardCatalog(updatedCatalog);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memperbarui reward item.';
      setActionError(msg);
    }
  };

  const handleRestockReward = async (rewardId: string, addStock: number) => {
    try {
      await restockRewardCatalogItem(rewardId, addStock);
      const updatedCatalog = await fetchRewardCatalog();
      setRewardCatalog(updatedCatalog);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengisi stok reward item.';
      setActionError(msg);
    }
  };

  const handleDeleteReward = async (rewardId: string) => {
    try {
      await deleteRewardCatalogItem(rewardId);
      const updatedCatalog = await fetchRewardCatalog();
      setRewardCatalog(updatedCatalog);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus reward item.';
      setActionError(msg);
    }
  };

  const handleResetMonthlyQuota = async () => {
    try {
      await resetAllMonthlyRewardQuotas();
      const updatedCatalog = await fetchRewardCatalog();
      setRewardCatalog(updatedCatalog);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mereset kuota bulanan.';
      setActionError(msg);
    }
  };

  // Supervisor score update
  const handleUpdateWorkerScore = async (auditData: AuditInput) => {
    try {
      await supervisorAuditWorker(auditData);
      const updatedWorkers = await fetchAllWorkers();
      setAllWorkers(updatedWorkers);

      const newBibTotal = WorkerEntity.calculateBibTotal(auditData.behaviorScore, auditData.integrityScore, auditData.benchmarkScore);
      const auditedWorker = updatedWorkers.find((w) => w.id === auditData.workerId);
      if (auditedWorker) {
        await insertScoreHistory(auditData.workerId, newBibTotal, auditedWorker.totalPoints).catch(() => {});
      }

      if (currentWorker && currentWorker.id === auditData.workerId) {
        const refreshedWorker = updatedWorkers.find((w) => w.id === auditData.workerId);
        if (refreshedWorker) setCurrentWorker(refreshedWorker);
        const scoresHist = await fetchScoreHistory(currentWorker.id).catch(() => []);
        setScoreHistory(scoresHist);
      }

      const lb = await fetchLeaderboard();
      setLeaderboard(lb);
    } catch (err) {
      setActionError('Gagal memperbarui skor evaluasi supervisor.');
    }
  };

  // Open Matrix Audit modal — muat skor asli pekerja target TERLEBIH DAHULU sebelum mount modal
  const handleOpenMatrixAudit = async (worker: WorkerProfile) => {
    const freshScores = await fetchWorkerCompetencyScores(worker.id).catch(
      () => worker.competencyAuditScores || {}
    );
    setAuditModalInitialScores(freshScores);
    setMatrixAuditWorker(worker);
  };

  // Save Matrix Audit scores (termasuk jalur Audit Backdate khusus System Administrator ber-OTP)
  const handleSaveMatrixScores = async (
    scores: Record<string, number>,
    calculatedBehavior: number,
    calculatedBenchmark: number,
    calculatedIntegrity?: number,
    integrityDetail?: string,
    auditMeta?: AuditSessionSaveMeta
  ): Promise<boolean> => {
    if (!matrixAuditWorker) return false;
    const workerId = matrixAuditWorker.id;
    const targetWorker = matrixAuditWorker;

    const todayWib = getTodayWibDateString();
    const rawBackdate = auditMeta?.backdateDate?.trim();
    const isBackdated = Boolean(rawBackdate && rawBackdate !== todayWib);
    const isSuperuserActor = Boolean(
      currentWorker && RoleEntity.isSystemAdmin(currentWorker)
    );

    const effIntegrity =
      typeof calculatedIntegrity === 'number' && !isNaN(calculatedIntegrity)
        ? Math.max(0, Math.min(100, Math.round(calculatedIntegrity)))
        : Number(targetWorker.bibScores?.integrity ?? 0);
    const effBibTotal = WorkerEntity.calculateBibTotal(
      calculatedBehavior,
      effIntegrity,
      calculatedBenchmark
    );

    if (isBackdated && rawBackdate) {
      // 1. Validasi otorisasi & verifikasi ulang kunci server-side (tidak percaya state browser semata)
      if (!isSuperuserActor) {
        throw new Error('Hanya System Administrator (Superuser) yang diizinkan melakukan Audit Backdate.');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawBackdate) || rawBackdate >= todayWib) {
        throw new Error('Tanggal Audit Backdate harus berupa tanggal lampau sebelum hari ini (WIB).');
      }
      const backdateReason = (auditMeta?.backdateReason || '').trim();
      if (backdateReason.length < 3) {
        throw new Error('Alasan Audit Backdate wajib diisi (minimal 3 karakter).');
      }

      const lockStatus = await DataMaintenanceService.getBackdateStatus();
      if (!lockStatus.active) {
        throw new Error(
          'Mode Audit Backdate sedang terkunci atau masa berlakunya sudah habis. Minta OTP ulang di menu Aturan & Config System.'
        );
      }

      const auditedAtIso = toWibNoonIso(rawBackdate);
      const { sessions: existingSessions, tableMissing } = await fetchWorkerAuditSessions(workerId, { limit: 1 });
      if (tableMissing) {
        throw new Error(
          'Tabel arsip competency_audit_sessions belum tersedia di Supabase. Jalankan sql/migration_audit_sessions.sql terlebih dahulu.'
        );
      }

      const latestSession = existingSessions[0] || null;
      const shouldUpdateLive = shouldUpdateLiveProfileForAudit({
        isBackdated: true,
        targetAuditedAtIso: auditedAtIso,
        latestExistingAuditedAtIso: latestSession?.auditedAt ?? null,
        workerAlreadyOfficiallyAudited: WorkerEntity.isOfficiallyAudited(targetWorker),
      });

      const backdateNotes = formatBackdateAuditNote({
        backdateDate: rawBackdate,
        backdateReason,
        enteredOnWibDate: todayWib,
        supervisorNotes: auditMeta?.supervisorNotes,
      });

      const savedSession = await recordCompetencyAuditSession({
        worker: targetWorker,
        auditorId: currentWorker?.id,
        auditorName: currentWorker ? `${currentWorker.name} (${currentWorker.role})` : 'System Administrator',
        bibBehavior: calculatedBehavior,
        bibIntegrity: effIntegrity,
        bibBenchmark: calculatedBenchmark,
        bibTotalScore: effBibTotal,
        matrixScoreAchieved: auditMeta?.matrixScoreAchieved ?? 0,
        matrixScoreMax: auditMeta?.matrixScoreMax ?? 0,
        matrixPercentage: auditMeta?.matrixPercentage ?? calculatedBehavior,
        integrityRatings: auditMeta?.integrityRatings ?? null,
        activeSanctionPenalty: auditMeta?.activeSanctionPenalty ?? 0,
        integrityNotes: integrityDetail,
        categorySummaries: auditMeta?.categorySummaries ?? null,
        itemScores: scores,
        supervisorNotes: backdateNotes,
        auditedAtIso,
        throwOnError: true,
      });

      if (!savedSession) {
        throw new Error('Gagal menyimpan arsip Audit Backdate ke server. Coba lagi.');
      }

      if (shouldUpdateLive) {
        await saveWorkerCompetencyScores(
          workerId,
          scores,
          calculatedBehavior,
          calculatedBenchmark,
          calculatedIntegrity,
          integrityDetail,
          { skipActivityLog: true }
        );
      }

      await insertScoreHistory(workerId, effBibTotal, targetWorker.totalPoints, auditedAtIso).catch(() => {});
      await logActivity(
        workerId,
        targetWorker.name,
        'competency_audit_backdate',
        `[BACKDATE ${rawBackdate}] BIB ${effBibTotal.toFixed(1)} (B:${calculatedBehavior} I:${effIntegrity} Bn:${calculatedBenchmark}) oleh ${currentWorker?.name || 'System Administrator'} — Alasan: ${backdateReason}${
          shouldUpdateLive ? ' · Profil aktif ikut disinkronkan' : ' · Profil aktif tetap utuh (arsip lampau saja)'
        }`
      ).catch(() => {});

      try {
        localStorage.removeItem(`bib_competency_audit_draft_${workerId}`);
      } catch {}

      try {
        if (currentWorker && currentWorker.id === workerId) {
          setWorkerAuditSessions((prev) =>
            [savedSession, ...prev].sort(
              (a, b) => new Date(b.auditedAt).getTime() - new Date(a.auditedAt).getTime()
            )
          );
        }
        if (shouldUpdateLive) {
          const updatedWorkers = await fetchAllWorkers();
          setAllWorkers(updatedWorkers);
          const refreshed = updatedWorkers.find((w) => w.id === workerId);
          if (currentWorker && currentWorker.id === workerId && refreshed) {
            setCurrentWorker(refreshed);
            setMatrixInitialScores(scores);
          }
          const lb = await fetchLeaderboard();
          setLeaderboard(lb);
        }
      } catch (refreshErr) {
        console.warn('[handleSaveMatrixScores:backdate] Non-blocking post-save refresh warning:', refreshErr);
      }

      setMatrixAuditWorker(null);
      SwalService.alert({
        title: 'Audit Backdate Tersimpan',
        text: shouldUpdateLive
          ? `Arsip penilaian ${targetWorker.name} untuk tanggal ${rawBackdate} (periode ${rawBackdate.slice(0, 7)}) tersimpan dengan skor BIB ${effBibTotal.toFixed(1)} dan disinkronkan sebagai nilai terbaru pekerja.`
          : `Arsip penilaian ${targetWorker.name} untuk tanggal ${rawBackdate} (periode ${rawBackdate.slice(0, 7)}) tersimpan dengan skor BIB ${effBibTotal.toFixed(1)}. Skor aktif pekerja saat ini tetap utuh karena sudah terdapat audit yang lebih baru.`,
        icon: 'success',
      }).catch(() => {});
      return true;
    }

    try {
      await saveWorkerCompetencyScores(
        workerId,
        scores,
        calculatedBehavior,
        calculatedBenchmark,
        calculatedIntegrity,
        integrityDetail
      );

      // Rekam snapshot arsip sesi audit resmi (non-blocking, aman walau tabel belum dimigrasi)
      recordCompetencyAuditSession({
        worker: targetWorker,
        auditorId: currentWorker?.id,
        auditorName: currentWorker ? `${currentWorker.name} (${currentWorker.role})` : 'Pengawas Operasional',
        bibBehavior: calculatedBehavior,
        bibIntegrity: effIntegrity,
        bibBenchmark: calculatedBenchmark,
        bibTotalScore: effBibTotal,
        matrixScoreAchieved: auditMeta?.matrixScoreAchieved ?? 0,
        matrixScoreMax: auditMeta?.matrixScoreMax ?? 0,
        matrixPercentage: auditMeta?.matrixPercentage ?? calculatedBehavior,
        integrityRatings: auditMeta?.integrityRatings ?? null,
        activeSanctionPenalty: auditMeta?.activeSanctionPenalty ?? 0,
        integrityNotes: integrityDetail,
        categorySummaries: auditMeta?.categorySummaries ?? null,
        itemScores: scores,
        supervisorNotes: auditMeta?.supervisorNotes,
      }).then((savedSession) => {
        if (savedSession && currentWorker && currentWorker.id === workerId) {
          setWorkerAuditSessions((prev) => [savedSession, ...prev]);
        }
      }).catch(() => {});

      // Bersihkan draft audit lokal begitu penyimpanan ke server sukses
      try {
        localStorage.removeItem(`bib_competency_audit_draft_${workerId}`);
      } catch {}

      // Auto-Recommend SOP Training (Opsi B: Otomatis jika nilai < 75%)
      TrainingAssignmentService.evaluateAndAutoAssign(
        targetWorker,
        scores,
        currentWorker ? `${currentWorker.name} (${currentWorker.role})` : 'Supervisor Logistik'
      ).then((assignments) => {
        if (assignments && assignments.length > 0) {
          SwalService.alert({
            title: 'Tugas Re-Training Diterbitkan Otomatis',
            text: `Sistem mendeteksi ${assignments.length} kategori kompetensi di bawah target standar (< 75%). Modul SOP K3 wajib telah otomatis ditugaskan ke profil ${targetWorker.name} dengan batas waktu pengerjaan 7 hari kalender.`,
            icon: 'info',
          }).catch(() => {});
        }
      }).catch((err) => {
        console.warn('[AutoTrainingDispatcher] Non-blocking warning:', err);
      });

      // Refresh data pasca simpan secara terisolasi agar error refresh tidak membatalkan status sukses simpan
      try {
        const updatedWorkers = await fetchAllWorkers();
        setAllWorkers(updatedWorkers);

        const refreshed = updatedWorkers.find((w) => w.id === workerId);
        if (refreshed) {
          await insertScoreHistory(workerId, refreshed.bibScores.totalScore, refreshed.totalPoints).catch(() => {});
        }

        if (currentWorker && currentWorker.id === workerId) {
          if (refreshed) setCurrentWorker(refreshed);
          setMatrixInitialScores(scores);
          const scoresHist = await fetchScoreHistory(currentWorker.id).catch(() => []);
          setScoreHistory(scoresHist);
        }

        const lb = await fetchLeaderboard();
        setLeaderboard(lb);
      } catch (refreshErr) {
        console.warn('[handleSaveMatrixScores] Non-blocking post-save refresh warning:', refreshErr);
      }

      setMatrixAuditWorker(null);
      return true;
    } catch (err) {
      setActionError('Gagal menyimpan audit matriks kompetensi.');
      return false;
    }
  };

  // ── Loading & Error states ──

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 p-8 max-w-7xl mx-auto flex items-center justify-center">
        <LazySkeletonBoundary isLoading={true} type="dashboard">
          <div />
        </LazySkeletonBoundary>
      </div>
    );
  }

  if (fatalError && allWorkers.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 px-4">
        <div className="max-w-md w-full bg-zinc-900 border border-rose-500/30 rounded-2xl p-8 text-center">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-4" />
          <h2 className="text-white font-bold text-base mb-2">Koneksi Gagal</h2>
          <p className="text-zinc-400 text-sm mb-6">{fatalError ?? 'Terjadi kesalahan.'}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => {
                const retryId = currentWorker?.id || localStorage.getItem('komar_active_worker_id');
                if (retryId) {
                  setFatalError(null);
                  loadDataForWorker(retryId);
                } else {
                  setFatalError(null);
                  setShowLoginModal(true);
                }
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition shadow-lg shadow-emerald-900/30"
            >
              Coba Lagi
            </button>
            <button
              onClick={() => {
                setFatalError(null);
                setCurrentWorker(null);
                setShowLoginModal(true);
              }}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold px-5 py-2.5 rounded-xl text-sm transition"
            >
              Kembali ke Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (showLoginModal || !currentWorker) {
    return (
      <>
        {actionError && (
          <div
            role="alert"
            className="fixed bottom-4 right-4 z-[9999] max-w-md bg-rose-950/95 border border-rose-500/50 text-rose-100 text-xs px-4 py-3 rounded-xl shadow-2xl flex items-start gap-2.5 animate-fade-in"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed">{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Tutup pesan error"
              className="ml-1 text-rose-300 hover:text-white font-bold shrink-0 px-1"
            >
              ✕
            </button>
          </div>
        )}
        <LoginModal
          onLoginSuccess={async (worker, isSharedDevice) => {
            AuthSessionService.saveCachedWorker(worker);
            AuthSessionService.setSharedDeviceMode(isSharedDevice);
            AuthSessionService.broadcastLogin(worker.id);
            await loadDataForWorker(worker.id, worker);
          }}
        />
      </>
    );
  }

  // ── Main render ──
  const userSystemRole: SystemRole = RoleEntity.resolveSystemRole(currentWorker.role);

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">

      {/* Action Error Toast (non-fatal, auto-dismiss 5 detik) */}
      {actionError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[9999] max-w-md bg-rose-950/95 border border-rose-500/50 text-rose-100 text-xs px-4 py-3 rounded-xl shadow-2xl flex items-start gap-2.5 animate-fade-in"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="flex-1 leading-relaxed">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Tutup pesan error"
            className="ml-1 text-rose-300 hover:text-white font-bold shrink-0 px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Navigation */}
      <Navbar
        currentWorker={currentWorker}
        activeView={activeView}
        setActiveView={setActiveView}
        onOpenDailyQuiz={() => setShowDailyQuizModal(true)}
        onOpenProfilePicModal={() => setShowProfilePicModal(true)}
        onOpenSopLibrary={() => setShowSopModal(true)}
        onOpenOnboarding={() => setShowOnboarding(true)}
        onLogout={handleLogout}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">

        {/* Global Broadcast Announcement Banner (Tampil di semua view: Worker, Supervisor, Admin) */}
        {announcements.length > 0 && (
          <div className="mb-6">
            <AnnouncementBanner announcements={announcements} />
          </div>
        )}

        {activeView === 'worker' ? (
          <div className="space-y-6 animate-fade-in">

            {/* Worker Profile & Action Command Banner */}
            <div className="card-elevated p-4 sm:p-5 lg:p-6 border border-zinc-800/90 bg-gradient-to-br from-zinc-900/95 via-zinc-950 to-zinc-900/80 shadow-2xl relative overflow-hidden">
              {/* Subtle ambient accent */}
              <div className="absolute top-0 right-0 -mr-24 -mt-24 w-80 h-80 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />

              {/* TOP ROW: Profile Identity (Left) + KPI Vital Stats Strip (Right) */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-zinc-800/80 relative z-10">
                {/* Identity Block */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="relative shrink-0 group cursor-pointer"
                    onClick={() => setShowProfilePicModal(true)}
                    title="Klik untuk ganti foto profil"
                  >
                    <WorkerAvatar
                      src={currentWorker.avatar}
                      name={currentWorker.name}
                      className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl ring-2 ring-zinc-700/80 group-hover:ring-emerald-500 transition shadow-lg"
                    />
                    <div className="absolute inset-0 bg-black/50 rounded-2xl opacity-0 group-hover:opacity-100 flex items-center justify-center transition backdrop-blur-xs">
                      <Camera className="w-4 h-4 text-white" />
                    </div>
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-amber-500 rounded-lg flex items-center justify-center shadow-md">
                      <Trophy className="w-3 h-3 text-zinc-950" />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h1 className="text-base sm:text-lg font-black text-white truncate tracking-tight">
                        {currentWorker.name}
                      </h1>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1"
                        style={SystemConfigService.getTierBadgeStyle(currentWorker.tier)}
                      >
                        <span>{SystemConfigService.getTierByName(currentWorker.tier)?.icon || '🔰'}</span>
                        <span>{currentWorker.tier}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono mt-0.5 flex-wrap">
                      <span>NIP: <strong className="text-zinc-300 font-bold">{currentWorker.employeeId}</strong></span>
                      <span className="text-zinc-600">•</span>
                      {currentWorker.name.trim().toLowerCase() !== currentWorker.role.trim().toLowerCase() && (
                        <>
                          <span className="text-zinc-300 font-sans">{currentWorker.role}</span>
                          <span className="text-zinc-600">•</span>
                        </>
                      )}
                      <span className="font-sans">Divisi: <strong className="text-zinc-300 font-semibold">{currentWorker.division}</strong></span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setShowDigitalIdModal(true)}
                        className="px-2.5 py-1 bg-cyan-950/60 hover:bg-cyan-900/80 border border-cyan-500/40 rounded-lg text-[10px] font-bold text-cyan-300 flex items-center gap-1.5 transition shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                        title="Tampilkan Kartu ID & QR Code SIO Digital"
                      >
                        <QrCode className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Kartu ID & SIO Digital</span>
                      </button>

                      {/* Shortcut Unggah SIO Mandiri jika Operator MHE belum memiliki SIO atau Expired */}
                      {isMheOperator && (!workerLicense || workerLicense.status === 'expired' || workerLicense.status === 'expiring_soon') && (
                        <button
                          type="button"
                          onClick={() => setShowWorkerSioModal(true)}
                          className="px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-lg text-[10px] font-bold text-amber-300 flex items-center gap-1.5 transition shadow-sm animate-pulse hover:scale-[1.02] active:scale-[0.98]"
                          title={`Unggah Lisensi SIO Mandiri via AI Scan & raih reward +${SystemConfigService.getConfig().sioRegisteredRewardPoints || 100} PTS`}
                        >
                          <Truck className="w-3.5 h-3.5 text-amber-400" />
                          <span>{workerLicense ? 'Perbarui SIO' : `Unggah SIO (+${SystemConfigService.getConfig().sioRegisteredRewardPoints || 100} PTS)`}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: 3 KPI Vital Stats Strip */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full lg:w-auto shrink-0">
                  <div className="bg-zinc-900/90 border border-zinc-800 px-3.5 py-2 sm:py-2.5 rounded-xl text-center lg:text-left flex flex-col lg:flex-row items-center gap-2 lg:gap-3 min-w-[95px] sm:min-w-[115px]">
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                      <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">Streak</div>
                      <div className="text-xs sm:text-sm font-black text-amber-300 leading-tight">
                        {currentWorker.streakDays} <span className="text-[10px] font-normal text-zinc-500">Hari</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onClick={() => {
                      setHistoryCenterInitialTab('ledger');
                      setShowHistoryCenterModal(true);
                    }}
                    className="bg-zinc-900/90 border border-zinc-800 hover:border-emerald-500/50 hover:bg-zinc-850 cursor-pointer transition px-3.5 py-2 sm:py-2.5 rounded-xl text-center lg:text-left flex flex-col lg:flex-row items-center gap-2 lg:gap-3 min-w-[95px] sm:min-w-[115px] group"
                    title="Klik untuk membuka Buku Kas & Mutasi Poin saya"
                  >
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 group-hover:bg-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0 transition">
                      <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider group-hover:text-emerald-400 transition flex items-center gap-1">
                        <span>Poin</span>
                        <span className="text-[8px] bg-emerald-950/80 text-emerald-300 px-1 rounded border border-emerald-800/60 hidden sm:inline">Mutasi</span>
                      </div>
                      <div className="text-xs sm:text-sm font-black text-emerald-400 leading-tight">
                        {currentWorker.totalPoints.toLocaleString()} <span className="text-[10px] font-normal text-zinc-500">PTS</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowBibInfoModal(true)}
                    className="bg-zinc-900/90 border border-zinc-800 hover:border-purple-500/50 hover:bg-zinc-850 cursor-pointer transition px-3.5 py-2 sm:py-2.5 rounded-xl text-center lg:text-left flex flex-col lg:flex-row items-center gap-2 lg:gap-3 min-w-[95px] sm:min-w-[115px] group"
                    title="Klik untuk melihat arti Skor BIB & rumus perhitungannya"
                  >
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-purple-500/10 border border-purple-500/20 group-hover:bg-purple-500/20 flex items-center justify-center text-purple-400 shrink-0 transition">
                      <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider group-hover:text-purple-300 transition flex items-center justify-center lg:justify-start gap-1">
                        <span>Skor BIB</span>
                        <span className="text-[8px] bg-purple-950/80 text-purple-300 px-1 rounded border border-purple-800/60 hidden sm:inline">Rumus</span>
                      </div>
                      <div className="text-xs sm:text-sm font-black text-white leading-tight">
                        {currentWorker.bibScores.totalScore.toFixed(1)} <span className="text-[10px] font-normal text-zinc-500">/ 100</span>
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* BOTTOM ROW: Action Command Hub (Clean Symmetrical Grid) */}
              <div className="pt-3.5 relative z-10">
                <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Zap className="w-3 h-3 text-zinc-400" />
                  <span>Aksi Cepat & Kepatuhan Operasional</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                  {/* 1. Kuis Safety */}
                  <button
                    onClick={() => setShowDailyQuizModal(true)}
                    disabled={currentWorker.dailyQuizCompleted}
                    className={`h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-sm ${
                      currentWorker.dailyQuizCompleted
                        ? 'bg-zinc-900/80 border border-zinc-800 text-zinc-500 cursor-default'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40 hover:scale-[1.02] active:scale-[0.98]'
                    }`}
                  >
                    <Zap className={`w-3.5 h-3.5 shrink-0 ${currentWorker.dailyQuizCompleted ? 'text-zinc-600' : 'text-emerald-100'}`} />
                    <span className="truncate">
                      {currentWorker.dailyQuizCompleted
                        ? 'Kuis Selesai'
                        : `Kuis Safety +${SystemConfigService.getConfig().dailyQuizRewardPoints}`}
                    </span>
                    {currentWorker.dailyQuizCompleted && <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />}
                  </button>

                  {/* 2. Pre-Shift */}
                  <button
                    onClick={() => setShowChecklistModal(true)}
                    disabled={currentWorker.preShiftChecklistDone}
                    className={`h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-sm ${
                      currentWorker.preShiftChecklistDone
                        ? 'bg-zinc-900/80 border border-zinc-800 text-zinc-500 cursor-default'
                        : 'bg-zinc-900 hover:bg-zinc-850 border border-cyan-500/50 text-cyan-300 hover:scale-[1.02] active:scale-[0.98]'
                    }`}
                  >
                    <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${currentWorker.preShiftChecklistDone ? 'text-zinc-600' : 'text-cyan-400'}`} />
                    <span className="truncate">
                      {currentWorker.preShiftChecklistDone
                        ? 'Checklist OK'
                        : `Pre-Shift +${SystemConfigService.getConfig().preShiftRewardPoints}`}
                    </span>
                    {currentWorker.preShiftChecklistDone && <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />}
                  </button>

                  {/* 3. SOP Micro-Deck */}
                  <button
                    onClick={() => setShowSopModal(true)}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-purple-500/40 text-purple-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Buka Pustaka SOP Micro-Deck & K3 Academy"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                    <span className="truncate">SOP Deck</span>
                  </button>

                  {/* 4. Lapor Insiden K3 */}
                  <button
                    onClick={() => setShowIncidentModal(true)}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-orange-500/40 text-orange-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Laporkan Insiden / Near-Miss K3 Logistik"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    <span className="truncate">Lapor Insiden</span>
                  </button>

                  {/* 5. Beri Kudo */}
                  <button
                    onClick={() => setShowKudoModal(true)}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-sky-500/40 text-sky-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Kirim Apresiasi ke Rekan Kerja"
                  >
                    <Award className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">Beri Kudo</span>
                  </button>

                  {/* 6. Serah Terima Shift */}
                  <button
                    onClick={() => setShowShiftHandoverModal(true)}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-indigo-500/40 text-indigo-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Catat Serah Terima (Handover) Antar Shift"
                  >
                    <AlertCircle className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">Serah Terima</span>
                  </button>

                  {/* 7. Kaizen Inovasi */}
                  <button
                    onClick={() => setShowKaizenModal(true)}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-amber-500/40 text-amber-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Ajukan Ide Kaizen & Raih Reward Poin!"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Kaizen</span>
                  </button>

                  {/* 8. Riwayat & Arsip */}
                  <button
                    onClick={() => {
                      setHistoryCenterInitialTab('ledger');
                      setShowHistoryCenterModal(true);
                    }}
                    className="h-10 sm:h-11 px-2.5 rounded-xl font-bold text-xs bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 text-zinc-300 transition flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                    title="Pusat Riwayat Terpadu: Mutasi Poin, Kaizen, Insiden, Handover, Kudo, & Reward"
                  >
                    <History className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">Riwayat</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Shift Handover Kanban Board */}
            <div className="mb-6">
              <React.Suspense fallback={<div className="card h-44 animate-pulse bg-zinc-900/50 border-zinc-800/60" />}>
                <HandoverKanbanBoard
                  currentWorkerId={currentWorker.id}
                  currentWorkerName={currentWorker.name}
                  currentWorkerRole={currentWorker.role}
                  currentWorkerDivision={currentWorker.division}
                  allWorkers={allWorkers}
                  onHandoverAcknowledged={(handoverId) => {
                    setUnacknowledgedHandovers((prev) => prev.filter((h) => h.id !== handoverId));
                  }}
                />
              </React.Suspense>
            </div>

            {/* Alert Penugasan Re-Training Mandatori Kompetensi K3 */}
            <WorkerTrainingAssignmentCard
              workerId={currentWorker.id}
              onOpenSopModule={handleOpenAssignedSop}
            />

            {/* Target & Performance Summary Card */}
            <PerformanceSummaryCard
              worker={currentWorker}
              onOpenCompetencyModal={() => setShowCompetencyModal(true)}
            />

            {/* Grid: Radar BIB & Leaderboard */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <React.Suspense fallback={<div className="card h-80 animate-pulse bg-zinc-900/50 border-zinc-800/60" />}>
                <BibRadarChart worker={currentWorker} competencyScores={matrixInitialScores} />
              </React.Suspense>
              <LeaderboardSection entries={leaderboard} currentWorkerId={currentWorker.id} />
            </div>

            {/* Score History Trend Chart (Klik titik tren / tanggal -> Kartu Hasil Penilaian) */}
            <React.Suspense fallback={<div className="card h-56 animate-pulse bg-zinc-900/50 border-zinc-800/60" />}>
              <ScoreHistoryChart
                history={scoreHistory}
                currentBibScore={currentWorker.bibScores.totalScore}
                auditSessions={workerAuditSessions}
                onSelectSession={(session, previous) =>
                  setSelectedAuditCard({ session, previous: previous ?? null })
                }
                onOpenFullAuditHistory={() => {
                  setHistoryCenterInitialTab('audits');
                  setShowHistoryCenterModal(true);
                }}
              />
            </React.Suspense>

            {/* Reward Marketplace */}
            <React.Suspense fallback={<div className="card h-72 animate-pulse bg-zinc-900/50 border-zinc-800/60" />}>
              <RewardMarketplace
                userPoints={currentWorker.totalPoints}
                userOperationalPoints={currentWorker.operationalPoints}
                userPrestigePoints={currentWorker.prestigePoints}
                userTier={currentWorker.tier}
                catalog={rewardCatalog}
                onRedeemReward={handleRedeemReward}
                redemptionHistory={redemptionHistory}
                isAdmin={RoleEntity.resolveSystemRole(currentWorker.role) === 'admin'}
                onCreateReward={handleCreateReward}
                onUpdateReward={handleUpdateReward}
                onRestockReward={handleRestockReward}
                onDeleteReward={handleDeleteReward}
                onResetMonthlyQuota={handleResetMonthlyQuota}
                onFulfillRedemption={handleFulfillRedemption}
              />
            </React.Suspense>

            {/* Badge Showcase */}
            {allBadges.length > 0 && (
              <BadgeShowcase workerBadges={workerBadges} allBadges={allBadges} />
            )}

            {/* Kudo Wall / Tembok Apresiasi */}
            <React.Suspense fallback={<div className="card h-44 animate-pulse bg-zinc-900/50 border-zinc-800/60" />}>
              <KudoWall 
                currentWorkerId={currentWorker?.id} 
                currentUserRole={currentWorker?.role} 
              />
            </React.Suspense>

            {/* Standar & Kepatuhan ISO & Regulasi K3 (Paling Bawah) */}
            <IsoComplianceBanner />

          </div>
        ) : activeView === 'supervisor' ? (
          <div className="animate-fade-in">
            <React.Suspense fallback={
              <div className="flex items-center justify-center py-24 text-zinc-500 gap-3 text-sm">
                <svg className="animate-spin w-5 h-5 text-indigo-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                <span>Memuat Supervisor Console...</span>
              </div>
            }>
              <SupervisorConsole
                workers={allWorkers}
                currentSupervisorId={currentWorker?.id}
                onUpdateWorkerScore={handleUpdateWorkerScore}
                onOpenMatrixAudit={handleOpenMatrixAudit}
              />
            </React.Suspense>
          </div>
        ) : activeView === 'hse' ? (
          <div className="animate-fade-in">
            <React.Suspense fallback={
              <div className="flex items-center justify-center py-24 text-zinc-500 gap-3 text-sm">
                <svg className="animate-spin w-5 h-5 text-amber-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                <span>Memuat Pusat Komando K3 (HSE)...</span>
              </div>
            }>
              <HseConsole
                workers={allWorkers}
                currentHseId={currentWorker?.id}
                currentUserName={currentWorker?.name}
              />
            </React.Suspense>
          </div>
        ) : activeView === 'ga' ? (
          <div className="animate-fade-in">
            <React.Suspense fallback={
              <div className="flex items-center justify-center py-24 text-zinc-500 gap-3 text-sm">
                <svg className="animate-spin w-5 h-5 text-cyan-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                <span>Memuat Konsol Fasilitas & Sarana (GA)...</span>
              </div>
            }>
              <GaConsole
                workers={allWorkers}
                currentGaId={currentWorker?.id}
                currentUserName={currentWorker?.name}
                rewardCatalog={rewardCatalog}
                onCreateReward={handleCreateReward}
                onUpdateReward={handleUpdateReward}
                onRestockReward={handleRestockReward}
                onDeleteReward={handleDeleteReward}
                onWorkersUpdated={() => currentWorker && refreshLiveDataSilently(currentWorker.id)}
              />
            </React.Suspense>
          </div>
        ) : activeView === 'hr' ? (
          <div className="animate-fade-in">
            <React.Suspense fallback={
              <div className="flex items-center justify-center py-24 text-zinc-500 gap-3 text-sm">
                <svg className="animate-spin w-5 h-5 text-purple-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                <span>Memuat Konsol Personalia & Kompetensi (HR)...</span>
              </div>
            }>
              <HrConsole
                workers={allWorkers}
                currentHrId={currentWorker?.id}
                currentUserName={currentWorker?.name}
                onOpenMatrixAudit={handleOpenMatrixAudit}
              />
            </React.Suspense>
          </div>
        ) : activeView === 'admin' && userSystemRole === 'admin' ? (
          <div className="animate-fade-in">
            <React.Suspense fallback={
              <div className="flex items-center justify-center py-24 text-zinc-500 gap-3 text-sm">
                <svg className="animate-spin w-5 h-5 text-rose-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                <span>Memuat Administrator Console...</span>
              </div>
            }>
              <AdminConsole
                workers={allWorkers}
                currentAdminId={currentWorker?.id}
                onApproveWorker={handleApproveWorker}
                onRejectWorker={handleRejectWorker}
                onWorkersUpdated={() => currentWorker && refreshLiveDataSilently(currentWorker.id)}
                rewardCatalog={rewardCatalog}
                onCreateReward={handleCreateReward}
                onUpdateReward={handleUpdateReward}
                onRestockReward={handleRestockReward}
                onDeleteReward={handleDeleteReward}
              />
            </React.Suspense>
          </div>
        ) : (
          <div className="card-elevated p-8 text-center border border-rose-500/30 bg-zinc-900/80 max-w-md mx-auto my-12">
            <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto mb-3" />
            <h2 className="text-sm font-bold text-white mb-1">Akses Konsol Ditolak</h2>
            <p className="text-xs text-zinc-400 mb-4">
              Peran akun Anda tidak memiliki otorisasi untuk membuka tampilan ini.
            </p>
            <button
              type="button"
              onClick={() => setActiveView(userSystemRole)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition"
            >
              Kembali ke Konsol Anda
            </button>
          </div>
        )}

      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-900 py-5 text-center">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-zinc-600">
          <span>© 2026 Gappy Assessment — Enterprise Operational & K3 Platform</span>
          <div className="flex items-center gap-3">
            <span>ISO 45001</span>
            <span>·</span>
            <span>Zero Accident Logistics</span>
          </div>
        </div>
      </footer>

      {/* Modals & Notifications */}
      <React.Suspense
        fallback={
          <div className="fixed inset-0 z-[9998] bg-black/50 flex items-center justify-center pointer-events-none">
            <div className="w-7 h-7 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
          </div>
        }
      >
        {showDailyQuizModal && currentWorker && (
          <DailyQuestModal
            workerDivision={currentWorker.division}
            workerRole={currentWorker.role}
            workerId={currentWorker.id}
            workerName={currentWorker.name}
            workerTier={currentWorker.tier}
            onClose={handleCloseDailyQuizModal}
            onCompleteQuiz={handleCompleteQuiz}
          />
        )}

        {showChecklistModal && currentWorker && (
          <ChecklistDetailModal
            streakDays={currentWorker.streakDays}
            workerRole={currentWorker.role}
            workerDivision={currentWorker.division}
            onClose={handleCloseChecklistModal}
            onCompleteChecklist={handleCompleteChecklist}
          />
        )}

        {showProfilePicModal && currentWorker && (
          <ProfilePictureModal
            currentAvatar={currentWorker.avatar}
            workerName={currentWorker.name}
            workerId={currentWorker.id}
            onClose={handleCloseProfilePicModal}
            onSaveAvatar={handleSaveAvatar}
          />
        )}

        {tierUpData && (
          <TierUpToast
            oldTier={tierUpData.oldTier}
            newTier={tierUpData.newTier}
            pointsAwarded={tierUpData.pointsAwarded}
            onDismiss={() => setTierUpData(null)}
          />
        )}

        {matrixAuditWorker && (
          <CompetencyAuditModal
            key={matrixAuditWorker.id}
            worker={matrixAuditWorker}
            initialScores={auditModalInitialScores}
            isSuperuser={Boolean(
              currentWorker && RoleEntity.isSystemAdmin(currentWorker)
            )}
            onClose={handleCloseMatrixAuditModal}
            onSaveScores={handleSaveMatrixScores}
          />
        )}

        {currentWorker && currentWorker.mustChangePassword && (
          <FirstTimePasswordModal
            worker={currentWorker}
            onSuccess={(updatedWorker) => setCurrentWorker(updatedWorker)}
          />
        )}

        {showBibInfoModal && currentWorker && (
          <BibScoreInfoModal
            worker={currentWorker}
            onClose={() => setShowBibInfoModal(false)}
          />
        )}

        {selectedAuditCard && (
          <AuditReportCardModal
            session={selectedAuditCard.session}
            previousSession={selectedAuditCard.previous}
            onClose={() => setSelectedAuditCard(null)}
          />
        )}

        {showIncidentModal && currentWorker && (
          <IncidentReportModal
            workerId={currentWorker.id}
            workerName={currentWorker.name}
            onClose={handleCloseIncidentModal}
            onSuccess={(report) => {
              setShowIncidentModal(false);
              logActivity(currentWorker.id, currentWorker.name, 'incident_reported', `Jenis: ${report.incidentType} · Lokasi: ${report.location}`).catch(() => {});
            }}
          />
        )}

        {showHistoryCenterModal && currentWorker && (
          <WorkerHistoryCenterModal
            isOpen={showHistoryCenterModal}
            onClose={handleCloseHistoryCenterModal}
            workerId={currentWorker.id}
            workerName={currentWorker.name}
            initialTab={historyCenterInitialTab}
          />
        )}

        {showCompetencyModal && currentWorker && (
          <WorkerCompetencyModal
            worker={currentWorker}
            competencyScores={matrixInitialScores}
            onClose={handleCloseCompetencyModal}
          />
        )}

        {showSopModal && currentWorker && (
          <SopLibraryModal
            workerId={currentWorker.id}
            workerName={currentWorker.name}
            workerDivision={currentWorker.division}
            workerRole={currentWorker.role}
            initialModuleCode={initialSopModuleCode}
            onClose={handleCloseSopModal}
            onRewardEarned={async () => {
              if (currentWorker) {
                await syncWorkerAutoBehavior(currentWorker).catch(() => null);
                refreshLiveDataSilently(currentWorker.id);
              }
            }}
          />
        )}

        {showOnboarding && currentWorker && (
          <OnboardingModal
            workerName={currentWorker.name}
            onClose={() => {
              localStorage.setItem('komar_onboarding_done', 'true');
              setShowOnboarding(false);
            }}
          />
        )}

        {showKudoModal && currentWorker && (
          <KudoModal 
            isOpen={showKudoModal} 
            onClose={handleCloseKudoModal} 
            currentWorkerId={currentWorker.id} 
            initialWorkers={allWorkers}
          />
        )}

        {showShiftHandoverModal && currentWorker && (
          <ShiftHandoverModal
            isOpen={showShiftHandoverModal}
            onClose={handleCloseShiftHandoverModal}
            currentWorkerId={currentWorker.id}
            currentWorkerDivision={currentWorker.division}
            initialWorkers={allWorkers}
          />
        )}

        {showKaizenModal && currentWorker && (
          <KaizenSubmissionModal
            isOpen={showKaizenModal}
            onClose={handleCloseKaizenModal}
            currentWorkerId={currentWorker.id}
            currentWorkerName={currentWorker.name}
            onSubmitted={() => {
              loadDataForWorker(currentWorker.id);
            }}
          />
        )}

        {currentWorker && unacknowledgedHandovers.length > 0 && (
          <AcknowledgeHandoverModal
            handovers={unacknowledgedHandovers}
            currentWorkerId={currentWorker.id}
            onAllAcknowledged={() => setUnacknowledgedHandovers([])}
          />
        )}

        {showDigitalIdModal && currentWorker && (
          <WorkerDigitalIdModal
            isOpen={showDigitalIdModal}
            onClose={handleCloseDigitalIdModal}
            worker={currentWorker}
          />
        )}

        {showWorkerSioModal && currentWorker && (
          <WorkerSioUploadModal
            isOpen={showWorkerSioModal}
            onClose={handleCloseWorkerSioModal}
            worker={currentWorker}
            onSuccess={(newLic) => {
              setWorkerLicense(newLic);
              if (currentWorker) {
                loadDataForWorker(currentWorker.id);
              }
            }}
          />
        )}

      </React.Suspense>

      {/* Offline Queue Drawer terisolasi agar tidak memicu overlay spinner modal saat boot */}
      <React.Suspense fallback={null}>
        <OfflineQueueDrawer />
      </React.Suspense>

    </div>
  );
};
