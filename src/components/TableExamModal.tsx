import React, { useState, useEffect, useCallback } from 'react';
import { X, GraduationCap, RotateCcw, Star, CheckCircle2, Clock } from 'lucide-react';
import { ALL_TABLES, TABLE_THEMES, generateChoices } from '../data/tables';
import { sound } from '../utils/sound';

interface TableExamModalProps {
  isOpen: boolean;
  tableNum: number | null;
  alreadyVerified: boolean;
  onClose: () => void;
  onCompleteExam: (result: {
    tableNum: number;
    correctCount: number;
    passed: boolean;
    stars: number;
  }) => void;
  onRecordMistake?: (
    a: number,
    b: number,
    given: string,
    expected: string
  ) => void;
  onFixMistake?: (a: number, b: number) => void;
}

interface ExamQuestion {
  a: number;
  b: number;
  answer: number;
  choices: number[];
}

function buildShuffledExam(tableNum: number): ExamQuestion[] {
  const shuffledMults = [...ALL_TABLES].sort(() => Math.random() - 0.5);
  return shuffledMults.map((b) => ({
    a: tableNum,
    b,
    answer: tableNum * b,
    choices: generateChoices(tableNum, b),
  }));
}

interface MissedExamItem {
  question: ExamQuestion;
  wrongGiven: number;
}

export const TableExamModal: React.FC<TableExamModalProps> = ({
  isOpen,
  tableNum,
  alreadyVerified,
  onClose,
  onCompleteExam,
  onRecordMistake,
  onFixMistake,
}) => {
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [index, setIndex] = useState<number>(0);
  const [firstTryCorrect, setFirstTryCorrect] = useState<number>(0);
  const [wrongInCurrent, setWrongInCurrent] = useState<number[]>([]);
  const [hadWrongOnCurrent, setHadWrongOnCurrent] = useState<boolean>(false);
  const [missedQuestions, setMissedQuestions] = useState<MissedExamItem[]>([]);
  const [phase, setPhase] = useState<'testing' | 'fixing' | 'finished'>('testing');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [flashState, setFlashState] = useState<'none' | 'correct' | 'wrong'>('none');
  const [awardedStars, setAwardedStars] = useState<number>(0);

  // Mistake-fixing drill state
  const [fixQueue, setFixQueue] = useState<ExamQuestion[]>([]);
  const [fixWrongPicks, setFixWrongPicks] = useState<number[]>([]);
  const [fixHadWrong, setFixHadWrong] = useState<boolean>(false);
  const [fixFlash, setFixFlash] = useState<'none' | 'correct' | 'wrong'>('none');
  const [fixNotice, setFixNotice] = useState<string>('');
  const [fixedAll, setFixedAll] = useState<boolean>(false);

  const startExam = useCallback((tNum: number) => {
    setQuestions(buildShuffledExam(tNum));
    setIndex(0);
    setFirstTryCorrect(0);
    setWrongInCurrent([]);
    setHadWrongOnCurrent(false);
    setMissedQuestions([]);
    setPhase('testing');
    setElapsedSec(0);
    setFlashState('none');
    setAwardedStars(0);
    setFixQueue([]);
    setFixWrongPicks([]);
    setFixHadWrong(false);
    setFixFlash('none');
    setFixNotice('');
    setFixedAll(false);
  }, []);

  useEffect(() => {
    if (isOpen && tableNum !== null) {
      startExam(tableNum);
    }
  }, [isOpen, tableNum, startExam]);

  useEffect(() => {
    if (!isOpen || phase !== 'testing') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, phase]);

  const currentQ = questions[index];

  const handlePick = useCallback(
    (choice: number) => {
      if (phase !== 'testing' || !currentQ || tableNum === null) return;
      if (wrongInCurrent.includes(choice) || flashState === 'correct') return;

      if (choice === currentQ.answer) {
        sound.playCorrect();
        setFlashState('correct');
        const nextCorrectCount = hadWrongOnCurrent
          ? firstTryCorrect
          : firstTryCorrect + 1;
        setFirstTryCorrect(nextCorrectCount);

        const isLast = index >= questions.length - 1;
        window.setTimeout(() => {
          if (isLast) {
            const passed = nextCorrectCount >= 9;
            const stars =
              nextCorrectCount === 10
                ? 3
                : passed
                ? 2
                : nextCorrectCount >= 7
                ? 1
                : 0;
            if (passed) sound.playCelebrate();
            setAwardedStars(stars);
            setPhase('finished');
            onCompleteExam({
              tableNum,
              correctCount: nextCorrectCount,
              passed,
              stars,
            });
          } else {
            setIndex((i) => i + 1);
            setWrongInCurrent([]);
            setHadWrongOnCurrent(false);
            setFlashState('none');
          }
        }, 280);
      } else {
        sound.playWrong();
        setFlashState('wrong');
        setHadWrongOnCurrent(true);
        setWrongInCurrent((prev) => [...prev, choice]);
        setMissedQuestions((prev) => {
          if (
            prev.some(
              (m) =>
                m.question.a === currentQ.a && m.question.b === currentQ.b
            )
          ) {
            return prev;
          }
          return [...prev, { question: currentQ, wrongGiven: choice }];
        });
        onRecordMistake?.(
          currentQ.a,
          currentQ.b,
          String(choice),
          String(currentQ.answer)
        );
        window.setTimeout(() => setFlashState('none'), 260);
      }
    },
    [
      phase,
      currentQ,
      tableNum,
      wrongInCurrent,
      flashState,
      hadWrongOnCurrent,
      firstTryCorrect,
      index,
      questions.length,
      onCompleteExam,
      onRecordMistake,
    ]
  );

  const startFixingMistakes = useCallback(() => {
    if (missedQuestions.length === 0) return;
    sound.playPop();
    setFixQueue(
      missedQuestions.map((m) => ({
        ...m.question,
        choices: generateChoices(m.question.a, m.question.b),
      }))
    );
    setFixWrongPicks([]);
    setFixHadWrong(false);
    setFixFlash('none');
    setFixNotice('');
    setPhase('fixing');
  }, [missedQuestions]);

  const currentFixQ = fixQueue[0];

  const handleFixPick = useCallback(
    (choice: number) => {
      if (phase !== 'fixing' || !currentFixQ) return;
      if (fixWrongPicks.includes(choice) || fixFlash === 'correct') return;

      if (choice === currentFixQ.answer) {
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
              setFixedAll(true);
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
            const rest = fixQueue.slice(1);
            setFixQueue([...rest, refreshed]);
          }
        }, 650);
      } else {
        sound.playWrong();
        setFixFlash('wrong');
        setFixHadWrong(true);
        setFixWrongPicks((prev) => [...prev, choice]);
        window.setTimeout(() => setFixFlash('none'), 260);
      }
    },
    [phase, currentFixQ, fixWrongPicks, fixFlash, fixHadWrong, fixQueue, onFixMistake]
  );

  useEffect(() => {
    if (!isOpen) return;
    const activeQ =
      phase === 'testing' ? currentQ : phase === 'fixing' ? currentFixQ : null;
    if (!activeQ) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (activeQ.choices[idx] !== undefined) {
          if (phase === 'testing') {
            handlePick(activeQ.choices[idx]);
          } else if (phase === 'fixing') {
            handleFixPick(activeQ.choices[idx]);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, phase, currentQ, currentFixQ, handlePick, handleFixPick]);

  if (!isOpen || tableNum === null) return null;

  const theme = TABLE_THEMES[tableNum];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="table-exam-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-xl overflow-hidden animate-pop">
        {/* Header */}
        <div
          className={`${theme.headerGradient} px-6 py-4 flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5">
            <GraduationCap className="w-6 h-6 shrink-0" />
            <div>
              <h2
                id="table-exam-title"
                className="font-display text-lg sm:text-xl font-black leading-tight"
              >
                {tableNum}-ийн хүрдний 10/10 Шалгалт
              </h2>
              <p className="text-xs opacity-90 font-semibold">
                ×1-ээс ×10 хүртэл холимог 10 бодлого · 9+ зөв бол тэнцэнэ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              onClose();
            }}
            className="w-9 h-9 rounded-xl bg-white/25 hover:bg-white/35 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Хаах"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 sm:p-7">
          {phase === 'testing' && currentQ && (
            <>
              {/* Progress Bar & Elapsed Time */}
              <div className="flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-slate-600 mb-3 tabular-nums">
                <span>
                  Бодлого {index + 1}/10
                </span>
                <span className="text-emerald-700">
                  Шууд зөв: {firstTryCorrect}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Clock className="w-4 h-4" />
                  {elapsedSec} сек
                </span>
              </div>

              <div className="grid grid-cols-10 gap-1 mb-5">
                {questions.map((_, i) => (
                  <div
                    key={i}
                    className={`h-2 rounded-full transition-colors ${
                      i < index
                        ? 'bg-emerald-500'
                        : i === index
                        ? 'bg-sky-500'
                        : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>

              {/* Question Card */}
              <div
                className={`rounded-3xl border-2 p-7 text-center mb-6 transition-colors ${
                  flashState === 'correct'
                    ? 'bg-emerald-50 border-emerald-300'
                    : flashState === 'wrong'
                    ? 'bg-rose-50 border-rose-200 animate-shake'
                    : `${theme.surfaceBg} ${theme.surfaceBorder}`
                }`}
              >
                <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums">
                  {currentQ.a} × {currentQ.b} = ?
                </div>
              </div>

              {/* 4 Choices */}
              <div className="grid grid-cols-2 gap-3">
                {currentQ.choices.map((choice, idx) => {
                  const isWrong = wrongInCurrent.includes(choice);
                  const isRightPicked =
                    flashState === 'correct' && choice === currentQ.answer;
                  return (
                    <button
                      key={`${currentQ.b}-${choice}`}
                      type="button"
                      disabled={isWrong || flashState === 'correct'}
                      onClick={() => handlePick(choice)}
                      className={`relative min-h-[68px] rounded-2xl border-2 border-b-4 font-display text-3xl font-black tabular-nums transition-all cursor-pointer ${
                        isRightPicked
                          ? 'bg-emerald-500 border-emerald-700 text-white'
                          : isWrong
                          ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                          : 'bg-slate-50 border-slate-200 border-b-slate-300 text-slate-900 hover:bg-sky-50 hover:border-sky-300 active:translate-y-0.5'
                      }`}
                    >
                      <span className="absolute top-1.5 left-3 text-[11px] font-semibold text-slate-400">
                        {idx + 1}
                      </span>
                      {choice}
                    </button>
                  );
                })}
              </div>
              {hadWrongOnCurrent && flashState !== 'correct' && (
                <p className="mt-3 text-center text-xs font-bold text-amber-800">
                  💡 Зөв хариуг олоод үргэлжлүүлээрэй — шалгалтын дараа энэ бодлогыг дахин засаж давтана!
                </p>
              )}
            </>
          )}

          {phase === 'fixing' && currentFixQ && (
            <div className="space-y-5 animate-pop">
              <div className="flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-2.5">
                <span>🛠️ Алдсан бодлогоо засаж давтах</span>
                <span className="tabular-nums">Үлдсэн: {fixQueue.length}</span>
              </div>

              <div
                className={`rounded-3xl border-2 p-7 text-center transition-colors ${
                  fixFlash === 'correct'
                    ? 'bg-emerald-50 border-emerald-300'
                    : fixFlash === 'wrong'
                    ? 'bg-rose-50 border-rose-200 animate-shake'
                    : 'bg-amber-50/70 border-amber-200'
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

              <div className="grid grid-cols-2 gap-3">
                {currentFixQ.choices.map((choice, idx) => {
                  const isWrong = fixWrongPicks.includes(choice);
                  const isRightPicked =
                    fixFlash === 'correct' && choice === currentFixQ.answer;
                  return (
                    <button
                      key={`fix-${currentFixQ.b}-${choice}`}
                      type="button"
                      disabled={isWrong || fixFlash === 'correct'}
                      onClick={() => handleFixPick(choice)}
                      className={`relative min-h-[68px] rounded-2xl border-2 border-b-4 font-display text-3xl font-black tabular-nums transition-all cursor-pointer ${
                        isRightPicked
                          ? 'bg-emerald-500 border-emerald-700 text-white'
                          : isWrong
                          ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                          : 'bg-slate-50 border-slate-200 border-b-slate-300 text-slate-900 hover:bg-sky-50 hover:border-sky-300 active:translate-y-0.5'
                      }`}
                    >
                      <span className="absolute top-1.5 left-3 text-[11px] font-semibold text-slate-400">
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
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Дүн рүү буцах
                </button>
              </div>
            </div>
          )}

          {phase === 'finished' && (
            <div className="text-center space-y-5 animate-pop">
              <div className="text-5xl" aria-hidden="true">
                {firstTryCorrect >= 9 ? '🎓' : '💪'}
              </div>

              <div>
                <h3 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
                  {firstTryCorrect === 10
                    ? `10/10 Онц тэнцлээ!`
                    : firstTryCorrect >= 9
                    ? `${firstTryCorrect}/10 Шалгалт тэнцлээ!`
                    : `${firstTryCorrect}/10 — Дахиад нэг бэлдээрэй!`}
                </h3>
                <p className="text-sm text-slate-600 mt-1.5">
                  {firstTryCorrect >= 9
                    ? `${tableNum}-ийн хүрдийг бүрэн цээжилсэн нь албан ёсоор баталгаажлаа!`
                    : `Албан ёсны тэмдэг авахын тулд 10 бодлогоос 9-өөс дээш нь анхны оролдлогоор зөв байх ёстой.`}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                  <div className="text-xs font-semibold text-emerald-800">
                    Зөв хариулт
                  </div>
                  <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
                    {firstTryCorrect}/10
                  </div>
                </div>
                <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3">
                  <div className="text-xs font-semibold text-sky-800">
                    Хугацаа
                  </div>
                  <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
                    {elapsedSec} сек
                  </div>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                  <div className="text-xs font-semibold text-amber-800">
                    Урамшуулал
                  </div>
                  <div className="font-display text-2xl font-black text-amber-700 tabular-nums flex items-center justify-center gap-1">
                    {awardedStars > 0 ? (
                      <>
                        <span>+{awardedStars}</span>
                        <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
                      </>
                    ) : (
                      <span>0 ⭐</span>
                    )}
                  </div>
                </div>
              </div>

              {firstTryCorrect >= 9 && (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-100 text-emerald-900 font-display font-extrabold text-sm">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>
                    {alreadyVerified
                      ? `${tableNum}-ийн хүрд баталгаатай цээжлэгдсэн хэвээр байна!`
                      : `${tableNum}-р өртөө баталгаажлаа!`}
                  </span>
                </div>
              )}

              {missedQuestions.length > 0 && !fixedAll && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-left space-y-3">
                  <div className="text-xs sm:text-sm font-display font-extrabold text-rose-900">
                    Алдсан бодлогууд ({missedQuestions.length}):
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm tabular-nums">
                    {missedQuestions.map((m) => (
                      <div
                        key={`${m.question.a}x${m.question.b}`}
                        className="bg-white border border-rose-100 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2"
                      >
                        <span className="font-display font-black text-slate-900">
                          {m.question.a} × {m.question.b} = {m.question.answer}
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
                    className="w-full py-2.5 px-4 rounded-xl bg-rose-500 border-b-[3px] border-rose-700 text-white font-display font-extrabold text-sm hover:bg-rose-600 cursor-pointer"
                  >
                    🛠️ Алдсан {missedQuestions.length} бодлогоо засаж бодох
                  </button>
                </div>
              )}

              {fixedAll && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs sm:text-sm font-display font-extrabold text-emerald-900">
                  🎉 Алдсан бүх бодлогоо амжилттай засаж дууслаа! Одоо дахин шалгалт өгөөд үзээрэй!
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    startExam(tableNum);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-sky-500 border-b-4 border-sky-700 text-white font-display font-extrabold text-sm hover:bg-sky-600 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Дахин шалгалт өгөх</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    onClose();
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-slate-100 text-slate-800 font-display font-bold text-sm hover:bg-slate-200 cursor-pointer"
                >
                  Хаах
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
