import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  TrendingUp,
} from 'lucide-react';
import { ALL_TABLES, getAvatarById } from '../data/tables';
import {
  AssignmentProgress,
  DailyAssignment,
  DailyStatEntry,
  getTodayDateStr,
} from '../utils/storage';

export interface ChartStudentItem {
  id: string;
  name: string;
  avatarId?: string;
  completedTables: number[];
  tableCorrectCounts: Record<string, number>;
  mistakeCounts?: Record<string, number>;
  assignmentProgress?: AssignmentProgress | null;
  activeDays?: string[];
  dailyStats?: Record<string, DailyStatEntry>;
  totalCorrectAnswers: number;
  earnedStars?: number;
  totalStarsEarned: number;
  gamesPlayed: number;
}

interface TeacherDailyChartsProps {
  students: ChartStudentItem[];
  dailyAssignment: DailyAssignment | null;
  classStarGoal: number;
  onSetStudentStars?: (
    studentId: string,
    opts: { earnedStars?: number; dateStr?: string; dayStars?: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  inflatedCount?: number;
  rebalancingStars?: boolean;
  onRebalanceInflatedStars?: () => void;
}

type DailyMetric = 'correct' | 'assignmentCorrect' | 'stars' | 'activeCount';

interface ResolvedStudentDayStat extends DailyStatEntry {
  activeOnly?: boolean;
  estimated?: boolean;
}

const WEEKDAYS_MN = ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'];

const METRIC_OPTIONS: Array<{
  id: DailyMetric;
  label: string;
  unit: string;
  barClass: string;
  activeBarClass: string;
}> = [
  {
    id: 'correct',
    label: 'Зөв бодлого',
    unit: 'бодлого',
    barClass: 'fill-emerald-400 group-hover:fill-emerald-500',
    activeBarClass: 'fill-emerald-600',
  },
  {
    id: 'assignmentCorrect',
    label: 'Даалгавар',
    unit: 'бодлого',
    barClass: 'fill-indigo-400 group-hover:fill-indigo-500',
    activeBarClass: 'fill-indigo-600',
  },
  {
    id: 'stars',
    label: 'Цуглуулсан од',
    unit: '⭐',
    barClass: 'fill-amber-400 group-hover:fill-amber-500',
    activeBarClass: 'fill-amber-500',
  },
  {
    id: 'activeCount',
    label: 'Идэвхтэй сурагч',
    unit: 'сурагч',
    barClass: 'fill-sky-400 group-hover:fill-sky-500',
    activeBarClass: 'fill-sky-600',
  },
];

function shiftDateStr(baseDate: string, deltaDays: number): string {
  const dt = new Date(`${baseDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return baseDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function getWeekdayMn(dateStr: string): string {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  return WEEKDAYS_MN[dt.getUTCDay()] || '';
}

function getShortMonthDay(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return `${dateStr.slice(5, 7)}/${dateStr.slice(8, 10)}`;
}

function formatSelectedDateTitle(dateStr: string, todayStr: string): string {
  const weekday = getWeekdayMn(dateStr);
  const shortMd = getShortMonthDay(dateStr);
  if (dateStr === todayStr) return `Өнөөдөр · ${shortMd} (${weekday})`;
  if (dateStr === shiftDateStr(todayStr, -1)) {
    return `Өчигдөр · ${shortMd} (${weekday})`;
  }
  return `${dateStr} (${weekday})`;
}

function getStudentStatForDate(
  student: ChartStudentItem,
  dateStr: string,
  todayStr: string,
  dailyAssignment: DailyAssignment | null
): ResolvedStudentDayStat | null {
  const recorded = student.dailyStats?.[dateStr];
  if (recorded) {
    if (
      dateStr === todayStr &&
      student.mistakeCounts !== undefined &&
      Object.values(student.mistakeCounts).every((v) => !v || v <= 0) &&
      recorded.wrong > 0
    ) {
      return { ...recorded, wrong: 0 };
    }
    return recorded;
  }
  const markedActive = (student.activeDays || []).includes(dateStr);
  if (
    dateStr === todayStr &&
    dailyAssignment &&
    student.assignmentProgress?.assignmentUpdatedAt === dailyAssignment.updatedAt &&
    (student.assignmentProgress.correctCount > 0 ||
      student.assignmentProgress.wrongCount > 0)
  ) {
    return {
      correct: student.assignmentProgress.correctCount,
      wrong: student.assignmentProgress.wrongCount,
      stars: 0,
      games: 0,
      assignmentCorrect: student.assignmentProgress.correctCount,
      estimated: true,
    };
  }
  if (markedActive) {
    return {
      correct: 0,
      wrong: 0,
      stars: 0,
      games: 0,
      assignmentCorrect: 0,
      activeOnly: true,
    };
  }
  return null;
}

export const TeacherDailyCharts: React.FC<TeacherDailyChartsProps> = ({
  students,
  dailyAssignment,
  classStarGoal,
  onSetStudentStars,
  inflatedCount = 0,
  rebalancingStars = false,
  onRebalanceInflatedStars,
}) => {
  const todayStr = useMemo(() => getTodayDateStr(), []);
  const minDateStr = useMemo(() => shiftDateStr(todayStr, -29), [todayStr]);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [rangeDays, setRangeDays] = useState<7 | 14>(7);
  const [metric, setMetric] = useState<DailyMetric>('correct');
  const [showInactiveList, setShowInactiveList] = useState(false);
  const [editingStarStudentId, setEditingStarStudentId] = useState<string | null>(
    null
  );
  const [editingStarValue, setEditingStarValue] = useState<string>('');
  const [savingStarEdit, setSavingStarEdit] = useState<boolean>(false);
  const [starEditError, setStarEditError] = useState<string>('');

  const handleSaveDailyStars = async (studentId: string) => {
    if (!onSetStudentStars || savingStarEdit) return;
    const parsed = Number.parseInt(editingStarValue.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5000) {
      setStarEditError('0–5000 хооронд бүхэл тоо бичнэ үү.');
      return;
    }
    setSavingStarEdit(true);
    setStarEditError('');
    const result = await onSetStudentStars(studentId, {
      dateStr: selectedDate,
      dayStars: parsed,
    });
    setSavingStarEdit(false);
    if (result.ok) {
      setEditingStarStudentId(null);
      setEditingStarValue('');
      setStarEditError('');
    } else {
      setStarEditError(result.error || 'Од засахад алдаа гарлаа.');
    }
  };

  const assignmentGoal =
    dailyAssignment && dailyAssignment.tables.length > 0
      ? Math.max(5, dailyAssignment.tables.length * 5)
      : 0;

  const classEvaluation = useMemo(() => {
    const total = students.length;
    if (total === 0) {
      return {
        total: 0,
        mastery: 0,
        practicing: 0,
        notStarted: 0,
        avgTables: 0,
        avgPercent: 0,
        goalPercent: 0,
        tableStats: ALL_TABLES.map((t) => ({ table: t, count: 0, pct: 0 })),
        weakestTable: null as { table: number; pct: number } | null,
      };
    }

    let mastery = 0;
    let practicing = 0;
    let notStarted = 0;
    let completedSum = 0;
    let totalStars = 0;
    const tableCounts = new Map<number, number>();
    for (const t of ALL_TABLES) tableCounts.set(t, 0);

    for (const s of students) {
      const uniqueTables = new Set(s.completedTables || []);
      const count = uniqueTables.size;
      completedSum += count;
      totalStars += s.totalStarsEarned || 0;
      if (count >= 8) mastery += 1;
      else if (count >= 1) practicing += 1;
      else notStarted += 1;

      for (const t of uniqueTables) {
        if (tableCounts.has(t)) {
          tableCounts.set(t, (tableCounts.get(t) || 0) + 1);
        }
      }
    }

    const avgTables = Math.round((completedSum / total) * 10) / 10;
    const avgPercent = Math.round((completedSum / (total * ALL_TABLES.length)) * 100);
    const goalPercent =
      classStarGoal > 0
        ? Math.min(100, Math.round((totalStars / classStarGoal) * 100))
        : 0;

    const tableStats = ALL_TABLES.map((t) => {
      const count = tableCounts.get(t) || 0;
      return { table: t, count, pct: Math.round((count / total) * 100) };
    });

    const weakestCandidate = [...tableStats]
      .filter((item) => item.table >= 2)
      .sort((a, b) => a.pct - b.pct || a.table - b.table)[0];

    return {
      total,
      mastery,
      practicing,
      notStarted,
      avgTables,
      avgPercent,
      goalPercent,
      tableStats,
      weakestTable:
        weakestCandidate && weakestCandidate.pct < 100
          ? { table: weakestCandidate.table, pct: weakestCandidate.pct }
          : null,
    };
  }, [students, classStarGoal]);

  const dateWindow = useMemo(() => {
    const defaultStart = shiftDateStr(todayStr, -(rangeDays - 1));
    let endDate = todayStr;
    if (selectedDate < defaultStart) {
      const shiftedEnd = shiftDateStr(selectedDate, Math.floor(rangeDays / 2));
      endDate = shiftedEnd > todayStr ? todayStr : shiftedEnd;
    }
    const list: string[] = [];
    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      list.push(shiftDateStr(endDate, -i));
    }
    return list;
  }, [todayStr, rangeDays, selectedDate]);

  const dailySeries = useMemo(() => {
    return dateWindow.map((dateStr) => {
      let correct = 0;
      let wrong = 0;
      let stars = 0;
      let games = 0;
      let assignmentCorrect = 0;
      let activeCount = 0;

      for (const s of students) {
        const st = getStudentStatForDate(s, dateStr, todayStr, dailyAssignment);
        if (!st) continue;
        activeCount += 1;
        correct += st.correct;
        wrong += st.wrong;
        stars += st.stars;
        games += st.games;
        assignmentCorrect += st.assignmentCorrect;
      }

      return {
        date: dateStr,
        correct,
        wrong,
        stars,
        games,
        assignmentCorrect,
        activeCount,
      };
    });
  }, [dateWindow, students, todayStr, dailyAssignment]);

  const activeMetricMeta =
    METRIC_OPTIONS.find((m) => m.id === metric) || METRIC_OPTIONS[0];

  const maxDayValue = useMemo(() => {
    const peak = dailySeries.reduce((max, item) => {
      const val =
        metric === 'correct' ? item.correct + item.wrong : item[metric];
      return Math.max(max, val);
    }, 0);
    return Math.max(peak, 1);
  }, [dailySeries, metric]);

  const selectedDayDetails = useMemo(() => {
    const activeRows: Array<{
      student: ChartStudentItem;
      stat: ResolvedStudentDayStat;
      goalMet: boolean;
    }> = [];
    const inactiveStudents: ChartStudentItem[] = [];

    let totalCorrect = 0;
    let totalWrong = 0;
    let totalStars = 0;
    let totalGames = 0;
    let totalAssignmentCorrect = 0;
    let goalMetCount = 0;

    for (const s of students) {
      const st = getStudentStatForDate(
        s,
        selectedDate,
        todayStr,
        dailyAssignment
      );
      if (!st) {
        inactiveStudents.push(s);
        continue;
      }
      totalCorrect += st.correct;
      totalWrong += st.wrong;
      totalStars += st.stars;
      totalGames += st.games;
      totalAssignmentCorrect += st.assignmentCorrect;
      const goalMet = assignmentGoal > 0 && st.assignmentCorrect >= assignmentGoal;
      if (goalMet) goalMetCount += 1;
      activeRows.push({ student: s, stat: st, goalMet });
    }

    activeRows.sort((a, b) => {
      const getScore = (row: (typeof activeRows)[number]) => {
        if (metric === 'assignmentCorrect') return row.stat.assignmentCorrect;
        if (metric === 'stars') return row.stat.stars;
        return row.stat.correct;
      };
      const diff = getScore(b) - getScore(a);
      if (diff !== 0) return diff;
      if (b.stat.correct !== a.stat.correct) {
        return b.stat.correct - a.stat.correct;
      }
      return a.student.name.localeCompare(b.student.name, 'mn');
    });

    inactiveStudents.sort((a, b) => a.name.localeCompare(b.name, 'mn'));

    const maxRowValue = Math.max(
      1,
      ...activeRows.map((row) => {
        if (metric === 'assignmentCorrect') {
          return Math.max(row.stat.assignmentCorrect, assignmentGoal || 1);
        }
        if (metric === 'stars') return row.stat.stars;
        return row.stat.correct + row.stat.wrong;
      })
    );

    const attempts = totalCorrect + totalWrong;
    const accuracyPct =
      attempts > 0 ? Math.round((totalCorrect / attempts) * 100) : null;

    return {
      activeRows,
      inactiveStudents,
      totalCorrect,
      totalWrong,
      totalStars,
      totalGames,
      totalAssignmentCorrect,
      goalMetCount,
      maxRowValue,
      accuracyPct,
    };
  }, [students, selectedDate, todayStr, dailyAssignment, assignmentGoal, metric]);

  if (students.length === 0) return null;

  const masteryWidth = (classEvaluation.mastery / classEvaluation.total) * 100;
  const practicingWidth =
    (classEvaluation.practicing / classEvaluation.total) * 100;
  const notStartedWidth = Math.max(0, 100 - masteryWidth - practicingWidth);

  const masteryPct = Math.round(masteryWidth);
  const practicingPct = Math.round(practicingWidth);
  const notStartedPct = Math.round(notStartedWidth);

  const selectedParticipationPct = Math.round(
    (selectedDayDetails.activeRows.length / students.length) * 100
  );

  return (
    <div className="space-y-4">
      {/* 1. CLASS PROGRESS & EVALUATION OVERVIEW */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 inline-flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Ангийн ахиц ба үнэлгээ</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
              Дундаж эзэмшил: {classEvaluation.avgTables}/10 хүрд ({classEvaluation.avgPercent}%) · Одны зорилго: {classEvaluation.goalPercent}%
            </p>
          </div>
          {classEvaluation.weakestTable && (
            <span className="text-xs font-semibold text-amber-800 tabular-nums">
              Түлхүү давтах хүрд: {classEvaluation.weakestTable.table}× ({classEvaluation.weakestTable.pct}%)
            </span>
          )}
        </div>

        {/* Stacked Mastery Tier Bar */}
        <div className="space-y-2">
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="w-full h-3.5 rounded-full overflow-hidden bg-slate-100 block"
            role="img"
            aria-label={`Ангийн түвшин: Тэргүүлэх ${masteryPct}%, Давтаж байгаа ${practicingPct}%, Эхлээгүй ${notStartedPct}%`}
          >
            {masteryWidth > 0 && (
              <rect
                x={0}
                y={0}
                width={masteryWidth}
                height={4}
                className="fill-emerald-500 transition-all duration-300"
              />
            )}
            {practicingWidth > 0 && (
              <rect
                x={masteryWidth}
                y={0}
                width={practicingWidth}
                height={4}
                className="fill-sky-500 transition-all duration-300"
              />
            )}
            {notStartedWidth > 0 && (
              <rect
                x={masteryWidth + practicingWidth}
                y={0}
                width={notStartedWidth}
                height={4}
                className="fill-slate-300 transition-all duration-300"
              />
            )}
          </svg>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 shrink-0" />
              <span className="font-semibold text-slate-900">Тэргүүлэх (8–10 хүрд):</span>
              <span>
                {classEvaluation.mastery} ({masteryPct}%)
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-500 shrink-0" />
              <span className="font-semibold text-slate-900">Давтаж байгаа (1–7):</span>
              <span>
                {classEvaluation.practicing} ({practicingPct}%)
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-300 shrink-0" />
              <span className="font-semibold text-slate-900">Эхлээгүй (0):</span>
              <span>
                {classEvaluation.notStarted} ({notStartedPct}%)
              </span>
            </span>
          </div>
        </div>

        {/* 1-10 Multiplication Table Mastery Column Chart */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="text-xs font-semibold text-slate-700">
            1–10 хүрдний ангийн эзэмшилт (сурагчийн тоо ба хувь)
          </div>
          <div className="grid grid-cols-10 gap-1.5 sm:gap-2 items-end pt-1">
            {classEvaluation.tableStats.map((item) => {
              const barH = item.pct > 0 ? Math.max(8, item.pct) : 0;
              const fillClass =
                item.pct >= 70
                  ? 'fill-emerald-500'
                  : item.pct >= 35
                  ? 'fill-indigo-500'
                  : item.pct > 0
                  ? 'fill-amber-400'
                  : 'fill-slate-200';
              return (
                <div
                  key={item.table}
                  title={`${item.table}-ийн хүрд: ${item.count}/${classEvaluation.total} сурагч (${item.pct}%)`}
                  className="flex flex-col items-center gap-1 min-w-0"
                >
                  <span className="text-[11px] font-bold text-slate-700 tabular-nums leading-none">
                    {item.count}
                  </span>
                  <svg
                    viewBox="0 0 24 100"
                    preserveAspectRatio="none"
                    className="w-full max-w-[34px] h-20 rounded-t-md bg-slate-100 overflow-hidden block"
                    aria-hidden="true"
                  >
                    {barH > 0 && (
                      <rect
                        x={0}
                        y={100 - barH}
                        width={24}
                        height={barH}
                        rx={3}
                        className={`${fillClass} transition-all duration-300`}
                      />
                    )}
                  </svg>
                  <span className="text-xs font-extrabold text-slate-800 tabular-nums leading-none">
                    {item.table}×
                  </span>
                  <span className="text-[10px] text-slate-500 tabular-nums leading-none hidden sm:block">
                    {item.pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. DAILY EXERCISE & ASSIGNMENT CHART */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 inline-flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>Өдрийн дасгал, даалгаврын график</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Аль нэг өдрийн багана дээр дарж тухайн өдрийн сурагч тус бүрийн үзүүлэлтийг харна уу
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
              {([7, 14] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setRangeDays(days)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    rangeDays === days
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {days} хоног
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                min={minDateStr}
                max={todayStr}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Огноо сонгох"
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Metric Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
          {METRIC_OPTIONS.map((opt) => {
            const active = opt.id === metric;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                aria-pressed={active}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          {metric === 'correct' && (
            <span className="ml-auto text-[11px] text-slate-500 inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-emerald-500" />
                Зөв
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-rose-400" />
                Алдаа
              </span>
            </span>
          )}
        </div>

        {/* Interactive Daily Bar Chart */}
        <div className="relative pt-2">
          <div className="pointer-events-none absolute inset-x-0 top-7 bottom-10 flex flex-col justify-between">
            <div className="border-t border-dashed border-slate-200" />
            <div className="border-t border-dashed border-slate-100" />
            <div className="border-t border-slate-200" />
          </div>

          <div
            className={`relative grid gap-1 sm:gap-2 items-end ${
              rangeDays === 14 ? 'grid-cols-7 sm:grid-cols-14' : 'grid-cols-7'
            }`}
          >
            {dailySeries.map((day) => {
              const isSelected = day.date === selectedDate;
              const isToday = day.date === todayStr;
              const primaryValue = day[metric];
              const wrongValue = metric === 'correct' ? day.wrong : 0;
              const primaryH =
                primaryValue > 0
                  ? Math.max(8, (primaryValue / maxDayValue) * 100)
                  : 0;
              const wrongH =
                wrongValue > 0
                  ? Math.min(
                      100 - primaryH,
                      Math.max(5, (wrongValue / maxDayValue) * 100)
                    )
                  : 0;

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  aria-pressed={isSelected}
                  aria-label={`${formatSelectedDateTitle(day.date, todayStr)}: ${primaryValue} ${activeMetricMeta.unit}${wrongValue > 0 ? `, ${wrongValue} алдаа` : ''}`}
                  className={`group flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-indigo-50 ring-2 ring-indigo-500/70'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-[11px] font-extrabold tabular-nums leading-none ${
                      isSelected
                        ? 'text-indigo-900'
                        : primaryValue > 0
                        ? 'text-slate-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {primaryValue}
                  </span>

                  <svg
                    viewBox="0 0 28 100"
                    preserveAspectRatio="none"
                    className="w-full max-w-[38px] h-28 block overflow-visible"
                    aria-hidden="true"
                  >
                    {primaryH === 0 && wrongH === 0 ? (
                      <rect
                        x={4}
                        y={96}
                        width={20}
                        height={4}
                        rx={2}
                        className="fill-slate-200"
                      />
                    ) : (
                      <>
                        {wrongH > 0 && (
                          <rect
                            x={2}
                            y={100 - primaryH - wrongH}
                            width={24}
                            height={wrongH + (primaryH > 0 ? 2 : 0)}
                            rx={3}
                            className="fill-rose-400 transition-all duration-300"
                          />
                        )}
                        {primaryH > 0 && (
                          <rect
                            x={2}
                            y={100 - primaryH}
                            width={24}
                            height={primaryH}
                            rx={3}
                            className={`${
                              isSelected
                                ? activeMetricMeta.activeBarClass
                                : activeMetricMeta.barClass
                            } transition-all duration-300`}
                          />
                        )}
                      </>
                    )}
                  </svg>

                  <span
                    className={`text-[11px] leading-none font-bold ${
                      isToday
                        ? 'text-indigo-700'
                        : isSelected
                        ? 'text-slate-900'
                        : 'text-slate-600'
                    }`}
                  >
                    {isToday ? 'Өнөө' : getWeekdayMn(day.date)}
                  </span>
                  <span className="text-[10px] text-slate-500 tabular-nums leading-none">
                    {getShortMonthDay(day.date)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Summary & Per-Student Breakdown */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display text-sm font-extrabold text-slate-900">
              {formatSelectedDateTitle(selectedDate, todayStr)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {inflatedCount > 0 && onRebalanceInflatedStars && (
                <button
                  type="button"
                  disabled={rebalancingStars}
                  onClick={onRebalanceInflatedStars}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 border-b-2 border-amber-600 hover:bg-amber-300 text-slate-950 font-display font-extrabold text-[11px] sm:text-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {rebalancingStars
                    ? 'Засаж байна...'
                    : `Даалгаварт нь тааруулж одыг засах (${inflatedCount})`}
                </button>
              )}
              {selectedDate !== todayStr && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayStr)}
                  className="text-xs font-bold text-indigo-700 hover:text-indigo-900 underline underline-offset-2 cursor-pointer"
                >
                  Өнөөдөр рүү буцах
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Идэвхтэй сурагч
              </div>
              <div className="font-display text-lg font-black text-slate-900">
                {selectedDayDetails.activeRows.length}/{students.length}
              </div>
              <div className="text-[11px] text-slate-500">
                Оролцоо {selectedParticipationPct}%
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Зөв бодлого
              </div>
              <div className="font-display text-lg font-black text-emerald-700">
                {selectedDayDetails.totalCorrect}
              </div>
              <div className="text-[11px] text-slate-500">
                {selectedDayDetails.accuracyPct !== null
                  ? `Нарийвчлал ${selectedDayDetails.accuracyPct}%${
                      selectedDayDetails.totalWrong > 0
                        ? ` · ${selectedDayDetails.totalWrong} алдаа`
                        : ''
                    }`
                  : 'Бүртгэл хүлээгдэж байна'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Даалгаврын бодлого
              </div>
              <div className="font-display text-lg font-black text-indigo-700">
                {selectedDayDetails.totalAssignmentCorrect}
              </div>
              <div className="text-[11px] text-slate-500">
                {assignmentGoal > 0
                  ? `${selectedDayDetails.goalMetCount} сурагч зорилгодоо хүрсэн`
                  : 'Өдрийн даалгавар оноогоогүй'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Цуглуулсан од
              </div>
              <div className="font-display text-lg font-black text-amber-600">
                {selectedDayDetails.totalStars} ⭐
              </div>
              <div className="text-[11px] text-slate-500">
                {selectedDayDetails.totalGames} тоглоом / шалгалт
              </div>
            </div>
          </div>

          {/* Per-student Horizontal Bar List */}
          {selectedDayDetails.activeRows.length === 0 ? (
            <div className="text-center py-4 text-xs text-slate-500">
              Энэ өдөр бүртгэгдсэн дасгал, даалгавар одоогоор алга байна.
            </div>
          ) : (
            <div className="space-y-2">
              {selectedDayDetails.activeRows.map(({ student, stat, goalMet }) => {
                const avatar = getAvatarById(student.avatarId || 'owl').emoji;
                const primaryVal =
                  metric === 'assignmentCorrect'
                    ? stat.assignmentCorrect
                    : metric === 'stars'
                    ? stat.stars
                    : stat.correct;
                const primaryPct =
                  primaryVal > 0
                    ? Math.min(
                        100,
                        Math.max(4, (primaryVal / selectedDayDetails.maxRowValue) * 100)
                      )
                    : 0;
                const wrongPct =
                  metric === 'correct' && stat.wrong > 0
                    ? Math.min(
                        100 - primaryPct,
                        Math.max(3, (stat.wrong / selectedDayDetails.maxRowValue) * 100)
                      )
                    : 0;
                const barFill =
                  metric === 'assignmentCorrect'
                    ? 'fill-indigo-500'
                    : metric === 'stars'
                    ? 'fill-amber-400'
                    : 'fill-emerald-500';

                return (
                  <div
                    key={student.id}
                    className="grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] items-center gap-1.5 sm:gap-3 bg-white border border-slate-200/80 rounded-xl px-3 py-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm shrink-0" aria-hidden="true">
                        {avatar}
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {student.name}
                      </span>
                    </div>

                    {stat.activeOnly ? (
                      <div className="text-[11px] text-slate-500">
                        Идэвхтэй нэвтэрсэн (нарийвчилсан тоолол шинэчлэлтээс өмнөх)
                      </div>
                    ) : (
                      <svg
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden block"
                        aria-hidden="true"
                      >
                        {primaryPct > 0 && (
                          <rect
                            x={0}
                            y={0}
                            width={primaryPct}
                            height={6}
                            className={`${barFill} transition-all duration-300`}
                          />
                        )}
                        {wrongPct > 0 && (
                          <rect
                            x={primaryPct}
                            y={0}
                            width={wrongPct}
                            height={6}
                            className="fill-rose-400 transition-all duration-300"
                          />
                        )}
                      </svg>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] font-semibold text-slate-700 tabular-nums">
                      {editingStarStudentId === student.id ? (
                        <div className="flex flex-col items-end gap-1">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              value={editingStarValue}
                              onChange={(e) => setEditingStarValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveDailyStars(student.id);
                                } else if (e.key === 'Escape') {
                                  setEditingStarStudentId(null);
                                  setStarEditError('');
                                }
                              }}
                              aria-label={`${student.name} өдрийн од засах`}
                              className="w-16 px-2 py-1 rounded-lg border border-amber-400 bg-white text-xs font-extrabold text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none"
                              autoFocus
                            />
                            <span className="text-xs">⭐</span>
                            <button
                              type="button"
                              disabled={savingStarEdit}
                              onClick={() => void handleSaveDailyStars(student.id)}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              {savingStarEdit ? '...' : 'Хадгалах'}
                            </button>
                            <button
                              type="button"
                              disabled={savingStarEdit}
                              onClick={() => {
                                setEditingStarStudentId(null);
                                setStarEditError('');
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              Болих
                            </button>
                          </div>
                          {starEditError && (
                            <span className="text-[11px] font-semibold text-rose-600">
                              {starEditError}
                            </span>
                          )}
                        </div>
                      ) : (
                        <>
                          <span className="whitespace-nowrap">
                            {stat.activeOnly ? (
                              <span className="text-sky-700">Идэвхтэй</span>
                            ) : metric === 'assignmentCorrect' ? (
                              <span>
                                {stat.assignmentCorrect}
                                {assignmentGoal > 0 ? `/${assignmentGoal}` : ''} бодлого
                                {goalMet ? ' · Бүрэн ✓' : ''}
                              </span>
                            ) : metric === 'stars' ? (
                              <span>
                                +{stat.stars} ⭐ · {stat.correct} зөв
                              </span>
                            ) : (
                              <span>
                                {stat.correct} зөв
                                {stat.wrong > 0 ? (
                                  <span className="text-rose-600">
                                    {' '}· {stat.wrong} алдаа
                                  </span>
                                ) : stat.correct > 0 ? (
                                  <span className="text-emerald-700">
                                    {' '}· ✓ Алдаагүй
                                  </span>
                                ) : null}
                                {stat.stars > 0 ? ` · +${stat.stars} ⭐` : ''}
                              </span>
                            )}
                          </span>
                          {onSetStudentStars && stat.stars > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStarStudentId(student.id);
                                setEditingStarValue(String(stat.stars));
                                setStarEditError('');
                              }}
                              className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
                            >
                              Од засах
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quiet toggle for students with no activity on selectedDate */}
          {selectedDayDetails.inactiveStudents.length > 0 && (
            <div className="pt-1 border-t border-slate-200/80">
              <button
                type="button"
                onClick={() => setShowInactiveList((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {showInactiveList ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>
                  Энэ өдөр хараахан дасгал хийгээгүй ({selectedDayDetails.inactiveStudents.length} сурагч)
                </span>
              </button>
              {showInactiveList && (
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  {selectedDayDetails.inactiveStudents
                    .map((s) => s.name)
                    .join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
