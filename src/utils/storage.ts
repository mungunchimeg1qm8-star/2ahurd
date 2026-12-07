export interface StarGiftItem {
  id: string;
  fromRole: 'teacher' | 'parent';
  stars: number;
  note: string;
  timestamp: string;
}

export interface StudentProgress {
  studentId: string | null;
  studentToken: string | null;
  studentName: string;
  studentCode: string;
  studentLogin: string;
  hasStudentPassword: boolean;
  completedTables: number[];
  tableCorrectCounts: Record<number, number>;
  missionCompletions: Record<string, number>;
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars: number;
  teacherStars: number;
  parentStars: number;
  totalStarsEarned: number;
  starGifts: StarGiftItem[];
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
  completedTables: [],
  tableCorrectCounts: {},
  missionCompletions: {},
  quizHighScore: 0,
  quizBestStreak: 0,
  quizBestStars: 0,
  totalCorrectAnswers: 0,
  earnedStars: 0,
  teacherStars: 0,
  parentStars: 0,
  totalStarsEarned: 0,
  starGifts: [],
  gamesPlayed: 0,
  muted: false,
};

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
      completedTables: Array.isArray(parsed.completedTables)
        ? parsed.completedTables
        : [],
      tableCorrectCounts:
        parsed.tableCorrectCounts && typeof parsed.tableCorrectCounts === 'object'
          ? parsed.tableCorrectCounts
          : {},
      missionCompletions:
        parsed.missionCompletions && typeof parsed.missionCompletions === 'object'
          ? parsed.missionCompletions
          : {},
      earnedStars,
      teacherStars,
      parentStars,
      totalStarsEarned: earnedStars + teacherStars + parentStars,
      starGifts: Array.isArray(parsed.starGifts) ? parsed.starGifts : [],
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
