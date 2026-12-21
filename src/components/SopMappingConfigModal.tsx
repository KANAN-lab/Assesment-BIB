import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Sliders, Plus, Trash2, Save, RotateCcw, ShieldAlert, CheckCircle2, Layers } from 'lucide-react';
import { SopModule } from '../types/sop';
import { fetchAllSopModules } from '../lib/sopService';
import {
  SopMappingService,
  SopCategoryMappingConfig,
  SopCategoryOverrideRule,
  MANUAL_ONLY_SENTINEL,
  getMatrixAuditCategories,
} from '../lib/sopMappingService';
import { CATEGORY_SOP_MAP } from '../domain/TrainingAssignmentService';

interface SopMappingConfigModalProps {
  currentUserName?: string;
  availableRoles?: string[];
  availableDivisions?: string[];
  onClose: () => void;
  onSaved?: (msg: string) => void;
}

const DEFAULT_ROLES = [
  'Operator Forklift',
  'Operator Reachtruck',
  'Checker',
  'PIC Area',
  'Admin WFG',
  'Admin WRM',
  'Admin WSP',
  'Admin Timbangan',
  'Admin Ekspedisi',
];

const DEFAULT_DIVISIONS = ['WFG', 'WRM', 'WSP', 'Timbangan', 'GA', 'Ekspedisi'];

export const SopMappingConfigModal: React.FC<SopMappingConfigModalProps> = ({
  currentUserName = 'HR / Administrator',
  availableRoles,
  availableDivisions,
  onClose,
  onSaved,
}) => {
  const categories = getMatrixAuditCategories();
  const roles = availableRoles && availableRoles.length > 0 ? availableRoles : DEFAULT_ROLES;
  const divisions = availableDivisions && availableDivisions.length > 0 ? availableDivisions : DEFAULT_DIVISIONS;

  const [modules, setModules] = useState<SopModule[]>([]);
  const [config, setConfig] = useState<SopCategoryMappingConfig>(() => SopMappingService.getConfig());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form tambah aturan khusus (override per Role / Divisi)
  const [ovrCategory, setOvrCategory] = useState(categories[0] || 'EHS');
  const [ovrRole, setOvrRole] = useState('ALL');
  const [ovrDivision, setOvrDivision] = useState('ALL');
  const [ovrModuleCode, setOvrModuleCode] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([fetchAllSopModules().catch(() => []), SopMappingService.fetchFromSupabase()])
      .then(([mods, remoteCfg]) => {
        if (!active) return;
        setModules(mods);
        setConfig(remoteCfg);
        if (mods.length > 0) setOvrModuleCode(mods[0].code);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const handleDefaultChange = (cat: string, val: string) => {
    const key = cat.toUpperCase();
    setConfig((prev) => {
      const nextDefaults = { ...prev.categoryDefaults };
      if (!val) {
        delete nextDefaults[key];
      } else {
        nextDefaults[key] = val;
      }
      return { ...prev, categoryDefaults: nextDefaults };
    });
  };

  const handleAddOverride = () => {
    setError(null);
    if (ovrRole === 'ALL' && ovrDivision === 'ALL') {
      setError('Pilih minimal Role atau Divisi spesifik untuk aturan khusus (atau ubah di daftar Default di atas).');
      return;
    }
    if (!ovrModuleCode) {
      setError('Pilih modul SOP tujuan terlebih dahulu.');
      return;
    }
    const newRule: SopCategoryOverrideRule = {
      id: `ovr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: ovrCategory,
      role: ovrRole !== 'ALL' ? ovrRole : undefined,
      division: ovrDivision !== 'ALL' ? ovrDivision : undefined,
      moduleCode: ovrModuleCode,
    };
    setConfig((prev) => ({
      ...prev,
      overrides: [newRule, ...prev.overrides],
    }));
  };

  const handleRemoveOverride = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      overrides: prev.overrides.filter((r) => r.id !== id),
    }));
  };

  const handleResetDefaults = () => {
    setConfig({ categoryDefaults: {}, overrides: [] });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await SopMappingService.saveConfig(config, currentUserName);
      onSaved?.('Pengaturan mapping Kategori Matriks → Modul SOP berhasil disimpan ke Supabase.');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan pengaturan mapping SOP.');
    } finally {
      setSaving(false);
    }
  };

  const getModuleLabel = (code: string) => {
    if (code === MANUAL_ONLY_SENTINEL) return 'Jangan Auto-Assign (Manual Saja)';
    const m = modules.find((x) => x.code.toUpperCase() === code.toUpperCase() || x.id === code);
    return m ? `[${m.code}] ${m.title}` : code;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full h-[100dvh] sm:h-auto sm:max-h-[90dvh] sm:max-w-4xl bg-zinc-950 border-0 sm:border border-zinc-800 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-white truncate">
                Pengaturan Mapping Kategori Matriks → Modul SOP
              </h2>
              <p className="text-[11px] text-zinc-400">
                100% dapat dikustomisasi per 15 kategori matriks &amp; pengecualian per Role/Divisi (anti-salah-tunjuk).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar">
          {/* Info Anti-Salah-Tunjuk */}
          <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/25 text-xs text-cyan-100 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-bold">Proteksi Anti-Salah-Tunjuk Aktif:</p>
              <p className="text-[11px] text-cyan-200/90">
                Urutan pencocokan saat kategori audit &lt; 75%: <strong>1) Aturan Khusus (Role/Divisi)</strong> → <strong>2) Default Kategori di bawah</strong> → <strong>3) Tag Kategori di Editor SOP</strong>. Jika belum ada modul yang cocok atau diset <em>Manual Saja</em>, sistem <strong>tidak akan asal menunjuk modul lain</strong> dan hanya memberi notifikasi peringatan ke HR/SPV.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 font-semibold">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-400">Memuat katalog SOP &amp; konfigurasi mapping...</div>
          ) : (
            <>
              {/* Bagian 1: Mapping Default 15 Kategori */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-emerald-400" />
                    <span>1. Mapping Default 15 Kategori Matriks ({categories.length})</span>
                  </h3>
                  <span className="text-[11px] text-zinc-400">{modules.length} modul SOP/PDF tersedia</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {categories.map((cat) => {
                    const key = cat.toUpperCase();
                    const selectedVal = config.categoryDefaults[key] || '';
                    const legacyHint = CATEGORY_SOP_MAP[key];
                    const taggedMod = modules.find(
                      (m) => Array.isArray(m.auditCategories) && m.auditCategories.some((t) => t.toUpperCase() === key)
                    );

                    return (
                      <div
                        key={cat}
                        className="p-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{cat}</span>
                          {selectedVal === MANUAL_ONLY_SENTINEL ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                              Manual Saja
                            </span>
                          ) : selectedVal ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Custom Aktif
                            </span>
                          ) : taggedMod ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                              Tag: {taggedMod.code}
                            </span>
                          ) : legacyHint ? (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/80 text-zinc-400">
                              Auto: {legacyHint}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Belum Diatur
                            </span>
                          )}
                        </div>
                        <select
                          value={selectedVal}
                          onChange={(e) => handleDefaultChange(cat, e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
                        >
                          <option value="">
                            — Otomatis (Tag Editor SOP{legacyHint ? ` / Default ${legacyHint}` : ' · Manual jika kosong'}) —
                          </option>
                          <option value={MANUAL_ONLY_SENTINEL}>⛔ Jangan Auto-Assign (Tugaskan Manual Saja)</option>
                          {modules.map((m) => (
                            <option key={m.id} value={m.code}>
                              [{m.code}] {m.title} {m.presentationFormat === 'document_reader' ? '(PDF)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bagian 2: Aturan Khusus per Role / Divisi (Override) */}
              <div className="space-y-3 pt-4 border-t border-zinc-800">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    2. Aturan Khusus per Role / Divisi (Prioritas Tertinggi)
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Gunakan ini bila kategori yang sama (mis. <strong>WRH</strong>) perlu diarahkan ke modul SOP/PDF berbeda untuk <strong>Operator Forklift</strong> vs <strong>Admin WFG</strong>.
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 items-end">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 block mb-1">Kategori</label>
                    <select
                      value={ovrCategory}
                      onChange={(e) => setOvrCategory(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 block mb-1">Role (Opsional)</label>
                    <select
                      value={ovrRole}
                      onChange={(e) => setOvrRole(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="ALL">Semua Role</option>
                      {roles.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 block mb-1">Divisi (Opsional)</label>
                    <select
                      value={ovrDivision}
                      onChange={(e) => setOvrDivision(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="ALL">Semua Divisi</option>
                      {divisions.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 block mb-1">Modul SOP Tujuan</label>
                    <select
                      value={ovrModuleCode}
                      onChange={(e) => setOvrModuleCode(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value={MANUAL_ONLY_SENTINEL}>⛔ Manual Saja</option>
                      {modules.map((m) => (
                        <option key={m.id} value={m.code}>
                          [{m.code}] {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddOverride}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Aturan</span>
                  </button>
                </div>

                {config.overrides.length === 0 ? (
                  <p className="text-xs text-zinc-500 italic">Belum ada aturan khusus per Role/Divisi.</p>
                ) : (
                  <div className="space-y-1.5">
                    {config.overrides.map((rule) => (
                      <div
                        key={rule.id}
                        className="px-3 py-2 rounded-xl bg-zinc-900/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-bold text-[11px]">
                            {rule.category}
                          </span>
                          {rule.role && (
                            <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[11px]">
                              Role: {rule.role}
                            </span>
                          )}
                          {rule.division && (
                            <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[11px]">
                              Div: {rule.division}
                            </span>
                          )}
                          <span className="text-zinc-500">→</span>
                          <span className="font-semibold text-emerald-300">
                            {getModuleLabel(rule.moduleCode)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveOverride(rule.id)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                          title="Hapus aturan khusus"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-zinc-800 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset ke Default</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold transition"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-lg"
            >
              {saving ? <CheckCircle2 className="w-3.5 h-3.5 animate-pulse" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Menyimpan...' : 'Simpan Mapping ke Cloud'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
