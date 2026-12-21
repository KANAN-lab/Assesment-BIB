import React, { useState, useMemo, useEffect } from 'react';
import SearchableSelect, { SelectOption } from './ui/SearchableSelect';
import { createPortal } from 'react-dom';
import { RewardItem, RewardHistory, TierType } from '../types/assessment';
import { RewardEntity, TIER_LEVEL_MAP } from '../domain/RewardEntity';
import { SystemConfigService } from '../domain/SystemConfigService';
import { PaginationControls } from './PaginationControls';
import { VoucherQRCode } from './VoucherQRCode';
import { SwalService } from '../domain/SwalService';
import { formatIndonesianDateTime, formatIndonesianDate, getTodayWibDateString } from '../lib/dateUtils';
import {
  Coins,
  CheckCircle,
  ShoppingBag,
  Wallet,
  CreditCard,
  Wifi,
  ShieldCheck,
  Award,
  History,
  Sparkles,
  Plus,
  Edit2,
  PackagePlus,
  Trash2,
  X,
  AlertCircle,
  Loader2,
  RefreshCw,
  Lock,
  Calendar,
  Download,
  Copy,
  Check,
  Clock,
  QrCode,
  FileSpreadsheet,
} from 'lucide-react';

interface RewardMarketplaceProps {
  userPoints: number;
  userOperationalPoints?: number;
  userPrestigePoints?: number;
  userTier?: TierType;
  catalog: RewardItem[];
  onRedeemReward: (item: RewardItem, code: string) => Promise<any> | void;
  redemptionHistory: RewardHistory[];
  isAdmin?: boolean;
  onCreateReward?: (item: Omit<RewardItem, 'id'>) => Promise<void> | void;
  onUpdateReward?: (rewardId: string, updates: Partial<Omit<RewardItem, 'id'>>) => Promise<void> | void;
  onRestockReward?: (rewardId: string, addStock: number) => Promise<void> | void;
  onDeleteReward?: (rewardId: string) => Promise<void> | void;
  onResetMonthlyQuota?: () => Promise<void> | void;
  onFulfillRedemption?: (redemptionId: string) => Promise<void> | void;
}

export const RewardMarketplace: React.FC<RewardMarketplaceProps> = ({
  userPoints,
  userOperationalPoints,
  userPrestigePoints,
  userTier = 'Novice Operational',
  catalog,
  onRedeemReward,
  redemptionHistory,
  isAdmin = false,
  onCreateReward,
  onUpdateReward,
  onRestockReward,
  onDeleteReward,
  onResetMonthlyQuota,
  onFulfillRedemption,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [activeTab, setActiveTab] = useState<'catalog' | 'history' | 'hall-of-fame'>('catalog');
  const [selectedReward, setSelectedReward] = useState<RewardItem | null>(null);
  const [claimedCode, setClaimedCode] = useState<string | null>(null);
  const [claimedExpiry, setClaimedExpiry] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState<boolean>(false);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // History tab filters & fulfillment
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [fulfillingId, setFulfillingId] = useState<string | null>(null);

  const [catalogPage, setCatalogPage] = useState<number>(1);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const pageSize = 6;

  // ── Admin Modal States ──
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [showRestockModal, setShowRestockModal] = useState(false);
  const [editingItem, setEditingItem] = useState<RewardItem | null>(null);
  const [restockItem, setRestockItem] = useState<RewardItem | null>(null);

  // Form states for Add/Edit
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<string>('');
  const [formPointsRequired, setFormPointsRequired] = useState<number>(500);
  const [formIconName, setFormIconName] = useState<string>('Wallet');
  const [formDescription, setFormDescription] = useState('');
  const [formAvailableStock, setFormAvailableStock] = useState<number>(20);
  const [formMonthlyLimit, setFormMonthlyLimit] = useState<number>(25);
  const [formMinTier, setFormMinTier] = useState<string>('');
  const [formMaxClaims, setFormMaxClaims] = useState<number>(1);
  const [formBadgeTag, setFormBadgeTag] = useState('');
  const [restockAmount, setRestockAmount] = useState<number>(10);

  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resettingQuota, setResettingQuota] = useState(false);

  const hasOpenModal = Boolean(selectedReward || showAddEditModal || (showRestockModal && restockItem));
  useEffect(() => {
    if (!hasOpenModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [hasOpenModal]);

  const handleResetQuota = async () => {
    const isConfirmed = await SwalService.confirm({
      title: 'Reset Kuota Bulanan?',
      text: 'Apakah Anda yakin ingin mereset kuota bulanan seluruh item reward kembali ke stok default sistem?',
      confirmButtonText: 'Ya, Reset Kuota',
      isDestructive: false,
    });
    if (!isConfirmed) return;
    setResettingQuota(true);
    try {
      if (onResetMonthlyQuota) {
        await onResetMonthlyQuota();
      }
    } catch (err: any) {
      SwalService.error('Gagal Reset Kuota', err.message || 'Gagal mereset kuota bulanan.');
    } finally {
      setResettingQuota(false);
    }
  };

  const categories = useMemo(() => {
    const configCategories = SystemConfigService.getConfig().rewardCategories || [];
    const fromCatalog = Array.from(new Set(catalog.map((item) => item.category))).filter(Boolean);
    const combined = Array.from(new Set([...configCategories, ...fromCatalog]));
    return ['Semua', ...combined];
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    if (selectedCategory === 'Semua') return catalog;
    return catalog.filter((item) => item.category === selectedCategory);
  }, [catalog, selectedCategory]);

  const paginatedCatalog = useMemo(() => {
    const start = (catalogPage - 1) * pageSize;
    return filteredCatalog.slice(start, start + pageSize);
  }, [filteredCatalog, catalogPage, pageSize]);

  const isAwaitingFulfillment = (status?: string) => {
    const s = status || 'pending';
    return s === 'pending' || s === 'processing' || s === 'ready_for_pickup';
  };

  const filteredHistory = useMemo(() => {
    if (historyStatusFilter === 'all') return redemptionHistory;
    if (historyStatusFilter === 'pending') {
      return redemptionHistory.filter((h) => isAwaitingFulfillment(h.status));
    }
    return redemptionHistory.filter((h) => (h.status || 'pending') === historyStatusFilter);
  }, [redemptionHistory, historyStatusFilter]);

  const paginatedHistory = useMemo(() => {
    const start = (historyPage - 1) * pageSize;
    return filteredHistory.slice(start, start + pageSize);
  }, [filteredHistory, historyPage, pageSize]);

  const getCategoryIcon = (iconName: string) => {
    switch (iconName) {
      case 'Wallet':
        return <Wallet className="w-5 h-5 text-emerald-400" />;
      case 'CreditCard':
        return <CreditCard className="w-5 h-5 text-cyan-400" />;
      case 'Wifi':
        return <Wifi className="w-5 h-5 text-indigo-400" />;
      case 'ShieldCheck':
        return <ShieldCheck className="w-5 h-5 text-amber-400" />;
      case 'Award':
        return <Award className="w-5 h-5 text-purple-400" />;
      default:
        return <ShoppingBag className="w-5 h-5 text-emerald-400" />;
    }
  };

  const handleConfirmRedeem = async () => {
    if (!selectedReward) return;
    const rewardEntity = new RewardEntity(selectedReward);
    if (!rewardEntity.canBeRedeemedBy(userPoints, userTier)) return;

    const generatedCode = RewardEntity.generateRedemptionCode(selectedReward.category);
    const expiryDateStr = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    setIsRedeeming(true);
    setRedeemError(null);

    try {
      const res: any = await onRedeemReward(selectedReward, generatedCode);
      
      import('canvas-confetti').then(({ default: confetti }) => {
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 },
          colors: ['#10b981', '#34d399', '#f59e0b', '#06b6d4'],
        });
      }).catch(() => {});

      setClaimedCode(res?.voucherCode || res?.redemptionCode || generatedCode);
      setClaimedExpiry(res?.expiryDate ? new Date(res.expiryDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : expiryDateStr);
    } catch (err: any) {
      setRedeemError(err.message || 'Gagal melakukan penukaran reward. Silakan coba lagi.');
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleCloseModal = () => {
    setSelectedReward(null);
    setClaimedCode(null);
    setClaimedExpiry(null);
    setRedeemError(null);
    setCopiedCode(false);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleFulfillItem = async (redemptionId: string) => {
    if (!onFulfillRedemption) return;
    const isConfirmed = await SwalService.confirm({
      title: 'Serahkan Voucher Reward?',
      text: 'Tandai voucher ini sebagai SUDAH DISERAHKAN ke pekerja? Pastikan barang atau voucher fisik telah diterima pekerja.',
      confirmButtonText: 'Ya, Tandai Diserahkan',
      isDestructive: false,
    });
    if (!isConfirmed) return;
    setFulfillingId(redemptionId);
    try {
      await onFulfillRedemption(redemptionId);
    } catch (err: any) {
      SwalService.error('Gagal Penyerahan', err.message || 'Gagal menandai penyerahan voucher.');
    } finally {
      setFulfillingId(null);
    }
  };

  const handleExportCSV = () => {
    if (!redemptionHistory || redemptionHistory.length === 0) {
      SwalService.warning('Data Kosong', 'Tidak ada data riwayat penukaran untuk diekspor.');
      return;
    }

    const headers = ['ID Penukaran', 'Item Reward', 'Poin Terpotong', 'Kode Voucher', 'Waktu Penukaran', 'Status', 'Masa Berlaku', 'Diserahkan Oleh'];
    const rows = redemptionHistory.map((h) => [
      `"${h.id}"`,
      `"${h.itemTitle.replace(/"/g, '""')}"`,
      h.pointsSpent,
      `"${h.redemptionCode}"`,
      `"${h.redeemedAt}"`,
      `"${h.status === 'completed' ? 'Selesai Diserahkan' : 'Menunggu Penyerahan'}"`,
      `"${h.expiryDate ? new Date(h.expiryDate).toLocaleDateString('id-ID') : '-'}"`,
      `"${h.fulfilledByName || '-'}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `riwayat_reward_${getTodayWibDateString()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ── Admin Action Handlers ──

  const handleOpenCreateModal = () => {
    setEditingItem(null);
    setFormTitle('');
    setFormCategory('');
    setFormPointsRequired(300);
    setFormIconName('ShoppingBag');
    setFormDescription('');
    setFormAvailableStock(20);
    setFormMonthlyLimit(25);
    setFormMinTier('');
    setFormMaxClaims(1);
    setFormBadgeTag('');
    setFormError(null);
    setShowAddEditModal(true);
  };

  const handleOpenEditModal = (item: RewardItem) => {
    setEditingItem(item);
    setFormTitle(item.title);
    setFormCategory(item.category);
    setFormPointsRequired(item.pointsRequired);
    setFormIconName(item.iconName);
    setFormDescription(item.description);
    setFormAvailableStock(item.availableStock);
    setFormMonthlyLimit(item.monthlyStockLimit || 25);
    setFormMinTier(item.minTier || 'Novice Operational');
    setFormMaxClaims(item.maxClaimsPerMonth || 1);
    setFormBadgeTag(item.badgeTag || '');
    setFormError(null);
    setShowAddEditModal(true);
  };

  const handleOpenRestockModal = (item: RewardItem) => {
    setRestockItem(item);
    setRestockAmount(10);
    setFormError(null);
    setShowRestockModal(true);
  };

  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formCategory) {
      setFormError('Silakan pilih kategori reward terlebih dahulu.');
      return;
    }
    if (!formMinTier) {
      setFormError('Silakan pilih syarat minimal tier.');
      return;
    }

    const payloadData: Omit<RewardItem, 'id'> = {
      title: formTitle,
      category: formCategory,
      pointsRequired: Number(formPointsRequired),
      iconName: formIconName,
      description: formDescription,
      availableStock: Number(formAvailableStock),
      monthlyStockLimit: Number(formMonthlyLimit),
      minTier: formMinTier,
      maxClaimsPerMonth: Number(formMaxClaims),
      badgeTag: formBadgeTag.trim() || undefined,
    };

    // Validasi domain via RewardEntity OOP
    const valErr = RewardEntity.validate(payloadData);
    if (valErr) {
      setFormError(valErr);
      return;
    }

    setFormSubmitting(true);
    try {
      if (editingItem) {
        if (onUpdateReward) {
          await onUpdateReward(editingItem.id, payloadData);
        }
      } else {
        if (onCreateReward) {
          await onCreateReward(payloadData);
        }
      }
      setShowAddEditModal(false);
    } catch (err: any) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan item reward.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleConfirmRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockItem) return;
    setFormError(null);

    if (!restockAmount || restockAmount <= 0 || !Number.isInteger(restockAmount)) {
      setFormError('Jumlah isi stok harus berupa angka bulat positif.');
      return;
    }

    setFormSubmitting(true);
    try {
      if (onRestockReward) {
        await onRestockReward(restockItem.id, Number(restockAmount));
      }
      setShowRestockModal(false);
      setRestockItem(null);
    } catch (err: any) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengisi stok reward.');
    } finally {
      setFormSubmitting(false);
    }
  };

  return (
    <div className="card p-5 space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-zinc-800">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-emerald-400" />
            Marketplace Rewards Logistik
          </h2>
          <p className="text-[11px] text-zinc-500 mt-0.5">Tukarkan Poin BIB hasil apresiasi kinerja & K3 Anda dengan reward resmi</p>
        </div>

        {/* Tab & User Points & Admin Button */}
        <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
          {isAdmin && (
            <div className="flex items-center gap-2">
              <button
                onClick={handleOpenCreateModal}
                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-purple-900/30"
              >
                <Plus className="w-4 h-4" />
                + Tambah Item
              </button>
              {onResetMonthlyQuota && (
                <button
                  onClick={handleResetQuota}
                  disabled={resettingQuota}
                  title="Reset Kuota Bulanan Seluruh Katalog (Tanggal 1)"
                  className="px-3 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resettingQuota ? 'animate-spin' : ''}`} />
                  <span>Perbarui Kuota Bulanan</span>
                </button>
              )}
            </div>
          )}

          <div className="bg-zinc-800 border border-zinc-700 p-0.5 rounded-xl flex">
            <button
              onClick={() => setActiveTab('catalog')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                activeTab === 'catalog' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Katalog Item
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'history' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat</span>
            </button>
            <button
              onClick={() => setActiveTab('hall-of-fame')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'hall-of-fame' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-amber-300" />
              <span>Klaim Saya</span>
            </button>
          </div>

          <div className="bg-zinc-850/90 border border-zinc-750 px-3.5 py-1.5 rounded-xl flex items-center gap-2.5">
            <Coins className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="flex items-center gap-1.5 leading-tight">
                <span className="text-[10px] text-zinc-400">Total:</span>
                <span className="font-black text-xs text-amber-300 font-mono">{userPoints.toLocaleString()} PTS</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5 font-mono">
                <span className="text-amber-400">Harian: {(userOperationalPoints ?? 0).toLocaleString()}</span>
                <span>·</span>
                <span className="text-purple-300">Prestasi: {((userPrestigePoints !== undefined && userPrestigePoints > 0) ? userPrestigePoints : Math.max(0, (userPoints || 0) - (userOperationalPoints || 0))).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {activeTab === 'catalog' ? (
        <>
          {/* Info Banner Program Hadiah Bulanan */}
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-200/90">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-amber-300">Program Hadiah Bulanan: </span>
              Stok hadiah diperbarui setiap awal bulan dengan prinsip Siapa Cepat Dia Dapat! Tingkatkan poin kinerja & raih Tier lebih tinggi untuk membuka koleksi hadiah eksklusif.
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => {
                  setSelectedCategory(cat);
                  setCatalogPage(1);
                }}
                className={`px-3 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition-all ${
                  selectedCategory === cat
                    ? 'bg-emerald-600 text-white'
                    : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Reward Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {paginatedCatalog.map((item) => {
              const rewardEntity = new RewardEntity(item);
              const canAfford = userPoints >= item.pointsRequired;
              const isTierOk = rewardEntity.isTierEligible(userTier);
              const monthlyLimit = item.monthlyStockLimit || Math.max(item.availableStock, 25);
              const quotaPercentage = Math.min(100, Math.max(0, (item.availableStock / monthlyLimit) * 100));

              const claimsThisMonth = (redemptionHistory || []).filter((h: RewardHistory) => {
                if (h.itemTitle.toLowerCase() !== item.title.toLowerCase()) return false;
                if (h.status === 'cancelled') return false; // Abaikan voucher yang dibatalkan oleh Admin
                const d = new Date(h.redeemedAt);
                const now = new Date();
                return !isNaN(d.getTime()) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
              }).length;

              const maxClaims = item.maxClaimsPerMonth || 1;
              const isClaimLimitReached = claimsThisMonth >= maxClaims;

              return (
                <div
                  key={item.id}
                  className={`bg-zinc-800/60 border rounded-xl p-4 flex flex-col justify-between transition relative ${
                    !isTierOk
                      ? 'border-zinc-800/80 opacity-80'
                      : item.availableStock <= 0
                      ? 'border-rose-900/30'
                      : 'border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="w-9 h-9 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                        {getCategoryIcon(item.iconName)}
                      </div>

                      <div className="flex flex-col items-end gap-1.5 min-w-0">
                        {/* Top Badges */}
                        {(() => {
                          const tierDef = item.minTier ? SystemConfigService.getTierByName(item.minTier) : undefined;
                          const showTierBadge = Boolean(
                            item.minTier && !(tierDef ? tierDef.level === 1 : item.minTier === 'Novice Operational')
                          );
                          if (!showTierBadge && !item.badgeTag) return null;
                          return (
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {showTierBadge && item.minTier && (
                                <div
                                  className="text-[9px] font-bold px-2 py-0.5 rounded flex items-center gap-1 border"
                                  style={{
                                    color: isTierOk ? tierDef?.badgeColor || '#a855f7' : '#71717a',
                                    backgroundColor: isTierOk ? tierDef?.badgeBg || 'rgba(168, 85, 247, 0.1)' : '#18181b',
                                    borderColor: isTierOk ? tierDef?.badgeBorder || 'rgba(168, 85, 247, 0.3)' : '#27272a',
                                  }}
                                  title={`Syarat Tier Minimal: ${item.minTier}`}
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>{tierDef?.icon || ''} {item.minTier.split(' ')[0]}</span>
                                </div>
                              )}

                              {item.badgeTag && (
                                <div className="bg-amber-500 text-zinc-950 text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
                                  {item.badgeTag}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Admin Quick Action Controls */}
                        {isAdmin && (
                          <div className="flex items-center gap-1 bg-zinc-900/90 border border-zinc-700 rounded-lg p-1 shrink-0">
                            <button
                              onClick={() => handleOpenRestockModal(item)}
                              title="Isi Stok Reward"
                              aria-label="Isi Stok Reward"
                              className="min-w-[32px] min-h-[32px] flex items-center justify-center p-1.5 text-emerald-400 hover:bg-emerald-500/20 rounded transition"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleOpenEditModal(item)}
                              title="Edit Reward"
                              aria-label="Edit Reward"
                              className="min-w-[32px] min-h-[32px] flex items-center justify-center p-1.5 text-amber-400 hover:bg-amber-500/20 rounded transition"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {onDeleteReward && (
                              <button
                                onClick={async () => {
                                  const isConfirmed = await SwalService.confirm({
                                    title: `Hapus Item "${item.title}"?`,
                                    text: 'Apakah Anda yakin ingin menghapus item reward ini dari marketplace?',
                                    confirmButtonText: 'Ya, Hapus',
                                    isDestructive: true,
                                  });
                                  if (isConfirmed) {
                                    onDeleteReward(item.id);
                                  }
                                }}
                                title="Hapus Reward"
                                aria-label="Hapus Reward"
                                className="min-w-[32px] min-h-[32px] flex items-center justify-center p-1.5 text-rose-400 hover:bg-rose-500/20 rounded transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <h4 className="font-bold text-white text-xs mb-1 leading-snug">{item.title}</h4>
                    <p className="text-[11px] text-zinc-400 leading-relaxed mb-2">{item.description}</p>
                    
                    {/* Kuota Bulanan FCFS Progress Bar */}
                    <div className="bg-zinc-900/90 border border-zinc-800 p-2 rounded-lg mb-3 space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-zinc-400">Sisa Kuota Bulan Ini:</span>
                        <span className={`font-mono font-bold ${item.availableStock > 5 ? 'text-emerald-400' : item.availableStock > 0 ? 'text-amber-400' : 'text-rose-400'}`}>
                          {item.availableStock} / {monthlyLimit} pcs
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${
                            quotaPercentage > 50 ? 'bg-emerald-500' : quotaPercentage > 15 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${quotaPercentage}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-800 text-xs">
                      <div className="flex items-center gap-1">
                        <Coins className="w-3.5 h-3.5 text-amber-400" />
                        <span className="font-black text-amber-300">{item.pointsRequired.toLocaleString()} PTS</span>
                      </div>

                      {!isTierOk ? (
                        <span className="px-2.5 py-1 bg-zinc-900 border border-zinc-700 text-zinc-400 font-bold text-[10px] rounded-lg flex items-center gap-1">
                          <Lock className="w-3 h-3 text-amber-400" />
                          <span>Butuh {item.minTier?.split(' ')[0]}</span>
                        </span>
                      ) : isClaimLimitReached ? (
                        <span className="px-2.5 py-1 bg-purple-500/10 border border-purple-500/30 text-purple-300 font-bold text-[10px] rounded-lg">
                          Batas Klaim Tercapai
                        </span>
                      ) : (
                        <button
                          onClick={() => setSelectedReward(item)}
                          disabled={!canAfford || item.availableStock <= 0}
                          className={`px-3 py-1 rounded-lg font-bold text-xs transition ${
                            item.availableStock <= 0
                              ? 'bg-rose-950/40 text-rose-400 border border-rose-800/40 cursor-not-allowed'
                              : canAfford
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
                              : 'bg-zinc-800 text-zinc-500 cursor-not-allowed border border-zinc-700'
                          }`}
                        >
                          {item.availableStock <= 0 ? 'Kuota Habis' : canAfford ? 'Tukar Poin' : 'Poin Kurang'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Catalog Pagination */}
          <PaginationControls
            currentPage={catalogPage}
            totalItems={filteredCatalog.length}
            pageSize={pageSize}
            onPageChange={(p) => setCatalogPage(p)}
          />
        </>
      ) : activeTab === 'history' ? (
        /* Redemption History Tab */
        <div className="space-y-3">
          {/* History Controls Bar */}
          <div className="flex items-center justify-between flex-wrap gap-2 pb-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => { setHistoryStatusFilter('all'); setHistoryPage(1); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  historyStatusFilter === 'all' ? 'bg-zinc-700 text-white' : 'bg-zinc-800/60 text-zinc-400 hover:text-white'
                }`}
              >
                Semua ({redemptionHistory.length})
              </button>
              <button
                onClick={() => { setHistoryStatusFilter('pending'); setHistoryPage(1); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  historyStatusFilter === 'pending' ? 'bg-amber-600/30 text-amber-300 border border-amber-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:text-white'
                }`}
              >
                Menunggu Penyerahan ({redemptionHistory.filter(h => isAwaitingFulfillment(h.status)).length})
              </button>
              <button
                onClick={() => { setHistoryStatusFilter('completed'); setHistoryPage(1); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  historyStatusFilter === 'completed' ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:text-white'
                }`}
              >
                Selesai ({redemptionHistory.filter(h => h.status === 'completed').length})
              </button>
            </div>

            <button
              onClick={handleExportCSV}
              className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 rounded-lg text-xs font-semibold transition flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Ekspor CSV</span>
            </button>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="text-center py-10 text-zinc-500 text-xs">
              Belum ada riwayat penukaran yang sesuai dengan filter ini.
            </div>
          ) : (
            <>
              {paginatedHistory.map((history) => {
                const isCancelled = history.status === 'cancelled';
                const isCompleted = history.status === 'completed';
                const isReady = history.status === 'ready_for_pickup';
                const isProcessing = history.status === 'processing';
                const isPending = !isCancelled && !isCompleted && !isReady && !isProcessing;

                return (
                  <div
                    key={history.id}
                    className={`bg-zinc-800/50 p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 border transition ${
                      isReady ? 'border-cyan-500/50 shadow-[0_0_15px_rgba(6,182,212,0.15)] ring-1 ring-cyan-500/20' : 'border-zinc-800'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs text-white">{history.itemTitle}</span>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                            isCancelled
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : isCompleted
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : isReady
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 animate-pulse font-black'
                              : isProcessing
                              ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                              : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                          }`}
                        >
                          {isCancelled
                            ? '↩️ Dibatalkan (Poin Kembali)'
                            : isCompleted
                            ? '✓ Diserahkan'
                            : isReady
                            ? '🔔 Siap Diambil di Kantor GA'
                            : isProcessing
                            ? '⚙️ Sedang Disiapkan GA'
                            : '⏳ Menunggu Proses'}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 flex items-center gap-3 flex-wrap">
                        <span>Waktu: {formatIndonesianDateTime(history.redeemedAt)}</span>
                        {history.expiryDate && (
                          <span>Masa Berlaku: {formatIndonesianDate(history.expiryDate)}</span>
                        )}
                        {history.fulfilledByName && (
                          <span className="text-emerald-400">Oleh: {history.fulfilledByName}</span>
                        )}
                        {isReady && (
                          <span className="text-cyan-300 font-bold bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800/60">
                            Silakan datang ke ruang GA & tunjukkan QR voucher
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-center">
                      <div className="text-right">
                        <div className="bg-zinc-950 px-2.5 py-1 rounded-md border border-zinc-800 text-xs font-mono text-emerald-400 font-bold flex items-center gap-1.5">
                          <span>{history.redemptionCode}</span>
                          <button
                            onClick={() => handleCopyCode(history.redemptionCode)}
                            title="Salin Kode Voucher"
                            className="text-zinc-500 hover:text-white transition"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="text-[10px] text-amber-400 font-bold mt-0.5">-{history.pointsSpent} PTS</div>
                      </div>

                      {isAdmin && isPending && onFulfillRedemption && (
                        <button
                          onClick={() => handleFulfillItem(history.id)}
                          disabled={fulfillingId === history.id}
                          className="px-2.5 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-bold transition flex items-center gap-1 disabled:opacity-50"
                          title="Tandai voucher ini sudah diserahkan ke pekerja"
                        >
                          {fulfillingId === history.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Serahkan</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <PaginationControls
                currentPage={historyPage}
                totalItems={filteredHistory.length}
                pageSize={pageSize}
                onPageChange={(p) => setHistoryPage(p)}
              />
            </>
          )}
        </div>
      ) : (
        /* Personal Redemption Feed Tab */
        <div className="space-y-4">
          <div className="bg-gradient-to-r from-purple-900/30 via-zinc-900 to-amber-900/30 border border-purple-500/30 rounded-2xl p-5 relative overflow-hidden">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                <Award className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm">Riwayat Penukaran Poin Saya</h3>
                <p className="text-xs text-zinc-400">Ringkasan pribadi penukaran poin & voucher reward yang telah Anda klaim</p>
              </div>
            </div>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-zinc-300 flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Aktivitas Klaim Reward Terbaru Saya
            </h4>

            {redemptionHistory.length === 0 ? (
              <div className="text-center py-8 text-zinc-500 text-xs">
                Belum ada riwayat penukaran poin Anda. Kumpulkan poin dan tukarkan di Katalog Item!
              </div>
            ) : (
              <div className="space-y-2">
                {redemptionHistory.filter((h) => h.status !== 'cancelled').slice(0, 10).map((h) => (
                  <div key={h.id} className="bg-zinc-950/80 border border-zinc-800 p-3 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center font-bold text-emerald-400 text-xs">
                        🎁
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">{h.itemTitle}</div>
                        <div className="text-[10px] text-zinc-500">Waktu Klaim: {formatIndonesianDateTime(h.redeemedAt)} · Voucher <code className="bg-zinc-900 px-1 py-0.5 rounded text-emerald-400 font-mono">{h.redemptionCode}</code></div>
                      </div>
                    </div>
                    <span className="text-xs font-black text-amber-400">-{h.pointsSpent} PTS</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation & Celebration Modal */}
      {selectedReward && createPortal(
        <div
          className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
        >
          <div
            className="relative w-full max-w-md max-h-[92dvh] m-auto card-elevated p-5 sm:p-6 text-center overflow-y-auto overscroll-contain custom-scrollbar"
          >
            {!claimedCode ? (
              <>
                <div className="w-12 h-12 bg-emerald-500/10 rounded-xl border border-emerald-500/20 flex items-center justify-center mx-auto mb-3">
                  <Sparkles className="w-6 h-6 text-emerald-400" />
                </div>

                <h3 className="text-base font-bold text-white mb-1">Konfirmasi Penukaran Reward</h3>
                <p className="text-xs text-zinc-400 mb-4">Anda akan menukarkan poin untuk item reward berikut:</p>

                {redeemError && (
                  <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-left flex items-start gap-2 text-rose-300 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{redeemError}</span>
                  </div>
                )}

                <div className="bg-zinc-900 p-3.5 rounded-xl border border-zinc-800 mb-5 text-left space-y-2">
                  <div className="font-bold text-xs text-white">{selectedReward.title}</div>
                  <div className="text-[11px] text-zinc-400">{selectedReward.description}</div>
                  
                  <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs">
                    <span className="text-zinc-400">Biaya Poin:</span>
                    <span className="font-black text-amber-400">-{selectedReward.pointsRequired} PTS</span>
                  </div>

                  {/* Smart Auto-Deduct Breakdown */}
                  {(() => {
                    const req = Number(selectedReward.pointsRequired || 0);
                    const op = Number(userOperationalPoints || 0);
                    const pr = Number(
                      (userPrestigePoints !== undefined && userPrestigePoints > 0)
                        ? userPrestigePoints
                        : Math.max(0, (userPoints || 0) - op)
                    );
                    const deductOp = Math.min(op, req);
                    const deductPr = Math.min(pr, Math.max(0, req - deductOp));
                    return (
                      <div className="p-3 rounded-xl bg-zinc-950/90 border border-zinc-800/80 text-[11px] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                            Alokasi Smart Auto-Deduct
                          </span>
                          <span className="text-[9px] text-emerald-400/90 font-medium bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                            Prioritas: Poin Harian (FIFO)
                          </span>
                        </div>

                        <div className="space-y-1.5 pt-0.5">
                          {/* Poin Harian */}
                          <div className="flex items-center justify-between text-amber-300">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium">• Poin Harian</span>
                              <span className="text-[10px] text-zinc-400 font-mono">
                                (Saldo: {op.toLocaleString()} PTS)
                              </span>
                            </div>
                            <span className="font-mono font-bold text-amber-400 shrink-0">
                              -{deductOp.toLocaleString()} PTS
                            </span>
                          </div>

                          {/* Poin Prestasi */}
                          <div className="flex items-center justify-between text-purple-300">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium">• Poin Prestasi</span>
                              <span className="text-[10px] text-zinc-400 font-mono">
                                (Saldo: {pr.toLocaleString()} PTS)
                              </span>
                            </div>
                            <span className="font-mono font-bold text-purple-400 shrink-0">
                              -{deductPr.toLocaleString()} PTS
                            </span>
                          </div>
                        </div>

                        {/* Status Mikro Keterangan Alokasi */}
                        <div className="pt-2 border-t border-zinc-800/60 text-[10.5px] text-zinc-400 leading-snug">
                          {deductOp >= op && op > 0 && deductPr > 0 ? (
                            <span className="text-amber-300/90 flex items-start gap-1">
                              <span className="shrink-0">⚡</span>
                              <span>
                                Seluruh saldo Poin Harian ({op} PTS) dihabiskan dulu agar tidak hangus akhir bulan. Kekurangan ({deductPr} PTS) ditutup dari Poin Prestasi.
                              </span>
                            </span>
                          ) : deductOp >= req ? (
                            <span className="text-emerald-300/90 flex items-start gap-1">
                              <span className="shrink-0">✨</span>
                              <span>
                                Poin Harian mencukupi seluruh biaya ({req} PTS). Poin Prestasi (Tabungan Aman) Anda tetap utuh!
                              </span>
                            </span>
                          ) : op === 0 ? (
                            <span className="text-zinc-400 flex items-start gap-1">
                              <span className="shrink-0">ℹ️</span>
                              <span>
                                Saldo Poin Harian 0 PTS. Biaya penukaran diambil penuh dari Poin Prestasi (Tabungan Aman).
                              </span>
                            </span>
                          ) : (
                            <span className="text-zinc-400 flex items-start gap-1">
                              <span className="shrink-0">ℹ️</span>
                              <span>
                                Poin Harian dipotong lebih dulu secara otomatis untuk melindungi Poin Prestasi Anda.
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {selectedReward.minTier && (
                    (() => {
                      const tierDef = SystemConfigService.getTierByName(selectedReward.minTier);
                      const isBaseline = !selectedReward.minTier || (tierDef ? tierDef.level === 1 : selectedReward.minTier === 'Novice Operational');
                      if (isBaseline) return null;
                      return (
                        <div className="flex items-center justify-between text-xs text-zinc-400">
                          <span>Syarat Tier:</span>
                          <span
                            className="font-bold flex items-center gap-1"
                            style={{ color: tierDef?.badgeColor || '#d8b4fe' }}
                          >
                            <span>{tierDef?.icon || '🔒'}</span>
                            <span>{selectedReward.minTier}</span>
                          </span>
                        </div>
                      );
                    })()
                  )}

                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Masa Berlaku Voucher:</span>
                    <span className="font-bold text-emerald-400">30 Hari sejak diklaim</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={handleCloseModal}
                    disabled={isRedeeming}
                    className="w-1/2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold py-2 rounded-xl text-xs transition"
                  >
                    Batal
                  </button>
                  <button
                    onClick={handleConfirmRedeem}
                    disabled={isRedeeming}
                    className="w-1/2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-xl text-xs transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30"
                  >
                    {isRedeeming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isRedeeming ? 'Memproses...' : 'Tukarkan Sekarang'}</span>
                  </button>
                </div>
              </>
            ) : (
              /* Success / Claimed Screen with QR Code */
              <div className="space-y-4">
                <div className="w-12 h-12 bg-emerald-500/10 rounded-full border border-emerald-500/30 flex items-center justify-center mx-auto">
                  <CheckCircle className="w-6 h-6 text-emerald-400" />
                </div>

                <div>
                  <h3 className="text-base font-black text-white">Voucher Berhasil Diterbitkan!</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">Tunjukkan QR Code atau Kode Voucher ke petugas terkait</p>
                </div>

                {/* QR Code Card */}
                <div className="bg-zinc-950 p-4 rounded-2xl border border-zinc-800 flex flex-col items-center space-y-3">
                  <VoucherQRCode code={claimedCode} size={130} />

                  <div className="w-full bg-zinc-900/90 p-3 rounded-xl border border-zinc-800">
                    <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-bold mb-1">Kode Voucher Digital</div>
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-base font-mono font-black text-emerald-400 tracking-wider select-all">{claimedCode}</span>
                      <button
                        onClick={() => handleCopyCode(claimedCode)}
                        title="Salin Kode Voucher"
                        className="p-1 text-zinc-400 hover:text-white transition rounded"
                      >
                        {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {claimedExpiry && (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Berlaku hingga: <strong className="text-zinc-200">{claimedExpiry}</strong></span>
                    </div>
                  )}
                </div>

                <button
                  onClick={handleCloseModal}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs transition"
                >
                  Tutup & Simpan ke Riwayat
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* ── Admin: Add / Edit Reward Modal ── */}
      {showAddEditModal && createPortal(
        <div
          className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
        >
          <div
            className="relative w-full max-w-lg max-h-[92dvh] m-auto card-elevated p-5 sm:p-6 overflow-y-auto overscroll-contain custom-scrollbar"
          >
            <button
              onClick={() => setShowAddEditModal(false)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 mb-4">
              <ShoppingBag className="w-5 h-5 text-purple-400" />
              <h3 className="text-sm font-bold text-white">
                {editingItem ? `Edit Item Reward: ${editingItem.title}` : 'Tambah Item Reward Baru'}
              </h3>
            </div>

            {formError && (
              <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-start gap-2 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveReward} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Judul Reward *</label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="cth. So Klin Liquid 1.6L atau Voucher Indomaret"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Kategori *</label>
                  <SearchableSelect
                    value={formCategory}
                    onChange={(v) => setFormCategory(v as RewardItem['category'])}
                    placeholder="-- Pilih Kategori Reward --"
                    searchPlaceholder="Cari kategori..."
                    options={categories.filter((c) => c !== 'Semua').map((cat): SelectOption => ({
                      value: cat,
                      label: cat,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Biaya Poin (PTS) *</label>
                  <input
                    type="number"
                    min="1"
                    value={formPointsRequired}
                    onChange={(e) => setFormPointsRequired(Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Syarat Minimal Tier</label>
                  <SearchableSelect
                    value={formMinTier}
                    onChange={(v) => setFormMinTier(v as TierType)}
                    placeholder="-- Pilih Minimal Tier --"
                    searchPlaceholder="Cari tier..."
                    options={SystemConfigService.getTierConfigs().map((t, idx): SelectOption => ({
                      value: t.name,
                      label: `${t.name}${idx === 0 ? ' (Semua Pekerja)' : ''}`,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Batas Klaim / User / Bulan</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={formMaxClaims}
                    onChange={(e) => setFormMaxClaims(Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Stok Awal Saat Ini *</label>
                  <input
                    type="number"
                    min="0"
                    value={formAvailableStock}
                    onChange={(e) => setFormAvailableStock(Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Limit Kuota Bulanan Tgl 1</label>
                  <input
                    type="number"
                    min="1"
                    value={formMonthlyLimit}
                    onChange={(e) => setFormMonthlyLimit(Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Ikon Tampilan</label>
                  <SearchableSelect
                    value={formIconName}
                    onChange={setFormIconName}
                    placeholder="Pilih Ikon"
                    searchPlaceholder="Cari nama ikon..."
                    options={[
                      { value: 'Wallet', label: 'Wallet', sublabel: 'Dompet / Tunai' },
                      { value: 'CreditCard', label: 'CreditCard', sublabel: 'Kartu / Topup' },
                      { value: 'Wifi', label: 'Wifi', sublabel: 'Paket Data Internet' },
                      { value: 'ShieldCheck', label: 'ShieldCheck', sublabel: 'Safety & APD' },
                      { value: 'Award', label: 'Award', sublabel: 'Penghargaan & Piagam' },
                      { value: 'ShoppingBag', label: 'ShoppingBag', sublabel: 'Voucher Belanja' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Badge Tag (Opsional)</label>
                  <input
                    type="text"
                    value={formBadgeTag}
                    onChange={(e) => setFormBadgeTag(e.target.value)}
                    placeholder="cth. Popular, Exclusive, VIP"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Deskripsi Reward *</label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Jelaskan detail voucher atau fisik reward..."
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
                  required
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddEditModal(false)}
                  className="w-1/2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold py-2 rounded-xl text-xs transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="w-1/2 bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 rounded-xl text-xs transition flex items-center justify-center gap-2"
                >
                  {formSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingItem ? 'Simpan Perubahan' : 'Tambah Reward'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Admin: Restock Modal ── */}
      {showRestockModal && restockItem && createPortal(
        <div
          className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-4 sm:p-6 flex items-center justify-center min-h-screen animate-fade-in"
        >
          <div
            className="relative w-full max-w-sm max-h-[92dvh] m-auto card-elevated p-5 sm:p-6 overflow-y-auto overscroll-contain custom-scrollbar"
          >
            <button
              onClick={() => setShowRestockModal(false)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 mb-3">
              <PackagePlus className="w-5 h-5 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">Isi Stok Reward (Restock)</h3>
            </div>

            <div className="bg-zinc-900 p-3 rounded-xl border border-zinc-800 mb-4 text-xs">
              <div className="font-bold text-white">{restockItem.title}</div>
              <div className="text-zinc-400 mt-1">Stok saat ini: <strong className="text-emerald-400">{restockItem.availableStock} pcs</strong></div>
            </div>

            {formError && (
              <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-start gap-2 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmRestock} className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Jumlah Tambahan Stok (+)</label>
                <input
                  type="number"
                  min="1"
                  value={restockAmount}
                  onChange={(e) => setRestockAmount(Number(e.target.value))}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono font-bold"
                  required
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowRestockModal(false)}
                  className="w-1/2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold py-2 rounded-xl text-xs transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="w-1/2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-xl text-xs transition flex items-center justify-center gap-2"
                >
                  {formSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Tambah Stok</span>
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
