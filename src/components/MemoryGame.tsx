import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RotateCcw, Star, Clock, Sparkles, Play } from 'lucide-react';
import { ALL_TABLES, CORE_TABLES, generateChoices } from '../data/tables';
import { sound } from '../utils/sound';

interface MemoryGameProps {
  onEarnStars: (stars: number, reason: string) => void;
}

type MemoryDifficulty = 'easy' | 'medium' | 'all';

interface MemoryCard {
  uid: string;
  pairId: string;
  kind: 'expr' | 'val';
  label: string;
  matched: boolean;
}

const CARD_PAIRS_CACHE_LIMIT = 40;

function generateMemoryDeck(
  diff: MemoryDifficulty,
  pairCount: number
): MemoryCard[] {
  const tables =
    diff === 'easy'
      ? [2, 3, 4, 5]
      : diff === 'medium'
      ? CORE_TABLES
      : ALL_TABLES;

  const usedProducts = new Set<number>();
  const usedPairs = new Set<string>();
  const chosen: Array<{ a: number; b: number; prod: number }> = [];

  for (let attempt = 0; attempt < CARD_PAIRS_CACHE_LIMIT * 4; attempt++) {
    if (chosen.length >= pairCount) break;
    const a = tables[Math.floor(Math.random() * tables.length)];
    const b = Math.floor(Math.random() * 9) + 2; // 2..10 for interesting cards
    const prod = a * b;
    const key = `${a}x${b}`;
    // Avoid ambiguous duplicate products on the same board!
    if (!usedProducts.has(prod) && !usedPairs.has(key)) {
      usedProducts.add(prod);
      usedPairs.add(key);
      chosen.push({ a, b, prod });
    }
  }

  // Fallback if needed
  let safety = 0;
  while (chosen.length < pairCount && safety < 50) {
    safety += 1;
    const a = tables[safety % tables.length];
    const b = (safety % 10) + 1;
    const prod = a * b;
    if (!usedProducts.has(prod)) {
      usedProducts.add(prod);
      chosen.push({ a, b, prod });
    }
  }

  const cards: MemoryCard[] = [];
  chosen.forEach((item, idx) => {
    const pid = `pair-${idx}`;
    cards.push({
      uid: `${pid}-expr`,
      pairId: pid,
      kind: 'expr',
      label: `${item.a} × ${item.b}`,
      matched: false,
    });
    cards.push({
      uid: `${pid}-val`,
      pairId: pid,
      kind: 'val',
      label: String(item.prod),
      matched: false,
    });
  });

  // Ensure generateChoices import isn't unused if we use it elsewhere, or omit
  void generateChoices;
  return cards.sort(() => Math.random() - 0.5);
}

export const MemoryGame: React.FC<MemoryGameProps> = ({ onEarnStars }) => {
  const [difficulty, setDifficulty] = useState<MemoryDifficulty>('medium');
  const [pairCount, setPairCount] = useState<6 | 8>(6);
  const [cards, setCards] = useState<MemoryCard[]>(() =>
    generateMemoryDeck('medium', 6)
  );
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [matchedPairs, setMatchedPairs] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'won'>('ready');
  const [locked, setLocked] = useState<boolean>(false);

  const timeoutRef = useRef<number | null>(null);

  const startNewGame = useCallback(
    (nextDiff: MemoryDifficulty = difficulty, nextPairs: 6 | 8 = pairCount) => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      sound.playPop();
      setCards(generateMemoryDeck(nextDiff, nextPairs));
      setFlippedIndices([]);
      setMoves(0);
      setMatchedPairs(0);
      setElapsedSec(0);
      setLocked(false);
      setPhase('playing');
    },
    [difficulty, pairCount]
  );

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const handleCardClick = (idx: number) => {
    if (phase !== 'playing' || locked) return;
    const target = cards[idx];
    if (!target || target.matched || flippedIndices.includes(idx)) return;

    sound.playPop();
    const nextFlipped = [...flippedIndices, idx];
    setFlippedIndices(nextFlipped);

    if (nextFlipped.length === 2) {
      const [firstIdx, secondIdx] = nextFlipped;
      const c1 = cards[firstIdx];
      const c2 = cards[secondIdx];
      setMoves((m) => m + 1);
      setLocked(true);

      if (c1.pairId === c2.pairId) {
        sound.playCorrect();
        timeoutRef.current = window.setTimeout(() => {
          setCards((prev) =>
            prev.map((c, i) =>
              i === firstIdx || i === secondIdx ? { ...c, matched: true } : c
            )
          );
          setFlippedIndices([]);
          setLocked(false);
          const nextMatched = matchedPairs + 1;
          setMatchedPairs(nextMatched);
          if (nextMatched >= pairCount) {
            sound.playCelebrate();
            const stars = pairCount === 8 ? 3 : 2;
            onEarnStars(
              stars,
              `🃏 «Хосыг олох» тоглоомоор ${pairCount} хос олж +${stars} ⭐ авлаа`
            );
            setPhase('won');
          }
        }, 320);
      } else {
        timeoutRef.current = window.setTimeout(() => {
          setFlippedIndices([]);
          setLocked(false);
        }, 720);
      }
    }
  };

  if (phase === 'ready') {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-3xl border-2 border-sky-100 p-6 sm:p-8 shadow-sm text-center space-y-6">
        <div>
          <div className="w-16 h-16 rounded-3xl bg-sky-100 text-3xl flex items-center justify-center mx-auto mb-3">
            🃏
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            Хосыг олох — Ой тогтоолтын тоглоом
          </h2>
          <p className="text-sm sm:text-base text-slate-600 mt-1.5 max-w-md mx-auto">
            «4 × 6» ба «24» гэх мэт тохирох хосыг эргүүлж олоод +2 ⭐ эсвэл +3 ⭐ цуглуулаарай!
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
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
                      ? 'bg-sky-500 border-sky-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600">Картын тоо:</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setPairCount(6);
                }}
                className={`py-2.5 px-2 rounded-xl border-2 font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors ${
                  pairCount === 6
                    ? 'bg-amber-400 border-amber-500 text-slate-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                12 карт (6 хос · +2 ⭐)
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setPairCount(8);
                }}
                className={`py-2.5 px-2 rounded-xl border-2 font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors ${
                  pairCount === 8
                    ? 'bg-amber-400 border-amber-500 text-slate-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                16 карт (8 хос · +3 ⭐)
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => startNewGame(difficulty, pairCount)}
          className="inline-flex items-center justify-center gap-2 px-8 py-4 rounded-2xl bg-sky-500 border-b-4 border-sky-700 text-white font-display text-xl font-black hover:bg-sky-600 shadow-md cursor-pointer active:translate-y-0.5"
        >
          <Play className="w-6 h-6 fill-current" />
          <span>Тоглоом эхлүүлэх!</span>
        </button>
      </section>
    );
  }

  if (phase === 'won') {
    const stars = pairCount === 8 ? 3 : 2;
    return (
      <section className="max-w-xl mx-auto bg-white rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-md text-center space-y-5 animate-pop">
        <div className="text-5xl" aria-hidden="true">
          🎉
        </div>
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
            Бүх хосыг олчихлоо!
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Ой тогтоолт ба хүрдний мэдлэг үнэхээр мундаг байна!
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3">
            <div className="text-xs font-semibold text-sky-800">Оролдлого</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {moves}
            </div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
            <div className="text-xs font-semibold text-emerald-800">Хугацаа</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {elapsedSec} сек
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
            <div className="text-xs font-semibold text-amber-800">Шагналын од</div>
            <div className="font-display text-2xl font-black text-amber-700 tabular-nums flex items-center justify-center gap-1">
              +{stars} <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => startNewGame(difficulty, pairCount)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-sky-500 border-b-4 border-sky-700 text-white font-display font-extrabold text-base hover:bg-sky-600 cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Дахин тоглох</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase('ready')}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-display font-bold text-base hover:bg-slate-200 cursor-pointer"
          >
            Тохиргоо солих
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-3xl mx-auto space-y-4">
      {/* HUD */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs text-xs sm:text-sm font-bold text-slate-700 tabular-nums">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <Sparkles className="w-4 h-4" />
            Олдсон: {matchedPairs}/{pairCount}
          </span>
          <span>Оролдлого: {moves}</span>
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Clock className="w-4 h-4" />
            {elapsedSec} сек
          </span>
        </div>

        <button
          type="button"
          onClick={() => startNewGame(difficulty, pairCount)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Шинээр эхлэх</span>
        </button>
      </div>

      {/* Card Grid */}
      <div
        className={`grid gap-3 ${
          pairCount === 8
            ? 'grid-cols-4'
            : 'grid-cols-3 sm:grid-cols-4'
        }`}
      >
        {cards.map((card, idx) => {
          const isFlipped = flippedIndices.includes(idx) || card.matched;
          return (
            <button
              key={card.uid}
              type="button"
              disabled={card.matched}
              onClick={() => handleCardClick(idx)}
              className={`min-h-[96px] sm:min-h-[112px] rounded-2xl border-2 border-b-4 font-display font-black transition-all duration-150 flex flex-col items-center justify-center p-2 select-none ${
                card.matched
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 opacity-85'
                  : isFlipped
                  ? card.kind === 'expr'
                    ? 'bg-sky-50 border-sky-400 text-sky-950 scale-[1.02] shadow-sm'
                    : 'bg-amber-50 border-amber-400 text-amber-950 scale-[1.02] shadow-sm'
                  : 'bg-gradient-to-b from-indigo-500 to-indigo-600 border-indigo-800 text-white hover:from-indigo-400 hover:to-indigo-500 cursor-pointer active:translate-y-0.5'
              }`}
            >
              {isFlipped ? (
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wide opacity-70 mb-0.5">
                    {card.kind === 'expr' ? 'Үржвэр' : 'Хариу'}
                  </span>
                  <span
                    className={`tabular-nums ${
                      card.kind === 'expr'
                        ? 'text-xl sm:text-2xl'
                        : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {card.label}
                  </span>
                </>
              ) : (
                <span className="text-2xl sm:text-3xl" aria-hidden="true">
                  🌟
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};
