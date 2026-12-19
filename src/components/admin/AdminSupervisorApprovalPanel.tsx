import React from 'react';
import { UserCheck, UserPlus, ShieldAlert, ShieldCheck, Building2, Users } from 'lucide-react';
import { WorkerProfile } from '../../types/assessment';
import { supabase } from '../../lib/supabaseClient';
import { RoleEntity } from '../../domain/RoleEntity';

interface AdminSupervisorApprovalPanelProps {
  pendingSupervisors: WorkerProfile[];
  workers: WorkerProfile[];
  onApproveWorker?: (workerId: string) => void;
  onRejectWorker?: (workerId: string) => void;
  showToast: (msg: string) => void;
}

export const AdminSupervisorApprovalPanel: React.FC<AdminSupervisorApprovalPanelProps> = ({
  pendingSupervisors,
  workers,
  onApproveWorker,
  onRejectWorker,
  showToast,
}) => {
  const handleSimulation = async () => {
    if (!import.meta.env.DEV) return;
    const candidate =
      workers.find((w) => !RoleEntity.isOperationalWorker(w.role) && w.role !== 'System Administrator' && w.status !== 'pending_approval') ||
      workers.find((w) => w.role !== 'System Administrator' && w.status !== 'pending_approval');
    if (candidate) {
      await supabase.from('workers').update({ status: 'pending_approval' }).eq('id', candidate.id);
      showToast(`Simulasi permohonan dibuat untuk ${candidate.name} (${candidate.role})!`);
      setTimeout(() => window.location.reload(), 1000);
    } else {
      showToast('Semua worker sudah memiliki permohonan aktif.');
    }
  };

  const renderRoleBadge = (roleName: string) => {
    const sysRole = RoleEntity.resolveSystemRole(roleName);
    switch (sysRole) {
      case 'hse':
        return (
          <span className="bg-rose-500/15 text-rose-400 border border-rose-500/30 text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
            <ShieldAlert className="w-3 h-3" />
            <span>HSE / K3</span>
          </span>
        );
      case 'ga':
        return (
          <span className="bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
            <Building2 className="w-3 h-3" />
            <span>GA / Fasilitas</span>
          </span>
        );
      case 'hr':
        return (
          <span className="bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
            <Users className="w-3 h-3" />
            <span>HR / Training</span>
          </span>
        );
      case 'supervisor':
      default:
        return (
          <span className="bg-purple-500/15 text-purple-300 border border-purple-500/30 text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" />
            <span>Supervisor</span>
          </span>
        );
    }
  };

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-white text-xs flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-purple-400" />
            Antrean Permohonan Pengawas & Spesialis ({pendingSupervisors.length})
          </h3>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Disetujui untuk memberikan hak akses konsol Pengawas & Spesialis (Supervisor, HSE / K3, General Affairs, atau HR Training)
          </p>
        </div>

        {import.meta.env.DEV && (
          <button
            type="button"
            onClick={handleSimulation}
            className="px-3 py-1.5 bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>+ Uji Simulasi Permohonan</span>
          </button>
        )}
      </div>

      {pendingSupervisors.length === 0 ? (
        <div className="text-center py-10 text-zinc-400 text-xs border border-zinc-800 rounded-xl bg-zinc-950/40 space-y-2">
          <UserCheck className="w-8 h-8 text-zinc-600 mx-auto" />
          <div className="font-bold text-white">Tidak Ada Permohonan Antrean (0 Pending)</div>
          <p className="text-[11px] text-zinc-500 max-w-sm mx-auto leading-relaxed">
            Permohonan akan muncul saat staf mendaftar mandiri melalui form <strong>"Daftar Akun Baru"</strong> dengan memilih peran Pengawas & Spesialis (Supervisor, HSE, GA, HR).
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {pendingSupervisors.map((w) => (
            <div
              key={w.id}
              className="p-4 rounded-xl bg-zinc-800/50 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <img loading="lazy" decoding="async"
                  src={w.avatar}
                  alt={w.name}
                  className="w-10 h-10 rounded-lg object-cover ring-1 ring-zinc-700 shrink-0"
                />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-white">{w.name}</span>
                    {renderRoleBadge(w.role)}
                    <span className="bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-bold px-2 py-0.5 rounded">
                      Pending Approval
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    {w.email || w.employeeId} · Permohonan Jabatan: <span className="text-white font-bold">{w.role}</span> (Divisi {w.division})
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onRejectWorker?.(w.id);
                    showToast(`Pendaftaran ${w.name} ditolak.`);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-rose-950/60 border border-zinc-700 text-zinc-400 hover:text-rose-300 text-xs font-bold transition"
                >
                  Tolak
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApproveWorker?.(w.id);
                    showToast(`Akses ${w.role} untuk ${w.name} berhasil disetujui!`);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-sm"
                >
                  Setujui (Approve)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
