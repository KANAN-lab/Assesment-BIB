import {
  PpeItemEntity,
  PpeDistributionEntity,
  PpeDamageReportEntity,
  PpeCategory,
  PpeStats,
  PpeDistributionStatus,
  PpeDamageAction,
  PpeItemCondition,
  PpeDamageReason,
} from '../types/ppe';
import { NotificationEngine } from '../domain/NotificationEngine';
import { supabase } from './supabaseClient';
import { getTodayWibDateString, getWibDateString } from './dateUtils';

type WithPendingSync<T> = T & { pendingSync?: boolean };

export class PpeService {
  private static MASTER_STORAGE_KEY = 'gappy_ppe_master_v2';
  private static DIST_STORAGE_KEY = 'gappy_ppe_distributions_v2';
  private static DAMAGE_STORAGE_KEY = 'gappy_ppe_damage_reports_v2';

  // ─────────────────────────────────────────────────────────────
  // 1. MASTER PPE INVENTORY
  // ─────────────────────────────────────────────────────────────

  public static getAllMasterItems(): PpeItemEntity[] {
    try {
      const raw = localStorage.getItem(this.MASTER_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  private static saveAllMaster(list: PpeItemEntity[]): void {
    try {
      localStorage.setItem(this.MASTER_STORAGE_KEY, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('gappy_ppe_updated'));
    } catch (e) {
      console.warn('[PpeService] Gagal menyimpan master APD:', e);
    }
  }

  private static clearMasterPendingSync(id: string): void {
    const list = this.getAllMasterItems() as WithPendingSync<PpeItemEntity>[];
    let changed = false;
    const next = list.map((item) => {
      if (item.id === id && item.pendingSync) {
        changed = true;
        const { pendingSync: _ps, ...rest } = item;
        return rest;
      }
      return item;
    });
    if (changed) {
      try {
        localStorage.setItem(this.MASTER_STORAGE_KEY, JSON.stringify(next));
      } catch {}
    }
  }

  private static clearDistributionPendingSync(id: string): void {
    try {
      const raw = localStorage.getItem(this.DIST_STORAGE_KEY);
      if (!raw) return;
      const list: WithPendingSync<PpeDistributionEntity>[] = JSON.parse(raw);
      let changed = false;
      const next = list.map((item) => {
        if (item.id === id && item.pendingSync) {
          changed = true;
          const { pendingSync: _ps, ...rest } = item;
          return rest;
        }
        return item;
      });
      if (changed) {
        localStorage.setItem(this.DIST_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {}
  }

  private static clearDamageReportPendingSync(id: string): void {
    const list = this.getAllDamageReports() as WithPendingSync<PpeDamageReportEntity>[];
    let changed = false;
    const next = list.map((item) => {
      if (item.id === id && item.pendingSync) {
        changed = true;
        const { pendingSync: _ps, ...rest } = item;
        return rest;
      }
      return item;
    });
    if (changed) {
      try {
        localStorage.setItem(this.DAMAGE_STORAGE_KEY, JSON.stringify(next));
      } catch {}
    }
  }

  private static async syncMasterItemToSupabase(item: PpeItemEntity): Promise<boolean> {
    try {
      const lifespanDays = Math.max(1, Math.round((item.standardLifespanMonths || 6) * 30));
      const updatedAt = item.updatedAt || new Date().toISOString();
      const notesMeta = JSON.stringify({
        brand: item.brand || '',
        stockTotal: item.stockTotal,
        stockDistributed: item.stockDistributed,
      });

      const primaryPayload = {
        id: item.id,
        name: item.name,
        category: item.category || 'APD Umum',
        standard_code: item.standard || item.brand || 'SNI / Standar K3',
        standard_lifetime_days: lifespanDays,
        stock_quantity: item.stockAvailable,
        minimum_stock_threshold: item.minimumStockThreshold ?? 5,
        unit: item.unit || 'Pcs',
        notes: notesMeta,
        updated_at: updatedAt,
      };

      const { error } = await supabase
        .from('ppe_items')
        .upsert(primaryPayload, { onConflict: 'id' });

      if (!error) {
        this.clearMasterPendingSync(item.id);
        return true;
      }

      // Fallback kompatibilitas bila tabel ppe_items menggunakan skema migrasi Fase 2 (stock_available / standard_lifespan_days)
      const isSchemaMismatch =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        /standard_code|stock_quantity|standard_lifetime_days|notes/i.test(error.message || '');

      if (isSchemaMismatch) {
        const fallbackPayload = {
          id: item.id,
          name: item.name,
          category: item.category || 'APD Umum',
          unit: item.unit || 'Pcs',
          stock_available: item.stockAvailable,
          minimum_stock_threshold: item.minimumStockThreshold ?? 5,
          standard_lifespan_days: lifespanDays,
          updated_at: updatedAt,
        };
        const { error: fallbackErr } = await supabase
          .from('ppe_items')
          .upsert(fallbackPayload, { onConflict: 'id' });

        if (fallbackErr) {
          console.warn('[PpeService] Gagal sync master APD ke Supabase ppe_items (fallback):', fallbackErr.message);
          return false;
        }
        this.clearMasterPendingSync(item.id);
        return true;
      }

      console.warn('[PpeService] Gagal sync master APD ke Supabase ppe_items:', error.message);
      return false;
    } catch (err) {
      console.warn('[PpeService] Exception sync master APD ke Supabase ppe_items:', err);
      return false;
    }
  }

  public static async fetchMasterItemsFromSupabase(): Promise<PpeItemEntity[]> {
    try {
      const { data, error } = await supabase
        .from('ppe_items')
        .select('*')
        .order('name', { ascending: true });

      if (error) {
        console.warn('[PpeService] Gagal fetch master APD dari Supabase:', error.message);
        return this.getAllMasterItems();
      }

      const localList = this.getAllMasterItems();
      if (data && Array.isArray(data)) {
        const localById = new Map(localList.map((item) => [item.id, item]));

        const remoteList: PpeItemEntity[] = data.map((row: any) => {
          const localMatch = localById.get(row.id);
          let parsedMeta: { brand?: string; stockTotal?: number; stockDistributed?: number } = {};
          if (typeof row.notes === 'string' && row.notes.trim().startsWith('{')) {
            try {
              parsedMeta = JSON.parse(row.notes);
            } catch {}
          }

          const stockAvailable = Number(row.stock_quantity ?? row.stock_available ?? localMatch?.stockAvailable ?? 0);
          const stockDistributed = Number(parsedMeta.stockDistributed ?? localMatch?.stockDistributed ?? 0);
          const stockTotal = Number(
            parsedMeta.stockTotal ?? localMatch?.stockTotal ?? (stockAvailable + stockDistributed)
          );
          const lifespanDays = Number(row.standard_lifetime_days ?? row.standard_lifespan_days ?? 180);
          const standardLifespanMonths = Math.max(1, Math.round(lifespanDays / 30));

          return {
            id: row.id,
            name: row.name || localMatch?.name || 'APD',
            category: row.category || localMatch?.category || 'APD Umum',
            brand: parsedMeta.brand || localMatch?.brand || '-',
            standard: row.standard_code || localMatch?.standard || 'SNI / Standar K3',
            stockTotal,
            stockAvailable,
            stockDistributed,
            unit: row.unit || localMatch?.unit || 'Pcs',
            standardLifespanMonths,
            minimumStockThreshold: Number(row.minimum_stock_threshold ?? localMatch?.minimumStockThreshold ?? 5),
            createdAt: row.created_at || localMatch?.createdAt || new Date().toISOString(),
            updatedAt: row.updated_at || localMatch?.updatedAt || new Date().toISOString(),
          };
        });

        const remoteIds = new Set(remoteList.map((r) => r.id));
        // Supabase adalah source of truth; hanya pertahankan & dorong item lokal yang eksplisit pendingSync === true
        const pendingLocal = (localList as WithPendingSync<PpeItemEntity>[]).filter(
          (l) => !remoteIds.has(l.id) && l.pendingSync === true
        );

        for (const item of pendingLocal) {
          void this.syncMasterItemToSupabase(item);
        }

        const merged = [...remoteList, ...pendingLocal];
        this.saveAllMaster(merged);
        return merged;
      }
    } catch (err) {
      console.warn('[PpeService] Exception fetch master APD dari Supabase:', err);
    }
    return this.getAllMasterItems();
  }

  public static addMasterItem(
    data: Omit<PpeItemEntity, 'id' | 'stockDistributed' | 'createdAt' | 'updatedAt'>
  ): PpeItemEntity {
    const list = this.getAllMasterItems() as WithPendingSync<PpeItemEntity>[];
    const newItem: WithPendingSync<PpeItemEntity> = {
      ...data,
      id: `ppe-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      stockDistributed: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pendingSync: true,
    };

    const updated = [newItem, ...list];
    this.saveAllMaster(updated);
    void this.syncMasterItemToSupabase(newItem);
    return newItem;
  }

  public static updateMasterItem(
    id: string,
    updates: Partial<Omit<PpeItemEntity, 'id' | 'createdAt' | 'updatedAt'>>
  ): PpeItemEntity | null {
    const list = this.getAllMasterItems();
    const index = list.findIndex((item) => item.id === id);
    if (index === -1) return null;

    const existing = list[index];
    const updatedItem: PpeItemEntity = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    list[index] = updatedItem;
    this.saveAllMaster(list);
    void this.syncMasterItemToSupabase(updatedItem);
    return updatedItem;
  }

  public static deleteMasterItem(id: string): boolean {
    const list = this.getAllMasterItems();
    const filtered = list.filter((item) => item.id !== id);
    if (filtered.length === list.length) return false;
    this.saveAllMaster(filtered);

    supabase
      .from('ppe_items')
      .delete()
      .eq('id', id)
      .then(({ error }) => {
        if (error) {
          console.warn('[PpeService] Gagal hapus master APD di Supabase ppe_items:', error.message);
        }
      }, (err) => {
        console.warn('[PpeService] Exception hapus master APD di Supabase ppe_items:', err);
      });

    return true;
  }

  // ─────────────────────────────────────────────────────────────
  // 2. DISTRIBUTION & LIFECYCLE MANAGEMENT
  // ─────────────────────────────────────────────────────────────

  public static calculateDaysRemaining(expectedDateStr: string): number {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const target = new Date(expectedDateStr);
    target.setHours(0, 0, 0, 0);

    const diff = target.getTime() - today.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }

  public static getAllDistributions(): PpeDistributionEntity[] {
    try {
      const raw = localStorage.getItem(this.DIST_STORAGE_KEY);
      if (!raw) return [];
      const list: PpeDistributionEntity[] = JSON.parse(raw);

      return list.map((item) => {
        const daysRemaining = this.calculateDaysRemaining(item.expectedReplacementDate);
        let status: PpeDistributionStatus = item.status;

        // Auto-update status if it was active
        if (item.status === 'active' || item.status === 'expiring_soon') {
          if (daysRemaining < 0) {
            status = 'expired_replaced';
          } else if (daysRemaining <= 14) {
            status = 'expiring_soon';
          } else {
            status = 'active';
          }
        }

        return {
          ...item,
          status,
          daysRemaining,
        };
      });
    } catch {
      return [];
    }
  }

  private static saveAllDistributions(list: PpeDistributionEntity[]): void {
    try {
      localStorage.setItem(this.DIST_STORAGE_KEY, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('gappy_ppe_updated'));
    } catch (e) {
      console.warn('[PpeService] Gagal menyimpan log distribusi APD:', e);
    }
  }

  /**
   * Distribute PPE to worker, decrement master available stock and increment distributed
   */
  public static distributePpe(data: {
    workerId: string;
    workerName: string;
    employeeId: string;
    division: string;
    ppeItemId: string;
    size?: string;
    quantity: number;
    serialOrBatchNumber?: string;
    distributionDate: string;
    handoverOfficer: string;
    notes?: string;
  }): PpeDistributionEntity {
    const masterList = this.getAllMasterItems();
    const masterItem = masterList.find((m) => m.id === data.ppeItemId);

    if (!masterItem) {
      throw new Error('Jenis APD tidak ditemukan di katalog master.');
    }

    if (masterItem.stockAvailable < data.quantity) {
      throw new Error(`Stok APD tidak mencukupi. Tersedia: ${masterItem.stockAvailable} ${masterItem.unit}.`);
    }

    // Calculate expected replacement date based on lifespan months
    const distDate = new Date(data.distributionDate);
    const expDate = new Date(distDate);
    expDate.setMonth(expDate.getMonth() + (masterItem.standardLifespanMonths || 6));
    const expectedReplacementDate = getWibDateString(expDate);

    // Decrement stock in master
    masterItem.stockAvailable -= data.quantity;
    masterItem.stockDistributed += data.quantity;
    this.saveAllMaster(masterList);

    const distList = this.getAllDistributions() as WithPendingSync<PpeDistributionEntity>[];
    const newRecord: WithPendingSync<PpeDistributionEntity> = {
      id: `dist-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      workerId: data.workerId,
      workerName: data.workerName,
      employeeId: data.employeeId,
      division: data.division,
      ppeItemId: masterItem.id,
      ppeName: masterItem.name,
      category: masterItem.category,
      serialOrBatchNumber: data.serialOrBatchNumber,
      size: data.size,
      quantity: data.quantity,
      distributionDate: data.distributionDate,
      expectedReplacementDate,
      status: 'active',
      condition: 'new',
      handoverOfficer: data.handoverOfficer,
      notes: data.notes,
      daysRemaining: this.calculateDaysRemaining(expectedReplacementDate),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pendingSync: true,
    };

    const updated = [newRecord, ...distList];
    this.saveAllDistributions(updated);

    // Pastikan master item sudah ada & stok terbaru tersinkron di ppe_items sebelum insert ppe_distributions (cegah FK 23503)
    this.syncMasterItemToSupabase(masterItem)
      .then(() =>
        supabase.from('ppe_distributions').insert({
          id: newRecord.id,
          worker_id: newRecord.workerId,
          worker_name: newRecord.workerName,
          worker_division: newRecord.division || 'Logistics Operations',
          ppe_item_id: newRecord.ppeItemId,
          ppe_item_name: newRecord.ppeName,
          serial_or_batch_number: newRecord.serialOrBatchNumber || null,
          distribution_date: newRecord.distributionDate,
          expected_replacement_date: newRecord.expectedReplacementDate,
          status: 'active',
          condition_notes: newRecord.notes || (newRecord.size ? `Ukuran: ${newRecord.size}` : null),
        })
      )
      .then(({ error }) => {
        if (error) {
          console.warn('[PpeService] Supabase ppe_distributions sync warning:', error.message);
        } else {
          this.clearDistributionPendingSync(newRecord.id);
        }
      }, () => {});

    // Catat ke activity_log audit trail
    try {
      supabase.from('activity_log').insert({
        worker_id: data.workerId,
        worker_name: data.workerName,
        action: 'ppe_distributed',
        detail: `Distribusi APD: ${data.quantity}x ${masterItem.name} (${masterItem.category}, Ukuran: ${data.size || 'All Size'}) oleh ${data.handoverOfficer}`,
      }).then(() => {}, () => {});
    } catch {}

    // Notification to Worker
    if (data.workerId) {
      NotificationEngine.addNotification({
        recipientId: data.workerId,
        recipientRole: 'worker',
        title: '🛡️ Penyerahan APD Baru',
        message: `Anda telah menerima ${data.quantity} ${masterItem.unit} ${masterItem.name} (Ukuran: ${data.size || 'All Size'}). Harap dirawat & dipakai saat operasional.`,
        type: 'reward',
      });
    }

    return newRecord;
  }

  // ─────────────────────────────────────────────────────────────
  // 3. DAMAGE REPORT & REPLACEMENT SCHEME
  // ─────────────────────────────────────────────────────────────

  public static getAllDamageReports(): PpeDamageReportEntity[] {
    try {
      const raw = localStorage.getItem(this.DAMAGE_STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  private static saveAllDamageReports(list: PpeDamageReportEntity[]): void {
    try {
      localStorage.setItem(this.DAMAGE_STORAGE_KEY, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('gappy_ppe_updated'));
    } catch (e) {
      console.warn('[PpeService] Gagal menyimpan laporan APD rusak:', e);
    }
  }

  /**
   * Submit report for damaged / lost PPE
   */
  public static submitDamageReport(data: {
    distributionId: string;
    damageReason: PpeDamageReportEntity['damageReason'];
    damageDescription: string;
    photoEvidenceUrl?: string;
  }): PpeDamageReportEntity {
    const distList = this.getAllDistributions();
    const dist = distList.find((d) => d.id === data.distributionId);
    if (!dist) throw new Error('Data distribusi APD tidak ditemukan.');

    // Update status in distribution
    dist.status = data.damageReason === 'lost' ? 'lost' : 'damaged';
    dist.condition = 'damaged';
    dist.updatedAt = new Date().toISOString();
    this.saveAllDistributions(distList);

    const damageReports = this.getAllDamageReports() as WithPendingSync<PpeDamageReportEntity>[];
    const newReport: WithPendingSync<PpeDamageReportEntity> = {
      id: `dmg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      distributionId: dist.id,
      workerId: dist.workerId,
      workerName: dist.workerName,
      employeeId: dist.employeeId,
      division: dist.division,
      ppeItemId: dist.ppeItemId,
      ppeName: dist.ppeName,
      category: dist.category,
      damageReason: data.damageReason,
      reportDate: getTodayWibDateString(),
      damageDescription: data.damageDescription,
      photoEvidenceUrl: data.photoEvidenceUrl,
      status: 'pending_review',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pendingSync: true,
    };

    const updated = [newReport, ...damageReports];
    this.saveAllDamageReports(updated);

    // Simpan laporan kerusakan ke tabel ppe_damage_reports Supabase jika online
    supabase
      .from('ppe_damage_reports')
      .insert({
        id: newReport.id,
        distribution_id: newReport.distributionId,
        worker_id: newReport.workerId,
        damage_type: newReport.damageReason,
        incident_description: newReport.damageDescription,
        photo_url: newReport.photoEvidenceUrl || null,
        status: 'reported',
      })
      .then(({ error }) => {
        if (error) {
          console.info('[PpeService] Supabase ppe_damage_reports sync info:', error.message);
        } else {
          this.clearDamageReportPendingSync(newReport.id);
        }
      }, () => {});

    // Perbarui status record distribusi terkait di Supabase
    supabase
      .from('ppe_distributions')
      .update({
        status: 'damaged_lost',
        condition_notes: `Laporan kerusakan (${data.damageReason}): ${data.damageDescription?.slice(0, 80) || ''}`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', dist.id)
      .then(() => {}, () => {});

    // Catat ke activity_log audit trail
    try {
      supabase.from('activity_log').insert({
        worker_id: dist.workerId,
        worker_name: dist.workerName,
        action: 'ppe_damaged',
        detail: `Laporan kerusakan APD: ${dist.ppeName} (${data.damageReason}) - ${data.damageDescription?.slice(0, 60) || ''}`,
      }).then(() => {}, () => {});
    } catch {}

    // Notify Supervisor of damage report
    NotificationEngine.addNotification({
      recipientId: 'supervisor',
      recipientRole: 'supervisor',
      title: '⚠️ Laporan APD Rusak / Permohonan Penggantian',
      message: `${dist.workerName} (${dist.employeeId}) melaporkan kerusakan ${dist.ppeName}. Alasan: ${data.damageDescription}`,
      type: 'incident',
    });

    return newReport;
  }

  /**
   * Process and approve/reject PPE damage report
   */
  public static processDamageReport(data: {
    reportId: string;
    action: PpeDamageAction;
    reviewedBy: string;
    reviewNotes?: string;
    issueNewReplacement?: boolean;
  }): PpeDamageReportEntity {
    const damageReports = this.getAllDamageReports();
    const report = damageReports.find((r) => r.id === data.reportId);
    if (!report) throw new Error('Laporan kerusakan APD tidak ditemukan.');

    report.status = data.action;
    report.reviewedBy = data.reviewedBy;
    report.reviewDate = getTodayWibDateString();
    report.reviewNotes = data.reviewNotes;
    report.updatedAt = new Date().toISOString();

    if (data.action === 'replacement_issued' && data.issueNewReplacement) {
      // Issue new replacement distribution
      const newDist = this.distributePpe({
        workerId: report.workerId,
        workerName: report.workerName,
        employeeId: report.employeeId,
        division: report.division,
        ppeItemId: report.ppeItemId,
        quantity: 1,
        distributionDate: getTodayWibDateString(),
        handoverOfficer: data.reviewedBy,
        notes: `Penggantian APD Rusak (Ref Tiket: ${report.id})`,
      });
      report.replacementDistributionId = newDist.id;

      // Notify Worker that replacement is issued
      NotificationEngine.addNotification({
        recipientId: report.workerId,
        recipientRole: 'worker',
        title: '✅ Penggantian APD Disetujui',
        message: `Pengajuan penggantian ${report.ppeName} Anda telah disetujui. Unit pengganti baru telah dialokasikan.`,
        type: 'reward',
      });
    }

    this.saveAllDamageReports(damageReports);

    // Sync review status ke ppe_damage_reports di Supabase
    const dbStatus =
      data.action === 'replacement_issued' ? 'replaced' :
      data.action === 'repaired' ? 'verified' :
      data.action === 'rejected' ? 'rejected' : 'reported';

    supabase
      .from('ppe_damage_reports')
      .update({
        status: dbStatus,
        reviewed_by: data.reviewedBy || null,
      })
      .eq('id', report.id)
      .then(({ error }) => {
        if (error) console.info('[PpeService] Supabase ppe_damage_reports review sync info:', error.message);
      }, () => {});

    return report;
  }

  // ─────────────────────────────────────────────────────────────
  // 4. STATS & NOTIFICATION AUTOMATION
  // ─────────────────────────────────────────────────────────────

  public static getStats(): PpeStats {
    const master = this.getAllMasterItems();
    const dist = this.getAllDistributions();
    const dmg = this.getAllDamageReports();

    const lowStockCount = master.filter((m) => m.stockAvailable <= m.minimumStockThreshold).length;
    const expiringSoonCount = dist.filter((d) => d.status === 'expiring_soon' || (d.daysRemaining !== undefined && d.daysRemaining <= 14 && d.daysRemaining > 0)).length;
    const pendingDamageReports = dmg.filter((r) => r.status === 'pending_review').length;
    const totalDistributedActive = dist.filter((d) => d.status === 'active' || d.status === 'expiring_soon').length;

    return {
      totalItems: master.length,
      totalDistributedActive,
      lowStockCount,
      expiringSoonCount,
      pendingDamageReports,
    };
  }

  /**
   * Check and dispatch alerts for low stock and expiring PPE items
   */
  public static checkAndDispatchPpeAlerts(): void {
    const today = getTodayWibDateString();
    const checkKey = `gappy_ppe_alert_check_${today}`;
    if (localStorage.getItem(checkKey)) return;

    const master = this.getAllMasterItems();
    const dist = this.getAllDistributions();

    // Check Low Stock
    for (const item of master) {
      if (item.stockAvailable <= item.minimumStockThreshold) {
        NotificationEngine.addNotification({
          recipientId: 'supervisor',
          recipientRole: 'supervisor',
          title: '⚠️ Stok APD Menipis (Low Stock)',
          message: `Stok ${item.name} tersisa ${item.stockAvailable} ${item.unit} (Batas minimum: ${item.minimumStockThreshold}). Harap segera lakukan restock.`,
          type: 'system',
        });
      }
    }

    // Check Expiring PPE
    for (const d of dist) {
      if (d.status === 'expiring_soon' && d.daysRemaining !== undefined && d.daysRemaining <= 14 && d.daysRemaining > 0) {
        if (d.workerId) {
          NotificationEngine.addNotification({
            recipientId: d.workerId,
            recipientRole: 'worker',
            title: '⚠️ Masa Pakai APD Segera Berakhir',
            message: `Masa pakai standar ${d.ppeName} Anda tersisa ${d.daysRemaining} hari lagi. Harap periksa kondisi fisik dan laporkan bila perlu penggantian.`,
            type: 'system',
          });
        }
      }
    }

    localStorage.setItem(checkKey, 'true');
  }

  // ─────────────────────────────────────────────────────────────
  // 5. CSV EXPORT
  // ─────────────────────────────────────────────────────────────

  public static exportDistributionsCSV(list: PpeDistributionEntity[]): void {
    const headers = [
      'ID Distribusi',
      'Nama Pekerja',
      'NIP',
      'Divisi',
      'Nama APD',
      'Kategori',
      'Ukuran',
      'Jumlah',
      'Tanggal Serah Terima',
      'Batas Penggantian',
      'Sisa Hari',
      'Status',
      'Petugas Serah Terima',
      'Catatan',
    ];

    const rows = list.map((d) => [
      `"${d.id}"`,
      `"${d.workerName}"`,
      `"${d.employeeId}"`,
      `"${d.division}"`,
      `"${d.ppeName}"`,
      `"${d.category}"`,
      `"${d.size || '-'}"`,
      d.quantity,
      `"${d.distributionDate}"`,
      `"${d.expectedReplacementDate}"`,
      d.daysRemaining ?? 0,
      `"${d.status}"`,
      `"${d.handoverOfficer}"`,
      `"${(d.notes || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Rekap_Distribusi_APD_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Mengambil data distribusi APD dari Supabase cloud, menggabungkan dengan cache lokal, dan memperbarui cache
   */
  public static async fetchDistributionsFromSupabase(): Promise<PpeDistributionEntity[]> {
    try {
      const masterItems = await this.fetchMasterItemsFromSupabase();
      const masterById = new Map(masterItems.map((m) => [m.id, m]));

      const { data, error } = await supabase
        .from('ppe_distributions')
        .select('*')
        .order('distribution_date', { ascending: false });

      if (error) {
        console.warn('[PpeService] Gagal fetch distributions dari Supabase:', error.message);
        return this.getAllDistributions();
      }

      if (data && Array.isArray(data)) {
        const remoteList: PpeDistributionEntity[] = data.map((row: any) => {
          const expectedReplacementDate = row.expected_replacement_date || getTodayWibDateString();
          const daysRemaining = this.calculateDaysRemaining(expectedReplacementDate);
          let status: PpeDistributionStatus = row.status === 'damaged_lost' ? 'damaged' : (row.status || 'active');
          if (status === 'active' || status === 'expiring_soon') {
            if (daysRemaining < 0) status = 'expired_replaced';
            else if (daysRemaining <= 14) status = 'expiring_soon';
            else status = 'active';
          }
          const masterMatch = row.ppe_item_id ? masterById.get(row.ppe_item_id) : undefined;

          return {
            id: row.id,
            workerId: row.worker_id || '',
            workerName: row.worker_name || 'Pekerja Lapangan',
            employeeId: row.worker_id || '',
            division: row.worker_division || 'Logistics Operations',
            ppeItemId: row.ppe_item_id || '',
            ppeName: row.ppe_item_name || masterMatch?.name || 'APD',
            category: masterMatch?.category || 'Pelindung Diri',
            serialOrBatchNumber: row.serial_or_batch_number || undefined,
            quantity: 1,
            distributionDate: row.distribution_date || getTodayWibDateString(),
            expectedReplacementDate,
            status,
            condition: (row.status === 'damaged_lost' ? 'damaged' : 'good') as PpeItemCondition,
            handoverOfficer: 'Petugas Gudang / HSE',
            notes: row.condition_notes || undefined,
            daysRemaining,
            createdAt: row.created_at || new Date().toISOString(),
            updatedAt: row.updated_at || new Date().toISOString(),
          };
        });

        const localList = this.getAllDistributions();
        const mergedRemote = remoteList.map((rem) => {
          const match = localList.find((l) => l.id === rem.id);
          if (match) {
            return {
              ...rem,
              employeeId: match.employeeId || rem.employeeId,
              size: match.size || rem.size,
              quantity: match.quantity || rem.quantity,
              category: match.category || rem.category,
              handoverOfficer: match.handoverOfficer || rem.handoverOfficer,
            };
          }
          return rem;
        });

        const remoteIds = new Set(mergedRemote.map((r) => r.id));
        // Supabase adalah source of truth; hanya pertahankan distribusi lokal yang eksplisit pendingSync === true
        const pendingLocal = (localList as WithPendingSync<PpeDistributionEntity>[]).filter(
          (l) => !remoteIds.has(l.id) && l.pendingSync === true
        );
        for (const item of pendingLocal) {
          supabase
            .from('ppe_distributions')
            .upsert(
              {
                id: item.id,
                worker_id: item.workerId,
                worker_name: item.workerName,
                worker_division: item.division || 'Logistics Operations',
                ppe_item_id: item.ppeItemId,
                ppe_item_name: item.ppeName,
                serial_or_batch_number: item.serialOrBatchNumber || null,
                distribution_date: item.distributionDate,
                expected_replacement_date: item.expectedReplacementDate,
                status: item.status === 'damaged' || item.status === 'lost' ? 'damaged_lost' : item.status,
                condition_notes: item.notes || (item.size ? `Ukuran: ${item.size}` : null),
              },
              { onConflict: 'id' }
            )
            .then(({ error: syncErr }) => {
              if (!syncErr) this.clearDistributionPendingSync(item.id);
            }, () => {});
        }
        const merged = [...mergedRemote, ...pendingLocal];

        this.saveAllDistributions(merged);
        return merged;
      }
    } catch (err) {
      console.warn('[PpeService] Exception fetch distributions:', err);
    }
    return this.getAllDistributions();
  }

  /**
   * Mengambil data laporan kerusakan APD dari Supabase cloud, menggabungkan dengan cache lokal, dan memperbarui cache
   */
  public static async fetchDamageReportsFromSupabase(): Promise<PpeDamageReportEntity[]> {
    try {
      let masterItems = this.getAllMasterItems();
      if (masterItems.length === 0) {
        masterItems = await this.fetchMasterItemsFromSupabase();
      }
      let distributions = this.getAllDistributions();
      if (distributions.length === 0) {
        distributions = await this.fetchDistributionsFromSupabase();
      }

      const distById = new Map(distributions.map((d) => [d.id, d]));
      const masterById = new Map(masterItems.map((m) => [m.id, m]));
      const masterByName = new Map(masterItems.map((m) => [m.name.trim().toLowerCase(), m]));

      const { data, error } = await supabase
        .from('ppe_damage_reports')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('[PpeService] Gagal fetch damage reports dari Supabase:', error.message);
        return this.getAllDamageReports();
      }

      if (data && Array.isArray(data)) {
        const remoteList: PpeDamageReportEntity[] = data.map((row: any) => {
          let status: PpeDamageAction = 'pending_review';
          if (row.status === 'replaced') status = 'replacement_issued';
          else if (row.status === 'verified') status = 'repaired';
          else if (row.status === 'rejected') status = 'rejected';

          const distMatch = row.distribution_id ? distById.get(row.distribution_id) : undefined;
          const masterMatch =
            (distMatch?.ppeItemId ? masterById.get(distMatch.ppeItemId) : undefined) ||
            (distMatch?.ppeName ? masterByName.get(distMatch.ppeName.trim().toLowerCase()) : undefined);

          return {
            id: row.id,
            distributionId: row.distribution_id || '',
            workerId: row.worker_id || distMatch?.workerId || '',
            workerName: distMatch?.workerName || 'Pekerja Lapangan',
            employeeId: distMatch?.employeeId || row.worker_id || '',
            division: distMatch?.division || 'Logistics Operations',
            ppeItemId: distMatch?.ppeItemId || masterMatch?.id || '',
            ppeName: distMatch?.ppeName || masterMatch?.name || 'APD',
            category: distMatch?.category || masterMatch?.category || 'Pelindung Diri',
            damageReason: (row.damage_type || 'worn_out') as PpeDamageReason,
            reportDate: row.created_at ? row.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
            damageDescription: row.incident_description || '',
            photoEvidenceUrl: row.photo_url || undefined,
            status,
            reviewedBy: row.reviewed_by || undefined,
            reviewDate: row.status !== 'reported' ? (row.created_at ? row.created_at.slice(0, 10) : undefined) : undefined,
            createdAt: row.created_at || new Date().toISOString(),
            updatedAt: row.created_at || new Date().toISOString(),
          };
        });

        const localReports = this.getAllDamageReports();
        const mergedRemote = remoteList.map((rem) => {
          const match = localReports.find((l) => l.id === rem.id);
          if (match) {
            const resolvedPpeName =
              (match.ppeName && match.ppeName !== 'APD' ? match.ppeName : rem.ppeName) || 'APD';
            const resolvedPpeItemId =
              match.ppeItemId ||
              rem.ppeItemId ||
              masterByName.get(resolvedPpeName.trim().toLowerCase())?.id ||
              '';
            const resolvedWorkerName =
              (match.workerName && match.workerName !== 'Pekerja Lapangan' ? match.workerName : rem.workerName) ||
              'Pekerja Lapangan';

            return {
              ...rem,
              workerName: resolvedWorkerName,
              employeeId: match.employeeId || rem.employeeId,
              ppeName: resolvedPpeName,
              ppeItemId: resolvedPpeItemId,
              category: (match.category && match.category !== 'Pelindung Diri' ? match.category : rem.category) || 'Pelindung Diri',
              division: (match.division && match.division !== 'Logistics Operations' ? match.division : rem.division) || 'Logistics Operations',
              reviewNotes: match.reviewNotes,
              replacementDistributionId: match.replacementDistributionId,
            };
          }
          return rem;
        });

        const remoteIds = new Set(mergedRemote.map((m) => m.id));
        // Supabase adalah source of truth; hanya pertahankan laporan lokal yang eksplisit pendingSync === true
        const pendingLocal = (localReports as WithPendingSync<PpeDamageReportEntity>[]).filter(
          (l) => !remoteIds.has(l.id) && l.pendingSync === true
        );
        for (const rep of pendingLocal) {
          supabase
            .from('ppe_damage_reports')
            .upsert(
              {
                id: rep.id,
                distribution_id: rep.distributionId,
                worker_id: rep.workerId,
                damage_type: rep.damageReason,
                incident_description: rep.damageDescription,
                photo_url: rep.photoEvidenceUrl || null,
                status: 'reported',
              },
              { onConflict: 'id' }
            )
            .then(({ error: syncErr }) => {
              if (!syncErr) this.clearDamageReportPendingSync(rep.id);
            }, () => {});
        }
        const finalReports = [...mergedRemote, ...pendingLocal];

        this.saveAllDamageReports(finalReports);
        return finalReports;
      }
    } catch (err) {
      console.warn('[PpeService] Exception fetch damage reports:', err);
    }
    return this.getAllDamageReports();
  }
}
