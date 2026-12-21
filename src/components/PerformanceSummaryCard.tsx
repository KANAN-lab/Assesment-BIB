import React from 'react';
import { Target, Trophy, Flame, TrendingUp, Award, CheckCircle2, ShieldCheck } from 'lucide-react';
import { WorkerProfile } from '../types/assessment';
import { SystemConfigService } from '../domain/SystemConfigService';

interface PerformanceSummaryCardProps {
  worker: WorkerProfile;
  onOpenCompetencyModal: () => void;
}

export const PerformanceSummaryCard: React.FC<PerformanceSummaryCardProps> = ({
  worker,
  onOpenCompetencyModal,
}) => {
  // Dynamic system configuration (Tier & point targets)
  const config = SystemConfigService.getConfig();
  const FALLBACK_TIERS = [
    { name: 'Novice Operational', minPoints: 0 },
    { name: 'Pro Specialist', minPoints: 500 },
    { name: 'Elite Logistician', minPoints: 1500 },
    { name: 'Legendary Champion', minPoints: 3000 },
  ];

  const customTiers = (config as { customTiers?: Array<{ name: string; minPoints: number }> }).customTiers;
  const configuredTiers =
    Array.isArray(customTiers) && customTiers.length > 0
      ? customTiers
      : SystemConfigService.getTierConfigs();
  const sortedTiers = (configuredTiers.length > 0 ? configuredTiers : FALLBACK_TIERS)
    .map((t) => ({ name: t.name, minPoints: Number(t.minPoints) || 0 }))
    .sort((a, b) => a.minPoints - b.minPoints);

  // Hitung target tier berikutnya berdasarkan konfigurasi Tier resmi
  const getNextTierGoal = (currentPoints: number) => {
    const nextTierDef = sortedTiers.find((t) => t.minPoints > currentPoints);
    if (nextTierDef) {
      return {
        targetPoints: nextTierDef.minPoints,
        nextTier: nextTierDef.name,
        remaining: Math.max(0, nextTierDef.minPoints - currentPoints),
        isMaxTier: false,
      };
    }
    const highestTier = sortedTiers[sortedTiers.length - 1] || FALLBACK_TIERS[FALLBACK_TIERS.length - 1];
    return {
      targetPoints: Math.max(1, highestTier.minPoints),
      nextTier: highestTier.name,
      remaining: 0,
      isMaxTier: true,
    };
  };

  const tierGoal = getNextTierGoal(worker.totalPoints);
  const tierProgressPct = tierGoal.isMaxTier
    ? 100
    : Math.min(100, Math.round((worker.totalPoints / Math.max(1, tierGoal.targetPoints)) * 100));

  const dailyTargetPts = config.dailyQuizRewardPoints + config.preShiftRewardPoints;
  const weeklyTargetPts = Math.max(1, dailyTargetPts * 7);
  const activeWeeklyPts = Math.max(
    0,
    worker.operationalPoints !== undefined ? worker.operationalPoints : worker.totalPoints
  );
  const weeklyPct = Math.min(100, Math.round((activeWeeklyPts / weeklyTargetPts) * 100));

  return (
    <div className="card p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400" />
            Target & Progress Performa
          </h3>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Target aktivitas harian: Kuis Safety (+{config.dailyQuizRewardPoints} PTS) & Pre-Shift (+{config.preShiftRewardPoints} PTS) · {weeklyTargetPts} PTS/minggu
          </p>
        </div>
        <button
          onClick={onOpenCompetencyModal}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 text-xs font-bold border border-indigo-500/30 rounded-xl transition"
          title="Lihat Rincian Matrix Kompetensi Saya"
        >
          <Award className="w-3.5 h-3.5 text-indigo-400" />
          Detail Kompetensi
        </button>
      </div>

      {/* Grid: 2 Progress Bars (Weekly Goal & Tier Advancement) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

        {/* Card 1: Target Poin Mingguan */}
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-400" />
              Target Aktivitas Mingguan
            </span>
            <span className="text-xs font-black text-amber-400">{weeklyPct}%</span>
          </div>

          <div>
            <div className="flex items-baseline justify-between text-[11px] mb-1">
              <span className="text-white font-bold font-mono">{activeWeeklyPts} / {weeklyTargetPts} PTS</span>
              <span className="text-zinc-500">Target {dailyTargetPts} PTS/hari</span>
            </div>
            <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden">
              <div
                className="h-full bg-amber-400 rounded-full transition-all duration-700"
                style={{ width: `${weeklyPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Card 2: Milestone Tier Berikutnya */}
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-emerald-400" />
              Menuju {tierGoal.nextTier}
            </span>
            <span className="text-xs font-black text-emerald-400">{tierProgressPct}%</span>
          </div>

          <div>
            <div className="flex items-baseline justify-between text-[11px] mb-1">
              <span className="text-white font-bold font-mono">{worker.totalPoints} / {tierGoal.targetPoints} PTS</span>
              <span className="text-zinc-500">
                {tierGoal.remaining > 0 ? `${tierGoal.remaining} pts lagi` : 'Tier Max! 🎉'}
              </span>
            </div>
            <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-700"
                style={{ width: `${tierProgressPct}%` }}
              />
            </div>
          </div>
        </div>

      </div>

      {/* Footer: Streak Active & Status Insiden */}
      <div className="border-t border-zinc-800/60 pt-3 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-zinc-300 font-medium">
            Streak Aktif: <strong className="text-amber-300 font-bold">{worker.streakDays} Hari</strong>
          </span>
        </div>
        <div className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" /> Zero Harm K3
        </div>
      </div>
    </div>
  );
};
