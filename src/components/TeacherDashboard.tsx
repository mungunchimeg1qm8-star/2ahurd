import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import { ALL_TABLES, STAR_MISSIONS } from '../data/tables';
import { sound } from '../utils/sound';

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
  completedTables: number[];
  tableCorrectCounts: Record<string, number>;
  missionCompletions?: Record<string, number>;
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
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [loadingStudents, setLoadingStudents] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedAllCodes, setCopiedAllCodes] = useState<boolean>(false);
  const [copiedParentId, setCopiedParentId] = useState<string | null>(null);
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Per-student credential edit state
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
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
  const [activeTab, setActiveTab] = useState<'progress' | 'manage'>('progress');
  const [progressFilter, setProgressFilter] = useState<
    'all' | 'master' | 'practicing' | 'not_started'
  >('all');
  const [progressSort, setProgressSort] = useState<
    'tables' | 'score' | 'stars' | 'name' | 'recent'
  >('tables');
  const [selectedTableFilter, setSelectedTableFilter] = useState<number | null>(
    null
  );
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  const shareUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const checkStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/teacher/status');
      if (res.ok) {
        const data = (await res.json()) as { configured?: boolean };
        setIsConfigured(Boolean(data.configured));
      }
    } catch {
      setIsConfigured(true);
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
        setFetchError('Сурагчдын мэдээллийг татахад алдаа гарлаа.');
        return;
      }
      const data = (await res.json()) as { students: StudentSummary[] };
      setStudents(Array.isArray(data.students) ? data.students : []);
    } catch {
      setFetchError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setLoadingStudents(false);
    }
  }, [teacherToken, onSetTeacherToken]);

  useEffect(() => {
    if (!isOpen) return;
    if (!teacherToken) {
      checkStatus();
    } else {
      fetchStudents();
    }
  }, [isOpen, teacherToken, checkStatus, fetchStudents]);

  if (!isOpen) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const trimmed = passcodeInput.trim();
    if (trimmed.length < 4) {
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
          setIsConfigured(true);
        }
        return;
      }
      sound.playCorrect();
      setPasscodeInput('');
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
      }
      setRosterText('');
      const added = data.addedCount || 0;
      const skipped = data.skippedCount || 0;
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
        .replace(/^\s*\d+\s*[.)\-:\t]+\s*/, '')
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
            studentLogin: editStudentLogin,
            studentPassword: editStudentPw,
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
      setEditStudentPw('');
      setEditParentPw('');
      const missingPwParts: string[] = [];
      if (data.student.studentLogin && !data.student.hasStudentPassword) {
        missingPwParts.push('сурагчийн нууц үг');
      }
      if (data.student.parentLogin && !data.student.hasParentPassword) {
        missingPwParts.push('эцэг эхийн нууц үг');
      }
      setCredFeedback({
        type: 'success',
        text:
          missingPwParts.length > 0
            ? `Нэвтрэх нэр хадгалагдлаа! Нэвтрүүлдэг болгохын тулд ${missingPwParts.join(' болон ')} мөн тохируулаарай.`
            : 'Нэвтрэх нэр болон нууц үг амжилттай хадгалагдлаа!',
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
    return { num, mastered, practicing, pct };
  });

  const evaluatedStudents = students
    .filter((s) => {
      if (
        searchQuery.trim() &&
        !s.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      const status = getEvaluationStatus(s);
      if (progressFilter !== 'all' && status.key !== progressFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (selectedTableFilter !== null) {
        const aDone = a.completedTables.includes(selectedTableFilter) ? 1 : 0;
        const bDone = b.completedTables.includes(selectedTableFilter) ? 1 : 0;
        if (bDone !== aDone) return bDone - aDone;
        const aCount = a.tableCorrectCounts[String(selectedTableFilter)] || 0;
        const bCount = b.tableCorrectCounts[String(selectedTableFilter)] || 0;
        if (bCount !== aCount) return bCount - aCount;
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
      return `${idx + 1}. ${s.name} — ${status} | Хүрд: ${s.completedTables.length}/10 | Даалгавар: ${mTotal} удаа | Зөв: ${s.totalCorrectAnswers} | Дээд оноо: ${s.quizHighScore} | Од: ${s.totalStarsEarned} ⭐`;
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-dashboard-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 animate-pop">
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

              {isConfigured === null ? (
                <p className="text-sm text-slate-600 py-4">Ачаалж байна...</p>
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

              {isConfigured !== null && (
                <form onSubmit={handleAuthSubmit} className="space-y-3 text-left">
                  <div>
                    <label
                      htmlFor="teacher-passcode-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      {isConfigured ? 'Нууц код' : 'Шинэ нууц код'}
                    </label>
                    <input
                      id="teacher-passcode-input"
                      type="password"
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      placeholder="Жишээ нь: 2026"
                      className="w-full min-h-[46px] px-4 rounded-xl border-2 border-slate-200 bg-white font-display font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  {authError && (
                    <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                      {authError}
                    </p>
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
              </div>

              <div className="flex items-center gap-2 shrink-0">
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
                    onSetTeacherToken(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Гарах</span>
                </button>
              </div>
            </div>

            {fetchError && (
              <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
                {fetchError}
              </div>
            )}

            {activeTab === 'progress' && (
              <div className="space-y-5">
                {loadingStudents && students.length === 0 ? (
                  <div className="text-center py-10 text-slate-500 text-sm">
                    Сурагчдын ахицыг уншиж байна...
                  </div>
                ) : students.length === 0 ? (
                  <div className="text-center py-10 bg-slate-50 border border-slate-200 rounded-2xl px-4 space-y-3">
                    <p className="font-display font-bold text-slate-800 text-base">
                      Одоогоор сурагч нэмэгдээгүй байна
                    </p>
                    <p className="text-sm text-slate-500">
                      «Нэрс ба эрх олгох» хэсэгт орж ангийн сурагчдын нэрийг оруулна уу.
                    </p>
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
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Filter, Sort & Copy Evaluation Report Bar */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                        {[
                          { id: 'all' as const, label: `Бүгд (${students.length})` },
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
                                | 'name'
                                | 'recent'
                            )
                          }
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 focus:border-sky-400 focus:outline-none cursor-pointer"
                        >
                          <option value="tables">Цээжилсэн хүрдээр</option>
                          <option value="score">Тэмцээний оноогоор</option>
                          <option value="stars">Нийт одоор</option>
                          <option value="recent">Сүүлийн идэвхээр</option>
                          <option value="name">Нэрээр (А–Я)</option>
                        </select>

                        <button
                          type="button"
                          onClick={handleCopyEvaluationReport}
                          className={`inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
                      </div>
                    </div>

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
                                    <h4 className="font-display text-base sm:text-lg font-black text-slate-900">
                                      {student.name}
                                    </h4>
                                    <span
                                      className={`text-xs font-bold ${evalInfo.toneClass}`}
                                    >
                                      {evalInfo.label}
                                    </span>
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
                                    <span>Түүх</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* Completed Star Missions Compact Row */}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="text-slate-500 font-semibold mr-1">
                                  Даалгавар:
                                </span>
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
                                          : 'bg-slate-50 text-slate-400 border border-slate-200'
                                      }`}
                                    >
                                      <span aria-hidden="true">{m.emoji}</span>
                                      <span>{m.title.split(' ')[0]}</span>
                                      {count > 0 && <span>×{count}</span>}
                                    </span>
                                  );
                                })}
                              </div>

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

                              {/* Expandable Student Activity Log */}
                              {isExpanded && (
                                <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                                  {student.recentActivities.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                      Үйлдэл бүртгэгдээгүй байна.
                                    </p>
                                  ) : (
                                    student.recentActivities.map((act) => (
                                      <div
                                        key={act.id}
                                        className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100"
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
                        Сурагчдын нэрийг хуулж тавих (дугаартай жагсаалт байсан ч болно):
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
                        '1. Анужин\n2. Бат-Эрдэнэ\n3. Тэмүүлэн\n4. Мишээл\n5. Хүслэн'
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
                )}
              </div>
            </div>

            {/* Students List */}
            {loadingStudents && students.length === 0 ? (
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
                  Дээрх хэсэгт ангийн хүүхдүүдийн нэрсийг оруулах эсвэл линкээ явуулна уу.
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
                              <span>Нэр / Нууц үг</span>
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
                              <div className="space-y-1.5">
                                <div className="text-xs font-extrabold text-sky-900">
                                  🎒 Сурагчийн нэвтрэх эрх{' '}
                                  {student.hasStudentPassword && (
                                    <span className="text-emerald-700 font-semibold">
                                      (Нууц үгтэй)
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  maxLength={40}
                                  value={editStudentLogin}
                                  onChange={(e) => setEditStudentLogin(e.target.value)}
                                  placeholder="Нэвтрэх нэр эсвэл утас (ж.нь: anujin)"
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                                />
                                <input
                                  type="password"
                                  maxLength={64}
                                  value={editStudentPw}
                                  onChange={(e) => setEditStudentPw(e.target.value)}
                                  placeholder={
                                    student.hasStudentPassword
                                      ? 'Шинэ нууц үг (солих бол бичнэ үү)'
                                      : 'Нууц үг тохируулах (4+)'
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                                />
                                <div className="flex flex-wrap gap-1.5">
                                  {editStudentLogin.trim().length >= 4 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        sound.playPop();
                                        setEditStudentPw(editStudentLogin.trim());
                                      }}
                                      className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[11px] font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
                                    >
                                      Нэртэй ижил
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sound.playPop();
                                      setEditStudentPw(student.studentCode);
                                    }}
                                    className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer tabular-nums"
                                  >
                                    Код: {student.studentCode}
                                  </button>
                                </div>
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
    </div>
  );
};
