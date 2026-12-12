import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  Users,
  Copy,
  Check,
  RefreshCw,
  Lock,
  Trash2,
  LogOut,
  Search,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Upload,
  KeyRound,
  Star,
  Phone,
  BarChart3,
  Printer,
  Flame,
  Target,
  AlertTriangle,
  Clock,
  Download,
  Eye,
  EyeOff,
  Award,
  FileSpreadsheet,
  Eraser,
} from 'lucide-react';
import { ALL_TABLES, STAR_MISSIONS, getAvatarById } from '../data/tables';
import {
  DailyAssignment,
  MistakeLogItem,
  AssignmentProgress,
  LessonRatingItem,
  LessonRatingSummary,
  DailyStatEntry,
  calculateDailyStreak,
  computeFairDayMaxStars,
  computeFairMaxEarnedStars,
} from '../utils/storage';
import { sound } from '../utils/sound';
import { TeacherDailyCharts } from './TeacherDailyCharts';
import { CertificateModal } from './CertificateModal';
import { TeacherReportExport } from './TeacherReportExport';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  PRIMARY_TEACHER_EMAIL,
  TEACHER_REDIRECT_FLAG,
  completeTeacherRedirectSignIn,
  formatGoogleAuthError,
  isEmbeddedFrame,
  signInTeacherWithGoogle,
  signInTeacherWithRedirect,
  signOutTeacherFromGoogle,
} from '../firebase';
import {
  checkLocalLegacyStudentCount,
  cloudFetch as fetch,
  migrateLocalRosterToCloud,
  subscribeTeacherClassroom,
} from '../services/classroomCloud';

interface ActivityItem {
  id: string;
  text: string;
  timestamp: string;
}

export interface StarGiftItem {
  id: string;
  fromRole: 'teacher' | 'parent';
  stars: number;
  note: string;
  timestamp: string;
}

export interface StudentSummary {
  id: string;
  name: string;
  studentCode: string;
  parentCode: string;
  studentLogin: string | null;
  hasStudentPassword: boolean;
  parentLogin: string | null;
  hasParentPassword: boolean;
  avatarId?: string;
  completedTables: number[];
  tableCorrectCounts: Record<string, number>;
  missionCompletions?: Record<string, number>;
  mistakeCounts?: Record<string, number>;
  mistakeHistory?: Record<string, number>;
  taskMistakeCounts?: Record<string, number>;
  recentMistakes?: MistakeLogItem[];
  assignmentProgress?: AssignmentProgress | null;
  activeDays?: string[];
  dailyStats?: Record<string, DailyStatEntry>;
  quizHighScore: number;
  quizBestStreak: number;
  quizBestStars: number;
  totalCorrectAnswers: number;
  earnedStars?: number;
  teacherStars?: number;
  parentStars?: number;
  totalStarsEarned: number;
  starGifts?: StarGiftItem[];
  gamesPlayed: number;
  lastActivity: string;
  recentActivities: ActivityItem[];
  updatedAt: string;
  createdAt: string;
}

function getTaskLabel(taskKey: string): string {
  if (taskKey === 'assigned') return '📌 Өдрийн даалгавар';
  if (taskKey === 'quiz') return '⚡ Хурдны тэмцээн';
  if (taskKey === 'word') return '📝 Өгүүлбэртэй бодлого';
  if (taskKey.startsWith('mission:')) {
    const missionId = taskKey.slice('mission:'.length);
    const mission = STAR_MISSIONS.find((m) => m.id === missionId);
    if (mission) return `${mission.emoji} ${mission.title}`;
  }
  if (taskKey.startsWith('table:')) {
    const num = Number(taskKey.slice('table:'.length));
    if (num >= 1 && num <= 10) return `${num}-ийн хүрдний дасгал`;
  }
  return taskKey;
}

interface TeacherDashboardProps {
  isOpen: boolean;
  onClose: () => void;
  teacherToken: string | null;
  onSetTeacherToken: (token: string | null) => void;
  onRosterUpdated?: () => void;
}

function formatTimeMn(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleString('mn-MN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  isOpen,
  onClose,
  teacherToken,
  onSetTeacherToken,
  onRosterUpdated,
}) => {
  const [isConfigured, setIsConfigured] = useState<boolean | null>(null);
  const [managedByEnv, setManagedByEnv] = useState<boolean>(false);
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [showPasscode, setShowPasscode] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [showRedirectButton, setShowRedirectButton] = useState<boolean>(
    () => !isEmbeddedFrame()
  );

  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [loadingStudents, setLoadingStudents] = useState<boolean>(false);
  const [hasLoadedStudents, setHasLoadedStudents] = useState<boolean>(false);
  const [storageMode, setStorageMode] = useState<
    'postgres' | 'file' | 'firestore' | null
  >('firestore');
  const [legacyLocalCount, setLegacyLocalCount] = useState<number>(0);
  const [migratePasscode, setMigratePasscode] = useState<string>('');
  const [migratingLegacy, setMigratingLegacy] = useState<boolean>(false);
  const [migrateMessage, setMigrateMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState<boolean>(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [fetchError, setFetchError] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedAllCodes, setCopiedAllCodes] = useState<boolean>(false);
  const [copiedParentId, setCopiedParentId] = useState<string | null>(null);
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showCertificateModal, setShowCertificateModal] = useState<boolean>(false);
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [confirmClearMistakes, setConfirmClearMistakes] = useState<boolean>(false);
  const [clearingMistakes, setClearingMistakes] = useState<boolean>(false);
  const [clearMistakesFeedback, setClearMistakesFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Per-student credential edit state
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
  const [editStudentCode, setEditStudentCode] = useState<string>('');
  const [editStudentLogin, setEditStudentLogin] = useState<string>('');
  const [editStudentPw, setEditStudentPw] = useState<string>('');
  const [editParentLogin, setEditParentLogin] = useState<string>('');
  const [editParentPw, setEditParentPw] = useState<string>('');
  const [credSaving, setCredSaving] = useState<boolean>(false);
  const [credFeedback, setCredFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Per-student star gifting state
  const [awardingStudentId, setAwardingStudentId] = useState<string | null>(null);
  const [awardStarsCount, setAwardStarsCount] = useState<number>(2);
  const [awardNote, setAwardNote] = useState<string>('');
  const [awardSaving, setAwardSaving] = useState<boolean>(false);
  const [adjustEarnedInput, setAdjustEarnedInput] = useState<string>('');
  const [adjustSaving, setAdjustSaving] = useState<boolean>(false);
  const [rebalancingStars, setRebalancingStars] = useState<boolean>(false);
  const [rebalanceFeedback, setRebalanceFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [awardFeedback, setAwardFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Bulk roster import state
  const [showAddRoster, setShowAddRoster] = useState<boolean>(false);
  const [rosterText, setRosterText] = useState<string>('');
  const [rosterSaving, setRosterSaving] = useState<boolean>(false);
  const [rosterFeedback, setRosterFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Bulk parent phone & password assignment state
  const [showBulkParentPhones, setShowBulkParentPhones] = useState<boolean>(false);
  const [bulkPhoneMap, setBulkPhoneMap] = useState<Record<string, string>>({});
  const [bulkPwMap, setBulkPwMap] = useState<Record<string, string>>({});
  const [bulkPwMode, setBulkPwMode] = useState<'phone' | 'shared' | 'manual'>('phone');
  const [bulkSharedPw, setBulkSharedPw] = useState<string>('1234');
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [showBulkPasteBox, setShowBulkPasteBox] = useState<boolean>(false);
  const [bulkPhoneSaving, setBulkPhoneSaving] = useState<boolean>(false);
  const [bulkPhoneFeedback, setBulkPhoneFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Teacher workspace tabs & progress evaluation filters
  const [activeTab, setActiveTab] = useState<'progress' | 'manage' | 'ratings'>('progress');
  const [lessonRatings, setLessonRatings] = useState<LessonRatingItem[]>([]);
  const [lessonRatingSummary, setLessonRatingSummary] =
    useState<LessonRatingSummary | null>(null);
  const [ratingLessonFilter, setRatingLessonFilter] = useState<string>('all');
  const [progressFilter, setProgressFilter] = useState<
    | 'all'
    | 'assign_done'
    | 'assign_pending'
    | 'mistakes'
    | 'master'
    | 'practicing'
    | 'not_started'
  >('all');
  const [progressSort, setProgressSort] = useState<
    'tables' | 'score' | 'stars' | 'mistakes' | 'name' | 'recent'
  >('tables');
  const [selectedTableFilter, setSelectedTableFilter] = useState<number | null>(
    null
  );
  const [selectedMistakeFact, setSelectedMistakeFact] = useState<string | null>(
    null
  );
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null);
  const [selectedAssignmentOverviewId, setSelectedAssignmentOverviewId] =
    useState<string | null>(null);
  const [showFullMatrix, setShowFullMatrix] = useState<boolean>(true);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  // Daily homework assignment & class star goal state
  const [showAssignmentBox, setShowAssignmentBox] = useState<boolean>(false);
  const [assignTables, setAssignTables] = useState<number[]>([]);
  const [assignTitle, setAssignTitle] = useState<string>('');
  const [classStarGoalInput, setClassStarGoalInput] = useState<number>(500);
  const [currentAssignment, setCurrentAssignment] =
    useState<DailyAssignment | null>(null);
  const [assignSaving, setAssignSaving] = useState<boolean>(false);
  const [assignFeedback, setAssignFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Printable login cards & class report modal state
  const [showPrintCards, setShowPrintCards] = useState<boolean>(false);
  const [showPrintReport, setShowPrintReport] = useState<boolean>(false);

  const shareUrl =
    typeof window !== 'undefined' ? window.location.origin : '';
  const defaultStudentUrl =
    typeof window !== 'undefined' &&
    /^ais-(dev|pre|mob)-/i.test(window.location.hostname)
      ? 'https://twoahurdmun.onrender.com'
      : shareUrl;
  const [printShareUrl, setPrintShareUrl] = useState<string>(defaultStudentUrl);

  const handleDownloadPrintableCardsHtml = () => {
    const esc = (raw: string) =>
      raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const urlText = esc(printShareUrl.trim() || shareUrl);
    const cardsHtml = students
      .map(
        (s) => `
      <div class="card">
        <div class="card-head">
          <div class="name">🌟 2а анги — ${esc(s.name)}</div>
          <div class="brand">Хүрдний ертөнц</div>
        </div>
        <div class="cols">
          <div class="box stu">
            <div class="label">🎒 Сурагч (Нууц код)</div>
            <div class="code">Код: ${esc(s.studentCode)}</div>
            ${
              s.studentLogin
                ? `<div class="sub">Нэвтрэх нэр: ${esc(s.studentLogin)}</div>`
                : `<div class="sub">Нэвтрэх нэргүй шууд кодоор орно</div>`
            }
          </div>
          <div class="box par">
            <div class="label">👨‍👩‍👧 Эцэг эх</div>
            <div class="code">Код: ${esc(s.parentCode)}</div>
            ${
              s.parentLogin
                ? `<div class="sub">Утас: ${esc(s.parentLogin)}</div>`
                : `<div class="sub">Эцэг эхийн булангаас орно</div>`
            }
          </div>
        </div>
        <div class="url">Хаяг: ${urlText}</div>
      </div>`
      )
      .join('\n');

    const html = `<!doctype html>
<html lang="mn">
<head>
  <meta charset="utf-8" />
  <title>2а ангийн сурагчдын нэвтрэх карт (${students.length})</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; margin: 0; padding: 16px; color: #0f172a; background: #f8fafc; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bar { max-width: 820px; margin: 0 auto 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 12px 16px; }
    .bar h1 { font-size: 16px; margin: 0; }
    .bar button { background: #0284c7; color: #fff; border: none; border-radius: 10px; padding: 10px 18px; font-weight: 700; font-size: 14px; cursor: pointer; }
    .bar button:hover { background: #0369a1; }
    .grid { max-width: 820px; margin: 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .card { border: 2px dashed #94a3b8; border-radius: 14px; padding: 12px; background: #fff; break-inside: avoid; page-break-inside: avoid; }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 8px; }
    .name { font-weight: 800; font-size: 14px; }
    .brand { font-size: 11px; color: #64748b; white-space: nowrap; }
    .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .box { border-radius: 10px; padding: 8px; border: 1px solid #cbd5e1; }
    .stu { background: #f0f9ff; border-color: #bae6fd; }
    .par { background: #fff1f2; border-color: #fecdd3; }
    .label { font-size: 11px; font-weight: 700; color: #0f172a; }
    .code { font-size: 15px; font-weight: 900; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .sub { font-size: 10px; color: #475569; margin-top: 2px; word-break: break-word; }
    .url { font-size: 10px; color: #475569; margin-top: 8px; word-break: break-all; }
    @media print {
      body { background: #fff; padding: 0; }
      .bar { display: none !important; }
      .grid { max-width: none; gap: 8px; }
    }
  </style>
</head>
<body>
  <div class="bar">
    <h1>🖨️ 2а ангийн сурагч ба эцэг эхийн нэвтрэх карт (${students.length} хүүхэд)</h1>
    <button type="button" onclick="window.print()">Хэвлэх (Print)</button>
  </div>
  <div class="grid">${cardsHtml}
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateSlug = new Date().toISOString().slice(0, 10);
    link.download = `2a-angi-nevtreh-kart-${dateSlug}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const checkStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/teacher/status');
      if (res.ok) {
        const data = (await res.json()) as {
          configured?: boolean;
          managedByEnv?: boolean;
          storageMode?: 'postgres' | 'file' | 'firestore';
        };
        setIsConfigured(Boolean(data.configured));
        setManagedByEnv(Boolean(data.managedByEnv));
        if (
          data.storageMode === 'postgres' ||
          data.storageMode === 'file' ||
          data.storageMode === 'firestore'
        ) {
          setStorageMode(data.storageMode);
        }
        return;
      }
      setAuthError('Серверийн төлөв шалгахад алдаа гарлаа.');
    } catch {
      setAuthError('Сервертэй холбогдож чадсангүй.');
    }
  }, []);

  const fetchStudents = useCallback(async () => {
    if (!teacherToken) return;
    setLoadingStudents(true);
    setFetchError('');
    try {
      const res = await fetch('/api/teacher/students', {
        headers: {
          Authorization: `Bearer ${teacherToken}`,
        },
      });
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setFetchError(errBody.error || 'Сурагчдын мэдээллийг татахад алдаа гарлаа.');
        return;
      }
      const data = (await res.json()) as {
        students: StudentSummary[];
        dailyAssignment?: DailyAssignment | null;
        classStarGoal?: number;
        lessonRatings?: LessonRatingItem[];
        lessonRatingSummary?: LessonRatingSummary;
        storageMode?: 'postgres' | 'file' | 'firestore';
      };
      setStudents(Array.isArray(data.students) ? data.students : []);
      if (Array.isArray(data.lessonRatings)) {
        setLessonRatings(data.lessonRatings);
      }
      if (data.lessonRatingSummary) {
        setLessonRatingSummary(data.lessonRatingSummary);
      }
      if (data.storageMode === 'postgres' || data.storageMode === 'file') {
        setStorageMode(data.storageMode);
      }
      if (data.dailyAssignment !== undefined) {
        setCurrentAssignment(data.dailyAssignment);
        setAssignTables(data.dailyAssignment?.tables || []);
        setAssignTitle(data.dailyAssignment?.title || '');
      }
      if (typeof data.classStarGoal === 'number') {
        setClassStarGoalInput(data.classStarGoal);
      }
    } catch {
      setFetchError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setLoadingStudents(false);
      setHasLoadedStudents(true);
    }
  }, [teacherToken, onSetTeacherToken]);

  useEffect(() => {
    if (!teacherToken) {
      setHasLoadedStudents(false);
      setStudents([]);
      setFetchError('');
    }
  }, [teacherToken]);

  useEffect(() => {
    let cancelled = false;
    void completeTeacherRedirectSignIn().then(({ user, error }) => {
      if (cancelled) return;
      try {
        sessionStorage.removeItem(TEACHER_REDIRECT_FLAG);
      } catch {
        // Ignore restricted sessionStorage
      }
      if (user) {
        if (!user.emailVerified) {
          setAuthError('Баталгаажсан Google хаягаар нэвтэрнэ үү.');
          void signOutTeacherFromGoogle();
          return;
        }
        onSetTeacherToken(`firebase:${user.uid}`);
        setAuthError('');
      } else if (error) {
        const info = formatGoogleAuthError(error);
        setAuthError(info.message);
        if (info.showRedirectOption) setShowRedirectButton(true);
      }
    });

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified) {
        onSetTeacherToken(`firebase:${user.uid}`);
        setAuthError('');
      } else {
        onSetTeacherToken(null);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [onSetTeacherToken]);

  useEffect(() => {
    if (!isOpen) return;
    if (!teacherToken) {
      checkStatus();
      return;
    }
    void fetchStudents();
    void checkLocalLegacyStudentCount().then((cnt) => setLegacyLocalCount(cnt));
    const unsubscribeLive = subscribeTeacherClassroom(() => {
      void fetchStudents();
    });
    return () => {
      unsubscribeLive();
    };
  }, [isOpen, teacherToken, checkStatus, fetchStudents]);

  const inflatedStudents = useMemo(() => {
    return students
      .map((s) => {
        const curEarned = Math.max(
          0,
          Math.floor(s.earnedStars ?? s.totalStarsEarned ?? 0)
        );
        const fairMax = computeFairMaxEarnedStars(s);
        let trimmedFromDays = 0;
        for (const d of Object.values(s.dailyStats || {})) {
          if (!d) continue;
          const dayMax = computeFairDayMaxStars(d);
          if (d.stars > dayMax) {
            trimmedFromDays += d.stars - dayMax;
          }
        }
        const targetEarned = Math.min(
          Math.max(0, curEarned - trimmedFromDays),
          fairMax
        );
        return {
          student: s,
          curEarned,
          fairMax: targetEarned,
          needsFix: curEarned > fairMax || trimmedFromDays > 0,
        };
      })
      .filter((item) => item.needsFix);
  }, [students]);

  if (!isOpen) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setAuthError('Нууц кодоо оруулна уу.');
      return;
    }
    if (!isConfigured && trimmed.length < 4) {
      setAuthError('Нууц код дор хаяж 4 тэмдэгттэй байх ёстой.');
      return;
    }
    setAuthLoading(true);
    try {
      const endpoint = isConfigured ? '/api/teacher/login' : '/api/teacher/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Нэвтрэхэд алдаа гарлаа.');
        if (res.status === 409) {
          setIsConfigured(endpoint === '/api/teacher/setup');
          void checkStatus();
        }
        return;
      }
      sound.playCorrect();
      setPasscodeInput('');
      setShowPasscode(false);
      onSetTeacherToken(data.token);
    } catch {
      setAuthError('Сервертэй холбогдоход алдаа гарлаа.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAddRoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherToken) return;
    setRosterFeedback(null);

    if (!rosterText.trim()) {
      setRosterFeedback({
        type: 'error',
        text: 'Сурагчдын нэрсийг бичнэ үү.',
      });
      return;
    }

    setRosterSaving(true);
    try {
      const res = await fetch('/api/teacher/roster', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({ rawText: rosterText }),
      });
      const data = (await res.json()) as {
        addedCount?: number;
        skippedCount?: number;
        students?: StudentSummary[];
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул нууц кодоороо дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        setRosterFeedback({
          type: 'error',
          text: data.error || 'Нэрс хадгалахад алдаа гарлаа.',
        });
        return;
      }

      sound.playCorrect();
      if (Array.isArray(data.students)) {
        setStudents(data.students);
        setHasLoadedStudents(true);
      }
      setRosterText('');
      const added = data.addedCount || 0;
      const skipped = data.skippedCount || 0;
      if (added > 0) {
        setShowAddRoster(false);
      }
      setRosterFeedback({
        type: 'success',
        text:
          skipped > 0
            ? `${added} сурагч нэмэгдлээ (${skipped} давхардсан нэр алгасав).`
            : `${added} сурагч амжилттай нэмэгдлээ!`,
      });
      if (onRosterUpdated) {
        onRosterUpdated();
      }
    } catch {
      setRosterFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setRosterSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (!teacherToken) return;
    sound.playPop();
    setBackupFeedback(null);
    setBackupBusy(true);
    try {
      const res = await fetch('/api/teacher/backup', {
        headers: {
          Authorization: `Bearer ${teacherToken}`,
        },
      });
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        setBackupFeedback({
          type: 'error',
          text: 'Нөөц файл татахад алдаа гарлаа.',
        });
        return;
      }
      const payload = await res.json();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `2a-angii-hurd-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      sound.playCorrect();
      setBackupFeedback({
        type: 'success',
        text: `${students.length} сурагчийн мэдээлэл ба кодтой нөөц файл татагдлаа.`,
      });
    } catch {
      setBackupFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !teacherToken) return;

    setBackupFeedback(null);
    setBackupBusy(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        students?: unknown[];
        dailyAssignment?: unknown;
        classStarGoal?: unknown;
      };
      if (!parsed || !Array.isArray(parsed.students) || parsed.students.length === 0) {
        setBackupFeedback({
          type: 'error',
          text: 'Энэ файлд сурагчийн жагсаалт олдсонгүй. Нөөц .json файлаа шалгана уу.',
        });
        return;
      }

      const res = await fetch('/api/teacher/backup/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({
          students: parsed.students,
          dailyAssignment: parsed.dailyAssignment,
          classStarGoal: parsed.classStarGoal,
        }),
      });
      const data = (await res.json()) as {
        restoredCount?: number;
        skippedCount?: number;
        students?: StudentSummary[];
        dailyAssignment?: DailyAssignment | null;
        classStarGoal?: number;
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        setBackupFeedback({
          type: 'error',
          text: data.error || 'Нөөц файлаас сэргээхэд алдаа гарлаа.',
        });
        return;
      }

      sound.playCorrect();
      if (Array.isArray(data.students)) {
        setStudents(data.students);
        setHasLoadedStudents(true);
      }
      if (data.dailyAssignment !== undefined) {
        setCurrentAssignment(data.dailyAssignment);
        setAssignTables(data.dailyAssignment?.tables || []);
        setAssignTitle(data.dailyAssignment?.title || '');
      }
      if (typeof data.classStarGoal === 'number') {
        setClassStarGoalInput(data.classStarGoal);
      }
      const restored = data.restoredCount || 0;
      const skipped = data.skippedCount || 0;
      setShowAddRoster(false);
      setBackupFeedback({
        type: 'success',
        text:
          skipped > 0
            ? `${restored} сурагч нөөцөөс сэргээгдлээ (${skipped} давхардсан нэр алгасав).`
            : `${restored} сурагчийн мэдээлэл ба кодууд амжилттай сэргээгдлээ!`,
      });
      if (onRosterUpdated) {
        onRosterUpdated();
      }
    } catch {
      setBackupFeedback({
        type: 'error',
        text: 'Файл унших эсвэл сэргээхэд алдаа гарлаа. Зөв .json файл сонгоно уу.',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRosterFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRosterText((prev) =>
        prev.trim() ? `${prev.trim()}\n${content}` : content
      );
      setRosterFeedback(null);
    } catch {
      setRosterFeedback({
        type: 'error',
        text: 'Файл уншихад алдаа гарлаа.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const parsedPreviewNames = rosterText
    .split(/[\r\n,;]+/)
    .map((s) =>
      s
        .trim()
        .replace(/^🌟\s*2а ангийн.*$/i, '')
        .replace(/^https?:\/\/.*$/i, '')
        .replace(/^\s*\d+\s*[.)\-:\t]+\s*/, '')
        .replace(/[|—\-]\s*Сурагчийн код\s*:.*$/i, '')
        .replace(/[|—]\s*Эцэг эх\s*:.*$/i, '')
        .replace(/\s*[,|\-–—\s]+\s*\d{4,8}$/, '')
        .replace(/\t+/g, ' ')
        .trim()
    )
    .filter((n) => n.length >= 2);

  const handleCopyLink = async () => {
    sound.playPop();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const toggleBulkParentPhones = () => {
    sound.playPop();
    setBulkPhoneFeedback(null);
    setShowBulkParentPhones((prev) => {
      const next = !prev;
      if (next) {
        const initialPhones: Record<string, string> = {};
        for (const s of students) {
          initialPhones[s.id] = s.parentLogin || '';
        }
        setBulkPhoneMap(initialPhones);
        setBulkPwMap({});
      }
      return next;
    });
  };

  const handleApplyBulkPaste = () => {
    sound.playPop();
    setBulkPhoneFeedback(null);
    const lines = bulkPasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const nextPhones = { ...bulkPhoneMap };
    const nextPws = { ...bulkPwMap };
    let matchedCount = 0;

    for (const line of lines) {
      const cleanedLine = line.replace(/^\s*\d+\s*[.)\-:\t]+\s*/, '').trim();
      const phoneMatch = cleanedLine.match(/(?:\+?976[\s\-]?)?(\d{4}[\s\-]?\d{4})/);
      if (!phoneMatch) continue;
      const digits = phoneMatch[1].replace(/\D/g, '');
      const phoneIdx = phoneMatch.index ?? -1;
      const beforePhone =
        phoneIdx > 0
          ? cleanedLine
              .slice(0, phoneIdx)
              .replace(/[,;\-:\t]+$/, '')
              .trim()
              .toLowerCase()
          : '';
      const afterPhone =
        phoneIdx >= 0
          ? cleanedLine
              .slice(phoneIdx + phoneMatch[0].length)
              .replace(/^[,;\-:\t]+/, '')
              .trim()
          : '';

      if (!beforePhone) continue;
      const matched = students.find((s) => {
        const lowerName = s.name.toLowerCase();
        const shortName = lowerName.replace(/^[а-яөүёa-z]+\./i, '').trim();
        return (
          lowerName === beforePhone ||
          shortName === beforePhone ||
          lowerName.includes(beforePhone) ||
          beforePhone.includes(shortName)
        );
      });
      if (matched) {
        nextPhones[matched.id] = digits;
        if (afterPhone && afterPhone.length >= 4 && afterPhone.length <= 64) {
          nextPws[matched.id] = afterPhone;
        }
        matchedCount += 1;
      }
    }

    setBulkPhoneMap(nextPhones);
    setBulkPwMap(nextPws);
    if (matchedCount > 0) {
      sound.playCorrect();
      setBulkPhoneFeedback({
        type: 'success',
        text: `${matchedCount} сурагчийн эцэг эхийн дугаар хүснэгтэд орлоо! Доороос шалгаад Хадгалах дарна уу.`,
      });
      setShowBulkPasteBox(false);
    } else {
      setBulkPhoneFeedback({
        type: 'error',
        text: 'Сурагчийн нэр болон 8 оронтой утасны дугаар таарсангүй (ж.нь: Г.Батдорж 99112233).',
      });
    }
  };

  const handleSaveBulkParentPhones = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherToken) return;
    setBulkPhoneSaving(true);
    setBulkPhoneFeedback(null);

    const entries = students
      .map((s) => ({
        studentId: s.id,
        parentLogin: (bulkPhoneMap[s.id] ?? s.parentLogin ?? '').trim(),
        parentPassword: (bulkPwMap[s.id] ?? '').trim(),
      }))
      .filter((item) => item.parentLogin.length > 0);

    if (entries.length === 0) {
      setBulkPhoneSaving(false);
      setBulkPhoneFeedback({
        type: 'error',
        text: 'Дор хаяж нэг эцэг эхийн утасны дугаар бичнэ үү.',
      });
      return;
    }

    try {
      const res = await fetch('/api/teacher/parent-phones', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({
          entries,
          passwordMode: bulkPwMode,
          sharedPassword: bulkSharedPw,
        }),
      });
      const data = (await res.json()) as {
        updatedCount?: number;
        students?: StudentSummary[];
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул нууц кодоороо дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        setBulkPhoneFeedback({
          type: 'error',
          text: data.error || 'Хадгалахад алдаа гарлаа.',
        });
        return;
      }

      sound.playCelebrate();
      if (Array.isArray(data.students)) {
        setStudents(data.students);
      }
      setBulkPwMap({});
      setBulkPhoneFeedback({
        type: 'success',
        text: `${data.updatedCount ?? entries.length} эцэг эхийн утасны дугаар ба нууц үг амжилттай хадгалагдлаа!`,
      });
    } catch {
      setBulkPhoneFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setBulkPhoneSaving(false);
    }
  };

  const handleSaveStudentCreds = async (
    e: React.FormEvent,
    studentId: string
  ) => {
    e.preventDefault();
    if (!teacherToken) return;
    setCredSaving(true);
    setCredFeedback(null);
    try {
      const res = await fetch(
        `/api/teacher/students/${encodeURIComponent(studentId)}/credentials`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherToken}`,
          },
          body: JSON.stringify({
            studentCode: editStudentCode,
            parentLogin: editParentLogin,
            parentPassword: editParentPw,
          }),
        }
      );
      const data = (await res.json()) as {
        student?: StudentSummary;
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул нууц кодоороо дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok || !data.student) {
        setCredFeedback({
          type: 'error',
          text: data.error || 'Хадгалахад алдаа гарлаа.',
        });
        return;
      }
      sound.playCorrect();
      setStudents((prev) =>
        prev.map((item) => (item.id === studentId ? data.student! : item))
      );
      setEditParentPw('');
      const missingPwParts: string[] = [];
      if (data.student.parentLogin && !data.student.hasParentPassword) {
        missingPwParts.push('эцэг эхийн нууц үг');
      }
      setCredFeedback({
        type: 'success',
        text:
          missingPwParts.length > 0
            ? `Хадгалагдлаа! Эцэг эхийг утас/нэрээр нэвтрүүлдэг болгохын тулд ${missingPwParts.join(' болон ')} мөн тохируулаарай.`
            : 'Нууц код болон эцэг эхийн мэдээлэл амжилттай хадгалагдлаа!',
      });
    } catch {
      setCredFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setCredSaving(false);
    }
  };

  const updateStudentStars = async (
    studentId: string,
    opts: { earnedStars?: number; dateStr?: string; dayStars?: number }
  ): Promise<{ ok: boolean; student?: StudentSummary; error?: string }> => {
    if (!teacherToken) {
      return { ok: false, error: 'Багшийн эрхээр нэвтэрнэ үү.' };
    }
    try {
      const res = await fetch(
        `/api/teacher/students/${encodeURIComponent(studentId)}/set-stars`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherToken}`,
          },
          body: JSON.stringify(opts),
        }
      );
      const data = (await res.json()) as {
        student?: StudentSummary;
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        const msg = 'Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      if (!res.ok || !data.student) {
        return { ok: false, error: data.error || 'Од засахад алдаа гарлаа.' };
      }
      sound.playCorrect();
      setStudents((prev) =>
        prev.map((item) => (item.id === studentId ? data.student! : item))
      );
      onRosterUpdated?.();
      return { ok: true, student: data.student };
    } catch {
      return { ok: false, error: 'Сервертэй холбогдож чадсангүй.' };
    }
  };

  const handleRebalanceInflatedStars = async () => {
    if (!teacherToken || rebalancingStars) return;
    setRebalancingStars(true);
    setRebalanceFeedback(null);
    try {
      const res = await fetch('/api/teacher/rebalance-inflated-stars', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        fixedCount?: number;
        students?: StudentSummary[];
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok || !Array.isArray(data.students)) {
        setRebalanceFeedback({
          type: 'error',
          text: data.error || 'Илүү одыг тэгшлэхэд алдаа гарлаа.',
        });
        return;
      }
      sound.playCelebrate();
      setStudents(data.students);
      onRosterUpdated?.();
      setRebalanceFeedback({
        type: 'success',
        text: `${data.fixedCount || 0} сурагчийн давхардаж орсон одыг бодсон бодлогод нь тааруулан тэгшилж, ангийн нийт одыг шинэчиллээ ✓`,
      });
    } catch {
      setRebalanceFeedback({
        type: 'error',
        text: 'Сервертэй холбогдож чадсангүй.',
      });
    } finally {
      setRebalancingStars(false);
    }
  };

  const handleSetStudentEarnedStars = async (student: StudentSummary) => {
    const parsed = Number.parseInt(adjustEarnedInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50000) {
      setAwardFeedback({
        type: 'error',
        text: '0-ээс дээш зөв бүхэл тоо оруулна уу.',
      });
      return;
    }
    setAdjustSaving(true);
    setAwardFeedback(null);
    const result = await updateStudentStars(student.id, { earnedStars: parsed });
    setAdjustSaving(false);
    if (!result.ok || !result.student) {
      setAwardFeedback({
        type: 'error',
        text: result.error || 'Од засахад алдаа гарлаа.',
      });
      return;
    }
    setAdjustEarnedInput(String(result.student.earnedStars ?? parsed));
    setAwardFeedback({
      type: 'success',
      text: `${result.student.name} сурагчийн дасгалын одыг ${parsed} ⭐ болгож заслаа.`,
    });
  };

  const handleAwardStars = async (e: React.FormEvent, studentId: string) => {
    e.preventDefault();
    if (!teacherToken) return;
    setAwardSaving(true);
    setAwardFeedback(null);
    try {
      const res = await fetch(
        `/api/teacher/students/${encodeURIComponent(studentId)}/award-stars`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherToken}`,
          },
          body: JSON.stringify({
            stars: awardStarsCount,
            note: awardNote.trim(),
          }),
        }
      );
      const data = (await res.json()) as {
        student?: StudentSummary;
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул нууц кодоороо дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok || !data.student) {
        setAwardFeedback({
          type: 'error',
          text: data.error || 'Од өгөхөд алдаа гарлаа.',
        });
        return;
      }
      sound.playCelebrate();
      setStudents((prev) =>
        prev.map((item) => (item.id === studentId ? data.student! : item))
      );
      setAwardNote('');
      setAwardFeedback({
        type: 'success',
        text: `${data.student.name} сурагчид +${awardStarsCount} ⭐ амжилттай өглөө!`,
      });
    } catch {
      setAwardFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setAwardSaving(false);
    }
  };

  const handleDeleteStudent = async (id: string) => {
    if (!teacherToken) return;
    sound.playPop();
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${teacherToken}`,
        },
      });
      if (res.ok) {
        setStudents((prev) => prev.filter((s) => s.id !== id));
        setConfirmDeleteId(null);
        if (onRosterUpdated) {
          onRosterUpdated();
        }
      }
    } catch {
      // Ignore
    }
  };

  const handleSaveAssignment = async (
    e: React.FormEvent,
    overrideClear?: boolean
  ) => {
    e.preventDefault();
    if (!teacherToken) return;
    setAssignSaving(true);
    setAssignFeedback(null);
    const tablesToSend = overrideClear ? [] : assignTables;
    const titleToSend = overrideClear ? '' : assignTitle.trim();

    try {
      const res = await fetch('/api/teacher/assignment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify({
          tables: tablesToSend,
          title: titleToSend,
          classStarGoal: classStarGoalInput,
        }),
      });
      const data = (await res.json()) as {
        dailyAssignment?: DailyAssignment | null;
        classStarGoal?: number;
        error?: string;
      };
      if (res.status === 401) {
        onSetTeacherToken(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул нууц кодоороо дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok) {
        setAssignFeedback({
          type: 'error',
          text: data.error || 'Даалгавар хадгалахад алдаа гарлаа.',
        });
        return;
      }
      sound.playCelebrate();
      setCurrentAssignment(data.dailyAssignment ?? null);
      if (overrideClear) {
        setAssignTables([]);
        setAssignTitle('');
      } else if (data.dailyAssignment?.title) {
        setAssignTitle(data.dailyAssignment.title);
      }
      if (typeof data.classStarGoal === 'number') {
        setClassStarGoalInput(data.classStarGoal);
      }
      setAssignFeedback({
        type: 'success',
        text: overrideClear
          ? 'Өдрийн даалгавар цэвэрлэгдлээ.'
          : tablesToSend.length > 0
          ? 'Өдрийн даалгавар ба ангийн зорилго бүх сурагчдад харагдахаар хадгалагдлаа!'
          : 'Ангийн одны зорилго шинэчлэгдлээ!',
      });
      if (onRosterUpdated) {
        onRosterUpdated();
      }
    } catch {
      setAssignFeedback({
        type: 'error',
        text: 'Сервертэй холбогдоход алдаа гарлаа.',
      });
    } finally {
      setAssignSaving(false);
    }
  };

  const filteredStudents = students.filter((s) =>
    s.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const isStudentStarted = (s: StudentSummary): boolean =>
    s.totalCorrectAnswers > 0 ||
    s.completedTables.length > 0 ||
    s.gamesPlayed > 0 ||
    Object.values(s.missionCompletions || {}).some((c) => c > 0) ||
    Object.values(s.tableCorrectCounts || {}).some((c) => c > 0);

  const getEvaluationStatus = (
    s: StudentSummary
  ): {
    key: 'master' | 'practicing' | 'not_started';
    label: string;
    toneClass: string;
  } => {
    if (s.completedTables.length >= 8 || s.quizHighScore >= 15) {
      return {
        key: 'master',
        label: '🏆 Тэргүүлэгч',
        toneClass: 'text-emerald-700',
      };
    }
    if (isStudentStarted(s)) {
      return {
        key: 'practicing',
        label:
          s.completedTables.length >= 3
            ? '🌱 Ахиц сайн'
            : '📌 Давтаж байгаа',
        toneClass: 'text-sky-700',
      };
    }
    return {
      key: 'not_started',
      label: '⏳ Эхлээгүй',
      toneClass: 'text-slate-500',
    };
  };

  const getStudentMistakesMap = (s: StudentSummary): Record<string, number> => {
    const active: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.mistakeCounts || {})) {
      if (v > 0) active[k] = v;
    }
    return active;
  };

  const getStudentTaskMistakesMap = (
    s: StudentSummary
  ): Record<string, number> => {
    const activeFacts = getStudentMistakesMap(s);
    if (Object.keys(activeFacts).length === 0) return {};
    const merged: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.taskMistakeCounts || {})) {
      if (v > 0) merged[k] = v;
    }
    const recentByTask: Record<string, number> = {};
    for (const m of s.recentMistakes || []) {
      if (!activeFacts[m.fact]) continue;
      const key = m.taskKey || (m.mode === 'quiz' ? 'quiz' : undefined);
      if (key) {
        recentByTask[key] = (recentByTask[key] || 0) + 1;
      }
    }
    for (const [k, v] of Object.entries(recentByTask)) {
      if (v > 0) merged[k] = Math.max(merged[k] || 0, v);
    }
    return merged;
  };

  const hasAnyStoredMistakes = students.some(
    (s) =>
      Object.values(s.mistakeCounts || {}).some((v) => v > 0) ||
      Object.values(s.mistakeHistory || {}).some((v) => v > 0) ||
      Object.values(s.taskMistakeCounts || {}).some((v) => v > 0) ||
      (s.recentMistakes || []).length > 0 ||
      (s.assignmentProgress?.wrongCount || 0) > 0 ||
      Object.values(s.dailyStats || {}).some((d) => (d.wrong || 0) > 0)
  );

  const handleClearMistakes = async (studentId?: string) => {
    if (!teacherToken || clearingMistakes) return;
    setClearingMistakes(true);
    setClearMistakesFeedback(null);
    try {
      const res = await fetch('/api/teacher/clear-mistakes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherToken}`,
        },
        body: JSON.stringify(studentId ? { studentId } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        clearedCount?: number;
        students?: StudentSummary[];
        error?: string;
      };
      if (!res.ok) {
        setClearMistakesFeedback({
          type: 'error',
          text: data.error || 'Алдааг цэвэрлэхэд алдаа гарлаа.',
        });
        return;
      }
      if (Array.isArray(data.students)) {
        setStudents(data.students);
      } else {
        await fetchStudents();
      }
      setConfirmClearMistakes(false);
      setClearMistakesFeedback({
        type: 'success',
        text: studentId
          ? 'Сурагчийн алдааг цэвэрлээд «Алдаагүй» болголоо. Бүх од хэвээрээ!'
          : `Ангийн ${data.clearedCount ?? 0} сурагчийн өмнөх алдааг цэвэрлэж «Алдаагүй» болголоо. Бүх од, дүн хэвээрээ!`,
      });
    } catch {
      setClearMistakesFeedback({
        type: 'error',
        text: 'Холболтын алдаа гарлаа. Дахин оролдоно уу.',
      });
    } finally {
      setClearingMistakes(false);
    }
  };

  const getTotalStudentMistakes = (s: StudentSummary): number =>
    Object.values(getStudentMistakesMap(s)).reduce((sum, c) => sum + c, 0);

  const getTableMistakesBreakdown = (
    s: StudentSummary
  ): Array<{ table: number; errors: number }> => {
    const byTable: Record<number, number> = {};
    for (const [key, count] of Object.entries(getStudentMistakesMap(s))) {
      const a = Number(key.split('x')[0]);
      if (a >= 1 && a <= 10 && count > 0) {
        byTable[a] = (byTable[a] || 0) + count;
      }
    }
    return Object.entries(byTable)
      .map(([t, errors]) => ({ table: Number(t), errors }))
      .sort((a, b) => b.errors - a.errors);
  };

  const getDailyAssignmentInfo = (s: StudentSummary) => {
    if (!currentAssignment || currentAssignment.tables.length === 0) {
      return null;
    }
    const goal = Math.max(5, currentAssignment.tables.length * 5);
    const matched =
      s.assignmentProgress?.assignmentUpdatedAt === currentAssignment.updatedAt;
    const correct = matched ? s.assignmentProgress!.correctCount : 0;
    const wrong = matched ? s.assignmentProgress!.wrongCount : 0;
    const tablesSolved = matched ? s.assignmentProgress!.tablesSolved : {};
    const status: 'done' | 'in_progress' | 'not_started' =
      correct >= goal
        ? 'done'
        : correct > 0 || wrong > 0
        ? 'in_progress'
        : 'not_started';
    return { goal, correct, wrong, tablesSolved, status };
  };

  const didStudentCompletePrimaryHomework = (s: StudentSummary): boolean => {
    const info = getDailyAssignmentInfo(s);
    if (info) {
      return info.status === 'done';
    }
    return STAR_MISSIONS.some(
      (m) => (s.missionCompletions?.[m.id] || 0) > 0
    );
  };

  const didStudentDoQuiz = (s: StudentSummary): boolean =>
    s.gamesPlayed > 0 ||
    s.quizHighScore > 0 ||
    (getStudentTaskMistakesMap(s).quiz || 0) > 0;

  const totalClassCorrect = students.reduce(
    (sum, s) => sum + s.totalCorrectAnswers,
    0
  );
  const totalClassStars = students.reduce(
    (sum, s) => sum + s.totalStarsEarned,
    0
  );
  const activeStudentsCount = students.filter(isStudentStarted).length;
  const fullMastersCount = students.filter(
    (s) => s.completedTables.length >= 8
  ).length;
  const practicingCount = students.filter(
    (s) => isStudentStarted(s) && s.completedTables.length < 8 && s.quizHighScore < 15
  ).length;
  const notStartedCount = students.filter((s) => !isStudentStarted(s)).length;
  const studentsWithMistakesCount = students.filter(
    (s) => getTotalStudentMistakes(s) > 0
  ).length;

  const hasDailyAssignment = Boolean(
    currentAssignment && currentAssignment.tables.length > 0
  );
  const homeworkDoneCount = students.filter(
    didStudentCompletePrimaryHomework
  ).length;
  const homeworkPendingCount = Math.max(0, students.length - homeworkDoneCount);

  // Aggregate class-wide tricky facts, tricky tables, and per-task errors
  const classFactTotals: Record<
    string,
    { errors: number; studentCount: number }
  > = {};
  const classTableTotals: Record<number, number> = {};
  const classTaskMistakesMap: Record<
    string,
    { errors: number; studentCount: number }
  > = {};
  for (const s of students) {
    const map = getStudentMistakesMap(s);
    for (const [fact, count] of Object.entries(map)) {
      if (count <= 0) continue;
      if (!classFactTotals[fact]) {
        classFactTotals[fact] = { errors: 0, studentCount: 0 };
      }
      classFactTotals[fact].errors += count;
      classFactTotals[fact].studentCount += 1;
      const tbl = Number(fact.split('x')[0]);
      if (tbl >= 1 && tbl <= 10) {
        classTableTotals[tbl] = (classTableTotals[tbl] || 0) + count;
      }
    }
    const tMap = getStudentTaskMistakesMap(s);
    for (const [taskKey, count] of Object.entries(tMap)) {
      if (count <= 0) continue;
      if (!classTaskMistakesMap[taskKey]) {
        classTaskMistakesMap[taskKey] = { errors: 0, studentCount: 0 };
      }
      classTaskMistakesMap[taskKey].errors += count;
      classTaskMistakesMap[taskKey].studentCount += 1;
    }
  }
  const topClassMistakeFacts = Object.entries(classFactTotals)
    .map(([fact, stats]) => ({ fact, ...stats }))
    .sort((a, b) =>
      b.errors !== a.errors
        ? b.errors - a.errors
        : b.studentCount - a.studentCount
    )
    .slice(0, 8);
  const topClassMistakeTables = Object.entries(classTableTotals)
    .map(([tbl, errors]) => ({ table: Number(tbl), errors }))
    .sort((a, b) => b.errors - a.errors)
    .slice(0, 5);
  const topClassTaskMistakes = Object.entries(classTaskMistakesMap)
    .map(([taskKey, stats]) => ({
      taskKey,
      label: getTaskLabel(taskKey),
      ...stats,
    }))
    .sort((a, b) =>
      b.errors !== a.errors
        ? b.errors - a.errors
        : b.studentCount - a.studentCount
    );

  // Unified class-wide assignments overview (Daily Assignment + 4 Star Missions + Speed Quiz)
  const assignmentCards = [
    {
      id: 'assigned',
      taskKey: 'assigned',
      emoji: '📌',
      title:
        hasDailyAssignment && currentAssignment
          ? currentAssignment.title || 'Өдрийн даалгавар'
          : 'Багшийн өдрийн даалгавар',
      subtitle:
        hasDailyAssignment && currentAssignment
          ? `${currentAssignment.tables.join(', ')}-ийн хүрд · зорилго ${Math.max(
              5,
              currentAssignment.tables.length * 5
            )} зөв`
          : 'Тохируулаагүй — дээрх товчоор даалгавар өгч болно',
      configured: hasDailyAssignment,
      doneStudents: hasDailyAssignment
        ? students.filter((s) => getDailyAssignmentInfo(s)?.status === 'done')
        : [],
      inProgressStudents: hasDailyAssignment
        ? students.filter(
            (s) => getDailyAssignmentInfo(s)?.status === 'in_progress'
          )
        : [],
      notDoneStudents: hasDailyAssignment
        ? students.filter(
            (s) => getDailyAssignmentInfo(s)?.status === 'not_started'
          )
        : students,
      mistakesCount: classTaskMistakesMap.assigned?.errors || 0,
    },
    ...STAR_MISSIONS.map((m) => ({
      id: m.id,
      taskKey: `mission:${m.id}`,
      emoji: m.emoji,
      title: m.title,
      subtitle: `${m.desc} (+${m.rewardStars} ⭐)`,
      configured: true,
      doneStudents: students.filter(
        (s) => (s.missionCompletions?.[m.id] || 0) > 0
      ),
      inProgressStudents: [] as StudentSummary[],
      notDoneStudents: students.filter(
        (s) => (s.missionCompletions?.[m.id] || 0) === 0
      ),
      mistakesCount: classTaskMistakesMap[`mission:${m.id}`]?.errors || 0,
    })),
    {
      id: 'quiz',
      taskKey: 'quiz',
      emoji: '⚡',
      title: 'Хурдны тэмцээн',
      subtitle: '60 секундийн хугацаатай шалгалт (+⭐)',
      configured: true,
      doneStudents: students.filter(didStudentDoQuiz),
      inProgressStudents: [] as StudentSummary[],
      notDoneStudents: students.filter((s) => !didStudentDoQuiz(s)),
      mistakesCount: classTaskMistakesMap.quiz?.errors || 0,
    },
  ];
  const selectedAssignmentOverview =
    assignmentCards.find((c) => c.id === selectedAssignmentOverviewId) || null;

  const avgCompletedTables =
    students.length > 0
      ? (
          students.reduce((sum, s) => sum + s.completedTables.length, 0) /
          students.length
        ).toFixed(1)
      : '0.0';

  const tableStats = ALL_TABLES.map((num) => {
    const mastered = students.filter((s) =>
      s.completedTables.includes(num)
    ).length;
    const practicing = students.filter(
      (s) =>
        !s.completedTables.includes(num) &&
        (s.tableCorrectCounts[String(num)] || 0) > 0
    ).length;
    const pct =
      students.length > 0 ? Math.round((mastered / students.length) * 100) : 0;
    const errors = classTableTotals[num] || 0;
    return { num, mastered, practicing, pct, errors };
  });

  const evaluatedStudents = students
    .filter((s) => {
      if (
        searchQuery.trim() &&
        !s.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      if (selectedMistakeFact) {
        const mMap = getStudentMistakesMap(s);
        if (!mMap[selectedMistakeFact]) return false;
      }
      if (selectedTaskKey) {
        const tMap = getStudentTaskMistakesMap(s);
        if (!tMap[selectedTaskKey]) return false;
      }
      if (progressFilter === 'mistakes') {
        return getTotalStudentMistakes(s) > 0;
      }
      if (progressFilter === 'assign_done') {
        return didStudentCompletePrimaryHomework(s);
      }
      if (progressFilter === 'assign_pending') {
        return !didStudentCompletePrimaryHomework(s);
      }
      const status = getEvaluationStatus(s);
      if (progressFilter !== 'all' && status.key !== progressFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (selectedTaskKey) {
        const aErr = getStudentTaskMistakesMap(a)[selectedTaskKey] || 0;
        const bErr = getStudentTaskMistakesMap(b)[selectedTaskKey] || 0;
        if (bErr !== aErr) return bErr - aErr;
      }
      if (selectedMistakeFact) {
        const aErr = getStudentMistakesMap(a)[selectedMistakeFact] || 0;
        const bErr = getStudentMistakesMap(b)[selectedMistakeFact] || 0;
        if (bErr !== aErr) return bErr - aErr;
      }
      if (selectedTableFilter !== null) {
        const aDone = a.completedTables.includes(selectedTableFilter) ? 1 : 0;
        const bDone = b.completedTables.includes(selectedTableFilter) ? 1 : 0;
        if (bDone !== aDone) return bDone - aDone;
        const aCount = a.tableCorrectCounts[String(selectedTableFilter)] || 0;
        const bCount = b.tableCorrectCounts[String(selectedTableFilter)] || 0;
        if (bCount !== aCount) return bCount - aCount;
      }
      if (progressSort === 'mistakes') {
        const aErr = getTotalStudentMistakes(a);
        const bErr = getTotalStudentMistakes(b);
        if (bErr !== aErr) return bErr - aErr;
        return a.completedTables.length - b.completedTables.length;
      }
      if (progressSort === 'tables') {
        if (b.completedTables.length !== a.completedTables.length) {
          return b.completedTables.length - a.completedTables.length;
        }
        return b.totalCorrectAnswers - a.totalCorrectAnswers;
      }
      if (progressSort === 'score') {
        if (b.quizHighScore !== a.quizHighScore) {
          return b.quizHighScore - a.quizHighScore;
        }
        return b.completedTables.length - a.completedTables.length;
      }
      if (progressSort === 'stars') {
        return b.totalStarsEarned - a.totalStarsEarned;
      }
      if (progressSort === 'name') {
        return a.name.localeCompare(b.name, 'mn');
      }
      return (
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    });

  const handleCopyEvaluationReport = async () => {
    sound.playPop();
    const lines = evaluatedStudents.map((s, idx) => {
      const status = getEvaluationStatus(s).label;
      const mTotal = STAR_MISSIONS.reduce(
        (sum, m) => sum + (s.missionCompletions?.[m.id] || 0),
        0
      );
      const assignInfo = getDailyAssignmentInfo(s);
      const assignText = assignInfo
        ? ` | Өдрийн даалгавар: ${assignInfo.correct}/${assignInfo.goal} (${
            assignInfo.status === 'done'
              ? 'Гүйцэтгэсэн'
              : assignInfo.status === 'in_progress'
              ? 'Хийж буй'
              : 'Эхлээгүй'
          })`
        : '';
      const topErrs = Object.entries(getStudentMistakesMap(s))
        .filter(([, c]) => c > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, c]) => `${k.replace('x', '×')}(${c})`)
        .join(', ');
      const errText = topErrs ? ` | Алдаа: ${topErrs}` : '';
      return `${idx + 1}. ${s.name} — ${status} | Хүрд: ${s.completedTables.length}/10 | Сорил: ${mTotal} удаа${assignText}${errText} | Од: ${s.totalStarsEarned} ⭐`;
    });
    const text = `📊 2а ангийн Хүрдний ахиц дүгнэлт\nНийт сурагч: ${students.length} (Идэвхтэй: ${activeStudentsCount}, 8+ хүрд: ${fullMastersCount}, Дундаж хүрд: ${avgCompletedTables}/10)\n\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2400);
    } catch {
      // Ignore
    }
  };

  const handleDownloadCsvReport = () => {
    sound.playPop();
    const csvCell = (val: string | number) => {
      let str = String(val ?? '');
      if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      '№',
      'Сурагчийн нэр',
      'Үнэлгээ',
      'Цээжилсэн хүрд (/10)',
      'Цээжилсэн хүрдүүд',
      'Өдрийн даалгавар',
      'Нийт зөв хариулт',
      'Хурдны тэмцээний дээд оноо',
      'Нийт од',
      'Дасгалын од',
      'Багшийн од',
      'Эцэг эхийн од',
      'Алдсан бодлогууд',
      'Сүүлийн идэвх',
    ];

    const rows = evaluatedStudents.map((s, idx) => {
      const status = getEvaluationStatus(s).label;
      const assignInfo = getDailyAssignmentInfo(s);
      const assignText = assignInfo
        ? `${assignInfo.correct}/${assignInfo.goal} (${
            assignInfo.status === 'done'
              ? 'Гүйцэтгэсэн'
              : assignInfo.status === 'in_progress'
              ? 'Хийж буй'
              : 'Эхлээгүй'
          })`
        : '—';
      const mistakesText = Object.entries(getStudentMistakesMap(s))
        .filter(([, c]) => c > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k, c]) => `${k.replace('x', '×')}(${c})`)
        .join('; ');

      return [
        idx + 1,
        s.name,
        status,
        s.completedTables.length,
        s.completedTables.join(', ') || '—',
        assignText,
        s.totalCorrectAnswers,
        s.quizHighScore,
        s.totalStarsEarned,
        s.earnedStars ?? Math.max(0, s.totalStarsEarned - (s.teacherStars || 0) - (s.parentStars || 0)),
        s.teacherStars || 0,
        s.parentStars || 0,
        mistakesText || 'Алдаагүй',
        s.lastActivity || '',
      ]
        .map(csvCell)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateSlug = new Date().toISOString().slice(0, 10);
    link.download = `2a-angi-ahits-${dateSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-dashboard-title"
    >
      <div className="print-modal-panel bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 animate-pop">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" />
            </span>
            <div>
              <h2
                id="teacher-dashboard-title"
                className="font-display text-2xl font-black text-slate-900 leading-tight"
              >
                Багшийн хяналтын самбар
              </h2>
              <p className="text-sm text-slate-500">
                2а ангийн сурагчдын нэрс оруулах ба ахиц дэвшлийг харах
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              onClose();
            }}
            className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Хаах"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Auth Gate */}
        {!teacherToken ? (
          <div className="max-w-md mx-auto py-4">
            <div className="bg-sky-50/70 border border-sky-200 rounded-3xl p-6 text-center">
              <div className="w-14 h-14 rounded-2xl bg-white border border-sky-200 flex items-center justify-center mx-auto mb-3 text-sky-600">
                <Lock className="w-7 h-7" />
              </div>

              {storageMode === 'firestore' ? (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-xl font-extrabold text-slate-900 mb-1">
                      Багшийн Google эрхээр нэвтрэх
                    </h3>
                    <p className="text-sm text-slate-600">
                      Сурагчдын нэрс, нууц код, од болон өдрийн графикийг бүх төхөөрөмж дээр бодит цагаар харахын тулд <span className="font-semibold text-slate-800">{PRIMARY_TEACHER_EMAIL}</span> хаягаар нэвтэрнэ үү.
                    </p>
                  </div>
                  {authError && (
                    <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5 text-left leading-relaxed">
                      {authError}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={async () => {
                      sound.playPop();
                      setAuthError('');
                      setAuthLoading(true);
                      try {
                        const user = await signInTeacherWithGoogle();
                        if (!user.emailVerified) {
                          setAuthError('Баталгаажсан Google хаягаар нэвтэрнэ үү.');
                          await signOutTeacherFromGoogle();
                          return;
                        }
                        onSetTeacherToken(`firebase:${user.uid}`);
                      } catch (err) {
                        const info = formatGoogleAuthError(err);
                        if (info.autoRedirect) {
                          try {
                            await signInTeacherWithRedirect();
                            return;
                          } catch (redirectErr) {
                            const rInfo = formatGoogleAuthError(redirectErr);
                            setAuthError(rInfo.message);
                          }
                        } else {
                          setAuthError(info.message);
                          if (info.showRedirectOption) {
                            setShowRedirectButton(true);
                          }
                        }
                      } finally {
                        setAuthLoading(false);
                      }
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white font-display font-extrabold text-base hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {authLoading ? 'Нэвтэрч байна...' : 'Google эрхээр нэвтрэх'}
                  </button>
                  {showRedirectButton && (
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={async () => {
                        sound.playPop();
                        setAuthError('');
                        setAuthLoading(true);
                        try {
                          await signInTeacherWithRedirect();
                        } catch (err) {
                          const info = formatGoogleAuthError(err);
                          setAuthError(info.message);
                          setAuthLoading(false);
                        }
                      }}
                      className="w-full min-h-[42px] rounded-xl bg-white border border-slate-300 text-slate-700 font-display font-bold text-sm hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      Хуудас шилжиж нэвтрэх (pop-up хаалттай бол)
                    </button>
                  )}
                </div>
              ) : isConfigured === null ? (
                <div className="py-4 space-y-3">
                  {authError ? (
                    <>
                      <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                        {authError}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError('');
                          void checkStatus();
                        }}
                        className="px-4 py-2 rounded-xl bg-sky-500 text-white font-display font-bold text-sm hover:bg-sky-600 cursor-pointer"
                      >
                        Дахин шалгах
                      </button>
                    </>
                  ) : (
                    <p className="text-sm text-slate-600">Ачаалж байна...</p>
                  )}
                </div>
              ) : isConfigured ? (
                <>
                  <h3 className="font-display text-xl font-extrabold text-slate-900 mb-1">
                    Багшийн нууц кодоор нэвтрэх
                  </h3>
                  <p className="text-sm text-slate-600 mb-5">
                    Сурагчдын нэрс оруулах ба үр дүнг харахын тулд нууц кодоо оруулна уу.
                  </p>
                </>
              ) : (
                <>
                  <h3 className="font-display text-xl font-extrabold text-slate-900 mb-1">
                    Багшийн нууц код тохируулах
                  </h3>
                  <p className="text-sm text-slate-600 mb-5">
                    Анх удаа орж байгаа тул өөрийн нууц кодоо үүсгэнэ үү (4+ тэмдэгт).
                  </p>
                </>
              )}

              {isConfigured !== null && storageMode !== 'firestore' && (
                <form onSubmit={handleAuthSubmit} className="space-y-3 text-left">
                  <div>
                    <label
                      htmlFor="teacher-passcode-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      {isConfigured ? 'Нууц код' : 'Шинэ нууц код'}
                    </label>
                    <div className="relative">
                      <input
                        id="teacher-passcode-input"
                        type={showPasscode ? 'text' : 'password'}
                        value={passcodeInput}
                        onChange={(e) => setPasscodeInput(e.target.value)}
                        placeholder="Жишээ нь: 2026"
                        autoComplete={isConfigured ? 'current-password' : 'new-password'}
                        className="w-full min-h-[46px] pl-4 pr-11 rounded-xl border-2 border-slate-200 bg-white font-display font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasscode((prev) => !prev)}
                        aria-label={showPasscode ? 'Нууц код нуух' : 'Нууц код харах'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                      >
                        {showPasscode ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {authError && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                        {authError}
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full min-h-[48px] rounded-xl bg-sky-500 text-white font-display font-extrabold text-base hover:bg-sky-600 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {authLoading
                      ? 'Түр хүлээнэ үү...'
                      : isConfigured
                      ? 'Нэвтрэх'
                      : 'Нууц код хадгалах ба нэвтрэх'}
                  </button>

                  {isConfigured && managedByEnv && !authError && (
                    <p className="text-[11px] text-center text-slate-500">
                      Нууц код нь тохиргооны TEACHER_PASSCODE утгаар хамгаалагдсан байна.
                    </p>
                  )}
                </form>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Primary Teacher Navigation Tabs + Session Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setActiveTab('progress');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-display font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'progress'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>Ахиц ба дүгнэлт</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setActiveTab('manage');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-display font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === 'manage'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Нэрс ба эрх олгох</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setActiveTab('ratings');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-display font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    activeTab === 'ratings'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Star className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>
                    Хичээлийн үнэлгээ
                    {lessonRatings.length > 0 ? ` (${lessonRatings.length})` : ''}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {students.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setShowPrintCards(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Карт хэвлэх</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setShowCertificateModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Award className="w-3.5 h-3.5 text-amber-600" />
                      <span>Батламж</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setShowReportModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Тайлан / Excel</span>
                    </button>
                    {hasAnyStoredMistakes && storageMode === 'firestore' && (
                      <button
                        type="button"
                        onClick={() => {
                          sound.playPop();
                          setConfirmClearMistakes((v) => !v);
                          setClearMistakesFeedback(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Eraser className="w-3.5 h-3.5 text-sky-600" />
                        <span>Алдаа цэвэрлэх</span>
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    fetchStudents();
                  }}
                  disabled={loadingStudents}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingStudents ? 'animate-spin' : ''}`}
                  />
                  <span>Шинэчлэх</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    void signOutTeacherFromGoogle();
                    onSetTeacherToken(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Гарах</span>
                </button>
              </div>
            </div>

            {confirmClearMistakes && (
              <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs sm:text-sm font-semibold text-sky-950">
                  Бүх сурагчийн хуримтлагдсан алдааг цэвэрлэж <strong>Алдаагүй</strong> болгох уу? (Цуглуулсан од, эзэмшсэн хүрд, зөв бодлогын тоо огт устахгүй.)
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={clearingMistakes}
                    onClick={() => void handleClearMistakes()}
                    className="px-3.5 py-1.5 rounded-xl bg-sky-600 text-white font-display font-extrabold text-xs sm:text-sm hover:bg-sky-700 disabled:opacity-60 cursor-pointer"
                  >
                    {clearingMistakes ? 'Цэвэрлэж байна...' : 'Тийм, цэвэрлэх'}
                  </button>
                  <button
                    type="button"
                    disabled={clearingMistakes}
                    onClick={() => setConfirmClearMistakes(false)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-xs sm:text-sm hover:bg-slate-50 cursor-pointer"
                  >
                    Болих
                  </button>
                </div>
              </div>
            )}

            {clearMistakesFeedback && (
              <div
                className={`rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 border ${
                  clearMistakesFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span>{clearMistakesFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setClearMistakesFeedback(null)}
                  className="text-xs underline cursor-pointer shrink-0"
                >
                  Хаах
                </button>
              </div>
            )}

            {storageMode === 'firestore' && inflatedStudents.length > 0 && (
              <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                    ⭐ Өмнөх алдаагаар илүү орсон од илэрлээ ({inflatedStudents.length} сурагч)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {inflatedStudents.map(({ student, curEarned, fairMax }) => (
                      <span
                        key={student.id}
                        className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-slate-800 tabular-nums"
                      >
                        {student.name}: {curEarned} → {fairMax} ⭐
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={rebalancingStars}
                  onClick={() => void handleRebalanceInflatedStars()}
                  className="px-4 py-2.5 rounded-xl bg-amber-400 border-b-[3px] border-amber-600 hover:bg-amber-300 text-slate-950 font-display font-extrabold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {rebalancingStars
                    ? 'Тэгшилж байна...'
                    : 'Бүх илүү одыг засах'}
                </button>
              </div>
            )}

            {rebalanceFeedback && (
              <div
                className={`rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 border ${
                  rebalanceFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span>{rebalanceFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setRebalanceFeedback(null)}
                  className="text-xs underline cursor-pointer shrink-0"
                >
                  Хаах
                </button>
              </div>
            )}

            {storageMode === 'firestore' &&
              hasLoadedStudents &&
              students.length < legacyLocalCount && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 space-y-3">
                  <div>
                    <p className="font-display text-sm font-extrabold text-slate-900">
                      Хуучин {legacyLocalCount} сурагчийн жагсаалтыг шинэ үүлэн сан руу шилжүүлэх
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Өмнө оруулсан сурагчдын нэр, 4 оронтой болон 5 оронтой нууц кодыг яг хэвээр нь Firebase үүлэн сан руу нэг удаа хуулахын тулд хуучин багшийн нууц кодоо оруулна уу.
                    </p>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!migratePasscode.trim()) return;
                      setMigratingLegacy(true);
                      setMigrateMessage(null);
                      try {
                        const res = await migrateLocalRosterToCloud(migratePasscode);
                        setMigratePasscode('');
                        setMigrateMessage({
                          type: 'success',
                          text: `${res.restoredCount} сурагч нууц кодтойгоо амжилттай үүлэн сан руу шилжлээ!`,
                        });
                        await fetchStudents();
                      } catch (err) {
                        setMigrateMessage({
                          type: 'error',
                          text:
                            err instanceof Error
                              ? err.message
                              : 'Шилжүүлэхэд алдаа гарлаа.',
                        });
                      } finally {
                        setMigratingLegacy(false);
                      }
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="password"
                      value={migratePasscode}
                      onChange={(e) => setMigratePasscode(e.target.value)}
                      placeholder="Хуучин багшийн нууц код"
                      className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-indigo-200 bg-white text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={migratingLegacy || !migratePasscode.trim()}
                      className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-display font-extrabold text-xs sm:text-sm hover:bg-indigo-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {migratingLegacy
                        ? 'Шилжүүлж байна...'
                        : `${legacyLocalCount} сурагчийг зөөх`}
                    </button>
                  </form>
                  {migrateMessage && (
                    <p
                      className={`text-xs font-semibold ${
                        migrateMessage.type === 'success'
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {migrateMessage.text}
                    </p>
                  )}
                </div>
              )}

            {storageMode === 'file' && (
              <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-display font-extrabold">
                      Түр хадгалалтын горим идэвхтэй байна
                    </p>
                    <p className="text-xs text-amber-900/90 mt-0.5">
                      Одоогоор байнгын өгөгдлийн сан (PostgreSQL `DATABASE_URL`) холбогдоогүй тул сервер хонох эсвэл шинэчлэгдэхэд оруулсан нэрс устана. Оруулсны дараа заавал нөөц файлаа татаж аваад, шаардлагатай үед буцаан сэргээгээрэй.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {students.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadBackup}
                      disabled={backupBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 text-slate-900 hover:bg-amber-300 font-display font-extrabold text-xs cursor-pointer disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Нөөц татах (.json)</span>
                    </button>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-950 hover:bg-amber-100 font-display font-extrabold text-xs cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Нөөцөөс сэргээх</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleRestoreBackupFile}
                      disabled={backupBusy}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            )}

            {fetchError && (
              <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
                {fetchError}
              </div>
            )}

            {activeTab === 'ratings' && (() => {
              const uniqueLessons = Array.from(
                new Map(
                  lessonRatings.map((r) => [r.lessonKey, r.lessonLabel])
                ).entries()
              );
              const filteredRatings =
                ratingLessonFilter === 'all'
                  ? lessonRatings
                  : lessonRatings.filter(
                      (r) => r.lessonKey === ratingLessonFilter
                    );
              const total = filteredRatings.length;
              const avg =
                total > 0
                  ? (
                      filteredRatings.reduce((acc, r) => acc + r.stars, 0) / total
                    ).toFixed(1)
                  : lessonRatingSummary && lessonRatingSummary.totalCount > 0
                  ? lessonRatingSummary.average.toFixed(1)
                  : '0.0';
              const dist: Record<1 | 2 | 3 | 4 | 5, number> = {
                1: 0,
                2: 0,
                3: 0,
                4: 0,
                5: 0,
              };
              for (const r of filteredRatings) {
                const s = Math.min(5, Math.max(1, Math.round(r.stars))) as
                  | 1
                  | 2
                  | 3
                  | 4
                  | 5;
                dist[s] += 1;
              }
              return (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-black text-slate-900">
                        Сурагчдын хичээлийн үнэлгээ
                      </h3>
                      <p className="text-xs text-slate-600">
                        Хүүхдүүд хичээл бүрт өгсөн 1–5 од болон сэтгэгдэл энд харагдана.
                      </p>
                    </div>
                    {uniqueLessons.length > 0 && (
                      <select
                        value={ratingLessonFilter}
                        onChange={(e) => setRatingLessonFilter(e.target.value)}
                        aria-label="Хичээлээр шүүх"
                        className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-800 focus:border-sky-400 focus:outline-none cursor-pointer"
                      >
                        <option value="all">Бүх хичээл ({lessonRatings.length})</option>
                        {uniqueLessons.map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-5 text-center flex flex-col items-center justify-center">
                      <div className="text-xs font-bold text-amber-900 mb-1">
                        Дундаж үнэлгээ
                      </div>
                      <div className="font-display text-4xl font-black text-slate-900 tabular-nums">
                        {avg}
                        <span className="text-lg text-slate-500 font-bold">/5</span>
                      </div>
                      <div className="flex items-center gap-0.5 mt-2">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`w-4 h-4 ${
                              n <= Math.round(Number(avg))
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-amber-200'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="bg-sky-50/70 border border-sky-200 rounded-2xl p-5 text-center flex flex-col items-center justify-center">
                      <div className="text-xs font-bold text-sky-900 mb-1">
                        Нийт үнэлгээ
                      </div>
                      <div className="font-display text-4xl font-black text-slate-900 tabular-nums">
                        {total}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        {uniqueLessons.length} төрлийн хичээл
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
                      {([5, 4, 3, 2, 1] as const).map((starNum) => {
                        const count = dist[starNum];
                        const ratio = total > 0 ? count / total : 0;
                        return (
                          <div
                            key={starNum}
                            className="flex items-center gap-2 text-xs font-bold text-slate-700 tabular-nums"
                          >
                            <span className="w-8 shrink-0">{starNum} ★</span>
                            <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-amber-400 origin-left transition-transform duration-300"
                                style={{ transform: `scaleX(${ratio})` }}
                              />
                            </div>
                            <span className="w-6 text-right text-slate-500">
                              {count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {filteredRatings.length === 0 ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
                      Одоогоор сурагчдын хичээлийн үнэлгээ ирээгүй байна. Сурагчид дэлгэцийн доод хэсэгт байрлах <strong>«Хичээлээ одоор үнэлээрэй»</strong> хэсгээс 1–5 од өгөхөд энд шууд харагдана.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl bg-white overflow-hidden">
                      {filteredRatings.map((r) => (
                        <div
                          key={r.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="text-2xl shrink-0" aria-hidden="true">
                              {getAvatarById(r.avatarId).emoji}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                                <span className="font-display font-black text-slate-900">
                                  {r.studentName}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs font-semibold text-slate-600">
                                  {r.lessonLabel}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs text-slate-400 tabular-nums">
                                  {formatTimeMn(r.createdAt)}
                                </span>
                              </div>
                              {r.comment && (
                                <p className="text-sm text-slate-700 mt-1">
                                  “{r.comment}”
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 pl-9 sm:pl-0 tabular-nums">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`w-4 h-4 ${
                                  n <= r.stars
                                    ? 'fill-amber-400 text-amber-500'
                                    : 'text-slate-200'
                                }`}
                              />
                            ))}
                            <span className="ml-1 text-xs font-extrabold text-slate-800">
                              {r.stars}/5
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {activeTab === 'progress' && (
              <div className="space-y-5">
                {(!hasLoadedStudents || (loadingStudents && students.length === 0)) && !fetchError ? (
                  <div className="text-center py-10 text-slate-500 text-sm">
                    Сурагчдын ахицыг уншиж байна...
                  </div>
                ) : fetchError && students.length === 0 ? (
                  <div className="text-center py-10 bg-rose-50/70 border border-rose-200 rounded-2xl px-4 space-y-3">
                    <p className="font-display font-bold text-rose-900 text-base">
                      Сурагчдын жагсаалтыг татаж чадсангүй
                    </p>
                    <p className="text-sm text-rose-700 max-w-lg mx-auto">
                      {fetchError}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          sound.playPop();
                          void fetchStudents();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white font-display font-extrabold text-sm cursor-pointer hover:bg-rose-700"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>Дахин унших</span>
                      </button>
                      {storageMode === 'firestore' && (
                        <button
                          type="button"
                          onClick={async () => {
                            sound.playPop();
                            await signOutTeacherFromGoogle();
                            onSetTeacherToken(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-rose-300 text-rose-800 font-display font-extrabold text-sm cursor-pointer hover:bg-rose-50"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>Өөр Google хаяг сонгох</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : students.length === 0 ? (
                  <div className="text-center py-10 bg-slate-50 border border-slate-200 rounded-2xl px-4 space-y-3">
                    <p className="font-display font-bold text-slate-800 text-base">
                      Одоогоор сурагч нэмэгдээгүй байна
                    </p>
                    <p className="text-sm text-slate-500 max-w-lg mx-auto">
                      «Нэрс ба эрх олгох» хэсэгт орж ангийн сурагчдын нэрийг оруулах эсвэл өмнө нь хадгалсан нөөц файлаас сэргээнэ үү.
                    </p>
                    {storageMode === 'file' && (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 max-w-lg mx-auto">
                        Санамж: Одоо байнгын өгөгдлийн сан (PostgreSQL) холбогдоогүй байгаа тул сервер шинэчлэгдэх эсвэл амрах үед түр бүртгэл арилдаг. Нэрсээ оруулсны дараа нөөц (.json) файлаа хадгалж авч байгаарай.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          sound.playPop();
                          setActiveTab('manage');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 text-white font-display font-extrabold text-sm cursor-pointer hover:bg-sky-600"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Сурагчдын нэрс оруулах</span>
                      </button>
                      <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-display font-extrabold text-sm cursor-pointer hover:bg-slate-100">
                        <Upload className="w-4 h-4" />
                        <span>Нөөц файлаас сэргээх</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={handleRestoreBackupFile}
                          disabled={backupBusy}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    {backupFeedback && (
                      <p
                        className={`text-xs font-semibold px-3 py-2 rounded-xl border max-w-lg mx-auto ${
                          backupFeedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {backupFeedback.text}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Class Evaluation KPI Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs font-semibold text-slate-600">
                          Идэвхтэй сурагч
                        </div>
                        <div className="font-display text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {activeStudentsCount}/{students.length}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {students.length > 0
                            ? `${Math.round((activeStudentsCount / students.length) * 100)}% оролцоотой`
                            : '0%'}
                        </div>
                      </div>

                      <div className="bg-sky-50/70 border border-sky-200 rounded-2xl p-4">
                        <div className="text-xs font-semibold text-sky-800">
                          Ангийн дундаж хүрд
                        </div>
                        <div className="font-display text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {avgCompletedTables}/10
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          Сурагч бүрийн дундаж
                        </div>
                      </div>

                      <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4">
                        <div className="text-xs font-semibold text-emerald-800">
                          8+ хүрд цээжилсэн
                        </div>
                        <div className="font-display text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {fullMastersCount}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          Тэргүүлэх сурагч
                        </div>
                      </div>

                      <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4">
                        <div className="text-xs font-semibold text-amber-900">
                          Нийт од ба зөв бодлого
                        </div>
                        <div className="font-display text-2xl font-black text-slate-900 tabular-nums mt-1">
                          {totalClassStars} ⭐
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {totalClassCorrect} зөв хариулт
                        </div>
                      </div>
                    </div>

                    {/* CLASS PROGRESS & DAILY EXERCISE/ASSIGNMENT CHARTS */}
                    <TeacherDailyCharts
                      students={students}
                      dailyAssignment={currentAssignment}
                      classStarGoal={classStarGoalInput}
                      onSetStudentStars={updateStudentStars}
                      inflatedCount={inflatedStudents.length}
                      rebalancingStars={rebalancingStars}
                      onRebalanceInflatedStars={() =>
                        void handleRebalanceInflatedStars()
                      }
                    />

                    {/* ALL ASSIGNMENTS OVERVIEW (Daily Homework + 4 Star Missions + Quiz) */}
                    <section className="bg-indigo-50/65 border border-indigo-200 rounded-2xl p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                            <Target className="w-4 h-4 text-indigo-600 shrink-0" />
                            <span>📚 Бүх даалгавар ба сурагчдын биелэлт</span>
                          </h3>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Аль нэг даалгавар дээр дарж ямар сурагч хийсэн, ямар сурагч хийгээгүй байгааг дэлгэрэнгүй харна уу · Ангийн зорилго: {classStarGoalInput} ⭐
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setAssignFeedback(null);
                            setShowAssignmentBox((prev) => !prev);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-indigo-500 text-white hover:bg-indigo-600 font-display font-extrabold text-xs cursor-pointer whitespace-nowrap"
                        >
                          {showAssignmentBox
                            ? 'Тохиргоо хураах'
                            : hasDailyAssignment
                            ? 'Өдрийн даалгавар засах'
                            : 'Өдрийн даалгавар өгөх'}
                        </button>
                      </div>

                      {showAssignmentBox && (
                        <form
                          onSubmit={(e) => handleSaveAssignment(e, false)}
                          className="bg-white border border-indigo-200 rounded-2xl p-3.5 space-y-3 animate-pop"
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-700 mb-1.5">
                              Давтах хүрдүүдээ сонгох (1–10):
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {ALL_TABLES.map((num) => {
                                const picked = assignTables.includes(num);
                                return (
                                  <button
                                    key={num}
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      setAssignTables((prev) =>
                                        picked
                                          ? prev.filter((n) => n !== num)
                                          : [...prev, num].sort((a, b) => a - b)
                                      );
                                    }}
                                    className={`min-w-[38px] h-9 px-2.5 rounded-xl font-display font-black text-sm tabular-nums cursor-pointer transition-colors ${
                                      picked
                                        ? 'bg-indigo-500 text-white'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                  >
                                    {num}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <input
                              type="text"
                              maxLength={80}
                              value={assignTitle}
                              onChange={(e) => setAssignTitle(e.target.value)}
                              placeholder="Даалгаврын гарчиг (ж.нь: Өнөөдөр 6, 7-ийн хүрд давтах)"
                              className="sm:col-span-8 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold text-slate-900 focus:border-indigo-400 focus:outline-none"
                            />
                            <div className="sm:col-span-4 flex items-center gap-2">
                              <label
                                htmlFor="class-star-goal-input"
                                className="text-xs font-bold text-slate-600 whitespace-nowrap"
                              >
                                Зорилго ⭐:
                              </label>
                              <input
                                id="class-star-goal-input"
                                type="number"
                                min={50}
                                max={50000}
                                step={50}
                                value={classStarGoalInput}
                                onChange={(e) =>
                                  setClassStarGoalInput(
                                    Number(e.target.value) || 500
                                  )
                                }
                                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 tabular-nums focus:border-indigo-400 focus:outline-none"
                              />
                            </div>
                          </div>

                          {assignFeedback && (
                            <p
                              className={`text-xs font-semibold px-3 py-2 rounded-xl border ${
                                assignFeedback.type === 'success'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {assignFeedback.text}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {currentAssignment && (
                              <button
                                type="button"
                                disabled={assignSaving}
                                onClick={(e) => handleSaveAssignment(e, true)}
                                className="px-3.5 min-h-[38px] rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold cursor-pointer"
                              >
                                Даалгавар цуцлах
                              </button>
                            )}
                            <button
                              type="submit"
                              disabled={assignSaving}
                              className="px-4 min-h-[38px] rounded-xl bg-indigo-500 text-white hover:bg-indigo-600 font-display font-extrabold text-xs cursor-pointer"
                            >
                              {assignSaving ? 'Хадгалж байна...' : 'Хадгалах'}
                            </button>
                          </div>
                        </form>
                      )}

                      {/* All Assignments Cards Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {assignmentCards.map((card) => {
                          const isSelected =
                            selectedAssignmentOverviewId === card.id;
                          const doneCount = card.doneStudents.length;
                          const inProgCount = card.inProgressStudents.length;
                          const notDoneCount = card.notDoneStudents.length;
                          const donePct =
                            students.length > 0
                              ? Math.round((doneCount / students.length) * 100)
                              : 0;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedAssignmentOverviewId(
                                  isSelected ? null : card.id
                                );
                              }}
                              className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer space-y-2 ${
                                isSelected
                                  ? 'bg-white border-indigo-500 ring-2 ring-indigo-300 shadow-xs'
                                  : card.configured
                                  ? 'bg-white border-indigo-200 hover:border-indigo-400'
                                  : 'bg-white/75 border-dashed border-slate-300 hover:border-indigo-300'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-display font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                                    <span aria-hidden="true">{card.emoji}</span>
                                    <span className="truncate">{card.title}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                    {card.subtitle}
                                  </div>
                                </div>
                                <span className="text-xs font-display font-black text-indigo-700 tabular-nums shrink-0">
                                  {doneCount}/{students.length}
                                </span>
                              </div>

                              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-emerald-500 origin-left transition-transform duration-300"
                                  style={{ transform: `scaleX(${donePct / 100})` }}
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold tabular-nums">
                                <span className="text-emerald-700">
                                  ✅ Хийсэн: {doneCount}
                                </span>
                                {inProgCount > 0 && (
                                  <span className="text-amber-700">
                                    ⏳ Хийж буй: {inProgCount}
                                  </span>
                                )}
                                <span
                                  className={
                                    notDoneCount > 0
                                      ? 'text-rose-700'
                                      : 'text-slate-400'
                                  }
                                >
                                  ❌ Хийгээгүй: {notDoneCount}
                                </span>
                                {card.mistakesCount > 0 ? (
                                  <span className="text-rose-600">
                                    🎯 {card.mistakesCount} алдаа
                                  </span>
                                ) : (
                                  <span className="text-emerald-700">
                                    ✓ Алдаагүй
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Selected Assignment Who-Completed / Who-Did-Not Drawer */}
                      {selectedAssignmentOverview && (
                        <div className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-3 animate-pop">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-display font-extrabold text-sm text-slate-900">
                              {selectedAssignmentOverview.emoji}{' '}
                              {selectedAssignmentOverview.title} — сурагчдын
                              жагсаалт
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {selectedAssignmentOverview.mistakesCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.playPop();
                                    setSelectedTaskKey(
                                      selectedTaskKey ===
                                        selectedAssignmentOverview.taskKey
                                        ? null
                                        : selectedAssignmentOverview.taskKey
                                    );
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                                    selectedTaskKey ===
                                    selectedAssignmentOverview.taskKey
                                      ? 'bg-rose-600 text-white border-rose-700'
                                      : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                                  }`}
                                >
                                  🎯 Алдсан сурагчдыг шүүх (
                                  {selectedAssignmentOverview.mistakesCount})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAssignmentOverviewId(null)
                                }
                                className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Хаах ×
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2">
                              <div className="text-xs font-extrabold text-emerald-900">
                                ✅ Хийсэн сурагчид (
                                {selectedAssignmentOverview.doneStudents.length})
                              </div>
                              {selectedAssignmentOverview.doneStudents
                                .length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  Одоогоор хийсэн сурагч алга байна.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedAssignmentOverview.doneStudents.map(
                                    (s) => {
                                      const extra =
                                        selectedAssignmentOverview.id ===
                                        'assigned'
                                          ? `${
                                              getDailyAssignmentInfo(s)
                                                ?.correct || 0
                                            }/${
                                              getDailyAssignmentInfo(s)?.goal ||
                                              0
                                            }`
                                          : selectedAssignmentOverview.id ===
                                            'quiz'
                                          ? `${s.quizHighScore} оноо`
                                          : `×${
                                              s.missionCompletions?.[
                                                selectedAssignmentOverview.id
                                              ] || 1
                                            }`;
                                      return (
                                        <button
                                          key={s.id}
                                          type="button"
                                          onClick={() =>
                                            setExpandedStudentId(s.id)
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-emerald-950 hover:border-emerald-400 cursor-pointer tabular-nums"
                                        >
                                          <span>{s.name}</span>
                                          <span className="text-emerald-700 font-black">
                                            ({extra})
                                          </span>
                                        </button>
                                      );
                                    }
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="bg-rose-50/60 border border-rose-200 rounded-xl p-3 space-y-2">
                              <div className="text-xs font-extrabold text-rose-950">
                                ❌ Хийгээгүй
                                {selectedAssignmentOverview.inProgressStudents
                                  .length > 0
                                  ? ' ба хийж буй'
                                  : ''}{' '}
                                сурагчид (
                                {selectedAssignmentOverview.notDoneStudents
                                  .length +
                                  selectedAssignmentOverview.inProgressStudents
                                    .length}
                                )
                              </div>
                              {selectedAssignmentOverview.notDoneStudents
                                .length === 0 &&
                              selectedAssignmentOverview.inProgressStudents
                                .length === 0 ? (
                                <p className="text-xs text-emerald-700 font-bold">
                                  🎉 Ангийн бүх сурагч хийсэн байна!
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedAssignmentOverview.inProgressStudents.map(
                                    (s) => (
                                      <button
                                        key={s.id}
                                        type="button"
                                        onClick={() =>
                                          setExpandedStudentId(s.id)
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950 hover:border-amber-500 cursor-pointer tabular-nums"
                                      >
                                        <span>⏳ {s.name}</span>
                                        <span className="text-amber-700">
                                          ({getDailyAssignmentInfo(s)?.correct}/
                                          {getDailyAssignmentInfo(s)?.goal})
                                        </span>
                                      </button>
                                    )
                                  )}
                                  {selectedAssignmentOverview.notDoneStudents.map(
                                    (s) => (
                                      <button
                                        key={s.id}
                                        type="button"
                                        onClick={() =>
                                          setExpandedStudentId(s.id)
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-rose-200 text-xs font-bold text-rose-900 hover:border-rose-400 cursor-pointer"
                                      >
                                        <span>{s.name}</span>
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Unified Class Progress & Homework Matrix */}
                    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                            📊 Ангийн сурагч бүрийн даалгавар ба алдааны хүснэгт
                          </h3>
                          <p className="text-xs text-slate-500">
                            Хүүхэд бүр аль даалгаврыг хийсэн/хийгээгүй, ямар хүрд ба даалгавар дээр алдаж байгааг нэг дор харна уу.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setShowFullMatrix((prev) => !prev);
                          }}
                          className="text-xs font-bold text-sky-700 hover:text-sky-900 cursor-pointer whitespace-nowrap"
                        >
                          {showFullMatrix ? 'Хүснэгт хураах' : 'Хүснэгт нээх'}
                        </button>
                      </div>

                      {showFullMatrix && (
                        <div className="overflow-x-auto -mx-1 px-1">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500 font-bold">
                                <th className="py-2 pr-2">#</th>
                                <th className="py-2 pr-3 min-w-[130px]">Сурагч</th>
                                {hasDailyAssignment && (
                                  <th className="py-2 px-2 text-center whitespace-nowrap">
                                    📌 Өдрийн даалгавар
                                  </th>
                                )}
                                {STAR_MISSIONS.map((m) => (
                                  <th
                                    key={m.id}
                                    className="py-2 px-1.5 text-center whitespace-nowrap"
                                    title={m.title}
                                  >
                                    {m.emoji} {m.title.split(' ')[0]}
                                  </th>
                                ))}
                                <th className="py-2 px-2 text-center whitespace-nowrap">
                                  ⚡ Тэмцээн
                                </th>
                                <th className="py-2 px-2 text-center whitespace-nowrap">
                                  Хүрд
                                </th>
                                <th className="py-2 pl-2 min-w-[180px]">
                                  🎯 Алдаж буй даалгавар / бодлого
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {students.map((s, idx) => {
                                const assignInfo = getDailyAssignmentInfo(s);
                                const quizDone = didStudentDoQuiz(s);
                                const tMistakes = Object.entries(
                                  getStudentTaskMistakesMap(s)
                                )
                                  .filter(([, c]) => c > 0)
                                  .sort((a, b) => b[1] - a[1]);
                                const fMistakes = Object.entries(
                                  getStudentMistakesMap(s)
                                )
                                  .filter(([, c]) => c > 0)
                                  .sort((a, b) => b[1] - a[1]);
                                return (
                                  <tr
                                    key={s.id}
                                    className="hover:bg-slate-50/80 transition-colors"
                                  >
                                    <td className="py-2 pr-2 text-slate-400 font-bold tabular-nums">
                                      {idx + 1}
                                    </td>
                                    <td className="py-2 pr-3 font-bold text-slate-900 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedStudentId(s.id)
                                        }
                                        className="inline-flex items-center gap-1.5 hover:text-sky-700 cursor-pointer text-left"
                                      >
                                        <span aria-hidden="true">
                                          {getAvatarById(s.avatarId).emoji}
                                        </span>
                                        <span>{s.name}</span>
                                      </button>
                                    </td>
                                    {hasDailyAssignment && (
                                      <td className="py-2 px-2 text-center tabular-nums whitespace-nowrap">
                                        {assignInfo?.status === 'done' ? (
                                          <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-extrabold">
                                            ✅ {assignInfo.correct}/{assignInfo.goal}
                                          </span>
                                        ) : assignInfo?.status === 'in_progress' ? (
                                          <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-extrabold">
                                            ⏳ {assignInfo.correct}/{assignInfo.goal}
                                          </span>
                                        ) : (
                                          <span className="text-rose-500 font-bold">
                                            ❌ Хийгээгүй
                                          </span>
                                        )}
                                      </td>
                                    )}
                                    {STAR_MISSIONS.map((m) => {
                                      const count =
                                        s.missionCompletions?.[m.id] || 0;
                                      return (
                                        <td
                                          key={m.id}
                                          className="py-2 px-1.5 text-center tabular-nums"
                                        >
                                          {count > 0 ? (
                                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-black">
                                              ✓{count > 1 ? `×${count}` : ''}
                                            </span>
                                          ) : (
                                            <span className="text-slate-300 font-bold">
                                              —
                                            </span>
                                          )}
                                        </td>
                                      );
                                    })}
                                    <td className="py-2 px-2 text-center tabular-nums whitespace-nowrap">
                                      {quizDone ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 font-extrabold">
                                          {s.quizHighScore} он.
                                        </span>
                                      ) : (
                                        <span className="text-slate-300 font-bold">
                                          —
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-2 text-center font-extrabold text-slate-800 tabular-nums whitespace-nowrap">
                                      {s.completedTables.length}/10
                                    </td>
                                    <td className="py-2 pl-2">
                                      {tMistakes.length === 0 &&
                                      fMistakes.length === 0 ? (
                                        <span className="text-emerald-700 font-bold">
                                          Алдаагүй ✓
                                        </span>
                                      ) : (
                                        <div className="flex flex-wrap gap-1 tabular-nums">
                                          {tMistakes.slice(0, 2).map(([tk, c]) => (
                                            <span
                                              key={tk}
                                              className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-950 font-bold text-[11px]"
                                            >
                                              {getTaskLabel(tk)} ({c})
                                            </span>
                                          ))}
                                          {fMistakes.slice(0, 3).map(([fk, c]) => (
                                            <span
                                              key={fk}
                                              className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 font-extrabold text-[11px]"
                                            >
                                              {fk.replace('x', '×')} ({c})
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>

                    {/* 1-10 Table Mastery Class Overview */}
                    <section className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-extrabold text-slate-900">
                            1–10 хүрд тус бүрийн ангийн гүйцэтгэл
                          </h3>
                          <p className="text-xs text-slate-500">
                            Аль нэг хүрд дээр дарж тухайн хүрдний гүйцэтгэлээр сурагчдыг эрэмбэлэн харна уу.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {tableStats.every((t) => t.errors === 0) ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold">
                              ✓ Анги алдаагүй
                            </span>
                          ) : (
                            storageMode === 'firestore' &&
                              (confirmClearMistakes ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={clearingMistakes}
                                    onClick={() => void handleClearMistakes()}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white hover:bg-rose-700 text-xs font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                  >
                                    {clearingMistakes
                                      ? 'Цэвэрлэж байна...'
                                      : 'Тийм, бүгдийг цэвэрлэх'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={clearingMistakes}
                                    onClick={() => setConfirmClearMistakes(false)}
                                    className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    Болих
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    sound.playPop();
                                    setConfirmClearMistakes(true);
                                    setClearMistakesFeedback(null);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <Eraser className="w-3.5 h-3.5" />
                                  <span>
                                    Алдаа цэвэрлэх (
                                    {tableStats.reduce((sum, t) => sum + t.errors, 0)})
                                  </span>
                                </button>
                              ))
                          )}
                          {selectedTableFilter !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedTableFilter(null);
                              }}
                              className="text-xs font-bold text-sky-700 hover:text-sky-900 cursor-pointer whitespace-nowrap"
                            >
                              Бүх хүрд харах
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
                        {tableStats.map((t) => {
                          const isSelected = selectedTableFilter === t.num;
                          return (
                            <button
                              key={t.num}
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedTableFilter(isSelected ? null : t.num);
                              }}
                              className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50 border-sky-400'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-display font-black text-sm text-slate-900 tabular-nums">
                                  {t.num} хүрд
                                </span>
                                <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                                  {t.pct}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-emerald-500 origin-left transition-transform duration-200"
                                  style={{ transform: `scaleX(${t.pct / 100})` }}
                                />
                              </div>
                              <div className="mt-1.5 text-[11px] text-slate-600 tabular-nums">
                                {t.mastered}/{students.length} цээж · {t.practicing} давт.
                              </div>
                              {t.errors > 0 ? (
                                <div className="mt-0.5 text-[10px] font-bold text-rose-600 tabular-nums">
                                  🎯 {t.errors} алдаа
                                </div>
                              ) : t.mastered > 0 || t.practicing > 0 ? (
                                <div className="mt-0.5 text-[10px] font-bold text-emerald-700">
                                  ✓ Алдаагүй
                                </div>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Class Mistake Diagnostics (By Assignment + By Multiplication Fact) */}
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                      {/* Left: Mistakes by Task / Assignment */}
                      <div className="lg:col-span-5 bg-amber-50/75 border border-amber-200 rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm sm:text-base font-extrabold text-amber-950 inline-flex items-center gap-1.5">
                              <Target className="w-4 h-4 text-amber-700 shrink-0" />
                              <span>Аль даалгавар дээр алдаж байна?</span>
                            </h3>
                            <p className="text-xs text-amber-900/75 mt-0.5">
                              Даалгавар дээр дарж алдсан сурагчдыг шүүнэ үү.
                            </p>
                          </div>
                          {selectedTaskKey && (
                            <button
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedTaskKey(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              Цуцлах ×
                            </button>
                          )}
                        </div>

                        {topClassTaskMistakes.length === 0 ? (
                          <p className="text-xs text-slate-600 bg-white/80 border border-amber-100 rounded-xl px-3 py-2">
                            Одоогоор даалгаврын алдаа бүртгэгдээгүй байна.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {topClassTaskMistakes.map((item) => {
                              const active = selectedTaskKey === item.taskKey;
                              return (
                                <button
                                  key={item.taskKey}
                                  type="button"
                                  onClick={() => {
                                    sound.playPop();
                                    setSelectedTaskKey(
                                      active ? null : item.taskKey
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-extrabold tabular-nums transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-amber-500 border-amber-600 text-slate-950 shadow-xs'
                                      : 'bg-white border-amber-200 text-amber-950 hover:bg-amber-100'
                                  }`}
                                >
                                  <span>{item.label}</span>
                                  <span
                                    className={`text-[11px] font-bold ${
                                      active ? 'text-slate-900' : 'text-rose-700'
                                    }`}
                                  >
                                    {item.errors} алдаа · {item.studentCount} сур.
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Right: Mistakes by Multiplication Fact */}
                      <div className="lg:col-span-7 bg-rose-50/75 border border-rose-200 rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm sm:text-base font-extrabold text-rose-950 inline-flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                              <span>Аль бодлого дээр хамгийн их алдаж байна?</span>
                            </h3>
                            <p className="text-xs text-rose-800/80 mt-0.5">
                              Бодлого дээр дарж тухайн бодлогыг алдсан сурагчдыг шүүж харна уу.
                            </p>
                          </div>
                          {selectedMistakeFact && (
                            <button
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedMistakeFact(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-xs font-bold text-rose-800 hover:bg-rose-100 cursor-pointer"
                            >
                              Шүүлт цуцлах ({selectedMistakeFact.replace('x', '×')}) ×
                            </button>
                          )}
                        </div>

                        {topClassMistakeFacts.length === 0 ? (
                          <p className="text-xs text-slate-600 bg-white/80 border border-rose-100 rounded-xl px-3 py-2">
                            Одоогоор сурагчдад алдаа бүртгэгдээгүй байна.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              {topClassMistakeFacts.map((item) => {
                                const active = selectedMistakeFact === item.fact;
                                return (
                                  <button
                                    key={item.fact}
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      setSelectedMistakeFact(
                                        active ? null : item.fact
                                      );
                                    }}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-extrabold tabular-nums transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-rose-600 border-rose-700 text-white shadow-xs'
                                        : 'bg-white border-rose-200 text-rose-950 hover:bg-rose-100'
                                    }`}
                                  >
                                    <span>{item.fact.replace('x', '×')}</span>
                                    <span
                                      className={`text-[11px] font-bold ${
                                        active ? 'text-rose-100' : 'text-rose-600'
                                      }`}
                                    >
                                      {item.errors} алдаа · {item.studentCount} сур.
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                            {topClassMistakeTables.length > 0 && (
                              <div className="text-xs text-rose-900 font-semibold tabular-nums">
                                Анхаарах хүрдүүд:{' '}
                                <span className="font-bold">
                                  {topClassMistakeTables
                                    .map((t) => `${t.table}-ийн хүрд (${t.errors})`)
                                    .join(' · ')}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Filter, Sort & Copy Evaluation Report Bar */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                        {[
                          { id: 'all' as const, label: `Бүгд (${students.length})` },
                          {
                            id: 'assign_done' as const,
                            label: `✅ Даалгавар хийсэн (${homeworkDoneCount})`,
                          },
                          {
                            id: 'assign_pending' as const,
                            label: `❌ Хийгээгүй / дутуу (${homeworkPendingCount})`,
                          },
                          {
                            id: 'mistakes' as const,
                            label: `🎯 Алдаатай (${studentsWithMistakesCount})`,
                          },
                          { id: 'master' as const, label: `🏆 Тэргүүлэгч (${fullMastersCount})` },
                          { id: 'practicing' as const, label: `🌱 Давтаж буй (${practicingCount})` },
                          { id: 'not_started' as const, label: `⏳ Эхлээгүй (${notStartedCount})` },
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              sound.playPop();
                              setProgressFilter(tab.id);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              progressFilter === tab.id
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 sm:flex-initial min-w-[170px]">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Нэрээр хайх..."
                            className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:bg-white focus:border-sky-400 focus:outline-none"
                          />
                        </div>

                        <select
                          aria-label="Эрэмбэлэх"
                          value={progressSort}
                          onChange={(e) =>
                            setProgressSort(
                              e.target.value as
                                | 'tables'
                                | 'score'
                                | 'stars'
                                | 'mistakes'
                                | 'name'
                                | 'recent'
                            )
                          }
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 focus:border-sky-400 focus:outline-none cursor-pointer"
                        >
                          <option value="tables">Цээжилсэн хүрдээр</option>
                          <option value="mistakes">Алдаа ихтэйгээр</option>
                          <option value="score">Тэмцээний оноогоор</option>
                          <option value="stars">Нийт одоор</option>
                          <option value="recent">Сүүлийн идэвхээр</option>
                          <option value="name">Нэрээр (А–Я)</option>
                        </select>

                        <button
                          type="button"
                          onClick={handleCopyEvaluationReport}
                          className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            copiedReport
                              ? 'bg-emerald-500 text-white'
                              : 'bg-sky-500 text-white hover:bg-sky-600'
                          }`}
                        >
                          {copiedReport ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Хуулагдлаа!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Дүгнэлт хуулах</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleDownloadCsvReport}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Excel (CSV)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setShowPrintReport(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-slate-800 text-white hover:bg-slate-900 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Тайлан хэвлэх</span>
                        </button>
                      </div>
                    </div>

                    {(selectedTaskKey ||
                      selectedMistakeFact ||
                      selectedTableFilter !== null) && (
                      <div className="flex flex-wrap items-center gap-2 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2 text-xs font-bold text-sky-900">
                        <span>Идэвхтэй шүүлт:</span>
                        {selectedTaskKey && (
                          <button
                            type="button"
                            onClick={() => setSelectedTaskKey(null)}
                            className="px-2 py-0.5 rounded-lg bg-white border border-sky-300 text-sky-900 cursor-pointer"
                          >
                            {getTaskLabel(selectedTaskKey)} ×
                          </button>
                        )}
                        {selectedMistakeFact && (
                          <button
                            type="button"
                            onClick={() => setSelectedMistakeFact(null)}
                            className="px-2 py-0.5 rounded-lg bg-white border border-rose-300 text-rose-900 cursor-pointer"
                          >
                            Бодлого: {selectedMistakeFact.replace('x', '×')} ×
                          </button>
                        )}
                        {selectedTableFilter !== null && (
                          <button
                            type="button"
                            onClick={() => setSelectedTableFilter(null)}
                            className="px-2 py-0.5 rounded-lg bg-white border border-sky-300 text-sky-900 cursor-pointer"
                          >
                            {selectedTableFilter}-ийн хүрд ×
                          </button>
                        )}
                      </div>
                    )}

                    {/* Evaluated Student List */}
                    {evaluatedStudents.length === 0 ? (
                      <div className="text-center py-8 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-slate-600">
                        Сонгосон шүүлтүүрт тохирох сурагч олдсонгүй.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {evaluatedStudents.map((student, idx) => {
                          const evalInfo = getEvaluationStatus(student);
                          const isExpanded = expandedStudentId === student.id;
                          const masteryPct = Math.round(
                            (student.completedTables.length / ALL_TABLES.length) *
                              100
                          );

                          return (
                            <article
                              key={student.id}
                              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
                            >
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 tabular-nums">
                                      {idx + 1}.
                                    </span>
                                    <span className="text-lg leading-none" aria-hidden="true">
                                      {getAvatarById(student.avatarId).emoji}
                                    </span>
                                    <h4 className="font-display text-base sm:text-lg font-black text-slate-900">
                                      {student.name}
                                    </h4>
                                    <span
                                      className={`text-xs font-bold ${evalInfo.toneClass}`}
                                    >
                                      {evalInfo.label}
                                    </span>
                                    {calculateDailyStreak(student.activeDays || []) >
                                      0 && (
                                      <span className="inline-flex items-center gap-0.5 text-xs font-extrabold text-orange-600 tabular-nums">
                                        <Flame className="w-3.5 h-3.5" />
                                        {calculateDailyStreak(
                                          student.activeDays || []
                                        )}{' '}
                                        өдөр
                                      </span>
                                    )}
                                    <span aria-hidden="true" className="text-slate-300">
                                      ·
                                    </span>
                                    <span className="text-xs text-slate-500 tabular-nums">
                                      {formatTimeMn(student.updatedAt)}
                                    </span>
                                  </div>
                                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                                    Сүүлд: {student.lastActivity}
                                  </p>
                                </div>

                                {/* Clean Unboxed Tabular Metrics */}
                                <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm text-slate-700 tabular-nums shrink-0">
                                  <span>
                                    Хүрд:{' '}
                                    <strong className="text-emerald-700">
                                      {student.completedTables.length}/10 ({masteryPct}%)
                                    </strong>
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span>
                                    Зөв:{' '}
                                    <strong className="text-slate-900">
                                      {student.totalCorrectAnswers}
                                    </strong>
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span>
                                    Дээд оноо:{' '}
                                    <strong className="text-sky-700">
                                      {student.quizHighScore}
                                    </strong>
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span>
                                    Од:{' '}
                                    <strong className="text-amber-600">
                                      {student.totalStarsEarned} ⭐
                                    </strong>
                                  </span>
                                </div>
                              </div>

                              {/* 1-10 Multiplication Table Progress Strip + Actions */}
                              <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {ALL_TABLES.map((num) => {
                                    const done =
                                      student.completedTables.includes(num);
                                    const count =
                                      student.tableCorrectCounts[String(num)] ||
                                      0;
                                    const isFocus = selectedTableFilter === num;
                                    return (
                                      <span
                                        key={num}
                                        title={
                                          done
                                            ? `${num}-ийн хүрд: Цээжилсэн`
                                            : count > 0
                                            ? `${num}-ийн хүрд: ${count}/5 зөв`
                                            : `${num}-ийн хүрд: Эхлээгүй`
                                        }
                                        className={`min-w-[30px] h-7 px-1.5 rounded-lg text-xs font-display font-extrabold tabular-nums inline-flex items-center justify-center ${
                                          done
                                            ? 'bg-emerald-500 text-white'
                                            : count > 0
                                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                            : 'bg-slate-50 text-slate-400 border border-slate-200'
                                        } ${
                                          isFocus
                                            ? 'ring-2 ring-sky-500 ring-offset-1'
                                            : ''
                                        }`}
                                      >
                                        {done
                                          ? `${num}✓`
                                          : count > 0
                                          ? `${num}:${count}`
                                          : num}
                                      </span>
                                    );
                                  })}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] text-slate-500 tabular-nums mr-1">
                                    Дасгал {student.earnedStars ?? student.totalStarsEarned} · Багш +{student.teacherStars ?? 0} · Эцэг эх +{student.parentStars ?? 0}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      if (awardingStudentId === student.id) {
                                        setAwardingStudentId(null);
                                        setAwardFeedback(null);
                                      } else {
                                        setAwardingStudentId(student.id);
                                        setAwardStarsCount(2);
                                        setAwardNote('');
                                        setAdjustEarnedInput(
                                          String(
                                            student.earnedStars ??
                                              student.totalStarsEarned
                                          )
                                        );
                                        setAwardFeedback(null);
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                                      awardingStudentId === student.id
                                        ? 'bg-amber-400 text-slate-900'
                                        : 'bg-amber-100 border border-amber-300 text-amber-950 hover:bg-amber-200'
                                    }`}
                                  >
                                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                                    <span>Од өгөх</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedStudentId(
                                        isExpanded ? null : student.id
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer whitespace-nowrap"
                                  >
                                    <span>Алдаа ба түүх</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* Completed Assignments & Mistake Diagnosis Panel */}
                              {(() => {
                                const assignInfo = getDailyAssignmentInfo(student);
                                const mistakesMap = getStudentMistakesMap(student);
                                const taskMistakesEntries = Object.entries(
                                  getStudentTaskMistakesMap(student)
                                )
                                  .filter(([, c]) => c > 0)
                                  .sort((a, b) => b[1] - a[1]);
                                const topMistakes = Object.entries(mistakesMap)
                                  .filter(([, c]) => c > 0)
                                  .sort((a, b) => b[1] - a[1])
                                  .slice(0, 6);
                                const tableMistakes = getTableMistakesBreakdown(student);
                                const totalMistakes = getTotalStudentMistakes(student);
                                const totalMissionsDone = STAR_MISSIONS.reduce(
                                  (sum, m) =>
                                    sum + (student.missionCompletions?.[m.id] || 0),
                                  0
                                );
                                const quizDone = didStudentDoQuiz(student);

                                return (
                                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                                    {/* Left: Completed vs Incomplete Assignments */}
                                    <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-slate-800">
                                          📋 Хийсэн / Хийгээгүй даалгавар
                                        </span>
                                        <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                                          Сорил: {totalMissionsDone} удаа
                                        </span>
                                      </div>

                                      {assignInfo && currentAssignment && (
                                        <div
                                          className={`rounded-lg px-2.5 py-1.5 border text-xs flex flex-wrap items-center justify-between gap-1.5 ${
                                            assignInfo.status === 'done'
                                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                              : assignInfo.status === 'in_progress'
                                              ? 'bg-amber-50 border-amber-200 text-amber-950'
                                              : 'bg-white border-rose-200 text-rose-800'
                                          }`}
                                        >
                                          <span className="font-bold">
                                            {assignInfo.status === 'done'
                                              ? '✅ Багшийн өдрийн даалгавар: Гүйцэтгэсэн'
                                              : assignInfo.status === 'in_progress'
                                              ? '⏳ Багшийн өдрийн даалгавар: Хийж байна'
                                              : '❌ Багшийн өдрийн даалгавар: Хийгээгүй'}
                                          </span>
                                          <span className="font-extrabold tabular-nums">
                                            {assignInfo.correct}/{assignInfo.goal} зөв
                                            {assignInfo.wrong > 0
                                              ? ` · ${assignInfo.wrong} алдаа`
                                              : ''}
                                          </span>
                                        </div>
                                      )}

                                      <div className="flex flex-wrap gap-1.5">
                                        {STAR_MISSIONS.map((m) => {
                                          const count =
                                            student.missionCompletions?.[m.id] || 0;
                                          return (
                                            <span
                                              key={m.id}
                                              title={`${m.title} (${m.desc}): ${
                                                count > 0
                                                  ? `${count} удаа биелүүлсэн`
                                                  : 'Хийгээгүй'
                                              }`}
                                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                                                count > 0
                                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                                  : 'bg-white text-slate-400 border border-slate-200'
                                              }`}
                                            >
                                              <span aria-hidden="true">{m.emoji}</span>
                                              <span>{m.title}</span>
                                              {count > 0 ? (
                                                <span className="text-emerald-700 font-black">
                                                  ✓×{count}
                                                </span>
                                              ) : (
                                                <span className="text-rose-400 font-bold">
                                                  (хийгээгүй)
                                                </span>
                                              )}
                                            </span>
                                          );
                                        })}
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                                            quizDone
                                              ? 'bg-sky-50 text-sky-900 border border-sky-200'
                                              : 'bg-white text-slate-400 border border-slate-200'
                                          }`}
                                        >
                                          <span aria-hidden="true">⚡</span>
                                          <span>Хурдны тэмцээн</span>
                                          {quizDone ? (
                                            <span className="text-sky-700 font-black">
                                              {student.quizHighScore} он.
                                            </span>
                                          ) : (
                                            <span className="text-rose-400 font-bold">
                                              (хийгээгүй)
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    </div>

                                    {/* Right: Which Tasks & Problems the Student Makes Mistakes On */}
                                    <div
                                      className={`border rounded-xl p-3 space-y-2 ${
                                        totalMistakes > 0
                                          ? 'bg-rose-50/60 border-rose-200'
                                          : 'bg-slate-50/60 border-slate-200'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span
                                          className={`text-xs font-extrabold ${
                                            totalMistakes > 0
                                              ? 'text-rose-950'
                                              : 'text-slate-700'
                                          }`}
                                        >
                                          🎯 Ямар даалгавар ба бодлого дээр алдаж байна?
                                        </span>
                                        <span
                                          className={`text-[11px] font-bold tabular-nums ${
                                            totalMistakes > 0
                                              ? 'text-rose-700'
                                              : 'text-emerald-700'
                                          }`}
                                        >
                                          {totalMistakes > 0
                                            ? `Нийт ${totalMistakes} алдаа`
                                            : 'Алдаагүй ✓'}
                                        </span>
                                      </div>

                                      {topMistakes.length === 0 &&
                                      taskMistakesEntries.length === 0 ? (
                                        <p className="text-xs text-slate-500">
                                          Одоогоор алдсан даалгавар, бодлого бүртгэгдээгүй байна.
                                        </p>
                                      ) : (
                                        <>
                                          {taskMistakesEntries.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                              {taskMistakesEntries.map(
                                                ([tk, count]) => (
                                                  <span
                                                    key={tk}
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] font-extrabold text-amber-950 tabular-nums"
                                                  >
                                                    <span>{getTaskLabel(tk)}</span>
                                                    <span className="text-rose-700">
                                                      ({count} алдаа)
                                                    </span>
                                                  </span>
                                                )
                                              )}
                                            </div>
                                          )}

                                          {tableMistakes.length > 0 && (
                                            <div className="text-[11px] font-bold text-rose-900 tabular-nums">
                                              Анхаарах хүрд:{' '}
                                              {tableMistakes
                                                .slice(0, 3)
                                                .map(
                                                  (tm) =>
                                                    `${tm.table}-ийн хүрд (${tm.errors} алдаа)`
                                                )
                                                .join(', ')}
                                            </div>
                                          )}

                                          {topMistakes.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                              {topMistakes.map(
                                                ([factKey, count]) => {
                                                  const stillActive =
                                                    (student.mistakeCounts?.[
                                                      factKey
                                                    ] || 0) > 0;
                                                  return (
                                                    <span
                                                      key={factKey}
                                                      title={
                                                        stillActive
                                                          ? 'Дахин давтах шаардлагатай'
                                                          : 'Дараа нь зөв бодож зассан'
                                                      }
                                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums border ${
                                                        stillActive
                                                          ? 'bg-white border-rose-300 text-rose-800'
                                                          : 'bg-white/80 border-emerald-200 text-slate-700'
                                                      }`}
                                                    >
                                                      <span>
                                                        {factKey.replace(
                                                          'x',
                                                          '×'
                                                        )}
                                                      </span>
                                                      <span className="text-rose-600">
                                                        ({count})
                                                      </span>
                                                      {!stillActive && (
                                                        <span className="text-emerald-600">
                                                          ✓
                                                        </span>
                                                      )}
                                                    </span>
                                                  );
                                                }
                                              )}
                                            </div>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Inline Star Award Drawer inside Evaluation Tab */}
                              {awardingStudentId === student.id && (
                                <form
                                  onSubmit={(e) =>
                                    handleAwardStars(e, student.id)
                                  }
                                  className="bg-amber-50/80 border border-amber-300 rounded-2xl p-3.5 space-y-2.5 animate-pop"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs sm:text-sm font-extrabold text-amber-950">
                                      🌟 {student.name} сурагчид урамшууллын од өгөх
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      {[1, 2, 3, 5, 10].map((val) => (
                                        <button
                                          key={val}
                                          type="button"
                                          onClick={() => {
                                            sound.playPop();
                                            setAwardStarsCount(val);
                                          }}
                                          className={`px-2.5 py-1 rounded-lg font-display font-black text-xs cursor-pointer transition-colors ${
                                            awardStarsCount === val
                                              ? 'bg-amber-400 border-2 border-amber-600 text-slate-950'
                                              : 'bg-white border border-amber-200 text-slate-700 hover:bg-amber-100'
                                          }`}
                                        >
                                          +{val} ⭐
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    {[
                                      'Сайн хичээлээ!',
                                      'Идэвхтэй оролцлоо!',
                                      'Хүрдээ сайн цээжиллээ!',
                                    ].map((preset) => (
                                      <button
                                        key={preset}
                                        type="button"
                                        onClick={() => {
                                          sound.playPop();
                                          setAwardNote(preset);
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                      >
                                        💬 {preset}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={awardNote}
                                      onChange={(e) =>
                                        setAwardNote(e.target.value)
                                      }
                                      placeholder="Урамшууллын үг бичих (заавал биш)..."
                                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                                    />
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAwardingStudentId(null);
                                          setAwardFeedback(null);
                                        }}
                                        className="px-3 min-h-[38px] rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                                      >
                                        Хаах
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={awardSaving}
                                        className="px-4 min-h-[38px] rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 hover:bg-amber-300 text-xs font-display font-extrabold cursor-pointer whitespace-nowrap"
                                      >
                                        {awardSaving
                                          ? 'Өгч байна...'
                                          : `+${awardStarsCount} ⭐ Өгөх`}
                                      </button>
                                    </div>
                                  </div>

                                  <div className="pt-2.5 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                                      🔧 Дасгалын од засах (одоо:{' '}
                                      {student.earnedStars ?? student.totalStarsEarned} ⭐ ·{' '}
                                      {student.totalCorrectAnswers} зөв)
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={0}
                                        max={50000}
                                        value={adjustEarnedInput}
                                        onChange={(e) =>
                                          setAdjustEarnedInput(e.target.value)
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            void handleSetStudentEarnedStars(student);
                                          }
                                        }}
                                        aria-label="Дасгалын од шинэ тоо"
                                        className="w-20 min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-extrabold text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={adjustSaving}
                                        onClick={() =>
                                          void handleSetStudentEarnedStars(student)
                                        }
                                        className="px-3 min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                                      >
                                        {adjustSaving ? 'Хадгалж...' : 'Тохируулах'}
                                      </button>
                                    </div>
                                  </div>

                                  {awardFeedback && (
                                    <p
                                      className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
                                        awardFeedback.type === 'success'
                                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                                      }`}
                                    >
                                      {awardFeedback.text}
                                    </p>
                                  )}
                                </form>
                              )}

                              {/* Expandable Student Mistake Log + Activity History */}
                              {isExpanded && (
                                <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-3">
                                  {/* Recent Wrong Answers Log */}
                                  <div className="space-y-1.5">
                                    <div className="text-xs font-extrabold text-rose-900 inline-flex items-center gap-1">
                                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                      <span>Сүүлийн алдсан бодлогууд</span>
                                    </div>
                                    {!student.recentMistakes ||
                                    student.recentMistakes.length === 0 ? (
                                      <p className="text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                                        Алдсан бодлогын дэлгэрэнгүй түүх алга байна.
                                      </p>
                                    ) : (
                                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                                        {student.recentMistakes.map((m) => (
                                          <div
                                            key={m.id}
                                            className="flex flex-wrap items-center justify-between gap-2 text-xs bg-rose-50/70 rounded-xl px-3 py-2 border border-rose-100"
                                          >
                                            <div className="font-semibold text-slate-800 tabular-nums">
                                              <strong className="text-rose-800 font-black">
                                                {m.fact.replace('x', '×')}
                                              </strong>{' '}
                                              → «<span className="text-rose-700 font-bold">{m.given}</span>» гэж хариулсан{' '}
                                              <span className="text-emerald-700 font-bold">
                                                (зөв: {m.expected})
                                              </span>
                                            </div>
                                            <span className="text-[11px] text-slate-600 shrink-0 tabular-nums">
                                              {m.taskLabel ||
                                                (m.taskKey
                                                  ? getTaskLabel(m.taskKey)
                                                  : m.mode === 'quiz'
                                                  ? '⚡ Хурдны тэмцээн'
                                                  : 'Дасгал')}{' '}
                                              · {formatTimeMn(m.timestamp)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* Recent Activity Feed */}
                                  <div className="space-y-1.5">
                                    <div className="text-xs font-extrabold text-slate-800 inline-flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5 text-sky-600" />
                                      <span>Хийсэн дасгал ба үйлдлүүд</span>
                                    </div>
                                    {student.recentActivities.length === 0 ? (
                                      <p className="text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                                        Үйлдэл бүртгэгдээгүй байна.
                                      </p>
                                    ) : (
                                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                                        {student.recentActivities.map((act) => (
                                          <div
                                            key={act.id}
                                            className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100"
                                          >
                                            <span>{act.text}</span>
                                            <span className="text-slate-400 shrink-0 tabular-nums">
                                              {formatTimeMn(act.timestamp)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'manage' && (
              <div className="space-y-5">
            {/* Shareable Class Link Card */}
            <section className="bg-sky-50 border border-sky-200 rounded-2xl p-4 sm:p-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-900">
                    🔗 Ангийн хүүхдүүд ба эцэг эхэд илгээх линк
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Линк болон кодыг нь явуулснаар сурагч, эцэг эхчүүд кодоороо ороод өөрсдийн нэвтрэх нэр, утасны дугаар, нууц үгээ тохируулж болно. Эсвэл та доороос шууд үүсгэж өгч болно.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <code className="hidden sm:block max-w-[240px] truncate bg-white border border-sky-200 rounded-xl px-3 py-2 text-xs text-slate-700">
                    {shareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-display font-bold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      copiedLink
                        ? 'bg-emerald-500 text-white'
                        : 'bg-sky-500 text-white hover:bg-sky-600'
                    }`}
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Хуулагдлаа!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Линк хуулах</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* Bulk Add Class Roster Toggle & Form */}
            <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-900">
                    📝 Ангийн сурагчдын нэрс оруулах
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Сурагчдын нэрсийг урьдчилан оруулснаар хүүхдүүд линкээр ороод нэрээ шууд сонгодог болно.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setShowAddRoster((prev) => !prev);
                    setRosterFeedback(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 text-slate-900 hover:bg-amber-300 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{showAddRoster ? 'Хураах' : 'Нэрс оруулах'}</span>
                </button>
              </div>

              {(showAddRoster || students.length === 0) && (
                <form onSubmit={handleAddRoster} className="mt-4 space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="bulk-roster-textarea"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Сурагчдын нэрийг хуулж тавих (өмнөх кодыг нь хадгалах бол «Анужин 4821» гэх мэтээр хамт бичсэн ч болно):
                      </label>
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-slate-700 hover:bg-amber-100 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Файл (.txt / .csv)</span>
                        <input
                          type="file"
                          accept=".txt,.csv"
                          onChange={handleRosterFileUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    <textarea
                      id="bulk-roster-textarea"
                      rows={5}
                      value={rosterText}
                      onChange={(e) => setRosterText(e.target.value)}
                      placeholder={
                        '1. Анужин\n2. Бат-Эрдэнэ 4821 (хуучин кодтой нь оруулах бол)\n3. Тэмүүлэн\n4. Мишээл'
                      }
                      className="w-full p-3.5 rounded-xl border-2 border-amber-200 bg-white text-sm font-medium text-slate-900 focus:border-sky-400 focus:outline-none"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                      <span>Жишээ нь Excel эсвэл Word-оос шууд хуулаад тавьж болно.</span>
                      <span className="font-semibold text-slate-700 tabular-nums">
                        Оруулахад бэлэн: {parsedPreviewNames.length} сурагч
                      </span>
                    </div>
                  </div>

                  {rosterFeedback && (
                    <p
                      className={`text-xs font-semibold px-3 py-2 rounded-xl border ${
                        rosterFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {rosterFeedback.text}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="submit"
                      disabled={rosterSaving || parsedPreviewNames.length === 0}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 font-display font-extrabold text-sm disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {rosterSaving
                          ? 'Хадгалж байна...'
                          : `Бүх нэрсийг хадгалах (${parsedPreviewNames.length})`}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Backup & Restore Class Data */}
            <section className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                    💾 Ангийн нэрс ба кодын нөөц (.json)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {storageMode === 'file'
                      ? 'Одоогоор сервер түр санах ойд ажиллаж байгаа тул шинэчлэлтийн өмнө нөөц файлаа татаж хадгалаад дараа нь 1 товчоор сэргээгээрэй.'
                      : 'Сурагчдын нэрс, 4 оронтой нууц код, од болон ахицыг нөөц файл болгон татаж эсвэл буцаан сэргээх боломжтой.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {students.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadBackup}
                      disabled={backupBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 font-display font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-60"
                    >
                      <Download className="w-4 h-4 text-sky-600" />
                      <span>Нөөц татах</span>
                    </button>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 font-display font-bold text-xs sm:text-sm cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>{backupBusy ? 'Уншиж байна...' : 'Нөөцөөс сэргээх'}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleRestoreBackupFile}
                      disabled={backupBusy}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              {backupFeedback && (
                <p
                  className={`mt-3 text-xs font-semibold px-3 py-2 rounded-xl border ${
                    backupFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {backupFeedback.text}
                </p>
              )}
            </section>

            {/* Bulk Assign Parent Phone Numbers & Passwords */}
            {students.length > 0 && (
              <section className="bg-rose-50/75 border border-rose-200 rounded-2xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-slate-900">
                      📱 Эцэг эхийн дугаараар нэвтрэх эрх олгох
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Эцэг эхчүүдийн утасны дугаарыг бөөнөөр оруулж, анхны нууц үгийг нь 1 товчоор тохируулна уу.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={toggleBulkParentPhones}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-500 text-white hover:bg-rose-600 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Phone className="w-4 h-4" />
                    <span>
                      {showBulkParentPhones ? 'Хураах' : 'Утасны дугаар оруулах'}
                    </span>
                  </button>
                </div>

                {showBulkParentPhones && (
                  <form
                    onSubmit={handleSaveBulkParentPhones}
                    className="mt-4 space-y-3.5 animate-pop"
                  >
                    {/* Password Mode Options */}
                    <div className="bg-white border border-rose-200 rounded-2xl p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-800">
                          🔑 Эцэг эхчүүдэд ямар анхны нууц үг өгөх вэ?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setShowBulkPasteBox((prev) => !prev);
                          }}
                          className="px-3 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 hover:bg-sky-100 text-xs font-bold cursor-pointer"
                        >
                          📋 {showBulkPasteBox ? 'Хуулж тавихыг хаах' : 'Нэр-Утас жагсаалтаас хуулах'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setBulkPwMode('phone');
                          }}
                          className={`p-2.5 rounded-xl border-2 text-left text-xs cursor-pointer transition-colors ${
                            bulkPwMode === 'phone'
                              ? 'bg-rose-50 border-rose-400 text-rose-950 font-extrabold'
                              : 'bg-slate-50 border-slate-200 text-slate-700 font-semibold hover:bg-white'
                          }`}
                        >
                          📱 Утасны дугаар = Нууц үг
                          <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                            Нэвтрэх нэр, нууц үг хоёулаа утас байна
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setBulkPwMode('shared');
                          }}
                          className={`p-2.5 rounded-xl border-2 text-left text-xs cursor-pointer transition-colors ${
                            bulkPwMode === 'shared'
                              ? 'bg-rose-50 border-rose-400 text-rose-950 font-extrabold'
                              : 'bg-slate-50 border-slate-200 text-slate-700 font-semibold hover:bg-white'
                          }`}
                        >
                          🔑 Нийтлэг анхны нууц үг
                          <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                            Бүгдэд нь ижил анхны нууц үг өгөх
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            sound.playPop();
                            setBulkPwMode('manual');
                          }}
                          className={`p-2.5 rounded-xl border-2 text-left text-xs cursor-pointer transition-colors ${
                            bulkPwMode === 'manual'
                              ? 'bg-rose-50 border-rose-400 text-rose-950 font-extrabold'
                              : 'bg-slate-50 border-slate-200 text-slate-700 font-semibold hover:bg-white'
                          }`}
                        >
                          ✏️ Мөр бүрт тусад нь бичих
                          <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                            Сурагч тус бүрт өөр нууц үг өгөх
                          </span>
                        </button>
                      </div>

                      {bulkPwMode === 'shared' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <label
                            htmlFor="bulk-shared-pw"
                            className="text-xs font-bold text-slate-700"
                          >
                            Бүх эцэг эхийн анхны нууц үг:
                          </label>
                          <input
                            id="bulk-shared-pw"
                            type="text"
                            maxLength={64}
                            value={bulkSharedPw}
                            onChange={(e) => setBulkSharedPw(e.target.value)}
                            placeholder="Жишээ нь: 1234"
                            className="w-40 min-h-[36px] px-3 rounded-lg border border-rose-300 bg-white text-xs font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>

                    {/* Optional Paste Helper */}
                    {showBulkPasteBox && (
                      <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3 space-y-2 animate-pop">
                        <label
                          htmlFor="bulk-phone-paste"
                          className="block text-xs font-bold text-sky-950"
                        >
                          Excel / Word-оос «Нэр Утас» жагсаалтыг хуулж тавина уу:
                        </label>
                        <textarea
                          id="bulk-phone-paste"
                          rows={4}
                          value={bulkPasteText}
                          onChange={(e) => setBulkPasteText(e.target.value)}
                          placeholder={'1. Г.Батдорж 99112233\n2. Ц.Булгантуул 88112233'}
                          className="w-full p-2.5 rounded-xl border border-sky-200 bg-white text-xs font-medium text-slate-900 focus:border-sky-400 focus:outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleApplyBulkPaste}
                            className="px-4 py-1.5 rounded-lg bg-sky-500 text-white hover:bg-sky-600 text-xs font-extrabold cursor-pointer"
                          >
                            Хүснэгтэд бөглөх
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Student-by-Student Parent Phone Table */}
                    <div className="bg-white border border-rose-200 rounded-2xl overflow-hidden max-h-[340px] overflow-y-auto divide-y divide-slate-100">
                      {students.map((s, idx) => (
                        <div
                          key={s.id}
                          className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 px-3 py-2"
                        >
                          <div className="sm:col-span-5 flex items-center gap-2 min-w-0">
                            <span className="text-xs font-bold text-slate-400 tabular-nums w-5 shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                              {s.name}
                            </span>
                            {s.hasParentPassword && (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5 shrink-0">
                                Идэвхтэй
                              </span>
                            )}
                          </div>

                          <div className="sm:col-span-4">
                            <input
                              type="text"
                              inputMode="tel"
                              maxLength={40}
                              value={bulkPhoneMap[s.id] ?? ''}
                              onChange={(e) =>
                                setBulkPhoneMap((prev) => ({
                                  ...prev,
                                  [s.id]: e.target.value,
                                }))
                              }
                              placeholder="Эцэг эхийн утас (ж.нь: 99112233)"
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-bold text-slate-900 focus:border-rose-400 focus:outline-none tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              maxLength={64}
                              value={bulkPwMap[s.id] ?? ''}
                              onChange={(e) =>
                                setBulkPwMap((prev) => ({
                                  ...prev,
                                  [s.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                bulkPwMode === 'phone'
                                  ? 'Утас нь нууц үг'
                                  : bulkPwMode === 'shared'
                                  ? `Нууц үг: ${bulkSharedPw || '1234'}`
                                  : 'Нууц үг (4+)'
                              }
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-900 focus:border-rose-400 focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {bulkPhoneFeedback && (
                      <p
                        className={`text-xs font-semibold px-3 py-2 rounded-xl border ${
                          bulkPhoneFeedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {bulkPhoneFeedback.text}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-500">
                        Эцэг эхчүүд «Эцэг эхийн булан» руу утасны дугаар + нууц үгээрээ орно.
                      </span>
                      <button
                        type="submit"
                        disabled={bulkPhoneSaving}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-rose-500 border-b-[3px] border-rose-700 text-white hover:bg-rose-600 font-display font-extrabold text-sm disabled:opacity-60 cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                        <span>
                          {bulkPhoneSaving
                            ? 'Хадгалж байна...'
                            : 'Бүх эцэг эхийн дугаарыг хадгалах'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            {/* Search & Copy Codes Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Сурагчийн нэрээр хайх..."
                  className="w-full min-h-[42px] pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {students.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setShowPrintCards(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 hover:bg-sky-100 font-semibold text-sm cursor-pointer transition-colors"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Карт хэвлэх</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        sound.playPop();
                        const lines = students.map(
                          (s, idx) =>
                            `${idx + 1}. ${s.name} — Сурагчийн код: ${s.studentCode}${
                              s.studentLogin ? ` (Нэр/утас: ${s.studentLogin})` : ''
                            } | Эцэг эх: ${
                              s.parentLogin ? `Утас ${s.parentLogin}` : `Код ${s.parentCode}`
                            }`
                        );
                        const text = `🌟 2а ангийн Хүрдний ертөнц (${shareUrl})\n\n${lines.join('\n')}`;
                        try {
                          await navigator.clipboard.writeText(text);
                          setCopiedAllCodes(true);
                          window.setTimeout(() => setCopiedAllCodes(false), 2400);
                        } catch {
                          // Ignore
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl font-semibold text-sm cursor-pointer transition-colors ${
                        copiedAllCodes
                          ? 'bg-emerald-500 text-white'
                          : 'bg-amber-100 text-amber-950 hover:bg-amber-200'
                      }`}
                    >
                      {copiedAllCodes ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Бүх код хуулагдлаа!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>Бүх кодыг хуулах</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Students List */}
            {(!hasLoadedStudents || (loadingStudents && students.length === 0)) && !fetchError ? (
              <div className="text-center py-10 text-slate-500 text-sm">
                Сурагчдын мэдээллийг уншиж байна...
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="text-center py-10 bg-slate-50 border border-slate-200 rounded-2xl px-4">
                <p className="font-display font-bold text-slate-700 text-base mb-1">
                  {students.length === 0
                    ? 'Одоогоор сурагч нэмэгдээгүй байна'
                    : 'Хайлтад тохирох сурагч олдсонгүй'}
                </p>
                <p className="text-sm text-slate-500">
                  Дээрх хэсэгт ангийн хүүхдүүдийн нэрсийг оруулах эсвэл нөөц файлаас сэргээнэ үү.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredStudents.map((student) => {
                  const isExpanded = expandedStudentId === student.id;
                  const hasStarted =
                    student.totalCorrectAnswers > 0 ||
                    student.completedTables.length > 0 ||
                    student.gamesPlayed > 0;

                  return (
                    <article
                      key={student.id}
                      className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h4 className="font-display text-lg font-black text-slate-900">
                              {student.name}
                            </h4>
                            <span
                              className={`text-xs font-semibold ${
                                hasStarted ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {hasStarted ? 'Идэвхтэй' : 'Эхлээгүй'}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-xs text-slate-500">
                              {formatTimeMn(student.updatedAt)}
                            </span>
                          </div>
                          <p className="text-sm text-slate-600 mt-0.5">
                            Сүүлд: {student.lastActivity}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-sm tabular-nums">
                          <span className="text-slate-700">
                            Зөв: <strong className="text-emerald-700">{student.totalCorrectAnswers}</strong>
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-700">
                            Дээд оноо: <strong className="text-sky-700">{student.quizHighScore}</strong>
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-700">
                            Од:{' '}
                            <strong className="text-amber-600">
                              {student.totalStarsEarned} ⭐
                            </strong>
                          </span>
                        </div>
                      </div>

                      {/* Star Breakdown Summary */}
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600">
                        <span className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2 py-0.5 tabular-nums">
                          ✏️ Дасгал: {student.earnedStars ?? student.totalStarsEarned} ⭐
                        </span>
                        <span className="bg-sky-50 border border-sky-200 text-sky-900 rounded-lg px-2 py-0.5 tabular-nums">
                          👩‍🏫 Багшаас: +{student.teacherStars ?? 0} ⭐
                        </span>
                        <span className="bg-rose-50 border border-rose-200 text-rose-900 rounded-lg px-2 py-0.5 tabular-nums">
                          👨‍👩‍👧 Эцэг эхээс: +{student.parentStars ?? 0} ⭐
                        </span>
                      </div>

                      {/* Separate Student & Parent Access Codes + Login Identifiers */}
                      <div className="mt-3 pt-3 border-t border-slate-200/70 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center gap-1.5 bg-sky-50 border border-sky-200 rounded-xl px-3 py-1.5 text-xs">
                              <span className="text-sky-800 font-semibold">
                                🎒 Сурагчийн код:
                              </span>
                              <strong className="font-display text-sm font-black text-sky-950 tabular-nums tracking-wider">
                                {student.studentCode}
                              </strong>
                              {student.studentLogin && (
                                <span className="text-sky-700 font-medium">
                                  ({student.studentLogin})
                                </span>
                              )}
                            </div>

                            <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5 text-xs">
                              <span className="text-rose-800 font-semibold">
                                👨‍👩‍👧 Эцэг эхийн код:
                              </span>
                              <strong className="font-display text-sm font-black text-rose-950 tabular-nums tracking-wider">
                                {student.parentCode}
                              </strong>
                              {student.parentLogin && (
                                <span className="text-rose-700 font-medium">
                                  ({student.parentLogin})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                if (awardingStudentId === student.id) {
                                  setAwardingStudentId(null);
                                  setAwardFeedback(null);
                                } else {
                                  setAwardingStudentId(student.id);
                                  setAwardStarsCount(2);
                                  setAwardNote('');
                                  setAdjustEarnedInput(
                                    String(
                                      student.earnedStars ??
                                        student.totalStarsEarned
                                    )
                                  );
                                  setAwardFeedback(null);
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                                awardingStudentId === student.id
                                  ? 'bg-amber-400 text-slate-900'
                                  : 'bg-amber-100 border border-amber-300 text-amber-950 hover:bg-amber-200'
                              }`}
                            >
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                              <span>Од өгөх</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                if (editingCredId === student.id) {
                                  setEditingCredId(null);
                                  setCredFeedback(null);
                                } else {
                                  setEditingCredId(student.id);
                                  setEditStudentCode(student.studentCode || '');
                                  setEditStudentLogin(student.studentLogin || '');
                                  setEditStudentPw('');
                                  setEditParentLogin(student.parentLogin || '');
                                  setEditParentPw('');
                                  setCredFeedback(null);
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                editingCredId === student.id
                                  ? 'bg-sky-500 text-white'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-amber-50'
                              }`}
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Нууц код / Эцэг эх</span>
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                sound.playPop();
                                const msg = `🌟 2а ангийн Хүрдний ертөнц\nСурагч: ${student.name}\n🔗 Линк: ${shareUrl}\n🎒 Сурагчийн код: ${student.studentCode}${
                                  student.studentLogin
                                    ? ` (Нэвтрэх нэр/утас: ${student.studentLogin})`
                                    : ''
                                }\n👨‍👩‍👧 Эцэг эхийн код: ${student.parentCode}${
                                  student.parentLogin
                                    ? ` (Утас/нэр: ${student.parentLogin})`
                                    : ''
                                }`;
                                try {
                                  await navigator.clipboard.writeText(msg);
                                  setCopiedParentId(student.id);
                                  window.setTimeout(() => setCopiedParentId(null), 2200);
                                } catch {
                                  // Ignore
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                copiedParentId === student.id
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-sky-50'
                              }`}
                              title="Сурагч ба эцэг эхийн кодыг хуулах"
                            >
                              {copiedParentId === student.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Хууллаа!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Код хуулах</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                if (!teacherToken) return;
                                sound.playPop();
                                try {
                                  const res = await fetch(
                                    `/api/teacher/students/${encodeURIComponent(
                                      student.id
                                    )}/regenerate-codes`,
                                    {
                                      method: 'POST',
                                      headers: {
                                        Authorization: `Bearer ${teacherToken}`,
                                      },
                                    }
                                  );
                                  if (res.ok) {
                                    const data = (await res.json()) as {
                                      student?: StudentSummary;
                                    };
                                    if (data.student) {
                                      setStudents((prev) =>
                                        prev.map((item) =>
                                          item.id === student.id ? data.student! : item
                                        )
                                      );
                                    }
                                  }
                                } catch {
                                  // Ignore
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                              title="Шинэ код үүсгэх"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Код солих</span>
                            </button>
                          </div>
                        </div>

                        {/* Inline Teacher Credential Assignment Drawer */}
                        {editingCredId === student.id && (
                          <form
                            onSubmit={(e) => handleSaveStudentCreds(e, student.id)}
                            className="bg-white border-2 border-sky-200 rounded-2xl p-3.5 space-y-3 animate-pop"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-2">
                                <div className="text-xs font-extrabold text-sky-900">
                                  🎒 Сурагчийн нууц код (Нэвтрэх нэргүй шууд орно)
                                </div>
                                <div className="flex items-center gap-2">
                                  <label
                                    htmlFor={`edit-code-${student.id}`}
                                    className="text-[11px] font-bold text-slate-600 whitespace-nowrap"
                                  >
                                    Нууц код:
                                  </label>
                                  <input
                                    id={`edit-code-${student.id}`}
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={8}
                                    value={editStudentCode}
                                    onChange={(e) => setEditStudentCode(e.target.value)}
                                    placeholder="4–8 оронтой тоо"
                                    className="flex-1 min-h-[38px] px-3 rounded-xl border border-sky-300 bg-sky-50/40 font-display text-sm font-black tracking-wider text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none"
                                  />
                                </div>
                                <p className="text-[11px] text-slate-500 leading-relaxed">
                                  Сурагч нэвтрэх нэр бичихгүйгээр зөвхөн энэ 4–8 оронтой нууц кодоо оруулаад шууд нэвтэрнэ.
                                </p>
                              </div>

                              <div className="space-y-1.5">
                                <div className="text-xs font-extrabold text-rose-900">
                                  👨‍👩‍👧 Эцэг эхийн нэвтрэх эрх{' '}
                                  {student.hasParentPassword && (
                                    <span className="text-emerald-700 font-semibold">
                                      (Нууц үгтэй)
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  maxLength={40}
                                  value={editParentLogin}
                                  onChange={(e) => setEditParentLogin(e.target.value)}
                                  placeholder="Утасны дугаар эсвэл нэвтрэх нэр (ж.нь: 99112233)"
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                                />
                                <input
                                  type="password"
                                  maxLength={64}
                                  value={editParentPw}
                                  onChange={(e) => setEditParentPw(e.target.value)}
                                  placeholder={
                                    student.hasParentPassword
                                      ? 'Шинэ нууц үг (солих бол бичнэ үү)'
                                      : 'Нууц үг тохируулах (4+)'
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                                />
                                <div className="flex flex-wrap gap-1.5">
                                  {editParentLogin.trim().length >= 4 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        sound.playPop();
                                        setEditParentPw(editParentLogin.trim());
                                      }}
                                      className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800 hover:bg-rose-100 cursor-pointer"
                                    >
                                      Утастай ижил
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      setEditParentPw('1234');
                                    }}
                                    className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  >
                                    1234
                                  </button>
                                </div>
                              </div>
                            </div>

                            {credFeedback && (
                              <p
                                className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
                                  credFeedback.type === 'success'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {credFeedback.text}
                              </p>
                            )}

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCredId(null);
                                  setCredFeedback(null);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer"
                              >
                                Хаах
                              </button>
                              <button
                                type="submit"
                                disabled={credSaving}
                                className="px-4 py-1.5 rounded-lg bg-sky-500 text-white hover:bg-sky-600 text-xs font-extrabold cursor-pointer"
                              >
                                {credSaving ? 'Хадгалж...' : 'Хадгалах'}
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Inline Teacher Star Award Drawer */}
                        {awardingStudentId === student.id && (
                          <form
                            onSubmit={(e) => handleAwardStars(e, student.id)}
                            className="bg-gradient-to-br from-amber-50 to-yellow-50 border-2 border-amber-300 rounded-2xl p-3.5 space-y-2.5 animate-pop"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs sm:text-sm font-extrabold text-amber-950">
                                🌟 {student.name} сурагчид урамшууллын од өгөх
                              </span>
                              <div className="flex items-center gap-1.5">
                                {[1, 2, 3, 5, 10].map((val) => (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      setAwardStarsCount(val);
                                    }}
                                    className={`px-2.5 py-1 rounded-lg font-display font-black text-xs cursor-pointer transition-colors ${
                                      awardStarsCount === val
                                        ? 'bg-amber-400 border-2 border-amber-600 text-slate-950'
                                        : 'bg-white border border-amber-200 text-slate-700 hover:bg-amber-100'
                                    }`}
                                  >
                                    +{val} ⭐
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {[
                                'Сайн хичээлээ!',
                                'Идэвхтэй оролцлоо!',
                                'Хүрдээ сайн цээжиллээ!',
                              ].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    sound.playPop();
                                    setAwardNote(preset);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                >
                                  💬 {preset}
                                </button>
                              ))}
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                maxLength={80}
                                value={awardNote}
                                onChange={(e) => setAwardNote(e.target.value)}
                                placeholder="Урамшууллын үг бичих (заавал биш)..."
                                className="flex-1 min-h-[38px] px-3 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAwardingStudentId(null);
                                    setAwardFeedback(null);
                                  }}
                                  className="px-3 min-h-[38px] rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                                >
                                  Хаах
                                </button>
                                <button
                                  type="submit"
                                  disabled={awardSaving}
                                  className="px-4 min-h-[38px] rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 hover:bg-amber-300 text-xs font-display font-extrabold cursor-pointer whitespace-nowrap"
                                >
                                  {awardSaving
                                    ? 'Өгч байна...'
                                    : `+${awardStarsCount} ⭐ Өгөх`}
                                </button>
                              </div>
                            </div>

                            <div className="pt-2.5 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                                🔧 Дасгалын од засах (одоо:{' '}
                                {student.earnedStars ?? student.totalStarsEarned} ⭐ ·{' '}
                                {student.totalCorrectAnswers} зөв)
                              </span>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={50000}
                                  value={adjustEarnedInput}
                                  onChange={(e) =>
                                    setAdjustEarnedInput(e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      void handleSetStudentEarnedStars(student);
                                    }
                                  }}
                                  aria-label="Дасгалын од шинэ тоо"
                                  className="w-20 min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-extrabold text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={adjustSaving}
                                  onClick={() =>
                                    void handleSetStudentEarnedStars(student)
                                  }
                                  className="px-3 min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                                >
                                  {adjustSaving ? 'Хадгалж...' : 'Тохируулах'}
                                </button>
                              </div>
                            </div>

                            {awardFeedback && (
                              <p
                                className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
                                  awardFeedback.type === 'success'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {awardFeedback.text}
                              </p>
                            )}
                          </form>
                        )}
                      </div>

                      {/* 1-10 Table Mastery Mini Row */}
                      <div className="mt-3 pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-500 mr-1">
                            Хүрдүүд:
                          </span>
                          {ALL_TABLES.map((num) => {
                            const done = student.completedTables.includes(num);
                            const count = student.tableCorrectCounts[String(num)] || 0;
                            return (
                              <span
                                key={num}
                                title={
                                  done
                                    ? `${num}-ийн хүрд: Цээжилсэн`
                                    : `${num}-ийн хүрд: ${count} зөв`
                                }
                                className={`w-7 h-7 rounded-lg text-xs font-display font-extrabold tabular-nums flex items-center justify-center ${
                                  done
                                    ? 'bg-emerald-500 text-white'
                                    : count > 0
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'bg-white text-slate-400 border border-slate-200'
                                }`}
                              >
                                {num}
                              </span>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStudentId(isExpanded ? null : student.id)
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                          >
                            <span>Түүх</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {confirmDeleteId === student.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteStudent(student.id)}
                                className="px-2 py-1 rounded-lg bg-rose-500 text-white text-xs font-bold cursor-pointer"
                              >
                                Устгах
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                              >
                                Болих
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(student.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Сурагчийг устгах"
                              aria-label={`${student.name} устгах`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expandable Recent Activity Feed */}
                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-slate-200/70 space-y-1.5">
                          {student.recentActivities.length === 0 ? (
                            <p className="text-xs text-slate-500">Үйлдэл бүртгэгдээгүй байна.</p>
                          ) : (
                            student.recentActivities.map((act) => (
                              <div
                                key={act.id}
                                className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-white rounded-xl px-3 py-2 border border-slate-100"
                              >
                                <span>{act.text}</span>
                                <span className="text-slate-400 shrink-0 tabular-nums">
                                  {formatTimeMn(act.timestamp)}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Printable A4 Student & Parent Login Cards Modal */}
      {showPrintCards && (
        <div
          className="print-modal-root fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Нэвтрэх карт хэвлэх"
        >
          <div className="print-modal-panel bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 space-y-4">
            <div className="no-print space-y-3 pb-3 border-b border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-xl font-black text-slate-900">
                    🖨️ Сурагч ба эцэг эхийн нэвтрэх карт ({students.length} хүүхэд)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Хэвлээд хайчлан сурагч бүрт өгөхөд бэлэн A4 загвар
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      handleDownloadPrintableCardsHtml();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 font-display font-extrabold text-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Файл татах (A4)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      window.print();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 text-white hover:bg-sky-600 font-display font-extrabold text-sm cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Шууд хэвлэх</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrintCards(false)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-sm cursor-pointer"
                  >
                    Хаах
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <label
                  htmlFor="print-share-url-input"
                  className="text-xs font-bold text-slate-700 whitespace-nowrap"
                >
                  Карт дээрх веб хаяг:
                </label>
                <input
                  id="print-share-url-input"
                  type="text"
                  value={printShareUrl}
                  onChange={(e) => setPrintShareUrl(e.target.value)}
                  placeholder="https://twoahurdmun.onrender.com"
                  className="flex-1 min-w-[200px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
                />
                {isEmbeddedFrame() && (
                  <span className="text-[11px] text-amber-700 font-semibold">
                    Хэрэв «Шууд хэвлэх» цонх нээгдэхгүй бол ногоон «Файл татах (A4)» товчоор татаад хоёр дарж хэвлэнэ үү.
                  </span>
                )}
              </div>
            </div>

            <div
              id="printable-login-cards"
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              {students.map((s) => (
                <div
                  key={s.id}
                  className="border-2 border-dashed border-slate-300 rounded-2xl p-4 bg-white break-inside-avoid space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="font-display font-black text-base text-slate-900">
                      🌟 2а анги — {s.name}
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[160px]">
                      Хүрдний ертөнц
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5">
                      <div className="font-bold text-sky-800">🎒 Сурагч (Нууц код)</div>
                      <div className="font-display text-base font-black text-slate-900 tabular-nums mt-0.5">
                        Код: {s.studentCode}
                      </div>
                      {s.studentLogin ? (
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          Нэр: {s.studentLogin}
                        </div>
                      ) : (
                        <div className="text-[10px] text-sky-700 mt-0.5">
                          Нэвтрэх нэргүй шууд кодоор орно
                        </div>
                      )}
                    </div>
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                      <div className="font-bold text-rose-800">👨‍👩‍👧 Эцэг эх</div>
                      <div className="font-display text-base font-black text-slate-900 tabular-nums mt-0.5">
                        Код: {s.parentCode}
                      </div>
                      {s.parentLogin && (
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          Утас: {s.parentLogin}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    Хаяг: {printShareUrl.trim() || shareUrl}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Printable A4 Class Grade & Progress Report Modal */}
      {showPrintReport && (
        <div
          className="print-modal-root fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Ангийн дүнгийн тайлан хэвлэх"
        >
          <div className="print-modal-panel bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-display text-xl font-black text-slate-900">
                  🖨️ 2а ангийн Хүрдний ахицын тайлан ({evaluatedStudents.length} сурагч)
                </h3>
                <p className="text-xs text-slate-500">
                  Цаасан дээр хэвлэх эсвэл PDF хэлбэрээр хадгалах цэвэр загвар
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    window.print();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 text-white hover:bg-sky-600 font-display font-extrabold text-sm cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Хэвлэх / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintReport(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-sm cursor-pointer"
                >
                  Хаах
                </button>
              </div>
            </div>

            <div className="print-target space-y-4 text-slate-900">
              <div className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-800 pb-3">
                <div>
                  <h4 className="font-display text-xl font-black">
                    2а анги — Хүрдний ертөнц ахицын тайлан
                  </h4>
                  <p className="text-xs text-slate-600">
                    Идэвхтэй сурагч: {activeStudentsCount}/{students.length} · Дундаж хүрд: {avgCompletedTables}/10 · 8+ хүрд цээжилсэн: {fullMastersCount} · Нийт од: {totalClassStars} ⭐
                  </p>
                </div>
                <div className="text-xs font-bold text-slate-700 tabular-nums">
                  Огноо:{' '}
                  {new Intl.DateTimeFormat('mn-MN', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                  }).format(new Date())}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-slate-300 font-display font-extrabold">
                      <th className="py-2 px-2">№</th>
                      <th className="py-2 px-2">Сурагч</th>
                      <th className="py-2 px-2">Түвшин</th>
                      <th className="py-2 px-2 text-center">Хүрд</th>
                      <th className="py-2 px-2 text-center">Зөв бодлого</th>
                      <th className="py-2 px-2 text-center">Дээд оноо</th>
                      <th className="py-2 px-2 text-center">Нийт од</th>
                      <th className="py-2 px-2">Алдсан бодлогууд</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evaluatedStudents.map((s, idx) => {
                      const status = getEvaluationStatus(s).label;
                      const topErrs = Object.entries(getStudentMistakesMap(s))
                        .filter(([, c]) => c > 0)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 4)
                        .map(([k, c]) => `${k.replace('x', '×')}(${c})`)
                        .join(', ');
                      return (
                        <tr
                          key={s.id}
                          className="border-b border-slate-200 even:bg-slate-50/70"
                        >
                          <td className="py-2 px-2 tabular-nums font-bold">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-2 font-bold">{s.name}</td>
                          <td className="py-2 px-2">{status}</td>
                          <td className="py-2 px-2 text-center tabular-nums font-bold">
                            {s.completedTables.length}/10
                          </td>
                          <td className="py-2 px-2 text-center tabular-nums">
                            {s.totalCorrectAnswers}
                          </td>
                          <td className="py-2 px-2 text-center tabular-nums">
                            {s.quizHighScore}
                          </td>
                          <td className="py-2 px-2 text-center tabular-nums font-bold">
                            {s.totalStarsEarned} ⭐
                          </td>
                          <td className="py-2 px-2 text-slate-600">
                            {topErrs || 'Алдаагүй'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
      {showCertificateModal && (
        <CertificateModal
          students={students}
          onClose={() => setShowCertificateModal(false)}
        />
      )}

      {showReportModal && (
        <TeacherReportExport
          students={students}
          onClose={() => setShowReportModal(false)}
        />
      )}
    </div>
  );
};
