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
  gamesPlayed: number;
  muted: boolean;
}

const STORAGE_KEY = 'khurd_2a_progress_v1';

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
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export function saveProgress(progress: StudentProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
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
