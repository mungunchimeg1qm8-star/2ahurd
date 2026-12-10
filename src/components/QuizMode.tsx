import React, { useState, useEffect, useRef } from 'react';
import { Timer, Flame, Trophy, RotateCcw, Play, Star, Swords } from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  TABLE_THEMES,
  generateChoices,
  getRandomQuestion,
} from '../data/tables';
import { sound } from '../utils/sound';
import { DuelMode } from './DuelMode';

interface QuizModeProps {
  highScore: number;
  bestStreak: number;
  onFinishQuiz: (result: {
    score: number;
    bestStreak: number;
    stars: number;
    correctCount: number;
  }) => boolean;
  onRecordMistake?: (
    a: number,
    b: number,
    given?: number,
    expected?: number
  ) => void;
  onFixMistake?: (a: number, b: number) => void;
  onPracticeAllMistakes?: () => void;
}

type Difficulty = 'easy' | 'medium' | 'all';

const QUIZ_DURATION = 60;

interface MissedQuizItem {
  a: number;
  b: number;
  answer: number;
  wrongGiven: number;
}

interface FixQuizQuestion {
  a: number;
  b: number;
  answer: number;
  choices: number[];
}

export const QuizMode: React.FC<QuizModeProps> = ({
  highScore,
  bestStreak,
  onFinishQuiz,
  onRecordMistake,
  onFixMistake,
  onPracticeAllMistakes,
}) => {
  const [subMode, setSubMode] = useState<'solo' | 'duel'>('solo');
  const [phase, setPhase] = useState<'ready' | 'playing' | 'fixing' | 'finished'>('ready');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [timeLeft, setTimeLeft] = useState<number>(QUIZ_DURATION);
  const [score, setScore] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [maxStreakInGame, setMaxStreakInGame] = useState<number>(0);
  const [totalAttempts, setTotalAttempts] = useState<number>(0);
  const [wrongPicks, setWrongPicks] = useState<number[]>([]);
  const [flashState, setFlashState] = useState<'none' | 'correct' | 'wrong'>('none');
  const [isNewHighScore, setIsNewHighScore] = useState<boolean>(false);
  const [missedQuestions, setMissedQuestions] = useState<MissedQuizItem[]>([]);
  const [fixQueue, setFixQueue] = useState<FixQuizQuestion[]>([]);
  const [fixWrongPicks, setFixWrongPicks] = useState<number[]>([]);
  const [fixHadWrong, setFixHadWrong] = useState<boolean>(false);
  const [fixFlash, setFixFlash] = useState<'none' | 'correct' | 'wrong'>('none');
  const [fixNotice, setFixNotice] = useState<string>('');
  const [fixedAllInRound, setFixedAllInRound] = useState<boolean>(false);

  const [question, setQuestion] = useState(() => getRandomQuestion(CORE_TABLES));
  const [choices, setChoices] = useState<number[]>(() =>
    generateChoices(question.a, question.b)
  );

  const scoreRef = useRef(0);
  const maxStreakRef = useRef(0);

  const getTablesForDifficulty = (diff: Difficulty): number[] => {
    if (diff === 'easy') return [2, 3, 4, 5];
    if (diff === 'medium') return CORE_TABLES;
    return ALL_TABLES;
  };

  const calculateStars = (finalScore: number): number => {
    if (finalScore >= 15) return 3;
    if (finalScore >= 8) return 2;
    return 1;
  };

  const startGame = () => {
    sound.playPop();
    const tables = getTablesForDifficulty(difficulty);
    const firstQ = getRandomQuestion(tables);
    setQuestion(firstQ);
    setChoices(generateChoices(firstQ.a, firstQ.b));
    setScore(0);
    setStreak(0);
    setMaxStreakInGame(0);
    setTotalAttempts(0);
    setWrongPicks([]);
    setFlashState('none');
    setIsNewHighScore(false);
    setMissedQuestions([]);
    setFixQueue([]);
    setFixWrongPicks([]);
    setFixHadWrong(false);
    setFixFlash('none');
    setFixNotice('');
    setFixedAllInRound(false);
    setTimeLeft(QUIZ_DURATION);
    scoreRef.current = 0;
    maxStreakRef.current = 0;
    setPhase('playing');
  };

  useEffect(() => {
    if (phase !== 'playing') return;

    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        if (prev <= 6) {
          sound.playTick();
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'playing' && timeLeft === 0) {
      sound.playCelebrate();
      const finalScore = scoreRef.current;
      const finalBestStreak = maxStreakRef.current;
      const earnedStars = calculateStars(finalScore);
      const brokeRecord = onFinishQuiz({
        score: finalScore,
        bestStreak: finalBestStreak,
        stars: earnedStars,
        correctCount: finalScore,
      });
      setIsNewHighScore(brokeRecord);
      setPhase('finished');
    }
  }, [timeLeft, phase, onFinishQuiz]);

  const handleAnswer = (val: number) => {
    if (phase !== 'playing' || wrongPicks.includes(val)) return;

    setTotalAttempts((t) => t + 1);

    if (val === question.answer) {
      sound.playCorrect();
      const nextScore = score + 1;
      const nextStreak = streak + 1;
      const nextMaxStreak = Math.max(maxStreakInGame, nextStreak);

      setScore(nextScore);
      setStreak(nextStreak);
      setMaxStreakInGame(nextMaxStreak);
      scoreRef.current = nextScore;
      maxStreakRef.current = nextMaxStreak;
      setFlashState('correct');

      const tables = getTablesForDifficulty(difficulty);
      const nextQ = getRandomQuestion(tables, `${question.a}x${question.b}`);
      window.setTimeout(() => {
        setQuestion(nextQ);
        setChoices(generateChoices(nextQ.a, nextQ.b));
        setWrongPicks([]);
        setFlashState('none');
      }, 180);
    } else {
      sound.playWrong();
      setStreak(0);
      setWrongPicks((prev) => [...prev, val]);
      setMissedQuestions((prev) => {
        if (prev.some((m) => m.a === question.a && m.b === question.b)) {
          return prev;
        }
        return [
          ...prev,
          {
            a: question.a,
            b: question.b,
            answer: question.answer,
            wrongGiven: val,
          },
        ];
      });
      setFlashState('wrong');
      onRecordMistake?.(question.a, question.b, val, question.answer);
      window.setTimeout(() => {
        setFlashState('none');
      }, 280);
    }
  };

  const startFixingMistakes = () => {
    if (missedQuestions.length === 0) return;
    sound.playPop();
    setFixQueue(
      missedQuestions.map((m) => ({
        a: m.a,
        b: m.b,
        answer: m.answer,
        choices: generateChoices(m.a, m.b),
      }))
    );
    setFixWrongPicks([]);
    setFixHadWrong(false);
    setFixFlash('none');
    setFixNotice('');
    setPhase('fixing');
  };

  const currentFixQ = fixQueue[0];

  const handleFixAnswer = (val: number) => {
    if (phase !== 'fixing' || !currentFixQ) return;
    if (fixWrongPicks.includes(val) || fixFlash === 'correct') return;

    if (val === currentFixQ.answer) {
      sound.playCorrect();
      setFixFlash('correct');
      const wasClean = !fixHadWrong;
      if (wasClean) {
        onFixMistake?.(currentFixQ.a, currentFixQ.b);
        setFixNotice('🛠️ Зүйтэй! Анхны оролдлогоор зөв заслаа!');
      } else {
        setFixNotice(
          'Зөв хариуг оллоо! Одоо эхний оролдлогоор дахин нэг баталгаажуулъя!'
        );
      }
      window.setTimeout(() => {
        setFixFlash('none');
        setFixWrongPicks([]);
        setFixHadWrong(false);
        setFixNotice('');
        if (wasClean) {
          if (fixQueue.length <= 1) {
            sound.playCelebrate();
            setFixQueue([]);
            setFixedAllInRound(true);
            setPhase('finished');
          } else {
            const rest = fixQueue.slice(1).map((item, idx) =>
              idx === 0
                ? { ...item, choices: generateChoices(item.a, item.b) }
                : item
            );
            setFixQueue(rest);
          }
        } else {
          const refreshed = {
            ...currentFixQ,
            choices: generateChoices(currentFixQ.a, currentFixQ.b),
          };
          setFixQueue([...fixQueue.slice(1), refreshed]);
        }
      }, 650);
    } else {
      sound.playWrong();
      setFixHadWrong(true);
      setFixWrongPicks((prev) => [...prev, val]);
      setFixFlash('wrong');
      window.setTimeout(() => setFixFlash('none'), 260);
    }
  };

  // Keyboard shortcuts 1-4 during active play or mistake fixing
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'fixing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (phase === 'playing' && choices[idx] !== undefined) {
          handleAnswer(choices[idx]);
        } else if (
          phase === 'fixing' &&
          currentFixQ &&
          currentFixQ.choices[idx] !== undefined
        ) {
          handleFixAnswer(currentFixQ.choices[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (subMode === 'duel') {
    return (
      <div className="space-y-4">
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSubMode('solo');
              }}
              className="px-4 py-2 rounded-xl text-xs sm:text-sm font-display font-extrabold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              ⚡ Ганцаарчилсан (60 сек)
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSubMode('duel');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-display font-extrabold bg-white text-indigo-700 shadow-xs cursor-pointer"
            >
              <Swords className="w-4 h-4" />
              <span>2 тоглогчийн дуэль</span>
            </button>
          </div>
        </div>
        <DuelMode />
      </div>
    );
  }

  if (phase === 'ready') {
    return (
      <div className="space-y-4">
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSubMode('solo');
              }}
              className="px-4 py-2 rounded-xl text-xs sm:text-sm font-display font-extrabold bg-white text-amber-800 shadow-xs cursor-pointer"
            >
              ⚡ Ганцаарчилсан (60 сек)
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setSubMode('duel');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-display font-extrabold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Swords className="w-4 h-4" />
              <span>2 тоглогчийн дуэль</span>
            </button>
          </div>
        </div>
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-sm text-center">
        <div className="w-16 h-16 rounded-3xl bg-amber-100 flex items-center justify-center text-4xl mx-auto mb-4">
          🚀
        </div>
        <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900 mb-2">
          60 секундийн хурдны тэмцээн
        </h2>
        <p className="text-slate-600 text-base mb-6 max-w-md mx-auto">
          Нэг минутын дотор аль болох олон үржүүлэх бодлогыг зөв бодоод одоо цуглуулаарай!
        </p>

        {/* Difficulty Selector */}
        <div className="mb-6">
          <div className="text-sm font-semibold text-slate-700 mb-2.5">
            Түвшин сонгох:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { id: 'easy' as const, label: 'Хөнгөн', desc: '2–5 хүрд', emoji: '🌱' },
              { id: 'medium' as const, label: 'Дунд', desc: '2–9 хүрд', emoji: '⭐' },
              { id: 'all' as const, label: 'Ахисан', desc: '1–10 хүрд', emoji: '🏆' },
            ].map((item) => {
              const isSelected = difficulty === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setDifficulty(item.id);
                  }}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50 border-sky-400 shadow-sm'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2 font-display font-extrabold text-slate-900">
                    <span>{item.emoji}</span>
                    <span>{item.label}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Best Records */}
        <div className="flex items-center justify-center gap-6 text-sm text-slate-600 mb-7 py-3 bg-slate-50 rounded-2xl tabular-nums">
          <span>
            Дээд оноо: <strong className="text-slate-900">{highScore}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Шилдэг цуврал: <strong className="text-orange-600">{bestStreak} 🔥</strong>
          </span>
        </div>

        <button
          type="button"
          onClick={startGame}
          className="inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-emerald-500 text-white font-display text-xl font-black hover:bg-emerald-600 shadow-md hover:-translate-y-0.5 transition-all cursor-pointer"
        >
          <Play className="w-6 h-6 fill-current" />
          <span>Тэмцээн эхлүүлэх!</span>
        </button>
      </section>
      </div>
    );
  }

  if (phase === 'finished') {
    const stars = calculateStars(score);
    const accuracy =
      totalAttempts > 0 ? Math.round((score / totalAttempts) * 100) : 0;

    return (
      <section className="max-w-xl mx-auto bg-white rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-md text-center animate-pop">
        <div className="text-5xl mb-3" aria-hidden="true">
          🏆
        </div>
        <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900 mb-1">
          Баярын гэрчилгээ
        </h2>
        <p className="text-slate-600 mb-5">
          {stars === 3
            ? 'Чи бол 2а ангийн хурдны аварга! Гайхалтай!'
            : stars === 2
            ? 'Маш сайн бодлоо! Улам хичээгээрэй!'
            : 'Сайн эхэллээ! Дахин тоглоод олон од аваарай!'}
        </p>

        {isNewHighScore && score > 0 && (
          <div className="inline-block mb-5 px-4 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-display font-extrabold text-sm">
            🎊 Шинэ дээд амжилт тогтоолоо!
          </div>
        )}

        {/* Earned Stars */}
        <div className="flex items-center justify-center gap-3 mb-6">
          {[1, 2, 3].map((idx) => {
            const active = idx <= stars;
            return (
              <div
                key={idx}
                className={`w-16 h-16 rounded-2xl flex items-center justify-center transition-transform ${
                  active
                    ? 'bg-amber-100 text-amber-500 scale-105'
                    : 'bg-slate-100 text-slate-300'
                }`}
              >
                <Star
                  className={`w-10 h-10 ${active ? 'fill-amber-400 text-amber-500' : ''}`}
                />
              </div>
            );
          })}
        </div>

        {/* Result Metrics */}
        <div className="grid grid-cols-3 gap-3 mb-7">
          <div className="bg-sky-50 rounded-2xl p-3.5 border border-sky-100">
            <div className="text-xs font-semibold text-sky-700 mb-1">Оноо</div>
            <div className="font-display text-3xl font-black text-slate-900 tabular-nums">
              {score}
            </div>
          </div>
          <div className="bg-orange-50 rounded-2xl p-3.5 border border-orange-100">
            <div className="text-xs font-semibold text-orange-700 mb-1">Цуврал</div>
            <div className="font-display text-3xl font-black text-slate-900 tabular-nums">
              {maxStreakInGame}
            </div>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-3.5 border border-emerald-100">
            <div className="text-xs font-semibold text-emerald-700 mb-1">Оновч</div>
            <div className="font-display text-3xl font-black text-slate-900 tabular-nums">
              {accuracy}%
            </div>
          </div>
        </div>

        {missedQuestions.length > 0 && !fixedAllInRound && (
          <div className="mb-6 bg-rose-50 border border-rose-200 rounded-2xl p-4 text-left space-y-3">
            <div className="text-xs sm:text-sm font-display font-extrabold text-rose-900">
              Энэ үед алдсан бодлогууд ({missedQuestions.length}):
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm tabular-nums">
              {missedQuestions.map((m) => (
                <div
                  key={`${m.a}x${m.b}`}
                  className="bg-white border border-rose-100 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="font-display font-black text-slate-900">
                    {m.a} × {m.b} = {m.answer}
                  </span>
                  <span className="text-[11px] text-rose-600 font-semibold">
                    ({m.wrongGiven})
                  </span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={startFixingMistakes}
              className="w-full py-3 px-4 rounded-xl bg-rose-500 border-b-[3px] border-rose-700 text-white font-display font-extrabold text-sm hover:bg-rose-600 cursor-pointer"
            >
              🛠️ Алдсан {missedQuestions.length} бодлогоо засаж бодох
            </button>
          </div>
        )}

        {fixedAllInRound && (
          <div className="mb-6 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs sm:text-sm font-display font-extrabold text-emerald-900">
            🎉 Алдсан бүх бодлогоо амжилттай засаж дууслаа!
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={startGame}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-emerald-500 text-white font-display font-extrabold text-lg hover:bg-emerald-600 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Дахин тоглох</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setPhase('ready');
            }}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-display font-bold text-base hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Түвшин солих
          </button>
          {onPracticeAllMistakes && missedQuestions.length > 0 && !fixedAllInRound && (
            <button
              type="button"
              onClick={onPracticeAllMistakes}
              className="w-full sm:w-auto px-5 py-3.5 rounded-2xl bg-amber-100 text-amber-950 font-display font-bold text-sm hover:bg-amber-200 transition-colors cursor-pointer"
            >
              Дасгалаар давтах →
            </button>
          )}
        </div>
      </section>
    );
  }

  if (phase === 'fixing' && currentFixQ) {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border border-amber-200 p-5 sm:p-7 shadow-sm space-y-5 animate-pop">
        <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs sm:text-sm font-display font-extrabold text-amber-950">
          <span>🛠️ Алдсан бодлогоо засаж давтах</span>
          <span className="tabular-nums">Үлдсэн: {fixQueue.length}</span>
        </div>

        <div
          className={`rounded-3xl border-2 p-7 sm:p-9 text-center transition-colors ${
            fixFlash === 'correct'
              ? 'bg-emerald-50 border-emerald-300'
              : fixFlash === 'wrong'
              ? 'bg-rose-50 border-rose-200 animate-shake'
              : 'bg-sky-50/70 border-sky-200'
          }`}
        >
          <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums">
            {currentFixQ.a} × {currentFixQ.b} ={' '}
            <span className="text-sky-600">
              {fixFlash === 'correct' ? currentFixQ.answer : '?'}
            </span>
          </div>
          {(fixHadWrong || fixWrongPicks.length > 0) && (
            <p className="mt-3 text-xs sm:text-sm font-bold text-amber-900">
              💡 Санамж: {currentFixQ.a} × {currentFixQ.b} ={' '}
              {Array.from(
                { length: currentFixQ.a },
                () => currentFixQ.b
              ).join(' + ')}
            </p>
          )}
          {fixNotice && (
            <p className="mt-2 text-sm font-display font-extrabold text-emerald-700">
              {fixNotice}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3.5">
          {currentFixQ.choices.map((choice, idx) => {
            const isWrong = fixWrongPicks.includes(choice);
            const isRight =
              fixFlash === 'correct' && choice === currentFixQ.answer;
            return (
              <button
                key={`quiz-fix-${currentFixQ.a}x${currentFixQ.b}-${choice}`}
                type="button"
                disabled={isWrong || fixFlash === 'correct'}
                onClick={() => handleFixAnswer(choice)}
                className={`relative min-h-[72px] rounded-2xl border-2 font-display text-3xl font-black tabular-nums transition-all duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  isRight
                    ? 'bg-emerald-500 border-emerald-700 text-white'
                    : isWrong
                    ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                    : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-sky-50 hover:border-sky-300 active:scale-[0.98]'
                }`}
              >
                <span className="absolute top-2 left-3 text-xs font-semibold text-slate-400">
                  {idx + 1}
                </span>
                {choice}
              </button>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setPhase('finished');
            }}
            className="text-sm font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Дүн рүү буцах
          </button>
        </div>
      </section>
    );
  }

  // Playing state
  const theme = TABLE_THEMES[question.a];
  const timerRatio = Math.max(0, Math.min(1, timeLeft / QUIZ_DURATION));
  const isUrgent = timeLeft <= 10;

  return (
    <section className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-7 shadow-sm">
      {/* HUD */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div
          className={`rounded-2xl p-3 border flex items-center gap-2.5 ${
            isUrgent
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-sky-50 border-sky-200 text-sky-800'
          }`}
        >
          <Timer className="w-5 h-5 shrink-0" />
          <div>
            <div className="text-[11px] font-semibold opacity-80">Хугацаа</div>
            <div className="font-display text-xl font-black tabular-nums leading-tight">
              {timeLeft} сек
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-3 border bg-emerald-50 border-emerald-200 text-emerald-800 flex items-center gap-2.5">
          <Trophy className="w-5 h-5 shrink-0" />
          <div>
            <div className="text-[11px] font-semibold opacity-80">Оноо</div>
            <div className="font-display text-xl font-black tabular-nums leading-tight">
              {score}
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-3 border bg-amber-50 border-amber-200 text-amber-800 flex items-center gap-2.5">
          <Flame className="w-5 h-5 shrink-0 text-orange-500" />
          <div>
            <div className="text-[11px] font-semibold opacity-80">Дараалсан</div>
            <div className="font-display text-xl font-black tabular-nums leading-tight">
              {streak} 🔥
            </div>
          </div>
        </div>
      </div>

      {/* Timer Bar (compositor scaleX) */}
      <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden mb-6">
        <div
          className={`h-full origin-left transition-transform duration-500 ease-linear ${
            isUrgent ? 'bg-rose-500' : 'bg-sky-500'
          }`}
          style={{ transform: `scaleX(${timerRatio})` }}
        />
      </div>

      {/* Question Display */}
      <div
        className={`rounded-3xl border-2 p-7 sm:p-9 text-center mb-6 transition-colors ${
          flashState === 'correct'
            ? 'bg-emerald-50 border-emerald-300'
            : flashState === 'wrong'
            ? 'bg-rose-50 border-rose-200 animate-shake'
            : `${theme.surfaceBg} ${theme.surfaceBorder}`
        }`}
      >
        <div className="text-sm font-semibold text-slate-500 mb-2">
          {theme.emoji} Бодлого бодоорой
        </div>
        <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums">
          {question.a} × {question.b} = ?
        </div>
      </div>

      {/* 4 Fast Choices */}
      <div className="grid grid-cols-2 gap-3.5">
        {choices.map((choice, idx) => {
          const isWrong = wrongPicks.includes(choice);
          return (
            <button
              key={`${question.a}x${question.b}-${choice}`}
              type="button"
              disabled={isWrong}
              onClick={() => handleAnswer(choice)}
              className={`relative min-h-[72px] rounded-2xl border-2 font-display text-3xl font-black tabular-nums transition-all duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isWrong
                  ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-sky-50 hover:border-sky-300 active:scale-[0.98]'
              }`}
            >
              <span className="absolute top-2 left-3 text-xs font-semibold text-slate-400">
                {idx + 1}
              </span>
              {choice}
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={() => {
            sound.playPop();
            setPhase('ready');
          }}
          className="text-sm font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
        >
          Тэмцээнийг зогсоох
        </button>
      </div>
    </section>
  );
};
