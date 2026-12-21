export type RoleType = string;
export type SystemRole = 'worker' | 'supervisor' | 'hse' | 'ga' | 'hr' | 'admin';
export type DefaultTierType = 'Novice Operational' | 'Pro Specialist' | 'Elite Logistician' | 'Legendary Champion';
export type TierType = DefaultTierType | (string & {});

export interface TierConfig {
  id: string;
  name: string;
  minPoints: number;
  level: number;
  badgeColor: string;
  badgeBg: string;
  badgeBorder: string;
  icon: string;
}

export interface BibScores {
  behavior: number;   // Max 100 (Weight: 30% — Otomatis dari Pre-Shift, Kuis & SOP)
  integrity: number;  // Max 100 (Weight: 30% — 4 Indikator Universal − Penalti Sanksi Aktif)
  benchmark: number;  // Max 100 (Weight: 40% — 100% Murni Audit Matriks 54 Item, Nilai Riil)
  totalScore: number; // Weighted average (0-100)
}

export interface WorkerProfile {
  id: string;
  userId?: string;
  email?: string;
  name: string;
  employeeId: string;
  role: RoleType;
  division: string;
  avatar: string;
  streakDays: number;
  totalPoints: number;
  operationalPoints?: number;
  prestigePoints?: number;
  tier: TierType;
  bibScores: BibScores;
  dailyQuizCompleted: boolean;
  preShiftChecklistDone: boolean;
  lastActivityDate?: string;
  mustChangePassword?: boolean;
  status?: 'active' | 'inactive' | 'pending_approval' | 'rejected' | 'resigned';
  resignedAt?: string;
  resignationReason?: string;
  settlementStatus?: 'pending' | 'settled';
  accountType?: SystemRole;
  competencyAuditScores?: Record<string, number>;
  pointsExpiryWarning?: {
    pointsExpiring: number;
    expiryDate: string;
    daysRemaining: number;
  };
}

export interface PointsExpiryRecord {
  workerId: string;
  pointsExpired: number;
  expiredAt: string;
  reason: string;
  previousPoints: number;
  remainingPoints: number;
}

export interface ScoreHistoryEntry {
  id: string;
  workerId: string;
  bibScore: number;
  totalPoints: number;
  recordedAt: string;
}

export interface CompetencyItem {
  id: string;
  kompetensi: string;
  type: string;
  category: string;
  title: string;
  definition: string;
  maxScores: Record<string, number>;
}

export interface ScoringRule {
  level: number;
  name: string;
  description: string;
}

export interface WorkerCompetencyAudit {
  workerId: string;
  scores: Record<string, number>;
  totalScore: number;
  maxPossibleScore: number;
  percentage: number;
  updatedAt?: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
  pointsReward: number;
  category: string;
}

export interface RewardItem {
  id: string;
  title: string;
  category: string;
  pointsRequired: number;
  iconName: string;
  description: string;
  availableStock: number;
  monthlyStockLimit?: number;
  badgeTag?: string;
  minTier?: TierType | string;
  maxClaimsPerMonth?: number;
}

export interface RewardHistory {
  id: string;
  itemTitle: string;
  pointsSpent: number;
  deductedOperational?: number;
  deductedPrestige?: number;
  redeemedAt: string;
  redemptionCode: string;
  status?: 'pending' | 'processing' | 'ready_for_pickup' | 'completed' | 'cancelled';
  expiryDate?: string;
  fulfilledAt?: string;
  fulfilledBy?: string;
  fulfilledByName?: string;
  createdAt?: string;
}

export interface LeaderboardEntry {
  rank: number;
  workerId: string;
  name: string;
  role: RoleType;
  division: string;
  avatar: string;
  totalScore: number;
  streakDays: number;
  tier: TierType;
  totalPoints: number;
}

export interface AuditInput {
  workerId: string;
  behaviorScore: number;
  integrityScore: number;
  benchmarkScore: number;
  notes: string;
}

// ─── PRD §9 — New Feature Types ─────────────────────────────────────────────

export interface Announcement {
  id: string;
  title: string;
  content: string;
  priority: 'normal' | 'urgent' | 'info';
  createdBy?: string;
  isActive: boolean;
  startsAt?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  condition: string;
  threshold: number;
}

export interface WorkerBadge {
  id: string;
  workerId: string;
  badgeId: string;
  badge: Badge;
  awardedAt: string;
}

export interface IncidentReportHistory {
  status: IncidentReport['status'];
  updatedBy: string;
  updatedAt: string;
  note?: string;
}

export interface IncidentReport {
  id: string;
  workerId: string;
  workerName?: string;
  incidentType: 'near_miss' | 'injury' | 'property_damage' | 'unsafe_condition' | 'other';
  location: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'resolved' | 'closed';
  occurredAt: string;
  createdAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
  photoUrl?: string;
  gdriveFolderId?: string;
  originalSizeKb?: number;
  compressedSizeKb?: number;
  pointsAwarded?: boolean;
  rootCause?: string;
  correctiveAction?: string;
  assignedPic?: string;
  dueDate?: string;
  afterPhotoUrl?: string;
  capaStatus?: 'pending_action' | 'action_taken' | 'verified_closed';
  picWorkerId?: string;
  history?: IncidentReportHistory[];
}

export type ActivityAction =
  | 'login'
  | 'logout'
  | 'password_reset'
  | 'profile_update'
  | 'badge_awarded'
  | 'quiz_completed'
  | 'checklist_completed'
  | 'incident_reported'
  | 'kudo_sent'
  | 'kudo_received'
  | 'shift_handover'
  | 'sop_completed'
  | 'kaizen_submitted'
  | 'kaizen_approved'
  | 'disciplinary_issued'
  | 'disciplinary_retraining_completed'
  | 'audit_5s_completed'
  | 'sio_registered'
  | 'ppe_distributed'
  | 'ppe_damaged'
  | 'notification_broadcast'
  | 'role_mutated'
  | 'admin_created'
  | 'admin_status_toggled'
  | 'points_refunded'
  | 'points_expired'
  | 'redemption_rejected'
  | 'worker_offboarded'
  | 'worker_reactivated'
  | 'competency_audit_backdate'
  | 'training_assigned'
  | 'training_completed'
  | 'training_cancelled'
  | 'training_deadline_extended'
  | 'training_coaching_unlocked'
  | 'training_score_adjusted'
  | 'training_offline_recorded';

export interface WorkerRoleMutation {
  id: string;
  workerId: string;
  workerName?: string;
  previousRole: string;
  previousDivision: string;
  newRole: string;
  newDivision: string;
  archivedBibBehavior: number;
  archivedBibIntegrity: number;
  archivedBibBenchmark: number;
  archivedBibTotal: number;
  archivedCompetencyScores?: Record<string, number>;
  mutatedAt: string;
  mutatedBy: string;
  reason: string;
}

export interface ActivityLog {
  id: string;
  workerId?: string;
  workerName?: string;
  action: ActivityAction;
  detail?: string;
  createdAt: string;
}

export interface DivisionStat {
  division: string;
  workerCount: number;
  avgBibScore: number;
  avgTotalPoints: number;
  tierDistribution: Record<string, number>;
  quizCompletionRate: number;
}

export interface AuditIntegrityRatingsSnapshot {
  honesty: number;
  punctuality: number;
  compliance: number;
  accountability: number;
}

export interface AuditCategorySummarySnapshot {
  category: string;
  auditedScore: number;
  maxScore: number;
  percentage: number;
  itemCount: number;
}

export interface CompetencyAuditSession {
  id: string;
  workerId: string;
  workerName: string;
  employeeId?: string;
  roleSnapshot: string;
  divisionSnapshot: string;
  auditedAt: string;
  periodMonth: string; // 'YYYY-MM' (WIB)
  auditorId?: string;
  auditorName: string;
  bibBehavior: number;
  bibIntegrity: number;
  bibBenchmark: number;
  bibTotalScore: number;
  matrixScoreAchieved: number;
  matrixScoreMax: number;
  matrixPercentage: number;
  integrityRatings?: AuditIntegrityRatingsSnapshot | null;
  activeSanctionPenalty: number;
  integrityNotes?: string;
  categorySummaries?: AuditCategorySummarySnapshot[] | null;
  itemScores?: Record<string, number> | null;
  supervisorNotes?: string;
}

