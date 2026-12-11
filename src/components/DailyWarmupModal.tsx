import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { ALL_TABLES, CORE_TABLES, generateChoices } from '../data/tables';
import { sound } from '../utils/sound';
import {
  buildMongolianChantPhrase,
  buildMongolianQuestionPhrase,
  hasMongolianVoice,
  speakMongolianText,
  stopSpeaking,
} from '../utils/speech';
import { getTodayDateStr } from '../utils/storage';

const WARMUP_STORAGE_KEY = 'khurd_2a_warmup_done_date';

type WarmupKind = 'multiply' | 'missing' | 'division';

interface WarmupQuestion {
  id: string;
  a: number;
  b: number;
  kind: WarmupKind;
  answer: number;
  choices: number[];
  phrase: string;
}

interface DailyWarmupModalProps {
  completedTables: number[];
  muted: boolean;
  startInVoiceMode?: boolean;
  onRecordAnswer: (
    tableNum: number,
    multiplier: number,
    isCorrect: boolean,
    detail?: {
      wrongGiven?: string;
      expectedAnswer?: string;
      taskKey?: string;
      taskLabel?: string;
      wasFirstTry?: boolean;
    }
  ) => boolean;
  onEarnStars: (stars: number, reason: string) => void;
  onClose: () => void;
}

export function isWarmupDoneToday(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(WARMUP_STORAGE_KEY) === getTodayDateStr();
  } catch {
    return false;
  }
}

function buildFactorChoices(answer: number): number[] {
  const set = new Set<number>([answer]);
  while (set.size < 4) {
    const candidate = 1 + Math.floor(Math.random() * 10);
    set.add(candidate);
  }
  return Array.from(set).sort(() => Math.random() - 0.5);
}

function buildWarmupSet(
  completedTables: number[],
  voiceOnlyMultiply: boolean
): WarmupQuestion[] {
  const unmastered = CORE_TABLES.filter((t) => !completedTables.includes(t));
  const pool =
    unmastered.length >= 2
      ? unmastered
      : ALL_TABLES.filter((t) => t >= 2 && t <= 9);
  const kinds: WarmupKind[] = voiceOnlyMultiply
    ? [
        'multiply',
        'multiply',
        'multiply',
        'multiply',
        'multiply',
        'multiply',
        'division',
        'division',
        'missing',
        'missing',
      ]
    : [
        'multiply',
        'multiply',
        'multiply',
        'multiply',
        'division',
        'division',
        'division',
        'missing',
        'missing',
        'missing',
      ];
  const shuffledKinds = [...kinds].sort(() => Math.random() - 0.5);
  const used = new Set<string>();
  const out: WarmupQuestion[] = [];

  for (let i = 0; i < 10; i += 1) {
    let a = pool[Math.floor(Math.random() * pool.length)];
    let b = 2 + Math.floor(Math.random() * 8);
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const ca = pool[Math.floor(Math.random() * pool.length)];
      const cb = 2 + Math.floor(Math.random() * 8);
      if (!used.has(`${ca}x${cb}`)) {
        a = ca;
        b = cb;
        used.add(`${ca}x${cb}`);
        break;
      }
    }
    const kind = shuffledKinds[i];
    const answer = kind === 'multiply' ? a * b : b;
    const choices =
      kind === 'multiply' ? generateChoices(a, b) : buildFactorChoices(b);
    out.push({
      id: `${i}-${a}x${b}-${kind}`,
      a,
      b,
      kind,
      answer,
      choices,
      phrase: buildMongolianQuestionPhrase(a, b, kind),
    });
  }
  return out;
}

export const DailyWarmupModal: React.FC<DailyWarmupModalProps> = ({
  completedTables,
  muted,
  startInVoiceMode = false,
  onRecordAnswer,
  onEarnStars,
  onClose,
}) => {
  const [voiceMode, setVoiceMode] = useState<boolean>(startInVoiceMode);
  const [peekEquation, setPeekEquation] = useState<boolean>(false);
  const [questions, setQuestions] = useState<WarmupQuestion[]>(() =>
    buildWarmupSet(completedTables, startInVoiceMode)
  );
  const [index, setIndex] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [missed, setMissed] = useState<WarmupQuestion[]>([]);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [isFixing, setIsFixing] = useState<boolean>(false);
  const [phase, setPhase] = useState<'playing' | 'summary'>('playing');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [awardedStars, setAwardedStars] = useState<number>(0);
  const nativeVoiceAvailable = useMemo(() => hasMongolianVoice(), []);

  const current = questions[index];

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'playing' && voiceMode && current) {
      speakMongolianText(current.phrase, muted);
    }
    return () => stopSpeaking();
  }, [phase, voiceMode, current, muted]);

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleReplayVoice = () => {
    if (!current) return;
    sound.playPop();
    speakMongolianText(current.phrase, muted);
  };

  const finishRound = (finalCorrect: number, missedList: WarmupQuestion[]) => {
    setPhase('summary');
    sound.playCelebrate();
    if (!isFixing) {
      const alreadyDone = isWarmupDoneToday();
      const stars =
        finalCorrect >= 8 ? (alreadyDone ? 1 : 2) : finalCorrect >= 5 ? 1 : 0;
      if (stars > 0) {
        onEarnStars(
          stars,
          voiceMode
            ? `Дуут дасгалын 10 бодлого бодлоо (${finalCorrect}/10 · +${stars} ⭐)`
            : `Өглөөний 10 бодлого дуусгалаа (${finalCorrect}/10 · +${stars} ⭐)`
        );
      }
      setAwardedStars(stars);
      try {
        window.localStorage.setItem(WARMUP_STORAGE_KEY, getTodayDateStr());
      } catch {
        // Ignore quota errors
      }
    } else if (missedList.length === 0) {
      onEarnStars(1, 'Өглөөний 10 бодлогын алдаагаа бүрэн заслаа (+1 ⭐)');
      setAwardedStars(1);
    }
  };

  const handlePick = (choice: number) => {
    if (!current || selectedChoice !== null) return;
    setSelectedChoice(choice);
    const isCorrect = choice === current.answer;
    if (isCorrect) {
      sound.playCorrect();
      if (!isFixing) setCorrectCount((c) => c + 1);
    } else {
      sound.playWrong();
      setMissed((prev) =>
        prev.some((m) => m.id === current.id) ? prev : [...prev, current]
      );
    }

    onRecordAnswer(current.a, current.b, isCorrect, {
      wrongGiven: isCorrect ? undefined : String(choice),
      expectedAnswer: String(current.answer),
      taskKey:
        current.kind === 'division'
          ? 'division'
          : voiceMode
          ? 'voice'
          : 'warmup',
      taskLabel:
        current.kind === 'division'
          ? 'Урвуу хүрд (÷)'
          : voiceMode
          ? 'Дуут дасгал'
          : 'Өглөөний 10 бодлого',
      wasFirstTry: !isFixing,
    });

    const nextCorrect = isCorrect && !isFixing ? correctCount + 1 : correctCount;
    const nextMissed = isCorrect
      ? missed
      : missed.some((m) => m.id === current.id)
      ? missed
      : [...missed, current];

    window.setTimeout(() => {
      setSelectedChoice(null);
      setPeekEquation(false);
      if (index + 1 < questions.length) {
        setIndex((i) => i + 1);
      } else {
        finishRound(nextCorrect, nextMissed);
      }
    }, isCorrect ? 520 : 1200);
  };

  const handleStartFix = () => {
    if (missed.length === 0) return;
    sound.playPop();
    setQuestions(missed);
    setMissed([]);
    setIndex(0);
    setSelectedChoice(null);
    setIsFixing(true);
    setAwardedStars(0);
    setPhase('playing');
  };

  const handleRestart = () => {
    sound.playPop();
    setQuestions(buildWarmupSet(completedTables, voiceMode));
    setMissed([]);
    setIndex(0);
    setCorrectCount(0);
    setElapsedSec(0);
    setSelectedChoice(null);
    setIsFixing(false);
    setAwardedStars(0);
    setPhase('playing');
  };

  const renderEquation = (q: WarmupQuestion) => {
    if (q.kind === 'division') return `${q.a * q.b} ÷ ${q.a} = ?`;
    if (q.kind === 'missing') return `${q.a} × ? = ${q.a * q.b}`;
    return `${q.a} × ${q.b} = ?`;
  };

  const kindLabel =
    current?.kind === 'division'
      ? 'Хуваах хүрд (÷)'
      : current?.kind === 'missing'
      ? 'Хоосон нүд бөглөх'
      : 'Үржүүлэх хүрд';

  const progressPct =
    questions.length > 0 ? ((index + (phase === 'summary' ? 1 : 0)) / questions.length) * 100 : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Өглөөний 10 бодлого ба дуут дасгал"
    >
      <div className="bg-white rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <h3 className="font-display text-base sm:text-lg font-extrabold text-slate-900 truncate">
              {isFixing
                ? 'Алдаагаа засаж бодох'
                : voiceMode
                ? 'Дуут дасгал · 10 бодлого'
                : 'Өглөөний 10 бодлого'}
            </h3>
            <p className="text-xs text-slate-600 tabular-nums">
              Үржүүлэх · Хоосон нүд · Хуваах · {formatClock(elapsedSec)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setVoiceMode((v) => !v);
                setPeekEquation(false);
              }}
              aria-pressed={voiceMode}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                voiceMode
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Дуут</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                onClose();
              }}
              aria-label="Хаах"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <svg
          viewBox="0 0 100 3"
          preserveAspectRatio="none"
          className="w-full h-2 bg-slate-100 block"
          aria-hidden="true"
        >
          <rect
            x={0}
            y={0}
            width={Math.min(100, progressPct)}
            height={3}
            className="fill-indigo-500 transition-all duration-300"
          />
        </svg>

        {phase === 'playing' && current ? (
          <div className="p-5 sm:p-7 space-y-6">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600 tabular-nums">
              <span>{kindLabel}</span>
              <span>
                {index + 1} / {questions.length}
              </span>
            </div>

            {voiceMode ? (
              <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-6 text-center space-y-3">
                <button
                  type="button"
                  onClick={handleReplayVoice}
                  className="mx-auto w-14 h-14 rounded-2xl bg-indigo-600 text-white hover:bg-indigo-700 flex items-center justify-center shadow-sm cursor-pointer"
                  aria-label="Дахин унших"
                >
                  <Volume2 className="w-7 h-7" />
                </button>
                <p className="font-display text-xl sm:text-2xl font-black text-slate-900">
                  “{current.phrase}”
                </p>
                {!nativeVoiceAvailable && (
                  <p className="text-[11px] text-indigo-800/80">
                    Энэ төхөөрөмжид монгол дуу хоолой суугаагүй тул дээрх уншлагыг чангаар уншаад бодоорой.
                  </p>
                )}
                {peekEquation ? (
                  <div className="font-display text-2xl font-black text-indigo-700 tabular-nums pt-1">
                    {renderEquation(current)}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPeekEquation(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:text-indigo-900 underline underline-offset-2 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Тоогоор харах</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 py-8 px-4 text-center space-y-2">
                <div className="font-display text-4xl sm:text-5xl font-black text-slate-900 tabular-nums tracking-tight">
                  {renderEquation(current)}
                </div>
                <button
                  type="button"
                  onClick={handleReplayVoice}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{current.phrase}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {current.choices.map((choice) => {
                const picked = selectedChoice === choice;
                const isRight = choice === current.answer;
                let btnClass =
                  'bg-white border-2 border-slate-200 border-b-4 text-slate-900 hover:border-indigo-400 hover:bg-indigo-50/40';
                if (selectedChoice !== null) {
                  if (isRight) {
                    btnClass =
                      'bg-emerald-500 border-2 border-emerald-600 text-white';
                  } else if (picked) {
                    btnClass =
                      'bg-rose-500 border-2 border-rose-600 text-white animate-shake';
                  } else {
                    btnClass =
                      'bg-slate-50 border-2 border-slate-200 text-slate-400';
                  }
                }
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={selectedChoice !== null}
                    onClick={() => handlePick(choice)}
                    className={`min-h-[60px] rounded-2xl font-display text-2xl font-black tabular-nums cursor-pointer transition-colors ${btnClass}`}
                  >
                    {choice}
                  </button>
                );
              })}
            </div>

            {selectedChoice !== null && selectedChoice !== current.answer && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-center text-xs sm:text-sm font-bold text-amber-950">
                Зөв хариу: {current.answer} · ({buildMongolianChantPhrase(current.a, current.b)})
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 sm:p-8 text-center space-y-5">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h4 className="font-display text-2xl font-black text-slate-900">
                {isFixing ? 'Алдаагаа засаж дууслаа!' : 'Өглөөний сорил дууслаа!'}
              </h4>
              <p className="text-sm text-slate-600 tabular-nums">
                {!isFixing && `Оноо: ${correctCount}/10 зөв · `}
                Хугацаа: {formatClock(elapsedSec)}
                {awardedStars > 0 && ` · +${awardedStars} ⭐ нэмэгдлээ`}
              </p>
            </div>

            {missed.length > 0 && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-left space-y-2">
                <div className="text-xs font-extrabold text-rose-900">
                  Дахин давтах бодлогууд ({missed.length}):
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-bold text-rose-800 tabular-nums">
                  {missed.map((m) => (
                    <span
                      key={m.id}
                      className="px-2.5 py-1 rounded-lg bg-white border border-rose-200"
                    >
                      {m.a} × {m.b} = {m.a * m.b}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleStartFix}
                  className="w-full mt-1 py-2.5 rounded-xl bg-rose-600 text-white hover:bg-rose-700 font-display font-extrabold text-xs sm:text-sm cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Алдсан {missed.length} бодлогоо засах (+1 ⭐)</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 font-display font-bold text-sm cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Дахин бодох</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 font-display font-extrabold text-sm cursor-pointer"
              >
                Дуусгах
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
