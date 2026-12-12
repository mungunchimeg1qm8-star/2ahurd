import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : path.resolve(__dirname, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'classroom.json');
const SECRET_FILE = path.resolve(DATA_DIR, '.signing-secret');
const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

const isLocalDatabaseUrl =
  DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1');

const pgPool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: isLocalDatabaseUrl ? false : { rejectUnauthorized: false },
      max: 5,
    })
  : null;

let pgInitPromise: Promise<void> | null = null;

async function ensurePgSchema(): Promise<void> {
  if (!pgPool) return;
  if (!pgInitPromise) {
    pgInitPromise = pgPool
      .query(
        `CREATE TABLE IF NOT EXISTS classroom_state (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`
      )
      .then(() => undefined)
      .catch((err) => {
        pgInitPromise = null;
        throw err;
      });
  }
  await pgInitPromise;
}

function loadOrCreateSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    fsSync.mkdirSync(DATA_DIR, { recursive: true });
    if (fsSync.existsSync(SECRET_FILE)) {
      const existing = fsSync.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fsSync.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

let SIGNING_SECRET = loadOrCreateSigningSecret();

async function resolvePersistentSigningSecret(): Promise<void> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return;
  }
  if (!pgPool) return;
  try {
    await ensurePgSchema();
    const res = await pgPool.query<{ payload: { secret?: string } }>(
      'SELECT payload FROM classroom_state WHERE id = $1',
      ['signing_secret']
    );
    const existing = res.rows[0]?.payload?.secret;
    if (typeof existing === 'string' && existing.length >= 32) {
      SIGNING_SECRET = existing;
      return;
    }
    await pgPool.query(
      `INSERT INTO classroom_state (id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      ['signing_secret', JSON.stringify({ secret: SIGNING_SECRET })]
    );
    const reread = await pgPool.query<{ payload: { secret?: string } }>(
      'SELECT payload FROM classroom_state WHERE id = $1',
      ['signing_secret']
    );
    const saved = reread.rows[0]?.payload?.secret;
    if (typeof saved === 'string' && saved.length >= 32) {
      SIGNING_SECRET = saved;
    }
  } catch {
    // Keep file/in-memory secret if DB secret lookup fails
  }
}

interface ActivityItem {
  id: string;
  text: string;
  timestamp: string;
}

interface StarGift {
  id: string;
  fromRole: 'teacher' | 'parent';
  stars: number;
  note: string;
  timestamp: string;
}

interface DailyAssignment {
  tables: number[];
  title: string;
  updatedAt: string;
}

interface MistakeLogItem {
  id: string;
  fact: string;
  expected: string;
  given: string;
  mode: 'practice' | 'quiz';
  taskKey?: string;
  taskLabel?: string;
  timestamp: string;
}

interface AssignmentProgress {
  assignmentUpdatedAt: string;
  correctCount: number;
  wrongCount: number;
  tablesSolved: Record<string, number>;
}

interface DailyStatEntry {
  correct: number;
  wrong: number;
  stars: number;
  games: number;
  assignmentCorrect: number;
}

interface StudentRecord {
  id: string;
  name: string;
  studentCode: string;
  parentCode: string;
  studentLogin: string | null;
  studentPasswordHash: string | null;
  parentLogin: string | null;
  parentPasswordHash: string | null;
  tokenHash: string;
  sessionTokenHashes?: string[];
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
  dailyStats?: Record<string, DailyStatEntry>;
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars: number;
  teacherStars: number;
  parentStars: number;
  totalStarsEarned: number;
  starGifts: StarGift[];
  wishNote?: string;
  gamesPlayed: number;
  lastActivity: string;
  recentActivities: ActivityItem[];
  updatedAt: string;
  createdAt: string;
}

interface LessonRatingRecord {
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

interface ClassroomStore {
  teacherPasscodeHash: string | null;
  dailyAssignment: DailyAssignment | null;
  classStarGoal: number;
  students: Record<string, StudentRecord>;
  lessonRatings: LessonRatingRecord[];
}

let writeQueue: Promise<void> = Promise.resolve();
let storeMutationQueue: Promise<void> = Promise.resolve();

function withStoreMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = storeMutationQueue.then(fn, fn);
  storeMutationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// In-memory rate limit tracker for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(req: Request, bucket: string): boolean {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) {
    return false;
  }
  entry.count += 1;
  return true;
}

function clearLoginRateLimit(req: Request, bucket: string): void {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  loginAttempts.delete(`${bucket}:${ip}`);
}

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

function collectUsedCodes(store: ClassroomStore): Set<string> {
  const used = new Set<string>();
  for (const s of Object.values(store.students)) {
    if (s.studentCode) used.add(s.studentCode);
    if (s.parentCode) used.add(s.parentCode);
  }
  return used;
}

function generateUniqueDigits(digits: number, used: Set<string>): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  for (let i = 0; i < 200; i++) {
    const code = String(crypto.randomInt(min, max));
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
  }
  const fallback = String(crypto.randomInt(min * 10, max * 10));
  used.add(fallback);
  return fallback;
}

function normalizeStore(parsed: Partial<ClassroomStore>): {
  store: ClassroomStore;
  mutated: boolean;
} {
  const store: ClassroomStore = {
    teacherPasscodeHash:
      typeof parsed.teacherPasscodeHash === 'string'
        ? parsed.teacherPasscodeHash
        : null,
    dailyAssignment:
      parsed.dailyAssignment &&
      typeof parsed.dailyAssignment === 'object' &&
      Array.isArray(parsed.dailyAssignment.tables)
        ? {
            tables: sanitizeCompletedTables(parsed.dailyAssignment.tables),
            title:
              typeof parsed.dailyAssignment.title === 'string'
                ? parsed.dailyAssignment.title.slice(0, 80)
                : '',
            updatedAt:
              typeof parsed.dailyAssignment.updatedAt === 'string'
                ? parsed.dailyAssignment.updatedAt
                : new Date().toISOString(),
          }
        : null,
    classStarGoal:
      typeof parsed.classStarGoal === 'number' &&
      Number.isFinite(parsed.classStarGoal) &&
      parsed.classStarGoal >= 50
        ? Math.min(Math.floor(parsed.classStarGoal), 50000)
        : 500,
    students:
      parsed.students && typeof parsed.students === 'object'
        ? parsed.students
        : {},
    lessonRatings: sanitizeLessonRatings(parsed.lessonRatings),
  };

  let mutated = false;
  const used = collectUsedCodes(store);
  for (const student of Object.values(store.students)) {
    if (!student.studentCode) {
      student.studentCode = generateUniqueDigits(4, used);
      mutated = true;
    }
    if (!student.parentCode) {
      student.parentCode = generateUniqueDigits(5, used);
      mutated = true;
    }
    if (typeof student.studentLogin !== 'string') {
      student.studentLogin = null;
    }
    if (typeof student.studentPasswordHash !== 'string') {
      student.studentPasswordHash = null;
    }
    if (typeof student.parentLogin !== 'string') {
      student.parentLogin = null;
    }
    if (typeof student.parentPasswordHash !== 'string') {
      student.parentPasswordHash = null;
    }
    student.avatarId = sanitizeAvatarId(student.avatarId);
    student.verifiedTables = sanitizeCompletedTables(student.verifiedTables);
    if (typeof student.teacherStars !== 'number') {
      student.teacherStars = 0;
    }
    if (typeof student.parentStars !== 'number') {
      student.parentStars = 0;
    }
    if (typeof student.earnedStars !== 'number') {
      student.earnedStars = Math.max(
        0,
        (student.totalStarsEarned || 0) - student.teacherStars - student.parentStars
      );
    }
    student.totalStarsEarned =
      student.earnedStars + student.teacherStars + student.parentStars;
    if (!Array.isArray(student.starGifts)) {
      student.starGifts = [];
    }
    student.wishNote = sanitizeWishNote(student.wishNote);
    student.missionCompletions = sanitizeMissionCompletions(
      student.missionCompletions
    );
    student.mistakeCounts = sanitizeMistakeCounts(student.mistakeCounts);
    student.mistakeHistory = sanitizeMistakeCounts(
      student.mistakeHistory || student.mistakeCounts
    );
    student.taskMistakeCounts = sanitizeTaskMistakeCounts(
      student.taskMistakeCounts
    );
    student.recentMistakes = sanitizeRecentMistakes(student.recentMistakes);
    student.assignmentProgress = sanitizeAssignmentProgress(
      student.assignmentProgress
    );
    student.activeDays = sanitizeActiveDays(student.activeDays);
    student.dailyStats = sanitizeDailyStats(student.dailyStats);
  }

  return { store, mutated };
}

function emptyStore(): ClassroomStore {
  return {
    teacherPasscodeHash: null,
    dailyAssignment: null,
    classStarGoal: 500,
    students: {},
    lessonRatings: [],
  };
}

function sanitizeLessonRatings(raw: unknown): LessonRatingRecord[] {
  if (!Array.isArray(raw)) return [];
  const result: LessonRatingRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const stars = Math.min(5, Math.max(1, clampNonNegInt(obj.stars, 5)));
    if (typeof obj.stars !== 'number' || obj.stars < 1 || obj.stars > 5) continue;
    const lessonKey =
      typeof obj.lessonKey === 'string'
        ? obj.lessonKey.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 32)
        : '';
    const lessonLabel =
      typeof obj.lessonLabel === 'string'
        ? obj.lessonLabel.replace(/\s+/g, ' ').trim().slice(0, 60)
        : '';
    if (!lessonKey || !lessonLabel) continue;
    result.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : crypto.randomUUID(),
      studentId:
        typeof obj.studentId === 'string' && obj.studentId.trim()
          ? obj.studentId.trim().slice(0, 64)
          : null,
      studentName: sanitizeName(obj.studentName) || 'Сурагч',
      avatarId: sanitizeAvatarId(obj.avatarId),
      lessonKey,
      lessonLabel,
      stars,
      comment:
        typeof obj.comment === 'string'
          ? obj.comment.replace(/\s+/g, ' ').trim().slice(0, 120)
          : '',
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt.trim().slice(0, 40)
          : new Date().toISOString(),
    });
    if (result.length >= 200) break;
  }
  return result.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function summarizeLessonRatings(ratings: LessonRatingRecord[]) {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  if (ratings.length === 0) {
    return { average: 0, totalCount: 0, distribution };
  }
  let sum = 0;
  for (const r of ratings) {
    const s = Math.min(5, Math.max(1, Math.round(r.stars))) as 1 | 2 | 3 | 4 | 5;
    distribution[s] += 1;
    sum += s;
  }
  return {
    average: Math.round((sum / ratings.length) * 10) / 10,
    totalCount: ratings.length,
    distribution,
  };
}

async function readStore(): Promise<ClassroomStore> {
  if (pgPool) {
    await ensurePgSchema();
    const result = await pgPool.query<{ payload: Partial<ClassroomStore> }>(
      'SELECT payload FROM classroom_state WHERE id = $1',
      ['classroom_store']
    );
    if (result.rows.length > 0 && result.rows[0].payload) {
      const { store, mutated } = normalizeStore(result.rows[0].payload);
      if (mutated) {
        await writeStore(store);
      }
      return store;
    }

    // Optional one-time migration if classroom.json exists when PostgreSQL is brand new
    try {
      const raw = await fs.readFile(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ClassroomStore>;
      const { store } = normalizeStore(parsed);
      await writeStore(store);
      return store;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return emptyStore();
      }
      throw err;
    }
  }

  await ensureDataDir();
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ClassroomStore>;
    const { store, mutated } = normalizeStore(parsed);
    if (mutated) {
      await writeStore(store);
    }
    return store;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return emptyStore();
    }
    throw err;
  }
}

async function writeStore(store: ClassroomStore): Promise<void> {
  const task = writeQueue.then(async () => {
    if (pgPool) {
      await ensurePgSchema();
      await pgPool.query(
        `INSERT INTO classroom_state (id, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        ['classroom_store', JSON.stringify(store)]
      );
      return;
    }

    await ensureDataDir();
    const tmpFile = path.resolve(
      DATA_DIR,
      `classroom.${crypto.randomUUID()}.tmp.json`
    );
    await fs.writeFile(tmpFile, JSON.stringify(store, null, 2), 'utf8');
    await fs.rename(tmpFile, DB_FILE);
  });
  writeQueue = task.catch(() => {});
  return task;
}

function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyHashedSecret(value: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedBuf = crypto.scryptSync(value, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSignedToken(payloadObj: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedToken(
  token: string
): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as Record<string, unknown>;
    if (typeof decoded.exp !== 'number' || decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function createTeacherToken(): string {
  return createSignedToken({
    role: 'teacher',
    exp: Date.now() + 1000 * 60 * 60 * 12,
  });
}

function createParentToken(studentId: string): string {
  return createSignedToken({
    role: 'parent',
    studentId,
    exp: Date.now() + 1000 * 60 * 60 * 6,
  });
}

function requireTeacherAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Багшийн эрх шаардлагатай.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const decoded = verifySignedToken(token);
  if (!decoded || decoded.role !== 'teacher') {
    res.status(401).json({ error: 'Нэвтрэх эрх хүчингүй эсвэл хугацаа дууссан байна.' });
    return;
  }
  next();
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

function normalizeLoginIdentifier(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .trim();
  if (!trimmed) return '';
  // Normalize Mongolian phone formats like +976 9911-2233 or 9911-2233 -> 99112233
  const strippedPhone = trimmed.replace(/[\-().]/g, '');
  if (/^\+?976\d{8}$/.test(strippedPhone)) {
    return strippedPhone.slice(-8);
  }
  if (/^\d{8}$/.test(strippedPhone)) {
    return strippedPhone;
  }
  return trimmed.toLocaleLowerCase('mn').slice(0, 40);
}

function isValidLoginIdentifier(value: string): boolean {
  return value.length >= 2 && value.length <= 40;
}

function sanitizePasswordInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function isValidPassword(pw: string): boolean {
  return pw.length >= 4 && pw.length <= 64;
}

function sanitizeCompletedTables(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<number>();
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= 10) {
      valid.add(item);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function sanitizeTableCounts(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (let i = 1; i <= 10; i++) {
    const val = (raw as Record<string, unknown>)[String(i)];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      result[String(i)] = Math.min(Math.floor(val), 10000);
    }
  }
  return result;
}

const VALID_MISSION_IDS = [
  'easy-warmup',
  'mid-bee',
  'rocket-hard',
  'compare-quest',
  'word-quest',
  'division-quest',
] as const;

function sanitizeMissionCompletions(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const id of VALID_MISSION_IDS) {
    const val = (raw as Record<string, unknown>)[id];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      result[id] = Math.min(Math.floor(val), 10000);
    }
  }
  return result;
}

const VALID_AVATAR_IDS = new Set([
  'owl',
  'rabbit',
  'fox',
  'tiger',
  'rocket',
  'unicorn',
  'crown',
]);

function sanitizeAvatarId(raw: unknown): string {
  if (typeof raw === 'string' && VALID_AVATAR_IDS.has(raw)) {
    return raw;
  }
  return 'owl';
}

function sanitizeMistakeCounts(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const match = key.match(/^(10|[1-9])x(10|[1-9])$/);
    if (!match) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      result[key] = Math.min(Math.floor(val), 500);
    }
  }
  return result;
}

function sanitizeTaskMistakeCounts(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const validKey =
      key === 'assigned' ||
      key === 'quiz' ||
      key === 'word' ||
      key === 'division' ||
      /^mission:(easy-warmup|mid-bee|rocket-hard|compare-quest|word-quest|division-quest)$/.test(
        key
      ) ||
      /^table:(10|[1-9])$/.test(key);
    if (!validKey) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      result[key] = Math.min(Math.floor(val), 5000);
    }
  }
  return result;
}

function sanitizeRecentMistakes(raw: unknown): MistakeLogItem[] {
  if (!Array.isArray(raw)) return [];
  const items: MistakeLogItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fact = typeof obj.fact === 'string' ? obj.fact.trim().slice(0, 12) : '';
    if (!/^(10|[1-9])[x×](10|[1-9])$/.test(fact)) continue;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : crypto.randomUUID();
    const expected =
      typeof obj.expected === 'string' ? obj.expected.trim().slice(0, 20) : '';
    const given =
      typeof obj.given === 'string' ? obj.given.trim().slice(0, 20) : '';
    const mode = obj.mode === 'quiz' ? 'quiz' : 'practice';
    const taskKey =
      typeof obj.taskKey === 'string' ? obj.taskKey.trim().slice(0, 40) : undefined;
    const taskLabel =
      typeof obj.taskLabel === 'string'
        ? obj.taskLabel.replace(/\s+/g, ' ').trim().slice(0, 60)
        : undefined;
    const timestamp =
      typeof obj.timestamp === 'string' && obj.timestamp.trim()
        ? obj.timestamp.trim().slice(0, 40)
        : new Date().toISOString();
    items.push({
      id,
      fact: fact.replace('×', 'x'),
      expected,
      given,
      mode,
      ...(taskKey ? { taskKey } : {}),
      ...(taskLabel ? { taskLabel } : {}),
      timestamp,
    });
    if (items.length >= 25) break;
  }
  return items;
}

function sanitizeAssignmentProgress(raw: unknown): AssignmentProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const assignmentUpdatedAt =
    typeof obj.assignmentUpdatedAt === 'string'
      ? obj.assignmentUpdatedAt.trim().slice(0, 40)
      : '';
  if (!assignmentUpdatedAt) return null;
  return {
    assignmentUpdatedAt,
    correctCount: clampNonNegInt(obj.correctCount, 5000),
    wrongCount: clampNonNegInt(obj.wrongCount, 5000),
    tablesSolved: sanitizeTableCounts(obj.tablesSolved),
  };
}

function sanitizeActiveDays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item)) {
      valid.add(item);
    }
  }
  return Array.from(valid).sort().slice(-60);
}

function sanitizeDailyStats(raw: unknown): Record<string, DailyStatEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, DailyStatEntry]> = [];
  for (const [dateKey, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as Record<string, unknown>;
    const entry: DailyStatEntry = {
      correct: clampNonNegInt(obj.correct, 10000),
      wrong: clampNonNegInt(obj.wrong, 10000),
      stars: clampNonNegInt(obj.stars, 5000),
      games: clampNonNegInt(obj.games, 2000),
      assignmentCorrect: clampNonNegInt(obj.assignmentCorrect, 5000),
    };
    if (
      entry.correct > 0 ||
      entry.wrong > 0 ||
      entry.stars > 0 ||
      entry.games > 0 ||
      entry.assignmentCorrect > 0
    ) {
      entries.push([dateKey, entry]);
    }
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  const result: Record<string, DailyStatEntry> = {};
  for (const [k, v] of entries.slice(-30)) {
    result[k] = v;
  }
  return result;
}

function sumRecordValues(rec: Record<string, number> | undefined): number {
  if (!rec) return 0;
  let total = 0;
  for (const val of Object.values(rec)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      total += Math.floor(val);
    }
  }
  return total;
}

function summarizeClassProgress(
  students: StudentRecord[],
  dailyAssignment: DailyAssignment | null
) {
  const today = getTodayUlaanbaatar();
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
    if (count >= 8) {
      masteryCount += 1;
    } else if (count >= 1) {
      practicingCount += 1;
    } else {
      notStartedCount += 1;
    }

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
    if (hasTodayActive) {
      activeToday += 1;
    }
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

function isValidStudentToken(
  student: StudentRecord | undefined,
  rawToken: string
): boolean {
  if (!student || !rawToken) return false;
  const hashed = hashToken(rawToken);
  if (student.tokenHash === hashed) return true;
  if (
    Array.isArray(student.sessionTokenHashes) &&
    student.sessionTokenHashes.includes(hashed)
  ) {
    return true;
  }
  return false;
}

function registerStudentToken(student: StudentRecord, rawToken: string): void {
  const hashed = hashToken(rawToken);
  const existing = Array.isArray(student.sessionTokenHashes)
    ? student.sessionTokenHashes.filter((h) => typeof h === 'string' && h !== hashed)
    : student.tokenHash && student.tokenHash !== hashed
    ? [student.tokenHash]
    : [];
  student.tokenHash = hashed;
  student.sessionTokenHashes = [hashed, ...existing].slice(0, 5);
}

function getTodayUlaanbaatar(): string {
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
    // Fallback
  }
  return new Date().toISOString().slice(0, 10);
}

function clampNonNegInt(raw: unknown, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 0;
  return Math.min(Math.floor(raw), max);
}

function sanitizeActivity(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function sanitizeWishNote(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function getEnvTeacherPasscode(): string {
  let raw = (process.env.TEACHER_PASSCODE || '').trim().normalize('NFC');
  if (
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  return raw;
}

function toTeacherStudentSummary(record: StudentRecord) {
  return {
    id: record.id,
    name: record.name,
    studentCode: record.studentCode,
    parentCode: record.parentCode,
    studentLogin: record.studentLogin,
    hasStudentPassword: Boolean(record.studentPasswordHash),
    parentLogin: record.parentLogin,
    hasParentPassword: Boolean(record.parentPasswordHash),
    avatarId: record.avatarId || 'owl',
    completedTables: record.completedTables,
    verifiedTables: record.verifiedTables || [],
    tableCorrectCounts: record.tableCorrectCounts,
    missionCompletions: record.missionCompletions || {},
    mistakeCounts: record.mistakeCounts || {},
    mistakeHistory: record.mistakeHistory || record.mistakeCounts || {},
    taskMistakeCounts: record.taskMistakeCounts || {},
    recentMistakes: record.recentMistakes || [],
    assignmentProgress: record.assignmentProgress || null,
    activeDays: record.activeDays || [],
    dailyStats: sanitizeDailyStats(record.dailyStats),
    quizHighScore: record.quizHighScore,
    quizBestStreak: record.quizBestStreak,
    quizBestStars: record.quizBestStars,
    totalCorrectAnswers: record.totalCorrectAnswers,
    earnedStars: record.earnedStars,
    teacherStars: record.teacherStars,
    parentStars: record.parentStars,
    totalStarsEarned: record.totalStarsEarned,
    starGifts: record.starGifts,
    wishNote: record.wishNote || '',
    gamesPlayed: record.gamesPlayed,
    lastActivity: record.lastActivity,
    recentActivities: record.recentActivities,
    updatedAt: record.updatedAt,
    createdAt: record.createdAt,
  };
}

function toParentReport(record: StudentRecord, store?: ClassroomStore) {
  return {
    id: record.id,
    name: record.name,
    avatarId: record.avatarId || 'owl',
    parentLogin: record.parentLogin,
    hasParentPassword: Boolean(record.parentPasswordHash),
    completedTables: record.completedTables,
    verifiedTables: record.verifiedTables || [],
    tableCorrectCounts: record.tableCorrectCounts,
    missionCompletions: record.missionCompletions || {},
    mistakeCounts: record.mistakeCounts || {},
    mistakeHistory: record.mistakeHistory || record.mistakeCounts || {},
    taskMistakeCounts: record.taskMistakeCounts || {},
    recentMistakes: (record.recentMistakes || []).slice(0, 12),
    assignmentProgress: record.assignmentProgress || null,
    activeDays: record.activeDays || [],
    quizHighScore: record.quizHighScore,
    quizBestStreak: record.quizBestStreak,
    totalCorrectAnswers: record.totalCorrectAnswers,
    earnedStars: record.earnedStars,
    teacherStars: record.teacherStars,
    parentStars: record.parentStars,
    totalStarsEarned: record.totalStarsEarned,
    starGifts: record.starGifts,
    wishNote: record.wishNote || '',
    gamesPlayed: record.gamesPlayed,
    lastActivity: record.lastActivity,
    recentActivities: (record.recentActivities || []).slice(0, 12),
    dailyAssignment: store?.dailyAssignment || null,
    updatedAt: record.updatedAt,
  };
}

async function createApp() {
  await resolvePersistentSigningSecret();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, storage: pgPool ? 'postgres' : 'file' });
  });

  // Public non-PII class overview: daily homework assignment, class goal, top 5 star collectors
  app.get('/api/class/overview', async (_req: Request, res: Response) => {
    try {
      const store = await readStore();
      const allStudents = Object.values(store.students);
      const classTotalStars = allStudents.reduce(
        (sum, s) => sum + (s.totalStarsEarned || 0),
        0
      );
      const topStudents = [...allStudents]
        .filter((s) => (s.totalStarsEarned || 0) > 0)
        .sort((a, b) => {
          if (b.totalStarsEarned !== a.totalStarsEarned) {
            return b.totalStarsEarned - a.totalStarsEarned;
          }
          return b.completedTables.length - a.completedTables.length;
        })
        .slice(0, 15)
        .map((s) => ({
          id: s.id,
          name: s.name,
          avatarId: s.avatarId || 'owl',
          totalStarsEarned: s.totalStarsEarned,
          completedCount: s.completedTables.length,
          wishNote: s.wishNote || '',
        }));

      const rosterStudents = [...allStudents]
        .sort((a, b) => a.name.localeCompare(b.name, 'mn'))
        .map((s) => ({
          id: s.id,
          name: s.name,
          avatarId: s.avatarId || 'owl',
          completedCount: s.completedTables.length,
        }));

      res.json({
        dailyAssignment: store.dailyAssignment,
        classStarGoal: store.classStarGoal || 500,
        classTotalStars,
        totalStudents: allStudents.length,
        topStudents,
        rosterStudents,
        lessonRatingSummary: summarizeLessonRatings(store.lessonRatings || []),
        classProgressSummary: summarizeClassProgress(
          allStudents,
          store.dailyAssignment
        ),
      });
    } catch {
      res.status(500).json({ error: 'Ангийн мэдээлэл уншихад алдаа гарлаа.' });
    }
  });

  // Student logs in with either (username/phone + password) OR 4-digit studentCode
  app.post('/api/student/login', async (req: Request, res: Response) => {
    try {
      if (!checkLoginRateLimit(req, 'student')) {
        res.status(429).json({
          error: 'Хэт олон буруу оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.',
        });
        return;
      }

      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);
      const code =
        typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      const selectedStudentId =
        typeof req.body?.studentId === 'string' ? req.body.studentId.trim() : '';

      if (identifier || password) {
        if (!isValidLoginIdentifier(identifier) || !password) {
          res.status(400).json({
            error: 'Нэвтрэх нэр (эсвэл утасны дугаар) болон нууц үгээ оруулна уу.',
          });
          return;
        }
      } else if (!/^\d{4,8}$/.test(code)) {
        res.status(400).json({ error: 'Сурагчийн 4 оронтой кодоо зөв оруулна уу.' });
        return;
      }

      const loginOutcome = await withStoreMutation(async () => {
        const store = await readStore();
        let found: StudentRecord | undefined;

        if (identifier || password) {
          found = Object.values(store.students).find(
            (s) => s.studentLogin === identifier
          );
          if (
            !found ||
            !found.studentPasswordHash ||
            !verifyHashedSecret(password, found.studentPasswordHash)
          ) {
            return {
              errorStatus: 401 as const,
              error: 'Нэвтрэх нэр/утасны дугаар эсвэл нууц үг буруу байна.',
            };
          }
        } else {
          found = Object.values(store.students).find(
            (s) => s.studentCode === code
          );
          if (!found) {
            return {
              errorStatus: 401 as const,
              error: 'Сурагчийн код олдсонгүй. Багшаасаа кодоо шалгаарай.',
            };
          }
          if (selectedStudentId && found.id !== selectedStudentId) {
            return {
              errorStatus: 401 as const,
              error:
                'Энэ нууц код сонгосон сурагчийнх биш байна. Нэр эсвэл кодоо шалгана уу.',
            };
          }
        }

        const token = crypto.randomBytes(24).toString('hex');
        const now = new Date().toISOString();
        registerStudentToken(found, token);
        found.updatedAt = now;
        if (found.lastActivity === 'Багш нэрсийн жагсаалтад нэмлээ') {
          found.lastActivity = 'Нэвтэрч эхэллээ';
          found.recentActivities = [
            {
              id: crypto.randomUUID(),
              text: 'Системд нэвтэрч эхэллээ',
              timestamp: now,
            },
            ...found.recentActivities,
          ].slice(0, 12);
        }
        await writeStore(store);
        return { errorStatus: null, student: found, newToken: token };
      });

      if (loginOutcome.errorStatus !== null) {
        res.status(loginOutcome.errorStatus).json({ error: loginOutcome.error });
        return;
      }
      const { student, newToken } = loginOutcome;

      res.json({
        studentId: student.id,
        studentToken: newToken,
        name: student.name,
        studentCode: student.studentCode,
        studentLogin: student.studentLogin,
        hasStudentPassword: Boolean(student.studentPasswordHash),
        progress: {
          avatarId: student.avatarId || 'owl',
          completedTables: student.completedTables,
          verifiedTables: student.verifiedTables || [],
          tableCorrectCounts: student.tableCorrectCounts,
          missionCompletions: student.missionCompletions || {},
          mistakeCounts: student.mistakeCounts || {},
          mistakeHistory: student.mistakeHistory || student.mistakeCounts || {},
          taskMistakeCounts: student.taskMistakeCounts || {},
          recentMistakes: student.recentMistakes || [],
          assignmentProgress: student.assignmentProgress || null,
          activeDays: student.activeDays || [],
          quizHighScore: student.quizHighScore,
          quizBestStreak: student.quizBestStreak,
          quizBestStars: student.quizBestStars,
          totalCorrectAnswers: student.totalCorrectAnswers,
          earnedStars: student.earnedStars,
          teacherStars: student.teacherStars,
          parentStars: student.parentStars,
          totalStarsEarned: student.totalStarsEarned,
          starGifts: student.starGifts,
          wishNote: student.wishNote || '',
          gamesPlayed: student.gamesPlayed,
        },
      });
    } catch {
      res.status(500).json({ error: 'Нэвтрэх үед алдаа гарлаа.' });
    }
  });

  // Self-registration (with username/phone + password, or name only)
  app.post('/api/student/register', async (req: Request, res: Response) => {
    try {
      if (!checkLoginRateLimit(req, 'student-register')) {
        res.status(429).json({
          error: 'Түр хүлээгээд дахин оролдоно уу.',
        });
        return;
      }

      const name = sanitizeName(req.body?.name);
      if (name.length < 2) {
        res.status(400).json({ error: 'Нэрээ дор хаяж 2 үсгээр бичнэ үү.' });
        return;
      }

      const rawIdentifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);

      if (rawIdentifier && !isValidLoginIdentifier(rawIdentifier)) {
        res.status(400).json({
          error: 'Нэвтрэх нэр эсвэл утасны дугаар дор хаяж 2 тэмдэгттэй байна.',
        });
        return;
      }
      if (password && !isValidPassword(password)) {
        res.status(400).json({
          error: 'Нууц үг 4-өөс 64 тэмдэгттэй байх ёстой.',
        });
        return;
      }

      const result = await withStoreMutation(async () => {
        const store = await readStore();
        let assignedLogin: string | null = null;
        if (rawIdentifier) {
          const loginTaken = Object.values(store.students).some(
            (s) => s.studentLogin === rawIdentifier
          );
          if (loginTaken) {
            return {
              conflict:
                'Энэ нэвтрэх нэр эсвэл утасны дугаар бүртгэлтэй байна. Өөр нэр сонгох эсвэл нэвтэрнэ үү.',
            };
          }
          assignedLogin = rawIdentifier;
        }

        const now = new Date().toISOString();
        const used = collectUsedCodes(store);
        const studentId = crypto.randomUUID();
        const studentToken = crypto.randomBytes(24).toString('hex');
        const studentCode = generateUniqueDigits(4, used);
        const parentCode = generateUniqueDigits(5, used);

        store.students[studentId] = {
          id: studentId,
          name,
          studentCode,
          parentCode,
          studentLogin: assignedLogin,
          studentPasswordHash: password ? hashSecret(password) : null,
          parentLogin: null,
          parentPasswordHash: null,
          tokenHash: hashToken(studentToken),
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
          lastActivity: 'Шинээр бүртгэгдлээ',
          recentActivities: [
            {
              id: crypto.randomUUID(),
              text: 'Шинээр бүртгэгдэж эхэллээ',
              timestamp: now,
            },
          ],
          updatedAt: now,
          createdAt: now,
        };

        await writeStore(store);
        return {
          payload: {
            studentId,
            studentToken,
            name,
            studentCode,
            parentCode,
            studentLogin: assignedLogin,
            hasStudentPassword: Boolean(password),
          },
        };
      });

      if ('conflict' in result) {
        res.status(409).json({ error: result.conflict });
        return;
      }
      res.status(201).json(result.payload);
    } catch {
      res.status(500).json({ error: 'Мэдээлэл хадгалахад алдаа гарлаа.' });
    }
  });

  // Logged-in student sets or updates their own username/phone & password
  app.post('/api/student/credentials', async (req: Request, res: Response) => {
    try {
      const studentId =
        typeof req.body?.studentId === 'string' ? req.body.studentId.trim() : '';
      const studentToken =
        typeof req.body?.studentToken === 'string'
          ? req.body.studentToken.trim()
          : '';

      if (!studentId || !studentToken) {
        res.status(401).json({ error: 'Эхлээд нэвтэрнэ үү.' });
        return;
      }

      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);

      if (!isValidLoginIdentifier(identifier)) {
        res.status(400).json({
          error: 'Нэвтрэх нэр эсвэл утасны дугаар 2–40 тэмдэгттэй байх ёстой.',
        });
        return;
      }
      if (!isValidPassword(password)) {
        res.status(400).json({
          error: 'Нууц үг 4-өөс 64 тэмдэгттэй байх ёстой.',
        });
        return;
      }

      const store = await readStore();
      const student = store.students[studentId];
      if (!isValidStudentToken(student, studentToken)) {
        res.status(401).json({ error: 'Сурагчийн эрх таарахгүй байна.' });
        return;
      }

      const duplicate = Object.values(store.students).some(
        (s) => s.id !== studentId && s.studentLogin === identifier
      );
      if (duplicate) {
        res.status(409).json({
          error: 'Энэ нэвтрэх нэр эсвэл утасны дугаарыг өөр сурагч ашиглаж байна.',
        });
        return;
      }

      student.studentLogin = identifier;
      student.studentPasswordHash = hashSecret(password);
      student.updatedAt = new Date().toISOString();
      await writeStore(store);

      res.json({
        ok: true,
        studentLogin: student.studentLogin,
        hasStudentPassword: true,
      });
    } catch {
      res.status(500).json({ error: 'Нэвтрэх мэдээлэл хадгалахад алдаа гарлаа.' });
    }
  });

  // Student progress sync
  app.post('/api/student/progress', async (req: Request, res: Response) => {
    try {
      const studentId =
        typeof req.body?.studentId === 'string' ? req.body.studentId.trim() : '';
      const studentToken =
        typeof req.body?.studentToken === 'string'
          ? req.body.studentToken.trim()
          : '';

      if (!studentId || !studentToken) {
        res.status(401).json({ error: 'Сурагчийн бүртгэл баталгаажаагүй байна.' });
        return;
      }

      const syncResult = await withStoreMutation(async () => {
      const store = await readStore();
      const student = store.students[studentId];
      if (!isValidStudentToken(student, studentToken)) {
        return { unauthorized: true as const };
      }

      const now = new Date().toISOString();
      const nextName = sanitizeName(req.body?.name);
      if (nextName.length >= 2) {
        student.name = nextName;
      }

      const completedTables = sanitizeCompletedTables(req.body?.completedTables);
      const verifiedTables = sanitizeCompletedTables(req.body?.verifiedTables);
      const tableCorrectCounts = sanitizeTableCounts(req.body?.tableCorrectCounts);
      const incomingMissions = sanitizeMissionCompletions(
        req.body?.missionCompletions
      );
      const incomingMistakes = sanitizeMistakeCounts(req.body?.mistakeCounts);
      const incomingMistakeHistory = sanitizeMistakeCounts(
        req.body?.mistakeHistory
      );
      const incomingTaskMistakeCounts = sanitizeTaskMistakeCounts(
        req.body?.taskMistakeCounts
      );
      const incomingRecentMistakes = sanitizeRecentMistakes(
        req.body?.recentMistakes
      );
      const incomingAssignmentProgress = sanitizeAssignmentProgress(
        req.body?.assignmentProgress
      );
      const incomingActiveDays = sanitizeActiveDays(req.body?.activeDays);
      if (req.body?.avatarId !== undefined) {
        student.avatarId = sanitizeAvatarId(req.body.avatarId);
      }
      if (req.body?.wishNote !== undefined) {
        student.wishNote = sanitizeWishNote(req.body.wishNote);
      }
      const quizHighScore = clampNonNegInt(req.body?.quizHighScore, 500);
      const quizBestStreak = clampNonNegInt(req.body?.quizBestStreak, 500);
      const quizBestStars = clampNonNegInt(req.body?.quizBestStars, 3);
      const totalCorrectAnswers = clampNonNegInt(req.body?.totalCorrectAnswers, 50000);
      const rawEarnedStars =
        req.body?.earnedStars !== undefined
          ? req.body.earnedStars
          : req.body?.totalStarsEarned;
      const incomingEarnedStars = clampNonNegInt(rawEarnedStars, 50000);
      const gamesPlayed = clampNonNegInt(req.body?.gamesPlayed, 10000);
      const activityText = sanitizeActivity(req.body?.activityNote);

      const mergedMissions: Record<string, number> = {
        ...(student.missionCompletions || {}),
      };
      for (const [mId, count] of Object.entries(incomingMissions)) {
        mergedMissions[mId] = Math.max(mergedMissions[mId] || 0, count);
      }

      const todayKey = getTodayUlaanbaatar();
      const prevTotalCorrect = student.totalCorrectAnswers || 0;
      const prevMistakeHistoryTotal = sumRecordValues(student.mistakeHistory);
      const prevEarnedStars = student.earnedStars || 0;
      const prevGamesPlayed = student.gamesPlayed || 0;
      const prevAssignUpdatedAt =
        student.assignmentProgress?.assignmentUpdatedAt || null;
      const prevAssignCorrect = student.assignmentProgress?.correctCount || 0;

      const daySet = new Set<string>([
        ...(student.activeDays || []),
        ...incomingActiveDays,
      ]);
      if (
        req.body?.mistakeCounts !== undefined ||
        totalCorrectAnswers > student.totalCorrectAnswers ||
        gamesPlayed > student.gamesPlayed ||
        activityText
      ) {
        if (
          totalCorrectAnswers > student.totalCorrectAnswers ||
          gamesPlayed > student.gamesPlayed ||
          req.body?.recordActiveToday === true
        ) {
          daySet.add(getTodayUlaanbaatar());
        }
      }

      if (req.body?.mistakeCounts !== undefined) {
        student.mistakeCounts = incomingMistakes;
      }

      // Cumulative mistake history never decreases when retried
      const mergedMistakeHistory: Record<string, number> = {
        ...(student.mistakeHistory || {}),
      };
      for (const [k, c] of Object.entries(incomingMistakeHistory)) {
        mergedMistakeHistory[k] = Math.max(mergedMistakeHistory[k] || 0, c);
      }
      for (const [k, c] of Object.entries(incomingMistakes)) {
        mergedMistakeHistory[k] = Math.max(mergedMistakeHistory[k] || 0, c);
      }
      student.mistakeHistory = mergedMistakeHistory;

      const mergedTaskMistakes: Record<string, number> = {
        ...(student.taskMistakeCounts || {}),
      };
      for (const [tk, tc] of Object.entries(incomingTaskMistakeCounts)) {
        mergedTaskMistakes[tk] = Math.max(mergedTaskMistakes[tk] || 0, tc);
      }
      student.taskMistakeCounts = mergedTaskMistakes;

      if (incomingRecentMistakes.length > 0) {
        const byId = new Map<string, MistakeLogItem>();
        for (const m of [...incomingRecentMistakes, ...(student.recentMistakes || [])]) {
          if (!byId.has(m.id)) {
            byId.set(m.id, m);
          }
        }
        student.recentMistakes = Array.from(byId.values())
          .sort(
            (a, b) =>
              new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
          )
          .slice(0, 25);
      }

      if (incomingAssignmentProgress) {
        const curAssign = student.assignmentProgress;
        if (
          !curAssign ||
          curAssign.assignmentUpdatedAt !==
            incomingAssignmentProgress.assignmentUpdatedAt
        ) {
          student.assignmentProgress = incomingAssignmentProgress;
        } else {
          const mergedSolved: Record<string, number> = {
            ...curAssign.tablesSolved,
          };
          for (const [t, cnt] of Object.entries(
            incomingAssignmentProgress.tablesSolved
          )) {
            mergedSolved[t] = Math.max(mergedSolved[t] || 0, cnt);
          }
          student.assignmentProgress = {
            assignmentUpdatedAt: incomingAssignmentProgress.assignmentUpdatedAt,
            correctCount: Math.max(
              curAssign.correctCount,
              incomingAssignmentProgress.correctCount
            ),
            wrongCount: Math.max(
              curAssign.wrongCount,
              incomingAssignmentProgress.wrongCount
            ),
            tablesSolved: mergedSolved,
          };
        }
      }

      student.activeDays = Array.from(daySet).sort().slice(-60);
      student.completedTables = completedTables;
      student.verifiedTables = Array.from(
        new Set([...(student.verifiedTables || []), ...verifiedTables])
      ).sort((a, b) => a - b);
      const mergedTableCounts: Record<string, number> = {
        ...(student.tableCorrectCounts || {}),
      };
      for (const [tblKey, cnt] of Object.entries(tableCorrectCounts)) {
        mergedTableCounts[tblKey] = Math.max(mergedTableCounts[tblKey] || 0, cnt);
      }
      student.tableCorrectCounts = mergedTableCounts;
      student.missionCompletions = mergedMissions;
      student.quizHighScore = Math.max(student.quizHighScore, quizHighScore);
      student.quizBestStreak = Math.max(student.quizBestStreak, quizBestStreak);
      student.quizBestStars = Math.max(student.quizBestStars, quizBestStars);
      student.totalCorrectAnswers = Math.max(
        student.totalCorrectAnswers,
        totalCorrectAnswers
      );
      student.earnedStars = Math.max(student.earnedStars, incomingEarnedStars);
      student.totalStarsEarned =
        student.earnedStars + student.teacherStars + student.parentStars;
      student.gamesPlayed = Math.max(student.gamesPlayed, gamesPlayed);

      const deltaCorrect = Math.max(
        0,
        student.totalCorrectAnswers - prevTotalCorrect
      );
      const deltaWrong = Math.max(
        0,
        sumRecordValues(student.mistakeHistory) - prevMistakeHistoryTotal
      );
      const deltaStars = Math.max(0, student.earnedStars - prevEarnedStars);
      const deltaGames = Math.max(0, student.gamesPlayed - prevGamesPlayed);
      let deltaAssignCorrect = 0;
      if (student.assignmentProgress) {
        if (
          student.assignmentProgress.assignmentUpdatedAt === prevAssignUpdatedAt
        ) {
          deltaAssignCorrect = Math.max(
            0,
            student.assignmentProgress.correctCount - prevAssignCorrect
          );
        } else {
          deltaAssignCorrect = Math.max(
            0,
            student.assignmentProgress.correctCount
          );
        }
      }

      if (
        deltaCorrect > 0 ||
        deltaWrong > 0 ||
        deltaStars > 0 ||
        deltaGames > 0 ||
        deltaAssignCorrect > 0
      ) {
        const nextDaily = sanitizeDailyStats(student.dailyStats);
        const curDay = nextDaily[todayKey] || {
          correct: 0,
          wrong: 0,
          stars: 0,
          games: 0,
          assignmentCorrect: 0,
        };
        nextDaily[todayKey] = {
          correct: clampNonNegInt(curDay.correct + deltaCorrect, 10000),
          wrong: clampNonNegInt(curDay.wrong + deltaWrong, 10000),
          stars: clampNonNegInt(curDay.stars + deltaStars, 5000),
          games: clampNonNegInt(curDay.games + deltaGames, 2000),
          assignmentCorrect: clampNonNegInt(
            curDay.assignmentCorrect + deltaAssignCorrect,
            5000
          ),
        };
        student.dailyStats = sanitizeDailyStats(nextDaily);
        daySet.add(todayKey);
        student.activeDays = Array.from(daySet).sort().slice(-60);
      }

      student.updatedAt = now;

      if (activityText) {
        student.lastActivity = activityText;
        student.recentActivities = [
          {
            id: crypto.randomUUID(),
            text: activityText,
            timestamp: now,
          },
          ...student.recentActivities,
        ].slice(0, 12);
      }

      await writeStore(store);
      return {
        unauthorized: false as const,
        payload: {
          ok: true,
          updatedAt: now,
          avatarId: student.avatarId || 'owl',
          verifiedTables: student.verifiedTables || [],
          missionCompletions: student.missionCompletions,
          mistakeCounts: student.mistakeCounts || {},
          mistakeHistory: student.mistakeHistory || {},
          taskMistakeCounts: student.taskMistakeCounts || {},
          recentMistakes: student.recentMistakes || [],
          assignmentProgress: student.assignmentProgress || null,
          activeDays: student.activeDays || [],
          earnedStars: student.earnedStars,
          teacherStars: student.teacherStars,
          parentStars: student.parentStars,
          totalStarsEarned: student.totalStarsEarned,
          starGifts: student.starGifts,
          wishNote: student.wishNote || '',
        },
      };
      });

      if (syncResult.unauthorized) {
        res.status(401).json({ error: 'Сурагчийн эрх таарахгүй байна.' });
        return;
      }
      res.json(syncResult.payload);
    } catch {
      res.status(500).json({ error: 'Явц хадгалахад алдаа гарлаа.' });
    }
  });

  // Student submits a 1-5 star lesson rating
  app.post('/api/student/lesson-rating', async (req: Request, res: Response) => {
    try {
      const studentId =
        typeof req.body?.studentId === 'string' ? req.body.studentId.trim() : '';
      const studentToken =
        typeof req.body?.studentToken === 'string'
          ? req.body.studentToken.trim()
          : '';
      if (!studentId || !studentToken) {
        res.status(401).json({ error: 'Сурагчийн эрх баталгаажаагүй байна.' });
        return;
      }

      const rawStars = Number(req.body?.stars);
      if (!Number.isInteger(rawStars) || rawStars < 1 || rawStars > 5) {
        res.status(400).json({ error: '1-ээс 5 хүртэлх од сонгоно уу.' });
        return;
      }

      const lessonKey =
        typeof req.body?.lessonKey === 'string'
          ? req.body.lessonKey.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 32)
          : 'today';
      const lessonLabel =
        typeof req.body?.lessonLabel === 'string'
          ? req.body.lessonLabel.replace(/\s+/g, ' ').trim().slice(0, 60)
          : 'Өнөөдрийн хичээл';
      const comment =
        typeof req.body?.comment === 'string'
          ? req.body.comment.replace(/\s+/g, ' ').trim().slice(0, 120)
          : '';

      if (!lessonKey || !lessonLabel) {
        res.status(400).json({ error: 'Хичээлээ сонгоно уу.' });
        return;
      }

      const outcome = await withStoreMutation(async () => {
        const store = await readStore();
        const student = store.students[studentId];
        if (!isValidStudentToken(student, studentToken)) {
          return { unauthorized: true as const };
        }

        const now = new Date().toISOString();
        const today = getTodayUlaanbaatar();
        const ratings = Array.isArray(store.lessonRatings)
          ? [...store.lessonRatings]
          : [];

        const existingIdx = ratings.findIndex(
          (r) =>
            r.studentId === student.id &&
            r.lessonKey === lessonKey &&
            r.createdAt.slice(0, 10) === today
        );

        const savedRecord: LessonRatingRecord = {
          id: existingIdx >= 0 ? ratings[existingIdx].id : crypto.randomUUID(),
          studentId: student.id,
          studentName: student.name,
          avatarId: student.avatarId || 'owl',
          lessonKey,
          lessonLabel,
          stars: rawStars,
          comment,
          createdAt: now,
        };

        if (existingIdx >= 0) {
          ratings.splice(existingIdx, 1);
        }
        ratings.unshift(savedRecord);
        store.lessonRatings = ratings.slice(0, 200);

        const note = `⭐ «${lessonLabel}» хичээлд ${rawStars}/5 од өглөө`;
        student.lastActivity = note;
        student.updatedAt = now;
        student.recentActivities = [
          { id: crypto.randomUUID(), text: note, timestamp: now },
          ...student.recentActivities,
        ].slice(0, 12);

        await writeStore(store);
        return {
          unauthorized: false as const,
          rating: savedRecord,
          summary: summarizeLessonRatings(store.lessonRatings),
        };
      });

      if (outcome.unauthorized) {
        res.status(401).json({ error: 'Сурагчийн эрх таарахгүй байна.' });
        return;
      }

      res.status(201).json({
        ok: true,
        rating: outcome.rating,
        summary: outcome.summary,
      });
    } catch {
      res.status(500).json({ error: 'Хичээлийн үнэлгээ хадгалахад алдаа гарлаа.' });
    }
  });

  // Parent logs in with either (phone/username + password) OR 5-digit parentCode
  app.post('/api/parent/login', async (req: Request, res: Response) => {
    try {
      if (!checkLoginRateLimit(req, 'parent')) {
        res.status(429).json({
          error: 'Хэт олон буруу оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.',
        });
        return;
      }

      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);
      const code =
        typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      const store = await readStore();
      let student: StudentRecord | undefined;

      if (identifier || password) {
        if (!isValidLoginIdentifier(identifier) || !password) {
          res.status(400).json({
            error: 'Утасны дугаар (эсвэл нэвтрэх нэр) болон нууц үгээ оруулна уу.',
          });
          return;
        }
        student = Object.values(store.students).find(
          (s) => s.parentLogin === identifier
        );
        if (
          !student ||
          !student.parentPasswordHash ||
          !verifyHashedSecret(password, student.parentPasswordHash)
        ) {
          res.status(401).json({
            error: 'Утасны дугаар/нэвтрэх нэр эсвэл нууц үг буруу байна.',
          });
          return;
        }
      } else {
        if (!/^\d{4,8}$/.test(code)) {
          res.status(400).json({ error: 'Эцэг эхийн 5 оронтой кодоо зөв оруулна уу.' });
          return;
        }
        student = Object.values(store.students).find(
          (s) => s.parentCode === code
        );
        if (!student) {
          res.status(401).json({
            error: 'Эцэг эхийн код олдсонгүй. Багшаас авсан кодоо шалгана уу.',
          });
          return;
        }
      }

      const token = createParentToken(student.id);
      res.json({
        token,
        report: toParentReport(student, store),
      });
    } catch {
      res.status(500).json({ error: 'Нэвтрэх үед алдаа гарлаа.' });
    }
  });

  // Protected: Parent sets or updates their phone/username & password
  app.post('/api/parent/credentials', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Эхлээд нэвтэрнэ үү.' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const decoded = verifySignedToken(token);
      if (
        !decoded ||
        decoded.role !== 'parent' ||
        typeof decoded.studentId !== 'string'
      ) {
        res.status(401).json({ error: 'Нэвтрэх эрх хүчингүй болсон байна.' });
        return;
      }

      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);

      if (!isValidLoginIdentifier(identifier)) {
        res.status(400).json({
          error: 'Утасны дугаар эсвэл нэвтрэх нэр 2–40 тэмдэгттэй байх ёстой.',
        });
        return;
      }
      if (!isValidPassword(password)) {
        res.status(400).json({
          error: 'Нууц үг 4-өөс 64 тэмдэгттэй байх ёстой.',
        });
        return;
      }

      const store = await readStore();
      const student = store.students[decoded.studentId];
      if (!student) {
        res.status(404).json({ error: 'Сурагчийн мэдээлэл олдсонгүй.' });
        return;
      }

      const duplicate = Object.values(store.students).some(
        (s) => s.id !== student.id && s.parentLogin === identifier
      );
      if (duplicate) {
        res.status(409).json({
          error: 'Энэ утасны дугаар эсвэл нэвтрэх нэр өөр эцэг эхэд бүртгэлтэй байна.',
        });
        return;
      }

      student.parentLogin = identifier;
      student.parentPasswordHash = hashSecret(password);
      student.updatedAt = new Date().toISOString();
      await writeStore(store);

      res.json({ ok: true, report: toParentReport(student, store) });
    } catch {
      res.status(500).json({ error: 'Мэдээлэл хадгалахад алдаа гарлаа.' });
    }
  });

  // Protected: Parent awards stars & praise to their own child
  app.post('/api/parent/award-stars', async (req: Request, res: Response) => {
    try {
      if (!checkLoginRateLimit(req, 'parent-award')) {
        res.status(429).json({
          error: 'Түр хүлээгээд дахин од өгнө үү.',
        });
        return;
      }

      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Эцэг эхийн эрхээр нэвтэрнэ үү.' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const decoded = verifySignedToken(token);
      if (
        !decoded ||
        decoded.role !== 'parent' ||
        typeof decoded.studentId !== 'string'
      ) {
        res.status(401).json({ error: 'Нэвтрэх эрх хүчингүй болсон байна.' });
        return;
      }

      const stars =
        typeof req.body?.stars === 'number' &&
        Number.isInteger(req.body.stars) &&
        req.body.stars >= 1 &&
        req.body.stars <= 5
          ? req.body.stars
          : 0;
      if (stars === 0) {
        res.status(400).json({ error: '1-ээс 5 хүртэл од сонгоно уу.' });
        return;
      }

      const note =
        typeof req.body?.note === 'string'
          ? req.body.note.replace(/\s+/g, ' ').trim().slice(0, 80)
          : '';

      const store = await readStore();
      const student = store.students[decoded.studentId];
      if (!student) {
        res.status(404).json({ error: 'Сурагчийн мэдээлэл олдсонгүй.' });
        return;
      }

      const now = new Date().toISOString();
      student.parentStars = Math.min(student.parentStars + stars, 50000);
      student.totalStarsEarned =
        student.earnedStars + student.teacherStars + student.parentStars;

      const label = note
        ? `👨‍👩‍👧 Эцэг эх +${stars} ⭐ өглөө: "${note}"`
        : `👨‍👩‍👧 Эцэг эх +${stars} ⭐ урамшуулал өглөө!`;

      student.starGifts = [
        {
          id: crypto.randomUUID(),
          fromRole: 'parent' as const,
          stars,
          note: note || 'Мундаг хүүхэд! Санаачлагатай хичээгээрэй!',
          timestamp: now,
        },
        ...student.starGifts,
      ].slice(0, 15);
      student.lastActivity = label;
      student.recentActivities = [
        { id: crypto.randomUUID(), text: label, timestamp: now },
        ...student.recentActivities,
      ].slice(0, 12);
      student.updatedAt = now;

      await writeStore(store);
      res.json({ report: toParentReport(student, store) });
    } catch {
      res.status(500).json({ error: 'Од өгөх үед алдаа гарлаа.' });
    }
  });

  // Protected: Refresh single child's parent report via parent bearer token
  app.get('/api/parent/report', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Эцэг эхийн кодоор нэвтэрнэ үү.' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const decoded = verifySignedToken(token);
      if (
        !decoded ||
        decoded.role !== 'parent' ||
        typeof decoded.studentId !== 'string'
      ) {
        res.status(401).json({ error: 'Нэвтрэх эрх хүчингүй болсон байна.' });
        return;
      }

      const store = await readStore();
      const student = store.students[decoded.studentId];
      if (!student) {
        res.status(404).json({ error: 'Сурагчийн мэдээлэл олдсонгүй.' });
        return;
      }

      res.json({ report: toParentReport(student, store) });
    } catch {
      res.status(500).json({ error: 'Тайлан уншихад алдаа гарлаа.' });
    }
  });

  // Teacher auth status
  app.get('/api/teacher/status', async (_req: Request, res: Response) => {
    try {
      const envPasscode = getEnvTeacherPasscode();
      const store = await readStore();
      const configured =
        envPasscode.length > 0 || Boolean(store.teacherPasscodeHash);
      res.json({
        configured,
        managedByEnv: envPasscode.length > 0,
        storageMode: pgPool ? 'postgres' : 'file',
      });
    } catch {
      res.status(500).json({ error: 'Төлөв шалгахад алдаа гарлаа.' });
    }
  });

  // First-run teacher passcode setup (atomic one-time bootstrap when unset)
  app.post('/api/teacher/setup', async (req: Request, res: Response) => {
    try {
      const envPasscode = getEnvTeacherPasscode();
      if (envPasscode.length > 0) {
        res.status(409).json({
          error: 'Багшийн нууц код аль хэдийн тохируулагдсан байна.',
        });
        return;
      }

      const passcode =
        typeof req.body?.passcode === 'string'
          ? req.body.passcode.trim().normalize('NFC')
          : '';
      if (passcode.length < 4 || passcode.length > 50) {
        res.status(400).json({
          error: 'Нууц код 4-өөс 50 тэмдэгттэй байх ёстой.',
        });
        return;
      }

      const setupOk = await withStoreMutation(async () => {
        const store = await readStore();
        if (store.teacherPasscodeHash) {
          return false;
        }
        store.teacherPasscodeHash = hashSecret(passcode);
        await writeStore(store);
        return true;
      });
      if (!setupOk) {
        res.status(409).json({
          error: 'Багшийн нууц код аль хэдийн тохируулагдсан байна.',
        });
        return;
      }

      res.status(201).json({ token: createTeacherToken() });
    } catch {
      res.status(500).json({ error: 'Нууц код хадгалахад алдаа гарлаа.' });
    }
  });

  // Teacher login
  app.post('/api/teacher/login', async (req: Request, res: Response) => {
    try {
      if (!checkLoginRateLimit(req, 'teacher')) {
        res.status(429).json({
          error: 'Хэт олон буруу оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.',
        });
        return;
      }

      const passcode =
        typeof req.body?.passcode === 'string'
          ? req.body.passcode.trim().normalize('NFC')
          : '';
      if (!passcode) {
        res.status(400).json({ error: 'Нууц кодоо оруулна уу.' });
        return;
      }

      const envPasscode = getEnvTeacherPasscode();
      if (envPasscode.length > 0) {
        const inputBuf = Buffer.from(passcode);
        const envBuf = Buffer.from(envPasscode);
        const matches =
          inputBuf.length === envBuf.length &&
          crypto.timingSafeEqual(inputBuf, envBuf);
        if (!matches) {
          res.status(401).json({ error: 'Нууц код буруу байна.' });
          return;
        }
        clearLoginRateLimit(req, 'teacher');
        res.json({ token: createTeacherToken() });
        return;
      }

      const store = await readStore();
      if (!store.teacherPasscodeHash) {
        res.status(409).json({
          error: 'Эхлээд багшийн нууц кодоо тохируулна уу.',
        });
        return;
      }

      if (!verifyHashedSecret(passcode, store.teacherPasscodeHash)) {
        res.status(401).json({ error: 'Нууц код буруу байна.' });
        return;
      }

      clearLoginRateLimit(req, 'teacher');
      res.json({ token: createTeacherToken() });
    } catch {
      res.status(500).json({ error: 'Нэвтрэх үед алдаа гарлаа.' });
    }
  });

  // Protected: List all students & their codes/progress for Teacher
  app.get(
    '/api/teacher/students',
    requireTeacherAuth,
    async (_req: Request, res: Response) => {
      try {
        const store = await readStore();
        const students = Object.values(store.students)
          .map(toTeacherStudentSummary)
          .sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
        res.json({
          students,
          dailyAssignment: store.dailyAssignment,
          classStarGoal: store.classStarGoal || 500,
          lessonRatings: (store.lessonRatings || []).slice(0, 100),
          lessonRatingSummary: summarizeLessonRatings(store.lessonRatings || []),
          storageMode: pgPool ? 'postgres' : 'file',
        });
      } catch {
        res.status(500).json({ error: 'Сурагчдын мэдээллийг уншихад алдаа гарлаа.' });
      }
    }
  );

  // Protected: Teacher sets daily homework assignment tables & class star goal
  app.post(
    '/api/teacher/assignment',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const store = await readStore();
        const tables = sanitizeCompletedTables(req.body?.tables);
        const title =
          typeof req.body?.title === 'string'
            ? req.body.title.replace(/\s+/g, ' ').trim().slice(0, 80)
            : '';
        if (tables.length > 0) {
          store.dailyAssignment = {
            tables,
            title:
              title ||
              `${tables.map((n) => `${n}`).join(', ')}-ийн хүрд давтах даалгавар`,
            updatedAt: new Date().toISOString(),
          };
        } else {
          store.dailyAssignment = null;
        }

        if (
          typeof req.body?.classStarGoal === 'number' &&
          Number.isFinite(req.body.classStarGoal) &&
          req.body.classStarGoal >= 50
        ) {
          store.classStarGoal = Math.min(
            Math.floor(req.body.classStarGoal),
            50000
          );
        }

        await writeStore(store);
        res.json({
          ok: true,
          dailyAssignment: store.dailyAssignment,
          classStarGoal: store.classStarGoal,
        });
      } catch {
        res.status(500).json({ error: 'Даалгавар хадгалахад алдаа гарлаа.' });
      }
    }
  );

  // Protected: Bulk add class roster student names (auto-assigns unique studentCode & parentCode)
  app.post(
    '/api/teacher/roster',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const rawText =
          typeof req.body?.rawText === 'string' ? req.body.rawText : '';
        interface ParsedRosterEntry {
          name: string;
          studentCode?: string;
          parentCode?: string;
          parentLogin?: string;
        }

        const parseLineToEntry = (rawLine: string): ParsedRosterEntry | null => {
          const trimmedLine = rawLine.trim();
          if (!trimmedLine) return null;
          if (/^🌟\s*2а ангийн/i.test(trimmedLine) || /^https?:\/\//i.test(trimmedLine)) {
            return null;
          }

          let working = trimmedLine
            .replace(/^\s*\d+\s*[.)\-:\t]+\s*/, '')
            .replace(/\t+/g, ' ')
            .trim();

          let studentCode: string | undefined;
          let parentCode: string | undefined;
          let parentLogin: string | undefined;

          // Match "Сурагчийн код: 4821" format
          const explicitStudentCode = working.match(/Сурагчийн код\s*:\s*(\d{4,8})/i);
          if (explicitStudentCode) {
            studentCode = explicitStudentCode[1];
          }

          // Match "Эцэг эх: Утас 99112233" or "Эцэг эх: Код 51234"
          const explicitParentPhone = working.match(/Эцэг эх\s*:\s*Утас\s+([^\s|]+)/i);
          if (explicitParentPhone) {
            const normalized = normalizeLoginIdentifier(explicitParentPhone[1]);
            if (isValidLoginIdentifier(normalized)) {
              parentLogin = normalized;
            }
          }
          const explicitParentCode = working.match(/Эцэг эх\s*:\s*Код\s+(\d{4,8})/i);
          if (explicitParentCode) {
            parentCode = explicitParentCode[1];
          }

          // Strip "| Эцэг эх: ..." or "— Сурагчийн код: ..." suffix from name
          working = working
            .replace(/[|—\-]\s*Сурагчийн код\s*:.*$/i, '')
            .replace(/[|—]\s*Эцэг эх\s*:.*$/i, '')
            .replace(/\(Нэр\/утас\s*:[^)]*\)/gi, '')
            .trim();

          // Also support simple "Анужин 4821" or "Анужин - 4821" or "Анужин, 4821"
          if (!studentCode) {
            const trailingCode = working.match(/^(.+?)\s*[,|\-–—\s]+\s*(\d{4,8})$/);
            if (trailingCode) {
              working = trailingCode[1].trim();
              studentCode = trailingCode[2];
            }
          }

          const name = sanitizeName(working);
          if (name.length < 2) return null;
          return {
            name,
            ...(studentCode ? { studentCode } : {}),
            ...(parentCode ? { parentCode } : {}),
            ...(parentLogin ? { parentLogin } : {}),
          };
        };

        const rawLines: string[] = Array.isArray(req.body?.names)
          ? (req.body.names as unknown[]).map((x) => String(x))
          : rawText.split(/[\r\n,;]+/);

        const parsedEntries = rawLines
          .map(parseLineToEntry)
          .filter((item): item is ParsedRosterEntry => item !== null)
          .slice(0, 120);

        if (parsedEntries.length === 0) {
          res.status(400).json({
            error: 'Дор хаяж нэг сурагчийн нэр (2+ үсэгтэй) оруулна уу.',
          });
          return;
        }

        const result = await withStoreMutation(async () => {
          const store = await readStore();
          const existingLower = new Set(
            Object.values(store.students).map((s) => s.name.toLowerCase())
          );
          const usedCodes = collectUsedCodes(store);
          const usedParentLogins = new Set(
            Object.values(store.students)
              .map((s) => s.parentLogin)
              .filter((v): v is string => Boolean(v))
          );
          const now = new Date().toISOString();

          let addedCount = 0;
          let skippedCount = 0;

          for (const entry of parsedEntries) {
            const lower = entry.name.toLowerCase();
            if (existingLower.has(lower)) {
              skippedCount += 1;
              continue;
            }
            existingLower.add(lower);
            const studentId = crypto.randomUUID();
            const initialToken = crypto.randomBytes(24).toString('hex');
            const studentCode =
              entry.studentCode && !usedCodes.has(entry.studentCode)
                ? (usedCodes.add(entry.studentCode), entry.studentCode)
                : generateUniqueDigits(4, usedCodes);
            const parentCode =
              entry.parentCode && !usedCodes.has(entry.parentCode)
                ? (usedCodes.add(entry.parentCode), entry.parentCode)
                : generateUniqueDigits(5, usedCodes);
            const parentLogin =
              entry.parentLogin && !usedParentLogins.has(entry.parentLogin)
                ? (usedParentLogins.add(entry.parentLogin), entry.parentLogin)
                : null;

            store.students[studentId] = {
              id: studentId,
              name: entry.name,
              studentCode,
              parentCode,
              studentLogin: null,
              studentPasswordHash: null,
              parentLogin,
              parentPasswordHash: null,
              tokenHash: hashToken(initialToken),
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
              lastActivity: 'Багш нэрсийн жагсаалтад нэмлээ',
              recentActivities: [
                {
                  id: crypto.randomUUID(),
                  text: 'Багш нэрсийн жагсаалтад нэмлээ',
                  timestamp: now,
                },
              ],
              updatedAt: now,
              createdAt: now,
            };
            addedCount += 1;
          }

          await writeStore(store);

          const students = Object.values(store.students)
            .map(toTeacherStudentSummary)
            .sort(
              (a, b) =>
                new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
            );

          return { addedCount, skippedCount, students };
        });

        res.status(201).json(result);
      } catch {
        res.status(500).json({ error: 'Сурагчдын нэрс нэмэхэд алдаа гарлаа.' });
      }
    }
  );

  // Protected: Teacher assigns/updates student or parent username/phone & password
  app.patch(
    '/api/teacher/students/:id/credentials',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const store = await readStore();
        const student = store.students[studentId];
        if (!student) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }

        if (typeof req.body?.studentCode === 'string') {
          const nextCode = req.body.studentCode.trim();
          if (nextCode && nextCode !== student.studentCode) {
            if (!/^\d{4,8}$/.test(nextCode)) {
              res.status(400).json({
                error: 'Сурагчийн нууц код 4–8 оронтой тоо байх ёстой.',
              });
              return;
            }
            const codeDup = Object.values(store.students).find(
              (s) =>
                (s.id !== studentId && s.studentCode === nextCode) ||
                s.parentCode === nextCode
            );
            if (codeDup) {
              res.status(409).json({
                error: `Энэ нууц код өөр сурагч (${codeDup.name}) дээр ашиглагдаж байна.`,
              });
              return;
            }
            student.studentCode = nextCode;
          }
        }

        if (req.body?.studentLogin !== undefined) {
          const nextStudentLogin = normalizeLoginIdentifier(req.body.studentLogin);
          if (nextStudentLogin) {
            if (!isValidLoginIdentifier(nextStudentLogin)) {
              res.status(400).json({
                error: 'Сурагчийн нэвтрэх нэр эсвэл утас 2–40 тэмдэгттэй байна.',
              });
              return;
            }
            const dup = Object.values(store.students).some(
              (s) => s.id !== studentId && s.studentLogin === nextStudentLogin
            );
            if (dup) {
              res.status(409).json({
                error: 'Энэ сурагчийн нэвтрэх нэр/утас давхардаж байна.',
              });
              return;
            }
            student.studentLogin = nextStudentLogin;
          } else {
            student.studentLogin = null;
            student.studentPasswordHash = null;
          }
        }

        if (typeof req.body?.studentPassword === 'string' && req.body.studentPassword.trim()) {
          const pw = sanitizePasswordInput(req.body.studentPassword);
          if (!isValidPassword(pw)) {
            res.status(400).json({
              error: 'Сурагчийн нууц үг 4-өөс 64 тэмдэгттэй байна.',
            });
            return;
          }
          if (!student.studentLogin) {
            res.status(400).json({
              error: 'Эхлээд сурагчийн нэвтрэх нэр эсвэл утасны дугаар оруулна уу.',
            });
            return;
          }
          student.studentPasswordHash = hashSecret(pw);
        }

        if (req.body?.parentLogin !== undefined) {
          const nextParentLogin = normalizeLoginIdentifier(req.body.parentLogin);
          if (nextParentLogin) {
            if (!isValidLoginIdentifier(nextParentLogin)) {
              res.status(400).json({
                error: 'Эцэг эхийн утас эсвэл нэвтрэх нэр 2–40 тэмдэгттэй байна.',
              });
              return;
            }
            const dup = Object.values(store.students).find(
              (s) => s.id !== studentId && s.parentLogin === nextParentLogin
            );
            if (dup) {
              res.status(409).json({
                error: `Энэ дугаар өөр сурагч (${dup.name}) дээр бүртгэлтэй байна.`,
              });
              return;
            }
            student.parentLogin = nextParentLogin;
          } else {
            student.parentLogin = null;
            student.parentPasswordHash = null;
          }
        }

        if (typeof req.body?.parentPassword === 'string' && req.body.parentPassword.trim()) {
          const pw = sanitizePasswordInput(req.body.parentPassword);
          if (!isValidPassword(pw)) {
            res.status(400).json({
              error: 'Эцэг эхийн нууц үг 4-өөс 64 тэмдэгттэй байна.',
            });
            return;
          }
          if (!student.parentLogin) {
            res.status(400).json({
              error: 'Эхлээд эцэг эхийн утас эсвэл нэвтрэх нэр оруулна уу.',
            });
            return;
          }
          student.parentPasswordHash = hashSecret(pw);
        }

        student.updatedAt = new Date().toISOString();
        await writeStore(store);
        res.json({ student: toTeacherStudentSummary(student) });
      } catch {
        res.status(500).json({ error: 'Нэвтрэх мэдээлэл хадгалахад алдаа гарлаа.' });
      }
    }
  );

  // Protected: Bulk assign parent phone logins and initial passwords
  app.post(
    '/api/teacher/parent-phones',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
        const passwordMode =
          req.body?.passwordMode === 'phone' ||
          req.body?.passwordMode === 'shared' ||
          req.body?.passwordMode === 'manual'
            ? req.body.passwordMode
            : 'phone';
        const sharedPassword = sanitizePasswordInput(req.body?.sharedPassword);

        if (entries.length === 0) {
          res.status(400).json({ error: 'Хадгалах мэдээлэл алга байна.' });
          return;
        }
        if (passwordMode === 'shared' && !isValidPassword(sharedPassword)) {
          res.status(400).json({
            error: 'Нийтлэг нууц үг 4-өөс 64 тэмдэгттэй байх ёстой.',
          });
          return;
        }

        const store = await readStore();
        const now = new Date().toISOString();

        // Pre-validate all entries before mutating store
        const pendingMap = new Map<
          string,
          { login: string; password: string | null }
        >();
        const batchLogins = new Map<string, string>();

        for (const rawEntry of entries.slice(0, 150)) {
          const studentId =
            typeof rawEntry?.studentId === 'string'
              ? rawEntry.studentId.trim()
              : '';
          const student = store.students[studentId];
          if (!student) continue;

          const login = normalizeLoginIdentifier(rawEntry?.parentLogin);
          if (!login) continue;

          if (!isValidLoginIdentifier(login)) {
            res.status(400).json({
              error: `${student.name}: Утасны дугаар эсвэл нэвтрэх нэр 2–40 тэмдэгттэй байна.`,
            });
            return;
          }

          const batchOwner = batchLogins.get(login);
          if (batchOwner && batchOwner !== studentId) {
            res.status(409).json({
              error: `"${login}" дугаарыг хоёр өөр сурагчид давхардуулж бичсэн байна (${student.name}).`,
            });
            return;
          }
          batchLogins.set(login, studentId);

          const existingOwner = Object.values(store.students).find(
            (s) => s.id !== studentId && s.parentLogin === login
          );
          if (existingOwner && !pendingMap.has(existingOwner.id)) {
            // Check if existingOwner is also getting updated in this batch to a different number
            const existingOwnerEntry = entries.find(
              (e: { studentId?: unknown }) =>
                typeof e?.studentId === 'string' &&
                e.studentId.trim() === existingOwner.id
            );
            const existingOwnerNewLogin = existingOwnerEntry
              ? normalizeLoginIdentifier(existingOwnerEntry.parentLogin)
              : existingOwner.parentLogin;
            if (existingOwnerNewLogin === login) {
              res.status(409).json({
                error: `"${login}" дугаар ${existingOwner.name} сурагчийн эцэг эх дээр бүртгэлтэй байна.`,
              });
              return;
            }
          }

          const rowPw = sanitizePasswordInput(rawEntry?.parentPassword);
          let resolvedPw: string | null = null;
          if (rowPw) {
            if (!isValidPassword(rowPw)) {
              res.status(400).json({
                error: `${student.name}: Нууц үг 4-өөс 64 тэмдэгттэй байна.`,
              });
              return;
            }
            resolvedPw = rowPw;
          } else if (passwordMode === 'phone') {
            if (!student.parentPasswordHash || student.parentLogin !== login) {
              if (!isValidPassword(login)) {
                res.status(400).json({
                  error: `${student.name}: Утасны дугаар 4+ тэмдэгттэй байвал шууд нууц үг болно.`,
                });
                return;
              }
              resolvedPw = login;
            }
          } else if (passwordMode === 'shared') {
            if (!student.parentPasswordHash || student.parentLogin !== login) {
              resolvedPw = sharedPassword;
            }
          }

          pendingMap.set(studentId, { login, password: resolvedPw });
        }

        if (pendingMap.size === 0) {
          res.status(400).json({
            error: 'Дор хаяж нэг сурагчийн эцэг эхийн утасны дугаар оруулна уу.',
          });
          return;
        }

        let updatedCount = 0;
        for (const [studentId, change] of pendingMap.entries()) {
          const student = store.students[studentId];
          if (!student) continue;
          const changedLogin = student.parentLogin !== change.login;
          student.parentLogin = change.login;
          if (change.password) {
            student.parentPasswordHash = hashSecret(change.password);
          }
          if (changedLogin || change.password) {
            student.updatedAt = now;
            updatedCount += 1;
          }
        }

        await writeStore(store);
        const students = Object.values(store.students)
          .map(toTeacherStudentSummary)
          .sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );

        res.json({ ok: true, updatedCount, students });
      } catch {
        res.status(500).json({
          error: 'Эцэг эхийн мэдээлэл олноор хадгалахад алдаа гарлаа.',
        });
      }
    }
  );

  // Protected: Teacher awards stars & praise note to a student
  app.post(
    '/api/teacher/students/:id/award-stars',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const stars =
          typeof req.body?.stars === 'number' &&
          Number.isInteger(req.body.stars) &&
          req.body.stars >= 1 &&
          req.body.stars <= 10
            ? req.body.stars
            : 0;
        if (stars === 0) {
          res.status(400).json({ error: '1-ээс 10 хүртэл од сонгоно уу.' });
          return;
        }

        const note =
          typeof req.body?.note === 'string'
            ? req.body.note.replace(/\s+/g, ' ').trim().slice(0, 80)
            : '';

        const store = await readStore();
        const student = store.students[studentId];
        if (!student) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }

        const now = new Date().toISOString();
        student.teacherStars = Math.min(student.teacherStars + stars, 50000);
        student.totalStarsEarned =
          student.earnedStars + student.teacherStars + student.parentStars;

        const label = note
          ? `👩‍🏫 Багш +${stars} ⭐ өглөө: "${note}"`
          : `👩‍🏫 Багш +${stars} ⭐ урамшуулал өглөө!`;

        student.starGifts = [
          {
            id: crypto.randomUUID(),
            fromRole: 'teacher' as const,
            stars,
            note: note || 'Хичээлдээ мундаг оролцлоо!',
            timestamp: now,
          },
          ...student.starGifts,
        ].slice(0, 15);
        student.lastActivity = label;
        student.recentActivities = [
          { id: crypto.randomUUID(), text: label, timestamp: now },
          ...student.recentActivities,
        ].slice(0, 12);
        student.updatedAt = now;

        await writeStore(store);
        res.json({ student: toTeacherStudentSummary(student) });
      } catch {
        res.status(500).json({ error: 'Од өгөх үед алдаа гарлаа.' });
      }
    }
  );

  app.post(
    '/api/teacher/students/:id/set-stars',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const store = await readStore();
        const student = store.students[studentId];
        if (!student) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }
        const rawDate =
          typeof req.body?.dateStr === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(req.body.dateStr)
            ? req.body.dateStr
            : new Date().toISOString().slice(0, 10);
        const hasDay =
          req.body?.dayStars !== undefined &&
          Number.isFinite(Number(req.body.dayStars));
        const hasEarned =
          req.body?.earnedStars !== undefined &&
          Number.isFinite(Number(req.body.earnedStars));
        if (!hasDay && !hasEarned) {
          res.status(400).json({ error: 'Одны тоо буруу байна.' });
          return;
        }
        const daily = { ...(student.dailyStats || {}) };
        if (hasDay) {
          const desiredDay = Math.min(5000, Math.max(0, Math.floor(Number(req.body.dayStars))));
          const curEntry = daily[rawDate] || {
            correct: 0,
            wrong: 0,
            stars: 0,
            games: 0,
            assignmentCorrect: 0,
          };
          const diff = desiredDay - curEntry.stars;
          daily[rawDate] = { ...curEntry, stars: desiredDay };
          student.earnedStars = Math.min(
            50000,
            Math.max(desiredDay, Math.floor((student.earnedStars || 0) + diff))
          );
        } else {
          const desired = Math.min(50000, Math.max(0, Math.floor(Number(req.body.earnedStars))));
          let toTrim = Math.max(0, (student.earnedStars || 0) - desired);
          for (const dKey of Object.keys(daily).sort().reverse()) {
            if (toTrim <= 0) break;
            const entry = daily[dKey];
            if (entry && entry.stars > 0) {
              const trim = Math.min(entry.stars, toTrim);
              daily[dKey] = { ...entry, stars: Math.max(0, entry.stars - trim) };
              toTrim -= trim;
            }
          }
          student.earnedStars = desired;
        }
        student.dailyStats = daily;
        student.totalStarsEarned =
          (student.earnedStars || 0) +
          (student.teacherStars || 0) +
          (student.parentStars || 0);
        student.updatedAt = new Date().toISOString();
        await writeStore(store);
        res.json({ student: toTeacherStudentSummary(student) });
      } catch {
        res.status(500).json({ error: 'Од шинэчлэхэд алдаа гарлаа.' });
      }
    }
  );

  // Protected: Regenerate student & parent access codes for a student
  app.post(
    '/api/teacher/students/:id/regenerate-codes',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const store = await readStore();
        const student = store.students[studentId];
        if (!student) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }
        const usedCodes = collectUsedCodes(store);
        student.studentCode = generateUniqueDigits(4, usedCodes);
        student.parentCode = generateUniqueDigits(5, usedCodes);
        await writeStore(store);
        res.json({ student: toTeacherStudentSummary(student) });
      } catch {
        res.status(500).json({ error: 'Код шинэчлэхэд алдаа гарлаа.' });
      }
    }
  );

  // Protected: Export sanitized classroom roster & progress backup JSON
  app.get(
    '/api/teacher/backup',
    requireTeacherAuth,
    async (_req: Request, res: Response) => {
      try {
        const store = await readStore();
        const students = Object.values(store.students).map((s) => ({
          id: s.id,
          name: s.name,
          studentCode: s.studentCode,
          parentCode: s.parentCode,
          studentLogin: s.studentLogin,
          parentLogin: s.parentLogin,
          avatarId: s.avatarId || 'owl',
          completedTables: s.completedTables || [],
          verifiedTables: s.verifiedTables || [],
          tableCorrectCounts: s.tableCorrectCounts || {},
          missionCompletions: s.missionCompletions || {},
          mistakeCounts: s.mistakeCounts || {},
          mistakeHistory: s.mistakeHistory || s.mistakeCounts || {},
          taskMistakeCounts: s.taskMistakeCounts || {},
          recentMistakes: (s.recentMistakes || []).slice(0, 25),
          assignmentProgress: s.assignmentProgress || null,
          activeDays: s.activeDays || [],
          dailyStats: sanitizeDailyStats(s.dailyStats),
          quizHighScore: s.quizHighScore || 0,
          quizBestStreak: s.quizBestStreak || 0,
          quizBestStars: s.quizBestStars || 0,
          totalCorrectAnswers: s.totalCorrectAnswers || 0,
          earnedStars: s.earnedStars || 0,
          teacherStars: s.teacherStars || 0,
          parentStars: s.parentStars || 0,
          starGifts: (s.starGifts || []).slice(0, 15),
          wishNote: s.wishNote || '',
          gamesPlayed: s.gamesPlayed || 0,
          lastActivity: s.lastActivity || '',
          recentActivities: (s.recentActivities || []).slice(0, 12),
          updatedAt: s.updatedAt,
          createdAt: s.createdAt,
        }));

        res.json({
          version: 1,
          exportedAt: new Date().toISOString(),
          dailyAssignment: store.dailyAssignment,
          classStarGoal: store.classStarGoal || 500,
          lessonRatings: (store.lessonRatings || []).slice(0, 200),
          students,
        });
      } catch {
        res.status(500).json({ error: 'Нөөц файл бэлтгэхэд алдаа гарлаа.' });
      }
    }
  );

  // Protected: Restore classroom roster & progress from backup JSON
  app.post(
    '/api/teacher/backup/restore',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const rawStudents = Array.isArray(req.body?.students)
          ? (req.body.students as unknown[]).slice(0, 150)
          : null;
        if (!rawStudents || rawStudents.length === 0) {
          res.status(400).json({
            error: 'Сэргээх сурагчдын мэдээлэл олдсонгүй. Зөв нөөц файл (.json) сонгоно уу.',
          });
          return;
        }

        const result = await withStoreMutation(async () => {
          const store = await readStore();
          const existingLower = new Set(
            Object.values(store.students).map((s) => s.name.toLowerCase())
          );
          const usedCodes = collectUsedCodes(store);
          const now = new Date().toISOString();

          let restoredCount = 0;
          let skippedCount = 0;

          for (const item of rawStudents) {
            if (!item || typeof item !== 'object') continue;
            const obj = item as Record<string, unknown>;
            const name = sanitizeName(obj.name);
            if (name.length < 2) continue;
            const lower = name.toLowerCase();
            if (existingLower.has(lower)) {
              skippedCount += 1;
              continue;
            }
            existingLower.add(lower);

            const requestedId =
              typeof obj.id === 'string' && obj.id.trim().length >= 8
                ? obj.id.trim().slice(0, 64)
                : '';
            const studentId =
              requestedId && !store.students[requestedId]
                ? requestedId
                : crypto.randomUUID();

            const rawStudentCode =
              typeof obj.studentCode === 'string' ? obj.studentCode.trim() : '';
            const studentCode =
              /^\d{4,8}$/.test(rawStudentCode) && !usedCodes.has(rawStudentCode)
                ? (usedCodes.add(rawStudentCode), rawStudentCode)
                : generateUniqueDigits(4, usedCodes);

            const rawParentCode =
              typeof obj.parentCode === 'string' ? obj.parentCode.trim() : '';
            const parentCode =
              /^\d{4,8}$/.test(rawParentCode) && !usedCodes.has(rawParentCode)
                ? (usedCodes.add(rawParentCode), rawParentCode)
                : generateUniqueDigits(5, usedCodes);

            const earnedStars = clampNonNegInt(obj.earnedStars, 50000);
            const teacherStars = clampNonNegInt(obj.teacherStars, 50000);
            const parentStars = clampNonNegInt(obj.parentStars, 50000);

            const rawStarGifts = Array.isArray(obj.starGifts)
              ? (obj.starGifts as unknown[])
                  .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
                  .slice(0, 15)
                  .map((g) => ({
                    id:
                      typeof g.id === 'string' && g.id.trim()
                        ? g.id.trim().slice(0, 64)
                        : crypto.randomUUID(),
                    fromRole: (g.fromRole === 'parent' ? 'parent' : 'teacher') as
                      | 'teacher'
                      | 'parent',
                    stars: Math.max(1, clampNonNegInt(g.stars, 10)),
                    note:
                      typeof g.note === 'string'
                        ? g.note.replace(/\s+/g, ' ').trim().slice(0, 80)
                        : '',
                    timestamp:
                      typeof g.timestamp === 'string' && g.timestamp.trim()
                        ? g.timestamp.trim().slice(0, 40)
                        : now,
                  }))
              : [];

            const rawActivities = Array.isArray(obj.recentActivities)
              ? (obj.recentActivities as unknown[])
                  .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
                  .slice(0, 12)
                  .map((a) => ({
                    id:
                      typeof a.id === 'string' && a.id.trim()
                        ? a.id.trim().slice(0, 64)
                        : crypto.randomUUID(),
                    text: sanitizeActivity(a.text) || 'Нөөцөөс сэргээгдлээ',
                    timestamp:
                      typeof a.timestamp === 'string' && a.timestamp.trim()
                        ? a.timestamp.trim().slice(0, 40)
                        : now,
                  }))
              : [];

            const candidateStudentLogin = normalizeLoginIdentifier(obj.studentLogin);
            const safeStudentLogin =
              isValidLoginIdentifier(candidateStudentLogin) &&
              !Object.values(store.students).some(
                (s) => s.studentLogin === candidateStudentLogin
              )
                ? candidateStudentLogin
                : null;

            const candidateParentLogin = normalizeLoginIdentifier(obj.parentLogin);
            const safeParentLogin =
              isValidLoginIdentifier(candidateParentLogin) &&
              !Object.values(store.students).some(
                (s) => s.parentLogin === candidateParentLogin
              )
                ? candidateParentLogin
                : null;

            store.students[studentId] = {
              id: studentId,
              name,
              studentCode,
              parentCode,
              studentLogin: safeStudentLogin,
              studentPasswordHash: null,
              parentLogin: safeParentLogin,
              parentPasswordHash: null,
              tokenHash: hashToken(crypto.randomBytes(24).toString('hex')),
              avatarId: sanitizeAvatarId(obj.avatarId),
              completedTables: sanitizeCompletedTables(obj.completedTables),
              verifiedTables: sanitizeCompletedTables(obj.verifiedTables),
              tableCorrectCounts: sanitizeTableCounts(obj.tableCorrectCounts),
              missionCompletions: sanitizeMissionCompletions(obj.missionCompletions),
              mistakeCounts: sanitizeMistakeCounts(obj.mistakeCounts),
              mistakeHistory: sanitizeMistakeCounts(
                obj.mistakeHistory || obj.mistakeCounts
              ),
              taskMistakeCounts: sanitizeTaskMistakeCounts(obj.taskMistakeCounts),
              recentMistakes: sanitizeRecentMistakes(obj.recentMistakes),
              assignmentProgress: sanitizeAssignmentProgress(obj.assignmentProgress),
              activeDays: sanitizeActiveDays(obj.activeDays),
              dailyStats: sanitizeDailyStats(obj.dailyStats),
              quizHighScore: clampNonNegInt(obj.quizHighScore, 500),
              quizBestStreak: clampNonNegInt(obj.quizBestStreak, 500),
              quizBestStars: clampNonNegInt(obj.quizBestStars, 3),
              totalCorrectAnswers: clampNonNegInt(obj.totalCorrectAnswers, 50000),
              earnedStars,
              teacherStars,
              parentStars,
              totalStarsEarned: earnedStars + teacherStars + parentStars,
              starGifts: rawStarGifts,
              wishNote: sanitizeWishNote(obj.wishNote),
              gamesPlayed: clampNonNegInt(obj.gamesPlayed, 10000),
              lastActivity:
                sanitizeActivity(obj.lastActivity) || 'Нөөц файлаас сэргээгдлээ',
              recentActivities:
                rawActivities.length > 0
                  ? rawActivities
                  : [
                      {
                        id: crypto.randomUUID(),
                        text: 'Нөөц файлаас сэргээгдлээ',
                        timestamp: now,
                      },
                    ],
              updatedAt:
                typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
                  ? obj.updatedAt.trim().slice(0, 40)
                  : now,
              createdAt:
                typeof obj.createdAt === 'string' && obj.createdAt.trim()
                  ? obj.createdAt.trim().slice(0, 40)
                  : now,
            };
            restoredCount += 1;
          }

          if (Array.isArray(req.body?.lessonRatings)) {
            const incomingRatings = sanitizeLessonRatings(req.body.lessonRatings);
            const byId = new Map<string, LessonRatingRecord>();
            for (const r of [...(store.lessonRatings || []), ...incomingRatings]) {
              if (!byId.has(r.id)) {
                byId.set(r.id, r);
              }
            }
            store.lessonRatings = Array.from(byId.values())
              .sort(
                (a, b) =>
                  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              )
              .slice(0, 200);
          }

          if (
            !store.dailyAssignment &&
            req.body?.dailyAssignment &&
            typeof req.body.dailyAssignment === 'object'
          ) {
            const rawAssign = req.body.dailyAssignment as Record<string, unknown>;
            const tables = sanitizeCompletedTables(rawAssign.tables);
            if (tables.length > 0) {
              store.dailyAssignment = {
                tables,
                title:
                  typeof rawAssign.title === 'string'
                    ? rawAssign.title.replace(/\s+/g, ' ').trim().slice(0, 80)
                    : `${tables.join(', ')}-ийн хүрд давтах даалгавар`,
                updatedAt:
                  typeof rawAssign.updatedAt === 'string'
                    ? rawAssign.updatedAt.trim().slice(0, 40)
                    : now,
              };
            }
          }

          if (
            typeof req.body?.classStarGoal === 'number' &&
            Number.isFinite(req.body.classStarGoal) &&
            req.body.classStarGoal >= 50
          ) {
            store.classStarGoal = Math.min(
              Math.floor(req.body.classStarGoal),
              50000
            );
          }

          await writeStore(store);

          const students = Object.values(store.students)
            .map(toTeacherStudentSummary)
            .sort(
              (a, b) =>
                new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
            );

          return {
            restoredCount,
            skippedCount,
            students,
            dailyAssignment: store.dailyAssignment,
            classStarGoal: store.classStarGoal,
          };
        });

        res.json(result);
      } catch {
        res.status(500).json({ error: 'Нөөц файлаас сэргээхэд алдаа гарлаа.' });
      }
    }
  );

  // Protected: Remove a single student record
  app.delete(
    '/api/teacher/students/:id',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const deleted = await withStoreMutation(async () => {
          const store = await readStore();
          if (!store.students[studentId]) {
            return false;
          }
          delete store.students[studentId];
          await writeStore(store);
          return true;
        });
        if (!deleted) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Устгах үед алдаа гарлаа.' });
      }
    }
  );

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp();
