import React, { useState, useEffect, useCallback } from 'react';
import { Users, Play, RotateCcw, Trophy, Timer } from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  TABLE_THEMES,
  generateChoices,
  getRandomQuestion,
} from '../data/tables';
import { sound } from '../utils/sound';

type TeamDifficulty = 'easy' | 'medium' | 'all';
type TeamStyle = 'product' | 'division' | 'mixed';

interface TeamEntry {
  id: number;
  name: string;
  emoji: string;
  colorBg: string;
  colorBorder: string;
  score: number;
}

const DEFAULT_TEAMS: TeamEntry[] = [
  {
    id: 0,
    name: 'Шонхорууд',
    emoji: '🦅',
    colorBg: 'bg-sky-50',
    colorBorder: 'border-sky-400',
    score: 0,
  },
  {
    id: 1,
    name: 'Ирвэсүүд',
    emoji: '🐆',
    colorBg: 'bg-rose-50',
    colorBorder: 'border-rose-400',
    score: 0,
  },
  {
    id: 2,
    name: 'Пуужингууд',
    emoji: '🚀',
    colorBg: 'bg-amber-50',
    colorBorder: 'border-amber-400',
    score: 0,
  },
  {
    id: 3,
    name: 'Одод',
    emoji: '🌟',
    colorBg: 'bg-emerald-50',
    colorBorder: 'border-emerald-400',
    score: 0,
  },
];

function generateMissingChoices(target: number): number[] {
  const s = new Set<number>([target]);
  const offs = [1, -1, 2, -2, 3, -3];
  for (const off of offs.sort(() => Math.random() - 0.5)) {
    if (s.size >= 4) break;
    const v = target + off;
    if (v >= 1 && v <= 10) s.add(v);
  }
  let f = 1;
  while (s.size < 4) {
    s.add(f);
    f += 1;
  }
  return Array.from(s).sort(() => Math.random() - 0.5);
}

export const TeamBattleMode: React.FC = () => {
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [teamCount, setTeamCount] = useState<2 | 3 | 4>(2);
  const [teamNames, setTeamNames] = useState<string[]>([
    'Шонхорууд',
    'Ирвэсүүд',
    'Пуужингууд',
    'Одод',
  ]);
  const [difficulty, setDifficulty] = useState<TeamDifficulty>('medium');
  const [styleMode, setStyleMode] = useState<TeamStyle>('product');
  const [roundsPerTeam, setRoundsPerTeam] = useState<number>(4);
  const [useTimer, setUseTimer] = useState<boolean>(true);

  const [teams, setTeams] = useState<TeamEntry[]>([]);
  const [turnIndex, setTurnIndex] = useState<number>(0);
  const [question, setQuestion] = useState(() => getRandomQuestion(CORE_TABLES));
  const [isDivTurn, setIsDivTurn] = useState<boolean>(false);
  const [choices, setChoices] = useState<number[]>([]);
  const [timeLeft, setTimeLeft] = useState<number>(15);
  const [turnResult, setTurnResult] = useState<{
    status: 'correct' | 'wrong' | 'timeout';
    text: string;
  } | null>(null);

  const loadTurnQuestion = useCallback(
    (diff: TeamDifficulty, style: TeamStyle, prevKey?: string) => {
      const tables =
        diff === 'easy'
          ? [2, 3, 4, 5]
          : diff === 'medium'
          ? CORE_TABLES
          : ALL_TABLES;
      const q = getRandomQuestion(tables, prevKey);
      const div =
        style === 'division' || (style === 'mixed' && Math.random() < 0.4);
      setQuestion(q);
      setIsDivTurn(div);
      setChoices(div ? generateMissingChoices(q.b) : generateChoices(q.a, q.b));
      setTimeLeft(15);
      setTurnResult(null);
    },
    []
  );

  const totalTurns = teamCount * roundsPerTeam;

  const startBattle = () => {
    sound.playPop();
    const activeTeams = DEFAULT_TEAMS.slice(0, teamCount).map((t, idx) => ({
      ...t,
      name: teamNames[idx].trim() || `${idx + 1}-р баг`,
      score: 0,
    }));
    setTeams(activeTeams);
    setTurnIndex(0);
    setPhase('playing');
    loadTurnQuestion(difficulty, styleMode);
  };

  const advanceTurn = useCallback(
    (prevKey: string) => {
      const nextTurn = turnIndex + 1;
      if (nextTurn >= totalTurns) {
        sound.playCelebrate();
        setPhase('finished');
      } else {
        setTurnIndex(nextTurn);
        loadTurnQuestion(difficulty, styleMode, prevKey);
      }
    },
    [turnIndex, totalTurns, difficulty, styleMode, loadTurnQuestion]
  );

  // Turn countdown timer
  useEffect(() => {
    if (phase !== 'playing' || !useTimer || turnResult !== null) return;
    if (timeLeft <= 0) {
      sound.playWrong();
      const expected = isDivTurn ? question.b : question.answer;
      setTurnResult({
        status: 'timeout',
        text: `Хугацаа дууслаа! Зөв хариу: ${expected}`,
      });
      const tid = window.setTimeout(
        () => advanceTurn(`${question.a}x${question.b}`),
        1200
      );
      return () => window.clearTimeout(tid);
    }
    const timer = window.setTimeout(() => {
      setTimeLeft((t) => t - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [phase, useTimer, timeLeft, turnResult, isDivTurn, question, advanceTurn]);

  const handleAnswerPick = (choice: number) => {
    if (phase !== 'playing' || turnResult !== null) return;
    const expected = isDivTurn ? question.b : question.answer;
    const activeTeamIdx = turnIndex % teamCount;

    if (choice === expected) {
      sound.playCorrect();
      const speedBonus = useTimer && timeLeft >= 10 ? 5 : 0;
      const points = 10 + speedBonus;
      setTeams((prev) =>
        prev.map((t, idx) =>
          idx === activeTeamIdx ? { ...t, score: t.score + points } : t
        )
      );
      setTurnResult({
        status: 'correct',
        text: speedBonus
          ? `Гайхалтай хурд! +${points} оноо 🎉`
          : `Яг зөв! +${points} оноо ⭐`,
      });
    } else {
      sound.playWrong();
      setTurnResult({
        status: 'wrong',
        text: `Буруу байна! Зөв хариу: ${expected}`,
      });
    }

    window.setTimeout(() => {
      advanceTurn(`${question.a}x${question.b}`);
    }, 1100);
  };

  if (phase === 'setup') {
    return (
      <section className="max-w-3xl mx-auto bg-white rounded-3xl border-2 border-indigo-100 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="text-center">
          <div className="w-16 h-16 rounded-3xl bg-indigo-100 text-indigo-700 flex items-center justify-center mx-auto mb-3">
            <Users className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            🏫 Ангийн багийн тэмцээн (Проектор горим)
          </h2>
          <p className="text-sm sm:text-base text-slate-600 mt-1.5 max-w-lg mx-auto">
            Ангийг 2–4 багт хуваагаад самбар дээр гаргаж, багууд ээлжлэн бодлого бодож уралдаарай!
          </p>
        </div>

        {/* Team Count & Names */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600">Багийн тоо:</span>
            <div className="flex gap-2">
              {([2, 3, 4] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    setTeamCount(cnt);
                  }}
                  className={`px-4 py-2 rounded-xl border-2 font-display font-extrabold text-sm cursor-pointer ${
                    teamCount === cnt
                      ? 'bg-indigo-500 border-indigo-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cnt} баг
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {DEFAULT_TEAMS.slice(0, teamCount).map((t, idx) => (
              <div
                key={t.id}
                className={`${t.colorBg} border-2 ${t.colorBorder} rounded-2xl p-3 flex items-center gap-2.5`}
              >
                <span className="text-2xl shrink-0" aria-hidden="true">
                  {t.emoji}
                </span>
                <input
                  type="text"
                  maxLength={22}
                  value={teamNames[idx]}
                  onChange={(e) => {
                    const next = [...teamNames];
                    next[idx] = e.target.value;
                    setTeamNames(next);
                  }}
                  aria-label={`${idx + 1}-р багийн нэр`}
                  className="flex-1 min-h-[38px] px-3 rounded-xl border border-white/80 bg-white font-display font-extrabold text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Game Rules */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-600">Хүрдний түвшин:</div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'easy' as const, label: '2–5' },
                { id: 'medium' as const, label: '2–9' },
                { id: 'all' as const, label: '1–10' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDifficulty(d.id)}
                  className={`py-2 rounded-xl border-2 font-display font-extrabold text-xs cursor-pointer ${
                    difficulty === d.id
                      ? 'bg-sky-500 border-sky-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-600">Бодлогын төрөл:</div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'product' as const, label: 'Үржвэр' },
                { id: 'division' as const, label: 'Хуваах' },
                { id: 'mixed' as const, label: 'Холимог' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyleMode(s.id)}
                  className={`py-2 rounded-xl border-2 font-display font-extrabold text-xs cursor-pointer ${
                    styleMode === s.id
                      ? 'bg-teal-500 border-teal-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-600">Баг бүрд ээлж:</div>
            <div className="grid grid-cols-3 gap-1.5">
              {[3, 4, 5].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoundsPerTeam(r)}
                  className={`py-2 rounded-xl border-2 font-display font-extrabold text-xs tabular-nums cursor-pointer ${
                    roundsPerTeam === r
                      ? 'bg-amber-400 border-amber-500 text-slate-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {r} үе
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setUseTimer((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-extrabold cursor-pointer ${
              useTimer
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            <Timer className="w-4 h-4" />
            <span>15 сек цаг: {useTimer ? 'Асаалттай' : 'Унтраалттай'}</span>
          </button>

          <button
            type="button"
            onClick={startBattle}
            className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-2xl bg-indigo-500 border-b-4 border-indigo-700 text-white font-display text-lg sm:text-xl font-black hover:bg-indigo-600 shadow-md cursor-pointer active:translate-y-0.5"
          >
            <Play className="w-5 h-5 fill-current" />
            <span>Ангийн тэмцээн эхлүүлэх!</span>
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'finished') {
    const sorted = [...teams].sort((a, b) => b.score - a.score);
    const topScore = sorted[0]?.score ?? 0;
    const winners = sorted.filter((t) => t.score === topScore);
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-md text-center space-y-6 animate-pop">
        <div className="text-5xl" aria-hidden="true">
          🏆
        </div>
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            {winners.length === 1
              ? `Ялагч баг: ${winners[0].emoji} ${winners[0].name}!`
              : `Тэнцсэн ялагчид: ${winners.map((w) => w.name).join(' & ')}!`}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Ангийн багуудын эцсийн онооны хүснэгт
          </p>
        </div>

        <div className="space-y-2.5">
          {sorted.map((t, idx) => (
            <div
              key={t.id}
              className={`rounded-2xl border-2 p-4 flex items-center justify-between gap-3 ${
                idx === 0
                  ? 'bg-amber-50 border-amber-400'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="font-display font-black text-lg text-slate-500 w-7 tabular-nums">
                  {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`}
                </span>
                <span className="text-2xl">{t.emoji}</span>
                <span className="font-display font-black text-lg text-slate-900">
                  {t.name}
                </span>
              </div>
              <span className="font-display font-black text-2xl text-indigo-700 tabular-nums">
                {t.score} оноо
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={startBattle}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-indigo-500 border-b-4 border-indigo-700 text-white font-display font-extrabold text-base hover:bg-indigo-600 cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Дахин уралдах</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-display font-bold text-base hover:bg-slate-200 cursor-pointer"
          >
            Баг шинэчлэх
          </button>
        </div>
      </section>
    );
  }

  const activeTeamIdx = turnIndex % teamCount;
  const activeTeam = teams[activeTeamIdx];
  const theme = TABLE_THEMES[question.a];

  return (
    <section className="max-w-4xl mx-auto space-y-4">
      {/* Team Scoreboard */}
      <div
        className={`grid gap-3 ${
          teamCount === 2
            ? 'grid-cols-2'
            : teamCount === 3
            ? 'grid-cols-3'
            : 'grid-cols-2 sm:grid-cols-4'
        }`}
      >
        {teams.map((t, idx) => {
          const isTurn = idx === activeTeamIdx;
          return (
            <div
              key={t.id}
              className={`rounded-2xl border-2 p-3.5 transition-all ${
                isTurn
                  ? `${t.colorBg} ${t.colorBorder} ring-2 ring-indigo-300 shadow-sm scale-[1.02]`
                  : 'bg-white border-slate-200 opacity-80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-black text-sm sm:text-base text-slate-900 truncate">
                  {t.emoji} {t.name}
                </span>
                {isTurn && (
                  <span className="text-[11px] font-extrabold text-indigo-700 shrink-0">
                    Ээлж!
                  </span>
                )}
              </div>
              <div className="font-display text-3xl font-black text-slate-900 tabular-nums mt-1">
                {t.score}
              </div>
            </div>
          );
        })}
      </div>

      {/* Turn Status & Giant Projector Question Stage */}
      <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-bold text-slate-600 tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-indigo-800 font-display font-black text-sm sm:text-base">
            <Trophy className="w-4 h-4 text-amber-500" />
            Одоогийн баг: {activeTeam?.emoji} {activeTeam?.name}
          </span>

          <div className="flex items-center gap-3">
            <span>
              Асуулт {turnIndex + 1}/{totalTurns}
            </span>
            {useTimer && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-black ${
                  timeLeft <= 5
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-sky-100 text-sky-800'
                }`}
              >
                <Timer className="w-4 h-4" />
                {timeLeft} сек
              </span>
            )}
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Зогсоох
            </button>
          </div>
        </div>

        {/* Giant Equation Card */}
        <div
          className={`rounded-3xl border-2 p-7 sm:p-10 text-center transition-colors ${
            turnResult?.status === 'correct'
              ? 'bg-emerald-50 border-emerald-300 animate-pop'
              : turnResult
              ? 'bg-rose-50 border-rose-200 animate-shake'
              : `${theme.surfaceBg} ${theme.surfaceBorder}`
          }`}
        >
          <div className="font-display text-5xl sm:text-7xl font-black text-slate-900 tabular-nums tracking-tight">
            {isDivTurn
              ? `${question.answer} ÷ ${question.a} = ?`
              : `${question.a} × ${question.b} = ?`}
          </div>
          <div className="min-h-[28px] mt-3 font-display text-lg font-extrabold">
            {turnResult ? (
              <span
                className={
                  turnResult.status === 'correct'
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }
              >
                {turnResult.text}
              </span>
            ) : (
              <span className="text-sm text-slate-500 font-semibold">
                {activeTeam?.name} багийнхан зөв хариуг сонгоорой!
              </span>
            )}
          </div>
        </div>

        {/* 4 Giant Projector Answer Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {choices.map((c) => {
            const expected = isDivTurn ? question.b : question.answer;
            const highlightCorrect =
              turnResult !== null && c === expected;
            return (
              <button
                key={c}
                type="button"
                disabled={turnResult !== null}
                onClick={() => handleAnswerPick(c)}
                className={`min-h-[82px] rounded-2xl border-2 border-b-4 font-display text-4xl font-black tabular-nums transition-all cursor-pointer ${
                  highlightCorrect
                    ? 'bg-emerald-500 border-emerald-700 text-white scale-[1.03]'
                    : 'bg-slate-50 border-slate-200 border-b-slate-300 text-slate-900 hover:bg-indigo-50 hover:border-indigo-300 active:translate-y-0.5'
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
