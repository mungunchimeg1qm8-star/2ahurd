import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  BookOpen,
  Pencil,
  Zap,
  Volume2,
  VolumeX,
  Trophy,
  Users,
  UserCheck,
  Sparkles,
  HeartHandshake,
  KeyRound,
  LogOut,
  FileText,
  Gamepad2,
} from 'lucide-react';
import { LearnMode } from './components/LearnMode';
import { PracticeMode } from './components/PracticeMode';
import { QuizMode } from './components/QuizMode';
import { GamesMode } from './components/GamesMode';
import { BadgesModal } from './components/BadgesModal';
import { TeacherDashboard } from './components/TeacherDashboard';
import { ParentReportModal } from './components/ParentReportModal';
import { WishTreeModal, WishTreeStudent } from './components/WishTreeModal';
import { TableExamModal } from './components/TableExamModal';
import {
  StudentProgress,
  StarGiftItem,
  DailyAssignment,
  MistakeLogItem,
  AssignmentProgress,
  loadProgress,
  saveProgress,
  resetProgressStorage,
  calculateDailyStreak,
  getTodayDateStr,
  DEFAULT_PROGRESS,
} from './utils/storage';
import { getAvatarById } from './data/tables';
import { sound } from './utils/sound';

type AppMode = 'learn' | 'practice' | 'word' | 'games' | 'quiz';

interface ClassOverview {
  dailyAssignment: DailyAssignment | null;
  classStarGoal: number;
  classTotalStars: number;
  totalStudents: number;
  topStudents: Array<{
    id: string;
    name: string;
    avatarId: string;
    totalStarsEarned: number;
    completedCount: number;
    wishNote?: string;
  }>;
  rosterStudents?: Array<{
    id: string;
    name: string;
    avatarId: string;
    completedCount: number;
  }>;
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('learn');
  const [practiceTargetTable, setPracticeTargetTable] = useState<number | null>(
    null
  );
  const [practiceInitialMode, setPracticeInitialMode] = useState<
    'assigned' | 'mistakes' | null
  >(null);
  const [progress, setProgress] = useState<StudentProgress>(() => loadProgress());
  const [classOverview, setClassOverview] = useState<ClassOverview | null>(null);
  const [isBadgesOpen, setIsBadgesOpen] = useState<boolean>(false);
  const [isWishTreeOpen, setIsWishTreeOpen] = useState<boolean>(false);
  const [isTeacherOpen, setIsTeacherOpen] = useState<boolean>(false);
  const [isParentOpen, setIsParentOpen] = useState<boolean>(false);
  const [examTableNum, setExamTableNum] = useState<number | null>(null);

  // Tokens held strictly in React state (never localStorage)
  const [teacherToken, setTeacherToken] = useState<string | null>(null);
  const [parentToken, setParentToken] = useState<string | null>(null);

  // Student auth state: direct secret-code login (no username required) or quick name registration for a new code
  const [showQuickRegister, setShowQuickRegister] = useState<boolean>(false);
  const [selectedRosterStudentId, setSelectedRosterStudentId] = useState<
    string | null
  >(null);
  const [studentCodeInput, setStudentCodeInput] = useState<string>('');
  const [nameInput, setNameInput] = useState<string>('');
  const [isEditingStudent, setIsEditingStudent] = useState<boolean>(
    () => !loadProgress().studentId
  );
  const [authSaving, setAuthSaving] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');
  const [syncNotice, setSyncNotice] = useState<string>('');
  const [issuedCodesBanner, setIssuedCodesBanner] = useState<{
    studentCode: string;
    parentCode: string;
  } | null>(null);

  const lastActivityRef = useRef<string>('');
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sound.setMuted(progress.muted);
    saveProgress(progress);
  }, [progress]);

  const fetchClassOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/class/overview');
      if (res.ok) {
        const data = (await res.json()) as ClassOverview;
        setClassOverview(data);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const syncToServer = useCallback(
    async (
      nextProgress: StudentProgress,
      activityNote?: string,
      recordActiveToday?: boolean
    ) => {
      if (!nextProgress.studentId || !nextProgress.studentToken) return;
      try {
        const res = await fetch('/api/student/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: nextProgress.studentId,
            studentToken: nextProgress.studentToken,
            name: nextProgress.studentName,
            avatarId: nextProgress.avatarId,
            wishNote: nextProgress.wishNote,
            completedTables: nextProgress.completedTables,
            verifiedTables: nextProgress.verifiedTables,
            tableCorrectCounts: nextProgress.tableCorrectCounts,
            missionCompletions: nextProgress.missionCompletions,
            mistakeCounts: nextProgress.mistakeCounts,
            mistakeHistory: nextProgress.mistakeHistory,
            taskMistakeCounts: nextProgress.taskMistakeCounts,
            recentMistakes: nextProgress.recentMistakes,
            assignmentProgress: nextProgress.assignmentProgress,
            activeDays: nextProgress.activeDays,
            recordActiveToday: Boolean(recordActiveToday),
            quizHighScore: nextProgress.quizHighScore,
            quizBestStreak: nextProgress.quizBestStreak,
            quizBestStars: nextProgress.quizBestStars,
            totalCorrectAnswers: nextProgress.totalCorrectAnswers,
            earnedStars: nextProgress.earnedStars,
            totalStarsEarned: nextProgress.totalStarsEarned,
            gamesPlayed: nextProgress.gamesPlayed,
            activityNote: activityNote || '',
          }),
        });
        if (res.ok) {
          const serverData = (await res.json()) as {
            avatarId?: string;
            wishNote?: string;
            verifiedTables?: number[];
            missionCompletions?: Record<string, number>;
            mistakeCounts?: Record<string, number>;
            mistakeHistory?: Record<string, number>;
            taskMistakeCounts?: Record<string, number>;
            recentMistakes?: MistakeLogItem[];
            assignmentProgress?: AssignmentProgress | null;
            activeDays?: string[];
            earnedStars?: number;
            teacherStars?: number;
            parentStars?: number;
            totalStarsEarned?: number;
            starGifts?: StarGiftItem[];
          };
          if (typeof serverData.totalStarsEarned === 'number') {
            setProgress((curr) => {
              const nextTeacher = serverData.teacherStars ?? curr.teacherStars;
              const nextParent = serverData.parentStars ?? curr.parentStars;
              const nextEarned = Math.max(
                curr.earnedStars,
                serverData.earnedStars ?? curr.earnedStars
              );
              const nextTotal = nextEarned + nextTeacher + nextParent;
              const nextGifts = Array.isArray(serverData.starGifts)
                ? serverData.starGifts
                : curr.starGifts;
              const nextVerified = Array.isArray(serverData.verifiedTables)
                ? Array.from(
                    new Set([...curr.verifiedTables, ...serverData.verifiedTables])
                  ).sort((a, b) => a - b)
                : curr.verifiedTables;
              const nextMissions =
                serverData.missionCompletions &&
                typeof serverData.missionCompletions === 'object'
                  ? { ...curr.missionCompletions, ...serverData.missionCompletions }
                  : curr.missionCompletions;
              const nextActiveDays = Array.isArray(serverData.activeDays)
                ? Array.from(
                    new Set([...curr.activeDays, ...serverData.activeDays])
                  ).sort()
                : curr.activeDays;
                return {
                ...curr,
                avatarId: serverData.avatarId || curr.avatarId,
                wishNote:
                  typeof serverData.wishNote === 'string'
                    ? serverData.wishNote
                    : curr.wishNote,
                verifiedTables: nextVerified,
                missionCompletions: nextMissions,
                mistakeCounts:
                  serverData.mistakeCounts &&
                  typeof serverData.mistakeCounts === 'object'
                    ? serverData.mistakeCounts
                    : curr.mistakeCounts,
                mistakeHistory:
                  serverData.mistakeHistory &&
                  typeof serverData.mistakeHistory === 'object'
                    ? serverData.mistakeHistory
                    : curr.mistakeHistory,
                taskMistakeCounts:
                  serverData.taskMistakeCounts &&
                  typeof serverData.taskMistakeCounts === 'object'
                    ? serverData.taskMistakeCounts
                    : curr.taskMistakeCounts,
                recentMistakes: Array.isArray(serverData.recentMistakes)
                  ? serverData.recentMistakes
                  : curr.recentMistakes,
                assignmentProgress:
                  serverData.assignmentProgress !== undefined
                    ? serverData.assignmentProgress
                    : curr.assignmentProgress,
                activeDays: nextActiveDays,
                earnedStars: nextEarned,
                teacherStars: nextTeacher,
                parentStars: nextParent,
                totalStarsEarned: nextTotal,
                starGifts: nextGifts,
              };
            });
          }
          fetchClassOverview();
        }
      } catch {
        // Offline / transient errors shouldn't block learning
      }
    },
    [fetchClassOverview]
  );

  // Refresh class overview & server-awarded stars on initial load
  useEffect(() => {
    fetchClassOverview();
    if (progress.studentId && progress.studentToken) {
      syncToServer(progress);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyStudentLoginResponse = (data: {
    studentId?: string;
    studentToken?: string;
    name?: string;
    studentCode?: string;
    studentLogin?: string | null;
    hasStudentPassword?: boolean;
      progress?: {
      avatarId?: string;
      wishNote?: string;
      completedTables: number[];
      verifiedTables?: number[];
      tableCorrectCounts: Record<number, number>;
      missionCompletions?: Record<string, number>;
      mistakeCounts?: Record<string, number>;
      mistakeHistory?: Record<string, number>;
      taskMistakeCounts?: Record<string, number>;
      recentMistakes?: MistakeLogItem[];
      assignmentProgress?: AssignmentProgress | null;
      activeDays?: string[];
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
    };
  }) => {
    sound.playCorrect();
    const serverProg = data.progress;
    const teacherStars = serverProg?.teacherStars || 0;
    const parentStars = serverProg?.parentStars || 0;
    const earnedStars =
      typeof serverProg?.earnedStars === 'number'
        ? serverProg.earnedStars
        : Math.max(
            0,
            (serverProg?.totalStarsEarned || 0) - teacherStars - parentStars
          );
    setProgress((prev) => ({
      ...prev,
      studentId: data.studentId || null,
      studentToken: data.studentToken || null,
      studentName: data.name || '',
      studentCode: data.studentCode || '',
      studentLogin: data.studentLogin || '',
      hasStudentPassword: Boolean(data.hasStudentPassword),
      avatarId: serverProg?.avatarId || 'owl',
      wishNote: typeof serverProg?.wishNote === 'string' ? serverProg.wishNote : '',
      completedTables: serverProg?.completedTables || [],
      verifiedTables: Array.isArray(serverProg?.verifiedTables)
        ? serverProg.verifiedTables
        : [],
      tableCorrectCounts: serverProg?.tableCorrectCounts || {},
      missionCompletions: serverProg?.missionCompletions || {},
      mistakeCounts: serverProg?.mistakeCounts || {},
      mistakeHistory: serverProg?.mistakeHistory || {},
      taskMistakeCounts: serverProg?.taskMistakeCounts || {},
      recentMistakes: Array.isArray(serverProg?.recentMistakes)
        ? serverProg.recentMistakes
        : [],
      assignmentProgress: serverProg?.assignmentProgress || null,
      activeDays: serverProg?.activeDays || [],
      quizHighScore: serverProg?.quizHighScore || 0,
      quizBestStreak: serverProg?.quizBestStreak || 0,
      quizBestStars: serverProg?.quizBestStars || 0,
      totalCorrectAnswers: serverProg?.totalCorrectAnswers || 0,
      earnedStars,
      teacherStars,
      parentStars,
      totalStarsEarned: earnedStars + teacherStars + parentStars,
      starGifts: Array.isArray(serverProg?.starGifts) ? serverProg.starGifts : [],
      gamesPlayed: serverProg?.gamesPlayed || 0,
    }));
    setStudentCodeInput('');
    setIssuedCodesBanner(null);
    setShowQuickRegister(false);
    setIsEditingStudent(false);
    setSyncNotice('Сайн уу! Чиний бүх явц багш болон эцэг эхэд харагдана.');
    window.setTimeout(() => setSyncNotice(''), 3500);
    fetchClassOverview();
  };

  const handleStudentCodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = studentCodeInput.trim();
    if (!/^\d{4,8}$/.test(cleaned)) {
      setAuthError('4–8 оронтой нууц кодоо оруулаарай.');
      return;
    }

    setAuthError('');
    setAuthSaving(true);
    try {
      const res = await fetch('/api/student/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleaned,
          ...(selectedRosterStudentId
            ? { studentId: selectedRosterStudentId }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        studentId?: string;
        studentToken?: string;
        name?: string;
        studentCode?: string;
        studentLogin?: string | null;
        hasStudentPassword?: boolean;
        progress?: {
          avatarId?: string;
          wishNote?: string;
          completedTables: number[];
          verifiedTables?: number[];
          tableCorrectCounts: Record<number, number>;
          quizHighScore: number;
          quizBestStreak: number;
          quizBestStars: number;
          totalCorrectAnswers: number;
          totalStarsEarned: number;
          gamesPlayed: number;
        };
        error?: string;
      };

      if (!res.ok || !data.studentId || !data.studentToken) {
        setAuthError(data.error || 'Нууц код буруу байна.');
        return;
      }

      setSelectedRosterStudentId(null);
      applyStudentLoginResponse(data);
    } catch {
      setAuthError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setAuthSaving(false);
    }
  };

  const handleSelfRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = nameInput.replace(/\s+/g, ' ').trim();
    if (cleanedName.length < 2) {
      setAuthError('Нэрээ дор хаяж 2 үсгээр бичээрэй.');
      return;
    }

    setAuthError('');
    setAuthSaving(true);
    try {
      const res = await fetch('/api/student/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanedName }),
      });
      const data = (await res.json()) as {
        studentId?: string;
        studentToken?: string;
        name?: string;
        studentCode?: string;
        parentCode?: string;
        studentLogin?: string | null;
        hasStudentPassword?: boolean;
        error?: string;
      };

      if (!res.ok || !data.studentId || !data.studentToken) {
        setAuthError(data.error || 'Бүртгэхэд алдаа гарлаа.');
        return;
      }

      sound.playCorrect();
      const updated: StudentProgress = {
        ...DEFAULT_PROGRESS,
        muted: progress.muted,
        studentId: data.studentId,
        studentToken: data.studentToken,
        studentName: data.name || cleanedName,
        studentCode: data.studentCode || '',
        studentLogin: data.studentLogin || '',
        hasStudentPassword: false,
      };
      setProgress(updated);
      setNameInput('');
      setShowQuickRegister(false);
      setIsEditingStudent(false);
      if (data.studentCode && data.parentCode) {
        setIssuedCodesBanner({
          studentCode: data.studentCode,
          parentCode: data.parentCode,
        });
      }
      await syncToServer(updated, 'Өөрийн нэрээр бүртгүүллээ');
    } catch {
      setAuthError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setAuthSaving(false);
    }
  };

  const handleStudentSignOut = () => {
    sound.playPop();
    setProgress((prev) => ({
      ...DEFAULT_PROGRESS,
      muted: prev.muted,
    }));
    setIssuedCodesBanner(null);
    setShowQuickRegister(false);
    setAuthError('');
    setIsEditingStudent(true);
  };

  const handleToggleMute = () => {
    const nextMuted = !progress.muted;
    sound.setMuted(nextMuted);
    if (!nextMuted) {
      sound.playPop();
    }
    setProgress((prev) => ({
      ...prev,
      muted: nextMuted,
    }));
  };

  const handleSwitchMode = (nextMode: AppMode) => {
    sound.playPop();
    if (nextMode !== 'practice' && nextMode !== 'word') {
      setPracticeTargetTable(null);
      setPracticeInitialMode(null);
    }
    setMode(nextMode);
  };

  const handleJumpToPracticeTable = useCallback((tableNum: number) => {
    setPracticeTargetTable(tableNum);
    setPracticeInitialMode(null);
    setMode('practice');
  }, []);

  const handleStartPracticeSpecial = useCallback(
    (specialMode: 'assigned' | 'mistakes') => {
      sound.playPop();
      setPracticeTargetTable(null);
      setPracticeInitialMode(specialMode);
      setMode('practice');
    },
    []
  );

  const handleToggleCompleteTable = useCallback(
    (tableNum: number) => {
      setProgress((prev) => {
        const exists = prev.completedTables.includes(tableNum);
        const nextCompleted = exists
          ? prev.completedTables.filter((n) => n !== tableNum)
          : [...prev.completedTables, tableNum].sort((a, b) => a - b);

        const nextState: StudentProgress = {
          ...prev,
          completedTables: nextCompleted,
        };
        const note = exists
          ? `${tableNum}-ийн хүрдийг дахин давтахаар боллоо`
          : `${tableNum}-ийн хүрдийг цээжилсэн гэж тэмдэглэлээ ⭐`;
        lastActivityRef.current = note;
        syncToServer(nextState, note);
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleRecordPracticeAnswer = useCallback(
    (
      tableNum: number,
      multiplier: number,
      isCorrect: boolean,
      detail?: {
        wrongGiven?: string;
        expectedAnswer?: string;
        isAssignedPractice?: boolean;
        taskKey?: string;
        taskLabel?: string;
        wasFirstTry?: boolean;
      }
    ): boolean => {
      let newlyMastered = false;
      const factKey = `${tableNum}x${multiplier}`;
      const today = getTodayDateStr();
      const activeAssign = classOverview?.dailyAssignment;
      const matchesAssignment = Boolean(
        activeAssign &&
          activeAssign.tables.length > 0 &&
          (detail?.isAssignedPractice || activeAssign.tables.includes(tableNum))
      );

      setProgress((prev) => {
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);

        let nextAssignProg = prev.assignmentProgress;
        let justCompletedAssignment = false;
        if (matchesAssignment && activeAssign) {
          const isSameAssign =
            nextAssignProg?.assignmentUpdatedAt === activeAssign.updatedAt;
          const prevCorrect = isSameAssign ? nextAssignProg!.correctCount : 0;
          const prevWrong = isSameAssign ? nextAssignProg!.wrongCount : 0;
          const prevSolved = isSameAssign
            ? { ...nextAssignProg!.tablesSolved }
            : {};
          const targetGoal = Math.max(5, activeAssign.tables.length * 5);

          if (isCorrect) {
            const nextCorrect = prevCorrect + 1;
            prevSolved[String(tableNum)] =
              (prevSolved[String(tableNum)] || 0) + 1;
            if (prevCorrect < targetGoal && nextCorrect >= targetGoal) {
              justCompletedAssignment = true;
            }
            nextAssignProg = {
              assignmentUpdatedAt: activeAssign.updatedAt,
              correctCount: nextCorrect,
              wrongCount: prevWrong,
              tablesSolved: prevSolved,
            };
          } else {
            nextAssignProg = {
              assignmentUpdatedAt: activeAssign.updatedAt,
              correctCount: prevCorrect,
              wrongCount: prevWrong + 1,
              tablesSolved: prevSolved,
            };
          }
        }

        if (!isCorrect) {
          const nextMistakes = {
            ...prev.mistakeCounts,
            [factKey]: Math.min((prev.mistakeCounts[factKey] || 0) + 1, 50),
          };
          const nextHistory = {
            ...prev.mistakeHistory,
            [factKey]: Math.min((prev.mistakeHistory[factKey] || 0) + 1, 500),
          };
          const tKey = detail?.taskKey || `table:${tableNum}`;
          const tLabel =
            detail?.taskLabel || `${tableNum}-ийн хүрдний дасгал`;
          const nextTaskMistakes = {
            ...prev.taskMistakeCounts,
            [tKey]: Math.min((prev.taskMistakeCounts[tKey] || 0) + 1, 5000),
          };
          const logEntry: MistakeLogItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            fact: factKey,
            expected: detail?.expectedAnswer || String(tableNum * multiplier),
            given: detail?.wrongGiven || '?',
            mode: 'practice',
            taskKey: tKey,
            taskLabel: tLabel,
            timestamp: new Date().toISOString(),
          };
          const nextRecent = [logEntry, ...prev.recentMistakes].slice(0, 25);
          const nextState: StudentProgress = {
            ...prev,
            mistakeCounts: nextMistakes,
            mistakeHistory: nextHistory,
            taskMistakeCounts: nextTaskMistakes,
            recentMistakes: nextRecent,
            assignmentProgress: nextAssignProg,
            activeDays: nextDays,
          };
          syncToServer(
            nextState,
            `${tLabel}: ${tableNum}×${multiplier} дээр алдлаа (хариулт: ${logEntry.given})`,
            true
          );
          return nextState;
        }

        const currentCount = prev.tableCorrectCounts[tableNum] || 0;
        const nextCount = currentCount + 1;
        const alreadyCompleted = prev.completedTables.includes(tableNum);
        const shouldComplete = !alreadyCompleted && nextCount >= 5;

        if (shouldComplete) {
          newlyMastered = true;
        }

        const nextMistakes = { ...prev.mistakeCounts };
        if (detail?.wasFirstTry !== false && (nextMistakes[factKey] || 0) > 0) {
          nextMistakes[factKey] = nextMistakes[factKey] - 1;
          if (nextMistakes[factKey] <= 0) {
            delete nextMistakes[factKey];
          }
        }

        const nextState: StudentProgress = {
          ...prev,
          totalCorrectAnswers: prev.totalCorrectAnswers + 1,
          tableCorrectCounts: {
            ...prev.tableCorrectCounts,
            [tableNum]: nextCount,
          },
          mistakeCounts: nextMistakes,
          assignmentProgress: nextAssignProg,
          activeDays: nextDays,
          completedTables: shouldComplete
            ? [...prev.completedTables, tableNum].sort((a, b) => a - b)
            : prev.completedTables,
        };

        const note = justCompletedAssignment
          ? `Багшийн өдрийн даалгаврыг гүйцэтгэж дууслаа ✅`
          : shouldComplete
          ? `${tableNum}-ийн хүрдийг дасгалаар бүрэн эзэмшлээ 🏅`
          : `${tableNum}-ийн хүрдний дасгал зөв бодлоо`;
        syncToServer(nextState, note, true);
        return nextState;
      });

      return newlyMastered;
    },
    [syncToServer, classOverview?.dailyAssignment]
  );

  const handleRecordQuizMistake = useCallback(
    (a: number, b: number, given?: number, expected?: number) => {
      const factKey = `${a}x${b}`;
      const today = getTodayDateStr();
      setProgress((prev) => {
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);
        const logEntry: MistakeLogItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          fact: factKey,
          expected: String(expected ?? a * b),
          given: given !== undefined ? String(given) : '?',
          mode: 'quiz',
          taskKey: 'quiz',
          taskLabel: '⚡ Хурдны тэмцээн',
          timestamp: new Date().toISOString(),
        };
        const nextState: StudentProgress = {
          ...prev,
          mistakeCounts: {
            ...prev.mistakeCounts,
            [factKey]: Math.min((prev.mistakeCounts[factKey] || 0) + 1, 50),
          },
          mistakeHistory: {
            ...prev.mistakeHistory,
            [factKey]: Math.min((prev.mistakeHistory[factKey] || 0) + 1, 500),
          },
          taskMistakeCounts: {
            ...prev.taskMistakeCounts,
            quiz: Math.min((prev.taskMistakeCounts.quiz || 0) + 1, 5000),
          },
          recentMistakes: [logEntry, ...prev.recentMistakes].slice(0, 25),
          activeDays: nextDays,
        };
        syncToServer(nextState, '', true);
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleFixMistakeFact = useCallback(
    (a: number, b: number) => {
      const factKey = `${a}x${b}`;
      const today = getTodayDateStr();
      setProgress((prev) => {
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);
        const nextMistakes = { ...prev.mistakeCounts };
        if ((nextMistakes[factKey] || 0) > 0) {
          nextMistakes[factKey] = nextMistakes[factKey] - 1;
          if (nextMistakes[factKey] <= 0) {
            delete nextMistakes[factKey];
          }
        }
        const nextState: StudentProgress = {
          ...prev,
          mistakeCounts: nextMistakes,
          totalCorrectAnswers: prev.totalCorrectAnswers + 1,
          activeDays: nextDays,
        };
        syncToServer(
          nextState,
          `🛠️ Алдсан бодлогоо засаж зөв бодлоо: ${a} × ${b}`,
          true
        );
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleSelectAvatar = useCallback(
    (avatarId: string) => {
      setProgress((prev) => {
        const nextState: StudentProgress = {
          ...prev,
          avatarId,
        };
        syncToServer(nextState);
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleDismissGifts = useCallback(() => {
    sound.playPop();
    setProgress((prev) => ({
      ...prev,
      seenGiftIds: Array.from(
        new Set([
          ...prev.seenGiftIds,
          ...prev.starGifts.map((g) => g.id),
        ])
      ).slice(-40),
    }));
  }, []);

  const handleEarnStars = useCallback(
    (stars: number, reason: string, completedMissionId?: string) => {
      if (stars <= 0) return;
      const today = getTodayDateStr();
      setProgress((prev) => {
        const nextEarned = prev.earnedStars + stars;
        const nextMissions = completedMissionId
          ? {
              ...prev.missionCompletions,
              [completedMissionId]:
                (prev.missionCompletions[completedMissionId] || 0) + 1,
            }
          : prev.missionCompletions;
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);
        const nextState: StudentProgress = {
          ...prev,
          missionCompletions: nextMissions,
          activeDays: nextDays,
          earnedStars: nextEarned,
          totalStarsEarned: nextEarned + prev.teacherStars + prev.parentStars,
        };
        syncToServer(nextState, reason, true);
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleFinishQuiz = useCallback(
    (result: {
      score: number;
      bestStreak: number;
      stars: number;
      correctCount: number;
    }): boolean => {
      let brokeRecord = false;
      const today = getTodayDateStr();
      setProgress((prev) => {
        if (result.score > prev.quizHighScore) {
          brokeRecord = true;
        }
        const nextEarned = prev.earnedStars + result.stars;
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);
        const nextState: StudentProgress = {
          ...prev,
          quizHighScore: Math.max(prev.quizHighScore, result.score),
          quizBestStreak: Math.max(prev.quizBestStreak, result.bestStreak),
          quizBestStars: Math.max(prev.quizBestStars, result.stars),
          totalCorrectAnswers: prev.totalCorrectAnswers + result.correctCount,
          earnedStars: nextEarned,
          totalStarsEarned: nextEarned + prev.teacherStars + prev.parentStars,
          gamesPlayed: prev.gamesPlayed + 1,
          activeDays: nextDays,
        };
        const note = `Хурдны тэмцээнд ${result.score} оноо (${result.stars} ⭐) авлаа`;
        syncToServer(nextState, note, true);
        return nextState;
      });
      return brokeRecord;
    },
    [syncToServer]
  );

  const handleCompleteTableExam = useCallback(
    (result: {
      tableNum: number;
      correctCount: number;
      passed: boolean;
      stars: number;
    }) => {
      const today = getTodayDateStr();
      setProgress((prev) => {
        const nextVerified =
          result.passed && !prev.verifiedTables.includes(result.tableNum)
            ? [...prev.verifiedTables, result.tableNum].sort((a, b) => a - b)
            : prev.verifiedTables;
        const nextCompleted =
          result.passed && !prev.completedTables.includes(result.tableNum)
            ? [...prev.completedTables, result.tableNum].sort((a, b) => a - b)
            : prev.completedTables;
        const nextEarned = prev.earnedStars + result.stars;
        const nextDays = prev.activeDays.includes(today)
          ? prev.activeDays
          : [...prev.activeDays, today].slice(-60);
        const nextState: StudentProgress = {
          ...prev,
          verifiedTables: nextVerified,
          completedTables: nextCompleted,
          totalCorrectAnswers: prev.totalCorrectAnswers + result.correctCount,
          earnedStars: nextEarned,
          totalStarsEarned: nextEarned + prev.teacherStars + prev.parentStars,
          activeDays: nextDays,
        };
        const note = result.passed
          ? `🎓 ${result.tableNum}-ийн хүрдний 10/10 шалгалтад ${result.correctCount}/10 тэнцлээ (+${result.stars} ⭐)`
          : `${result.tableNum}-ийн хүрдний шалгалтад ${result.correctCount}/10 бодлоо`;
        syncToServer(nextState, note, true);
        return nextState;
      });
    },
    [syncToServer]
  );

  const handleResetProgress = () => {
    const fresh = resetProgressStorage();
    setProgress({
      ...fresh,
      muted: progress.muted,
      studentId: progress.studentId,
      studentToken: progress.studentToken,
      studentName: progress.studentName,
      studentCode: progress.studentCode,
      studentLogin: progress.studentLogin,
      hasStudentPassword: progress.hasStudentPassword,
    });
  };

  const handleSaveWishNote = useCallback(
    async (note: string) => {
      const cleaned = note.replace(/\s+/g, ' ').trim().slice(0, 80);
      let nextSnapshot: StudentProgress | null = null;
      setProgress((prev) => {
        nextSnapshot = {
          ...prev,
          wishNote: cleaned,
        };
        return nextSnapshot;
      });
      if (nextSnapshot) {
        await syncToServer(
          nextSnapshot,
          cleaned ? `🎄 Хүслийн модонд хүсэл үлдээлээ: "${cleaned}"` : ''
        );
      }
    },
    [syncToServer]
  );

  const wishTreeStudents: WishTreeStudent[] = (() => {
    const serverTop = classOverview?.topStudents || [];
    const byId = new Map<string, WishTreeStudent>();
    for (const st of serverTop) {
      byId.set(st.id, st);
    }
    if (progress.totalStarsEarned > 0) {
      const localId = progress.studentId || 'local-student';
      const existing = byId.get(localId);
      if (
        !existing ||
        progress.totalStarsEarned >= existing.totalStarsEarned
      ) {
        byId.set(localId, {
          id: localId,
          name: progress.studentName || 'Чи',
          avatarId: progress.avatarId,
          totalStarsEarned: progress.totalStarsEarned,
          completedCount: progress.completedTables.length,
          wishNote: progress.wishNote || existing?.wishNote || '',
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.totalStarsEarned !== a.totalStarsEarned
        ? b.totalStarsEarned - a.totalStarsEarned
        : b.completedCount - a.completedCount
    );
  })();
  const wishTreeTopper = wishTreeStudents[0] || null;
  const effectiveClassStars = Math.max(
    classOverview?.classTotalStars || 0,
    wishTreeStudents.reduce((sum, s) => sum + s.totalStarsEarned, 0)
  );
  const hasLeftHomeCard = Boolean(
    (classOverview?.dailyAssignment &&
      classOverview.dailyAssignment.tables.length > 0) ||
      Object.values(progress.mistakeCounts).some((c) => c > 0)
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#EBF5FF] via-[#F9FCFF] to-[#FFFDF5] text-slate-800 flex flex-col">
      {/* Cheerful Pastel Rainbow Accent Strip */}
      <div className="h-2.5 w-full bg-gradient-to-r from-sky-400 via-amber-300 via-emerald-400 to-rose-400" />

      {/* Header & Hero Area */}
      <header className="relative overflow-hidden bg-gradient-to-b from-[#FFFFFF] via-[#F7FBFF] to-[#EFF7FF] border-b-2 border-sky-100">
        {/* Subtle Decorative Vector Sun & Cloud Accents */}
        <svg
          aria-hidden="true"
          className="hidden md:block pointer-events-none absolute -top-6 -left-6 w-40 h-40 text-amber-200/60"
          viewBox="0 0 120 120"
          fill="currentColor"
        >
          <circle cx="48" cy="48" r="28" />
        </svg>
        <svg
          aria-hidden="true"
          className="hidden md:block pointer-events-none absolute top-4 right-8 w-32 h-20 text-sky-100"
          viewBox="0 0 160 90"
          fill="currentColor"
        >
          <path d="M35 75h95a22 22 0 0 0 4-43.6A32 32 0 0 0 72 24a26 26 0 0 0-37 22A20 20 0 0 0 35 75z" />
        </svg>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-6">
          {/* Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="text-xs sm:text-sm font-bold text-slate-600 tabular-nums bg-white/95 border border-sky-100 rounded-xl px-3 py-1.5">
              <span>Цээжилсэн: {progress.completedTables.length}/10</span>
              <span className="mx-2 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-700 font-extrabold">
                Од: {progress.totalStarsEarned} ⭐
              </span>
              <span className="mx-2 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>Дээд оноо: {progress.quizHighScore} 🏆</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setIsParentOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 border-b-[3px] text-rose-900 hover:bg-rose-100 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
              >
                <HeartHandshake className="w-4 h-4 text-rose-500 shrink-0" />
                <span>Эцэг эхийн булан</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setIsTeacherOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 border-b-[3px] text-slate-800 hover:bg-slate-50 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
              >
                <Users className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Багшийн самбар</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setIsWishTreeOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 border-b-[3px] text-emerald-950 hover:bg-emerald-100 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
              >
                <span aria-hidden="true">🎄</span>
                <span>Хүслийн мод</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setIsBadgesOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-100 border border-amber-300 border-b-[3px] text-amber-950 hover:bg-amber-200 font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
              >
                <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Миний амжилт</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-b-[3px] font-display font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5 ${
                  progress.muted
                    ? 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                    : 'bg-sky-100 border-sky-300 text-sky-900 hover:bg-sky-200'
                }`}
                aria-pressed={progress.muted}
              >
                {progress.muted ? (
                  <>
                    <VolumeX className="w-4 h-4 shrink-0" />
                    <span>Дуу нээх</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 shrink-0" />
                    <span>Дуу хаах</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Main Welcoming Title */}
          <div className="text-center max-w-2xl mx-auto mb-5">
            <h1 className="font-display text-3xl sm:text-5xl font-black text-slate-900 tracking-tight text-balance leading-tight">
              🌟 2а ангийн Хүрдний ертөнц 🌟
            </h1>
            <p className="text-base sm:text-lg text-slate-600 font-semibold mt-2">
              Хүрдээ хөгжилтэй аргаар цээжилцгээе!
            </p>
          </div>

          {/* Student Secret-Code Login / Status Bar */}
          <div className="max-w-2xl mx-auto mb-5">
            {isEditingStudent ? (
              <div className="bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 border-2 border-amber-300 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-display font-black text-amber-950 text-base">
                    <KeyRound className="w-5 h-5 text-amber-600 shrink-0" />
                    <span>
                      {showQuickRegister
                        ? '✨ Шинэ нууц код авах'
                        : '🔑 Сурагчийн нууц кодоор нэвтрэх'}
                    </span>
                  </div>

                  {progress.studentId && (
                    <button
                      type="button"
                      onClick={() => setIsEditingStudent(false)}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Болих
                    </button>
                  )}
                </div>

                {!showQuickRegister ? (
                  <div className="space-y-3">
                    {classOverview?.rosterStudents &&
                    classOverview.rosterStudents.length > 0 ? (
                      <div className="bg-white/85 border border-amber-200 rounded-2xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-amber-950">
                            🌟 Ангийн сурагчид ({classOverview.rosterStudents.length}) — Нэрээ дараад нууц кодоо оруулна уу:
                          </span>
                          {selectedRosterStudentId && (
                            <button
                              type="button"
                              onClick={() => setSelectedRosterStudentId(null)}
                              className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                            >
                              Сонголт цуцлах
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                          {classOverview.rosterStudents.map((st) => {
                            const isSelected = selectedRosterStudentId === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => {
                                  sound.playPop();
                                  setAuthError('');
                                  setSelectedRosterStudentId(
                                    isSelected ? null : st.id
                                  );
                                  if (!isSelected) {
                                    window.setTimeout(
                                      () => codeInputRef.current?.focus(),
                                      20
                                    );
                                  }
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-display font-bold transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-sky-500 border-sky-600 text-white shadow-xs'
                                    : 'bg-white border-amber-200 text-slate-800 hover:bg-amber-100/70'
                                }`}
                              >
                                <span aria-hidden="true">
                                  {getAvatarById(st.avatarId).emoji}
                                </span>
                                <span>{st.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs font-bold text-amber-950/85">
                        Багшаас өгсөн нууц кодоо оруулаад шууд нэвтэрнэ үү! (Багш самбараас нэрс оруулснаар ангийн нэрс энд харагдана.)
                      </p>
                    )}

                    {(() => {
                      const chosen = classOverview?.rosterStudents?.find(
                        (s) => s.id === selectedRosterStudentId
                      );
                      return chosen ? (
                        <p className="text-xs font-extrabold text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-1.5">
                          Сонгосон сурагч: {getAvatarById(chosen.avatarId).emoji}{' '}
                          {chosen.name} — одоо 4 оронтой нууц кодоо оруулаарай!
                        </p>
                      ) : null;
                    })()}

                    <form
                      onSubmit={handleStudentCodeLogin}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                    >
                      <input
                        ref={codeInputRef}
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        value={studentCodeInput}
                        onChange={(e) => setStudentCodeInput(e.target.value)}
                        placeholder="Нууц кодоо бичнэ үү (ж.нь: 4821)"
                        className="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-amber-200 bg-white font-display text-lg font-extrabold tracking-widest text-slate-900 tabular-nums focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={authSaving}
                        className="px-6 min-h-[48px] rounded-xl bg-amber-400 border-b-4 border-amber-600 text-slate-900 hover:bg-amber-300 font-display font-black text-base transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
                      >
                        {authSaving ? 'Шалгаж...' : 'Нэвтрэх 🚀'}
                      </button>
                    </form>

                    <div className="pt-0.5 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          sound.playPop();
                          setAuthError('');
                          setSelectedRosterStudentId(null);
                          setShowQuickRegister(true);
                        }}
                        className="text-xs font-extrabold text-sky-800 hover:text-sky-950 hover:underline cursor-pointer"
                      >
                        Нууц код байхгүй юу? Өөрийн нэрээр шинэ код авах →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs font-bold text-amber-950/85">
                      Зөвхөн өөрийн нэрээ бичээд 4 оронтой нууц код шууд аваарай!
                    </p>
                    <form
                      onSubmit={handleSelfRegister}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                    >
                      <input
                        type="text"
                        maxLength={40}
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        placeholder="Өөрийн нэр (ж.нь: Анужин)"
                        className="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-amber-200 bg-white text-sm font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={authSaving}
                        className="px-6 min-h-[48px] rounded-xl bg-emerald-500 border-b-4 border-emerald-700 text-white hover:bg-emerald-600 font-display font-black text-base transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
                      >
                        {authSaving ? 'Үүсгэж...' : 'Нууц код авах ✨'}
                      </button>
                    </form>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setAuthError('');
                        setShowQuickRegister(false);
                      }}
                      className="text-xs font-extrabold text-amber-900 hover:underline cursor-pointer"
                    >
                      ← Буцаад нууц кодоор нэвтрэх
                    </button>
                  </div>
                )}

                {authError && (
                  <p className="text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-xl px-3 py-2">
                    {authError}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-sky-50 border-2 border-emerald-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-emerald-950">
                    <span className="text-xl" aria-hidden="true">
                      {getAvatarById(progress.avatarId).emoji}
                    </span>
                    <UserCheck className="w-4 h-4 text-emerald-600 shrink-0 hidden sm:block" />
                    <span>
                      Сайн уу,{' '}
                      <strong className="font-display font-black">
                        {progress.studentName}
                      </strong>
                      !
                    </span>
                    {calculateDailyStreak(progress.activeDays) > 0 && (
                      <span className="text-xs font-extrabold text-orange-600 tabular-nums">
                        · 🔥 {calculateDailyStreak(progress.activeDays)} өдөр
                      </span>
                    )}
                    {progress.studentCode && (
                      <span className="text-xs font-bold text-emerald-800 tabular-nums">
                        · Нууц код: {progress.studentCode}
                      </span>
                    )}
                    <span className="hidden lg:inline-flex items-center gap-1 text-xs text-emerald-700">
                      <Sparkles className="w-3.5 h-3.5" />
                      {syncNotice || 'Өнөөдөр аль хүрдийг цээжлэх вэ?'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleStudentSignOut}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-rose-700 cursor-pointer shrink-0 bg-white px-3 py-1.5 rounded-lg border border-emerald-200"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Гарах / Солих</span>
                  </button>
                </div>

                {issuedCodesBanner && (
                  <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl px-4 py-2.5 text-xs sm:text-sm text-sky-950 flex flex-wrap items-center justify-between gap-2 animate-pop">
                    <span>
                      🎉 Чиний шинэ нууц код: <strong>{issuedCodesBanner.studentCode}</strong> (Дараа энэ кодоороо шууд орно!) ·{' '}
                      <strong>Эцэг эхийн код: {issuedCodesBanner.parentCode}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIssuedCodesBanner(null)}
                      className="text-xs font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      Ойлголоо
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5-Mode Navigation Bar */}
          <nav
            aria-label="Горим сонгох"
            className="max-w-5xl mx-auto grid grid-cols-2 sm:grid-cols-5 gap-2 p-1.5 bg-sky-100/90 border-2 border-sky-200 rounded-2xl"
          >
            <button
              type="button"
              onClick={() => handleSwitchMode('learn')}
              className={`flex items-center justify-center gap-1.5 min-h-[52px] px-2.5 py-2.5 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap border-b-4 active:translate-y-0.5 ${
                mode === 'learn'
                  ? 'bg-sky-500 border-sky-700 text-white shadow-sm'
                  : 'bg-white/80 border-transparent text-slate-700 hover:bg-white'
              }`}
              aria-current={mode === 'learn' ? 'page' : undefined}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span className="truncate">Хүрд харах</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('practice')}
              className={`flex items-center justify-center gap-1.5 min-h-[52px] px-2.5 py-2.5 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap border-b-4 active:translate-y-0.5 ${
                mode === 'practice'
                  ? 'bg-emerald-500 border-emerald-700 text-white shadow-sm'
                  : 'bg-white/80 border-transparent text-slate-700 hover:bg-white'
              }`}
              aria-current={mode === 'practice' ? 'page' : undefined}
            >
              <Pencil className="w-4 h-4 shrink-0" />
              <span className="truncate">Дасгал ажиллах</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('word')}
              className={`flex items-center justify-center gap-1.5 min-h-[52px] px-2.5 py-2.5 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap border-b-4 active:translate-y-0.5 ${
                mode === 'word'
                  ? 'bg-indigo-500 border-indigo-700 text-white shadow-sm'
                  : 'bg-white/80 border-transparent text-slate-700 hover:bg-white'
              }`}
              aria-current={mode === 'word' ? 'page' : undefined}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate">Өгүүлбэртэй</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('games')}
              className={`flex items-center justify-center gap-1.5 min-h-[52px] px-2.5 py-2.5 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap border-b-4 active:translate-y-0.5 ${
                mode === 'games'
                  ? 'bg-rose-500 border-rose-700 text-white shadow-sm'
                  : 'bg-white/80 border-transparent text-slate-700 hover:bg-white'
              }`}
              aria-current={mode === 'games' ? 'page' : undefined}
            >
              <Gamepad2 className="w-4 h-4 shrink-0" />
              <span className="truncate">Тоглоом ба Баг</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('quiz')}
              className={`col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 min-h-[52px] px-2.5 py-2.5 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap border-b-4 active:translate-y-0.5 ${
                mode === 'quiz'
                  ? 'bg-amber-400 border-amber-600 text-slate-900 shadow-sm'
                  : 'bg-white/80 border-transparent text-slate-700 hover:bg-white'
              }`}
              aria-current={mode === 'quiz' ? 'page' : undefined}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span className="truncate">Хурдны тэмцээн</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {/* Unseen Teacher / Parent Star Gift Celebration Banner */}
        {(() => {
          const unseen = progress.starGifts.filter(
            (g) => !progress.seenGiftIds.includes(g.id)
          );
          if (unseen.length === 0) return null;
          const latest = unseen[0];
          const extraCount = unseen.length - 1;
          return (
            <div className="bg-gradient-to-r from-amber-100 via-yellow-50 to-rose-50 border-2 border-amber-300 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs animate-pop">
              <div className="flex items-center gap-2.5 text-sm font-bold text-amber-950">
                <span className="text-xl" aria-hidden="true">
                  🎁
                </span>
                <span>
                  {latest.fromRole === 'teacher' ? '👩‍🏫 Багш' : '👨‍👩‍👧 Эцэг эх'}{' '}
                  чамд <strong className="text-amber-700">+{latest.stars} ⭐</strong>{' '}
                  бэлэглэлээ: “{latest.note}”
                  {extraCount > 0 ? ` (мөн +${extraCount} урамшуулал)` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleDismissGifts}
                className="px-3.5 py-1.5 rounded-xl bg-amber-400 border-b-2 border-amber-600 text-slate-950 font-display font-extrabold text-xs hover:bg-amber-300 cursor-pointer shrink-0"
              >
                Баярлалаа ⭐
              </button>
            </div>
          );
        })()}

        {/* Daily Assignment, Tricky Facts & Wish Tree Star Spotlight Strip */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Daily Homework & Mistake Quick Launch */}
          {hasLeftHomeCard && (
            <div className="lg:col-span-6 bg-white/95 border-2 border-sky-100 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                {classOverview?.dailyAssignment &&
                classOverview.dailyAssignment.tables.length > 0 ? (
                  <>
                    <div className="text-xs font-extrabold text-indigo-700">
                      📌 Өнөөдрийн багшийн даалгавар
                    </div>
                    <div className="font-display font-black text-sm sm:text-base text-slate-900">
                      {classOverview.dailyAssignment.title}
                    </div>
                    {(() => {
                      const assign = classOverview.dailyAssignment!;
                      const goal = Math.max(5, assign.tables.length * 5);
                      const matched =
                        progress.assignmentProgress?.assignmentUpdatedAt ===
                        assign.updatedAt;
                      const doneCount = matched
                        ? progress.assignmentProgress!.correctCount
                        : 0;
                      const isDone = doneCount >= goal;
                      return (
                        <div
                          className={`text-xs font-bold tabular-nums ${
                            isDone ? 'text-emerald-700' : 'text-slate-600'
                          }`}
                        >
                          {isDone
                            ? `✅ Гүйцэтгэсэн (${doneCount}/${goal} бодлого)`
                            : `Явц: ${doneCount}/${goal} зөв бодлого`}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <>
                    <div className="text-xs font-extrabold text-rose-700">
                      🛠️ Алдсан бодлогоо засаж бодох
                    </div>
                    <div className="font-display font-black text-sm sm:text-base text-slate-900">
                      Алдсан хүрдийн бодлогоо дахиж засаад сайн цээжлээрэй!
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {classOverview?.dailyAssignment &&
                  classOverview.dailyAssignment.tables.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleStartPracticeSpecial('assigned')}
                      className="px-3.5 py-2 rounded-xl bg-indigo-500 border-b-[3px] border-indigo-700 text-white font-display font-extrabold text-xs sm:text-sm hover:bg-indigo-600 cursor-pointer whitespace-nowrap"
                    >
                      Даалгавар хийх →
                    </button>
                  )}
                {Object.values(progress.mistakeCounts).filter((c) => c > 0)
                  .length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartPracticeSpecial('mistakes')}
                    className="px-3.5 py-2 rounded-xl bg-rose-500 border-b-[3px] border-rose-700 text-white font-display font-extrabold text-xs sm:text-sm hover:bg-rose-600 cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    🛠️ Алдаагаа засах (
                    {
                      Object.values(progress.mistakeCounts).filter((c) => c > 0)
                        .length
                    }
                    )
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Wish Christmas Tree Topper Spotlight & Class Goal */}
          <div
            className={`${
              hasLeftHomeCard ? 'lg:col-span-6' : 'lg:col-span-12'
            } bg-gradient-to-r from-[#0F2447] via-[#15315E] to-[#1A3B6E] border-2 border-slate-800 rounded-2xl p-3.5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {/* Miniature Festive Tree with Glowing Star Topper */}
              <button
                type="button"
                onClick={() => {
                  sound.playCelebrate();
                  setIsWishTreeOpen(true);
                }}
                aria-label="Хүслийн сүлд мод харах"
                className="w-14 h-16 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 hover:bg-white/15 transition-colors cursor-pointer"
              >
                <svg viewBox="0 0 64 72" className="w-12 h-14">
                  <polygon
                    points="32,20 12,44 52,44"
                    fill="#16A34A"
                  />
                  <polygon
                    points="32,32 8,58 56,58"
                    fill="#15803D"
                  />
                  <rect x="27" y="58" width="10" height="10" rx="2" fill="#92400E" />
                  <polygon
                    points="32,3 35,11 44,12 37,18 39,26 32,22 25,26 27,18 20,12 29,11"
                    fill="#FBBF24"
                    stroke="#FEF3C7"
                    strokeWidth="1.5"
                  />
                  <circle cx="24" cy="40" r="2.3" fill="#FB7185" />
                  <circle cx="40" cy="42" r="2.3" fill="#38BDF8" />
                  <circle cx="20" cy="52" r="2.5" fill="#FDE047" />
                  <circle cx="33" cy="50" r="2.5" fill="#A855F7" />
                  <circle cx="45" cy="53" r="2.5" fill="#34D399" />
                </svg>
              </button>

              <div className="min-w-0 space-y-1 flex-1">
                <div className="text-[11px] font-bold text-amber-200 tracking-wide">
                  🎄 ХҮСЛИЙН СҮЛД МОДНЫ ОРОЙН ОД
                </div>
                {wishTreeTopper ? (
                  <div className="font-display font-black text-sm sm:text-base text-white flex flex-wrap items-center gap-1.5">
                    <span className="text-amber-300">🌟</span>
                    <span>{getAvatarById(wishTreeTopper.avatarId).emoji}</span>
                    <span className="truncate">{wishTreeTopper.name}</span>
                    <span className="text-amber-300 tabular-nums text-xs sm:text-sm font-extrabold">
                      · {wishTreeTopper.totalStarsEarned} ⭐
                    </span>
                  </div>
                ) : (
                  <div className="font-display font-bold text-xs sm:text-sm text-sky-100">
                    Хамгийн олон одтой сурагчийн нэр оройн од болно! ⭐
                  </div>
                )}
                <div className="flex items-center gap-2 text-[11px] text-sky-200 tabular-nums">
                  <span>
                    Ангийн зорилго: {effectiveClassStars}/
                    {classOverview?.classStarGoal || 500} ⭐
                  </span>
                  {wishTreeStudents.length > 1 && (
                    <span>· {wishTreeStudents.length} сурагч одоор гэрэлтэж байна</span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                sound.playCelebrate();
                setIsWishTreeOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 hover:bg-amber-300 font-display font-extrabold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
            >
              Мод харах 🎄
            </button>
          </div>
        </section>

        {mode === 'learn' && (
          <LearnMode
            completedTables={progress.completedTables}
            verifiedTables={progress.verifiedTables}
            muted={progress.muted}
            onToggleCompleteTable={handleToggleCompleteTable}
            onPracticeTable={handleJumpToPracticeTable}
            onStartTableExam={(num) => setExamTableNum(num)}
          />
        )}

        {(mode === 'practice' || mode === 'word') && (
          <PracticeMode
            key={`practice-${mode}-${practiceTargetTable ?? practiceInitialMode ?? 'default'}`}
            initialTable={practiceTargetTable}
            initialMode={practiceInitialMode}
            initialStyle={mode === 'word' ? 'word' : 'product'}
            completedTables={progress.completedTables}
            tableCorrectCounts={progress.tableCorrectCounts}
            missionCompletions={progress.missionCompletions}
            mistakeCounts={progress.mistakeCounts}
            dailyAssignment={classOverview?.dailyAssignment ?? null}
            totalStarsEarned={progress.totalStarsEarned}
            muted={progress.muted}
            onRecordAnswer={handleRecordPracticeAnswer}
            onEarnStars={handleEarnStars}
          />
        )}

        {mode === 'games' && <GamesMode onEarnStars={handleEarnStars} />}

        {mode === 'quiz' && (
          <QuizMode
            highScore={progress.quizHighScore}
            bestStreak={progress.quizBestStreak}
            onFinishQuiz={handleFinishQuiz}
            onRecordMistake={handleRecordQuizMistake}
            onFixMistake={handleFixMistakeFact}
            onPracticeAllMistakes={() => handleStartPracticeSpecial('mistakes')}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="py-5 text-center text-xs text-slate-500">
        2а анги · Өдөр бүр бага багаар давтаад хүрдний аварга болоорой! 🌟
      </footer>

      {/* Progress & Badges Modal */}
      <BadgesModal
        isOpen={isBadgesOpen}
        onClose={() => setIsBadgesOpen(false)}
        progress={progress}
        onSelectAvatar={handleSelectAvatar}
        onResetProgress={handleResetProgress}
      />

      {/* Teacher Dashboard Modal */}
      <TeacherDashboard
        isOpen={isTeacherOpen}
        onClose={() => setIsTeacherOpen(false)}
        teacherToken={teacherToken}
        onSetTeacherToken={setTeacherToken}
        onRosterUpdated={fetchClassOverview}
      />

      {/* Wish Christmas Tree Modal */}
      <WishTreeModal
        isOpen={isWishTreeOpen}
        onClose={() => setIsWishTreeOpen(false)}
        students={wishTreeStudents}
        classTotalStars={effectiveClassStars}
        classStarGoal={classOverview?.classStarGoal || 500}
        currentStudentId={progress.studentId || (progress.totalStarsEarned > 0 ? 'local-student' : null)}
        currentStudentName={progress.studentName}
        currentStudentStars={progress.totalStarsEarned}
        currentWishNote={progress.wishNote || ''}
        verifiedTablesCount={progress.verifiedTables.length}
        onSaveWishNote={handleSaveWishNote}
      />

      {/* Parent Progress Report Modal */}
      <ParentReportModal
        isOpen={isParentOpen}
        onClose={() => setIsParentOpen(false)}
        parentToken={parentToken}
        onSetParentToken={setParentToken}
      />

      {/* Official 10/10 Table Verification Exam Modal */}
      <TableExamModal
        isOpen={examTableNum !== null}
        tableNum={examTableNum}
        alreadyVerified={
          examTableNum !== null && progress.verifiedTables.includes(examTableNum)
        }
        onClose={() => setExamTableNum(null)}
        onCompleteExam={handleCompleteTableExam}
        onRecordMistake={(a, b, given, expected) => {
          handleRecordPracticeAnswer(a, b, false, {
            wrongGiven: given,
            expectedAnswer: expected,
            taskKey: `table:${a}`,
            taskLabel: `🎓 ${a}-ийн хүрдний шалгалт`,
          });
        }}
        onFixMistake={handleFixMistakeFact}
      />
    </div>
  );
}
