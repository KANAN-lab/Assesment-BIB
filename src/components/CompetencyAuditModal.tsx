import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { WorkerProfile, CompetencyItem, ScoringRule, AuditIntegrityRatingsSnapshot, AuditCategorySummarySnapshot } from '../types/assessment';
import { matrixEngine } from '../domain/CompetencyMatrixEngine';
import { WorkerEntity } from '../domain/WorkerEntity';
import { SystemConfigService } from '../domain/SystemConfigService';
import { computeWorkerBehaviorScore, type BehaviorScoreBreakdown } from '../lib/bibBehaviorService';
import { DisciplinaryService, VIOLATION_META } from '../lib/disciplinaryService';
import { DisciplinaryActionEntity, ViolationLevel } from '../types/disciplinary';
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from '../lib/storageSanitizer';
import { getTodayWibDateString } from '../lib/dateUtils';
import {
  DataMaintenanceService,
  AUDIT_BACKDATE_LOCK_EVENT,
  type AuditBackdateStatus,
} from '../lib/dataMaintenanceService';
import { X, Save, AlertCircle, CheckCircle2, Info, HelpCircle, TableProperties, Filter, RotateCcw, Clock, Trash2, ShieldCheck, AlertTriangle, ChevronDown, ChevronUp, CalendarClock, Lock } from 'lucide-react';
import { WorkerAvatar } from './WorkerAvatar';

export interface IntegrityRatings {
  honesty: number | null;        // 1-5: Kejujuran Data & Laporan
  punctuality: number | null;    // 1-5: Disiplin Waktu & Shift
  compliance: number | null;     // 1-5: Kepatuhan SOP Tanpa Diawasi
  accountability: number | null; // 1-5: Tanggung Jawab & Serah Terima
}

const INTEGRITY_INDICATORS: { key: keyof IntegrityRatings; label: string; desc: string }[] = [
  { key: 'honesty', label: 'Kejujuran Data & Laporan', desc: 'Transparansi stok, dokumen/WMS, dan pelaporan temuan/insiden' },
  { key: 'punctuality', label: 'Disiplin Waktu & Shift', desc: 'Ketepatan hadir briefing, jadwal shift, dan penyelesaian tugas' },
  { key: 'compliance', label: 'Kepatuhan SOP Tanpa Diawasi', desc: 'Konsistensi patuh prosedur operasional & K3 secara mandiri' },
  { key: 'accountability', label: 'Tanggung Jawab & Serah Terima', desc: 'Menuntaskan pekerjaan & koordinasi lintas shift dengan baik' },
];

const INTEGRITY_SCALE_GUIDE: { level: number; label: string; desc: string; badgeCls: string }[] = [
  { level: 1, label: 'Sangat Kurang', desc: 'Pelanggaran berulang / tidak jujur / abai prosedur', badgeCls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
  { level: 2, label: 'Kurang', desc: 'Sering perlu ditegur / tidak konsisten patuh SOP', badgeCls: 'bg-rose-500/10 text-rose-200 border-rose-500/25' },
  { level: 3, label: 'Cukup (Standar)', desc: 'Memenuhi standar dasar, sesekali perlu diingatkan', badgeCls: 'bg-amber-500/15 text-amber-200 border-amber-500/35' },
  { level: 4, label: 'Baik', desc: 'Konsisten jujur, disiplin & patuh SOP secara mandiri', badgeCls: 'bg-emerald-500/10 text-emerald-200 border-emerald-500/25' },
  { level: 5, label: 'Teladan', desc: 'Sangat konsisten & menjadi panutan rekan lintas shift', badgeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' },
];

const SANCTION_INTEGRITY_PENALTY: Record<ViolationLevel, number> = {
  coaching_verbal: 5,
  written_warning_1: 15,
  written_warning_2: 30,
  written_warning_3: 50,
  suspension: 70,
  remedial_evaluation: 10,
};

const EMPTY_INTEGRITY_RATINGS: IntegrityRatings = {
  honesty: null,
  punctuality: null,
  compliance: null,
  accountability: null,
};

const PERFECT_INTEGRITY_RATINGS: IntegrityRatings = {
  honesty: 5,
  punctuality: 5,
  compliance: 5,
  accountability: 5,
};

function deriveRatingsFromRubricScore(rubricPct: number): IntegrityRatings {
  const clamped = Math.max(20, Math.min(100, Math.round(rubricPct)));
  const totalPoints = Math.max(4, Math.min(20, Math.round(clamped / 5)));
  const base = Math.floor(totalPoints / 4);
  const rem = totalPoints % 4;
  return {
    honesty: Math.min(5, base + (rem >= 1 ? 1 : 0)),
    punctuality: Math.min(5, base + (rem >= 2 ? 1 : 0)),
    compliance: Math.min(5, base + (rem >= 3 ? 1 : 0)),
    accountability: Math.min(5, base),
  };
}

export interface AuditSessionSaveMeta {
  integrityRatings: AuditIntegrityRatingsSnapshot;
  activeSanctionPenalty: number;
  supervisorNotes: string;
  matrixScoreAchieved: number;
  matrixScoreMax: number;
  matrixPercentage: number;
  categorySummaries: AuditCategorySummarySnapshot[];
  /** Diisi hanya saat Superuser memilih tanggal lampau (< hari ini WIB) dalam Mode Backdate aktif. */
  backdateDate?: string;
  backdateReason?: string;
}

interface CompetencyAuditDraft {
  workerId: string;
  roleColumnKey: string;
  scores: Record<string, number>;
  integrityRatings?: IntegrityRatings;
  supervisorNotes?: string;
  updatedAt: string;
  changedCount: number;
}

const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari

interface CompetencyAuditModalProps {
  worker: WorkerProfile;
  initialScores: Record<string, number>;
  /** Hanya true untuk akun System Administrator (Superuser) agar bisa mengakses mode Audit Backdate saat kunci server dibuka. */
  isSuperuser?: boolean;
  onClose: () => void;
  onSaveScores: (
    scores: Record<string, number>,
    calculatedBehavior: number,
    calculatedBenchmark: number,
    calculatedIntegrity?: number,
    integrityDetail?: string,
    auditMeta?: AuditSessionSaveMeta
  ) => Promise<boolean | void> | void;
}

export const CompetencyAuditModal: React.FC<CompetencyAuditModalProps> = ({
  worker,
  initialScores,
  isSuperuser = false,
  onClose,
  onSaveScores,
}) => {
  const competencyItems: CompetencyItem[] = matrixEngine.getItems();
  const scoringRules: ScoringRule[] = matrixEngine.getRules();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const integritySectionRef = useRef<HTMLDivElement>(null);
  const rulesGuideRef = useRef<HTMLDivElement>(null);

  // Normalize role string to match matrix column names — delegated to OOP engine
  const roleColumnKey = useMemo(
    () => matrixEngine.resolveRoleColumnKey(worker.role),
    [worker.role]
  );

  const draftStorageKey = `bib_competency_audit_draft_${worker.id}`;
  const baselineScores = useMemo(() => initialScores || {}, [initialScores]);

  // Local scores state
  const [scores, setScores] = useState<Record<string, number>>(baselineScores);
  const [selectedType, setSelectedType] = useState<string>('All');
  const [showRulesGuide, setShowRulesGuide] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  // Active disciplinary actions (universal across all roles) & 4-indicator Integrity Rubric
  const [allSanctions, setAllSanctions] = useState<DisciplinaryActionEntity[]>(() =>
    DisciplinaryService.getAllActions()
  );

  useEffect(() => {
    DisciplinaryService.fetchActionsFromSupabase()
      .then(setAllSanctions)
      .catch(() => {});
  }, [worker.id]);

  const activeSanctions = useMemo(() => {
    const wId = worker.id?.toLowerCase();
    const empId = worker.employeeId?.toLowerCase();
    return allSanctions.filter((a) => {
      const matchWorker =
        a.workerId?.toLowerCase() === wId ||
        (empId && a.employeeId?.toLowerCase() === empId);
      const isActive = a.status === 'active' || a.status === 'in_retraining';
      return matchWorker && isActive;
    });
  }, [allSanctions, worker.id, worker.employeeId]);

  const activeSanctionPenalty = useMemo(() => {
    const total = activeSanctions.reduce(
      (sum, a) => sum + (SANCTION_INTEGRITY_PENALTY[a.violationLevel] ?? 10),
      0
    );
    return Math.min(100, total);
  }, [activeSanctions]);

  const hasSavedIntegrity = Number(worker.bibScores?.integrity ?? 0) > 0;

  const initialIntegrityRatings = useMemo<IntegrityRatings>(() => {
    const saved = Number(worker.bibScores?.integrity ?? 0);
    if (saved > 0) {
      return deriveRatingsFromRubricScore(saved + activeSanctionPenalty);
    }
    return { ...EMPTY_INTEGRITY_RATINGS };
  }, [worker.bibScores?.integrity, activeSanctionPenalty]);

  const [integrityRatings, setIntegrityRatings] = useState<IntegrityRatings>(initialIntegrityRatings);
  const [integrityTouched, setIntegrityTouched] = useState<boolean>(false);
  const [showIntegrityPanel, setShowIntegrityPanel] = useState<boolean>(() => !hasSavedIntegrity);
  const [supervisorNotes, setSupervisorNotes] = useState<string>('');

  // ─── Mode Audit Backdate (Khusus System Administrator + Kunci Server Aktif) ───
  const todayWib = useMemo(() => getTodayWibDateString(), []);
  const [backdateStatus, setBackdateStatus] = useState<AuditBackdateStatus | null>(null);
  const [backdateRemainingSec, setBackdateRemainingSec] = useState<number>(0);
  // Target kedaluwarsa berbasis remainingSec dari server (kebal selisih jam lokal PC vs server)
  const [backdateExpiresLocalMs, setBackdateExpiresLocalMs] = useState<number | null>(null);
  const [backdateExpiredMidSession, setBackdateExpiredMidSession] = useState<boolean>(false);
  const [selectedAuditDate, setSelectedAuditDate] = useState<string>(todayWib);
  const [backdateReason, setBackdateReason] = useState<string>('');
  const [manualBackdateBehavior, setManualBackdateBehavior] = useState<string>('');

  // ─── Behavior Otomatis (Bobot 30% BIB: Pre-Shift 40% + Kuis 30% + SOP 30%) ───
  const [autoBehavior, setAutoBehavior] = useState<BehaviorScoreBreakdown | null>(null);
  const [loadingBehavior, setLoadingBehavior] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    setLoadingBehavior(true);
    computeWorkerBehaviorScore(worker, { referenceDateWib: selectedAuditDate })
      .then((res) => {
        if (!cancelled) setAutoBehavior(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingBehavior(false);
      });
    return () => {
      cancelled = true;
    };
  }, [worker.id, worker.role, worker.division, selectedAuditDate]);

  const loadBackdateLock = useCallback(async () => {
    if (!isSuperuser) return;
    const st = await DataMaintenanceService.getBackdateStatus();
    setBackdateStatus(st);
    if (st.active && st.remainingSec > 0) {
      setBackdateRemainingSec(st.remainingSec);
      setBackdateExpiresLocalMs(Date.now() + st.remainingSec * 1000);
      setBackdateExpiredMidSession(false);
      if (st.reason) {
        setBackdateReason((prev) => (prev.trim() ? prev : st.reason || ''));
      }
    } else {
      setBackdateRemainingSec(0);
      setBackdateExpiresLocalMs(null);
    }
  }, [isSuperuser]);

  useEffect(() => {
    if (!isSuperuser) return;
    loadBackdateLock();
    window.addEventListener(AUDIT_BACKDATE_LOCK_EVENT, loadBackdateLock);
    return () => window.removeEventListener(AUDIT_BACKDATE_LOCK_EVENT, loadBackdateLock);
  }, [isSuperuser, loadBackdateLock]);

  useEffect(() => {
    if (!isSuperuser || !backdateStatus?.active || !backdateExpiresLocalMs) return;

    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((backdateExpiresLocalMs - Date.now()) / 1000));
      setBackdateRemainingSec(left);
      if (left <= 0) {
        window.clearInterval(timer);
        setBackdateStatus((prev) => (prev ? { ...prev, active: false, remainingSec: 0 } : prev));
        setBackdateExpiresLocalMs(null);
        setBackdateExpiredMidSession(true);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isSuperuser, backdateStatus?.active, backdateExpiresLocalMs]);

  const isUsingBackdate = isSuperuser && selectedAuditDate !== todayWib;
  const formatBackdateTimer = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  // Jika sanksi cloud baru datang dan user belum mengubah rubrik, sesuaikan baseline otomatis
  useEffect(() => {
    if (!integrityTouched) {
      setIntegrityRatings(initialIntegrityRatings);
    }
  }, [initialIntegrityRatings, integrityTouched]);

  useEffect(() => {
    if (activeSanctions.length > 0) {
      setShowIntegrityPanel(true);
    }
  }, [activeSanctions.length]);

  const filledIntegrityCount = useMemo(
    () =>
      INTEGRITY_INDICATORS.filter((ind) => {
        const v = integrityRatings[ind.key];
        return typeof v === 'number' && v >= 1 && v <= 5;
      }).length,
    [integrityRatings]
  );

  const isIntegrityComplete = filledIntegrityCount === INTEGRITY_INDICATORS.length;

  const rubricScore = useMemo<number | null>(() => {
    if (!isIntegrityComplete) return null;
    const sum =
      (integrityRatings.honesty ?? 0) +
      (integrityRatings.punctuality ?? 0) +
      (integrityRatings.compliance ?? 0) +
      (integrityRatings.accountability ?? 0);
    return Math.round((sum / 20) * 100);
  }, [integrityRatings, isIntegrityComplete]);

  const finalIntegrityScore = useMemo<number | null>(
    () => (rubricScore !== null ? Math.max(0, Math.min(100, rubricScore - activeSanctionPenalty)) : null),
    [rubricScore, activeSanctionPenalty]
  );

  // Auto-save draft states
  const [pendingDraft, setPendingDraft] = useState<CompetencyAuditDraft | null>(null);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);
  const isDirtyRef = useRef(false);
  const latestScoresRef = useRef<Record<string, number>>(baselineScores);
  const latestIntegrityRef = useRef<IntegrityRatings>(initialIntegrityRatings);
  const savedSuccessfullyRef = useRef(false);

  // Hitung jumlah item yang berbeda dari baseline DB
  const countChangedItems = useCallback(
    (candidate: Record<string, number>): number => {
      let count = 0;
      for (const item of competencyItems) {
        const maxForRole = item.maxScores[roleColumnKey] ?? 0;
        if (maxForRole <= 0) continue;
        const baseVal = baselineScores[item.id] ?? 0;
        const currVal = candidate[item.id] ?? 0;
        if (Math.abs(currVal - baseVal) > 0.001) {
          count++;
        }
      }
      return count;
    },
    [competencyItems, roleColumnKey, baselineScores]
  );

  const changedCount = useMemo(() => countChangedItems(scores), [countChangedItems, scores]);
  const isIntegrityModified = useMemo(
    () =>
      integrityRatings.honesty !== initialIntegrityRatings.honesty ||
      integrityRatings.punctuality !== initialIntegrityRatings.punctuality ||
      integrityRatings.compliance !== initialIntegrityRatings.compliance ||
      integrityRatings.accountability !== initialIntegrityRatings.accountability,
    [integrityRatings, initialIntegrityRatings]
  );
  const totalChangedCount = changedCount + (isIntegrityModified ? 1 : 0);
  const recommendedSystemIntegrity = Math.max(0, 100 - activeSanctionPenalty);

  const persistDraftNow = useCallback(
    (targetScores: Record<string, number>, targetIntegrity?: IntegrityRatings) => {
      const diffCount = countChangedItems(targetScores);
      const effIntegrity = targetIntegrity || latestIntegrityRef.current;
      const integrityChanged =
        effIntegrity.honesty !== initialIntegrityRatings.honesty ||
        effIntegrity.punctuality !== initialIntegrityRatings.punctuality ||
        effIntegrity.compliance !== initialIntegrityRatings.compliance ||
        effIntegrity.accountability !== initialIntegrityRatings.accountability;

      if (diffCount === 0 && !integrityChanged) {
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {}
        setLastDraftSavedAt(null);
        return;
      }
      const nowIso = new Date().toISOString();
      const draftPayload: CompetencyAuditDraft = {
        workerId: worker.id,
        roleColumnKey,
        scores: targetScores,
        integrityRatings: effIntegrity,
        supervisorNotes: supervisorNotes.trim() || undefined,
        updatedAt: nowIso,
        changedCount: diffCount + (integrityChanged ? 1 : 0),
      };
      if (safeLocalStorageSetItem(draftStorageKey, draftPayload)) {
        setLastDraftSavedAt(nowIso);
      }
    },
    [countChangedItems, draftStorageKey, roleColumnKey, worker.id, initialIntegrityRatings]
  );

  // Deteksi draft tersimpan saat modal dibuka (tanpa menimpa sebelum user memilih)
  useEffect(() => {
    const existing = safeLocalStorageGetItem<CompetencyAuditDraft | null>(draftStorageKey, null);
    if (!existing || existing.workerId !== worker.id || !existing.scores) return;

    const updatedMs = new Date(existing.updatedAt).getTime();
    const isExpired = isNaN(updatedMs) || Date.now() - updatedMs > DRAFT_MAX_AGE_MS;
    const isRoleMismatch = existing.roleColumnKey !== roleColumnKey;

    if (isExpired || isRoleMismatch) {
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {}
      return;
    }

    const diffCount = countChangedItems(existing.scores);
    const hasDraftIntegrity = Boolean(
      existing.integrityRatings &&
      Object.values(existing.integrityRatings).some((v) => typeof v === 'number' && v >= 1 && v <= 5)
    );
    if (diffCount > 0 || hasDraftIntegrity) {
      setPendingDraft({ ...existing, changedCount: Math.max(diffCount, existing.changedCount || 1) });
    } else {
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {}
    }
  }, [draftStorageKey, worker.id, roleColumnKey, countChangedItems]);

  // Debounced auto-save draft saat user mengedit nilai
  useEffect(() => {
    isDirtyRef.current = isDirty;
    latestScoresRef.current = scores;
    latestIntegrityRef.current = integrityRatings;

    if (!isDirty || pendingDraft !== null) return;

    const debounceTimer = window.setTimeout(() => {
      persistDraftNow(scores, integrityRatings);
    }, 400);

    return () => window.clearTimeout(debounceTimer);
  }, [scores, integrityRatings, isDirty, pendingDraft, persistDraftNow]);

  // Flush draft otomatis jika komponen unmount saat masih ada perubahan yang belum disimpan ke server
  useEffect(() => {
    return () => {
      if (isDirtyRef.current && !savedSuccessfullyRef.current) {
        persistDraftNow(latestScoresRef.current, latestIntegrityRef.current);
      }
    };
  }, [persistDraftNow]);

  const handleResumeDraft = () => {
    if (!pendingDraft) return;
    // Clamp seluruh skor draft ke batas maxScores peran saat ini demi keamanan
    const sanitized: Record<string, number> = { ...baselineScores };
    for (const item of competencyItems) {
      const maxForRole = item.maxScores[roleColumnKey] ?? 0;
      if (maxForRole > 0 && typeof pendingDraft.scores[item.id] === 'number') {
        const rawVal = pendingDraft.scores[item.id];
        sanitized[item.id] = Math.min(maxForRole, Math.max(0, rawVal));
      }
    }
    setScores(sanitized);
    if (pendingDraft.integrityRatings) {
      const clampRating = (v: unknown): number | null => {
        if (v === null || v === undefined) return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 1 ? Math.max(1, Math.min(5, Math.round(n))) : null;
      };
      setIntegrityRatings({
        honesty: clampRating(pendingDraft.integrityRatings.honesty),
        punctuality: clampRating(pendingDraft.integrityRatings.punctuality),
        compliance: clampRating(pendingDraft.integrityRatings.compliance),
        accountability: clampRating(pendingDraft.integrityRatings.accountability),
      });
      setIntegrityTouched(true);
    }
    if (typeof pendingDraft.supervisorNotes === 'string') {
      setSupervisorNotes(pendingDraft.supervisorNotes);
    }
    setLastDraftSavedAt(pendingDraft.updatedAt);
    setPendingDraft(null);
    setIsDirty(true);
    setSaveError(null);
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {}
    setPendingDraft(null);
    setScores(baselineScores);
    setIntegrityRatings(initialIntegrityRatings);
    setIntegrityTouched(false);
    setIsDirty(false);
    setLastDraftSavedAt(null);
  };

  const handleIntegrityChange = (key: keyof IntegrityRatings, val: number) => {
    setSaveError(null);
    setValidationError(null);
    if (pendingDraft) setPendingDraft(null);
    setIntegrityTouched(true);
    setIsDirty(true);
    setIntegrityRatings((prev) => ({ ...prev, [key]: Math.max(1, Math.min(5, val)) }));
  };

  // Unique competency types for filter
  const competencyTypes = useMemo(() => {
    const types = Array.from(new Set(competencyItems.map((item) => item.type)));
    return ['All', ...types];
  }, [competencyItems]);

  // Filtered items
  const filteredItems = useMemo(() => {
    if (selectedType === 'All') return competencyItems;
    return competencyItems.filter((item) => item.type === selectedType);
  }, [competencyItems, selectedType]);

  // Calculate totals and max scores for current worker role
  const { totalAuditedScore, totalMaxPossibleScore, percentage } = useMemo(() => {
    let auditedSum = 0;
    let maxSum = 0;

    for (const item of competencyItems) {
      const maxForRole = item.maxScores[roleColumnKey] ?? 0;
      if (maxForRole > 0) {
        maxSum += maxForRole;
        auditedSum += scores[item.id] ?? 0;
      }
    }

    const pct = maxSum > 0 ? Math.round((auditedSum / maxSum) * 100) : 0;
    return { totalAuditedScore: auditedSum, totalMaxPossibleScore: maxSum, percentage: pct };
  }, [competencyItems, roleColumnKey, scores]);

  // Handle score change with strict max value validation rule
  const handleScoreChange = (itemId: string, valStr: string, maxAllowed: number) => {
    setValidationError(null);
    setSaveError(null);
    if (pendingDraft) setPendingDraft(null);
    setIsDirty(true);

    const numVal = parseFloat(valStr);

    if (isNaN(numVal) || numVal < 0) {
      setScores((prev) => ({ ...prev, [itemId]: 0 }));
      return;
    }

    if (numVal > maxAllowed) {
      setValidationError(`Nilai untuk item ini maksimal ${maxAllowed} untuk peran ${roleColumnKey}`);
      setScores((prev) => ({ ...prev, [itemId]: maxAllowed }));
      return;
    }

    setScores((prev) => ({ ...prev, [itemId]: numVal }));
  };

  const handleSafeClose = useCallback(() => {
    if (isDirtyRef.current && !savedSuccessfullyRef.current) {
      persistDraftNow(latestScoresRef.current, latestIntegrityRef.current);
    }
    onClose();
  }, [onClose, persistDraftNow]);

  // Proyeksi live 3 pilar BIB (Behavior 30% PDA/SOP, Integrity 30% Rubrik-SP, Benchmark 40% Matriks Riil 0–100)
  const projectedBehavior = useMemo(() => {
    if (isUsingBackdate && manualBackdateBehavior.trim() !== '') {
      const parsed = Number(manualBackdateBehavior);
      if (Number.isFinite(parsed)) {
        return Math.min(100, Math.max(0, Math.round(parsed)));
      }
    }
    if (autoBehavior) return autoBehavior.score;
    return Math.min(100, Math.max(0, Math.round(Number(worker.bibScores?.behavior ?? 0))));
  }, [isUsingBackdate, manualBackdateBehavior, autoBehavior, worker.bibScores?.behavior]);

  const projectedBenchmark = useMemo(
    () => Math.min(100, Math.max(0, Math.round(percentage))),
    [percentage]
  );

  const projectedTotalBib = useMemo<number | null>(
    () =>
      finalIntegrityScore !== null
        ? WorkerEntity.calculateBibTotal(projectedBehavior, finalIntegrityScore, projectedBenchmark)
        : null,
    [projectedBehavior, finalIntegrityScore, projectedBenchmark]
  );

  // Handle Save — wajib melengkapi 4 indikator Integritas sebelum simpan ke server
  const handleSave = async () => {
    if (saving) return;
    if (!isIntegrityComplete || finalIntegrityScore === null) {
      setShowIntegrityPanel(true);
      setValidationError(
        `Penilaian Integritas Universal belum lengkap (${filledIntegrityCount}/4 indikator dipilih). Pilih skala 1–5 pada seluruh 4 indikator sebelum menyimpan audit.`
      );
      requestAnimationFrame(() => {
        integritySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }

    if (isUsingBackdate) {
      if (!backdateStatus?.active) {
        setValidationError(
          'Mode Audit Backdate sudah terkunci atau masa berlakunya habis. Minta OTP ulang di Aturan & Config System, atau kembalikan tanggal ke Hari Ini.'
        );
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedAuditDate) || selectedAuditDate >= todayWib) {
        setValidationError('Tanggal Audit Backdate harus berupa tanggal lampau (sebelum hari ini WIB).');
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (backdateReason.trim().length < 3) {
        setValidationError('Isi alasan Audit Backdate (minimal 3 karakter) untuk jejak audit ISO.');
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    setSaving(true);
    setSaveError(null);
    setValidationError(null);

    const behaviorVal = projectedBehavior;
    const benchmarkVal = projectedBenchmark;
    const integrityVal = finalIntegrityScore;
    const integrityDetail = `Kejujuran ${integrityRatings.honesty}/5, Disiplin ${integrityRatings.punctuality}/5, Kepatuhan ${integrityRatings.compliance}/5, Tanggung Jawab ${integrityRatings.accountability}/5${
      activeSanctionPenalty > 0 ? `, Penalti Sanksi Aktif -${activeSanctionPenalty}` : ''
    }`;
    const liveCategories = matrixEngine
      .calculateCategorySummaries(worker.role, scores, projectedTotalBib ?? 0)
      .map((c) => ({
        category: c.category,
        auditedScore: c.auditedScore,
        maxScore: c.maxScore,
        percentage: c.percentage,
        itemCount: c.itemCount,
      }));
    const auditMeta: AuditSessionSaveMeta = {
      integrityRatings: {
        honesty: integrityRatings.honesty!,
        punctuality: integrityRatings.punctuality!,
        compliance: integrityRatings.compliance!,
        accountability: integrityRatings.accountability!,
      },
      activeSanctionPenalty,
      supervisorNotes: supervisorNotes.trim(),
      matrixScoreAchieved: totalAuditedScore,
      matrixScoreMax: totalMaxPossibleScore,
      matrixPercentage: percentage,
      categorySummaries: liveCategories,
      ...(isUsingBackdate
        ? {
            backdateDate: selectedAuditDate,
            backdateReason: backdateReason.trim(),
          }
        : {}),
    };

    try {
      const result = await onSaveScores(scores, behaviorVal, benchmarkVal, integrityVal, integrityDetail, auditMeta);
      if (result === false) {
        persistDraftNow(scores, integrityRatings);
        setSaveError(
          'Gagal menyimpan ke server (koneksi terganggu). Progres audit Anda tetap aman tersimpan di draft lokal — silakan coba simpan lagi saat sinyal stabil.'
        );
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      // Sukses tersimpan ke database: bersihkan draft lokal
      savedSuccessfullyRef.current = true;
      isDirtyRef.current = false;
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {}
      onClose();
    } catch (err: any) {
      persistDraftNow(scores, integrityRatings);
      setSaveError(
        err?.message ||
          'Gagal menyimpan ke server. Progres audit Anda tetap aman tersimpan di draft lokal — silakan coba lagi.'
      );
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleSafeClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleSafeClose]);

  const formatDraftTime = (isoStr: string) => {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm p-0 sm:p-4 flex items-end sm:items-center justify-center animate-fade-in"
    >
      <div
        className="relative w-full sm:max-w-5xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-zinc-900 sm:border sm:border-zinc-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >

        {/* LAYER 1: Top Header (shrink-0, compact ~56px di mobile) */}
        <div className="px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-zinc-800 flex items-center justify-between gap-2 bg-zinc-950/95 relative z-10 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <WorkerAvatar
              src={worker.avatar}
              name={worker.name}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl ring-1 ring-zinc-700 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">{worker.name}</h2>
                <span className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0">
                  {roleColumnKey}
                </span>
              </div>
              <p className="text-xs text-zinc-400 truncate">
                NIP: {worker.employeeId} · {worker.division}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const nextOpen = !showRulesGuide;
                setShowRulesGuide(nextOpen);
                if (nextOpen) {
                  requestAnimationFrame(() => {
                    rulesGuideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  });
                }
              }}
              className={`min-h-[40px] min-w-[40px] px-2.5 sm:px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition border ${
                showRulesGuide
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
              }`}
              aria-label="Tampilkan atau sembunyikan acuan rules penilaian"
              aria-expanded={showRulesGuide}
            >
              <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="hidden sm:inline">Acuan Rules</span>
            </button>

            <button
              ref={closeBtnRef}
              type="button"
              onClick={handleSafeClose}
              className="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition flex items-center justify-center shrink-0 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              aria-label="Tutup modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* LAYER 2: Single Scrollable Body (semua blok + 54 item matriks dalam 1 scroll) */}
        <div
          ref={scrollBodyRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar bg-zinc-950/40"
        >

          {/* Save error alert (server/network failure while draft preserved) */}
          {saveError && (
            <div className="bg-rose-950/90 border-b border-rose-500/40 px-3 sm:px-6 py-2.5 text-rose-100 text-xs flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{saveError}</span>
              </div>
              <button
                type="button"
                onClick={() => setSaveError(null)}
                className="w-8 h-8 rounded-lg hover:bg-rose-900/60 text-rose-300 font-bold shrink-0 flex items-center justify-center"
                aria-label="Tutup pesan error simpan"
              >
                ✕
              </button>
            </div>
          )}

          {/* Validation error alert */}
          {validationError && (
            <div className="bg-rose-950/85 border-b border-rose-500/35 px-3 sm:px-6 py-2.5 text-rose-200 text-xs flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{validationError}</span>
              </div>
              <button
                type="button"
                onClick={() => setValidationError(null)}
                className="w-8 h-8 rounded-lg hover:bg-rose-900/60 text-rose-300 font-bold shrink-0 flex items-center justify-center"
                aria-label="Tutup pesan validasi"
              >
                ✕
              </button>
            </div>
          )}

          {/* Draft Recovery Banner */}
          {pendingDraft && (
            <div className="bg-amber-950/60 border-b border-amber-500/40 px-3 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs animate-fade-in">
              <div className="flex items-start sm:items-center gap-2.5 text-amber-100">
                <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <span className="leading-relaxed">
                  <strong className="text-white font-bold">Draft Audit Ditemukan:</strong>{' '}
                  Tersimpan {pendingDraft.changedCount} perubahan nilai pada{' '}
                  <strong className="font-mono text-amber-300">
                    {new Date(pendingDraft.updatedAt).toLocaleString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </strong>
                  . Lanjutkan pengisian dari draft tersebut?
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold transition flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>Abaikan</span>
                </button>
                <button
                  type="button"
                  onClick={handleResumeDraft}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black transition flex items-center gap-1.5 shadow-sm"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Lanjutkan Draft</span>
                </button>
              </div>
            </div>
          )}

          {/* Audit Cooldown & Governance Policy Banner */}
          <div className="bg-indigo-950/40 border-b border-indigo-500/20 px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-start sm:items-center gap-2 text-indigo-200 min-w-0 flex-1">
              <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-snug">
                <strong className="text-white font-bold">Kebijakan Frekuensi Penilaian:</strong> Audit rutin disarankan <strong className="text-emerald-400">{SystemConfigService.getConfig().auditFrequencyLabel}</strong> per staf.
              </span>
            </div>
            <span className="text-[11px] font-mono text-indigo-200 font-bold bg-indigo-500/15 px-2 py-0.5 rounded border border-indigo-500/30 shrink-0">
              {SystemConfigService.getConfig().auditFrequencyLabel}
            </span>
          </div>

          {/* Superuser Audit Backdate Bar (muncul hanya untuk System Administrator saat kunci server terbuka) */}
          {isSuperuser && (backdateStatus?.active || backdateExpiredMidSession) && (
            <div
              className={`px-3 sm:px-6 py-3 border-b text-xs space-y-2.5 ${
                backdateStatus?.active
                  ? 'bg-amber-950/35 border-amber-500/35'
                  : 'bg-rose-950/35 border-rose-500/35'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {backdateStatus?.active ? (
                    <CalendarClock className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span className={backdateStatus?.active ? 'text-amber-200 font-bold' : 'text-rose-200 font-bold'}>
                    {backdateStatus?.active
                      ? 'Mode Audit Backdate Aktif (Khusus System Administrator)'
                      : 'Mode Audit Backdate Terkunci Otomatis (Durasi Habis)'}
                  </span>
                  {backdateStatus?.active && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-black tabular-nums">
                      Auto-lock {formatBackdateTimer(backdateRemainingSec)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <label className="text-xs font-bold text-zinc-200" htmlFor="audit-backdate-picker">
                    Tanggal Audit:
                  </label>
                  <input
                    id="audit-backdate-picker"
                    type="date"
                    max={todayWib}
                    disabled={!backdateStatus?.active}
                    value={selectedAuditDate}
                    onChange={(e) => {
                      const nextVal = e.target.value || todayWib;
                      setSelectedAuditDate(nextVal > todayWib ? todayWib : nextVal);
                      setValidationError(null);
                      setSaveError(null);
                    }}
                    className="min-h-[38px] bg-zinc-950 border border-amber-500/40 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
                  />
                  {selectedAuditDate !== todayWib && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAuditDate(todayWib);
                        setManualBackdateBehavior('');
                        setValidationError(null);
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 transition"
                    >
                      Reset ke Hari Ini
                    </button>
                  )}
                </div>
              </div>

              {isUsingBackdate ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-center pt-2 border-t border-amber-500/20">
                  <input
                    type="text"
                    maxLength={200}
                    value={backdateReason}
                    onChange={(e) => {
                      setBackdateReason(e.target.value);
                      setValidationError(null);
                    }}
                    placeholder="Alasan backdate (wajib, mis. Susulan input penilaian bulan Okt 2026)"
                    className="w-full min-h-[38px] bg-zinc-950 border border-amber-500/40 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-amber-200 whitespace-nowrap" htmlFor="backdate-behavior-override">
                      Behavior Manual (0–100):
                    </label>
                    <input
                      id="backdate-behavior-override"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={manualBackdateBehavior}
                      onChange={(e) => setManualBackdateBehavior(e.target.value)}
                      placeholder={`Auto (${autoBehavior?.score ?? 0})`}
                      className="w-24 min-h-[38px] bg-zinc-950 border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <p className="text-xs text-amber-200/90 leading-snug">
                    Arsip dicatat ke periode <b className="font-mono text-amber-100">{selectedAuditDate.slice(0, 7)}</b>.
                    Skor aktif pekerja <b>tidak ditimpa</b> jika sudah ada sesi lebih baru.
                  </p>
                </div>
              ) : backdateStatus?.active ? (
                <p className="text-xs text-amber-200/85 pt-1.5 border-t border-amber-500/20 leading-snug">
                  Pilih tanggal <b>sebelum hari ini ({todayWib})</b> di atas untuk menyimpan sebagai arsip Audit Backdate. Jika tetap hari ini, audit disimpan secara normal.
                </p>
              ) : null}
            </div>
          )}

          {/* Score Summary Banner + Live 3-Pillar BIB Preview */}
          <div className="px-3 sm:px-6 py-3 bg-zinc-950 border-b border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-3 sm:gap-5 flex-wrap">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold block">Total Audited Score</span>
                <span className="text-base font-black text-emerald-400 font-mono">
                  {totalAuditedScore} <span className="text-xs font-normal text-zinc-400">/ {totalMaxPossibleScore} Max</span>
                </span>
              </div>

              <div className="h-7 w-px bg-zinc-800 hidden sm:block" />

              <div>
                <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold block">Pencapaian Matrix</span>
                <span className="text-base font-black text-white font-mono">
                  {percentage}%
                </span>
              </div>

              <div className="h-7 w-px bg-zinc-800 hidden sm:block" />

              <div className="col-span-2 sm:col-span-1">
                <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold block">Proyeksi Skor BIB</span>
                <div className="flex items-baseline gap-2 flex-wrap">
                  {projectedTotalBib !== null ? (
                    <span className={`text-base font-black font-mono ${projectedTotalBib >= 80 ? 'text-emerald-400' : projectedTotalBib >= 70 ? 'text-amber-400' : 'text-rose-400'}`}>
                      {projectedTotalBib.toFixed(1)}
                    </span>
                  ) : (
                    <span className="text-base font-black text-amber-400">—</span>
                  )}
                  <span className="text-[11px] font-mono text-zinc-300">
                    B 30%:{projectedBehavior} · I 30%:{finalIntegrityScore !== null ? finalIntegrityScore : 'Belum'} · Bn 40%:{projectedBenchmark}
                  </span>
                </div>
              </div>
            </div>

            {lastDraftSavedAt && totalChangedCount > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Draft aman ({totalChangedCount} diubah · {formatDraftTime(lastDraftSavedAt)})</span>
                </span>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="min-h-[32px] px-2 text-xs text-zinc-300 hover:text-rose-300 underline underline-offset-2 transition"
                  title="Batalkan perubahan draft dan kembalikan ke nilai tersimpan di server"
                >
                  Reset
                </button>
              </div>
            )}
          </div>

          {/* Behavior Otomatis Strip (Bobot 30% BIB dari Log PDA/Kiosk & SOP) */}
          <div className="border-b border-zinc-800 bg-zinc-950/70 px-3 sm:px-6 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-white">Behavior Otomatis (30%):</span>
              <span className="font-mono font-black px-2 py-0.5 rounded-md border bg-emerald-500/10 text-emerald-300 border-emerald-500/30">
                {loadingBehavior ? '…' : `${projectedBehavior} / 100`}
              </span>
              {isUsingBackdate && manualBackdateBehavior.trim() !== '' ? (
                <span className="text-xs text-amber-300 font-semibold">
                  Override manual Backdate (log periode: {autoBehavior?.score ?? 0})
                </span>
              ) : autoBehavior ? (
                <span className="text-[11px] text-zinc-300 font-mono">
                  Pre-Shift {autoBehavior.checklistDays}/{autoBehavior.targetWorkDays} hr (40%) · Kuis {autoBehavior.quizDays}/{autoBehavior.targetWorkDays} hr (30%) · SOP {autoBehavior.sopCompleted}/{autoBehavior.sopTotal} (30%)
                </span>
              ) : null}
            </div>
            <span className="text-[11px] text-zinc-400 font-mono">
              Benchmark (40%) = Matriks Riil ({projectedBenchmark}/100)
            </span>
          </div>

          {/* Universal 4-Indicator Integrity Evaluation Strip (Berlaku adil untuk seluruh 9 role) */}
          <div
            ref={integritySectionRef}
            className={`border-b px-3 sm:px-6 py-3 text-xs ${activeSanctions.length > 0 ? 'bg-amber-950/25 border-amber-500/30' : !isIntegrityComplete ? 'bg-amber-950/15 border-amber-500/25' : 'bg-zinc-900/90 border-zinc-800'}`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <ShieldCheck className={`w-4 h-4 shrink-0 ${finalIntegrityScore === null ? 'text-amber-400' : finalIntegrityScore >= 85 ? 'text-emerald-400' : finalIntegrityScore >= 70 ? 'text-amber-400' : 'text-rose-400'}`} />
                <span className="font-bold text-white">Integritas Universal (30%):</span>
                {finalIntegrityScore !== null ? (
                  <span className={`font-mono font-black px-2 py-0.5 rounded-md border ${finalIntegrityScore >= 85 ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : finalIntegrityScore >= 70 ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-rose-500/10 text-rose-300 border-rose-500/30'}`}>
                    {finalIntegrityScore} / 100
                  </span>
                ) : (
                  <span className="font-mono font-bold px-2 py-0.5 rounded-md border bg-amber-500/10 text-amber-300 border-amber-500/30">
                    Belum Dinilai ({filledIntegrityCount}/4)
                  </span>
                )}
                {activeSanctions.length > 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{activeSanctions.length} Sanksi Aktif (-{activeSanctionPenalty} poin integritas)</span>
                  </span>
                ) : finalIntegrityScore !== null ? (
                  <span className="text-xs text-zinc-300">
                    Rubrik {rubricScore}/100 · Bebas sanksi disiplin aktif
                  </span>
                ) : (
                  <span className="text-xs text-amber-200/90">
                    Pilih nilai 1–5 pada ke-4 indikator di bawah sebelum menyimpan
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowIntegrityPanel((v) => !v)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-zinc-100 transition inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0"
              >
                <span>{showIntegrityPanel ? 'Sembunyikan 4 Indikator' : 'Atur 4 Indikator Integritas'}</span>
                {showIntegrityPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>

            {showIntegrityPanel && (
              <div className="mt-3 pt-3 border-t border-zinc-800/80 space-y-3 animate-fade-in">
                {activeSanctions.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span className="font-bold">Potongan Otomatis Sanksi Aktif:</span>
                      {activeSanctions.map((s) => (
                        <span key={s.id} className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/30 font-mono text-[11px] text-rose-200">
                          {VIOLATION_META[s.violationLevel]?.label || s.violationLevel} (-{SANCTION_INTEGRITY_PENALTY[s.violationLevel] ?? 10})
                        </span>
                      ))}
                    </div>
                    {finalIntegrityScore !== recommendedSystemIntegrity && (
                      <button
                        type="button"
                        onClick={() => {
                          setIntegrityRatings({ ...PERFECT_INTEGRITY_RATINGS });
                          setIntegrityTouched(true);
                          setIsDirty(true);
                          setSaveError(null);
                          setValidationError(null);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold transition shrink-0"
                      >
                        Terapkan Saran Sistem ({recommendedSystemIntegrity})
                      </button>
                    )}
                  </div>
                )}

                {/* Panduan Rubrik Skala 1–5 (BARS / Likert 5-Tingkat, selaras Level 1–5 Matriks) */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-zinc-950/90 border border-cyan-500/25 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-300">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>Panduan Parameter Skala 1–5 (Standar Rubrik Perilaku / Likert 5-Tingkat)</span>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-400">
                      Rumus: (Total 4 Indikator / 20) × 100 − Sanksi Aktif
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5">
                    {INTEGRITY_SCALE_GUIDE.map((g) => (
                      <div key={g.level} className="px-2 py-1.5 rounded-lg bg-zinc-900/90 border border-zinc-800 flex sm:flex-col items-start gap-1.5 sm:gap-1">
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[11px] font-black shrink-0 ${g.badgeCls}`}>
                          {g.level} · {g.label}
                        </span>
                        <span className="text-[11px] text-zinc-300 leading-snug">{g.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {INTEGRITY_INDICATORS.map((ind) => {
                    const val = integrityRatings[ind.key];
                    const isMissing = val === null;
                    const selectedGuide = val !== null ? INTEGRITY_SCALE_GUIDE.find((g) => g.level === val) : null;
                    return (
                      <div
                        key={ind.key}
                        className={`p-3 rounded-xl bg-zinc-950 border flex flex-col justify-between gap-2.5 transition ${
                          isMissing
                            ? validationError
                              ? 'border-rose-500/60'
                              : 'border-amber-500/35'
                            : 'border-zinc-800'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="text-xs font-bold text-white">{ind.label}</div>
                            {isMissing ? (
                              <span className="text-[11px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0">
                                Pilih
                              </span>
                            ) : selectedGuide ? (
                              <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${selectedGuide.badgeCls}`}>
                                {selectedGuide.label}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-zinc-400 leading-snug mt-1">{ind.desc}</div>
                        </div>
                        <div className="flex items-center gap-1.5 pt-1">
                          {[1, 2, 3, 4, 5].map((ratingNum) => {
                            const active = val === ratingNum;
                            const guide = INTEGRITY_SCALE_GUIDE[ratingNum - 1];
                            return (
                              <button
                                key={ratingNum}
                                type="button"
                                onClick={() => handleIntegrityChange(ind.key, ratingNum)}
                                aria-pressed={active}
                                className={`flex-1 min-h-[40px] rounded-lg text-sm font-black font-mono border transition active:scale-95 ${
                                  active
                                    ? ratingNum >= 4
                                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                                      : ratingNum === 3
                                      ? 'bg-amber-600 text-white border-amber-400 shadow-sm'
                                      : 'bg-rose-600 text-white border-rose-400 shadow-sm'
                                    : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-zinc-500 hover:text-white'
                                }`}
                                title={`${ratingNum} (${guide.label}): ${guide.desc}`}
                              >
                                {ratingNum}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Catatan Evaluasi Pengawas (Opsional, ikut terekam di Kartu Rapor Penilaian) */}
                <div className="pt-1">
                  <input
                    type="text"
                    value={supervisorNotes}
                    onChange={(e) => {
                      setSupervisorNotes(e.target.value);
                      setIsDirty(true);
                    }}
                    maxLength={300}
                    placeholder="Catatan evaluasi pengawas untuk arsip kartu rapor (opsional, misal: pertahankan akurasi WMS, tingkatkan kecepatan bongkar)..."
                    className="w-full min-h-[40px] bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none transition"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rules guide expansion panel */}
          {showRulesGuide && (
            <div
              ref={rulesGuideRef}
              className="bg-zinc-950/95 border-b border-zinc-800 px-3 sm:px-6 py-4 animate-fade-in"
            >
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-800/80">
                <div className="flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-cyan-400" />
                  <h4 className="font-bold text-xs text-white uppercase tracking-wider">Acuan Penilaian Matrix (Level 1 – 5)</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRulesGuide(false)}
                  className="min-h-[34px] px-2.5 rounded-lg text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-1 font-semibold transition"
                >
                  Tutup Acuan ✕
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {scoringRules.map((rule) => {
                  const colorMap: Record<number, { border: string; badge: string; text: string }> = {
                    1: { border: 'border-zinc-800', badge: 'bg-zinc-800 text-zinc-200', text: 'text-zinc-300' },
                    2: { border: 'border-blue-900/40', badge: 'bg-blue-950 text-blue-300', text: 'text-blue-200' },
                    3: { border: 'border-amber-900/40', badge: 'bg-amber-950 text-amber-300', text: 'text-amber-200' },
                    4: { border: 'border-indigo-900/40', badge: 'bg-indigo-950 text-indigo-300', text: 'text-indigo-200' },
                    5: { border: 'border-emerald-900/40', badge: 'bg-emerald-950 text-emerald-300', text: 'text-emerald-200' },
                  };
                  const style = colorMap[rule.level] || colorMap[1];
                  const lines = rule.description.replace(/\\n/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);

                  return (
                    <div key={rule.level} className={`p-3 rounded-xl bg-zinc-900/90 border ${style.border} flex flex-col justify-between`}>
                      <div>
                        <div className="flex items-center justify-between mb-1.5 gap-2">
                          <span className={`text-[11px] font-black px-2 py-0.5 rounded-md ${style.badge}`}>
                            Level {rule.level}
                          </span>
                          <span className="text-xs font-bold text-white">{rule.name}</span>
                        </div>
                        <div className="space-y-1 mt-1">
                          {lines.map((lineText, idx) => (
                            <p key={idx} className="text-xs text-zinc-300 leading-snug">
                              {lineText}
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="px-3 sm:px-6 py-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
              <span className="text-xs font-bold text-zinc-300 flex items-center gap-1 shrink-0 mr-1">
                <Filter className="w-3.5 h-3.5 text-zinc-400" /> Filter:
              </span>
              {competencyTypes.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setSelectedType(type)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                    selectedType === type
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
            <span className="text-xs text-zinc-400 shrink-0 hidden sm:inline">
              Menampilkan {filteredItems.length} item
            </span>
          </div>

          {/* Item List Form (berada di dalam Single Scrollable Body, tanpa nested overflow) */}
          <div className="px-3 sm:px-6 py-3 sm:py-4 space-y-3">
            {filteredItems.map((item, idx) => {
              const maxForRole = item.maxScores[roleColumnKey] ?? 0;
              const currentScore = scores[item.id] ?? 0;
              const isRelevant = maxForRole > 0;
              const quickScores = isRelevant && maxForRole <= 10
                ? Array.from({ length: Math.floor(maxForRole) + 1 }, (_, n) => n)
                : [];

              return (
                <div
                  key={item.id}
                  className={`p-3.5 sm:p-4 rounded-xl border transition ${
                    isRelevant
                      ? 'bg-zinc-900 border-zinc-800'
                      : 'bg-zinc-950/40 border-zinc-900 opacity-60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">

                    {/* Item Description */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <span className="text-[11px] font-bold px-2 py-0.5 bg-zinc-800 text-emerald-400 rounded border border-zinc-700 uppercase">
                          {item.type}
                        </span>
                        <span className="text-[11px] text-zinc-300 font-semibold">{item.category}</span>
                        <span className="text-[11px] text-zinc-400 font-mono">#{idx + 1}</span>
                        <span className="text-[11px] font-black text-amber-400 font-mono sm:hidden ml-auto">
                          Maks {maxForRole}
                        </span>
                      </div>

                      <h4 className="font-bold text-white text-sm sm:text-xs leading-snug break-words">{item.title}</h4>
                      <p className="text-xs text-zinc-300 sm:text-zinc-400 mt-1 leading-relaxed break-words">{item.definition}</p>
                    </div>

                    {/* Input Score Field — 1-Tap Quick Buttons + Compact Decimal Input */}
                    <div className="shrink-0 flex flex-col sm:items-end gap-2 border-t sm:border-t-0 pt-2.5 sm:pt-0 border-zinc-800">
                      <div className="hidden sm:flex items-center gap-1.5 text-right">
                        <span className="text-[11px] text-zinc-400 font-bold">Maks Peran:</span>
                        <span className="text-xs font-black text-amber-400 font-mono">{maxForRole} Poin</span>
                      </div>

                      {isRelevant ? (
                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                          {/* Deretan tombol tap cepat 0..maxForRole untuk HP/PDA */}
                          {quickScores.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Pilih cepat skor ${item.title}`}>
                              {quickScores.map((scoreOption) => {
                                const isActive = Math.abs(currentScore - scoreOption) < 0.001;
                                const isHighTier = scoreOption > 0 && scoreOption >= Math.ceil(maxForRole * 0.6);
                                return (
                                  <button
                                    key={scoreOption}
                                    type="button"
                                    onClick={() => handleScoreChange(item.id, String(scoreOption), maxForRole)}
                                    aria-pressed={isActive}
                                    aria-label={`Set nilai ${scoreOption} dari ${maxForRole}`}
                                    className={`min-w-[38px] min-h-[38px] px-2 rounded-lg text-sm font-black font-mono border transition active:scale-95 ${
                                      isActive
                                        ? isHighTier
                                          ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                                          : 'bg-amber-600 text-white border-amber-400 shadow-sm'
                                        : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:border-zinc-500 hover:text-white'
                                    }`}
                                  >
                                    {scoreOption}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Input angka kompak untuk nilai desimal (.5) */}
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max={maxForRole}
                              step="0.5"
                              value={currentScore}
                              onChange={(e) => handleScoreChange(item.id, e.target.value, maxForRole)}
                              aria-label={`Input nilai desimal ${item.title}`}
                              className={`w-16 min-h-[38px] px-2 py-1.5 text-center font-bold text-sm font-mono rounded-lg border transition focus:outline-none ${
                                currentScore > maxForRole
                                  ? 'bg-rose-950 border-rose-500 text-rose-300'
                                  : 'bg-zinc-950 border-zinc-700 text-white focus:border-emerald-500'
                              }`}
                            />
                            <span className="text-xs text-zinc-400 font-bold font-mono">/ {maxForRole}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between sm:justify-end gap-2">
                          <span className="text-xs text-zinc-500 font-medium">Tidak berlaku untuk peran ini</span>
                          <span className="text-xs text-zinc-500 font-bold font-mono">0 / 0</span>
                        </div>
                      )}
                    </div>

                  </div>
                </div>
              );
            })}
          </div>

        </div>

        {/* LAYER 3: Sticky Bottom Action Bar (shrink-0, compact, selalu terlihat di HP/PDA) */}
        <div className="px-3 sm:px-6 py-2.5 sm:py-3 bg-zinc-950/95 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 shrink-0 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]">
          <div className="flex items-center justify-between sm:justify-start gap-2.5 sm:gap-3 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 font-mono text-xs flex-wrap">
              <span className="text-zinc-400">
                B:<strong className="text-zinc-100 ml-0.5">{loadingBehavior ? '…' : projectedBehavior}</strong>
              </span>
              <span className="text-zinc-600">/</span>
              <span className="text-zinc-400">
                I:<strong className={`ml-0.5 ${finalIntegrityScore === null ? 'text-amber-400' : 'text-zinc-100'}`}>
                  {finalIntegrityScore !== null ? finalIntegrityScore : `${filledIntegrityCount}/4`}
                </strong>
              </span>
              <span className="text-zinc-600">/</span>
              <span className="text-zinc-400">
                Bn:<strong className="text-zinc-100 ml-0.5">{projectedBenchmark}</strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-zinc-500 text-xs">→</span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">BIB</span>
              {projectedTotalBib !== null ? (
                <span className={`text-sm sm:text-base font-black font-mono px-2 py-0.5 rounded-md border ${
                  projectedTotalBib >= 80
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : projectedTotalBib >= 70
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                }`}>
                  {projectedTotalBib.toFixed(1)}
                </span>
              ) : (
                <span className="text-sm font-black font-mono px-2 py-0.5 rounded-md border bg-amber-500/10 text-amber-300 border-amber-500/30">
                  —
                </span>
              )}
            </div>
            <span className="hidden lg:inline text-[11px] text-zinc-500 truncate">
              · Auto-save draft lokal aktif
            </span>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className={`w-full sm:w-auto min-h-[44px] px-5 py-2.5 disabled:opacity-50 text-white font-bold text-sm rounded-xl transition flex items-center justify-center gap-2 shrink-0 shadow-md active:scale-[0.99] ${
              isUsingBackdate
                ? 'bg-amber-600 hover:bg-amber-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            <Save className="w-4 h-4 shrink-0" />
            <span>
              {saving
                ? 'Menyimpan…'
                : isUsingBackdate
                  ? `Simpan Backdate (${selectedAuditDate})`
                  : 'Simpan Penilaian'}
            </span>
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
};
