export type ShiftType = 'Pagi' | 'Siang' | 'Malam';
export type HandoverCategory =
  | 'MHE & Peralatan'
  | 'Operasional & Target'
  | 'Kebersihan & 5R'
  | 'Kebersihan & 5S'
  | 'Administrasi & Dokumen'
  | 'Infrastruktur Gudang'
  | 'K3 & Insiden'
  | 'Lainnya';
export type ConditionStatus = 'Aman' | 'Perlu Perhatian' | 'Urgent';
export type HandoverStatus = 'Tertunda' | 'Proses' | 'Selesai';
export type HandoverTargetScope = 'division' | 'specific' | 'general';

export interface ShiftHandoverRead {
  id?: string;
  handover_id: string;
  worker_id: string;
  read_at: string;
  worker_name?: string;
  worker_role?: string;
  worker_division?: string;
  worker_avatar?: string;
}

export interface ShiftHandoverEntity {
  id: string;
  shift_date: string;
  shift_type: ShiftType;
  author_id: string;
  next_supervisor_id: string | null;
  target_scope?: HandoverTargetScope;
  target_division?: string | null;
  target_worker_ids?: string[] | null;
  handover_category: HandoverCategory;
  condition_status: ConditionStatus;
  status: HandoverStatus;
  notes: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  created_at: string;

  // Joined fields
  author_name?: string;
  author_avatar?: string;
  acknowledged_by_name?: string;
  reads?: ShiftHandoverRead[];
}

export interface HandoverInput {
  shiftType: ShiftType;
  targetScope?: HandoverTargetScope;
  targetDivision?: string | null;
  targetWorkerIds?: string[];
  nextSupervisorId: string | null;
  handoverCategory: HandoverCategory;
  conditionStatus: ConditionStatus;
  notes: string;
}
