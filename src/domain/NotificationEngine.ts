import { supabase } from '../lib/supabaseClient';

export type NotificationType = 'incident' | 'quiz' | 'reward' | 'audit' | 'system' | 'license';

export interface AppNotification {
  id: string;
  recipientId: string; // workerId / employeeId (personal) OR broadcast target ('all' | 'worker' | 'supervisor' | 'admin' | 'hse' | 'ga' | 'hr')
  recipientRole: 'worker' | 'supervisor' | 'admin' | 'all' | 'hse' | 'ga' | 'hr';
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
  metadata?: Record<string, any>;
}

export interface NotificationCategoryConfig {
  type: NotificationType;
  label: string;
  description: string;
  enabled: boolean;
  visibleToRoles: Array<'worker' | 'supervisor' | 'admin' | 'hse' | 'ga' | 'hr'>;
}

export interface NotificationRoutingPolicy {
  categories: NotificationCategoryConfig[];
  adminMonitorAll: boolean; // Default false agar lonceng Admin tidak kebanjiran notif personal pekerja (audit global tetap tersedia di tab Manajemen Notifikasi)
}

const BROADCAST_RECIPIENTS = new Set([
  'all',
  'worker',
  'supervisor',
  'admin',
  'hse',
  'ga',
  'hr',
]);

// Kategori broadcast 'supervisor' yang relevan diteruskan ke spesialis departemen terkait
const SPECIALIST_SUPERVISOR_CATEGORIES: Record<'hse' | 'ga' | 'hr', NotificationType[]> = {
  hse: ['incident', 'license'],
  ga: ['reward', 'audit'],
  hr: ['quiz', 'audit'],
};

const DEDUPE_WINDOW_MS = 12 * 60 * 60 * 1000; // 12 jam anti-spam untuk notif identik unread

interface UserNotificationState {
  readIds: string[];
  hiddenIds: string[];
}

export const DEFAULT_NOTIFICATION_ROUTING_POLICY: NotificationRoutingPolicy = {
  adminMonitorAll: false,
  categories: [
    {
      type: 'license',
      label: 'Lisensi SIO & MHE',
      description: 'Pendaftaran SIO mandiri, verifikasi perpanjangan, dan peringatan masa berlaku SIO operator.',
      enabled: true,
      visibleToRoles: ['worker', 'supervisor', 'admin'],
    },
    {
      type: 'incident',
      label: 'Insiden K3 & Safety Alert',
      description: 'Laporan Near-Miss, investigasi kecelakaan kerja, dan alert tanggap darurat keselamatan.',
      enabled: true,
      visibleToRoles: ['worker', 'supervisor', 'admin'],
    },
    {
      type: 'quiz',
      label: 'Kuis K3 & Edukasi SOP',
      description: 'Pengumuman kuis keselamatan harian, sertifikat micro-learning, dan panduan SOP.',
      enabled: true,
      visibleToRoles: ['worker', 'supervisor', 'admin'],
    },
    {
      type: 'reward',
      label: 'Reward Poin & Kudo',
      description: 'Pencairan reward poin kepatuhan, klaim voucher sembako/katalog, dan kiriman kudo.',
      enabled: true,
      visibleToRoles: ['worker', 'admin'],
    },
    {
      type: 'audit',
      label: 'Audit 5R, Matriks & Re-Training',
      description: 'Hasil inspeksi audit 5S, evaluasi kompetensi BIB, dan penugasan Re-Training K3.',
      enabled: true,
      visibleToRoles: ['worker', 'supervisor', 'admin'],
    },
    {
      type: 'system',
      label: 'Pengumuman Sistem & Siaran',
      description: 'Siaran langsung admin, pembaruan operasional logistik, dan info pemeliharaan aplikasi.',
      enabled: true,
      visibleToRoles: ['worker', 'supervisor', 'admin'],
    },
  ],
};

function normalizeId(value?: string | null): string {
  return (value || '').trim().toLowerCase();
}

/**
 * OOP Notification Engine
 * - Strict recipient isolation: notifikasi personal HANYA tampil ke penerima yang dituju.
 * - Deduplikasi anti-spam (12 jam) & batch insert untuk penugasan massal (mis. Re-Training).
 * - Per-user read/dismiss state untuk notifikasi broadcast agar aksi 1 user tidak menghapus/menandai broadcast milik user lain.
 * - Scoped remote sync per user/role agar kuota query tidak tergeser oleh notifikasi milik orang lain.
 */
export class NotificationEngine {
  private static STORAGE_KEY = 'gappy_app_notifications_v2';
  private static INITIALIZED_KEY = 'gappy_notifications_init_flag_v2';
  private static DELETED_KEY = 'gappy_deleted_notif_ids_v2';
  // v2 memastikan kebijakan lama (adminMonitorAll: true & audit tanpa worker) otomatis termigrasi bersih
  private static POLICY_KEY = 'gappy_notification_routing_policy_v2';
  private static USER_STATE_PREFIX = 'gappy_notif_user_state_v1_';

  private static channel: BroadcastChannel | null = (() => {
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('gappy_notifications_channel');
        ch.onmessage = (event) => {
          if (event.data?.type === 'gappy_notification_updated') {
            window.dispatchEvent(new CustomEvent('gappy_notification_updated'));
          }
        };
        return ch;
      } catch {
        return null;
      }
    }
    return null;
  })();

  public static isBroadcastRecipient(recipientId?: string | null): boolean {
    return BROADCAST_RECIPIENTS.has(normalizeId(recipientId));
  }

  private static getUserStateKey(userId?: string, role?: string, employeeId?: string): string {
    const scope = normalizeId(userId) || normalizeId(employeeId) || normalizeId(role) || 'guest';
    return `${this.USER_STATE_PREFIX}${scope}`;
  }

  private static getUserState(userId?: string, role?: string, employeeId?: string): UserNotificationState {
    try {
      const raw = localStorage.getItem(this.getUserStateKey(userId, role, employeeId));
      if (!raw) return { readIds: [], hiddenIds: [] };
      const parsed = JSON.parse(raw);
      return {
        readIds: Array.isArray(parsed?.readIds) ? parsed.readIds : [],
        hiddenIds: Array.isArray(parsed?.hiddenIds) ? parsed.hiddenIds : [],
      };
    } catch {
      return { readIds: [], hiddenIds: [] };
    }
  }

  private static saveUserState(
    state: UserNotificationState,
    userId?: string,
    role?: string,
    employeeId?: string
  ): void {
    try {
      const payload: UserNotificationState = {
        readIds: Array.from(new Set(state.readIds)).slice(-300),
        hiddenIds: Array.from(new Set(state.hiddenIds)).slice(-300),
      };
      localStorage.setItem(this.getUserStateKey(userId, role, employeeId), JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  private static notifyUpdate(notif?: AppNotification): void {
    if (typeof window !== 'undefined') {
      if (notif) {
        window.dispatchEvent(new CustomEvent('gappy_notification_received', { detail: notif }));
      }
      window.dispatchEvent(new CustomEvent('gappy_notification_updated'));
      try {
        this.channel?.postMessage({ type: 'gappy_notification_updated' });
      } catch {
        // Ignore broadcast errors
      }
    }
  }

  private static async executeRemote(action: () => Promise<any>): Promise<void> {
    try {
      await action();
    } catch {
      // Offline fallback
    }
  }

  private static getDeletedIds(): Set<string> {
    try {
      const raw = localStorage.getItem(this.DELETED_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  private static markDeletedId(id: string): void {
    try {
      const set = this.getDeletedIds();
      set.add(id);
      localStorage.setItem(this.DELETED_KEY, JSON.stringify(Array.from(set).slice(-300)));
    } catch {
      // Ignore
    }
  }

  public static getAll(): AppNotification[] {
    try {
      const isInit = localStorage.getItem(this.INITIALIZED_KEY);
      const raw = localStorage.getItem(this.STORAGE_KEY);
      const deletedIds = this.getDeletedIds();

      if (!isInit) {
        const defaults = this.getDefaultNotifications().filter((n) => !deletedIds.has(n.id));
        this.saveAll(defaults);
        localStorage.setItem(this.INITIALIZED_KEY, 'true');
        return defaults;
      }

      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      return parsed.filter((n) => !deletedIds.has(n.id));
    } catch {
      return [];
    }
  }

  private static saveAll(list: AppNotification[]): void {
    try {
      const deletedIds = this.getDeletedIds();
      const cleanList = list.filter((n) => !deletedIds.has(n.id));
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(cleanList.slice(0, 250)));
      localStorage.setItem(this.INITIALIZED_KEY, 'true');
    } catch (e) {
      console.warn('[NotificationEngine] Gagal menyimpan notifikasi lokal:', e);
    }
  }

  /**
   * Sinkronisasi notifikasi dari Supabase.
   * Jika userId/role diberikan (dari NotificationBell), query difilter hanya untuk penerima relevan
   * agar kuota fetch tidak habis oleh notifikasi massal milik pekerja lain.
   */
  public static async syncFromRemote(
    userId?: string,
    role?: string,
    employeeId?: string
  ): Promise<AppNotification[]> {
    try {
      let query = supabase
        .from('app_notifications')
        .select('*')
        .order('created_at', { ascending: false });

      const policy = this.getRoutingPolicy();
      const isGlobalAdminView = !userId && !role;
      const shouldFetchAll = isGlobalAdminView || (role === 'admin' && policy.adminMonitorAll);

      if (shouldFetchAll) {
        query = query.limit(150);
      } else {
        const targets = new Set<string>(['all']);
        if (userId) targets.add(userId);
        if (employeeId) targets.add(employeeId);

        const normRole = normalizeId(role);
        if (normRole === 'admin') {
          targets.add('admin');
        } else if (normRole === 'supervisor') {
          targets.add('supervisor');
        } else if (normRole === 'hse' || normRole === 'ga' || normRole === 'hr') {
          targets.add(normRole);
          targets.add('supervisor');
        } else {
          targets.add('worker');
        }

        query = query.in('recipient_id', Array.from(targets)).limit(80);
      }

      const { data, error } = await query;

      if (error || !data) {
        return this.getAll();
      }

      const deletedIds = this.getDeletedIds();

      const remoteList: AppNotification[] = data
        .filter((row: any) => !deletedIds.has(row.id))
        .map((row: any) => ({
          id: row.id,
          recipientId: row.recipient_id,
          recipientRole: row.recipient_role,
          title: row.title,
          message: row.message,
          type: row.type,
          isRead: Boolean(row.is_read),
          createdAt: row.created_at,
          metadata: row.metadata || {},
        }));

      const localList = this.getAll();
      const localMap = new Map(localList.map((n) => [n.id, n]));

      for (const r of remoteList) {
        if (deletedIds.has(r.id)) continue;
        if (localMap.has(r.id)) {
          const existing = localMap.get(r.id)!;
          localMap.set(r.id, { ...r, isRead: existing.isRead || r.isRead });
        } else {
          localMap.set(r.id, r);
        }
      }

      const merged = Array.from(localMap.values())
        .filter((n) => !deletedIds.has(n.id))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      this.saveAll(merged);
      this.notifyUpdate();
      return merged;
    } catch {
      return this.getAll();
    }
  }

  private static findRecentDuplicate(
    list: AppNotification[],
    candidate: Omit<AppNotification, 'id' | 'isRead' | 'createdAt'>
  ): AppNotification | undefined {
    const now = Date.now();
    const candRecipient = normalizeId(candidate.recipientId);
    const candKey = candidate.metadata?.dedupeKey
      ? String(candidate.metadata.dedupeKey).trim().toLowerCase()
      : '';
    const candTitle = candidate.title.trim().toLowerCase();

    return list.find((item) => {
      if (item.isRead) return false;
      if (normalizeId(item.recipientId) !== candRecipient) return false;
      if (item.type !== candidate.type) return false;
      const age = now - new Date(item.createdAt).getTime();
      if (Math.abs(age) > DEDUPE_WINDOW_MS) return false;

      if (candKey && item.metadata?.dedupeKey) {
        return String(item.metadata.dedupeKey).trim().toLowerCase() === candKey;
      }
      return item.title.trim().toLowerCase() === candTitle;
    });
  }

  /**
   * Create and dispatch a single notification with anti-spam deduplication
   */
  public static addNotification(
    data: Omit<AppNotification, 'id' | 'isRead' | 'createdAt'>
  ): AppNotification {
    const list = this.getAll();
    const existing = this.findRecentDuplicate(list, data);
    if (existing) {
      return existing;
    }

    const newNotif: AppNotification = {
      ...data,
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    const updated = [newNotif, ...list];
    this.saveAll(updated);
    this.notifyUpdate(newNotif);

    this.executeRemote(async () => {
      await supabase.from('app_notifications').insert({
        id: newNotif.id,
        recipient_id: newNotif.recipientId,
        recipient_role: newNotif.recipientRole,
        title: newNotif.title,
        message: newNotif.message,
        type: newNotif.type,
        is_read: false,
        metadata: newNotif.metadata || {},
        created_at: newNotif.createdAt,
      });
    });

    return newNotif;
  }

  /**
   * Dispatch banyak notifikasi personal sekaligus (mis. batch Re-Training)
   * dalam 1x localStorage write, 1x bulk insert Supabase, & 1x event UI (tanpa spam loop).
   */
  public static addNotificationsBatch(
    items: Array<Omit<AppNotification, 'id' | 'isRead' | 'createdAt'>>
  ): AppNotification[] {
    if (!items || items.length === 0) return [];

    const existingList = this.getAll();
    const created: AppNotification[] = [];
    const seenInBatch = new Set<string>();
    const baseTime = Date.now();

    items.forEach((data, idx) => {
      const dedupeSignature = `${normalizeId(data.recipientId)}::${data.type}::${
        data.metadata?.dedupeKey ? String(data.metadata.dedupeKey).toLowerCase() : data.title.trim().toLowerCase()
      }`;
      if (seenInBatch.has(dedupeSignature)) return;
      if (this.findRecentDuplicate(existingList, data)) return;

      seenInBatch.add(dedupeSignature);
      created.push({
        ...data,
        id: `notif-${baseTime}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
        isRead: false,
        createdAt: new Date(baseTime - (items.length - 1 - idx)).toISOString(),
      });
    });

    if (created.length === 0) return [];

    this.saveAll([...created, ...existingList]);
    this.notifyUpdate();

    const rows = created.map((n) => ({
      id: n.id,
      recipient_id: n.recipientId,
      recipient_role: n.recipientRole,
      title: n.title,
      message: n.message,
      type: n.type,
      is_read: false,
      metadata: n.metadata || {},
      created_at: n.createdAt,
    }));

    this.executeRemote(async () => {
      await supabase.from('app_notifications').insert(rows);
    });

    return created;
  }

  /**
   * Broadcast a notification from Administrator console
   */
  public static broadcast(
    title: string,
    message: string,
    recipientRole: 'all' | 'worker' | 'supervisor' | 'admin' | 'hse' | 'ga' | 'hr' = 'all',
    type: NotificationType = 'system',
    metadata?: Record<string, any>
  ): AppNotification {
    const notif = this.addNotification({
      recipientId: recipientRole,
      recipientRole,
      title,
      message,
      type,
      metadata,
    });

    try {
      const targetLabel = recipientRole === 'all' ? 'Semua Pengguna' : `Role: ${recipientRole.toUpperCase()}`;
      supabase
        .from('activity_log')
        .insert({
          worker_id: metadata?.senderId || 'SYS-ADMIN',
          worker_name: metadata?.senderName || 'Administrator',
          action: 'notification_broadcast',
          detail: `Siaran Notifikasi (${targetLabel}): "${title}" [${type.toUpperCase()}]`,
        })
        .then(
          () => {},
          (err) => {
            console.warn('[NotificationEngine] Gagal mencatat broadcast ke activity_log:', err);
          }
        );
    } catch (e) {
      console.warn('[NotificationEngine] Error inserting broadcast activity log:', e);
    }

    return notif;
  }

  public static getRoutingPolicy(): NotificationRoutingPolicy {
    try {
      const raw = localStorage.getItem(this.POLICY_KEY);
      if (!raw) return DEFAULT_NOTIFICATION_ROUTING_POLICY;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.categories)) {
        return DEFAULT_NOTIFICATION_ROUTING_POLICY;
      }
      const mergedCategories = DEFAULT_NOTIFICATION_ROUTING_POLICY.categories.map((defCat) => {
        const existing = parsed.categories.find((c: any) => c.type === defCat.type);
        return existing ? { ...defCat, ...existing } : defCat;
      });

      return {
        adminMonitorAll: parsed.adminMonitorAll ?? false,
        categories: mergedCategories,
      };
    } catch {
      return DEFAULT_NOTIFICATION_ROUTING_POLICY;
    }
  }

  public static async fetchRoutingPolicyFromRemote(): Promise<NotificationRoutingPolicy> {
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', this.POLICY_KEY)
        .maybeSingle();

      if (!error && data?.value) {
        const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
        if (parsed && Array.isArray(parsed.categories)) {
          const mergedCategories = DEFAULT_NOTIFICATION_ROUTING_POLICY.categories.map((defCat) => {
            const existing = parsed.categories.find((c: any) => c.type === defCat.type);
            return existing ? { ...defCat, ...existing } : defCat;
          });
          const mergedPolicy: NotificationRoutingPolicy = {
            adminMonitorAll: parsed.adminMonitorAll ?? false,
            categories: mergedCategories,
          };
          try {
            localStorage.setItem(this.POLICY_KEY, JSON.stringify(mergedPolicy));
          } catch {
            // Ignore storage quota errors
          }
          this.notifyUpdate();
          return mergedPolicy;
        }
      }
    } catch (err) {
      console.warn('[NotificationEngine] Gagal memuat kebijakan notifikasi remote, gunakan cache lokal:', err);
    }
    return this.getRoutingPolicy();
  }

  public static saveRoutingPolicy(policy: NotificationRoutingPolicy): void {
    try {
      localStorage.setItem(this.POLICY_KEY, JSON.stringify(policy));
      this.notifyUpdate();
    } catch (err) {
      console.error('[NotificationEngine] Gagal menyimpan kebijakan notifikasi:', err);
    }

    // Sinkronisasi non-blocking ke Supabase agar kebijakan Admin berlaku lintas perangkat
    this.executeRemote(async () => {
      await supabase.from('system_settings').upsert(
        {
          key: this.POLICY_KEY,
          value: JSON.stringify(policy),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
    });
  }

  public static resetRoutingPolicy(): NotificationRoutingPolicy {
    this.saveRoutingPolicy(DEFAULT_NOTIFICATION_ROUTING_POLICY);
    return DEFAULT_NOTIFICATION_ROUTING_POLICY;
  }

  public static isNotificationVisibleForRole(
    type: NotificationType,
    role?: string,
    policy: NotificationRoutingPolicy = this.getRoutingPolicy()
  ): boolean {
    const category = policy.categories.find((c) => c.type === type);
    if (!category) return true;
    if (!category.enabled) return false;

    if (role === 'admin' && policy.adminMonitorAll) return true;

    if (role === 'hse' || role === 'ga' || role === 'hr') {
      if (category.visibleToRoles.includes(role)) return true;
      const hasExplicitSpecialistRules =
        category.visibleToRoles.includes('hse') ||
        category.visibleToRoles.includes('ga') ||
        category.visibleToRoles.includes('hr');
      return hasExplicitSpecialistRules ? false : category.visibleToRoles.includes('supervisor');
    }

    const normalizedRole =
      role === 'admin'
        ? 'admin'
        : role === 'supervisor'
        ? 'supervisor'
        : 'worker';
    return category.visibleToRoles.includes(normalizedRole);
  }

  /**
   * Mengambil daftar notifikasi terisolasi ketat untuk user yang sedang login:
   * 1. Notifikasi personal (recipientId = ID/NIP spesifik) HANYA tampil untuk pemilik akun tersebut
   *    (tidak bocor ke pekerja lain, supervisor, HSE/GA/HR, ataupun Admin kecuali adminMonitorAll sengaja diaktifkan).
   * 2. Notifikasi personal tidak diblokir oleh role visibility kategori (selama kategori aktif), sehingga
   *    tugas Re-Training / CAPA / SP / Reward pasti sampai ke orang yang dituju.
   * 3. Notifikasi broadcast (recipientId = 'all' | role) difilter ketat berdasarkan role penerima & kategori.
   */
  public static getNotificationsForUser(
    userId?: string,
    role?: string,
    employeeId?: string
  ): AppNotification[] {
    const all = this.getAll();
    const policy = this.getRoutingPolicy();
    const userState = this.getUserState(userId, role, employeeId);
    const hiddenSet = new Set(userState.hiddenIds);
    const readSet = new Set(userState.readIds);

    const normUserId = normalizeId(userId);
    const normEmpId = normalizeId(employeeId);
    const normRole = normalizeId(role) || 'worker';

    return all
      .filter((n) => {
        if (hiddenSet.has(n.id)) return false;

        const category = policy.categories.find((c) => c.type === n.type);
        if (category && !category.enabled) return false;

        const normRecipId = normalizeId(n.recipientId);
        const isBroadcast = BROADCAST_RECIPIENTS.has(normRecipId);

        // ── KASUS A: NOTIFIKASI PERSONAL (recipientId adalah ID/NIP user spesifik) ──
        if (!isBroadcast) {
          const isDirectMatch =
            (normUserId !== '' && normRecipId === normUserId) ||
            (normEmpId !== '' && normRecipId === normEmpId);

          if (isDirectMatch) return true;

          // Hanya System Admin yang sengaja mengaktifkan mode pantau global yang bisa melihat notif personal orang lain di lonceng
          if (normRole === 'admin' && policy.adminMonitorAll) return true;

          return false;
        }

        // ── KASUS B: NOTIFIKASI BROADCAST (all / worker / supervisor / hse / ga / hr / admin) ──
        if (!this.isNotificationVisibleForRole(n.type, normRole, policy)) {
          return false;
        }

        if (normRecipId === 'all') return true;

        if (normRole === 'admin') {
          if (policy.adminMonitorAll) return true;
          return normRecipId === 'admin';
        }

        if (normRole === 'supervisor') {
          return normRecipId === 'supervisor';
        }

        if (normRole === 'hse' || normRole === 'ga' || normRole === 'hr') {
          if (normRecipId === normRole) return true;
          if (normRecipId === 'supervisor') {
            const allowedCats = SPECIALIST_SUPERVISOR_CATEGORIES[normRole];
            return allowedCats.includes(n.type);
          }
          return false;
        }

        // Default: Operational Employee (worker)
        return normRecipId === 'worker';
      })
      .map((n) => ({
        ...n,
        isRead: n.isRead || readSet.has(n.id),
      }));
  }

  public static getUnreadCount(userId?: string, role?: string, employeeId?: string): number {
    const list = this.getNotificationsForUser(userId, role, employeeId);
    return list.filter((n) => !n.isRead).length;
  }

  /**
   * Tandai 1 notifikasi sebagai dibaca.
   * Untuk notifikasi broadcast, status dibaca disimpan per-user agar tidak mempengaruhi user lain.
   */
  public static markAsRead(
    id: string,
    userId?: string,
    role?: string,
    employeeId?: string
  ): void {
    const list = this.getAll();
    const target = list.find((n) => n.id === id);

    if (target && this.isBroadcastRecipient(target.recipientId)) {
      const state = this.getUserState(userId, role, employeeId);
      if (!state.readIds.includes(id)) {
        state.readIds.push(id);
        this.saveUserState(state, userId, role, employeeId);
      }
      this.notifyUpdate();
      return;
    }

    const updated = list.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    this.saveAll(updated);
    this.notifyUpdate();

    this.executeRemote(async () => {
      await supabase.from('app_notifications').update({ is_read: true }).eq('id', id);
    });
  }

  /**
   * Tandai seluruh notifikasi milik user yang sedang login sebagai dibaca
   * tanpa mengubah status baca notifikasi broadcast milik user lain di database.
   */
  public static markAllAsRead(userId?: string, role?: string, employeeId?: string): void {
    const visible = this.getNotificationsForUser(userId, role, employeeId);
    if (visible.length === 0) return;

    const personalIds: string[] = [];
    const broadcastIds: string[] = [];

    for (const n of visible) {
      if (this.isBroadcastRecipient(n.recipientId)) {
        broadcastIds.push(n.id);
      } else {
        personalIds.push(n.id);
      }
    }

    if (broadcastIds.length > 0) {
      const state = this.getUserState(userId, role, employeeId);
      state.readIds = Array.from(new Set([...state.readIds, ...broadcastIds]));
      this.saveUserState(state, userId, role, employeeId);
    }

    if (personalIds.length > 0) {
      const personalSet = new Set(personalIds);
      const list = this.getAll();
      const updated = list.map((n) => (personalSet.has(n.id) ? { ...n, isRead: true } : n));
      this.saveAll(updated);

      this.executeRemote(async () => {
        await supabase.from('app_notifications').update({ is_read: true }).in('id', personalIds);
      });
    }

    this.notifyUpdate();
  }

  /**
   * Hapus notifikasi dari inbox user.
   * - Notifikasi broadcast: hanya disembunyikan di akun user ini (tidak menghapus baris global untuk user lain).
   * - Notifikasi personal (atau dipanggil dari Admin Global Log tanpa userId): dihapus dari storage & Supabase.
   */
  public static deleteNotification(
    id: string,
    userId?: string,
    role?: string,
    employeeId?: string
  ): void {
    const list = this.getAll();
    const target = list.find((n) => n.id === id);

    // Jika dipanggil dari inbox user pada notifikasi broadcast, cukup sembunyikan per-user
    if (userId && target && this.isBroadcastRecipient(target.recipientId)) {
      const state = this.getUserState(userId, role, employeeId);
      if (!state.hiddenIds.includes(id)) {
        state.hiddenIds.push(id);
        this.saveUserState(state, userId, role, employeeId);
      }
      this.notifyUpdate();
      return;
    }

    this.markDeletedId(id);
    const updated = list.filter((n) => n.id !== id);
    this.saveAll(updated);
    this.notifyUpdate();

    this.executeRemote(async () => {
      await supabase.from('app_notifications').delete().eq('id', id);
    });
  }

  /**
   * Hapus seluruh notifikasi di database global (hanya untuk panel Manajemen Notifikasi Admin)
   */
  public static clearAllNotifications(): void {
    const currentList = this.getAll();
    currentList.forEach((n) => this.markDeletedId(n.id));
    this.saveAll([]);
    this.notifyUpdate();

    this.executeRemote(async () => {
      const ids = currentList.map((n) => n.id);
      if (ids.length > 0) {
        await supabase.from('app_notifications').delete().in('id', ids);
      }
    });
  }

  private static getDefaultNotifications(): AppNotification[] {
    return [
      {
        id: 'notif-default-2',
        recipientId: 'all',
        recipientRole: 'all',
        title: 'Selamat Datang di Gappy Assessment Platform',
        message: 'Gunakan kuis harian & pre-shift checklist untuk mengumpulkan poin reward K3.',
        type: 'system',
        isRead: true,
        createdAt: new Date(Date.now() - 86400000).toISOString(),
      },
    ];
  }
}
