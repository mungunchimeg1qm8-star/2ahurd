import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type FieldValue,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  PRIMARY_TEACHER_EMAIL,
} from '../firebase';
import {
  type AssignmentProgress,
  type ClassProgressSummary,
  type DailyAssignment,
  type DailyStatEntry,
  type LessonRatingItem,
  type LessonRatingSummary,
  type MistakeLogItem,
  type StarGiftItem,
  computeFairDayMaxStars,
  computeFairMaxEarnedStars,
  getTodayDateStr,
} from '../utils/storage';

interface ActivityItem {
  id: string;
  text: string;
  timestamp: string;
}

interface StudentPublicDoc {
  id: string;
  name: string;
  avatarId: string;
  completedTables: number[];
  verifiedTables: number[];
  tableCorrectCounts: Record<string, number>;
  missionCompletions: Record<string, number>;
  mistakeCounts: Record<string, number>;
  mistakeHistory: Record<string, number>;
  taskMistakeCounts: Record<string, number>;
  recentMistakes: MistakeLogItem[];
  assignmentProgress: AssignmentProgress | null;
  activeDays: string[];
  dailyStats: Record<string, DailyStatEntry>;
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
  lastActivity: string;
  recentActivities: ActivityItem[];
  publicRead: true;
  createdAt: Timestamp | FieldValue;
  updatedAt: Timestamp | FieldValue;
}

interface StudentPrivateDoc {
  studentId: string;
  name: string;
  studentCode: string;
  parentCode: string;
  studentLogin: string | null;
  parentLogin: string | null;
  hasStudentPassword: boolean;
  hasParentPassword: boolean;
  createdAt: Timestamp | FieldValue;
  updatedAt: Timestamp | FieldValue;
}

interface LessonRatingDoc {
  id: string;
  studentId: string;
  studentName: string;
  avatarId: string;
  lessonKey: string;
  lessonLabel: string;
  stars: number;
  comment: string;
  dayKey: string;
  publicRead: true;
  createdAt: Timestamp | FieldValue;
  updatedAt: Timestamp | FieldValue;
}

const VALID_AVATARS = new Set([
  'owl',
  'fox',
  'panda',
  'lion',
  'bunny',
  'cat',
  'dog',
  'bear',
  'unicorn',
  'dino',
  'rocket',
  'star',
]);

let originalFetchRef: typeof window.fetch | null = null;

function getRawFetch(): typeof window.fetch {
  if (originalFetchRef) return originalFetchRef;
  return window.fetch.bind(window);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function isPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('permission-denied') ||
    msg.includes('Missing or insufficient permissions')
  );
}

function maybeReportFirestoreError(
  err: unknown,
  op: OperationType,
  path: string
): void {
  if (isPermissionError(err)) {
    try {
      handleFirestoreError(err, op, path);
    } catch {
      // Logged structured FirestoreErrorInfo for diagnostics; return clean HTTP JSON error to caller
    }
  }
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeLogin(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/[\s\-()]/g, '');
  return cleaned.slice(0, 64);
}

function isValidLogin(val: string): boolean {
  return val.length >= 4 && val.length <= 64 && /^[a-z0-9._+@]+$/.test(val);
}

const studentCodeHash = (code: string) =>
  sha256Hex(`khurd2a:student:${code.trim()}`);
const parentCodeHash = (code: string) =>
  sha256Hex(`khurd2a:parent:${code.trim()}`);
const studentCredHash = (login: string, password: string) =>
  sha256Hex(`khurd2a:scred:${normalizeLogin(login)}:${password.trim()}`);
const parentCredHash = (login: string, password: string) =>
  sha256Hex(`khurd2a:pcred:${normalizeLogin(login)}:${password.trim()}`);

function tsToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val) {
    try {
      return (val as Timestamp).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function clampInt(raw: unknown, max: number, min = 0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return min;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 60);
}

function sanitizeAvatar(raw: unknown): string {
  if (typeof raw === 'string' && VALID_AVATARS.has(raw)) return raw;
  return 'owl';
}

function sanitizeTables(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const item of raw) {
    const n = Math.floor(Number(item));
    if (Number.isInteger(n) && n >= 1 && n <= 10) set.add(n);
  }
  return Array.from(set).sort((a, b) => a - b);
}

function sanitizeNumericMap(
  raw: unknown,
  maxEntries: number,
  maxVal: number,
  keyPattern?: RegExp
): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().slice(0, 32);
    if (!key) continue;
    if (keyPattern && !keyPattern.test(key)) continue;
    const val = clampInt(v, maxVal);
    if (val > 0) entries.push([key, val]);
    if (entries.length >= maxEntries) break;
  }
  return Object.fromEntries(entries);
}

function sanitizeRecentMistakes(raw: unknown): MistakeLogItem[] {
  if (!Array.isArray(raw)) return [];
  const out: MistakeLogItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const fact = typeof o.fact === 'string' ? o.fact.trim().slice(0, 16) : '';
    if (!fact) continue;
    out.push({
      id:
        typeof o.id === 'string' && o.id.trim()
          ? o.id.trim().slice(0, 64)
          : crypto.randomUUID(),
      fact,
      given: typeof o.given === 'string' ? o.given.slice(0, 16) : '?',
      expected: typeof o.expected === 'string' ? o.expected.slice(0, 16) : '?',
      mode: o.mode === 'quiz' ? 'quiz' : 'practice',
      taskKey:
        typeof o.taskKey === 'string' ? o.taskKey.slice(0, 32) : 'practice',
      taskLabel:
        typeof o.taskLabel === 'string'
          ? o.taskLabel.slice(0, 60)
          : 'Дасгал',
      timestamp:
        typeof o.timestamp === 'string' && o.timestamp.trim()
          ? o.timestamp.slice(0, 40)
          : new Date().toISOString(),
    });
    if (out.length >= 25) break;
  }
  return out;
}

function sanitizeAssignmentProgress(raw: unknown): AssignmentProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const updatedAt =
    typeof o.assignmentUpdatedAt === 'string'
      ? o.assignmentUpdatedAt.trim().slice(0, 40)
      : '';
  if (!updatedAt) return null;
  return {
    assignmentUpdatedAt: updatedAt,
    correctCount: clampInt(o.correctCount, 10000),
    wrongCount: clampInt(o.wrongCount, 10000),
    tablesSolved: sanitizeNumericMap(o.tablesSolved, 15, 5000, /^([1-9]|10)$/),
  };
}

function sanitizeDailyAssignment(raw: unknown): DailyAssignment | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const tables = sanitizeTables(o.tables);
  if (tables.length === 0) return null;
  return {
    tables,
    title:
      typeof o.title === 'string'
        ? o.title.replace(/\s+/g, ' ').trim().slice(0, 120)
        : '',
    updatedAt:
      typeof o.updatedAt === 'string' && o.updatedAt.trim()
        ? o.updatedAt.trim().slice(0, 40)
        : new Date().toISOString(),
  };
}

function sanitizeActiveDays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item)) {
      set.add(item);
    }
  }
  return Array.from(set).sort().slice(-60);
}

function sanitizeDailyStats(raw: unknown): Record<string, DailyStatEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, DailyStatEntry]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const o = v as Record<string, unknown>;
    const entry: DailyStatEntry = {
      correct: clampInt(o.correct, 10000),
      wrong: clampInt(o.wrong, 10000),
      stars: clampInt(o.stars, 5000),
      games: clampInt(o.games, 2000),
      assignmentCorrect: clampInt(o.assignmentCorrect, 5000),
    };
    if (
      entry.correct > 0 ||
      entry.wrong > 0 ||
      entry.stars > 0 ||
      entry.games > 0 ||
      entry.assignmentCorrect > 0
    ) {
      entries.push([k, entry]);
    }
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  return Object.fromEntries(entries.slice(-30));
}

function sanitizeStarGifts(raw: unknown): StarGiftItem[] {
  if (!Array.isArray(raw)) return [];
  const out: StarGiftItem[] = [];
  for (const g of raw) {
    if (!g || typeof g !== 'object') continue;
    const o = g as Record<string, unknown>;
    out.push({
      id:
        typeof o.id === 'string' && o.id.trim()
          ? o.id.trim().slice(0, 64)
          : crypto.randomUUID(),
      fromRole: o.fromRole === 'parent' ? 'parent' : 'teacher',
      stars: clampInt(o.stars, 10, 1),
      note:
        typeof o.note === 'string'
          ? o.note.replace(/\s+/g, ' ').trim().slice(0, 80)
          : '',
      timestamp:
        typeof o.timestamp === 'string' && o.timestamp.trim()
          ? o.timestamp.trim().slice(0, 40)
          : new Date().toISOString(),
    });
    if (out.length >= 20) break;
  }
  return out;
}

function sanitizeActivities(raw: unknown): ActivityItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ActivityItem[] = [];
  for (const a of raw) {
    if (!a || typeof a !== 'object') continue;
    const o = a as Record<string, unknown>;
    const text =
      typeof o.text === 'string'
        ? o.text.replace(/\s+/g, ' ').trim().slice(0, 120)
        : '';
    if (!text) continue;
    out.push({
      id:
        typeof o.id === 'string' && o.id.trim()
          ? o.id.trim().slice(0, 64)
          : crypto.randomUUID(),
      text,
      timestamp:
        typeof o.timestamp === 'string' && o.timestamp.trim()
          ? o.timestamp.trim().slice(0, 40)
          : new Date().toISOString(),
    });
    if (out.length >= 12) break;
  }
  return out;
}

function sumValues(rec: Record<string, number> | undefined): number {
  if (!rec) return 0;
  let total = 0;
  for (const v of Object.values(rec)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      total += Math.floor(v);
    }
  }
  return total;
}

function generateUniqueDigits(length: number, used: Set<string>): string {
  const min = Math.pow(10, length - 1);
  const max = Math.pow(10, length) - 1;
  for (let i = 0; i < 400; i++) {
    const val = String(Math.floor(min + Math.random() * (max - min + 1)));
    if (!used.has(val)) {
      used.add(val);
      return val;
    }
  }
  const fallback = String(min + (used.size % (max - min)));
  used.add(fallback);
  return fallback;
}

function makeSafeId(raw?: unknown): string {
  if (
    typeof raw === 'string' &&
    /^[a-zA-Z0-9_\-]{8,128}$/.test(raw.trim())
  ) {
    return raw.trim();
  }
  return crypto.randomUUID();
}

function summarizeLessonRatings(items: LessonRatingItem[]): LessonRatingSummary {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  if (items.length === 0) return { average: 0, totalCount: 0, distribution };
  let sum = 0;
  for (const r of items) {
    const s = Math.min(5, Math.max(1, Math.round(r.stars))) as 1 | 2 | 3 | 4 | 5;
    distribution[s] += 1;
    sum += s;
  }
  return {
    average: Math.round((sum / items.length) * 10) / 10,
    totalCount: items.length,
    distribution,
  };
}

function summarizeClassProgress(
  students: StudentPublicDoc[],
  dailyAssignment: DailyAssignment | null
): ClassProgressSummary {
  const today = getTodayDateStr();
  const totalStudents = students.length;
  if (totalStudents === 0) {
    return {
      totalStudents: 0,
      activeStudents: 0,
      activeToday: 0,
      avgCompletedTables: 0,
      masteryCount: 0,
      practicingCount: 0,
      notStartedCount: 0,
      todayCorrect: 0,
      todayStars: 0,
    };
  }
  let completedSum = 0;
  let activeStudents = 0;
  let activeToday = 0;
  let masteryCount = 0;
  let practicingCount = 0;
  let notStartedCount = 0;
  let todayCorrect = 0;
  let todayStars = 0;

  for (const s of students) {
    const count = (s.completedTables || []).length;
    completedSum += count;
    if (count >= 8) masteryCount += 1;
    else if (count >= 1) practicingCount += 1;
    else notStartedCount += 1;

    if (
      count > 0 ||
      (s.totalCorrectAnswers || 0) > 0 ||
      (s.gamesPlayed || 0) > 0 ||
      (s.activeDays || []).length > 0
    ) {
      activeStudents += 1;
    }

    const todayEntry = s.dailyStats?.[today];
    const hasTodayActive = Boolean(
      todayEntry || (s.activeDays || []).includes(today)
    );
    if (hasTodayActive) activeToday += 1;
    if (todayEntry) {
      todayCorrect += todayEntry.correct;
      todayStars += todayEntry.stars;
    } else if (
      hasTodayActive &&
      dailyAssignment &&
      s.assignmentProgress?.assignmentUpdatedAt === dailyAssignment.updatedAt
    ) {
      todayCorrect += s.assignmentProgress.correctCount || 0;
    }
  }

  return {
    totalStudents,
    activeStudents,
    activeToday,
    avgCompletedTables: Math.round((completedSum / totalStudents) * 10) / 10,
    masteryCount,
    practicingCount,
    notStartedCount,
    todayCorrect,
    todayStars,
  };
}

function toTeacherStudent(pub: StudentPublicDoc, priv?: StudentPrivateDoc) {
  return {
    id: pub.id,
    name: pub.name,
    studentCode: priv?.studentCode || '',
    parentCode: priv?.parentCode || '',
    studentLogin: priv?.studentLogin ?? null,
    hasStudentPassword: Boolean(priv?.hasStudentPassword),
    parentLogin: priv?.parentLogin ?? null,
    hasParentPassword: Boolean(priv?.hasParentPassword),
    avatarId: pub.avatarId || 'owl',
    completedTables: pub.completedTables || [],
    verifiedTables: pub.verifiedTables || [],
    tableCorrectCounts: pub.tableCorrectCounts || {},
    missionCompletions: pub.missionCompletions || {},
    mistakeCounts: pub.mistakeCounts || {},
    mistakeHistory: pub.mistakeHistory || {},
    taskMistakeCounts: pub.taskMistakeCounts || {},
    recentMistakes: pub.recentMistakes || [],
    assignmentProgress: pub.assignmentProgress || null,
    activeDays: pub.activeDays || [],
    dailyStats: sanitizeDailyStats(pub.dailyStats),
    quizHighScore: pub.quizHighScore || 0,
    quizBestStreak: pub.quizBestStreak || 0,
    quizBestStars: pub.quizBestStars || 0,
    totalCorrectAnswers: pub.totalCorrectAnswers || 0,
    earnedStars: pub.earnedStars || 0,
    teacherStars: pub.teacherStars || 0,
    parentStars: pub.parentStars || 0,
    totalStarsEarned: pub.totalStarsEarned || 0,
    starGifts: pub.starGifts || [],
    wishNote: pub.wishNote || '',
    gamesPlayed: pub.gamesPlayed || 0,
    lastActivity: pub.lastActivity || '',
    recentActivities: pub.recentActivities || [],
    updatedAt: tsToIso(pub.updatedAt),
    createdAt: tsToIso(pub.createdAt),
  };
}

function toParentReport(
  pub: StudentPublicDoc,
  dailyAssignment: DailyAssignment | null
) {
  return {
    id: pub.id,
    name: pub.name,
    avatarId: pub.avatarId || 'owl',
    parentLogin: null,
    hasParentPassword: false,
    completedTables: pub.completedTables || [],
    verifiedTables: pub.verifiedTables || [],
    tableCorrectCounts: pub.tableCorrectCounts || {},
    missionCompletions: pub.missionCompletions || {},
    mistakeCounts: pub.mistakeCounts || {},
    mistakeHistory: pub.mistakeHistory || {},
    taskMistakeCounts: pub.taskMistakeCounts || {},
    recentMistakes: (pub.recentMistakes || []).slice(0, 12),
    assignmentProgress: pub.assignmentProgress || null,
    activeDays: pub.activeDays || [],
    quizHighScore: pub.quizHighScore || 0,
    quizBestStreak: pub.quizBestStreak || 0,
    totalCorrectAnswers: pub.totalCorrectAnswers || 0,
    earnedStars: pub.earnedStars || 0,
    teacherStars: pub.teacherStars || 0,
    parentStars: pub.parentStars || 0,
    totalStarsEarned: pub.totalStarsEarned || 0,
    starGifts: pub.starGifts || [],
    wishNote: pub.wishNote || '',
    gamesPlayed: pub.gamesPlayed || 0,
    lastActivity: pub.lastActivity || '',
    recentActivities: (pub.recentActivities || []).slice(0, 12),
    dailyAssignment,
    updatedAt: tsToIso(pub.updatedAt),
  };
}

function toRatingItem(d: LessonRatingDoc): LessonRatingItem {
  return {
    id: d.id,
    studentId: d.studentId,
    studentName: d.studentName,
    avatarId: d.avatarId,
    lessonKey: d.lessonKey,
    lessonLabel: d.lessonLabel,
    stars: d.stars,
    comment: d.comment,
    createdAt: tsToIso(d.updatedAt || d.createdAt),
  };
}

async function readClassroomConfig(): Promise<{
  dailyAssignment: DailyAssignment | null;
  classStarGoal: number;
}> {
  try {
    const snap = await getDoc(doc(db, 'classroom_config', 'main'));
    if (!snap.exists()) {
      return { dailyAssignment: null, classStarGoal: 500 };
    }
    const data = snap.data();
    return {
      dailyAssignment: sanitizeDailyAssignment(data.dailyAssignment),
      classStarGoal: clampInt(data.classStarGoal, 100000, 10) || 500,
    };
  } catch (err) {
    maybeReportFirestoreError(err, OperationType.GET, 'classroom_config/main');
    return { dailyAssignment: null, classStarGoal: 500 };
  }
}

async function readPublicStudents(): Promise<StudentPublicDoc[]> {
  const path = 'students_public';
  try {
    const q = query(
      collection(db, path),
      where('publicRead', '==', true),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StudentPublicDoc);
  } catch (err) {
    maybeReportFirestoreError(err, OperationType.LIST, path);
    throw err;
  }
}

async function readLessonRatings(): Promise<LessonRatingItem[]> {
  const path = 'lesson_ratings';
  try {
    const q = query(
      collection(db, path),
      where('publicRead', '==', true),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => toRatingItem(d.data() as LessonRatingDoc))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  } catch (err) {
    maybeReportFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

async function readPrivateStudentsWithRetry() {
  const q = query(collection(db, 'students_private'), limit(150));
  try {
    return await getDocs(q);
  } catch (err) {
    if (isPermissionError(err) && auth.currentUser) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await auth.currentUser.getIdToken(true);
        return await getDocs(q);
      } catch (retryErr) {
        maybeReportFirestoreError(retryErr, OperationType.LIST, 'students_private');
        throw retryErr;
      }
    }
    maybeReportFirestoreError(err, OperationType.LIST, 'students_private');
    throw err;
  }
}

async function readTeacherData() {
  const [config, pubList, privSnap, ratings] = await Promise.all([
    readClassroomConfig(),
    readPublicStudents(),
    readPrivateStudentsWithRetry(),
    readLessonRatings(),
  ]);
  const privMap = new Map<string, StudentPrivateDoc>();
  for (const d of privSnap.docs) {
    const rec = d.data() as StudentPrivateDoc;
    privMap.set(rec.studentId || d.id, rec);
  }
  const students = pubList
    .map((pub) => toTeacherStudent(pub, privMap.get(pub.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'mn'));

  return {
    students,
    privMap,
    dailyAssignment: config.dailyAssignment,
    classStarGoal: config.classStarGoal,
    lessonRatings: ratings,
    lessonRatingSummary: summarizeLessonRatings(ratings),
  };
}

function hasTeacherSession(): boolean {
  const user = auth.currentUser;
  return Boolean(user && user.email && user.emailVerified);
}

function getBearer(init?: RequestInit): string {
  const headers = init?.headers;
  let authHeader = '';
  if (headers instanceof Headers) {
    authHeader = headers.get('Authorization') || '';
  } else if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    authHeader = found ? found[1] : '';
  } else if (headers && typeof headers === 'object') {
    const map = headers as Record<string, string>;
    authHeader = map.Authorization || map.authorization || '';
  }
  return authHeader.replace(/^Bearer\s+/i, '').trim();
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (!init?.body || typeof init.body !== 'string') return {};
  try {
    const parsed = JSON.parse(init.body);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function restoreStudentsToFirestore(payload: {
  students: unknown[];
  dailyAssignment?: unknown;
  classStarGoal?: unknown;
}): Promise<{ restoredCount: number; skippedCount: number }> {
  if (!hasTeacherSession()) {
    throw new Error('Эхлээд багшийн Google эрхээр нэвтэрнэ үү.');
  }
  const rawStudents = Array.isArray(payload.students)
    ? payload.students.slice(0, 150)
    : [];
  if (rawStudents.length === 0) {
    throw new Error('Шилжүүлэх сурагчдын мэдээлэл олдсонгүй.');
  }

  const existing = await readTeacherData();
  const existingNames = new Set(
    existing.students.map((s) => s.name.toLowerCase())
  );
  const existingIds = new Set(existing.students.map((s) => s.id));
  const usedCodes = new Set<string>();
  for (const s of existing.students) {
    if (s.studentCode) usedCodes.add(s.studentCode);
    if (s.parentCode) usedCodes.add(s.parentCode);
  }

  const nowIso = new Date().toISOString();
  type PendingWrite = {
    studentId: string;
    pub: StudentPublicDoc;
    priv: StudentPrivateDoc;
    sHash: string;
    pHash: string;
  };
  const pending: PendingWrite[] = [];
  let skippedCount = 0;

  for (const item of rawStudents) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = sanitizeName(obj.name);
    if (name.length < 2) continue;
    if (existingNames.has(name.toLowerCase())) {
      skippedCount += 1;
      continue;
    }
    existingNames.add(name.toLowerCase());

    let studentId = makeSafeId(obj.id);
    if (existingIds.has(studentId)) studentId = crypto.randomUUID();
    existingIds.add(studentId);

    const rawSc =
      typeof obj.studentCode === 'string' ? obj.studentCode.trim() : '';
    const studentCode =
      /^\d{4,8}$/.test(rawSc) && !usedCodes.has(rawSc)
        ? (usedCodes.add(rawSc), rawSc)
        : generateUniqueDigits(4, usedCodes);

    const rawPc =
      typeof obj.parentCode === 'string' ? obj.parentCode.trim() : '';
    const parentCode =
      /^\d{4,8}$/.test(rawPc) && !usedCodes.has(rawPc)
        ? (usedCodes.add(rawPc), rawPc)
        : generateUniqueDigits(5, usedCodes);

    const earnedStars = clampInt(obj.earnedStars, 50000);
    const teacherStars = clampInt(obj.teacherStars, 50000);
    const parentStars = clampInt(obj.parentStars, 50000);
    const activities = sanitizeActivities(obj.recentActivities);
    const sLoginRaw = normalizeLogin(obj.studentLogin);
    const pLoginRaw = normalizeLogin(obj.parentLogin);

    const pub: StudentPublicDoc = {
      id: studentId,
      name,
      avatarId: sanitizeAvatar(obj.avatarId),
      completedTables: sanitizeTables(obj.completedTables),
      verifiedTables: sanitizeTables(obj.verifiedTables),
      tableCorrectCounts: sanitizeNumericMap(
        obj.tableCorrectCounts,
        15,
        10000,
        /^([1-9]|10)$/
      ),
      missionCompletions: sanitizeNumericMap(obj.missionCompletions, 20, 1000),
      mistakeCounts: sanitizeNumericMap(obj.mistakeCounts, 120, 50),
      mistakeHistory: sanitizeNumericMap(
        obj.mistakeHistory || obj.mistakeCounts,
        120,
        500
      ),
      taskMistakeCounts: sanitizeNumericMap(obj.taskMistakeCounts, 50, 5000),
      recentMistakes: sanitizeRecentMistakes(obj.recentMistakes),
      assignmentProgress: sanitizeAssignmentProgress(obj.assignmentProgress),
      activeDays: sanitizeActiveDays(obj.activeDays),
      dailyStats: sanitizeDailyStats(obj.dailyStats),
      quizHighScore: clampInt(obj.quizHighScore, 500),
      quizBestStreak: clampInt(obj.quizBestStreak, 500),
      quizBestStars: clampInt(obj.quizBestStars, 3),
      totalCorrectAnswers: clampInt(obj.totalCorrectAnswers, 50000),
      earnedStars,
      teacherStars,
      parentStars,
      totalStarsEarned: earnedStars + teacherStars + parentStars,
      starGifts: sanitizeStarGifts(obj.starGifts),
      wishNote:
        typeof obj.wishNote === 'string'
          ? obj.wishNote.replace(/\s+/g, ' ').trim().slice(0, 80)
          : '',
      gamesPlayed: clampInt(obj.gamesPlayed, 10000),
      lastActivity:
        typeof obj.lastActivity === 'string' && obj.lastActivity.trim()
          ? obj.lastActivity.trim().slice(0, 120)
          : 'Багш нэрсийн жагсаалтад нэмлээ',
      recentActivities:
        activities.length > 0
          ? activities
          : [
              {
                id: crypto.randomUUID(),
                text: 'Багш нэрсийн жагсаалтад нэмлээ',
                timestamp: nowIso,
              },
            ],
      publicRead: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const priv: StudentPrivateDoc = {
      studentId,
      name,
      studentCode,
      parentCode,
      studentLogin: isValidLogin(sLoginRaw) ? sLoginRaw : null,
      parentLogin: isValidLogin(pLoginRaw) ? pLoginRaw : null,
      hasStudentPassword: false,
      hasParentPassword: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const [sHash, pHash] = await Promise.all([
      studentCodeHash(studentCode),
      parentCodeHash(parentCode),
    ]);

    pending.push({ studentId, pub, priv, sHash, pHash });
  }

  // Commit in chunks of 40 students (160 writes per batch, safely under 500 cap)
  for (let i = 0; i < pending.length; i += 40) {
    const chunk = pending.slice(i, i + 40);
    const batch = writeBatch(db);
    for (const row of chunk) {
      batch.set(doc(db, 'students_public', row.studentId), row.pub);
      batch.set(doc(db, 'students_private', row.studentId), row.priv);
      batch.set(doc(db, 'student_code_index', row.sHash), {
        studentId: row.studentId,
        kind: 'code',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'parent_code_index', row.pHash), {
        studentId: row.studentId,
        kind: 'code',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      maybeReportFirestoreError(err, OperationType.WRITE, 'students_public');
      throw err;
    }
  }

  if (
    payload.dailyAssignment !== undefined ||
    payload.classStarGoal !== undefined
  ) {
    const goal =
      typeof payload.classStarGoal === 'number'
        ? clampInt(payload.classStarGoal, 100000, 10)
        : existing.classStarGoal;
    await setDoc(doc(db, 'classroom_config', 'main'), {
      dailyAssignment:
        payload.dailyAssignment !== undefined
          ? sanitizeDailyAssignment(payload.dailyAssignment)
          : existing.dailyAssignment,
      classStarGoal: goal || 500,
      updatedAt: serverTimestamp(),
    });
  }

  return { restoredCount: pending.length, skippedCount };
}

export async function migrateLocalRosterToCloud(passcode: string): Promise<{
  restoredCount: number;
  skippedCount: number;
}> {
  if (!hasTeacherSession()) {
    throw new Error('Эхлээд багшийн Google эрхээр нэвтэрнэ үү.');
  }
  const rawFetch = getRawFetch();
  const loginRes = await rawFetch('/api/teacher/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: passcode.trim() }),
  });
  const loginData = (await loginRes.json().catch(() => ({}))) as {
    token?: string;
    error?: string;
  };
  if (!loginRes.ok || !loginData.token) {
    throw new Error(
      loginData.error || 'Хуучин багшийн нууц код буруу байна.'
    );
  }
  const bkRes = await rawFetch('/api/teacher/backup', {
    headers: { Authorization: `Bearer ${loginData.token}` },
  });
  const bk = (await bkRes.json().catch(() => ({}))) as {
    students?: unknown[];
    dailyAssignment?: unknown;
    classStarGoal?: unknown;
    error?: string;
  };
  if (!bkRes.ok || !Array.isArray(bk.students) || bk.students.length === 0) {
    throw new Error(
      bk.error ||
        'Энэ сервер дээр хуучин сурагчийн жагсаалт олдсонгүй. JSON нөөц файлаас сэргээж болно.'
    );
  }
  return restoreStudentsToFirestore({
    students: bk.students,
    dailyAssignment: bk.dailyAssignment,
    classStarGoal: bk.classStarGoal,
  });
}

export async function checkLocalLegacyStudentCount(): Promise<number> {
  try {
    const res = await getRawFetch()('/api/class/overview');
    if (!res.ok) return 0;
    const data = (await res.json()) as { totalStudents?: number };
    return typeof data.totalStudents === 'number' ? data.totalStudents : 0;
  } catch {
    return 0;
  }
}

export function subscribeTeacherClassroom(onUpdate: () => void): () => void {
  if (!hasTeacherSession()) return () => {};
  const q = query(
    collection(db, 'students_public'),
    where('publicRead', '==', true),
    limit(150)
  );
  let first = true;
  return onSnapshot(
    q,
    () => {
      if (first) {
        first = false;
        return;
      }
      onUpdate();
    },
    (err) => {
      maybeReportFirestoreError(err, OperationType.LIST, 'students_public');
    }
  );
}

async function handleCloudApi(
  pathname: string,
  method: string,
  init?: RequestInit
): Promise<Response | null> {
  const m = method.toUpperCase();

  if (pathname === '/api/health' && m === 'GET') {
    return jsonResponse({ ok: true, storage: 'firestore' });
  }

  if (pathname === '/api/class/overview' && m === 'GET') {
    try {
      const [config, students, ratings] = await Promise.all([
        readClassroomConfig(),
        readPublicStudents(),
        readLessonRatings(),
      ]);
      const classTotalStars = students.reduce(
        (sum, s) => sum + (s.totalStarsEarned || 0),
        0
      );
      const topStudents = [...students]
        .filter((s) => (s.totalStarsEarned || 0) > 0)
        .sort((a, b) => {
          if (b.totalStarsEarned !== a.totalStarsEarned) {
            return b.totalStarsEarned - a.totalStarsEarned;
          }
          return (b.completedTables?.length || 0) - (a.completedTables?.length || 0);
        })
        .slice(0, 15)
        .map((s) => ({
          id: s.id,
          name: s.name,
          avatarId: s.avatarId || 'owl',
          totalStarsEarned: s.totalStarsEarned,
          completedCount: s.completedTables?.length || 0,
          wishNote: s.wishNote || '',
        }));
      const rosterStudents = [...students]
        .sort((a, b) => a.name.localeCompare(b.name, 'mn'))
        .map((s) => ({
          id: s.id,
          name: s.name,
          avatarId: s.avatarId || 'owl',
          completedCount: s.completedTables?.length || 0,
        }));
      return jsonResponse({
        dailyAssignment: config.dailyAssignment,
        classStarGoal: config.classStarGoal,
        classTotalStars,
        totalStudents: students.length,
        topStudents,
        rosterStudents,
        lessonRatingSummary: summarizeLessonRatings(ratings),
        classProgressSummary: summarizeClassProgress(
          students,
          config.dailyAssignment
        ),
      });
    } catch {
      return jsonResponse(
        { error: 'Ангийн мэдээлэл үүлэн сангаас уншихад алдаа гарлаа.' },
        500
      );
    }
  }

  if (pathname === '/api/student/login' && m === 'POST') {
    const body = parseBody(init);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const identifier = normalizeLogin(body.identifier || body.login);
    const password =
      typeof body.password === 'string' ? body.password.trim() : '';
    const selectedId =
      typeof body.studentId === 'string' ? body.studentId.trim() : '';

    let hash = '';
    if (/^\d{4,8}$/.test(code)) {
      hash = await studentCodeHash(code);
    } else if (identifier && password) {
      hash = await studentCredHash(identifier, password);
    } else {
      return jsonResponse(
        { error: '4–8 оронтой нууц кодоо оруулна уу.' },
        400
      );
    }

    try {
      const idxSnap = await getDoc(doc(db, 'student_code_index', hash));
      if (!idxSnap.exists()) {
        return jsonResponse(
          { error: 'Сурагчийн код олдсонгүй. Багшаасаа кодоо шалгаарай.' },
          401
        );
      }
      const studentId = String(idxSnap.data().studentId || '');
      if (selectedId && studentId !== selectedId) {
        return jsonResponse(
          {
            error:
              'Энэ нууц код сонгосон сурагчийнх биш байна. Нэр эсвэл кодоо шалгана уу.',
          },
          401
        );
      }
      const stuRef = doc(db, 'students_public', studentId);
      const stuSnap = await getDoc(stuRef);
      if (!stuSnap.exists()) {
        return jsonResponse({ error: 'Сурагчийн бүртгэл олдсонгүй.' }, 404);
      }
      const student = stuSnap.data() as StudentPublicDoc;
      if (student.lastActivity === 'Багш нэрсийн жагсаалтад нэмлээ') {
        const nowIso = new Date().toISOString();
        const nextActivities: ActivityItem[] = [
          {
            id: crypto.randomUUID(),
            text: 'Системд нэвтэрч эхэллээ',
            timestamp: nowIso,
          },
          ...(student.recentActivities || []),
        ].slice(0, 12);
        await updateDoc(stuRef, {
          lastActivity: 'Нэвтэрч эхэллээ',
          recentActivities: nextActivities,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      return jsonResponse({
        studentId: student.id,
        studentToken: `cloud:${student.id}`,
        name: student.name,
        studentCode: code,
        studentLogin: null,
        hasStudentPassword: false,
        progress: {
          avatarId: student.avatarId || 'owl',
          completedTables: student.completedTables || [],
          verifiedTables: student.verifiedTables || [],
          tableCorrectCounts: student.tableCorrectCounts || {},
          missionCompletions: student.missionCompletions || {},
          mistakeCounts: student.mistakeCounts || {},
          mistakeHistory: student.mistakeHistory || {},
          taskMistakeCounts: student.taskMistakeCounts || {},
          recentMistakes: student.recentMistakes || [],
          assignmentProgress: student.assignmentProgress || null,
          activeDays: student.activeDays || [],
          quizHighScore: student.quizHighScore || 0,
          quizBestStreak: student.quizBestStreak || 0,
          quizBestStars: student.quizBestStars || 0,
          totalCorrectAnswers: student.totalCorrectAnswers || 0,
          earnedStars: student.earnedStars || 0,
          teacherStars: student.teacherStars || 0,
          parentStars: student.parentStars || 0,
          totalStarsEarned: student.totalStarsEarned || 0,
          starGifts: student.starGifts || [],
          wishNote: student.wishNote || '',
          gamesPlayed: student.gamesPlayed || 0,
        },
      });
    } catch (err) {
      maybeReportFirestoreError(err, OperationType.GET, 'student_code_index');
      return jsonResponse({ error: 'Нэвтрэх үед алдаа гарлаа.' }, 500);
    }
  }

  if (pathname === '/api/student/register' && m === 'POST') {
    return jsonResponse(
      {
        error:
          'Шинэ сурагчийг багшийн самбараас бүртгэнэ. Өөрийн нэрээ сонгоод багшийн өгсөн нууц кодоор нэвтэрнэ үү.',
      },
      403
    );
  }

  if (pathname === '/api/student/progress' && m === 'POST') {
    const body = parseBody(init);
    const studentId =
      typeof body.studentId === 'string' ? body.studentId.trim() : '';
    const studentToken =
      typeof body.studentToken === 'string' ? body.studentToken.trim() : '';
    if (!studentId || !studentToken) {
      return jsonResponse(
        { error: 'Сурагчийн бүртгэл баталгаажаагүй байна.' },
        401
      );
    }

    const stuRef = doc(db, 'students_public', studentId);
    const todayKey = getTodayDateStr();
    const nowIso = new Date().toISOString();

    try {
      const payload = await runTransaction(db, async (tx) => {
        const snap = await tx.get(stuRef);
        if (!snap.exists()) {
          return null;
        }
        const cur = snap.data() as StudentPublicDoc;

        const prevCorrect = cur.totalCorrectAnswers || 0;
        const prevMistakeTotal = sumValues(cur.mistakeCounts);
        const prevEarned = cur.earnedStars || 0;
        const prevGames = cur.gamesPlayed || 0;
        const prevAssignAt = cur.assignmentProgress?.assignmentUpdatedAt || null;
        const prevAssignCorrect = cur.assignmentProgress?.correctCount || 0;

        const incomingCompleted = sanitizeTables(body.completedTables);
        const incomingVerified = sanitizeTables(body.verifiedTables);
        const incomingTableCounts = sanitizeNumericMap(
          body.tableCorrectCounts,
          15,
          10000,
          /^([1-9]|10)$/
        );
        const incomingMissions = sanitizeNumericMap(
          body.missionCompletions,
          20,
          1000
        );
        const incomingMistakes = sanitizeNumericMap(body.mistakeCounts, 120, 50);
        const incomingMistakeHistory = sanitizeNumericMap(
          body.mistakeHistory,
          120,
          500
        );
        const incomingTaskMistakes = sanitizeNumericMap(
          body.taskMistakeCounts,
          50,
          5000
        );
        const incomingRecentMistakes = sanitizeRecentMistakes(
          body.recentMistakes
        );
        const incomingAssign = sanitizeAssignmentProgress(
          body.assignmentProgress
        );
        const incomingDays = sanitizeActiveDays(body.activeDays);
        const activityText =
          typeof body.activityNote === 'string'
            ? body.activityNote.replace(/\s+/g, ' ').trim().slice(0, 120)
            : '';

        const mergedTableCounts: Record<string, number> = {
          ...(cur.tableCorrectCounts || {}),
        };
        for (const [k, v] of Object.entries(incomingTableCounts)) {
          mergedTableCounts[k] = Math.max(mergedTableCounts[k] || 0, v);
        }

        const mergedMissions: Record<string, number> = {
          ...(cur.missionCompletions || {}),
        };
        for (const [k, v] of Object.entries(incomingMissions)) {
          mergedMissions[k] = Math.max(mergedMissions[k] || 0, v);
        }

        const activeMistakeSource =
          body.mistakeCounts !== undefined
            ? incomingMistakes
            : cur.mistakeCounts || {};

        const mergedMistakeHistory: Record<string, number> = {};
        const rawHistorySource =
          body.mistakeHistory !== undefined
            ? incomingMistakeHistory
            : cur.mistakeHistory || {};
        for (const [k, v] of Object.entries(rawHistorySource)) {
          if (v > 0 && (body.mistakeCounts === undefined || (activeMistakeSource[k] || 0) > 0)) {
            mergedMistakeHistory[k] = v;
          }
        }
        for (const [k, v] of Object.entries(activeMistakeSource)) {
          if (v > 0) {
            mergedMistakeHistory[k] = Math.max(mergedMistakeHistory[k] || 0, v);
          }
        }

        const mergedTaskMistakes: Record<string, number> = {};
        if (Object.keys(activeMistakeSource).length > 0) {
          const rawTaskSource =
            body.taskMistakeCounts !== undefined
              ? incomingTaskMistakes
              : cur.taskMistakeCounts || {};
          for (const [k, v] of Object.entries(rawTaskSource)) {
            if (v > 0) mergedTaskMistakes[k] = v;
          }
        }

        const rawRecentSource =
          body.recentMistakes !== undefined
            ? incomingRecentMistakes
            : cur.recentMistakes || [];
        const nextRecentMistakes =
          body.mistakeCounts !== undefined
            ? rawRecentSource
                .filter((item) => (activeMistakeSource[item.fact] || 0) > 0)
                .slice(0, 25)
            : rawRecentSource.slice(0, 25);

        let nextAssign = cur.assignmentProgress || null;
        if (incomingAssign) {
          if (
            !nextAssign ||
            nextAssign.assignmentUpdatedAt !== incomingAssign.assignmentUpdatedAt
          ) {
            nextAssign = incomingAssign;
          } else {
            const solved = { ...(nextAssign.tablesSolved || {}) };
            for (const [t, c] of Object.entries(incomingAssign.tablesSolved)) {
              solved[t] = Math.max(solved[t] || 0, c);
            }
            nextAssign = {
              assignmentUpdatedAt: incomingAssign.assignmentUpdatedAt,
              correctCount: Math.max(
                nextAssign.correctCount,
                incomingAssign.correctCount
              ),
              wrongCount: Math.max(0, incomingAssign.wrongCount),
              tablesSolved: solved,
            };
          }
        }

        const targetCorrect = Math.max(
          prevCorrect,
          clampInt(body.totalCorrectAnswers, 50000)
        );
        const nextCorrect = Math.min(prevCorrect + 500, targetCorrect);

        const targetGames = Math.max(
          prevGames,
          clampInt(body.gamesPlayed, 10000)
        );
        const nextGames = Math.min(prevGames + 50, targetGames);

        const activeMistakeTotal = sumValues(activeMistakeSource);
        const wrongChange = activeMistakeTotal - prevMistakeTotal;
        const deltaCorrect = Math.max(0, nextCorrect - prevCorrect);
        const deltaWrong = Math.max(0, wrongChange);
        const deltaGames = Math.max(0, nextGames - prevGames);
        let deltaAssignCorrect = 0;
        if (nextAssign) {
          deltaAssignCorrect =
            nextAssign.assignmentUpdatedAt === prevAssignAt
              ? Math.max(0, nextAssign.correctCount - prevAssignCorrect)
              : Math.max(0, nextAssign.correctCount);
        }

        const prevVerifiedSet = new Set(cur.verifiedTables || []);
        const deltaVerified = incomingVerified.filter(
          (t) => !prevVerifiedSet.has(t)
        ).length;
        const prevCompletedSet = new Set(cur.completedTables || []);
        const deltaCompleted = incomingCompleted.filter(
          (t) => !prevCompletedSet.has(t)
        ).length;
        let deltaMissions = 0;
        for (const [mId, count] of Object.entries(mergedMissions)) {
          deltaMissions += Math.max(0, count - ((cur.missionCompletions || {})[mId] || 0));
        }
        const clearedAllMistakesNow =
          prevMistakeTotal > 0 && activeMistakeTotal === 0;
        const isMiniGameOrWarmupNote =
          /шаар|бөмбөлөг|тоглоом|хос|өглөөний 10|засаж дууслаа/i.test(activityText);
        const maxStarsFromWork =
          Math.ceil(deltaCorrect / 2) +
          deltaGames * 5 +
          deltaVerified * 5 +
          deltaCompleted * 3 +
          deltaMissions * 3 +
          (deltaAssignCorrect > 0 ? 2 : 0) +
          (clearedAllMistakesNow ? 1 : 0) +
          (isMiniGameOrWarmupNote ? 3 : 0);
        const maxDeltaStars = Math.min(40, maxStarsFromWork);

        const rawEarned =
          body.earnedStars !== undefined
            ? body.earnedStars
            : body.totalStarsEarned;
        const targetEarned = Math.max(prevEarned, clampInt(rawEarned, 50000));
        const nextEarned = Math.min(prevEarned + maxDeltaStars, targetEarned);
        const deltaStars = Math.max(0, nextEarned - prevEarned);

        const daySet = new Set<string>([
          ...(cur.activeDays || []),
          ...incomingDays,
        ]);
        let nextDaily = sanitizeDailyStats(cur.dailyStats);
        let dailyWrongCleared = false;
        if (
          deltaCorrect > 0 ||
          wrongChange !== 0 ||
          deltaStars > 0 ||
          deltaGames > 0 ||
          deltaAssignCorrect > 0
        ) {
          const curDay = nextDaily[todayKey] || {
            correct: 0,
            wrong: 0,
            stars: 0,
            games: 0,
            assignmentCorrect: 0,
          };
          const nextDayWrong =
            activeMistakeTotal === 0 && body.mistakeCounts !== undefined
              ? 0
              : clampInt(curDay.wrong + wrongChange, 10000);
          if (nextDayWrong !== curDay.wrong) dailyWrongCleared = true;
          nextDaily[todayKey] = {
            correct: clampInt(curDay.correct + deltaCorrect, 10000),
            wrong: nextDayWrong,
            stars: clampInt(curDay.stars + deltaStars, 5000),
            games: clampInt(curDay.games + deltaGames, 2000),
            assignmentCorrect: clampInt(
              curDay.assignmentCorrect + deltaAssignCorrect,
              5000
            ),
          };
          if (activeMistakeTotal === 0 && body.mistakeCounts !== undefined && prevMistakeTotal > 0) {
            for (const [dKey, entry] of Object.entries(nextDaily)) {
              if (entry.wrong > 0) {
                nextDaily[dKey] = { ...entry, wrong: 0 };
                dailyWrongCleared = true;
              }
            }
          }
          nextDaily = sanitizeDailyStats(nextDaily);
          daySet.add(todayKey);
        } else if (body.recordActiveToday === true) {
          daySet.add(todayKey);
        }

        const nextVerified = Array.from(
          new Set([...(cur.verifiedTables || []), ...incomingVerified])
        ).sort((a, b) => a - b);
        const nextAvatar =
          body.avatarId !== undefined
            ? sanitizeAvatar(body.avatarId)
            : cur.avatarId || 'owl';
        const nextWishNote =
          body.wishNote !== undefined
            ? String(body.wishNote || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80)
            : cur.wishNote || '';
        const nextMistakeCounts =
          body.mistakeCounts !== undefined
            ? incomingMistakes
            : cur.mistakeCounts || {};
        const nextQuizHigh = Math.max(
          cur.quizHighScore || 0,
          clampInt(body.quizHighScore, 500)
        );
        const nextQuizStreak = Math.max(
          cur.quizBestStreak || 0,
          clampInt(body.quizBestStreak, 500)
        );
        const nextQuizStars = Math.max(
          cur.quizBestStars || 0,
          clampInt(body.quizBestStars, 3)
        );
        const nextActiveDays = Array.from(daySet).sort().slice(-60);
        const nextTotalStars =
          nextEarned + (cur.teacherStars || 0) + (cur.parentStars || 0);
        const nextLastActivity = activityText || cur.lastActivity || '';
        const nextActivities = activityText
          ? [
              {
                id: crypto.randomUUID(),
                text: activityText,
                timestamp: nowIso,
              },
              ...(cur.recentActivities || []),
            ].slice(0, 12)
          : cur.recentActivities || [];

        const nextMistakeHistoryTrimmed = sanitizeNumericMap(
          mergedMistakeHistory,
          120,
          500
        );
        const nextTaskMistakesTrimmed = sanitizeNumericMap(
          mergedTaskMistakes,
          50,
          5000
        );
        const nextTableCountsTrimmed = sanitizeNumericMap(
          mergedTableCounts,
          15,
          10000
        );
        const nextMissionsTrimmed = sanitizeNumericMap(mergedMissions, 20, 1000);

        // Skip redundant write on exact initial no-op refresh
        const hasChange =
          deltaCorrect > 0 ||
          deltaWrong > 0 ||
          dailyWrongCleared ||
          deltaStars > 0 ||
          deltaGames > 0 ||
          deltaAssignCorrect > 0 ||
          Boolean(activityText) ||
          nextAvatar !== cur.avatarId ||
          nextWishNote !== (cur.wishNote || '') ||
          nextVerified.length !== (cur.verifiedTables || []).length ||
          incomingCompleted.join(',') !== (cur.completedTables || []).join(',') ||
          nextActiveDays.length !== (cur.activeDays || []).length ||
          JSON.stringify(nextMistakeCounts) !==
            JSON.stringify(cur.mistakeCounts || {}) ||
          JSON.stringify(nextMistakeHistoryTrimmed) !==
            JSON.stringify(cur.mistakeHistory || {}) ||
          JSON.stringify(nextTaskMistakesTrimmed) !==
            JSON.stringify(cur.taskMistakeCounts || {}) ||
          nextRecentMistakes.length !== (cur.recentMistakes || []).length ||
          (nextAssign?.wrongCount || 0) !== (cur.assignmentProgress?.wrongCount || 0);

        if (hasChange) {
          tx.update(stuRef, {
            avatarId: nextAvatar,
            completedTables: incomingCompleted,
            verifiedTables: nextVerified,
            tableCorrectCounts: nextTableCountsTrimmed,
            missionCompletions: nextMissionsTrimmed,
            mistakeCounts: nextMistakeCounts,
            mistakeHistory: nextMistakeHistoryTrimmed,
            taskMistakeCounts: nextTaskMistakesTrimmed,
            recentMistakes: nextRecentMistakes,
            assignmentProgress: nextAssign,
            activeDays: nextActiveDays,
            dailyStats: nextDaily,
            quizHighScore: nextQuizHigh,
            quizBestStreak: nextQuizStreak,
            quizBestStars: nextQuizStars,
            totalCorrectAnswers: nextCorrect,
            earnedStars: nextEarned,
            totalStarsEarned: nextTotalStars,
            wishNote: nextWishNote,
            gamesPlayed: nextGames,
            lastActivity: nextLastActivity,
            recentActivities: nextActivities,
            updatedAt: serverTimestamp(),
          });
        }

        return {
          ok: true,
          updatedAt: nowIso,
          avatarId: nextAvatar,
          verifiedTables: nextVerified,
          missionCompletions: nextMissionsTrimmed,
          mistakeCounts: nextMistakeCounts,
          mistakeHistory: nextMistakeHistoryTrimmed,
          taskMistakeCounts: nextTaskMistakesTrimmed,
          recentMistakes: nextRecentMistakes,
          assignmentProgress: nextAssign,
          activeDays: nextActiveDays,
          earnedStars: nextEarned,
          teacherStars: cur.teacherStars || 0,
          parentStars: cur.parentStars || 0,
          totalStarsEarned: nextTotalStars,
          starGifts: cur.starGifts || [],
          wishNote: nextWishNote,
        };
      });

      if (!payload) {
        return jsonResponse(
          { error: 'Сурагчийн эрх таарахгүй байна.' },
          401
        );
      }
      return jsonResponse(payload);
    } catch (err) {
      maybeReportFirestoreError(
        err,
        OperationType.UPDATE,
        `students_public/${studentId}`
      );
      return jsonResponse({ error: 'Явц хадгалахад алдаа гарлаа.' }, 500);
    }
  }

  if (pathname === '/api/student/lesson-rating' && m === 'POST') {
    const body = parseBody(init);
    const studentId =
      typeof body.studentId === 'string' ? body.studentId.trim() : '';
    const stars = clampInt(body.stars, 5, 1);
    const lessonKey =
      typeof body.lessonKey === 'string'
        ? body.lessonKey.replace(/[^a-zA-Z0-9_\-:]/g, '').slice(0, 40)
        : 'general';
    const lessonLabel =
      typeof body.lessonLabel === 'string' && body.lessonLabel.trim()
        ? body.lessonLabel.trim().slice(0, 60)
        : 'Хичээл';
    const comment =
      typeof body.comment === 'string'
        ? body.comment.replace(/\s+/g, ' ').trim().slice(0, 120)
        : '';
    if (!studentId || !lessonKey) {
      return jsonResponse({ error: 'Мэдээлэл дутуу байна.' }, 400);
    }

    try {
      const stuSnap = await getDoc(doc(db, 'students_public', studentId));
      if (!stuSnap.exists()) {
        return jsonResponse({ error: 'Сурагчийн бүртгэл олдсонгүй.' }, 401);
      }
      const student = stuSnap.data() as StudentPublicDoc;
      const dayKey = getTodayDateStr();
      const safeKey = lessonKey.replace(/[^a-zA-Z0-9_\-]/g, '_');
      const ratingId = `r_${studentId.slice(0, 48)}_${safeKey.slice(0, 32)}_${dayKey}`.slice(
        0,
        128
      );
      const ref = doc(db, 'lesson_ratings', ratingId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          stars,
          comment,
          studentName: student.name,
          avatarId: student.avatarId || 'owl',
          lessonLabel,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id: ratingId,
          studentId: student.id,
          studentName: student.name,
          avatarId: student.avatarId || 'owl',
          lessonKey,
          lessonLabel,
          stars,
          comment,
          dayKey,
          publicRead: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const ratings = await readLessonRatings();
      const rating: LessonRatingItem = {
        id: ratingId,
        studentId: student.id,
        studentName: student.name,
        avatarId: student.avatarId || 'owl',
        lessonKey,
        lessonLabel,
        stars,
        comment,
        createdAt: new Date().toISOString(),
      };
      return jsonResponse({
        ok: true,
        rating,
        summary: summarizeLessonRatings(ratings),
      });
    } catch (err) {
      maybeReportFirestoreError(err, OperationType.WRITE, 'lesson_ratings');
      return jsonResponse({ error: 'Үнэлгээ хадгалахад алдаа гарлаа.' }, 500);
    }
  }

  if (pathname === '/api/parent/login' && m === 'POST') {
    const body = parseBody(init);
    const code =
      typeof body.code === 'string'
        ? body.code.replace(/[\s-]+/g, '').trim()
        : '';
    const identifier = normalizeLogin(body.identifier || body.login);
    const password =
      typeof body.password === 'string' ? body.password.trim() : '';
    let hash = '';
    if (/^\d{4,8}$/.test(code)) {
      hash = await parentCodeHash(code);
    } else if (identifier && password) {
      hash = await parentCredHash(identifier, password);
    } else {
      return jsonResponse(
        { error: 'Эцэг эхийн нууц код эсвэл утас, нууц үгээ оруулна уу.' },
        400
      );
    }

    try {
      const idxSnap = await getDoc(doc(db, 'parent_code_index', hash));
      if (!idxSnap.exists()) {
        return jsonResponse(
          { error: 'Нэвтрэх мэдээлэл олдсонгүй. Багшаас кодоо шалгаарай.' },
          401
        );
      }
      const studentId = String(idxSnap.data().studentId || '');
      const [stuSnap, config] = await Promise.all([
        getDoc(doc(db, 'students_public', studentId)),
        readClassroomConfig(),
      ]);
      if (!stuSnap.exists()) {
        return jsonResponse({ error: 'Сурагчийн бүртгэл олдсонгүй.' }, 404);
      }
      const issuedToken = `parent:${studentId}`;
      return jsonResponse({
        token: issuedToken,
        parentToken: issuedToken,
        report: toParentReport(
          stuSnap.data() as StudentPublicDoc,
          config.dailyAssignment
        ),
      });
    } catch (err) {
      maybeReportFirestoreError(err, OperationType.GET, 'parent_code_index');
      return jsonResponse({ error: 'Нэвтрэх үед алдаа гарлаа.' }, 500);
    }
  }

  if (pathname === '/api/parent/report' && m === 'GET') {
    const token = getBearer(init);
    const studentId = token.startsWith('parent:') ? token.slice(7) : '';
    if (!studentId) return jsonResponse({ error: 'Эрх хүчингүй.' }, 401);
    const [stuSnap, config] = await Promise.all([
      getDoc(doc(db, 'students_public', studentId)),
      readClassroomConfig(),
    ]);
    if (!stuSnap.exists()) return jsonResponse({ error: 'Олдсонгүй.' }, 404);
    return jsonResponse({
      report: toParentReport(
        stuSnap.data() as StudentPublicDoc,
        config.dailyAssignment
      ),
    });
  }

  if (pathname === '/api/parent/award-stars' && m === 'POST') {
    const token = getBearer(init);
    const studentId = token.startsWith('parent:') ? token.slice(7) : '';
    if (!studentId) return jsonResponse({ error: 'Эрх хүчингүй.' }, 401);
    const body = parseBody(init);
    const stars = clampInt(body.stars, 5, 1);
    const note =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.replace(/\s+/g, ' ').trim().slice(0, 80)
        : 'Мундаг хичээллээ!';
    const stuRef = doc(db, 'students_public', studentId);
    try {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(stuRef);
        if (!snap.exists()) return null;
        const cur = snap.data() as StudentPublicDoc;
        const nextParent = (cur.parentStars || 0) + stars;
        const nextTotal =
          (cur.earnedStars || 0) + (cur.teacherStars || 0) + nextParent;
        const nextGifts: StarGiftItem[] = [
          {
            id: crypto.randomUUID(),
            fromRole: 'parent' as const,
            stars,
            note,
            timestamp: new Date().toISOString(),
          },
          ...(cur.starGifts || []),
        ].slice(0, 20);
        tx.update(stuRef, {
          parentStars: nextParent,
          totalStarsEarned: nextTotal,
          starGifts: nextGifts,
          updatedAt: serverTimestamp(),
        });
        return {
          ...cur,
          parentStars: nextParent,
          totalStarsEarned: nextTotal,
          starGifts: nextGifts,
        };
      });
      if (!updated) return jsonResponse({ error: 'Олдсонгүй.' }, 404);
      const config = await readClassroomConfig();
      return jsonResponse({
        report: toParentReport(updated, config.dailyAssignment),
      });
    } catch (err) {
      maybeReportFirestoreError(
        err,
        OperationType.UPDATE,
        `students_public/${studentId}`
      );
      return jsonResponse({ error: 'Од өгөхөд алдаа гарлаа.' }, 500);
    }
  }

  if (pathname === '/api/parent/credentials' && m === 'POST') {
    return jsonResponse(
      {
        error:
          'Эцэг эхийн нэвтрэх дугаар, нууц үгийг багшийн самбараас шинэчилнэ үү.',
      },
      403
    );
  }

  // ---- Teacher routes (require verified Firebase Google Sign-In) ----
  if (pathname === '/api/teacher/status' && m === 'GET') {
    return jsonResponse({
      configured: true,
      managedByEnv: false,
      storageMode: 'firestore',
      primaryEmail: PRIMARY_TEACHER_EMAIL,
    });
  }

  if (pathname.startsWith('/api/teacher/')) {
    if (!hasTeacherSession()) {
      return jsonResponse(
        { error: 'Багшийн Google эрхээр нэвтэрнэ үү.' },
        401
      );
    }

    if (pathname === '/api/teacher/students' && m === 'GET') {
      try {
        const data = await readTeacherData();
        return jsonResponse({
          students: data.students,
          dailyAssignment: data.dailyAssignment,
          classStarGoal: data.classStarGoal,
          lessonRatings: data.lessonRatings,
          lessonRatingSummary: data.lessonRatingSummary,
          storageMode: 'firestore',
        });
      } catch (err) {
        if (isPermissionError(err)) {
          return jsonResponse(
            {
              error: `Энэ Google хаяг (${auth.currentUser?.email}) багшийн эрхгүй байна. ${PRIMARY_TEACHER_EMAIL} хаягаар нэвтэрнэ үү.`,
            },
            403
          );
        }
        console.error('[classroomCloud] readTeacherData failed:', err);
        const code =
          err && typeof err === 'object' && 'code' in err
            ? ` (${String((err as { code?: unknown }).code)})`
            : '';
        return jsonResponse(
          { error: `Сурагчдын мэдээлэл ачаалахад алдаа гарлаа${code}.` },
          500
        );
      }
    }

    if (pathname === '/api/teacher/roster' && m === 'POST') {
      const body = parseBody(init);
      const rawText = typeof body.rawText === 'string' ? body.rawText : '';
      const lines = rawText
        .split(/[\r\n,;]+/)
        .map((line) =>
          line.replace(/^\s*\d+\s*[.)\-:]\s*/, '').replace(/\s+/g, ' ').trim()
        )
        .filter((line) => line.length >= 2);
      if (lines.length === 0) {
        return jsonResponse(
          { error: 'Дор хаяж нэг сурагчийн нэр бичнэ үү.' },
          400
        );
      }
      try {
        const { restoredCount, skippedCount } = await restoreStudentsToFirestore(
          { students: lines.map((name) => ({ name })) }
        );
        const refreshed = await readTeacherData();
        return jsonResponse({
          addedCount: restoredCount,
          skippedCount,
          students: refreshed.students,
        });
      } catch {
        return jsonResponse({ error: 'Сурагч нэмэхэд алдаа гарлаа.' }, 500);
      }
    }

    if (pathname === '/api/teacher/assignment' && m === 'POST') {
      const body = parseBody(init);
      const tables = sanitizeTables(body.tables);
      const title =
        typeof body.title === 'string'
          ? body.title.replace(/\s+/g, ' ').trim().slice(0, 120)
          : '';
      const classStarGoal = clampInt(body.classStarGoal, 100000, 10) || 500;
      const dailyAssignment: DailyAssignment | null =
        tables.length > 0
          ? { tables, title, updatedAt: new Date().toISOString() }
          : null;
      try {
        await setDoc(doc(db, 'classroom_config', 'main'), {
          dailyAssignment,
          classStarGoal,
          updatedAt: serverTimestamp(),
        });
        return jsonResponse({ ok: true, dailyAssignment, classStarGoal });
      } catch (err) {
        maybeReportFirestoreError(
          err,
          OperationType.WRITE,
          'classroom_config/main'
        );
        return jsonResponse(
          { error: 'Даалгавар хадгалахад алдаа гарлаа.' },
          500
        );
      }
    }

    if (pathname === '/api/teacher/backup' && m === 'GET') {
      try {
        const data = await readTeacherData();
        return jsonResponse({
          version: 1,
          exportedAt: new Date().toISOString(),
          dailyAssignment: data.dailyAssignment,
          classStarGoal: data.classStarGoal,
          lessonRatings: data.lessonRatings,
          students: data.students,
        });
      } catch {
        return jsonResponse(
          { error: 'Нөөц файл бэлтгэхэд алдаа гарлаа.' },
          500
        );
      }
    }

    if (pathname === '/api/teacher/backup/restore' && m === 'POST') {
      const body = parseBody(init);
      try {
        const result = await restoreStudentsToFirestore({
          students: Array.isArray(body.students) ? body.students : [],
          dailyAssignment: body.dailyAssignment,
          classStarGoal: body.classStarGoal,
        });
        const refreshed = await readTeacherData();
        return jsonResponse({
          ok: true,
          ...result,
          students: refreshed.students,
          dailyAssignment: refreshed.dailyAssignment,
          classStarGoal: refreshed.classStarGoal,
        });
      } catch (err) {
        return jsonResponse(
          {
            error:
              err instanceof Error
                ? err.message
                : 'Нөөц сэргээхэд алдаа гарлаа.',
          },
          400
        );
      }
    }

    if (pathname === '/api/teacher/parent-phones' && m === 'POST') {
      const body = parseBody(init);
      const entries = Array.isArray(body.entries) ? body.entries : [];
      const passwordMode =
        body.passwordMode === 'shared' ? 'shared' : 'last4';
      const sharedPassword =
        typeof body.sharedPassword === 'string'
          ? body.sharedPassword.trim()
          : '';
      try {
        const data = await readTeacherData();
        let updatedCount = 0;
        const batch = writeBatch(db);
        for (const item of entries) {
          if (!item || typeof item !== 'object') continue;
          const o = item as Record<string, unknown>;
          const id = typeof o.studentId === 'string' ? o.studentId.trim() : '';
          const phone = normalizeLogin(o.phone || o.parentLogin);
          const priv = data.privMap.get(id);
          if (!priv || !isValidLogin(phone)) continue;
          const pw =
            passwordMode === 'shared' && sharedPassword.length >= 4
              ? sharedPassword
              : phone.slice(-4);
          if (pw.length < 4) continue;
          const credHash = await parentCredHash(phone, pw);
          batch.set(doc(db, 'parent_code_index', credHash), {
            studentId: id,
            kind: 'cred',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'students_private', id), {
            parentLogin: phone,
            hasParentPassword: true,
            updatedAt: serverTimestamp(),
          });
          updatedCount += 1;
        }
        if (updatedCount > 0) await batch.commit();
        const refreshed = await readTeacherData();
        return jsonResponse({ updatedCount, students: refreshed.students });
      } catch {
        return jsonResponse(
          { error: 'Эцэг эхийн дугаар хадгалахад алдаа гарлаа.' },
          500
        );
      }
    }

    const awardMatch = pathname.match(
      /^\/api\/teacher\/students\/([^/]+)\/award-stars$/
    );
    if (awardMatch && m === 'POST') {
      const studentId = decodeURIComponent(awardMatch[1]);
      const body = parseBody(init);
      const stars = clampInt(body.stars, 10, 1);
      const note =
        typeof body.note === 'string' && body.note.trim()
          ? body.note.replace(/\s+/g, ' ').trim().slice(0, 80)
          : 'Багшийн урамшуулал!';
      const stuRef = doc(db, 'students_public', studentId);
      try {
        const updatedPub = await runTransaction(db, async (tx) => {
          const snap = await tx.get(stuRef);
          if (!snap.exists()) return null;
          const cur = snap.data() as StudentPublicDoc;
          const nextTeacher = (cur.teacherStars || 0) + stars;
          const nextTotal =
            (cur.earnedStars || 0) + nextTeacher + (cur.parentStars || 0);
          const nextGifts: StarGiftItem[] = [
            {
              id: crypto.randomUUID(),
              fromRole: 'teacher' as const,
              stars,
              note,
              timestamp: new Date().toISOString(),
            },
            ...(cur.starGifts || []),
          ].slice(0, 20);
          tx.update(stuRef, {
            teacherStars: nextTeacher,
            totalStarsEarned: nextTotal,
            starGifts: nextGifts,
            updatedAt: serverTimestamp(),
          });
          return {
            ...cur,
            teacherStars: nextTeacher,
            totalStarsEarned: nextTotal,
            starGifts: nextGifts,
          };
        });
        if (!updatedPub) return jsonResponse({ error: 'Олдсонгүй.' }, 404);
        const privSnap = await getDoc(doc(db, 'students_private', studentId));
        return jsonResponse({
          student: toTeacherStudent(
            updatedPub,
            privSnap.exists() ? (privSnap.data() as StudentPrivateDoc) : undefined
          ),
        });
      } catch (err) {
        maybeReportFirestoreError(
          err,
          OperationType.UPDATE,
          `students_public/${studentId}`
        );
        return jsonResponse({ error: 'Од өгөхөд алдаа гарлаа.' }, 500);
      }
    }

    const setStarsMatch = pathname.match(
      /^\/api\/teacher\/students\/([^/]+)\/set-stars$/
    );
    if (setStarsMatch && m === 'POST') {
      const studentId = decodeURIComponent(setStarsMatch[1]);
      const body = parseBody(init);
      const rawDateStr =
        typeof body.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateStr)
          ? body.dateStr
          : getTodayDateStr();
      const hasDayStars =
        body.dayStars !== undefined &&
        body.dayStars !== null &&
        Number.isFinite(Number(body.dayStars));
      const hasEarnedStars =
        body.earnedStars !== undefined &&
        body.earnedStars !== null &&
        Number.isFinite(Number(body.earnedStars));
      if (!hasDayStars && !hasEarnedStars) {
        return jsonResponse({ error: 'Одны тоо буруу байна.' }, 400);
      }
      const stuRef = doc(db, 'students_public', studentId);

      const executeUpdate = () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(stuRef);
          if (!snap.exists()) return null;
          const cur = snap.data() as StudentPublicDoc;
          const prevEarned = Math.max(0, Math.floor(cur.earnedStars || 0));
          const nextDaily = sanitizeDailyStats(cur.dailyStats);

          let desiredEarned: number;
          if (hasDayStars) {
            const desiredDay = clampInt(Number(body.dayStars), 5000, 0);
            const curEntry = nextDaily[rawDateStr] || {
              correct: 0,
              wrong: 0,
              stars: 0,
              games: 0,
              assignmentCorrect: 0,
            };
            const diff = desiredDay - curEntry.stars;
            nextDaily[rawDateStr] = {
              ...curEntry,
              stars: desiredDay,
            };
            desiredEarned = hasEarnedStars
              ? clampInt(Number(body.earnedStars), 50000, 0)
              : clampInt(prevEarned + diff, 50000, 0);
            if (nextDaily[rawDateStr].stars > desiredEarned) {
              desiredEarned = nextDaily[rawDateStr].stars;
            }
          } else {
            desiredEarned = clampInt(Number(body.earnedStars), 50000, 0);
            const removedExcess = Math.max(0, prevEarned - desiredEarned);
            if (removedExcess > 0) {
              let remainingToTrim = removedExcess;
              const descDays = Array.from(
                new Set([rawDateStr, ...Object.keys(nextDaily).sort().reverse()])
              );
              for (const dKey of descDays) {
                if (remainingToTrim <= 0) break;
                const entry = nextDaily[dKey];
                if (entry && entry.stars > 0) {
                  const trim = Math.min(entry.stars, remainingToTrim);
                  nextDaily[dKey] = {
                    ...entry,
                    stars: Math.max(0, entry.stars - trim),
                  };
                  remainingToTrim -= trim;
                }
              }
            }
            if (nextDaily[rawDateStr] && nextDaily[rawDateStr].stars > desiredEarned) {
              nextDaily[rawDateStr] = {
                ...nextDaily[rawDateStr],
                stars: desiredEarned,
              };
            }
          }

          const nextTeacher = Math.max(0, Math.floor(cur.teacherStars || 0));
          const nextParent = Math.max(0, Math.floor(cur.parentStars || 0));
          const nextTotal = desiredEarned + nextTeacher + nextParent;

          tx.update(stuRef, {
            earnedStars: desiredEarned,
            teacherStars: nextTeacher,
            parentStars: nextParent,
            totalStarsEarned: nextTotal,
            dailyStats: nextDaily,
            updatedAt: serverTimestamp(),
          });
          return {
            ...cur,
            earnedStars: desiredEarned,
            teacherStars: nextTeacher,
            parentStars: nextParent,
            totalStarsEarned: nextTotal,
            dailyStats: nextDaily,
          };
        });

      try {
        let updatedPub: StudentPublicDoc | null;
        try {
          updatedPub = await executeUpdate();
        } catch (firstErr) {
          if (isPermissionError(firstErr) && auth.currentUser) {
            await auth.currentUser.getIdToken(true);
            updatedPub = await executeUpdate();
          } else {
            throw firstErr;
          }
        }
        if (!updatedPub) return jsonResponse({ error: 'Сурагч олдсонгүй.' }, 404);
        const privSnap = await getDoc(doc(db, 'students_private', studentId));
        return jsonResponse({
          student: toTeacherStudent(
            updatedPub,
            privSnap.exists() ? (privSnap.data() as StudentPrivateDoc) : undefined
          ),
        });
      } catch (err) {
        maybeReportFirestoreError(
          err,
          OperationType.UPDATE,
          `students_public/${studentId}`
        );
        if (isPermissionError(err)) {
          return jsonResponse(
            {
              error:
                'Багшийн Google эрх баталгаажаагүй байна. Багшийн самбараас гараад дахин нэвтэрнэ үү.',
            },
            403
          );
        }
        return jsonResponse({ error: 'Од шинэчлэхэд алдаа гарлаа.' }, 500);
      }
    }

    const credMatch = pathname.match(
      /^\/api\/teacher\/students\/([^/]+)\/credentials$/
    );
    if (credMatch && (m === 'PATCH' || m === 'POST')) {
      const studentId = decodeURIComponent(credMatch[1]);
      const body = parseBody(init);
      try {
        const data = await readTeacherData();
        const priv = data.privMap.get(studentId);
        const pubSnap = await getDoc(doc(db, 'students_public', studentId));
        if (!priv || !pubSnap.exists()) {
          return jsonResponse({ error: 'Сурагч олдсонгүй.' }, 404);
        }
        const batch = writeBatch(db);
        let nextStudentCode = priv.studentCode;
        let nextParentLogin = priv.parentLogin;
        let nextHasParentPw = priv.hasParentPassword;

        if (typeof body.studentCode === 'string' && body.studentCode.trim()) {
          const cleaned = body.studentCode.trim();
          if (!/^\d{4,8}$/.test(cleaned)) {
            return jsonResponse(
              { error: 'Сурагчийн код 4–8 оронтой тоо байх ёстой.' },
              400
            );
          }
          const collision = data.students.some(
            (s) => s.id !== studentId && (s.studentCode === cleaned || s.parentCode === cleaned)
          );
          if (collision) {
            return jsonResponse(
              { error: 'Энэ код өөр сурагчид бүртгэгдсэн байна.' },
              409
            );
          }
          if (cleaned !== priv.studentCode) {
            const oldHash = await studentCodeHash(priv.studentCode);
            const newHash = await studentCodeHash(cleaned);
            batch.delete(doc(db, 'student_code_index', oldHash));
            batch.set(doc(db, 'student_code_index', newHash), {
              studentId,
              kind: 'code',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            nextStudentCode = cleaned;
          }
        }

        if (typeof body.parentLogin === 'string') {
          const cleanedLogin = normalizeLogin(body.parentLogin);
          nextParentLogin = cleanedLogin && isValidLogin(cleanedLogin) ? cleanedLogin : null;
        }
        if (typeof body.parentPassword === 'string' && body.parentPassword.trim()) {
          const pw = body.parentPassword.trim();
          if (!nextParentLogin) {
            return jsonResponse(
              { error: 'Эцэг эхийн утас эсвэл нэвтрэх нэр оруулна уу.' },
              400
            );
          }
          const pCredHash = await parentCredHash(nextParentLogin, pw);
          batch.set(doc(db, 'parent_code_index', pCredHash), {
            studentId,
            kind: 'cred',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          nextHasParentPw = true;
        }

        batch.update(doc(db, 'students_private', studentId), {
          studentCode: nextStudentCode,
          parentLogin: nextParentLogin,
          hasParentPassword: nextHasParentPw,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        return jsonResponse({
          student: toTeacherStudent(pubSnap.data() as StudentPublicDoc, {
            ...priv,
            studentCode: nextStudentCode,
            parentLogin: nextParentLogin,
            hasParentPassword: nextHasParentPw,
          }),
        });
      } catch {
        return jsonResponse(
          { error: 'Нэвтрэх мэдээлэл шинэчлэхэд алдаа гарлаа.' },
          500
        );
      }
    }

    const regenMatch = pathname.match(
      /^\/api\/teacher\/students\/([^/]+)\/regenerate-codes$/
    );
    if (regenMatch && m === 'POST') {
      const studentId = decodeURIComponent(regenMatch[1]);
      try {
        const data = await readTeacherData();
        const priv = data.privMap.get(studentId);
        const pubSnap = await getDoc(doc(db, 'students_public', studentId));
        if (!priv || !pubSnap.exists()) {
          return jsonResponse({ error: 'Сурагч олдсонгүй.' }, 404);
        }
        const used = new Set<string>();
        for (const s of data.students) {
          if (s.studentCode) used.add(s.studentCode);
          if (s.parentCode) used.add(s.parentCode);
        }
        const newStudentCode = generateUniqueDigits(4, used);
        const newParentCode = generateUniqueDigits(5, used);
        const [oldSH, newSH, oldPH, newPH] = await Promise.all([
          studentCodeHash(priv.studentCode),
          studentCodeHash(newStudentCode),
          parentCodeHash(priv.parentCode),
          parentCodeHash(newParentCode),
        ]);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'student_code_index', oldSH));
        batch.delete(doc(db, 'parent_code_index', oldPH));
        batch.set(doc(db, 'student_code_index', newSH), {
          studentId,
          kind: 'code',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'parent_code_index', newPH), {
          studentId,
          kind: 'code',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'students_private', studentId), {
          studentCode: newStudentCode,
          parentCode: newParentCode,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return jsonResponse({
          student: toTeacherStudent(pubSnap.data() as StudentPublicDoc, {
            ...priv,
            studentCode: newStudentCode,
            parentCode: newParentCode,
          }),
        });
      } catch {
        return jsonResponse({ error: 'Код шинэчлэхэд алдаа гарлаа.' }, 500);
      }
    }

    if (pathname === '/api/teacher/clear-mistakes' && m === 'POST') {
      const body = parseBody(init);
      const targetStudentId =
        typeof body.studentId === 'string' && body.studentId.trim()
          ? body.studentId.trim()
          : null;
      try {
        const pubList = targetStudentId
          ? await getDoc(doc(db, 'students_public', targetStudentId)).then(
              (s) => (s.exists() ? [s.data() as StudentPublicDoc] : [])
            )
          : await readPublicStudents();

        const toClear = pubList.filter(
          (s) =>
            Object.keys(s.mistakeCounts || {}).length > 0 ||
            Object.keys(s.mistakeHistory || {}).length > 0 ||
            Object.keys(s.taskMistakeCounts || {}).length > 0 ||
            (s.recentMistakes || []).length > 0 ||
            (s.assignmentProgress?.wrongCount || 0) > 0 ||
            Object.values(s.dailyStats || {}).some((d) => (d.wrong || 0) > 0)
        );

        for (let i = 0; i < toClear.length; i += 350) {
          const chunk = toClear.slice(i, i + 350);
          const batch = writeBatch(db);
          for (const stu of chunk) {
            const cleanedDaily: Record<string, DailyStatEntry> = {};
            for (const [dKey, entry] of Object.entries(sanitizeDailyStats(stu.dailyStats))) {
              cleanedDaily[dKey] = { ...entry, wrong: 0 };
            }
            const updatePayload: Record<string, unknown> = {
              mistakeCounts: {},
              mistakeHistory: {},
              taskMistakeCounts: {},
              recentMistakes: [],
              dailyStats: cleanedDaily,
              updatedAt: serverTimestamp(),
            };
            if (stu.assignmentProgress && stu.assignmentProgress.wrongCount > 0) {
              updatePayload.assignmentProgress = {
                ...stu.assignmentProgress,
                wrongCount: 0,
              };
            }
            batch.update(doc(db, 'students_public', stu.id), updatePayload);
          }
          await batch.commit();
        }

        const refreshed = await readTeacherData();
        return jsonResponse({
          ok: true,
          clearedCount: toClear.length,
          students: refreshed.students,
        });
      } catch (err) {
        maybeReportFirestoreError(
          err,
          OperationType.UPDATE,
          targetStudentId ? `students_public/${targetStudentId}` : 'students_public'
        );
        return jsonResponse(
          { error: 'Алдааг цэвэрлэхэд алдаа гарлаа.' },
          500
        );
      }
    }

    if (pathname === '/api/teacher/rebalance-inflated-stars' && m === 'POST') {
      const executeRebalance = async () => {
        const pubList = await readPublicStudents();
        const updates: Array<{
          id: string;
          earnedStars: number;
          teacherStars: number;
          parentStars: number;
          totalStarsEarned: number;
          dailyStats: Record<string, DailyStatEntry>;
        }> = [];

        for (const stu of pubList) {
          const curEarned = Math.max(0, Math.floor(stu.earnedStars || 0));
          const fairMax = computeFairMaxEarnedStars(stu);
          const nextDaily = sanitizeDailyStats(stu.dailyStats);
          let dailyChanged = false;
          let trimmedFromDays = 0;

          for (const [dKey, entry] of Object.entries(nextDaily)) {
            const dayMax = computeFairDayMaxStars(entry);
            if (entry.stars > dayMax) {
              trimmedFromDays += entry.stars - dayMax;
              nextDaily[dKey] = { ...entry, stars: dayMax };
              dailyChanged = true;
            }
          }

          let nextEarned = Math.min(
            Math.max(0, curEarned - trimmedFromDays),
            fairMax
          );
          const dayStarSum = Object.values(nextDaily).reduce(
            (sum, d) => sum + (d.stars || 0),
            0
          );
          if (dayStarSum > nextEarned && Object.keys(nextDaily).length > 0) {
            if (trimmedFromDays === 0) {
              let excess = dayStarSum - nextEarned;
              for (const dKey of Object.keys(nextDaily).sort().reverse()) {
                if (excess <= 0) break;
                const entry = nextDaily[dKey];
                if (entry.stars > 0) {
                  const trim = Math.min(entry.stars, excess);
                  nextDaily[dKey] = {
                    ...entry,
                    stars: Math.max(0, entry.stars - trim),
                  };
                  excess -= trim;
                  dailyChanged = true;
                }
              }
            } else {
              nextEarned = Math.min(fairMax, Math.max(nextEarned, dayStarSum));
            }
          }

          if (nextEarned !== curEarned || dailyChanged) {
            const teacherStars = Math.max(0, Math.floor(stu.teacherStars || 0));
            const parentStars = Math.max(0, Math.floor(stu.parentStars || 0));
            updates.push({
              id: stu.id,
              earnedStars: nextEarned,
              teacherStars,
              parentStars,
              totalStarsEarned: nextEarned + teacherStars + parentStars,
              dailyStats: nextDaily,
            });
          }
        }

        for (let i = 0; i < updates.length; i += 350) {
          const chunk = updates.slice(i, i + 350);
          const batch = writeBatch(db);
          for (const u of chunk) {
            batch.update(doc(db, 'students_public', u.id), {
              earnedStars: u.earnedStars,
              teacherStars: u.teacherStars,
              parentStars: u.parentStars,
              totalStarsEarned: u.totalStarsEarned,
              dailyStats: u.dailyStats,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        return updates.length;
      };

      try {
        let fixedCount: number;
        try {
          fixedCount = await executeRebalance();
        } catch (firstErr) {
          if (isPermissionError(firstErr) && auth.currentUser) {
            await auth.currentUser.getIdToken(true);
            fixedCount = await executeRebalance();
          } else {
            throw firstErr;
          }
        }
        const refreshed = await readTeacherData();
        return jsonResponse({
          ok: true,
          fixedCount,
          students: refreshed.students,
        });
      } catch (err) {
        maybeReportFirestoreError(err, OperationType.UPDATE, 'students_public');
        if (isPermissionError(err)) {
          return jsonResponse(
            {
              error:
                'Багшийн Google эрх баталгаажаагүй байна. Багшийн самбараас гараад дахин нэвтэрнэ үү.',
            },
            403
          );
        }
        return jsonResponse(
          { error: 'Илүү одыг тэгшлэхэд алдаа гарлаа.' },
          500
        );
      }
    }

    const delMatch = pathname.match(/^\/api\/teacher\/students\/([^/]+)$/);
    if (delMatch && m === 'DELETE') {
      const studentId = decodeURIComponent(delMatch[1]);
      try {
        const privSnap = await getDoc(doc(db, 'students_private', studentId));
        const batch = writeBatch(db);
        batch.delete(doc(db, 'students_public', studentId));
        batch.delete(doc(db, 'students_private', studentId));
        if (privSnap.exists()) {
          const priv = privSnap.data() as StudentPrivateDoc;
          if (priv.studentCode) {
            batch.delete(
              doc(db, 'student_code_index', await studentCodeHash(priv.studentCode))
            );
          }
          if (priv.parentCode) {
            batch.delete(
              doc(db, 'parent_code_index', await parentCodeHash(priv.parentCode))
            );
          }
        }
        await batch.commit();
        return jsonResponse({ ok: true });
      } catch (err) {
        maybeReportFirestoreError(
          err,
          OperationType.DELETE,
          `students_public/${studentId}`
        );
        return jsonResponse({ error: 'Устгахад алдаа гарлаа.' }, 500);
      }
    }
  }

  return null;
}

export async function cloudFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (
      parsed.origin === window.location.origin &&
      parsed.pathname.startsWith('/api/')
    ) {
      const method =
        init?.method ||
        (typeof input !== 'string' && !(input instanceof URL)
          ? input.method
          : 'GET');
      const handled = await handleCloudApi(parsed.pathname, method, init);
      if (handled) return handled;
    }
  } catch {
    // Fall through to native window.fetch
  }
  return window.fetch(input, init);
}
