import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface EffectivenessPdfRow {
  workerName: string;
  employeeId: string;
  division: string;
  moduleCode: string;
  moduleTitle: string;
  methodLabel: string; // 'Online LMS' | 'Kelas Tatap Muka' | 'OJT Lapangan' | ...
  preTestScore: number | null;
  postTestScore: number | null;
  learningGain: number | null;
  attempts: number;
  dateLabel: string;
}

export interface EffectivenessDivisionSummary {
  division: string;
  count: number;
  avgPre: number | null;
  avgPost: number | null;
  avgGain: number | null;
}

export function exportTrainingEffectivenessPdf(params: {
  periodLabel: string;
  divisionFilterLabel: string;
  generatedBy: string;
  kpis: {
    totalRecords: number;
    avgPre: number | null;
    avgPost: number | null;
    avgGain: number | null;
    firstAttemptPassRate: number | null;
  };
  divisionSummaries: EffectivenessDivisionSummary[];
  rows: EffectivenessPdfRow[];
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Header Corporate Kop
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PT. DAYA ANUGRAH MULYA — LAPORAN EFEKTIVITAS PELATIHAN (PRE-TEST vs POST-TEST)', 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Standar Acuan: ISO 9001:2015 Kl. 7.2 & ISO 45001:2018 Kl. 7.2  |  Periode: ${params.periodLabel}  |  Divisi: ${params.divisionFilterLabel}`,
    14,
    17
  );
  doc.text(
    `Dicetak oleh: ${params.generatedBy}  |  Tanggal Cetak: ${new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })}`,
    14,
    22
  );

  // 4 KPI Summary Boxes
  const kpiCards = [
    { label: 'TOTAL EVALUASI', value: `${params.kpis.totalRecords} Sesi`, color: [15, 23, 42] as [number, number, number] },
    {
      label: 'RATA-RATA PRE-TEST',
      value: params.kpis.avgPre !== null ? `${params.kpis.avgPre}%` : '—',
      color: [2, 132, 199] as [number, number, number],
    },
    {
      label: 'RATA-RATA POST-TEST',
      value: params.kpis.avgPost !== null ? `${params.kpis.avgPost}%` : '—',
      color: [5, 150, 105] as [number, number, number],
    },
    {
      label: 'LEARNING GAIN & LULUS 1x',
      value: `${params.kpis.avgGain !== null ? `${params.kpis.avgGain >= 0 ? '+' : ''}${params.kpis.avgGain}%` : '—'}  (${
        params.kpis.firstAttemptPassRate !== null ? `${params.kpis.firstAttemptPassRate}%` : '—'
      })`,
      color: [217, 119, 6] as [number, number, number],
    },
  ];

  const boxW = (pageW - 28 - 9) / 4;
  kpiCards.forEach((c, idx) => {
    const x = 14 + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 31, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 3.5, 36.5);
    doc.setFontSize(12);
    doc.setTextColor(c.color[0], c.color[1], c.color[2]);
    doc.text(c.value, x + 3.5, 44);
  });

  let cursorY = 53;

  // Ringkasan per Divisi
  if (params.divisionSummaries.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('A. Ringkasan Efektivitas Pelatihan per Divisi', 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 2,
      margin: { left: 14, right: 14 },
      head: [['Divisi', 'Jumlah Sesi', 'Rata-rata Pre-Test', 'Rata-rata Post-Test', 'Rata-rata Learning Gain']],
      body: params.divisionSummaries.map((d) => [
        d.division,
        String(d.count),
        d.avgPre !== null ? `${d.avgPre}%` : '—',
        d.avgPost !== null ? `${d.avgPost}%` : '—',
        d.avgGain !== null ? `${d.avgGain >= 0 ? '+' : ''}${d.avgGain}%` : '—',
      ]),
      styles: { fontSize: 8, cellPadding: 2.2 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 20) + 7;
  }

  // Detail Peserta
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('B. Rincian Evaluasi Pre-Test vs Post-Test Peserta (Online LMS & Offline/OJT)', 14, cursorY);

  autoTable(doc, {
    startY: cursorY + 2,
    margin: { left: 14, right: 14 },
    head: [['No', 'Nama Pekerja', 'NIP', 'Divisi', 'Modul / Sesi', 'Metode', 'Pre', 'Post', 'Gain', 'Coba', 'Tanggal']],
    body: params.rows.map((r, i) => [
      String(i + 1),
      r.workerName,
      r.employeeId || '-',
      r.division,
      `${r.moduleCode} · ${r.moduleTitle}`.slice(0, 48),
      r.methodLabel,
      r.preTestScore !== null ? `${r.preTestScore}%` : '—',
      r.postTestScore !== null ? `${r.postTestScore}%` : '—',
      r.learningGain !== null ? `${r.learningGain >= 0 ? '+' : ''}${r.learningGain}%` : '—',
      `${r.attempts}x`,
      r.dateLabel,
    ]),
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
      9: { halign: 'center' },
    },
  });

  // Blok Tanda Tangan
  let sigY = ((doc as any).lastAutoTable?.finalY || 150) + 12;
  if (sigY > doc.internal.pageSize.getHeight() - 32) {
    doc.addPage();
    sigY = 24;
  }
  const signers = ['Disiapkan oleh (Trainer / HR)', 'Diperiksa oleh (Supervisor / HSE)', 'Disetujui oleh (Manager Operasional)'];
  const colW = (pageW - 28) / 3;
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  signers.forEach((title, idx) => {
    const cx = 14 + idx * colW + colW / 2;
    doc.setFont('helvetica', 'bold');
    doc.text(title, cx, sigY, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text('( ........................................... )', cx, sigY + 18, { align: 'center' });
  });

  doc.save(`Laporan_Efektivitas_Training_PrePost_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportTrainingMatrixPdf(params: {
  divisionLabel: string;
  generatedBy: string;
  moduleHeaders: Array<{ code: string; title: string }>;
  rows: Array<{
    workerName: string;
    employeeId: string;
    division: string;
    role: string;
    cells: string[]; // '✓ 90%' | 'Proses' | 'Overdue' | 'Coaching' | '—'
    compliancePct: number;
  }>;
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('PT. DAYA ANUGRAH MULYA — MATRIKS KEPATUHAN PELATIHAN (TRAINING MATRIX)', 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `ISO 9001 & ISO 45001 Kl. 7.2  |  Divisi: ${params.divisionLabel}  |  Dicetak: ${new Date().toLocaleDateString('id-ID')} oleh ${params.generatedBy}`,
    14,
    18
  );

  const visibleModules = params.moduleHeaders.slice(0, 10);
  autoTable(doc, {
    startY: 29,
    margin: { left: 10, right: 10 },
    head: [
      ['Pekerja', 'Divisi / Role', ...visibleModules.map((m) => m.code), 'Kepatuhan'],
    ],
    body: params.rows.map((r) => [
      `${r.workerName} (${r.employeeId})`,
      `${r.division} · ${r.role}`,
      ...r.cells.slice(0, 10),
      `${r.compliancePct}%`,
    ]),
    styles: { fontSize: 7, cellPadding: 1.8, halign: 'center' },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'left', cellWidth: 42 },
      1: { halign: 'left', cellWidth: 36 },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`Matriks_Pelatihan_SOP_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportWorkerTrainingCertificatePdf(params: {
  workerName: string;
  employeeId: string;
  division: string;
  role: string;
  moduleCode: string;
  moduleTitle: string;
  completedAt: string;
  preTestScore?: number | null;
  postTestScore?: number | null;
  learningGain?: number | null;
  methodLabel?: string;
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  // Bingkai formal sertifikat
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, w, h, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.8);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.7);
  doc.rect(14, 14, w - 28, h - 28);

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(5, 150, 105);
  doc.text('PT. DAYA ANUGRAH MULYA · GAPPY ASSESSMENT LMS', w / 2, 32, { align: 'center' });

  doc.setFontSize(24);
  doc.setTextColor(15, 23, 42);
  doc.text('BUKTI KELULUSAN PELATIHAN SOP & K3', w / 2, 46, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Diberikan kepada personel operasional di bawah ini atas penyelesaian pelatihan:', w / 2, 58, { align: 'center' });

  // Nama Pekerja
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text(params.workerName.toUpperCase(), w / 2, 74, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(51, 65, 85);
  doc.text(`NIP: ${params.employeeId}  ·  Jabatan: ${params.role}  ·  Divisi: ${params.division}`, w / 2, 83, {
    align: 'center',
  });

  // Kotak Modul & Nilai
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(36, 94, w - 72, 48, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 150, 105);
  doc.text(`${params.moduleCode}  ·  ${params.methodLabel || 'Online LMS'}`, w / 2, 105, { align: 'center' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(params.moduleTitle, w / 2, 115, { align: 'center', maxWidth: w - 84 });

  const scoreParts: string[] = [];
  if (params.preTestScore !== undefined && params.preTestScore !== null) scoreParts.push(`Pre-Test: ${params.preTestScore}%`);
  if (params.postTestScore !== undefined && params.postTestScore !== null) scoreParts.push(`Post-Test: ${params.postTestScore}%`);
  if (params.learningGain !== undefined && params.learningGain !== null) {
    scoreParts.push(`Learning Gain: ${params.learningGain >= 0 ? '+' : ''}${params.learningGain}%`);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(2, 132, 199);
  doc.text(scoreParts.length > 0 ? scoreParts.join('   |   ') : 'Status: LULUS & TERVERIFIKASI', w / 2, 131, {
    align: 'center',
  });

  // Tanggal & Pengesahan
  const dateFmt = new Date(params.completedAt).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Tanggal Kelulusan: ${dateFmt}  ·  Referensi Dokumen: CERT-${params.moduleCode}-${params.employeeId}`, w / 2, 155, {
    align: 'center',
  });

  doc.setFont('helvetica', 'bold');
  doc.text('HR & Training Specialist', w * 0.3, 170, { align: 'center' });
  doc.text('HSE / Operational Supervisor', w * 0.7, 170, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('( Terverifikasi Digital — Gappy Assessment )', w * 0.3, 184, { align: 'center' });
  doc.text('( Terverifikasi Digital — Gappy Assessment )', w * 0.7, 184, { align: 'center' });

  doc.save(`Bukti_Lulus_${params.moduleCode}_${params.employeeId}.pdf`);
}
