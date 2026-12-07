import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'classroom.json');
const SECRET_FILE = path.resolve(DATA_DIR, '.signing-secret');
const PORT = Number(process.env.PORT) || 3000;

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

const SIGNING_SECRET = loadOrCreateSigningSecret();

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
  completedTables: number[];
  tableCorrectCounts: Record<string, number>;
  missionCompletions: Record<string, number>;
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars: number;
  teacherStars: number;
  parentStars: number;
  totalStarsEarned: number;
  starGifts: StarGift[];
  gamesPlayed: number;
  lastActivity: string;
  recentActivities: ActivityItem[];
  updatedAt: string;
  createdAt: string;
}

interface ClassroomStore {
  teacherPasscodeHash: string | null;
  students: Record<string, StudentRecord>;
}

let writeQueue: Promise<void> = Promise.resolve();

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

async function readStore(): Promise<ClassroomStore> {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ClassroomStore>;
    const store: ClassroomStore = {
      teacherPasscodeHash:
        typeof parsed.teacherPasscodeHash === 'string'
          ? parsed.teacherPasscodeHash
          : null,
      students:
        parsed.students && typeof parsed.students === 'object'
          ? parsed.students
          : {},
    };

    // Backfill codes & credential fields if any pre-existing student record lacks them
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
      student.missionCompletions = sanitizeMissionCompletions(
        student.missionCompletions
      );
    }
    if (mutated) {
      await writeStore(store);
    }
    return store;
  } catch {
    return { teacherPasscodeHash: null, students: {} };
  }
}

async function writeStore(store: ClassroomStore): Promise<void> {
  const task = writeQueue.then(async () => {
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
  return trimmed.toLowerCase().slice(0, 40);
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

function clampNonNegInt(raw: unknown, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 0;
  return Math.min(Math.floor(raw), max);
}

function sanitizeActivity(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function getEnvTeacherPasscode(): string {
  return (process.env.TEACHER_PASSCODE || '').trim();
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
    completedTables: record.completedTables,
    tableCorrectCounts: record.tableCorrectCounts,
    missionCompletions: record.missionCompletions || {},
    quizHighScore: record.quizHighScore,
    quizBestStreak: record.quizBestStreak,
    quizBestStars: record.quizBestStars,
    totalCorrectAnswers: record.totalCorrectAnswers,
    earnedStars: record.earnedStars,
    teacherStars: record.teacherStars,
    parentStars: record.parentStars,
    totalStarsEarned: record.totalStarsEarned,
    starGifts: record.starGifts,
    gamesPlayed: record.gamesPlayed,
    lastActivity: record.lastActivity,
    recentActivities: record.recentActivities,
    updatedAt: record.updatedAt,
    createdAt: record.createdAt,
  };
}

function toParentReport(record: StudentRecord) {
  return {
    id: record.id,
    name: record.name,
    parentLogin: record.parentLogin,
    hasParentPassword: Boolean(record.parentPasswordHash),
    completedTables: record.completedTables,
    tableCorrectCounts: record.tableCorrectCounts,
    missionCompletions: record.missionCompletions || {},
    quizHighScore: record.quizHighScore,
    quizBestStreak: record.quizBestStreak,
    totalCorrectAnswers: record.totalCorrectAnswers,
    earnedStars: record.earnedStars,
    teacherStars: record.teacherStars,
    parentStars: record.parentStars,
    totalStarsEarned: record.totalStarsEarned,
    starGifts: record.starGifts,
    gamesPlayed: record.gamesPlayed,
    lastActivity: record.lastActivity,
    recentActivities: (record.recentActivities || []).slice(0, 12),
    updatedAt: record.updatedAt,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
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

      const store = await readStore();
      let student: StudentRecord | undefined;

      if (identifier || password) {
        if (!isValidLoginIdentifier(identifier) || !password) {
          res.status(400).json({
            error: 'Нэвтрэх нэр (эсвэл утасны дугаар) болон нууц үгээ оруулна уу.',
          });
          return;
        }
        student = Object.values(store.students).find(
          (s) => s.studentLogin === identifier
        );
        if (
          !student ||
          !student.studentPasswordHash ||
          !verifyHashedSecret(password, student.studentPasswordHash)
        ) {
          res.status(401).json({
            error: 'Нэвтрэх нэр/утасны дугаар эсвэл нууц үг буруу байна.',
          });
          return;
        }
      } else {
        if (!/^\d{4,8}$/.test(code)) {
          res.status(400).json({ error: 'Сурагчийн 4 оронтой кодоо зөв оруулна уу.' });
          return;
        }
        student = Object.values(store.students).find(
          (s) => s.studentCode === code
        );
        if (!student) {
          res.status(401).json({
            error: 'Сурагчийн код олдсонгүй. Багшаасаа кодоо шалгаарай.',
          });
          return;
        }
      }

      const newToken = crypto.randomBytes(24).toString('hex');
      const now = new Date().toISOString();
      student.tokenHash = hashToken(newToken);
      student.updatedAt = now;
      if (student.lastActivity === 'Багш нэрсийн жагсаалтад нэмлээ') {
        student.lastActivity = 'Нэвтэрч эхэллээ';
        student.recentActivities = [
          {
            id: crypto.randomUUID(),
            text: 'Системд нэвтэрч эхэллээ',
            timestamp: now,
          },
          ...student.recentActivities,
        ].slice(0, 12);
      }
      await writeStore(store);

      res.json({
        studentId: student.id,
        studentToken: newToken,
        name: student.name,
        studentCode: student.studentCode,
        studentLogin: student.studentLogin,
        hasStudentPassword: Boolean(student.studentPasswordHash),
        progress: {
          completedTables: student.completedTables,
          tableCorrectCounts: student.tableCorrectCounts,
          missionCompletions: student.missionCompletions || {},
          quizHighScore: student.quizHighScore,
          quizBestStreak: student.quizBestStreak,
          quizBestStars: student.quizBestStars,
          totalCorrectAnswers: student.totalCorrectAnswers,
          earnedStars: student.earnedStars,
          teacherStars: student.teacherStars,
          parentStars: student.parentStars,
          totalStarsEarned: student.totalStarsEarned,
          starGifts: student.starGifts,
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

      const identifier = normalizeLoginIdentifier(req.body?.identifier);
      const password = sanitizePasswordInput(req.body?.password);

      if (!isValidLoginIdentifier(identifier)) {
        res.status(400).json({
          error: 'Нэвтрэх нэр эсвэл утасны дугаар дор хаяж 2 тэмдэгттэй байна.',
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
      const loginTaken = Object.values(store.students).some(
        (s) => s.studentLogin === identifier
      );
      if (loginTaken) {
        res.status(409).json({
          error: 'Энэ нэвтрэх нэр эсвэл утасны дугаар бүртгэлтэй байна. Өөр нэр сонгох эсвэл нэвтэрнэ үү.',
        });
        return;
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
        studentLogin: identifier,
        studentPasswordHash: hashSecret(password),
        parentLogin: null,
        parentPasswordHash: null,
        tokenHash: hashToken(studentToken),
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
      res.status(201).json({
        studentId,
        studentToken,
        name,
        studentCode,
        parentCode,
        studentLogin: identifier,
        hasStudentPassword: true,
      });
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
      if (!student || student.tokenHash !== hashToken(studentToken)) {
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

      const store = await readStore();
      const student = store.students[studentId];
      if (!student || student.tokenHash !== hashToken(studentToken)) {
        res.status(401).json({ error: 'Сурагчийн эрх таарахгүй байна.' });
        return;
      }

      const now = new Date().toISOString();
      const nextName = sanitizeName(req.body?.name);
      if (nextName.length >= 2) {
        student.name = nextName;
      }

      const completedTables = sanitizeCompletedTables(req.body?.completedTables);
      const tableCorrectCounts = sanitizeTableCounts(req.body?.tableCorrectCounts);
      const incomingMissions = sanitizeMissionCompletions(
        req.body?.missionCompletions
      );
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

      student.completedTables = completedTables;
      student.tableCorrectCounts = tableCorrectCounts;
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
      res.json({
        ok: true,
        updatedAt: now,
        missionCompletions: student.missionCompletions,
        earnedStars: student.earnedStars,
        teacherStars: student.teacherStars,
        parentStars: student.parentStars,
        totalStarsEarned: student.totalStarsEarned,
        starGifts: student.starGifts,
      });
    } catch {
      res.status(500).json({ error: 'Явц хадгалахад алдаа гарлаа.' });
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
        report: toParentReport(student),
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

      res.json({ ok: true, report: toParentReport(student) });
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
      res.json({ report: toParentReport(student) });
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

      res.json({ report: toParentReport(student) });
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
      res.json({ configured });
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
        typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (passcode.length < 4 || passcode.length > 50) {
        res.status(400).json({
          error: 'Нууц код 4-өөс 50 тэмдэгттэй байх ёстой.',
        });
        return;
      }

      const store = await readStore();
      if (store.teacherPasscodeHash) {
        res.status(409).json({
          error: 'Багшийн нууц код аль хэдийн тохируулагдсан байна.',
        });
        return;
      }

      store.teacherPasscodeHash = hashSecret(passcode);
      await writeStore(store);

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
        typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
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
        res.json({ students });
      } catch {
        res.status(500).json({ error: 'Сурагчдын мэдээллийг уншихад алдаа гарлаа.' });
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
        const namesArray: string[] = Array.isArray(req.body?.names)
          ? (req.body.names as unknown[]).map((x) => String(x))
          : rawText
              .split(/[\r\n,;]+/)
              .map((s: string) =>
                s
                  .replace(/^\s*\d+\s*[.)\-:\t]+\s*/, '')
                  .replace(/\t+/g, ' ')
                  .trim()
              )
              .filter(Boolean);

        const cleanedNames = namesArray
          .map((n: string) => sanitizeName(n))
          .filter((n: string) => n.length >= 2)
          .slice(0, 120);

        if (cleanedNames.length === 0) {
          res.status(400).json({
            error: 'Дор хаяж нэг сурагчийн нэр (2+ үсэгтэй) оруулна уу.',
          });
          return;
        }

        const store = await readStore();
        const existingLower = new Set(
          Object.values(store.students).map((s) => s.name.toLowerCase())
        );
        const usedCodes = collectUsedCodes(store);
        const now = new Date().toISOString();

        let addedCount = 0;
        let skippedCount = 0;

        for (const name of cleanedNames) {
          const lower = name.toLowerCase();
          if (existingLower.has(lower)) {
            skippedCount += 1;
            continue;
          }
          existingLower.add(lower);
          const studentId = crypto.randomUUID();
          const initialToken = crypto.randomBytes(24).toString('hex');
          const studentCode = generateUniqueDigits(4, usedCodes);
          const parentCode = generateUniqueDigits(5, usedCodes);

          store.students[studentId] = {
            id: studentId,
            name,
            studentCode,
            parentCode,
            studentLogin: null,
            studentPasswordHash: null,
            parentLogin: null,
            parentPasswordHash: null,
            tokenHash: hashToken(initialToken),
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

        res.status(201).json({ addedCount, skippedCount, students });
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

  // Protected: Remove a single student record
  app.delete(
    '/api/teacher/students/:id',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      try {
        const studentId = String(req.params.id || '').trim();
        const store = await readStore();
        if (!store.students[studentId]) {
          res.status(404).json({ error: 'Сурагч олдсонгүй.' });
          return;
        }
        delete store.students[studentId];
        await writeStore(store);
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
