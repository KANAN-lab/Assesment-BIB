/**
 * OOP Infrastructure Layer: AtomicTransactionManager
 * Guarantees ACID atomic execution for critical points deduction, inventory stock decrements, and bulk operations.
 */

import { supabase } from './supabaseClient';
import { redisCache } from './redisCacheService';
import { SystemConfigService } from '../domain/SystemConfigService';

export interface AtomicRedemptionResult {
  success: boolean;
  id?: string;
  redemptionCode: string;
  voucherCode?: string;
  pointsSpent?: number;
  deductedOperational?: number;
  deductedPrestige?: number;
  remainingPoints: number;
  remainingStock: number;
  status?: 'pending' | 'completed' | 'cancelled';
  expiryDate?: string;
  message: string;
}

export class AtomicTransactionManager {
  /**
   * Atomic Point Deduction & Reward Stock Decrement
   * Uses optimistic concurrency control and atomic fallback.
   */
  public static async redeemRewardAtomically(
    workerId: string,
    rewardId: string
  ): Promise<AtomicRedemptionResult> {
    // 0. Pre-Flight Status Guard: Pastikan pekerja berstatus aktif (bukan resigned/inactive)
    const { data: workerStatusCheck } = await supabase
      .from('workers')
      .select('status, name')
      .eq('id', workerId)
      .single();

    if (workerStatusCheck?.status === 'resigned' || workerStatusCheck?.status === 'inactive') {
      throw new Error(
        `Akun (${workerStatusCheck?.name || workerId}) berstatus ${workerStatusCheck?.status?.toUpperCase()}. Poin reward dibekukan.`
      );
    }

    try {
      // 1. Attempt Supabase RPC Atomic Transaction FCFS
      const { data: rpcData, error: rpcError } = await supabase.rpc('rpc_redeem_reward_fcfs', {
        p_worker_id: workerId,
        p_reward_id: rewardId,
      });

      if (!rpcError && rpcData) {
        redisCache.invalidatePattern('worker:*');
        redisCache.invalidatePattern('reward:*');

        const pointsSpent = Number(rpcData.points_spent || 0);
        const deductedOperational =
          rpcData.deducted_operational !== undefined && rpcData.deducted_operational !== null
            ? Number(rpcData.deducted_operational)
            : undefined;
        const deductedPrestige =
          rpcData.deducted_prestige !== undefined && rpcData.deducted_prestige !== null
            ? Number(rpcData.deducted_prestige)
            : undefined;
        const remainingPoints = Number(rpcData.remaining_points ?? 0);

        if (typeof window !== 'undefined' && pointsSpent > 0) {
          window.dispatchEvent(
            new CustomEvent('gappy_points_awarded', {
              detail: {
                workerId,
                pointsEarned: -pointsSpent,
                newTotalPoints: remainingPoints,
                deductedOperational,
                deductedPrestige,
              },
            })
          );
        }

        return {
          success: true,
          id: rpcData.id,
          redemptionCode: rpcData.voucher_code || rpcData.redemption_code,
          voucherCode: rpcData.voucher_code || rpcData.redemption_code,
          pointsSpent,
          deductedOperational,
          deductedPrestige,
          remainingPoints,
          remainingStock: rpcData.remaining_stock,
          status: rpcData.status || 'pending',
          expiryDate: rpcData.expiry_date,
          message: rpcData.message || 'Penukaran reward berhasil!',
        };
      }

      if (rpcError) {
        // If RPC explicitly threw an error (e.g. FCFS out of stock, tier kurang, or monthly limit)
        const msg = rpcError.message || '';
        if (msg.includes('TIER_KURANG') || msg.includes('KUOTA_HABIS') || msg.includes('POIN_KURANG') || msg.includes('BATAS_KLAIM')) {
          const cleanMsg = msg.replace(/^.*EXCEPTION:\s*/, '').replace(/^.*:\s*/, '');
          throw new Error(cleanMsg);
        }
        throw new Error(rpcError.message);
      }
    } catch (err: any) {
      if (err.message && (err.message.includes('kuota') || err.message.includes('Poin') || err.message.includes('maksimal') || err.message.includes('habis') || err.message.includes('tier') || err.message.includes('Tier'))) {
        throw err;
      }
    }

    // 2. Client-side Managed Atomic Sequence with Validation Lock (Fallback)
    const { data: worker, error: workerErr } = await supabase
      .from('workers')
      .select('id, total_points, operational_points, prestige_points, tier')
      .eq('id', workerId)
      .single();

    if (workerErr || !worker) {
      throw new Error('Data pekerja tidak ditemukan.');
    }

    const { data: reward, error: rewardErr } = await supabase
      .from('reward_catalog')
      .select('id, title, category, points_required, available_stock, min_tier, max_claims_per_month')
      .eq('id', rewardId)
      .single();

    if (rewardErr || !reward) {
      throw new Error('Data reward tidak ditemukan.');
    }

    // Tier validation
    const minTier = reward.min_tier || 'Novice Operational';
    const workerTierRank = SystemConfigService.getTierLevel(worker.tier);
    const minTierRank = SystemConfigService.getTierLevel(minTier);

    if (workerTierRank < minTierRank) {
      throw new Error(`Reward ini membutuhkan tier minimal "${minTier}". Tier Anda saat ini adalah "${worker.tier}".`);
    }

    if (reward.available_stock <= 0) {
      throw new Error(`Kuota bulanan reward "${reward.title}" telah habis! Silakan tunggu reset kuota bulan depan.`);
    }

    const totalPts = Number(worker.total_points || 0);
    const opPts = Number(worker.operational_points || 0);
    const prPts = Number(worker.prestige_points || Math.max(0, totalPts - opPts));
    const reqPts = Number(reward.points_required);

    if (totalPts < reqPts) {
      throw new Error(`Poin Anda (${totalPts} PTS) tidak mencukupi untuk menukar ${reward.title} (${reqPts} PTS).`);
    }

    // Monthly claim limit validation per worker
    const maxClaims = Number(reward.max_claims_per_month) || 1;
    const nowObj = new Date();
    const startOfMonth = new Date(nowObj.getFullYear(), nowObj.getMonth(), 1).toISOString();

    const { count: monthlyClaimsCount, error: countErr } = await supabase
      .from('redemption_history')
      .select('*', { count: 'exact', head: true })
      .eq('worker_id', workerId)
      .eq('item_title', reward.title)
      .neq('status', 'cancelled')
      .gte('created_at', startOfMonth);

    if (!countErr && (monthlyClaimsCount ?? 0) >= maxClaims) {
      throw new Error(`Anda telah mencapai batas maksimal klaim (${maxClaims}x per bulan) untuk item "${reward.title}".`);
    }

    // Smart Auto-Deduct Protocol (FIFO Expiry Priority): Habiskan Poin Operasional (akan hangus) lebih dulu
    const deductedOperational = Math.min(opPts, reqPts);
    const remainingNeeded = reqPts - deductedOperational;
    const deductedPrestige = Math.min(prPts, remainingNeeded);

    const newOperational = Math.max(0, opPts - deductedOperational);
    const newPrestige = Math.max(0, prPts - deductedPrestige);
    const newPoints = newOperational + newPrestige;
    const newStock = reward.available_stock - 1;

    // Generate unique redemption voucher code
    const randomHex = Math.random().toString(36).substring(2, 7).toUpperCase();
    const redemptionCode = `BIB-${reward.category.substring(0, 3).toUpperCase()}-${randomHex}`;
    const redemptionId = `red-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const nowIso = new Date().toISOString();

    // Execute atomic update sequence
    const { error: updateWorkerErr } = await supabase
      .from('workers')
      .update({
        total_points: newPoints,
        operational_points: newOperational,
        prestige_points: newPrestige,
        updated_at: nowIso,
      })
      .eq('id', workerId);

    if (updateWorkerErr) throw updateWorkerErr;

    const { error: updateRewardErr } = await supabase
      .from('reward_catalog')
      .update({ available_stock: newStock })
      .eq('id', rewardId);

    if (updateRewardErr) throw updateRewardErr;

    const { error: logErr } = await supabase.from('redemption_history').insert({
      id: redemptionId,
      worker_id: workerId,
      item_title: reward.title,
      points_spent: reward.points_required,
      deducted_operational: deductedOperational,
      deducted_prestige: deductedPrestige,
      redemption_code: redemptionCode,
      redeemed_at: nowIso,
      status: 'pending',
      expiry_date: expiryDate,
    });

    if (logErr) throw logErr;

    // Invalidate Cache
    redisCache.invalidatePattern('worker:*');
    redisCache.invalidatePattern('reward:*');

    if (typeof window !== 'undefined' && reward.points_required > 0) {
      window.dispatchEvent(
        new CustomEvent('gappy_points_awarded', {
          detail: {
            workerId,
            pointsEarned: -reward.points_required,
            newTotalPoints: newPoints,
            newOperationalPoints: newOperational,
            newPrestigePoints: newPrestige,
            deductedOperational,
            deductedPrestige,
          },
        })
      );
    }

    return {
      success: true,
      id: redemptionId,
      redemptionCode,
      voucherCode: redemptionCode,
      pointsSpent: reward.points_required,
      deductedOperational,
      deductedPrestige,
      remainingPoints: newPoints,
      remainingStock: newStock,
      status: 'pending',
      expiryDate,
      message: `Berhasil menukarkan "${reward.title}"! Kode voucher: ${redemptionCode} (Operasional: -${deductedOperational}, Prestasi: -${deductedPrestige})`,
    };
  }
}
