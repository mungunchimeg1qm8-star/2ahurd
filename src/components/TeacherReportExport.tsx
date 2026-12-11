import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, Printer, X } from 'lucide-react';
import { DailyStatEntry, getTodayDateStr } from '../utils/storage';

export interface ReportStudentItem {
  id: string;
  name: string;
  completedTables: number[];
  mistakeHistory?: Record<string, number>;
  mistakeCounts?: Record<string, number>;
  activeDays?: string[];
  dailyStats?: Record<string, DailyStatEntry>;
  totalCorrectAnswers: number;
  earnedStars?: number;
  teacherStars?: number;
  parentStars?: number;
  totalStarsEarned: number;
}

interface TeacherReportExportProps {
  students: ReportStudentItem[];
  onClose: () => void;
}

type ReportRange = 7 | 30 | 0;

function shiftDate(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function escapeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  // Guard against spreadsheet formula injection when opened in Excel
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getTopMistakesLabel(
  history?: Record<string, number>,
  current?: Record<string, number>
): string {
  const source = history && Object.keys(history).length > 0 ? history : current;
  if (!source) return '—';
  const top = Object.entries(source)
    .filter(([, cnt]) => cnt > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, cnt]) => `${k.replace('x', '×')} (${cnt})`);
  return top.length > 0 ? top.join(', ') : '—';
}

function getTierLabel(completedCount: number): string {
  if (completedCount >= 8) return 'Тэргүүлэх';
  if (completedCount >= 1) return 'Давтаж байгаа';
  return 'Эхлээгүй';
}

export const TeacherReportExport: React.FC<TeacherReportExportProps> = ({
  students,
  onClose,
}) => {
  const todayStr = useMemo(() => getTodayDateStr(), []);
  const [range, setRange] = useState<ReportRange>(7);

  const rangeLabel =
    range === 7
      ? 'Сүүлийн 7 хоног'
      : range === 30
      ? 'Сүүлийн 30 хоног'
      : 'Бүх хугацаа';

  const cutoffDate = useMemo(
    () => (range === 0 ? '' : shiftDate(todayStr, -(range - 1))),
    [todayStr, range]
  );

  const rows = useMemo(() => {
    return [...students]
      .sort((a, b) => a.name.localeCompare(b.name, 'mn'))
      .map((s, index) => {
        const completed = (s.completedTables || []).length;
        const masteryPct = Math.round((completed / 10) * 100);
        let periodCorrect = 0;
        let periodWrong = 0;
        let periodStars = 0;
        let activeDayCount = 0;

        if (range === 0) {
          periodCorrect = s.totalCorrectAnswers || 0;
          periodWrong = Object.values(
            s.mistakeHistory || s.mistakeCounts || {}
          ).reduce((acc, v) => acc + (v > 0 ? v : 0), 0);
          periodStars = s.totalStarsEarned || 0;
          activeDayCount = (s.activeDays || []).length;
        } else {
          const stats = s.dailyStats || {};
          const activeSet = new Set<string>();
          for (const [day, entry] of Object.entries(stats)) {
            if (day >= cutoffDate && day <= todayStr) {
              periodCorrect += entry.correct || 0;
              periodWrong += entry.wrong || 0;
              periodStars += entry.stars || 0;
              activeSet.add(day);
            }
          }
          for (const day of s.activeDays || []) {
            if (day >= cutoffDate && day <= todayStr) activeSet.add(day);
          }
          activeDayCount = activeSet.size;
        }

        const attempts = periodCorrect + periodWrong;
        const accuracyPct =
          attempts > 0 ? Math.round((periodCorrect / attempts) * 100) : null;

        return {
          index: index + 1,
          id: s.id,
          name: s.name,
          completed,
          masteryPct,
          totalStars: s.totalStarsEarned || 0,
          earnedStars: s.earnedStars || 0,
          teacherStars: s.teacherStars || 0,
          parentStars: s.parentStars || 0,
          periodCorrect,
          periodWrong,
          periodStars,
          accuracyPct,
          activeDayCount,
          topMistakes: getTopMistakesLabel(s.mistakeHistory, s.mistakeCounts),
          tier: getTierLabel(completed),
        };
      });
  }, [students, range, cutoffDate, todayStr]);

  const totals = useMemo(() => {
    const count = rows.length || 1;
    const avgTables =
      Math.round((rows.reduce((s, r) => s + r.completed, 0) / count) * 10) / 10;
    const totalStars = rows.reduce((s, r) => s + r.totalStars, 0);
    const totalCorrect = rows.reduce((s, r) => s + r.periodCorrect, 0);
    const activeStudents = rows.filter((r) => r.activeDayCount > 0).length;
    return { avgTables, totalStars, totalCorrect, activeStudents };
  }, [rows]);

  const handleDownloadCsv = () => {
    const headers = [
      '№',
      'Сурагчийн нэр',
      'Эзэмшсэн хүрд (/10)',
      'Эзэмшил (%)',
      'Үнэлгээний түвшин',
      'Нийт од',
      'Өөрөө авсан од',
      'Багшийн од',
      'Эцэг эхийн од',
      `${rangeLabel} - Зөв бодлого`,
      `${rangeLabel} - Алдаа`,
      'Нарийвчлал (%)',
      'Идэвхтэй өдөр',
      'Түгээмэл алддаг хүрд',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.index,
          r.name,
          r.completed,
          r.masteryPct,
          r.tier,
          r.totalStars,
          r.earnedStars,
          r.teacherStars,
          r.parentStars,
          r.periodCorrect,
          r.periodWrong,
          r.accuracyPct !== null ? r.accuracyPct : '',
          r.activeDayCount,
          r.topMistakes,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    // UTF-8 BOM ensures Excel opens Mongolian Cyrillic cleanly
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = range === 0 ? 'all' : `${range}d`;
    link.download = `2a-angiin-tailan-${suffix}-${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Ангийн хураангуй тайлан"
    >
      <div className="bg-white rounded-3xl max-w-5xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h3 className="font-display text-base sm:text-lg font-extrabold text-slate-900 inline-flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Эцэг эхийн хурлын нэгдсэн тайлан</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Excel (.csv) файлаар татах эсвэл нэг хуудсанд хэвлэх
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5">
              {([7, 30, 0] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    range === r
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r === 7 ? '7 хоног' : r === 30 ? '30 хоног' : 'Бүх хугацаа'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Хаах"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Table Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <div className="print-target space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-black text-slate-900">
                  2а ангийн үржүүлэх хүрдний ахицын тайлан
                </h2>
                <p className="text-xs text-slate-600 tabular-nums">
                  Хамрах хугацаа: {rangeLabel} · Тайлан гаргасан огноо: {todayStr}
                </p>
              </div>
              <div className="text-xs font-bold text-slate-700 tabular-nums">
                Нийт {rows.length} сурагч · Дундаж {totals.avgTables}/10 хүрд · Идэвхтэй {totals.activeStudents} · {totals.totalCorrect} зөв бодлого · {totals.totalStars} ⭐
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-y border-slate-300">
                    <th className="py-2 px-2 font-extrabold">№</th>
                    <th className="py-2 px-2.5 font-extrabold">Сурагч</th>
                    <th className="py-2 px-2 font-extrabold text-center">Хүрд</th>
                    <th className="py-2 px-2 font-extrabold">Түвшин</th>
                    <th className="py-2 px-2 font-extrabold text-right">Нийт од</th>
                    <th className="py-2 px-2 font-extrabold text-right">Зөв</th>
                    <th className="py-2 px-2 font-extrabold text-right">Алдаа</th>
                    <th className="py-2 px-2 font-extrabold text-right">Хувь</th>
                    <th className="py-2 px-2 font-extrabold text-center">Өдөр</th>
                    <th className="py-2 px-2.5 font-extrabold">Түлхүү давтах</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2 px-2 text-slate-500">{r.index}</td>
                      <td className="py-2 px-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {r.name}
                      </td>
                      <td className="py-2 px-2 text-center font-semibold">
                        {r.completed}/10
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-slate-700">
                        {r.tier}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-amber-700">
                        {r.totalStars} ⭐
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-emerald-700">
                        {r.periodCorrect}
                      </td>
                      <td className="py-2 px-2 text-right text-rose-600">
                        {r.periodWrong}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-700">
                        {r.accuracyPct !== null ? `${r.accuracyPct}%` : '—'}
                      </td>
                      <td className="py-2 px-2 text-center text-slate-700">
                        {r.activeDayCount}
                      </td>
                      <td className="py-2 px-2.5 text-slate-600">
                        {r.topMistakes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="no-print px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-sm cursor-pointer"
          >
            Хаах
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 font-display font-bold text-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Хэвлэх</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 font-display font-extrabold text-sm cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Excel (.csv) татах</span>
          </button>
        </div>
      </div>
    </div>
  );
};
