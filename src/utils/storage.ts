export interface StarGiftItem {
  id: string;
  fromRole: 'teacher' | 'parent';
  stars: number;
  note: string;
  timestamp: string;
}

export interface DailyAssignment {
  tables: number[];
  title: string;
  updatedAt: string;
}

export interface MistakeLogItem {
  id: string;
  fact: string;
  expected: string;
  given: string;
  mode: 'practice' | 'quiz';
  taskKey?: string;
  taskLabel?: string;
  timestamp: string;
}

export interface AssignmentProgress {
  assignmentUpdatedAt: string;
  correctCount: number;
  wrongCount: number;
  tablesSolved: Record<string, number>;
}

export interface LessonRatingItem {
  id: string;
  studentId: string | null;
  studentName: string;
  avatarId: string;
  lessonKey: string;
  lessonLabel: string;
  stars: number;
  comment: string;
  createdAt: string;
}

export interface LessonRatingSummary {
  average: number;
  totalCount: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface DailyStatEntry {
  correct: number;
  wrong: number;
  stars: number;
  games: number;
  assignmentCorrect: number;
}

export interface ClassProgressSummary {
  totalStudents: number;
  activeStudents: number;
  activeToday: number;
  avgCompletedTables: number;
  masteryCount: number;
  practicingCount: number;
  notStartedCount: number;
  todayCorrect: number;
  todayStars: number;
}

export interface StudentProgressSnapshot {
  completedTables: number[];
  verifiedTables: number[];
  tableCorrectCounts: Record<number, number>;
  missionCompletions: Record<string, number>;
  activeDays: string[];
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars: number;
  teacherStars: number;
  parentStars: number;
  freeStarCounter: number;
  gamesPlayed: number;
}

export interface StudentProgress {
  studentId: string | null;
  studentToken: string | null;
  studentName: string;
  studentCode: string;
  studentLogin: string;
  hasStudentPassword: boolean;
  avatarId: string;
  completedTables: number[];
  verifiedTables: number[];
  tableCorrectCounts: Record<number, number>;
  missionCompletions: Record<string, number>;
  mistakeCounts: Record<string, number>;
  mistakeHistory: Record<string, number>;
  taskMistakeCounts: Record<string, number>;
  recentMistakes: MistakeLogItem[];
  assignmentProgress: AssignmentProgress | null;
  activeDays: string[];
  seenGiftIds: string[];
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars: number;
  teacherStars: number;
  parentStars: number;
  totalStarsEarned: number;
  starGifts: StarGiftItem[];
  wishNote: string;
  freeStarCounter: number;
  gamesPlayed: number;
  muted: boolean;
}

const STORAGE_KEY = 'khurd_2a_progress_v1';
const SNAPSHOTS_KEY = 'khurd_2a_student_snapshots_v1';
const LOCAL_RATINGS_KEY = 'khurd_2a_lesson_ratings_v1';

export const DEFAULT_PROGRESS: StudentProgress = {
  studentId: null,
  studentToken: null,
  studentName: '',
  studentCode: '',
  studentLogin: '',
  hasStudentPassword: false,
  avatarId: 'owl',
  completedTables: [],
  verifiedTables: [],
  tableCorrectCounts: {},
  missionCompletions: {},
  mistakeCounts: {},
  mistakeHistory: {},
  taskMistakeCounts: {},
  recentMistakes: [],
  assignmentProgress: null,
  activeDays: [],
  seenGiftIds: [],
  quizHighScore: 0,
  quizBestStreak: 0,
  quizBestStars: 0,
  totalCorrectAnswers: 0,
  earnedStars: 0,
  teacherStars: 0,
  parentStars: 0,
  totalStarsEarned: 0,
  starGifts: [],
  wishNote: '',
  freeStarCounter: 0,
  gamesPlayed: 0,
  muted: false,
};

export function getTodayDateStr(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ulaanbaatar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to local ISO date
  }
  return new Date().toISOString().slice(0, 10);
}

export function calculateDailyStreak(activeDays: string[] = []): number {
  if (!Array.isArray(activeDays) || activeDays.length === 0) return 0;
  const daySet = new Set(activeDays);
  const today = getTodayDateStr();
  const baseDate = new Date(`${today}T12:00:00Z`);
  if (Number.isNaN(baseDate.getTime())) return 0;

  let cursor = new Date(baseDate);
  if (!daySet.has(today)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const yesterday = cursor.toISOString().slice(0, 10);
    if (!daySet.has(yesterday)) {
      return 0;
    }
  }

  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (!daySet.has(key)) break;
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function getRecent7Days(activeDays: string[] = []): Array<{
  date: string;
  label: string;
  active: boolean;
}> {
  const daySet = new Set(activeDays);
  const today = getTodayDateStr();
  const base = new Date(`${today}T12:00:00Z`);
  const weekdayLabels = ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'];
  const result: Array<{ date: string; label: string; active: boolean }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() - offset);
    const iso = d.toISOString().slice(0, 10);
    result.push({
      date: iso,
      label: offset === 0 ? 'Өнөө' : weekdayLabels[d.getUTCDay()],
      active: daySet.has(iso),
    });
  }
  return result;
}

export function loadProgress(): StudentProgress {
  if (typeof window === 'undefined') return DEFAULT_PROGRESS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<StudentProgress>;
    const teacherStars =
      typeof parsed.teacherStars === 'number' ? parsed.teacherStars : 0;
    const parentStars =
      typeof parsed.parentStars === 'number' ? parsed.parentStars : 0;
    const earnedStars =
      typeof parsed.earnedStars === 'number'
        ? parsed.earnedStars
        : Math.max(
            0,
            (typeof parsed.totalStarsEarned === 'number'
              ? parsed.totalStarsEarned
              : 0) -
              teacherStars -
              parentStars
          );
    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      studentId: typeof parsed.studentId === 'string' ? parsed.studentId : null,
      studentToken:
        typeof parsed.studentToken === 'string' ? parsed.studentToken : null,
      studentName: typeof parsed.studentName === 'string' ? parsed.studentName : '',
      studentCode: typeof parsed.studentCode === 'string' ? parsed.studentCode : '',
      studentLogin:
        typeof parsed.studentLogin === 'string' ? parsed.studentLogin : '',
      hasStudentPassword: Boolean(parsed.hasStudentPassword),
      avatarId: typeof parsed.avatarId === 'string' ? parsed.avatarId : 'owl',
      completedTables: Array.isArray(parsed.completedTables)
        ? parsed.completedTables
        : [],
      verifiedTables: Array.isArray(parsed.verifiedTables)
        ? parsed.verifiedTables
        : [],
      tableCorrectCounts:
        parsed.tableCorrectCounts && typeof parsed.tableCorrectCounts === 'object'
          ? parsed.tableCorrectCounts
          : {},
      missionCompletions:
        parsed.missionCompletions && typeof parsed.missionCompletions === 'object'
          ? parsed.missionCompletions
          : {},
      mistakeCounts:
        parsed.mistakeCounts && typeof parsed.mistakeCounts === 'object'
          ? parsed.mistakeCounts
          : {},
      mistakeHistory:
        parsed.mistakeHistory && typeof parsed.mistakeHistory === 'object'
          ? parsed.mistakeHistory
          : {},
      taskMistakeCounts:
        parsed.taskMistakeCounts && typeof parsed.taskMistakeCounts === 'object'
          ? parsed.taskMistakeCounts
          : {},
      recentMistakes: Array.isArray(parsed.recentMistakes)
        ? parsed.recentMistakes
        : [],
      assignmentProgress:
        parsed.assignmentProgress && typeof parsed.assignmentProgress === 'object'
          ? parsed.assignmentProgress
          : null,
      activeDays: Array.isArray(parsed.activeDays) ? parsed.activeDays : [],
      seenGiftIds: Array.isArray(parsed.seenGiftIds) ? parsed.seenGiftIds : [],
      earnedStars,
      teacherStars,
      parentStars,
      totalStarsEarned: earnedStars + teacherStars + parentStars,
      starGifts: Array.isArray(parsed.starGifts) ? parsed.starGifts : [],
      wishNote:
        typeof parsed.wishNote === 'string' ? parsed.wishNote.slice(0, 80) : '',
      freeStarCounter:
        typeof parsed.freeStarCounter === 'number' &&
        Number.isFinite(parsed.freeStarCounter) &&
        parsed.freeStarCounter >= 0
          ? Math.floor(parsed.freeStarCounter) % 5
          : 0,
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

function mergeNumericMap(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = Math.max(out[k] || 0, Math.floor(v));
    }
  }
  return out;
}

function readAllSnapshots(): Record<string, StudentProgressSnapshot> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SNAPSHOTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStudentSnapshot(progress: StudentProgress): void {
  if (typeof window === 'undefined') return;
  const keys = [
    progress.studentId ? `id:${progress.studentId}` : '',
    progress.studentCode ? `code:${progress.studentCode}` : '',
  ].filter(Boolean);
  if (keys.length === 0) return;

  try {
    const all = readAllSnapshots();
    for (const key of keys) {
      const prev = all[key];
      const mergedTableCounts: Record<number, number> = {};
      const mergedRaw = mergeNumericMap(
        prev?.tableCorrectCounts as Record<string, number> | undefined,
        progress.tableCorrectCounts as Record<string, number> | undefined
      );
      for (const [t, c] of Object.entries(mergedRaw)) {
        const num = Number(t);
        if (num >= 1 && num <= 10) mergedTableCounts[num] = c;
      }
      all[key] = {
        completedTables: Array.from(
          new Set([...(prev?.completedTables || []), ...progress.completedTables])
        ).sort((a, b) => a - b),
        verifiedTables: Array.from(
          new Set([...(prev?.verifiedTables || []), ...progress.verifiedTables])
        ).sort((a, b) => a - b),
        tableCorrectCounts: mergedTableCounts,
        missionCompletions: mergeNumericMap(
          prev?.missionCompletions,
          progress.missionCompletions
        ),
        activeDays: Array.from(
          new Set([...(prev?.activeDays || []), ...progress.activeDays])
        )
          .sort()
          .slice(-60),
        quizHighScore: Math.max(prev?.quizHighScore || 0, progress.quizHighScore || 0),
        quizBestStreak: Math.max(prev?.quizBestStreak || 0, progress.quizBestStreak || 0),
        quizBestStars: Math.max(prev?.quizBestStars || 0, progress.quizBestStars || 0),
        totalCorrectAnswers: Math.max(
          prev?.totalCorrectAnswers || 0,
          progress.totalCorrectAnswers || 0
        ),
        earnedStars: Math.max(prev?.earnedStars || 0, progress.earnedStars || 0),
        teacherStars: Math.max(prev?.teacherStars || 0, progress.teacherStars || 0),
        parentStars: Math.max(prev?.parentStars || 0, progress.parentStars || 0),
        freeStarCounter:
          typeof progress.freeStarCounter === 'number'
            ? Math.max(0, Math.floor(progress.freeStarCounter) % 5)
            : prev?.freeStarCounter || 0,
        gamesPlayed: Math.max(prev?.gamesPlayed || 0, progress.gamesPlayed || 0),
      };
    }
    window.localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadStudentSnapshot(
  studentId?: string | null,
  studentCode?: string | null
): StudentProgressSnapshot | null {
  const all = readAllSnapshots();
  const byId = studentId ? all[`id:${studentId}`] : undefined;
  const byCode = studentCode ? all[`code:${studentCode}`] : undefined;
  if (!byId && !byCode) return null;
  if (!byId) return byCode || null;
  if (!byCode) return byId;

  const mergedTableCounts: Record<number, number> = {};
  const mergedRaw = mergeNumericMap(
    byId.tableCorrectCounts as Record<string, number>,
    byCode.tableCorrectCounts as Record<string, number>
  );
  for (const [t, c] of Object.entries(mergedRaw)) {
    const num = Number(t);
    if (num >= 1 && num <= 10) mergedTableCounts[num] = c;
  }
  return {
    completedTables: Array.from(
      new Set([...byId.completedTables, ...byCode.completedTables])
    ).sort((a, b) => a - b),
    verifiedTables: Array.from(
      new Set([...byId.verifiedTables, ...byCode.verifiedTables])
    ).sort((a, b) => a - b),
    tableCorrectCounts: mergedTableCounts,
    missionCompletions: mergeNumericMap(
      byId.missionCompletions,
      byCode.missionCompletions
    ),
    activeDays: Array.from(new Set([...byId.activeDays, ...byCode.activeDays]))
      .sort()
      .slice(-60),
    quizHighScore: Math.max(byId.quizHighScore || 0, byCode.quizHighScore || 0),
    quizBestStreak: Math.max(byId.quizBestStreak || 0, byCode.quizBestStreak || 0),
    quizBestStars: Math.max(byId.quizBestStars || 0, byCode.quizBestStars || 0),
    totalCorrectAnswers: Math.max(
      byId.totalCorrectAnswers || 0,
      byCode.totalCorrectAnswers || 0
    ),
    earnedStars: Math.max(byId.earnedStars || 0, byCode.earnedStars || 0),
    teacherStars: Math.max(byId.teacherStars || 0, byCode.teacherStars || 0),
    parentStars: Math.max(byId.parentStars || 0, byCode.parentStars || 0),
    freeStarCounter: Math.max(byId.freeStarCounter || 0, byCode.freeStarCounter || 0) % 5,
    gamesPlayed: Math.max(byId.gamesPlayed || 0, byCode.gamesPlayed || 0),
  };
}

export function loadLocalLessonRatings(): LessonRatingItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_RATINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LessonRatingItem[]).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveLocalLessonRating(item: LessonRatingItem): LessonRatingItem[] {
  const existing = loadLocalLessonRatings();
  const next = [item, ...existing.filter((r) => r.id !== item.id)].slice(0, 50);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_RATINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function saveProgress(progress: StudentProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    if (progress.studentId || progress.studentCode) {
      saveStudentSnapshot(progress);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function resetProgressStorage(): StudentProgress {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return DEFAULT_PROGRESS;
}
