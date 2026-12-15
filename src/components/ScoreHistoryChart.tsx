import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { TrendingUp, TrendingDown, Minus, BarChart2, FileCheck, Calendar } from 'lucide-react';
import type { ScoreHistoryEntry, CompetencyAuditSession } from '../types/assessment';

interface ScoreHistoryChartProps {
  history: ScoreHistoryEntry[];
  currentBibScore: number;
  auditSessions?: CompetencyAuditSession[];
  onSelectSession?: (session: CompetencyAuditSession, previousSession?: CompetencyAuditSession | null) => void;
  onOpenFullAuditHistory?: () => void;
}

type RangeKey = '30d' | '6m' | '1y';

function formatShortDateWib(isoStr: string): string {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  });
}

const CustomTooltip = ({ active, payload }: any) => {
  if (!active || !payload?.length) return null;
  const pt = payload[0]?.payload;
  return (
    <div className="bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs shadow-xl space-y-1">
      <div className="text-zinc-400 font-semibold">{pt?.fullDate || pt?.date}</div>
      <div className="text-emerald-400 font-black font-mono">BIB: {Number(payload[0]?.value).toFixed(1)}</div>
      {pt?.session ? (
        <>
          <div className="text-[10px] font-mono text-zinc-300">
            B:{pt.session.bibBehavior.toFixed(0)} · I:{pt.session.bibIntegrity.toFixed(0)} · Bn:{pt.session.bibBenchmark.toFixed(0)}
          </div>
          <div className="text-[10px] text-emerald-300/90 font-semibold pt-0.5 border-t border-zinc-800">
            Klik titik untuk buka Kartu Hasil Penilaian →
          </div>
        </>
      ) : pt?.points !== undefined ? (
        <div className="text-indigo-400 font-semibold">Poin: {Number(pt.points).toLocaleString()}</div>
      ) : null}
    </div>
  );
};

export const ScoreHistoryChart: React.FC<ScoreHistoryChartProps> = ({
  history,
  currentBibScore,
  auditSessions = [],
  onSelectSession,
  onOpenFullAuditHistory,
}) => {
  const [range, setRange] = useState<RangeKey>('6m');

  const cutoffMs = useMemo(() => {
    const days = range === '30d' ? 30 : range === '6m' ? 185 : 370;
    return Date.now() - days * 24 * 60 * 60 * 1000;
  }, [range]);

  // Urutkan sesi audit resmi secara kronologis (terlama -> terbaru) untuk grafik tren
  const chronologicalSessions = useMemo(() => {
    const sorted = [...auditSessions].sort(
      (a, b) => new Date(a.auditedAt).getTime() - new Date(b.auditedAt).getTime()
    );
    const inRange = sorted.filter((s) => new Date(s.auditedAt).getTime() >= cutoffMs);
    return inRange.length > 0 ? inRange : sorted;
  }, [auditSessions, cutoffMs]);

  const usingOfficialSessions = chronologicalSessions.length > 0;

  const chartData = useMemo(() => {
    if (usingOfficialSessions) {
      return chronologicalSessions.map((s, idx) => ({
        date: formatShortDateWib(s.auditedAt),
        fullDate: formatShortDateWib(s.auditedAt),
        bib: s.bibTotalScore,
        session: s,
        prevSession: idx > 0 ? chronologicalSessions[idx - 1] : null,
      }));
    }
    if (history.length === 0) return [];
    const filtered = history.filter((h) => new Date(h.recordedAt).getTime() >= cutoffMs);
    const list = filtered.length > 0 ? filtered : history;
    return list.map((entry) => ({
      date: formatShortDateWib(entry.recordedAt),
      fullDate: formatShortDateWib(entry.recordedAt),
      bib: entry.bibScore,
      points: entry.totalPoints,
      session: null as CompetencyAuditSession | null,
      prevSession: null as CompetencyAuditSession | null,
    }));
  }, [usingOfficialSessions, chronologicalSessions, history, cutoffMs]);

  const trend = useMemo(() => {
    if (chartData.length < 2) return 'neutral';
    const first = chartData[0].bib;
    const last = chartData[chartData.length - 1].bib;
    if (last > first + 0.5) return 'up';
    if (last < first - 0.5) return 'down';
    return 'neutral';
  }, [chartData]);

  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;
  const trendColor =
    trend === 'up' ? 'text-emerald-400' : trend === 'down' ? 'text-rose-400' : 'text-zinc-400';

  const handleChartClick = (state: any) => {
    if (!onSelectSession) return;
    const payload = state?.activePayload?.[0]?.payload;
    if (payload?.session) {
      onSelectSession(payload.session, payload.prevSession);
    }
  };

  if (chartData.length === 0) {
    return (
      <div className="card p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white">Tren &amp; Riwayat Penilaian BIB</h3>
          </div>
          {onOpenFullAuditHistory && (
            <button
              type="button"
              onClick={onOpenFullAuditHistory}
              className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 transition"
            >
              Lihat Riwayat →
            </button>
          )}
        </div>
        <div className="flex items-center justify-center h-24 text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl px-4 text-center">
          Belum ada data historis penilaian. Setelah Pengawas melakukan Audit Matriks, tren &amp; kartu rapor Anda akan muncul di sini.
        </div>
      </div>
    );
  }

  // Ambil hingga 8 sesi terbaru sebagai tombol tanggal cepat di bawah grafik (mudah diklik di HP maupun desktop)
  const recentAuditPills = usingOfficialSessions
    ? [...chronologicalSessions].reverse().slice(0, 8)
    : [];

  return (
    <div className="card p-5 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <BarChart2 className="w-4 h-4 text-indigo-400 shrink-0" />
          <h3 className="text-sm font-bold text-white">Tren &amp; Riwayat Penilaian BIB</h3>
          <span className="text-zinc-500 text-xs font-normal">
            ({chartData.length} {usingOfficialSessions ? 'sesi audit' : 'rekaman'})
          </span>
          <div className={`flex items-center gap-1 text-xs font-bold ${trendColor}`}>
            <TrendIcon className="w-3.5 h-3.5" />
            {trend === 'up' ? 'Meningkat' : trend === 'down' ? 'Menurun' : 'Stabil'}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[10px] font-bold">
            {(
              [
                { k: '30d', l: '30 Hari' },
                { k: '6m', l: '6 Bulan' },
                { k: '1y', l: '1 Tahun' },
              ] as { k: RangeKey; l: string }[]
            ).map((opt) => (
              <button
                key={opt.k}
                type="button"
                onClick={() => setRange(opt.k)}
                className={`px-2 py-0.5 rounded-md transition ${
                  range === opt.k ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt.l}
              </button>
            ))}
          </div>

          {onOpenFullAuditHistory && (
            <button
              type="button"
              onClick={onOpenFullAuditHistory}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-bold text-zinc-200 transition inline-flex items-center gap-1"
            >
              <FileCheck className="w-3 h-3 text-emerald-400" />
              <span>Semua Rapor</span>
            </button>
          )}
        </div>
      </div>

      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
            onClick={handleChartClick}
            style={{ cursor: usingOfficialSessions && onSelectSession ? 'pointer' : 'default' }}
          >
            <defs>
              <linearGradient id="bibGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis
              dataKey="date"
              tick={{ fill: '#71717a', fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              domain={[0, 100]}
              tick={{ fill: '#71717a', fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="bib"
              stroke="#10b981"
              strokeWidth={2}
              fill="url(#bibGradient)"
              dot={
                usingOfficialSessions
                  ? { r: 4, fill: '#10b981', stroke: '#09090b', strokeWidth: 1.5 }
                  : false
              }
              activeDot={{
                r: 6,
                fill: '#34d399',
                stroke: '#ffffff',
                strokeWidth: 2,
                onClick: (_e: any, dotPayload: any) => {
                  const pt = dotPayload?.payload;
                  if (pt?.session && onSelectSession) {
                    onSelectSession(pt.session, pt.prevSession);
                  }
                },
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Tombol Tanggal Audit Cepat (Klik -> Kartu Hasil Penilaian) */}
      {recentAuditPills.length > 0 && onSelectSession && (
        <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Calendar className="w-3 h-3 text-emerald-400" />
            <span>Klik tanggal untuk membuka Kartu Hasil Penilaian:</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recentAuditPills.map((sess) => {
              const idx = chronologicalSessions.findIndex((c) => c.id === sess.id);
              const prev = idx > 0 ? chronologicalSessions[idx - 1] : null;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => onSelectSession(sess, prev)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 hover:border-emerald-500/40 text-[11px] transition inline-flex items-center gap-1.5 group"
                >
                  <span className="text-zinc-300 font-semibold group-hover:text-white">
                    {formatShortDateWib(sess.auditedAt)}
                  </span>
                  <span className="font-mono font-black text-emerald-400">
                    {sess.bibTotalScore.toFixed(1)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-2.5 border-t border-zinc-800">
        <div className="text-xs text-zinc-400">Skor BIB Saat Ini</div>
        <div className="text-sm font-black font-mono text-emerald-400">{currentBibScore.toFixed(1)} / 100</div>
      </div>
    </div>
  );
};
