import type { WorkerProfile, TierType, BibScores } from '../types/assessment';
import { SystemConfigService } from './SystemConfigService';
import { getTodayWibDateString, getWibDateString } from '../lib/dateUtils';

export class WorkerEntity {
  public static calculateTier(totalPoints: number): TierType {
    const tierConfig = SystemConfigService.getTierByPoints(totalPoints);
    return tierConfig.name as TierType;
  }

  public static resolveHigherTier(tierA?: string, tierB?: string): TierType {
    const levelA = SystemConfigService.getTierLevel(tierA);
    const levelB = SystemConfigService.getTierLevel(tierB);
    if (levelA >= levelB && tierA) {
      return tierA as TierType;
    }
    return (tierB || 'Bronze') as TierType;
  }

  public static getStreakMultiplier(streakDays: number): number {
    if (streakDays >= 30) return 2.0;
    if (streakDays >= 14) return 1.5;
    if (streakDays >= 7) return 1.2;
    return 1.0;
  }

  public static calculateStreakBonusPoints(streakDays: number, basePoints: number): number {
    const multiplier = this.getStreakMultiplier(streakDays);
    return Math.round(basePoints * multiplier);
  }

  public static calculateBibTotal(behavior: number, integrity: number, benchmark: number): number {
    const weighted = (behavior * 0.35) + (integrity * 0.30) + (benchmark * 0.35);
    return Math.round(weighted * 10) / 10;
  }

  // Kriteria tunggal "Sudah Audit Matriks Resmi" (bukan sekadar baca 1 SOP Benchmark 2.5)
  public static isOfficiallyAudited(
    worker: Pick<WorkerProfile, 'bibScores' | 'competencyAuditScores'>
  ): boolean {
    return (
      (worker.bibScores?.behavior ?? 0) > 0 ||
      Boolean(worker.competencyAuditScores && Object.keys(worker.competencyAuditScores).length > 0)
    );
  }

  public static determineGrade(bibTotalScore: number): 'A+' | 'A' | 'B' | 'C' {
    if (bibTotalScore >= 90) return 'A+';
    if (bibTotalScore >= 80) return 'A';
    if (bibTotalScore >= 70) return 'B';
    return 'C';
  }

  public static isDailyResetNeeded(lastActivityDate?: string): boolean {
    if (!lastActivityDate) return false;
    const today = getTodayWibDateString();
    const lastDate = getWibDateString(lastActivityDate);
    return today !== lastDate;
  }

  public static updateProfileWithPoints(
    profile: WorkerProfile,
    additionalBasePoints: number,
    incrementStreak: boolean = false
  ): { updatedProfile: WorkerProfile; pointsAwarded: number; tierChanged: boolean } {
    const newStreak = incrementStreak ? profile.streakDays + 1 : profile.streakDays;
    const pointsAwarded = this.calculateStreakBonusPoints(newStreak, additionalBasePoints);
    const newTotalPoints = profile.totalPoints + pointsAwarded;
    const newTier = this.calculateTier(newTotalPoints);
    const tierChanged = newTier !== profile.tier;

    return {
      updatedProfile: {
        ...profile,
        streakDays: newStreak,
        totalPoints: newTotalPoints,
        tier: newTier,
      },
      pointsAwarded,
      tierChanged,
    };
  }
}
