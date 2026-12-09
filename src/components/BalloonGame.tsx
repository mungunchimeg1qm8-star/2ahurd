import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Play, RotateCcw, Star, Heart, Flame } from 'lucide-react';
import {
  ALL_TABLES,
  CORE_TABLES,
  generateChoices,
  getRandomQuestion,
} from '../data/tables';
import { sound } from '../utils/sound';

interface BalloonGameProps {
  onEarnStars: (stars: number, reason: string) => void;
}

type BalloonDifficulty = 'easy' | 'medium' | 'all';

interface BalloonItem {
  id: string;
  value: number;
  xPct: number; // 12..82
  yPct: number; // starts ~105, drifts upward toward -18
  speed: number;
  colorClass: string;
  popped: boolean;
}

const BALLOON_COLORS = [
  'bg-rose-500 border-rose-700 text-white',
  'bg-sky-500 border-sky-700 text-white',
  'bg-amber-400 border-amber-600 text-slate-950',
  'bg-emerald-500 border-emerald-700 text-white',
];

const TOTAL_WAVES = 12;

export const BalloonGame: React.FC<BalloonGameProps> = ({ onEarnStars }) => {
  const [difficulty, setDifficulty] = useState<BalloonDifficulty>('medium');
  const [phase, setPhase] = useState<'ready' | 'playing' | 'finished'>('ready');
  const [wave, setWave] = useState<number>(1);
  const [score, setScore] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [lives, setLives] = useState<number>(3);
  const [question, setQuestion] = useState(() => getRandomQuestion(CORE_TABLES));
  const [balloons, setBalloons] = useState<BalloonItem[]>([]);
  const [bannerMsg, setBannerMsg] = useState<string>('');

  const livesRef = useRef(3);
  const waveRef = useRef(1);
  const scoreRef = useRef(0);
  const phaseRef = useRef<'ready' | 'playing' | 'finished'>('ready');
  const balloonsRef = useRef<BalloonItem[]>([]);
  const rafRef = useRef<number | null>(null);
  const waveTimeoutRef = useRef<number | null>(null);

  const getTables = useCallback((diff: BalloonDifficulty) => {
    if (diff === 'easy') return [2, 3, 4, 5];
    if (diff === 'medium') return CORE_TABLES;
    return ALL_TABLES;
  }, []);

  const spawnWave = useCallback(
    (diff: BalloonDifficulty, prevKey?: string) => {
      const q = getRandomQuestion(getTables(diff), prevKey);
      const choices = generateChoices(q.a, q.b);
      const lanes = [14, 36, 58, 79];
      const baseSpeed = diff === 'easy' ? 12 : diff === 'medium' ? 15.5 : 18;
      const items: BalloonItem[] = choices.map((val, idx) => ({
        id: `${Date.now()}-${idx}-${val}`,
        value: val,
        xPct: lanes[idx] + (Math.random() * 5 - 2.5),
        yPct: 102 + idx * 9,
        speed: baseSpeed + Math.random() * 3.5,
        colorClass: BALLOON_COLORS[idx % BALLOON_COLORS.length],
        popped: false,
      }));
      balloonsRef.current = items;
      setQuestion(q);
      setBalloons(items);
    },
    [getTables]
  );

  const finishGame = useCallback(
    (finalScore: number) => {
      if (phaseRef.current === 'finished') return;
      phaseRef.current = 'finished';
      setPhase('finished');
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      if (waveTimeoutRef.current) window.clearTimeout(waveTimeoutRef.current);

      const stars =
        finalScore >= 110 ? 3 : finalScore >= 70 ? 2 : finalScore >= 40 ? 1 : 0;
      if (stars > 0) {
        sound.playCelebrate();
        onEarnStars(
          stars,
          `🎈 «Бөмбөлөг хагалах» тоглоомоос ${finalScore} оноо авч +${stars} ⭐ цуглууллаа`
        );
      }
    },
    [onEarnStars]
  );

  const startGame = () => {
    sound.playPop();
    livesRef.current = 3;
    waveRef.current = 1;
    scoreRef.current = 0;
    phaseRef.current = 'playing';
    setLives(3);
    setWave(1);
    setScore(0);
    setStreak(0);
    setBannerMsg('');
    setPhase('playing');
    spawnWave(difficulty);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      if (waveTimeoutRef.current) window.clearTimeout(waveTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'playing') return;

    let lastTs = performance.now();
    let missedThisWave = false;

    const tick = (now: number) => {
      if (phaseRef.current !== 'playing') return;
      const dt = Math.min((now - lastTs) / 1000, 0.08);
      lastTs = now;

      const prev = balloonsRef.current;
      if (prev.length > 0) {
        let correctEscaped = false;
        const next = prev.map((b) => {
          if (b.popped) return b;
          const nextY = b.yPct - b.speed * dt;
          if (b.value === question.answer && nextY < -14) {
            correctEscaped = true;
          }
          return { ...b, yPct: nextY };
        });

        balloonsRef.current = next;
        setBalloons(next);

        if (correctEscaped && !missedThisWave) {
          missedThisWave = true;
          sound.playWrong();
          const nextLives = livesRef.current - 1;
          livesRef.current = nextLives;
          setLives(nextLives);
          setStreak(0);
          setBannerMsg('Бөмбөлөг нисчихлээ!');

          if (nextLives <= 0 || waveRef.current >= TOTAL_WAVES) {
            waveTimeoutRef.current = window.setTimeout(
              () => finishGame(scoreRef.current),
              250
            );
            return;
          } else {
            const nextW = waveRef.current + 1;
            waveRef.current = nextW;
            setWave(nextW);
            spawnWave(difficulty, `${question.a}x${question.b}`);
            return;
          }
        }
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [phase, question, difficulty, spawnWave, finishGame]);

  const handlePopBalloon = (item: BalloonItem) => {
    if (phaseRef.current !== 'playing' || item.popped) return;

    const updated = balloonsRef.current.map((b) =>
      b.id === item.id ? { ...b, popped: true } : b
    );
    balloonsRef.current = updated;
    setBalloons(updated);

    if (item.value === question.answer) {
      sound.playCorrect();
      const nextScore = scoreRef.current + 10;
      scoreRef.current = nextScore;
      setScore(nextScore);
      setStreak((s) => s + 1);
      setBannerMsg('Яг зөв! +10 💥');

      if (waveRef.current >= TOTAL_WAVES) {
        waveTimeoutRef.current = window.setTimeout(
          () => finishGame(nextScore),
          320
        );
      } else {
        waveTimeoutRef.current = window.setTimeout(() => {
          const nextW = waveRef.current + 1;
          waveRef.current = nextW;
          setWave(nextW);
          setBannerMsg('');
          spawnWave(difficulty, `${question.a}x${question.b}`);
        }, 280);
      }
    } else {
      sound.playWrong();
      const nextLives = livesRef.current - 1;
      livesRef.current = nextLives;
      setLives(nextLives);
      setStreak(0);
      setBannerMsg('Өө, буруу бөмбөлөг!');
      if (nextLives <= 0) {
        waveTimeoutRef.current = window.setTimeout(
          () => finishGame(scoreRef.current),
          280
        );
      }
    }
  };

  if (phase === 'ready') {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border-2 border-rose-100 p-6 sm:p-8 shadow-sm text-center space-y-6">
        <div>
          <div className="w-16 h-16 rounded-3xl bg-rose-100 text-3xl flex items-center justify-center mx-auto mb-3">
            🎈
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            Бөмбөлөг хагалах тоглоом
          </h2>
          <p className="text-sm sm:text-base text-slate-600 mt-1.5 max-w-md mx-auto">
            Хөөрч яваа бөмбөлөгүүдээс зөв үржвэртэй бөмбөлгийг амжиж дараад оноо цуглуулаарай!
          </p>
        </div>

        <div className="space-y-2 max-w-md mx-auto">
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
                    ? 'bg-rose-500 border-rose-600 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={startGame}
          className="inline-flex items-center justify-center gap-2 px-8 py-4 rounded-2xl bg-rose-500 border-b-4 border-rose-700 text-white font-display text-xl font-black hover:bg-rose-600 shadow-md cursor-pointer active:translate-y-0.5"
        >
          <Play className="w-6 h-6 fill-current" />
          <span>Бөмбөлөг хөөргөх!</span>
        </button>
      </section>
    );
  }

  if (phase === 'finished') {
    const stars =
      score >= 110 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0;
    return (
      <section className="max-w-xl mx-auto bg-white rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-md text-center space-y-5 animate-pop">
        <div className="text-5xl" aria-hidden="true">
          🎈
        </div>
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            Тоглоом дууслаа!
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {stars > 0
              ? `Маш хурдан байлаа! +${stars} ⭐ шагнал авлаа!`
              : 'Дахин оролдоод 40+ оноо авч од цуглуулаарай!'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3.5 max-w-sm mx-auto">
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
            <div className="text-xs font-semibold text-rose-800">Нийт оноо</div>
            <div className="font-display text-3xl font-black text-slate-900 tabular-nums">
              {score}
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5">
            <div className="text-xs font-semibold text-amber-800">Авсан од</div>
            <div className="font-display text-3xl font-black text-amber-700 tabular-nums flex items-center justify-center gap-1">
              +{stars} <Star className="w-6 h-6 fill-amber-400 text-amber-500" />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={startGame}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-rose-500 border-b-4 border-rose-700 text-white font-display font-extrabold text-base hover:bg-rose-600 cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Дахин тоглох</span>
          </button>
          <button
            type="button"
            onClick={() => {
              phaseRef.current = 'ready';
              setPhase('ready');
            }}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-display font-bold text-base hover:bg-slate-200 cursor-pointer"
          >
            Түвшин солих
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-3xl mx-auto space-y-3">
      {/* Compact HUD Above Stage (Never covers balloons!) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-4 text-xs sm:text-sm font-bold text-slate-700 tabular-nums">
          <span>
            Үе: <strong>{wave}/{TOTAL_WAVES}</strong>
          </span>
          <span className="text-emerald-700">
            Оноо: <strong className="text-base">{score}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-orange-600">
            <Flame className="w-4 h-4" />
            {streak}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1" aria-label={`Амь: ${lives}`}>
            {[1, 2, 3].map((idx) => (
              <Heart
                key={idx}
                className={`w-5 h-5 ${
                  idx <= lives
                    ? 'fill-rose-500 text-rose-500'
                    : 'text-slate-200'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => finishGame(scoreRef.current)}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
          >
            Дуусгах
          </button>
        </div>
      </div>

      {/* Target Equation Banner Above Sky Arena */}
      <div className="bg-gradient-to-r from-sky-500 to-indigo-500 rounded-2xl px-5 py-3 text-white flex items-center justify-between gap-3 shadow-xs">
        <div className="font-display text-2xl sm:text-3xl font-black tabular-nums">
          {question.a} × {question.b} = ?
        </div>
        <div className="text-xs sm:text-sm font-display font-extrabold text-amber-200 min-h-[20px]">
          {bannerMsg || 'Зөв бөмбөлгийг дараарай!'}
        </div>
      </div>

      {/* Bounded Sky Arena */}
      <div className="relative h-[380px] sm:h-[420px] rounded-3xl border-2 border-sky-200 bg-gradient-to-b from-sky-100 via-sky-50 to-emerald-50 overflow-hidden select-none">
        {balloons.map((b) =>
          b.popped ? null : (
            <button
              key={b.id}
              type="button"
              onClick={() => handlePopBalloon(b)}
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-[74px] h-[88px] sm:w-[82px] sm:h-[96px] rounded-full border-2 border-b-[6px] ${b.colorClass} font-display text-2xl sm:text-3xl font-black tabular-nums shadow-md flex items-center justify-center cursor-pointer active:scale-90 transition-transform`}
            >
              <span>{b.value}</span>
              {/* Balloon String */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 w-0.5 h-5 bg-slate-500/50"
              />
            </button>
          )
        )}
      </div>
    </section>
  );
};
