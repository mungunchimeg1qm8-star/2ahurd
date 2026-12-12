import React, { useState, useCallback, useEffect } from 'react';
import { cloudFetch as fetch } from '../services/classroomCloud';
import {
  X,
  HeartHandshake,
  CheckCircle2,
  BookOpen,
  Clock,
  RefreshCw,
  Copy,
  Check,
  KeyRound,
  LogOut,
  Star,
  Target,
  History,
  Flame,
} from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  STAR_MISSIONS,
  TABLE_THEMES,
  getAvatarById,
} from '../data/tables';
import {
  DailyAssignment,
  calculateDailyStreak,
  getRecent7Days,
} from '../utils/storage';
import { sound } from '../utils/sound';

interface ActivityItem {
  id: string;
  text: string;
  timestamp: string;
}

interface StarGiftItem {
  id: string;
  fromRole: 'teacher' | 'parent';
  stars: number;
  note: string;
  timestamp: string;
}

interface ParentReportData {
  id: string;
  name: string;
  avatarId?: string;
  parentLogin: string | null;
  hasParentPassword: boolean;
  completedTables: number[];
  tableCorrectCounts: Record<string, number>;
  missionCompletions?: Record<string, number>;
  mistakeCounts?: Record<string, number>;
  activeDays?: string[];
  quizHighScore: number;
  quizBestStreak: number;
  totalCorrectAnswers: number;
  earnedStars?: number;
  teacherStars?: number;
  parentStars?: number;
  totalStarsEarned: number;
  starGifts?: StarGiftItem[];
  gamesPlayed?: number;
  lastActivity: string;
  recentActivities?: ActivityItem[];
  dailyAssignment?: DailyAssignment | null;
  updatedAt: string;
}

interface ParentReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  parentToken: string | null;
  onSetParentToken: (token: string | null) => void;
}

function formatDateMn(iso: string): string {
  try {
    return new Date(iso).toLocaleString('mn-MN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ParentReportModal: React.FC<ParentReportModalProps> = ({
  isOpen,
  onClose,
  parentToken,
  onSetParentToken,
}) => {
  const [authTab, setAuthTab] = useState<'password' | 'code'>('code');
  const [identifierInput, setIdentifierInput] = useState<string>('');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [codeInput, setCodeInput] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [report, setReport] = useState<ParentReportData | null>(null);
  const [loadingReport, setLoadingReport] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  const [isSettingCreds, setIsSettingCreds] = useState<boolean>(false);
  const [setupIdentifier, setSetupIdentifier] = useState<string>('');
  const [setupPassword, setSetupPassword] = useState<string>('');
  const [setupSaving, setSetupSaving] = useState<boolean>(false);
  const [setupMsg, setSetupMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [giftStars, setGiftStars] = useState<number>(2);
  const [giftNote, setGiftNote] = useState<string>('');
  const [giftSaving, setGiftSaving] = useState<boolean>(false);
  const [giftFeedback, setGiftFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const refreshReport = useCallback(async () => {
    if (!parentToken) return;
    setLoadingReport(true);
    try {
      const res = await fetch('/api/parent/report', {
        headers: {
          Authorization: `Bearer ${parentToken}`,
        },
      });
      if (res.status === 401) {
        onSetParentToken(null);
        setReport(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул кодоо дахин оруулна уу.');
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { report?: ParentReportData };
        if (data.report) {
          setReport(data.report);
        }
      }
    } catch {
      // Ignore transient network error
    } finally {
      setLoadingReport(false);
    }
  }, [parentToken, onSetParentToken]);

  useEffect(() => {
    if (isOpen && parentToken) {
      refreshReport();
    }
  }, [isOpen, parentToken, refreshReport]);

  if (!isOpen) return null;

  const handleParentPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedId = identifierInput.trim();
    const cleanedPw = passwordInput.trim();
    if (cleanedId.length < 2 || cleanedPw.length < 4) {
      setAuthError(
        'Утасны дугаар (эсвэл нэвтрэх нэр) болон 4+ тэмдэгттэй нууц үгээ оруулна уу.'
      );
      return;
    }

    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/parent/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: cleanedId, password: cleanedPw }),
      });
      const data = (await res.json()) as {
        token?: string;
        parentToken?: string;
        report?: ParentReportData;
        error?: string;
      };
      const sessionToken = data.token || data.parentToken;
      if (!res.ok || !sessionToken || !data.report) {
        setAuthError(
          data.error || 'Утасны дугаар/нэвтрэх нэр эсвэл нууц үг буруу байна.'
        );
        return;
      }
      sound.playCorrect();
      setIdentifierInput('');
      setPasswordInput('');
      onSetParentToken(sessionToken);
      setReport(data.report);
      setIsSettingCreds(false);
      setSetupMsg(null);
    } catch {
      setAuthError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleParentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.replace(/[\s-]+/g, '').trim();
    if (!/^\d{4,8}$/.test(cleaned)) {
      setAuthError('Багшаас өгсөн 5 оронтой эцэг эхийн кодоо оруулна уу.');
      return;
    }

    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/parent/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = (await res.json()) as {
        token?: string;
        parentToken?: string;
        report?: ParentReportData;
        error?: string;
      };
      const sessionToken = data.token || data.parentToken;
      if (!res.ok || !sessionToken || !data.report) {
        setAuthError(data.error || 'Эцэг эхийн код буруу байна.');
        return;
      }
      sound.playCorrect();
      setCodeInput('');
      onSetParentToken(sessionToken);
      setReport(data.report);
      setIsSettingCreds(false);
      setSetupIdentifier(data.report.parentLogin || '');
      setSetupMsg(null);
    } catch {
      setAuthError('Сервертэй холбогдож чадсангүй.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveParentCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentToken) return;
    const cleanedId = setupIdentifier.trim();
    const cleanedPw = setupPassword.trim();
    if (cleanedId.length < 2 || cleanedPw.length < 4) {
      setSetupMsg({
        type: 'error',
        text: 'Утасны дугаар (эсвэл нэвтрэх нэр) 2+, нууц үг 4+ тэмдэгттэй байна.',
      });
      return;
    }

    setSetupSaving(true);
    setSetupMsg(null);
    try {
      const res = await fetch('/api/parent/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${parentToken}`,
        },
        body: JSON.stringify({ identifier: cleanedId, password: cleanedPw }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        report?: ParentReportData;
        error?: string;
      };
      if (res.status === 401) {
        onSetParentToken(null);
        setReport(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok || !data.ok || !data.report) {
        setSetupMsg({
          type: 'error',
          text: data.error || 'Хадгалахад алдаа гарлаа.',
        });
        return;
      }
      sound.playCorrect();
      setReport(data.report);
      setSetupPassword('');
      setSetupMsg({
        type: 'success',
        text: `Амжилттай! Дараа нь "${data.report.parentLogin || cleanedId}" ба нууц үгээрээ шууд нэвтэрч болно.`,
      });
    } catch {
      setSetupMsg({
        type: 'error',
        text: 'Сервертэй холбогдож чадсангүй.',
      });
    } finally {
      setSetupSaving(false);
    }
  };

  const handleGiveParentStars = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentToken || !report) return;
    setGiftSaving(true);
    setGiftFeedback(null);
    try {
      const res = await fetch('/api/parent/award-stars', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${parentToken}`,
        },
        body: JSON.stringify({
          stars: giftStars,
          note: giftNote.trim(),
        }),
      });
      const data = (await res.json()) as {
        report?: ParentReportData;
        error?: string;
      };
      if (res.status === 401) {
        onSetParentToken(null);
        setReport(null);
        setAuthError('Нэвтрэх хугацаа дууссан тул дахин нэвтэрнэ үү.');
        return;
      }
      if (!res.ok || !data.report) {
        setGiftFeedback({
          type: 'error',
          text: data.error || 'Од өгөхөд алдаа гарлаа.',
        });
        return;
      }
      sound.playCelebrate();
      setReport(data.report);
      setGiftNote('');
      setGiftFeedback({
        type: 'success',
        text: `${data.report.name} хүүхэддээ +${giftStars} ⭐ урамшуулал амжилттай илгээлээ!`,
      });
    } catch {
      setGiftFeedback({
        type: 'error',
        text: 'Сервертэй холбогдож чадсангүй.',
      });
    } finally {
      setGiftSaving(false);
    }
  };

  const handleCopySummary = async () => {
    if (!report) return;
    sound.playPop();
    const masteredText =
      report.completedTables.length > 0
        ? report.completedTables.map((n) => `${n}-ийн хүрд`).join(', ')
        : 'Одоогоор цээжилсэн хүрд алга';
    const missionsDoneCount = STAR_MISSIONS.filter(
      (m) => (report.missionCompletions?.[m.id] || 0) > 0
    ).length;
    const text = `🌟 2а анги — ${report.name}\n✅ Цээжилсэн хүрд (${report.completedTables.length}/10): ${masteredText}\n🎯 Даалгавар биелэлт: ${missionsDoneCount}/${STAR_MISSIONS.length} төрөл\n✏️ Нийт зөв бодлого: ${report.totalCorrectAnswers}\n🏆 Хурдны тэмцээний дээд оноо: ${report.quizHighScore} (${report.totalStarsEarned} ⭐)`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      // Ignore
    }
  };

  const remainingCoreTables = report
    ? CORE_TABLES.filter((n) => !report.completedTables.includes(n))
    : [];

  const masteryPercent = report
    ? Math.round((report.completedTables.length / ALL_TABLES.length) * 100)
    : 0;

  const missionMap = report?.missionCompletions || {};
  const completedMissionTypes = STAR_MISSIONS.filter(
    (m) => (missionMap[m.id] || 0) > 0
  ).length;
  const totalMissionRuns = STAR_MISSIONS.reduce(
    (sum, m) => sum + (missionMap[m.id] || 0),
    0
  );

  const evalStatus = (() => {
    if (!report) {
      return { label: '⏳ Эхлээгүй', toneClass: 'text-slate-500' };
    }
    if (report.completedTables.length >= 8 || report.quizHighScore >= 15) {
      return { label: '🏆 Тэргүүлэгч', toneClass: 'text-emerald-700' };
    }
    const started =
      report.completedTables.length > 0 ||
      report.totalCorrectAnswers > 0 ||
      (report.gamesPlayed ?? 0) > 0 ||
      totalMissionRuns > 0 ||
      Object.values(report.tableCorrectCounts || {}).some((c) => c > 0);
    if (started) {
      return {
        label:
          report.completedTables.length >= 3
            ? '🌱 Ахиц сайн'
            : '📌 Давтаж буй',
        toneClass: 'text-sky-700',
      };
    }
    return { label: '⏳ Эхлээгүй', toneClass: 'text-slate-500' };
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parent-report-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 animate-pop">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <HeartHandshake className="w-6 h-6" />
            </span>
            <div>
              <h2
                id="parent-report-title"
                className="font-display text-2xl font-black text-slate-900 leading-tight"
              >
                Эцэг эхийн булан
              </h2>
              <p className="text-sm text-slate-500">
                Эцэг эхийн тусгай кодоор хүүхдийнхээ цээжилсэн хүрдийг шалгах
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

        {/* Login Gate */}
        {!parentToken || !report ? (
          <div className="max-w-md mx-auto py-4">
            <div className="bg-gradient-to-b from-rose-50 to-amber-50/60 border-2 border-rose-200 rounded-3xl p-6 text-center">
              <div className="w-14 h-14 rounded-2xl bg-white border border-rose-200 flex items-center justify-center mx-auto mb-3 text-rose-500 shadow-xs">
                <KeyRound className="w-7 h-7" />
              </div>
              <h3 className="font-display text-xl font-extrabold text-slate-900 mb-1">
                Эцэг эх нэвтрэх
              </h3>
              <p className="text-sm text-slate-600 mb-4">
                Утасны дугаар, нууц үгээрээ эсвэл багшаас өгсөн 5 оронтой кодоор орж хүүхдийнхээ ахицыг харна уу.
              </p>

              {/* Auth Tabs */}
              <div className="grid grid-cols-2 gap-1.5 bg-rose-100/80 p-1 rounded-xl mb-4">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setAuthError('');
                    setAuthTab('password');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-display font-extrabold transition-colors cursor-pointer ${
                    authTab === 'password'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-rose-900/80 hover:text-slate-900'
                  }`}
                >
                  📱 Утас / Нууц үг
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setAuthError('');
                    setAuthTab('code');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-display font-extrabold transition-colors cursor-pointer ${
                    authTab === 'code'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-rose-900/80 hover:text-slate-900'
                  }`}
                >
                  🎫 5 оронтой код
                </button>
              </div>

              {authTab === 'password' ? (
                <form
                  onSubmit={handleParentPasswordLogin}
                  className="space-y-3 text-left"
                >
                  <div>
                    <label
                      htmlFor="parent-identifier-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Утасны дугаар эсвэл нэвтрэх нэр
                    </label>
                    <input
                      id="parent-identifier-input"
                      type="text"
                      maxLength={40}
                      value={identifierInput}
                      onChange={(e) => setIdentifierInput(e.target.value)}
                      placeholder="Утасны дугаар (ж.нь: 99112233)"
                      className="w-full min-h-[46px] px-4 rounded-xl border-2 border-rose-200 bg-white text-sm font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="parent-password-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Нууц үг
                    </label>
                    <input
                      id="parent-password-input"
                      type="password"
                      maxLength={64}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Багшийн өгсөн нууц үг эсвэл утас"
                      className="w-full min-h-[46px] px-4 rounded-xl border-2 border-rose-200 bg-white text-sm font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  {authError && (
                    <p className="text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-xl px-3 py-2">
                      {authError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full min-h-[48px] rounded-xl bg-rose-500 border-b-4 border-rose-700 text-white font-display font-extrabold text-base hover:bg-rose-600 disabled:opacity-60 transition-colors cursor-pointer active:translate-y-0.5"
                  >
                    {authLoading ? 'Шалгаж байна...' : 'Нэвтрэх'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleParentLogin} className="space-y-3 text-left">
                  <div>
                    <label
                      htmlFor="parent-code-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Багшаас өгсөн 5 оронтой код
                    </label>
                    <input
                      id="parent-code-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      placeholder="Жишээ нь: 83920"
                      className="w-full min-h-[48px] px-4 rounded-xl border-2 border-rose-200 bg-white font-display text-xl font-black text-center tracking-widest text-slate-900 tabular-nums focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  {authError && (
                    <p className="text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-xl px-3 py-2">
                      {authError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full min-h-[48px] rounded-xl bg-rose-500 border-b-4 border-rose-700 text-white font-display font-extrabold text-base hover:bg-rose-600 disabled:opacity-60 transition-colors cursor-pointer active:translate-y-0.5"
                  >
                    {authLoading ? 'Шалгаж байна...' : 'Хүүхдийн тайлан харах'}
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Student Header & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-sky-50 to-indigo-50 border border-sky-200 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <span className="w-12 h-12 rounded-2xl bg-white border border-sky-200 flex items-center justify-center text-2xl shrink-0">
                  {getAvatarById(report.avatarId).emoji}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold mb-0.5">
                    <span className="text-sky-700">2а ангийн сурагч</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className={`font-extrabold ${evalStatus.toneClass}`}>
                      {evalStatus.label}
                    </span>
                  </div>
                  <h3 className="font-display text-2xl font-black text-slate-900">
                    {report.name}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Сүүлийн идэвх: {report.lastActivity} · {formatDateMn(report.updatedAt)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setSetupIdentifier(report.parentLogin || '');
                    setSetupPassword('');
                    setSetupMsg(null);
                    setIsSettingCreds((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    !report.hasParentPassword
                      ? 'bg-amber-100 border-amber-300 text-amber-950 hover:bg-amber-200'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {report.hasParentPassword
                      ? 'Утас / Нууц үг солих'
                      : 'Утас, нууц үг тохируулах'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={refreshReport}
                  disabled={loadingReport}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`}
                  />
                  <span>Шинэчлэх</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopySummary}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    copiedSummary
                      ? 'bg-emerald-500 text-white'
                      : 'bg-sky-500 text-white hover:bg-sky-600'
                  }`}
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Хуулагдлаа!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Тайлан хуулах</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    onSetParentToken(null);
                    setReport(null);
                    setIsSettingCreds(false);
                    setAuthError('');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Гарах</span>
                </button>
              </div>
            </div>

            {/* Inline Parent Phone/Username & Password Setup */}
            {isSettingCreds && (
              <form
                onSubmit={handleSaveParentCredentials}
                className="bg-amber-50/70 border-2 border-amber-200 rounded-2xl p-4 space-y-2.5 animate-pop"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-amber-950">
                    📱 Дараа нь кодоо цээжлэхгүйгээр утасны дугаар ба нууц үгээрээ шууд нэвтэрдэг болох:
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSettingCreds(false)}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                  >
                    Хаах
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={40}
                    value={setupIdentifier}
                    onChange={(e) => setSetupIdentifier(e.target.value)}
                    placeholder="Таны утасны дугаар эсвэл нэвтрэх нэр"
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                  />
                  <input
                    type="password"
                    maxLength={64}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Нууц үг (4+ тэмдэгт)"
                    className="sm:w-48 min-h-[42px] px-3.5 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-slate-900 focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={setupSaving}
                    className="px-5 min-h-[42px] rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-900 hover:bg-amber-300 font-display font-extrabold text-sm cursor-pointer whitespace-nowrap"
                  >
                    {setupSaving ? 'Хадгалж...' : 'Хадгалах'}
                  </button>
                </div>

                {setupMsg && (
                  <p
                    className={`text-xs font-semibold px-3 py-2 rounded-xl border ${
                      setupMsg.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {setupMsg.text}
                  </p>
                )}
              </form>
            )}

            {/* Progress Bar & Stats */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-display font-extrabold text-slate-800">
                  Нийт хүрд цээжилсэн байдал
                </span>
                <span className="font-display font-black text-emerald-700 tabular-nums">
                  {report.completedTables.length}/10 ({masteryPercent}%)
                </span>
              </div>
              <div className="w-full h-3.5 bg-white border border-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 origin-left transition-transform duration-300"
                  style={{ transform: `scaleX(${masteryPercent / 100})` }}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Зөв бодлого
                  </div>
                  <div className="font-display text-xl font-black text-slate-900 tabular-nums">
                    {report.totalCorrectAnswers}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Даалгавар биелэлт
                  </div>
                  <div className="font-display text-xl font-black text-emerald-700 tabular-nums">
                    {completedMissionTypes}/{STAR_MISSIONS.length}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-400 tabular-nums">
                    Нийт {totalMissionRuns} удаа
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Тэмцээний дээд оноо
                  </div>
                  <div className="font-display text-xl font-black text-sky-700 tabular-nums">
                    {report.quizHighScore}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-400 tabular-nums">
                    {report.gamesPlayed ?? 0} удаа тоглосон
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Цуглуулсан од
                  </div>
                  <div className="font-display text-xl font-black text-amber-600 tabular-nums">
                    {report.totalStarsEarned} ⭐
                  </div>
                </div>
              </div>

              {/* Star Source Breakdown */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs font-bold">
                <span className="bg-white border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1 tabular-nums">
                  ✏️ Дасгал, тэмцээн: {report.earnedStars ?? report.totalStarsEarned} ⭐
                </span>
                <span className="bg-white border border-sky-200 text-sky-900 rounded-lg px-2.5 py-1 tabular-nums">
                  👩‍🏫 Багшаас: +{report.teacherStars ?? 0} ⭐
                </span>
                <span className="bg-white border border-rose-200 text-rose-900 rounded-lg px-2.5 py-1 tabular-nums">
                  👨‍👩‍👧 Эцэг эхээс: +{report.parentStars ?? 0} ⭐
                </span>
              </div>
            </div>

            {/* 7-Day Attendance Streak & Teacher's Daily Assignment */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-orange-50/75 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 font-display font-black text-sm text-slate-900 tabular-nums">
                    <Flame className="w-4 h-4 text-orange-500 shrink-0" />
                    <span>
                      {calculateDailyStreak(report.activeDays || []) > 0
                        ? `${calculateDailyStreak(report.activeDays || [])} өдөр дараалан давтсан`
                        : 'Өнөөдөр давтлагаа эхлүүлэх'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Сүүлийн 7 хоногийн ирц
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {getRecent7Days(report.activeDays || []).map((day) => (
                    <div
                      key={day.date}
                      className="flex flex-col items-center gap-0.5"
                      title={day.date}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-black ${
                          day.active
                            ? 'bg-emerald-500 text-white'
                            : 'bg-white border border-amber-200 text-slate-300'
                        }`}
                      >
                        {day.active ? '✓' : '·'}
                      </span>
                      <span className="text-[9px] font-bold text-slate-500">
                        {day.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 flex flex-col justify-center">
                <div className="text-xs font-extrabold text-indigo-800">
                  📌 Багшийн өнөөдрийн даалгавар
                </div>
                {report.dailyAssignment &&
                report.dailyAssignment.tables.length > 0 ? (
                  <>
                    <div className="font-display font-black text-sm text-slate-900 mt-0.5">
                      {report.dailyAssignment.title}
                    </div>
                    <div className="text-[11px] font-semibold text-indigo-700 mt-1 tabular-nums">
                      Оноосон хүрд:{' '}
                      {report.dailyAssignment.tables
                        .map((n) => `${n}-ийн хүрд`)
                        .join(', ')}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-600 mt-1">
                    Өнөөдөр тусгайлан оноосон даалгавар байхгүй байна.
                  </p>
                )}
              </div>
            </div>

            {/* Tricky Facts for Parent to Practice at Home */}
            {(() => {
              const mistakes = Object.entries(report.mistakeCounts || {})
                .filter(([, count]) => count > 0)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6);
              if (mistakes.length === 0) return null;
              return (
                <div className="bg-rose-50/75 border border-rose-200 rounded-2xl p-4 space-y-2">
                  <div className="text-xs font-extrabold text-rose-900">
                    🎯 Гэртээ хамт анхаарч давтах бодлогууд
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mistakes.map(([fact, count]) => {
                      const [aStr, bStr] = fact.split('x');
                      const a = Number(aStr);
                      const b = Number(bStr);
                      return (
                        <span
                          key={fact}
                          className="bg-white border border-rose-200 rounded-xl px-3 py-1 text-xs font-display font-black text-slate-900 tabular-nums"
                        >
                          {a} × {b} = {a * b}{' '}
                          <span className="text-rose-600 font-semibold">
                            ({count} алдсан)
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Parent Star Gifting Card */}
            <form
              onSubmit={handleGiveParentStars}
              className="bg-gradient-to-br from-amber-50 via-yellow-50 to-rose-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                    <Star className="w-5 h-5 fill-white text-white" />
                  </span>
                  <div>
                    <h4 className="font-display text-base font-black text-slate-900">
                      Хүүхэддээ урамшууллын од өгөх
                    </h4>
                    <p className="text-xs text-slate-600">
                      Гэртээ сайн давтсан бол од бэлэглэж урамшуулаарай!
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setGiftStars(val);
                      }}
                      className={`px-3 py-1.5 rounded-xl font-display font-black text-xs sm:text-sm cursor-pointer transition-colors ${
                        giftStars === val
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
                  'Гэртээ сайн давтлаа!',
                  'Мундаг хүүхэд шүү!',
                  'Өнөөдөр их хичээлээ!',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setGiftNote(preset);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    💬 {preset}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={giftNote}
                  onChange={(e) => setGiftNote(e.target.value)}
                  placeholder="Урмын үг бичих (заавал биш)..."
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-amber-300 bg-white text-sm font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={giftSaving}
                  className="px-5 min-h-[42px] rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 hover:bg-amber-300 font-display font-extrabold text-sm cursor-pointer whitespace-nowrap"
                >
                  {giftSaving ? 'Өгч байна...' : `+${giftStars} ⭐ Бэлэглэх`}
                </button>
              </div>

              {giftFeedback && (
                <p
                  className={`text-xs font-semibold px-3 py-2 rounded-xl border ${
                    giftFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {giftFeedback.text}
                </p>
              )}

              {report.starGifts && report.starGifts.length > 0 && (
                <div className="pt-2 border-t border-amber-200/70 space-y-1.5">
                  <div className="text-xs font-extrabold text-amber-950">
                    Сүүлийн бэлэглэсэн одууд:
                  </div>
                  <div className="space-y-1">
                    {report.starGifts.slice(0, 4).map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-2 bg-white/80 border border-amber-200 rounded-xl px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-slate-800">
                          {g.fromRole === 'teacher' ? '👩‍🏫 Багш' : '👨‍👩‍👧 Эцэг эх'}{' '}
                          <strong className="text-amber-700">+{g.stars} ⭐</strong>
                          {g.note ? ` — “${g.note}”` : ''}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {formatDateMn(g.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>

            {/* Completed Practice Missions / Assignments */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h4 className="font-display text-base font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Дасгал даалгаврын биелэлт</span>
                </h4>
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  {completedMissionTypes}/{STAR_MISSIONS.length} төрөл биелүүлсэн
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {STAR_MISSIONS.map((m) => {
                  const count = missionMap[m.id] || 0;
                  const done = count > 0;
                  return (
                    <div
                      key={m.id}
                      className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                        done
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-display font-black text-sm text-slate-900 flex items-center gap-1.5">
                          <span aria-hidden="true">{m.emoji}</span>
                          <span>{m.title}</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{m.desc}</p>
                      </div>

                      {done ? (
                        <div className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 shrink-0 tabular-nums">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{count} удаа хийсэн</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 shrink-0">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Хийгээгүй</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 1-10 Table-by-Table Status */}
            <div>
              <h4 className="font-display text-base font-extrabold text-slate-900 mb-3">
                1–10 хүрд бүрийн гүйцэтгэл
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {ALL_TABLES.map((num) => {
                  const t = TABLE_THEMES[num];
                  const isDone = report.completedTables.includes(num);
                  const count = report.tableCorrectCounts[String(num)] || 0;
                  const inProgress = !isDone && count > 0;

                  return (
                    <div
                      key={num}
                      className={`rounded-2xl border-2 p-3 flex flex-col items-center text-center ${
                        isDone
                          ? 'bg-emerald-50 border-emerald-300'
                          : inProgress
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <span className="text-2xl mb-1" aria-hidden="true">
                        {t.emoji}
                      </span>
                      <div className="font-display font-black text-base text-slate-900 tabular-nums">
                        {num}-ийн хүрд
                      </div>

                      {isDone ? (
                        <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Цээжилсэн</span>
                        </div>
                      ) : inProgress ? (
                        <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-amber-800 tabular-nums">
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Давтсан: {count}/5</span>
                        </div>
                      ) : (
                        <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Эхлээгүй</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recent Exercises & Activity Log */}
            <div>
              <h4 className="font-display text-base font-extrabold text-slate-900 mb-2.5 inline-flex items-center gap-1.5">
                <History className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Сүүлд хийсэн дасгал, үйл ажиллагаа</span>
              </h4>
              {!report.recentActivities || report.recentActivities.length === 0 ? (
                <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3">
                  Одоогоор дасгал, тоглоомын түүх бүртгэгдээгүй байна.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {report.recentActivities.slice(0, 8).map((act) => (
                    <div
                      key={act.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2"
                    >
                      <span className="font-medium">{act.text}</span>
                      <span className="text-slate-400 shrink-0 tabular-nums">
                        {formatDateMn(act.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Parent Advice */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
              <h4 className="font-display text-sm font-extrabold text-amber-950 mb-1">
                💡 Эцэг эхэд өгөх зөвлөмж
              </h4>
              {remainingCoreTables.length === 0 ? (
                <p className="text-sm text-amber-900">
                  Баяр хүргэе! Хүүхэд тань 2–9-ийн үндсэн бүх хүрдийг цээжилсэн байна. Одоо **Хурдны тэмцээн** горимоор хурдаа нэмэгдүүлээрэй! 🎉
                </p>
              ) : (
                <p className="text-sm text-amber-900">
                  Одоо анхаарах хүрдүүд:{' '}
                  <strong>
                    {remainingCoreTables
                      .slice(0, 4)
                      .map((n) => `${n}-ийн хүрд`)
                      .join(', ')}
                    {remainingCoreTables.length > 4 ? ' гэх мэт' : ''}
                  </strong>
                  . Өдөрт 5–10 минут хамтдаа **Хүрд харах** хэсгийн зургаар нь тайлбарлаж давтвал хурдан цээжилнэ.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
