import matrixData from '../data/matrixData.json';
import { supabase } from './supabaseClient';
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from './storageSanitizer';
import { SopModule } from '../types/sop';

export const MANUAL_ONLY_SENTINEL = '__NONE__';

export interface SopCategoryOverrideRule {
  id: string;
  category: string;
  role?: string;     // 'ALL' atau nama role spesifik (mis. 'Operator Forklift')
  division?: string; // 'ALL' atau nama divisi spesifik (mis. 'WFG')
  moduleCode: string;
}

export interface SopCategoryMappingConfig {
  /** Key = NAMA KATEGORI UPPERCASE -> moduleCode | '__NONE__' (manual saja) */
  categoryDefaults: Record<string, string>;
  /** Aturan khusus per (Kategori + Role/Divisi) dengan prioritas tertinggi */
  overrides: SopCategoryOverrideRule[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface SopMatchResolution {
  module: SopModule | null;
  matchSource: 'override' | 'custom_default' | 'module_tag' | 'legacy_default' | 'disabled' | 'unmapped';
}

const LOCAL_MAPPING_KEY = 'bib_sop_category_mapping_v1';
export const CLOUD_MAPPING_KEY = 'sop_category_mapping_v1';

/**
 * Daftar 15 kategori resmi langsung dari master MATRIX KOMPETENSI.xlsx (matrixData.json).
 */
export function getMatrixAuditCategories(): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const items = Array.isArray((matrixData as any)?.competencyMatrix)
    ? (matrixData as any).competencyMatrix
    : [];
  for (const item of items) {
    const raw = String(item?.category || '').trim();
    if (!raw) continue;
    const key = raw.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(raw);
    }
  }
  return ordered;
}

function normalizeConfig(raw: any): SopCategoryMappingConfig {
  const defaults: Record<string, string> = {};
  if (raw?.categoryDefaults && typeof raw.categoryDefaults === 'object') {
    Object.entries(raw.categoryDefaults).forEach(([k, v]) => {
      const ck = String(k).trim().toUpperCase();
      const cv = String(v || '').trim();
      if (ck && cv) defaults[ck] = cv;
    });
  }
  const overrides: SopCategoryOverrideRule[] = Array.isArray(raw?.overrides)
    ? raw.overrides
        .filter((r: any) => r && r.category && r.moduleCode)
        .map((r: any) => ({
          id: String(r.id || `ovr-${Math.random().toString(36).slice(2, 8)}`),
          category: String(r.category).trim(),
          role: r.role && String(r.role).trim() !== 'ALL' ? String(r.role).trim() : undefined,
          division: r.division && String(r.division).trim() !== 'ALL' ? String(r.division).trim() : undefined,
          moduleCode: String(r.moduleCode).trim(),
        }))
    : [];
  return {
    categoryDefaults: defaults,
    overrides,
    updatedAt: raw?.updatedAt,
    updatedBy: raw?.updatedBy,
  };
}

function moduleMatchesWorkerScope(
  mod: SopModule,
  workerRole?: string,
  workerDivision?: string
): { roleExact: boolean; divExact: boolean; compatible: boolean } {
  const roles = Array.isArray(mod.targetRoles) && mod.targetRoles.length > 0 ? mod.targetRoles : ['ALL'];
  const divs = Array.isArray(mod.targetDivisions) && mod.targetDivisions.length > 0 ? mod.targetDivisions : ['ALL'];

  const roleAll = roles.some((r) => r.toUpperCase() === 'ALL');
  const divAll = divs.some((d) => d.toUpperCase() === 'ALL');
  const roleExact = Boolean(
    workerRole && roles.some((r) => r.toLowerCase() === workerRole.toLowerCase())
  );
  const divExact = Boolean(
    workerDivision && divs.some((d) => d.toLowerCase() === workerDivision.toLowerCase())
  );

  const roleOk = !workerRole || roleAll || roleExact;
  const divOk = !workerDivision || divAll || divExact;
  return { roleExact, divExact, compatible: roleOk && divOk };
}

function findModuleByCodeOrId(codeOrId: string, allModules: SopModule[]): SopModule | null {
  const target = codeOrId.trim().toUpperCase();
  return (
    allModules.find(
      (m) => m.code.trim().toUpperCase() === target || m.id.trim().toUpperCase() === target
    ) || null
  );
}

export class SopMappingService {
  static getConfig(): SopCategoryMappingConfig {
    const raw = safeLocalStorageGetItem<any>(LOCAL_MAPPING_KEY, null);
    if (!raw) return { categoryDefaults: {}, overrides: [] };
    return normalizeConfig(raw);
  }

  static async fetchFromSupabase(): Promise<SopCategoryMappingConfig> {
    const local = this.getConfig();
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', CLOUD_MAPPING_KEY)
        .maybeSingle();

      if (!error && data?.value) {
        const parsed = normalizeConfig(JSON.parse(data.value));
        safeLocalStorageSetItem(LOCAL_MAPPING_KEY, parsed);
        window.dispatchEvent(new CustomEvent('bib_sop_mapping_updated', { detail: parsed }));
        return parsed;
      }
    } catch (err) {
      console.warn('[SopMappingService] fetchFromSupabase fallback local:', err);
    }
    return local;
  }

  static async saveConfig(
    config: SopCategoryMappingConfig,
    actorName = 'HR / Administrator'
  ): Promise<SopCategoryMappingConfig> {
    const normalized: SopCategoryMappingConfig = {
      ...normalizeConfig(config),
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };

    safeLocalStorageSetItem(LOCAL_MAPPING_KEY, normalized);

    const { error } = await supabase.from('system_settings').upsert(
      {
        key: CLOUD_MAPPING_KEY,
        value: JSON.stringify(normalized),
        updated_at: normalized.updatedAt,
      },
      { onConflict: 'key' }
    );

    if (error) {
      throw new Error(`Gagal menyimpan pengaturan mapping SOP ke cloud: ${error.message}`);
    }

    window.dispatchEvent(new CustomEvent('bib_sop_mapping_updated', { detail: normalized }));
    return normalized;
  }

  /**
   * Resolusi cerdas 4 lapis + ANTI-SALAH-TUNJUK (tidak pernah fallback ke allModules[0]):
   * 1. Override spesifik (Kategori + Role + Divisi -> Kategori + Role -> Kategori + Divisi)
   * 2. Default custom Kategori di Pengaturan Mapping (atau '__NONE__' = Manual Saja)
   * 3. Tag dinamis sop_modules.auditCategories yang cocok dengan Role/Divisi pekerja
   * 4. Legacy CATEGORY_SOP_MAP hanya bila modul benar-benar ada & cocok scope pekerja
   * 5. Jika tidak ada kecocokan -> null (unmapped), sistem kirim alert ke HR/SPV tanpa salah tunjuk.
   */
  static resolveSopModuleForCategory(params: {
    category: string;
    allModules: SopModule[];
    workerRole?: string;
    workerDivision?: string;
    legacyFallbackMap?: Record<string, string>;
  }): SopMatchResolution {
    const { category, allModules, workerRole, workerDivision, legacyFallbackMap } = params;
    const cleanCat = category.trim().toUpperCase();
    if (!cleanCat || !Array.isArray(allModules) || allModules.length === 0) {
      return { module: null, matchSource: 'unmapped' };
    }

    const cfg = this.getConfig();

    // Lapis 1: Override spesifik per (Kategori + Role/Divisi)
    const matchingOverrides = cfg.overrides.filter(
      (r) => r.category.trim().toUpperCase() === cleanCat
    );
    if (matchingOverrides.length > 0) {
      const scoreRule = (r: SopCategoryOverrideRule): number => {
        const hasRole = Boolean(r.role);
        const hasDiv = Boolean(r.division);
        const roleHit = hasRole && workerRole && r.role!.toLowerCase() === workerRole.toLowerCase();
        const divHit = hasDiv && workerDivision && r.division!.toLowerCase() === workerDivision.toLowerCase();
        if (hasRole && !roleHit) return -1;
        if (hasDiv && !divHit) return -1;
        if (roleHit && divHit) return 3;
        if (roleHit) return 2;
        if (divHit) return 1;
        return -1;
      };

      const bestRule = matchingOverrides
        .map((r) => ({ rule: r, score: scoreRule(r) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)[0];

      if (bestRule) {
        if (bestRule.rule.moduleCode === MANUAL_ONLY_SENTINEL) {
          return { module: null, matchSource: 'disabled' };
        }
        const mod = findModuleByCodeOrId(bestRule.rule.moduleCode, allModules);
        if (mod) return { module: mod, matchSource: 'override' };
      }
    }

    // Lapis 2: Pengaturan Default per Kategori
    const customDefault = cfg.categoryDefaults[cleanCat];
    if (customDefault) {
      if (customDefault === MANUAL_ONLY_SENTINEL) {
        return { module: null, matchSource: 'disabled' };
      }
      const mod = findModuleByCodeOrId(customDefault, allModules);
      if (mod) return { module: mod, matchSource: 'custom_default' };
    }

    // Lapis 3: Tag dinamis sop_modules.auditCategories (prioritas yang cocok Role & Divisi pekerja)
    const taggedModules = allModules.filter((m) =>
      Array.isArray(m.auditCategories) &&
      m.auditCategories.some((t) => String(t).trim().toUpperCase() === cleanCat)
    );
    if (taggedModules.length > 0) {
      const ranked = taggedModules
        .map((m) => {
          const scope = moduleMatchesWorkerScope(m, workerRole, workerDivision);
          const rank = !scope.compatible
            ? -1
            : (scope.roleExact ? 2 : 0) + (scope.divExact ? 1 : 0);
          return { mod: m, rank };
        })
        .filter((x) => x.rank >= 0)
        .sort((a, b) => b.rank - a.rank);

      if (ranked.length > 0) {
        return { module: ranked[0].mod, matchSource: 'module_tag' };
      }
    }

    // Lapis 4: Fallback legacy CATEGORY_SOP_MAP hanya bila modul eksis & cocok scope pekerja
    const legacyCode = legacyFallbackMap?.[cleanCat];
    if (legacyCode) {
      const legacyMod = findModuleByCodeOrId(legacyCode, allModules);
      if (legacyMod && moduleMatchesWorkerScope(legacyMod, workerRole, workerDivision).compatible) {
        return { module: legacyMod, matchSource: 'legacy_default' };
      }
    }

    // Lapis 5: Anti-Salah-Tunjuk — JANGAN asal pilih allModules[0]
    return { module: null, matchSource: 'unmapped' };
  }
}
