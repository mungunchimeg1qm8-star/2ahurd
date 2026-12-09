import React, { useState, useEffect, useCallback } from 'react';
import { Swords, Trophy, RotateCcw, Play } from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  TABLE_THEMES,
  generateChoices,
  getRandomQuestion,
} from '../data/tables';
import { sound } from '../utils/sound';

type DuelDifficulty = 'easy' | 'medium' | 'all';

export const DuelMode: React.FC = () => {
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [p1Name, setP1Name] = useState<string>('1-р тоглогч');
  const [p2Name, setP2Name] = useState<string>('2-р тоглогч');
  const [difficulty, setDifficulty] = useState<DuelDifficulty>('medium');
  const [totalRounds, setTotalRounds] = useState<number>(10);

  const [round, setRound] = useState<number>(1);
  const [p1Score, setP1Score] = useState<number>(0);
  const [p2Score, setP2Score] = useState<number>(0);
  const [question, setQuestion] = useState(() => getRandomQuestion(CORE_TABLES));
  const [p1Choices, setP1Choices] = useState<number[]>(() =>
    generateChoices(question.a, question.b)
  );
  const [p2Choices, setP2Choices] = useState<number[]>(() =>
    generateChoices(question.a, question.b)
  );
  const [p1WrongPicks, setP1WrongPicks] = useState<number[]>([]);
  const [p2WrongPicks, setP2WrongPicks] = useState<number[]>([]);
  const [roundWinner, setRoundWinner] = useState<1 | 2 | null>(null);

  const getTablesForDifficulty = useCallback((diff: DuelDifficulty): number[] => {
    if (diff === 'easy') return [2, 3, 4, 5];
    if (diff === 'medium') return CORE_TABLES;
    return ALL_TABLES;
  }, []);

  const loadRoundQuestion = useCallback(
    (diff: DuelDifficulty, prevKey?: string) => {
      const nextQ = getRandomQuestion(getTablesForDifficulty(diff), prevKey);
      const baseChoices = generateChoices(nextQ.a, nextQ.b);
      setQuestion(nextQ);
      setP1Choices([...baseChoices].sort(() => Math.random() - 0.5));
      setP2Choices([...baseChoices].sort(() => Math.random() - 0.5));
      setP1WrongPicks([]);
      setP2WrongPicks([]);
      setRoundWinner(null);
    },
    [getTablesForDifficulty]
  );

  const startDuel = () => {
    sound.playPop();
    setRound(1);
    setP1Score(0);
    setP2Score(0);
    loadRoundQuestion(difficulty);
    setPhase('playing');
  };

  const handlePlayerPick = useCallback(
    (player: 1 | 2, choice: number) => {
      if (phase !== 'playing' || roundWinner !== null) return;
      const wrongList = player === 1 ? p1WrongPicks : p2WrongPicks;
      if (wrongList.includes(choice)) return;

      if (choice === question.answer) {
        sound.playCorrect();
        setRoundWinner(player);
        if (player === 1) {
          setP1Score((s) => s + 1);
        } else {
          setP2Score((s) => s + 1);
        }

        const prevKey = `${question.a}x${question.b}`;
        const isLast = round >= totalRounds;
        window.setTimeout(() => {
          if (isLast) {
            sound.playCelebrate();
            setPhase('finished');
          } else {
            setRound((r) => r + 1);
            loadRoundQuestion(difficulty, prevKey);
          }
        }, 620);
      } else {
        sound.playWrong();
        if (player === 1) {
          setP1WrongPicks((prev) => [...prev, choice]);
        } else {
          setP2WrongPicks((prev) => [...prev, choice]);
        }
      }
    },
    [
      phase,
      roundWinner,
      p1WrongPicks,
      p2WrongPicks,
      question,
      round,
      totalRounds,
      difficulty,
      loadRoundQuestion,
    ]
  );

  // Dual keyboard support: Keys 1-4 for Player 1, Keys 7/8/9/0 for Player 2
  useEffect(() => {
    if (phase !== 'playing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (p1Choices[idx] !== undefined) {
          handlePlayerPick(1, p1Choices[idx]);
        }
      } else if (['7', '8', '9', '0'].includes(e.key)) {
        const map: Record<string, number> = { '7': 0, '8': 1, '9': 2, '0': 3 };
        const idx = map[e.key];
        if (p2Choices[idx] !== undefined) {
          handlePlayerPick(2, p2Choices[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, p1Choices, p2Choices, handlePlayerPick]);

  const cleanP1 = p1Name.trim() || '1-р тоглогч';
  const cleanP2 = p2Name.trim() || '2-р тоглогч';

  if (phase === 'setup') {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="text-center">
          <div className="w-16 h-16 rounded-3xl bg-indigo-100 text-indigo-700 flex items-center justify-center mx-auto mb-3">
            <Swords className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            2 сурагчийн хурдны дуэль
          </h2>
          <p className="text-sm sm:text-base text-slate-600 mt-1.5 max-w-md mx-auto">
            Найзтайгаа эсвэл аав ээжтэйгээ нэг дэлгэц дээр хэн нь түрүүлж зөв хариулахаа уралдаарай!
          </p>
        </div>

        {/* Player Names */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl p-3.5 space-y-1.5">
            <label
              htmlFor="duel-p1-name"
              className="block text-xs font-extrabold text-sky-900"
            >
              🦋 1-р тоглогчийн нэр
            </label>
            <input
              id="duel-p1-name"
              type="text"
              maxLength={24}
              value={p1Name}
              onChange={(e) => setP1Name(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-sky-300 bg-white font-display font-extrabold text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-3.5 space-y-1.5">
            <label
              htmlFor="duel-p2-name"
              className="block text-xs font-extrabold text-rose-900"
            >
              🚀 2-р тоглогчийн нэр
            </label>
            <input
              id="duel-p2-name"
              type="text"
              maxLength={24}
              value={p2Name}
              onChange={(e) => setP2Name(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-rose-300 bg-white font-display font-extrabold text-sm text-slate-900 focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Difficulty & Rounds */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600">Хүрдний түвшин:</div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'easy' as const, label: '2–5 хүрд' },
                { id: 'medium' as const, label: '2–9 хүрд' },
                { id: 'all' as const, label: '1–10 бүгд' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setDifficulty(d.id);
                  }}
                  className={`py-2.5 px-2 rounded-xl border-2 font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors ${
                    difficulty === d.id
                      ? 'bg-indigo-500 border-indigo-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600">Нийт бодлого:</div>
            <div className="grid grid-cols-3 gap-2">
              {[10, 15, 20].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setTotalRounds(cnt);
                  }}
                  className={`py-2.5 px-2 rounded-xl border-2 font-display font-extrabold text-xs sm:text-sm tabular-nums cursor-pointer transition-colors ${
                    totalRounds === cnt
                      ? 'bg-amber-400 border-amber-500 text-slate-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cnt} бодлого
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={startDuel}
            className="inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-indigo-500 border-b-4 border-indigo-700 text-white font-display text-xl font-black hover:bg-indigo-600 shadow-md transition-all cursor-pointer active:translate-y-0.5"
          >
            <Play className="w-6 h-6 fill-current" />
            <span>Дуэль эхлүүлэх!</span>
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'finished') {
    const winner =
      p1Score > p2Score ? cleanP1 : p2Score > p1Score ? cleanP2 : null;
    return (
      <section className="max-w-xl mx-auto bg-white rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-md text-center animate-pop space-y-5">
        <div className="text-5xl" aria-hidden="true">
          {winner ? '🏆' : '🤝'}
        </div>
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            {winner ? `Ялагч: ${winner}!` : 'Эн тэнцүү тэнцлээ!'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {totalRounds} бодлогын хурдны уралдааны дүн
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3.5">
          <div
            className={`rounded-2xl p-4 border-2 ${
              p1Score >= p2Score
                ? 'bg-sky-50 border-sky-400'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-xs font-extrabold text-sky-900 truncate">
              🦋 {cleanP1}
            </div>
            <div className="font-display text-4xl font-black text-slate-900 tabular-nums mt-1">
              {p1Score}
            </div>
            <div className="text-xs text-slate-500">оноо</div>
          </div>

          <div
            className={`rounded-2xl p-4 border-2 ${
              p2Score >= p1Score
                ? 'bg-rose-50 border-rose-400'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-xs font-extrabold text-rose-900 truncate">
              🚀 {cleanP2}
            </div>
            <div className="font-display text-4xl font-black text-slate-900 tabular-nums mt-1">
              {p2Score}
            </div>
            <div className="text-xs text-slate-500">оноо</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={startDuel}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-indigo-500 border-b-4 border-indigo-700 text-white font-display font-extrabold text-lg hover:bg-indigo-600 cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Дахин уралдах</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setPhase('setup');
            }}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-display font-bold text-base hover:bg-slate-200 cursor-pointer"
          >
            Тохиргоо солих
          </button>
        </div>
      </section>
    );
  }

  // Playing arena
  const theme = TABLE_THEMES[question.a];
  return (
    <section className="max-w-4xl mx-auto space-y-4">
      {/* Top Scoreboard Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2 bg-sky-50 border border-sky-200 rounded-xl px-3.5 py-2">
          <span aria-hidden="true">🦋</span>
          <span className="font-display font-black text-sm text-sky-950 truncate max-w-[120px]">
            {cleanP1}
          </span>
          <span className="font-display font-black text-xl text-sky-700 tabular-nums ml-1">
            {p1Score}
          </span>
        </div>

        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-600 tabular-nums">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>
              Бодлого {round}/{totalRounds}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2">
            <span className="font-display font-black text-xl text-rose-700 tabular-nums mr-1">
              {p2Score}
            </span>
            <span className="font-display font-black text-sm text-rose-950 truncate max-w-[120px]">
              {cleanP2}
            </span>
            <span aria-hidden="true">🚀</span>
          </div>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setPhase('setup');
            }}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 py-1.5 cursor-pointer"
          >
            Зогсоох
          </button>
        </div>
      </div>

      {/* Shared Question Banner */}
      <div
        className={`rounded-3xl border-2 p-6 sm:p-8 text-center transition-colors ${
          roundWinner
            ? 'bg-emerald-50 border-emerald-300 animate-pop'
            : `${theme.surfaceBg} ${theme.surfaceBorder}`
        }`}
      >
        <div className="font-display text-5xl sm:text-6xl font-black text-slate-900 tabular-nums tracking-tight">
          {question.a} × {question.b} ={' '}
          <span className={roundWinner ? 'text-emerald-600' : theme.textAccent}>
            {roundWinner ? question.answer : '?'}
          </span>
        </div>
        <div className="min-h-[24px] mt-2 text-sm font-display font-extrabold">
          {roundWinner === 1 ? (
            <span className="text-sky-700">🎉 {cleanP1} түрүүлж зөв хариуллаа! +1</span>
          ) : roundWinner === 2 ? (
            <span className="text-rose-700">🎉 {cleanP2} түрүүлж зөв хариуллаа! +1</span>
          ) : (
            <span className="text-slate-500 font-semibold text-xs">
              Хэн нь түрүүлж зөв хариугаа дарах вэ?
            </span>
          )}
        </div>
      </div>

      {/* Dual Player Choice Decks */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Player 1 Deck */}
        <div className="bg-sky-50/85 border-2 border-sky-200 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-black text-base text-sky-950">
              🦋 {cleanP1}
            </span>
            <span className="text-[11px] font-bold text-sky-700 tabular-nums">
              Товч: 1–4
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {p1Choices.map((choice, idx) => {
              const isWrong = p1WrongPicks.includes(choice);
              const isWinnerPick = roundWinner === 1 && choice === question.answer;
              return (
                <button
                  key={`p1-${round}-${choice}`}
                  type="button"
                  disabled={isWrong || roundWinner !== null}
                  onClick={() => handlePlayerPick(1, choice)}
                  className={`relative min-h-[68px] rounded-2xl border-2 border-b-4 font-display text-3xl font-black tabular-nums transition-all cursor-pointer ${
                    isWinnerPick
                      ? 'bg-emerald-500 border-emerald-700 text-white scale-[1.02]'
                      : isWrong
                      ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                      : 'bg-white border-sky-300 text-sky-950 hover:bg-sky-100 active:translate-y-0.5'
                  }`}
                >
                  <span className="absolute top-1.5 left-2.5 text-[11px] font-bold text-sky-400">
                    {idx + 1}
                  </span>
                  {choice}
                </button>
              );
            })}
          </div>
        </div>

        {/* Player 2 Deck */}
        <div className="bg-rose-50/85 border-2 border-rose-200 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-black text-base text-rose-950">
              🚀 {cleanP2}
            </span>
            <span className="text-[11px] font-bold text-rose-700 tabular-nums">
              Товч: 7, 8, 9, 0
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {p2Choices.map((choice, idx) => {
              const isWrong = p2WrongPicks.includes(choice);
              const isWinnerPick = roundWinner === 2 && choice === question.answer;
              const keyLabel = ['7', '8', '9', '0'][idx];
              return (
                <button
                  key={`p2-${round}-${choice}`}
                  type="button"
                  disabled={isWrong || roundWinner !== null}
                  onClick={() => handlePlayerPick(2, choice)}
                  className={`relative min-h-[68px] rounded-2xl border-2 border-b-4 font-display text-3xl font-black tabular-nums transition-all cursor-pointer ${
                    isWinnerPick
                      ? 'bg-emerald-500 border-emerald-700 text-white scale-[1.02]'
                      : isWrong
                      ? 'bg-rose-50 border-rose-200 text-rose-300 cursor-not-allowed'
                      : 'bg-white border-rose-300 text-rose-950 hover:bg-rose-100 active:translate-y-0.5'
                  }`}
                >
                  <span className="absolute top-1.5 left-2.5 text-[11px] font-bold text-rose-400">
                    {keyLabel}
                  </span>
                  {choice}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
