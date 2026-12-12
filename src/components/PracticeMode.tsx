import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  ArrowRight,
  Lightbulb,
  Send,
  CheckCircle2,
  Star,
  Target,
  Volume2,
} from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  ENCOURAGE_MESSAGE,
  PRAISE_MESSAGES,
  STAR_MISSIONS,
  StarMission,
  TABLE_THEMES,
  generateChoices,
  getRandomQuestion,
  pickWordProblemTemplate,
} from '../data/tables';
import { DailyAssignment } from '../utils/storage';
import { sound } from '../utils/sound';
import {
  buildMongolianChantPhrase,
  speakMongolianText,
} from '../utils/speech';

interface PracticeModeProps {
  completedTables: number[];
  tableCorrectCounts: Record<number, number>;
  missionCompletions: Record<string, number>;
  mistakeCounts: Record<string, number>;
  dailyAssignment: DailyAssignment | null;
  totalStarsEarned: number;
  onRecordAnswer: (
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
  ) => boolean;
  onEarnStars: (
    stars: number,
    reason: string,
    completedMissionId?: string
  ) => void;
  initialTable?: number | null;
  initialMode?: 'assigned' | 'mistakes' | null;
  initialStyle?: QuestionStyle;
  freeStarCounter?: number;
  onChangeFreeStarCounter?: (next: number) => void;
  muted?: boolean;
}

type TableFilter = 'core' | 'all' | 'assigned' | 'mistakes' | number;
export type QuestionStyle =
  | 'product'
  | 'missing'
  | 'truefalse'
  | 'compare'
  | 'word'
  | 'division';

interface BuiltProblem {
  style: QuestionStyle;
  a: number;
  b: number;
  answer: number;
  choices: number[];
  // For true/false
  shownProduct: number;
  isStatementTrue: boolean;
  // For compare
  rightA: number;
  rightB: number;
  compareSymbol: '<' | '=' | '>';
  // For word problems
  wordText: string;
  wordEmoji: string;
  wordItemLabel: string;
}

function generateMissingFactorChoices(targetFactor: number): number[] {
  const candidates = new Set<number>([targetFactor]);
  const offsets = [1, -1, 2, -2, 3, -3, 4, -4];
  const shuffled = [...offsets].sort(() => Math.random() - 0.5);
  for (const offset of shuffled) {
    if (candidates.size >= 4) break;
    const val = targetFactor + offset;
    if (val >= 1 && val <= 10) {
      candidates.add(val);
    }
  }
  let fallback = 1;
  while (candidates.size < 4) {
    candidates.add(fallback);
    fallback += 1;
  }
  return Array.from(candidates).sort(() => Math.random() - 0.5);
}

function buildProblem(
  tables: number[],
  style: QuestionStyle,
  prevKey?: string,
  forcedPair?: { a: number; b: number } | null
): BuiltProblem {
  const q = forcedPair
    ? { a: forcedPair.a, b: forcedPair.b, answer: forcedPair.a * forcedPair.b }
    : getRandomQuestion(tables, prevKey);
  const rightQ = getRandomQuestion(tables);

  // For true/false: 50% exact, 50% plausible distractor
  const isStatementTrue = Math.random() < 0.5;
  let shownProduct = q.answer;
  if (!isStatementTrue) {
    const distractors = generateChoices(q.a, q.b).filter((v) => v !== q.answer);
    shownProduct = distractors[0] ?? q.answer + 2;
  }

  // For compare: sometimes make an equal pair for extra thinking!
  let rightA = rightQ.a;
  let rightB = rightQ.b;
  if (Math.random() < 0.25) {
    rightA = q.b;
    rightB = q.a;
  }
  const leftVal = q.a * q.b;
  const rightVal = rightA * rightB;
  const compareSymbol: '<' | '=' | '>' =
    leftVal < rightVal ? '<' : leftVal > rightVal ? '>' : '=';

  const choices =
    style === 'missing' || style === 'division'
      ? generateMissingFactorChoices(q.b)
      : generateChoices(q.a, q.b);

  const wordData = pickWordProblemTemplate(q.a, q.b);

  return {
    style,
    a: q.a,
    b: q.b,
    answer: q.answer,
    choices,
    shownProduct,
    isStatementTrue,
    rightA,
    rightB,
    compareSymbol,
    wordText: wordData.text,
    wordEmoji: wordData.emoji,
    wordItemLabel: wordData.itemLabel,
  };
}

const CHOICE_BLOCK_COLORS = [
  'bg-sky-50 border-sky-200 border-b-sky-300 text-sky-950 hover:bg-sky-100',
  'bg-emerald-50 border-emerald-200 border-b-emerald-300 text-emerald-950 hover:bg-emerald-100',
  'bg-amber-50 border-amber-200 border-b-amber-300 text-amber-950 hover:bg-amber-100',
  'bg-rose-50 border-rose-200 border-b-rose-300 text-rose-950 hover:bg-rose-100',
];

export const PracticeMode: React.FC<PracticeModeProps> = ({
  completedTables,
  tableCorrectCounts,
  missionCompletions,
  mistakeCounts,
  dailyAssignment,
  totalStarsEarned,
  onRecordAnswer,
  onEarnStars,
  initialTable,
  initialMode,
  initialStyle,
  freeStarCounter: controlledFreeStarCounter,
  onChangeFreeStarCounter,
  muted = false,
}) => {
  const activeMistakeEntries = Object.entries(mistakeCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const startingFilter: TableFilter =
    initialMode === 'assigned' &&
    dailyAssignment &&
    dailyAssignment.tables.length > 0
      ? 'assigned'
      : initialMode === 'mistakes' && activeMistakeEntries.length > 0
      ? 'mistakes'
      : typeof initialTable === 'number' &&
        initialTable >= 1 &&
        initialTable <= 10
      ? initialTable
      : 'core';
  const startingStyle: QuestionStyle = initialStyle || 'product';
  const [filter, setFilter] = useState<TableFilter>(startingFilter);
  const [questionStyle, setQuestionStyle] = useState<QuestionStyle>(startingStyle);
  const [activeMission, setActiveMission] = useState<StarMission | null>(null);
  const [missionProgress, setMissionProgress] = useState<number>(0);
  const [localFreeStarCounter, setLocalFreeStarCounter] = useState<number>(0);
  const freeStarCounter =
    typeof controlledFreeStarCounter === 'number'
      ? controlledFreeStarCounter
      : localFreeStarCounter;
  const setFreeStarCounter = (next: number) => {
    const normalized = Math.max(0, Math.floor(next) % 5);
    setLocalFreeStarCounter(normalized);
    onChangeFreeStarCounter?.(normalized);
  };

  const pickMistakePair = (
    mistakesObj: Record<string, number>,
    prevKey?: string
  ): { a: number; b: number } | null => {
    const pairs = Object.entries(mistakesObj).filter(([, c]) => c > 0);
    if (pairs.length === 0) return null;
    const candidates =
      pairs.length > 1 ? pairs.filter(([k]) => k !== prevKey) : pairs;
    const pool = candidates.length > 0 ? candidates : pairs;
    const [pickedKey] = pool[Math.floor(Math.random() * Math.min(pool.length, 6))];
    const parts = pickedKey.split('x');
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (a >= 1 && a <= 10 && b >= 1 && b <= 10) {
      return { a, b };
    }
    return null;
  };

  const getAllowedTables = (
    currentFilter: TableFilter,
    mission: StarMission | null
  ): number[] => {
    if (mission) return mission.tables;
    if (currentFilter === 'assigned') {
      return dailyAssignment?.tables.length ? dailyAssignment.tables : CORE_TABLES;
    }
    if (currentFilter === 'core') return CORE_TABLES;
    if (currentFilter === 'all') return ALL_TABLES;
    if (currentFilter === 'mistakes') return CORE_TABLES;
    return [currentFilter];
  };

  const [problem, setProblem] = useState<BuiltProblem>(() =>
    buildProblem(
      getAllowedTables(startingFilter, null),
      startingStyle,
      undefined,
      startingFilter === 'mistakes' ? pickMistakePair(mistakeCounts) : null
    )
  );
  const [typedAnswer, setTypedAnswer] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [feedbackText, setFeedbackText] = useState<string>('');
  const [wrongPicks, setWrongPicks] = useState<Array<number | string>>([]);
  const [hadWrongOnCurrent, setHadWrongOnCurrent] = useState<boolean>(false);
  const [isCorrectionRetry, setIsCorrectionRetry] = useState<boolean>(
    startingFilter === 'mistakes'
  );
  const [retryQueue, setRetryQueue] = useState<
    Array<{ a: number; b: number; style: QuestionStyle; dueIn: number }>
  >([]);
  const retryQueueRef = useRef<
    Array<{ a: number; b: number; style: QuestionStyle; dueIn: number }>
  >([]);
  const [sessionCorrect, setSessionCorrect] = useState<number>(0);
  const [sessionStreak, setSessionStreak] = useState<number>(0);
  const [showVisualHint, setShowVisualHint] = useState<boolean>(false);
  const [newlyMasteredTable, setNewlyMasteredTable] = useState<number | null>(
    null
  );
  const [starRewardBanner, setStarRewardBanner] = useState<{
    stars: number;
    text: string;
  } | null>(null);

  const timeoutRef = useRef<number | null>(null);

  const pickStyleForMission = (
    mission: StarMission | null,
    fallbackStyle: QuestionStyle
  ): QuestionStyle => {
    if (!mission) return fallbackStyle;
    if (mission.styleMode === 'word') {
      return 'word';
    }
    if (mission.styleMode === 'division') {
      return 'division';
    }
    if (mission.styleMode === 'compare_tf') {
      return Math.random() < 0.5 ? 'truefalse' : 'compare';
    }
    return Math.random() < 0.7 ? 'product' : 'missing';
  };

  const loadNextQuestion = (
    currentFilter: TableFilter,
    currentStyle: QuestionStyle,
    mission: StarMission | null,
    prevKey?: string,
    overrideMistakes?: Record<string, number>
  ) => {
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    // Tick down retryQueue and see if a missed fact is due for re-testing
    const decrementedQueue = retryQueueRef.current.map((item) => ({
      ...item,
      dueIn: item.dueIn - 1,
    }));
    const dueIndex = decrementedQueue.findIndex((item) => item.dueIn <= 0);
    let dueRetryItem: {
      a: number;
      b: number;
      style: QuestionStyle;
      dueIn: number;
    } | null = null;
    let remainingQueue = decrementedQueue;
    if (dueIndex !== -1) {
      dueRetryItem = decrementedQueue[dueIndex];
      remainingQueue = decrementedQueue.filter((_, i) => i !== dueIndex);
    }
    retryQueueRef.current = remainingQueue;
    setRetryQueue(remainingQueue);

    const nextStyle = dueRetryItem
      ? mission
        ? pickStyleForMission(mission, currentStyle)
        : dueRetryItem.style
      : pickStyleForMission(mission, currentStyle);
    const sourceMistakes = overrideMistakes || mistakeCounts;
    const forcedPair = dueRetryItem
      ? { a: dueRetryItem.a, b: dueRetryItem.b }
      : !mission && currentFilter === 'mistakes'
      ? pickMistakePair(sourceMistakes, prevKey)
      : null;
    const effectiveFilter =
      !dueRetryItem && !mission && currentFilter === 'mistakes' && !forcedPair
        ? 'core'
        : currentFilter;
    if (effectiveFilter !== currentFilter) {
      setFilter(effectiveFilter);
    }
    const nextProblem = buildProblem(
      getAllowedTables(effectiveFilter, mission),
      nextStyle,
      prevKey,
      forcedPair
    );
    setProblem(nextProblem);
    setTypedAnswer('');
    setStatus('idle');
    setFeedbackText('');
    setWrongPicks([]);
    setHadWrongOnCurrent(false);
    setIsCorrectionRetry(
      Boolean(dueRetryItem) || (!mission && effectiveFilter === 'mistakes')
    );
    setShowVisualHint(false);
    setNewlyMasteredTable(null);
  };

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleSelectFilter = (nextFilter: TableFilter) => {
    sound.playPop();
    retryQueueRef.current = [];
    setRetryQueue([]);
    setActiveMission(null);
    setMissionProgress(0);
    setStarRewardBanner(null);
    setFilter(nextFilter);
    loadNextQuestion(nextFilter, questionStyle, null);
  };

  const handleSelectStyle = (nextStyle: QuestionStyle) => {
    sound.playPop();
    setActiveMission(null);
    setMissionProgress(0);
    setStarRewardBanner(null);
    setQuestionStyle(nextStyle);
    loadNextQuestion(filter, nextStyle, null);
  };

  const handleStartMission = (mission: StarMission) => {
    sound.playPop();
    retryQueueRef.current = [];
    setRetryQueue([]);
    setActiveMission(mission);
    setMissionProgress(0);
    setStarRewardBanner(null);
    loadNextQuestion(filter, questionStyle, mission);
  };

  const recordCorrectSuccess = () => {
    sound.playCorrect();
    const wasFirstTry = !hadWrongOnCurrent;
    const praise = !wasFirstTry
      ? 'Зөв хариуг оллоо! Удахгүй дахин шалгаж засна шүү!'
      : isCorrectionRetry || filter === 'mistakes'
      ? '🛠️ Зүйтэй! Алдсан бодлогоо амжилттай заслаа!'
      : PRAISE_MESSAGES[Math.floor(Math.random() * PRAISE_MESSAGES.length)];
    setStatus('correct');
    setFeedbackText(praise);
    setSessionCorrect((c) => c + 1);
    setSessionStreak((s) => (wasFirstTry ? s + 1 : s));

    const isAssigned = Boolean(
      dailyAssignment &&
        dailyAssignment.tables.length > 0 &&
        (filter === 'assigned' ||
          (!activeMission && dailyAssignment.tables.includes(problem.a)))
    );
    const justMastered = onRecordAnswer(problem.a, problem.b, true, {
      isAssignedPractice: isAssigned,
      wasFirstTry,
    });
    if (justMastered) {
      setNewlyMasteredTable(problem.a);
    }

    const factKey = `${problem.a}x${problem.b}`;
    const hadMistakeBefore = Object.values(mistakeCounts).some((c) => c > 0);
    const fixedThisFact = (mistakeCounts[factKey] || 0) > 0;
    const updatedMistakesPreview: Record<string, number> = {};
    for (const [k, v] of Object.entries(mistakeCounts)) {
      if (k !== factKey && v > 0) {
        updatedMistakesPreview[k] = v;
      }
    }
    if (filter === 'mistakes' || (fixedThisFact && wasFirstTry)) {
      const cleanedQueue = retryQueueRef.current.filter(
        (item) => !(item.a === problem.a && item.b === problem.b)
      );
      retryQueueRef.current = cleanedQueue;
      setRetryQueue(cleanedQueue);
    }
    const remainingMistakeCount = Object.keys(updatedMistakesPreview).length;
    if (fixedThisFact) {
      setFeedbackText(
        remainingMistakeCount === 0
          ? '🎉 Бүх алдаагаа засаж, алдаагүй боллоо!'
          : `✅ ${problem.a} × ${problem.b} алдаа засагдлаа! (${remainingMistakeCount} алдаа үлдлээ)`
      );
    }
    const clearedAllMistakes =
      hadMistakeBefore &&
      fixedThisFact &&
      remainingMistakeCount === 0;

    if (activeMission) {
      const nextStep = missionProgress + 1;
      if (nextStep >= activeMission.targetCount) {
        sound.playCelebrate();
        onEarnStars(
          activeMission.rewardStars,
          `"${activeMission.title}" даалгавар биелүүлж +${activeMission.rewardStars} ⭐ авлаа`,
          activeMission.id
        );
        setStarRewardBanner({
          stars: activeMission.rewardStars,
          text: `🎉 "${activeMission.title}" даалгавраа амжилттай дуусгаж +${activeMission.rewardStars} ⭐ од авлаа!`,
        });
        setMissionProgress(0);
      } else {
        setMissionProgress(nextStep);
      }
    } else if (clearedAllMistakes) {
      sound.playCelebrate();
      if (filter === 'mistakes') {
        onEarnStars(1, 'Бүх алдсан бодлогоо амжилттай засаж дууслаа');
        setStarRewardBanner({
          stars: 1,
          text: '🎉 Алдаагүй боллоо! Бүх алдсан бодлогоо засаж +1 ⭐ авлаа!',
        });
      } else {
        setStarRewardBanner({
          stars: 0,
          text: '✅ Алдаагүй боллоо! Алдсан бодлогоо амжилттай заслаа!',
        });
      }
    } else {
      const nextFree = freeStarCounter + 1;
      if (nextFree >= 5) {
        sound.playCelebrate();
        onEarnStars(1, 'Дасгалаар 5 бодлого зөв бодож +1 ⭐ авлаа');
        setStarRewardBanner({
          stars: 1,
          text: '⭐ 5 бодлого зөв бодсон тул +1 ⭐ од цуглууллаа!',
        });
        setFreeStarCounter(0);
      } else {
        setFreeStarCounter(nextFree);
      }
    }

    const prevKey = `${problem.a}x${problem.b}`;
    timeoutRef.current = window.setTimeout(() => {
      setStarRewardBanner(null);
      loadNextQuestion(
        filter,
        questionStyle,
        activeMission,
        prevKey,
        updatedMistakesPreview
      );
    }, 1500);
  };

  const recordWrongAttempt = (picked: number | string) => {
    sound.playWrong();
    setStatus('wrong');
    setFeedbackText(ENCOURAGE_MESSAGE);
    setSessionStreak(0);
    if (!hadWrongOnCurrent) {
      setHadWrongOnCurrent(true);
      if (
        problem.style === 'product' ||
        problem.style === 'missing' ||
        problem.style === 'division'
      ) {
        setShowVisualHint(true);
      }
      const existingIdx = retryQueueRef.current.findIndex(
        (item) => item.a === problem.a && item.b === problem.b
      );
      const nextQueue =
        existingIdx >= 0
          ? retryQueueRef.current.map((item, idx) =>
              idx === existingIdx ? { ...item, dueIn: 2 } : item
            )
          : [
              ...retryQueueRef.current,
              { a: problem.a, b: problem.b, style: problem.style, dueIn: 2 },
            ].slice(-10);
      retryQueueRef.current = nextQueue;
      setRetryQueue(nextQueue);
    }
    if (!wrongPicks.includes(picked)) {
      setWrongPicks((prev) => [...prev, picked]);
    }
    const isAssigned = Boolean(
      dailyAssignment &&
        dailyAssignment.tables.length > 0 &&
        (filter === 'assigned' ||
          (!activeMission && dailyAssignment.tables.includes(problem.a)))
    );
    let wrongGiven = String(picked);
    let expectedAnswer = String(problem.answer);
    if (problem.style === 'missing' || problem.style === 'division') {
      expectedAnswer = String(problem.b);
    } else if (problem.style === 'truefalse') {
      wrongGiven = picked === 'true' ? 'Үнэн' : 'Худал';
      expectedAnswer = problem.isStatementTrue ? 'Үнэн' : 'Худал';
    } else if (problem.style === 'compare') {
      expectedAnswer = problem.compareSymbol;
    }
    const taskKey = activeMission
      ? `mission:${activeMission.id}`
      : filter === 'assigned'
      ? 'assigned'
      : problem.style === 'word'
      ? 'word'
      : problem.style === 'division'
      ? 'division'
      : `table:${problem.a}`;
    const taskLabel = activeMission
      ? `${activeMission.emoji} ${activeMission.title}`
      : filter === 'assigned'
      ? '📌 Өдрийн даалгавар'
      : problem.style === 'word'
      ? '📝 Өгүүлбэртэй бодлого'
      : problem.style === 'division'
      ? '➗ Хуваахын холбоос'
      : `${problem.a}-ийн хүрдний дасгал`;
    onRecordAnswer(problem.a, problem.b, false, {
      wrongGiven,
      expectedAnswer,
      isAssignedPractice: isAssigned,
      taskKey,
      taskLabel,
    });
  };

  const handleNumericPick = (chosenValue: number) => {
    if (status === 'correct') return;
    const expected =
      problem.style === 'product' || problem.style === 'word'
        ? problem.answer
        : problem.b;
    if (chosenValue === expected) {
      recordCorrectSuccess();
    } else {
      recordWrongAttempt(chosenValue);
    }
  };

  const handleTrueFalsePick = (pickedTrue: boolean) => {
    if (status === 'correct') return;
    if (pickedTrue === problem.isStatementTrue) {
      recordCorrectSuccess();
    } else {
      recordWrongAttempt(pickedTrue ? 'true' : 'false');
    }
  };

  const handleComparePick = (symbol: '<' | '=' | '>') => {
    if (status === 'correct') return;
    if (symbol === problem.compareSymbol) {
      recordCorrectSuccess();
    } else {
      recordWrongAttempt(symbol);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(typedAnswer.trim(), 10);
    if (Number.isNaN(parsed)) return;
    handleNumericPick(parsed);
  };

  const theme = TABLE_THEMES[problem.a];
  const currentTableCount =
    typeof filter === 'number' ? tableCorrectCounts[filter] || 0 : null;
  const isFilterMastered =
    typeof filter === 'number' && completedTables.includes(filter);

  const stepGoal = activeMission ? activeMission.targetCount : 5;
  const stepDone = activeMission ? missionProgress : freeStarCounter;

  return (
    <div className="space-y-6">
      {/* Star-Earning Missions Panel */}
      <section className="bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 rounded-3xl border-2 border-amber-200 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="w-5 h-5 text-amber-600 shrink-0" />
            <h2 className="font-display text-lg sm:text-xl font-black text-amber-950">
              Од цуглуулах даалгаврууд ⭐
            </h2>
          </div>

          <div className="text-xs sm:text-sm font-bold text-amber-900 tabular-nums">
            Нийт цуглуулсан: <span className="text-base font-black">{totalStarsEarned} ⭐</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {STAR_MISSIONS.map((m) => {
            const isActive = activeMission?.id === m.id;
            const doneCount = missionCompletions[m.id] || 0;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleStartMission(m)}
                className={`text-left rounded-2xl border-2 border-b-4 p-3 transition-all cursor-pointer active:translate-y-0.5 ${
                  isActive
                    ? 'bg-white border-amber-500 ring-2 ring-amber-300 shadow-sm'
                    : `${m.cardColor} hover:-translate-y-0.5`
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-display font-black text-sm sm:text-base flex items-center gap-1.5">
                    <span>{m.emoji}</span>
                    <span>{m.title}</span>
                  </span>
                  <span className="font-display font-black text-xs px-2 py-0.5 rounded-lg bg-amber-300 text-slate-900 shrink-0 tabular-nums">
                    +{m.rewardStars} ⭐
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="opacity-80">{m.desc}</span>
                  {doneCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700 font-extrabold shrink-0 tabular-nums">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {doneCount}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Live 5/6-Step Star Progress Strip */}
        <div className="bg-white/95 border border-amber-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm font-bold text-slate-700">
            {activeMission ? (
              <span>
                🎯 Идэвхтэй даалгавар:{' '}
                <strong className="text-amber-900">{activeMission.title}</strong> ({stepDone}/{stepGoal})
              </span>
            ) : (
              <span>
                ⭐ 5 бодлого зөв бодоод <strong className="text-amber-700">+1 ⭐</strong> аваарай ({stepDone}/5)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5" aria-label="Даалгаврын явц">
            {Array.from({ length: stepGoal }).map((_, idx) => {
              const filled = idx < stepDone;
              return (
                <span
                  key={idx}
                  className={`w-7 h-7 rounded-xl flex items-center justify-center text-sm transition-transform ${
                    filled
                      ? 'bg-amber-400 text-white scale-105 shadow-xs'
                      : 'bg-slate-100 text-slate-300'
                  }`}
                >
                  <Star
                    className={`w-4 h-4 ${filled ? 'fill-white text-white' : ''}`}
                  />
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Table & Question-Style Selector */}
      <section className="bg-white rounded-3xl border-2 border-sky-100 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-800">
            Эсвэл дуртай хүрд ба бодлогоо сонгоорой
          </h2>
          <div className="flex items-center gap-3 text-sm text-slate-600 tabular-nums">
            <span>Зөв хариулт: {sessionCorrect}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-orange-600">
              Дараалсан: {sessionStreak} 🔥
            </span>
            {retryQueue.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-bold text-rose-700">
                  🛠️ Дахин засах: {retryQueue.length}
                </span>
              </>
            )}
          </div>
        </div>

        {/* 1-10 Individual + Mixed Filters */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSelectFilter('core')}
              className={`px-4 py-2 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                !activeMission && filter === 'core'
                  ? 'bg-sky-500 border-sky-700 text-white shadow-sm'
                  : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
              }`}
            >
              Бүх 2–9 хүрд
            </button>

            <button
              type="button"
              onClick={() => handleSelectFilter('all')}
              className={`px-4 py-2 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                !activeMission && filter === 'all'
                  ? 'bg-emerald-500 border-emerald-700 text-white shadow-sm'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              1–10 бүгд
            </button>

            {dailyAssignment && dailyAssignment.tables.length > 0 && (
              <button
                type="button"
                onClick={() => handleSelectFilter('assigned')}
                className={`px-4 py-2 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                  !activeMission && filter === 'assigned'
                    ? 'bg-indigo-500 border-indigo-700 text-white shadow-sm'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                📌 Өнөөдрийн даалгавар ({dailyAssignment.tables.join(', ')})
              </button>
            )}

            {activeMistakeEntries.length > 0 ? (
              <button
                type="button"
                onClick={() => handleSelectFilter('mistakes')}
                className={`px-4 py-2 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 tabular-nums ${
                  !activeMission && filter === 'mistakes'
                    ? 'bg-rose-500 border-rose-700 text-white shadow-sm'
                    : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                }`}
              >
                🛠️ Алдаагаа засах ({activeMistakeEntries.length})
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 px-3.5 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-display font-extrabold text-xs sm:text-sm whitespace-nowrap shrink-0">
                ✓ Алдаагүй
              </span>
            )}
          </div>

          {!activeMission && filter === 'mistakes' && activeMistakeEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 bg-rose-50/80 border border-rose-200 rounded-2xl px-3 py-2">
              <span className="text-xs font-extrabold text-rose-900 mr-1">
                Засах бодлогууд ({activeMistakeEntries.length}):
              </span>
              {activeMistakeEntries.map(([fact]) => {
                const [aStr, bStr] = fact.split('x');
                const aNum = Number(aStr);
                const bNum = Number(bStr);
                const isCurrent = problem.a === aNum && problem.b === bNum;
                return (
                  <button
                    key={fact}
                    type="button"
                    onClick={() => {
                      if (!(aNum >= 1 && bNum >= 1)) return;
                      sound.playPop();
                      if (timeoutRef.current) {
                        window.clearTimeout(timeoutRef.current);
                      }
                      setProblem(
                        buildProblem([aNum], 'product', undefined, {
                          a: aNum,
                          b: bNum,
                        })
                      );
                      setTypedAnswer('');
                      setStatus('idle');
                      setFeedbackText('');
                      setWrongPicks([]);
                      setHadWrongOnCurrent(false);
                      setIsCorrectionRetry(true);
                      setShowVisualHint(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-display font-black tabular-nums cursor-pointer transition-colors ${
                      isCurrent
                        ? 'bg-rose-600 text-white'
                        : 'bg-white border border-rose-200 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    {aNum} × {bNum}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {ALL_TABLES.map((num) => {
              const t = TABLE_THEMES[num];
              const isActive = !activeMission && filter === num;
              const isDone = completedTables.includes(num);
              const tableMistakeCount = activeMistakeEntries.filter(([k]) =>
                k.startsWith(`${num}x`)
              ).length;
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleSelectFilter(num)}
                  className={`relative min-h-[48px] px-2 py-1.5 rounded-2xl font-display font-black text-base tabular-nums transition-all cursor-pointer flex items-center justify-center gap-1 border-b-4 active:translate-y-0.5 ${
                    isActive
                      ? `${t.activeBg} ${t.activeText} border-transparent shadow-sm -translate-y-0.5`
                      : `${t.surfaceBg} ${t.surfaceBorder} text-slate-800 hover:-translate-y-0.5`
                  }`}
                >
                  <span className="text-sm" aria-hidden="true">
                    {t.emoji}
                  </span>
                  <span>{num}</span>
                  {isDone && <span className="text-xs">⭐</span>}
                  {tableMistakeCount > 0 && (
                    <span
                      title={`${tableMistakeCount} алдааг засах`}
                      className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black leading-[18px] text-center"
                    >
                      {tableMistakeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4 Question Type Switchers */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-600">Бодлогын төрөл:</span>
            <button
              type="button"
              onClick={() => handleSelectStyle('product')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'product'
                  ? 'bg-sky-500 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Үржвэр (4 × 6 = ?)
            </button>
            <button
              type="button"
              onClick={() => handleSelectStyle('missing')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'missing'
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Дутуу тоо (4 × ? = 24)
            </button>
            <button
              type="button"
              onClick={() => handleSelectStyle('truefalse')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'truefalse'
                  ? 'bg-amber-400 text-slate-900'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Үнэн / Худал
            </button>
            <button
              type="button"
              onClick={() => handleSelectStyle('compare')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'compare'
                  ? 'bg-rose-500 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Жиших (&lt; = &gt;)
            </button>
            <button
              type="button"
              onClick={() => handleSelectStyle('word')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'word'
                  ? 'bg-indigo-500 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              📝 Өгүүлбэртэй
            </button>
            <button
              type="button"
              onClick={() => handleSelectStyle('division')}
              className={`px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
                !activeMission && questionStyle === 'division'
                  ? 'bg-teal-500 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              ➗ Хуваах (24 ÷ 4 = ?)
            </button>
          </div>

          {!activeMission && typeof filter === 'number' && (
            <div className="text-sm text-slate-600">
              <span>
                {filter}-ийн хүрд:{' '}
                <strong className="text-slate-900 tabular-nums">
                  {Math.min(currentTableCount || 0, 5)}/5
                </strong>
              </span>
              {isFilterMastered && (
                <span className="ml-2 inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Цээжилсэн
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Main Question Stage */}
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border-2 border-slate-200/80 overflow-hidden shadow-sm">
        {/* Colored Multiplication Header Strip */}
        <div
          className={`${theme.headerGradient} px-6 py-3.5 flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2 text-sm font-display font-extrabold">
            <span className="text-xl" aria-hidden="true">
              {problem.style === 'word'
                ? '📝'
                : problem.style === 'division'
                ? '➗'
                : theme.emoji}
            </span>
            <span>
              {problem.style === 'word'
                ? `Өгүүлбэртэй бодлого · ${problem.a}-ийн хүрд`
                : problem.style === 'division'
                ? `Хуваахын холбоос · ${problem.a}-ийн хүрд`
                : `${problem.a}-ийн хүрдний дасгал`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                sound.playChantNote(problem.b - 1);
                const textToSpeak =
                  problem.style === 'word'
                    ? problem.wordText
                    : problem.style === 'division'
                    ? `${problem.answer} хуваах нь ${problem.a} тэнцүү хэд вэ`
                    : buildMongolianChantPhrase(problem.a, problem.b);
                speakMongolianText(textToSpeak, muted);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/95 text-slate-800 hover:bg-white text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Бодлого сонсох"
            >
              <Volume2 className="w-4 h-4 text-sky-600" />
              <span className="hidden sm:inline">Унших</span>
            </button>

            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setShowVisualHint((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/95 text-slate-800 hover:bg-white text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lightbulb className="w-4 h-4 text-amber-500" />
              <span>{showVisualHint ? 'Зураг нуух' : 'Зургаар харах'}</span>
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {isCorrectionRetry && (
            <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-center text-xs sm:text-sm font-display font-extrabold text-amber-950">
              🛠️ Алдсан бодлогоо засаж бодох дасгал — Энэ удаа анхны оролдлогоор зөв бодоорой!
            </div>
          )}
          {/* Equation Box */}
          <div
            key={`${problem.a}x${problem.b}-${problem.style}-${problem.rightA}x${problem.rightB}`}
            className={`rounded-3xl border-2 p-6 sm:p-8 text-center mb-6 transition-colors ${
              status === 'correct'
                ? 'bg-emerald-50 border-emerald-300 animate-pop'
                : status === 'wrong'
                ? 'bg-rose-50 border-rose-200 animate-shake'
                : `${theme.surfaceBg} ${theme.surfaceBorder}`
            }`}
          >
            {problem.style === 'product' && (
              <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums tracking-tight">
                {problem.a} × {problem.b} ={' '}
                <span
                  className={
                    status === 'correct' ? 'text-emerald-600' : theme.textAccent
                  }
                >
                  {status === 'correct' ? problem.answer : '?'}
                </span>
              </div>
            )}

            {problem.style === 'missing' && (
              <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums tracking-tight">
                {problem.a} ×{' '}
                <span
                  className={
                    status === 'correct' ? 'text-emerald-600' : theme.textAccent
                  }
                >
                  {status === 'correct' ? problem.b : '?'}
                </span>{' '}
                = {problem.answer}
              </div>
            )}

            {problem.style === 'truefalse' && (
              <div className="space-y-1">
                <div className="text-xs font-display font-bold text-slate-500">
                  Энэ бодлого зөв үү?
                </div>
                <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums tracking-tight">
                  {problem.a} × {problem.b} = {problem.shownProduct}
                </div>
              </div>
            )}

            {problem.style === 'compare' && (
              <div className="space-y-1">
                <div className="text-xs font-display font-bold text-slate-500">
                  Зөв тэмдгийг (&lt;, =, &gt;) сонгоорой
                </div>
                <div className="font-display text-3xl sm:text-5xl font-black text-slate-900 tabular-nums tracking-tight flex items-center justify-center gap-3 flex-wrap">
                  <span>
                    {problem.a} × {problem.b}
                  </span>
                  <span
                    className={`w-12 h-12 rounded-2xl border-2 inline-flex items-center justify-center ${
                      status === 'correct'
                        ? 'bg-emerald-500 border-emerald-600 text-white'
                        : 'bg-white border-sky-300 text-sky-600'
                    }`}
                  >
                    {status === 'correct' ? problem.compareSymbol : '?'}
                  </span>
                  <span>
                    {problem.rightA} × {problem.rightB}
                  </span>
                </div>
              </div>
            )}

            {problem.style === 'word' && (
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-white/90 border border-slate-200 text-xs font-display font-extrabold text-indigo-800">
                  <span className="text-base" aria-hidden="true">
                    {problem.wordEmoji}
                  </span>
                  <span>Өгүүлбэртэй бодлого</span>
                </div>
                <p className="font-display text-xl sm:text-2xl font-black text-slate-900 leading-snug text-balance">
                  {problem.wordText}
                </p>
                {/* Illustrated Story Group Blocks */}
                <div className="flex flex-wrap gap-2 justify-center pt-1">
                  {Array.from({ length: problem.a }).map((_, gIdx) => (
                    <div
                      key={gIdx}
                      className="bg-white/95 border border-slate-200 rounded-xl px-2 py-1.5 flex flex-wrap gap-0.5 justify-center max-w-[110px] shadow-2xs"
                    >
                      {Array.from({ length: problem.b }).map((__, iIdx) => (
                        <span
                          key={iIdx}
                          className="text-sm sm:text-base leading-none"
                          aria-hidden="true"
                        >
                          {problem.wordEmoji}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                {status === 'correct' && (
                  <div className="font-display text-2xl sm:text-3xl font-black text-emerald-700 tabular-nums">
                    {problem.a} × {problem.b} = {problem.answer} {problem.wordItemLabel}
                  </div>
                )}
              </div>
            )}

            {problem.style === 'division' && (
              <div className="space-y-2">
                <div className="text-xs font-display font-bold text-teal-800">
                  Үржүүлэхийн эсрэг үйлдэл · {problem.a} × ? = {problem.answer}
                </div>
                <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums tracking-tight">
                  {problem.answer} ÷ {problem.a} ={' '}
                  <span
                    className={
                      status === 'correct' ? 'text-emerald-600' : 'text-teal-700'
                    }
                  >
                    {status === 'correct' ? problem.b : '?'}
                  </span>
                </div>
              </div>
            )}

            {/* Feedback Message */}
            <div className="min-h-[36px] mt-4 flex items-center justify-center">
              {status === 'correct' && (
                <div className="inline-flex items-center gap-2 font-display text-xl sm:text-2xl font-extrabold text-emerald-700 animate-pop">
                  <Sparkles className="w-6 h-6 text-amber-500 shrink-0" />
                  <span>{feedbackText}</span>
                </div>
              )}
              {status === 'wrong' && (
                <div className="space-y-1.5 text-center">
                  <p className="font-display text-lg sm:text-xl font-bold text-rose-700">
                    {feedbackText}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 inline-block">
                    {problem.style === 'division'
                      ? `💡 Санамж: ${problem.a} × ? = ${problem.answer} гэж бодоод олоорой!`
                      : problem.style === 'compare'
                      ? `💡 Санамж: ${problem.a} × ${problem.b} ба ${problem.rightA} × ${problem.rightB} хоёрыг тус тус бодоод жишээрэй.`
                      : `💡 Санамж: ${problem.a} × ${problem.b} = ${Array.from({ length: problem.a }, () => problem.b).join(' + ')}`}
                  </p>
                </div>
              )}
              {status === 'idle' && (
                <p className="text-sm sm:text-base text-slate-500">
                  {problem.style === 'product'
                    ? 'Зөв үржвэрийг сонгох эсвэл доор бичээрэй'
                    : problem.style === 'word'
                    ? 'Өгүүлбэрийг уншиж, зургийг тоолоод зөв хариуг олоорой'
                    : problem.style === 'division'
                    ? `${problem.answer}-ийг ${problem.a} тэнцүү бүлэгт хуваахад хэд гарах вэ?`
                    : problem.style === 'missing'
                    ? 'Асуултын тэмдгийн оронд тохирох тоог олоорой'
                    : problem.style === 'truefalse'
                    ? 'Зөв бол "Үнэн", буруу бол "Худал" дээр дараарай'
                    : 'Хоёр илэрхийллийн аль нь их эсвэл тэнцүү болохыг сонгоорой'}
                </p>
              )}
            </div>
          </div>

          {/* Optional Visual Hint */}
          {showVisualHint && (
            <div className="mb-6 bg-amber-50/70 border border-amber-200 rounded-2xl p-4 animate-pop">
              <p className="text-xs font-semibold text-amber-900 text-center mb-2.5">
                {problem.style === 'division'
                  ? `Нийт ${problem.answer} ${theme.itemLabel}-ийг ${problem.a} тэнцүү бүлэг болгов:`
                  : `${problem.a} бүлэг тус бүрд ${problem.b} ${theme.itemLabel}:`}
              </p>
              <div className="flex flex-wrap gap-2 justify-center">
                {Array.from({ length: problem.a }).map((_, gIdx) => (
                  <div
                    key={gIdx}
                    className="bg-white border border-amber-200 rounded-xl px-2 py-1.5 flex flex-wrap gap-0.5 justify-center max-w-[120px]"
                  >
                    {Array.from({ length: problem.b }).map((__, iIdx) => (
                      <span
                        key={iIdx}
                        className="text-base leading-none"
                        aria-hidden="true"
                      >
                        {theme.emoji}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Star Earned Celebration Banner */}
          {starRewardBanner && (
            <div className="mb-5 bg-gradient-to-r from-amber-100 via-yellow-100 to-orange-100 border-2 border-amber-300 rounded-2xl p-4 text-center font-display font-black text-amber-950 animate-pop">
              {starRewardBanner.text}
            </div>
          )}

          {/* Newly Mastered Celebration Banner */}
          {newlyMasteredTable !== null && (
            <div className="mb-5 bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3.5 text-center font-display font-extrabold text-emerald-800 animate-pop">
              🏅 Баяр хүргэе! {newlyMasteredTable}-ийн хүрдийг амжилттай цээжиллээ! ⭐
            </div>
          )}

          {/* Answer Controls by Problem Style */}
          {(problem.style === 'product' ||
            problem.style === 'missing' ||
            problem.style === 'word' ||
            problem.style === 'division') && (
            <>
              <div className="grid grid-cols-2 gap-3.5 mb-6">
                {problem.choices.map((choice, idx) => {
                  const expected =
                    problem.style === 'product' || problem.style === 'word'
                      ? problem.answer
                      : problem.b;
                  const isWrongTried = wrongPicks.includes(choice);
                  const isCorrectPick =
                    status === 'correct' && choice === expected;

                  return (
                    <button
                      key={choice}
                      type="button"
                      disabled={isWrongTried || status === 'correct'}
                      onClick={() => handleNumericPick(choice)}
                      className={`min-h-[68px] rounded-2xl border-2 border-b-4 font-display text-3xl font-black tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                        isCorrectPick
                          ? 'bg-emerald-500 border-emerald-700 text-white shadow-md scale-[1.02]'
                          : isWrongTried
                          ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                          : `${CHOICE_BLOCK_COLORS[idx % 4]} hover:-translate-y-0.5 active:translate-y-0 cursor-pointer`
                      }`}
                    >
                      {choice}
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={handleFormSubmit}
                className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
              >
                <label
                  htmlFor="practice-answer-input"
                  className="text-sm font-semibold text-slate-600 whitespace-nowrap"
                >
                  Хариугаа бичих:
                </label>
                <div className="flex flex-1 gap-2.5">
                  <input
                    id="practice-answer-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={200}
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    disabled={status === 'correct'}
                    placeholder={
                      problem.style === 'product' || problem.style === 'word'
                        ? 'Жишээ нь: 24'
                        : 'Жишээ нь: 6'
                    }
                    className="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-display text-xl font-bold text-slate-900 tabular-nums focus:bg-white focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={status === 'correct' || typedAnswer.trim() === ''}
                    className="inline-flex items-center justify-center gap-2 px-5 min-h-[48px] rounded-xl bg-sky-500 border-b-4 border-sky-700 text-white font-display font-bold text-base hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>Шалгах</span>
                  </button>
                </div>
              </form>
            </>
          )}

          {problem.style === 'truefalse' && (
            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                disabled={wrongPicks.includes('true') || status === 'correct'}
                onClick={() => handleTrueFalsePick(true)}
                className={`min-h-[76px] rounded-2xl border-2 border-b-4 font-display text-xl sm:text-2xl font-black transition-all cursor-pointer ${
                  status === 'correct' && problem.isStatementTrue
                    ? 'bg-emerald-500 border-emerald-700 text-white shadow-md scale-[1.02]'
                    : wrongPicks.includes('true')
                    ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                }`}
              >
                ✅ Үнэн (Зөв)
              </button>

              <button
                type="button"
                disabled={wrongPicks.includes('false') || status === 'correct'}
                onClick={() => handleTrueFalsePick(false)}
                className={`min-h-[76px] rounded-2xl border-2 border-b-4 font-display text-xl sm:text-2xl font-black transition-all cursor-pointer ${
                  status === 'correct' && !problem.isStatementTrue
                    ? 'bg-emerald-500 border-emerald-700 text-white shadow-md scale-[1.02]'
                    : wrongPicks.includes('false')
                    ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                    : 'bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100'
                }`}
              >
                ❌ Худал (Буруу)
              </button>
            </div>
          )}

          {problem.style === 'compare' && (
            <div className="grid grid-cols-3 gap-3.5">
              {(['<', '=', '>'] as const).map((sym, idx) => {
                const isWrongTried = wrongPicks.includes(sym);
                const isCorrectPick =
                  status === 'correct' && sym === problem.compareSymbol;
                const label =
                  sym === '<' ? 'Бага (<)' : sym === '=' ? 'Тэнцүү (=)' : 'Их (>)';

                return (
                  <button
                    key={sym}
                    type="button"
                    disabled={isWrongTried || status === 'correct'}
                    onClick={() => handleComparePick(sym)}
                    className={`min-h-[76px] rounded-2xl border-2 border-b-4 font-display font-black transition-all cursor-pointer flex flex-col items-center justify-center ${
                      isCorrectPick
                        ? 'bg-emerald-500 border-emerald-700 text-white shadow-md scale-[1.02]'
                        : isWrongTried
                        ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                        : `${CHOICE_BLOCK_COLORS[idx]} hover:-translate-y-0.5`
                    }`}
                  >
                    <span className="text-3xl leading-none">{sym}</span>
                    <span className="text-xs mt-1">{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {status === 'correct' && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setStarRewardBanner(null);
                  loadNextQuestion(
                    filter,
                    questionStyle,
                    activeMission,
                    `${problem.a}x${problem.b}`
                  );
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 border-b-4 border-emerald-700 text-white font-display font-bold text-base hover:bg-emerald-600 transition-colors cursor-pointer"
              >
                <span>Дараагийн бодлого</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
