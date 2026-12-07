import React, { useState } from 'react';
import { X, Award, RotateCcw } from 'lucide-react';
import { ALL_TABLES, TABLE_THEMES } from '../data/tables';
import { StudentProgress } from '../utils/storage';
import { sound } from '../utils/sound';

interface BadgesModalProps {
  isOpen: boolean;
  onClose: () => void;
  progress: StudentProgress;
  onResetProgress: () => void;
}

export const BadgesModal: React.FC<BadgesModalProps> = ({
  isOpen,
  onClose,
  progress,
  onResetProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  if (!isOpen) return null;

  const achievements = [
    {
      id: 'first-step',
      title: 'Анхны алхам',
      desc: 'Анхны бодлогоо зөв бодсон',
      emoji: '🌱',
      unlocked: progress.totalCorrectAnswers >= 1,
    },
    {
      id: 'star-collector',
      title: 'Од цуглуулагч',
      desc: 'Нийт 3 од цуглуулсан',
      emoji: '⭐',
      unlocked: progress.totalStarsEarned >= 3,
    },
    {
      id: 'speed-rocket',
      title: 'Хурдан пуужин',
      desc: 'Тэмцээнд 10+ оноо авсан',
      emoji: '🚀',
      unlocked: progress.quizHighScore >= 10,
    },
    {
      id: 'streak-fire',
      title: 'Тасралтгүй гал',
      desc: '5 дараалж зөв хариулсан',
      emoji: '🔥',
      unlocked: progress.quizBestStreak >= 5,
    },
    {
      id: 'master-king',
      title: 'Хүрдний аварга',
      desc: 'Бүх 2–9 хүрдийг цээжилсэн',
      emoji: '👑',
      unlocked: [2, 3, 4, 5, 6, 7, 8, 9].every((n) =>
        progress.completedTables.includes(n)
      ),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="badges-modal-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 sm:p-7 animate-pop">
        <div className="flex items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <Award className="w-7 h-7 text-amber-500" />
            <h2
              id="badges-modal-title"
              className="font-display text-2xl font-black text-slate-900"
            >
              Миний амжилт
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setConfirmReset(false);
              onClose();
            }}
            className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
            aria-label="Хаах"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          <div className="bg-sky-50 border border-sky-100 rounded-2xl p-3.5 text-center">
            <div className="text-xs font-semibold text-sky-700 mb-1">Дээд оноо</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {progress.quizHighScore}
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-center">
            <div className="text-xs font-semibold text-amber-800 mb-1">Нийт од</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {progress.totalStarsEarned} ⭐
            </div>
          </div>
          <div className="bg-orange-50 border border-orange-100 rounded-2xl p-3.5 text-center">
            <div className="text-xs font-semibold text-orange-700 mb-1">Шилдэг цуврал</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {progress.quizBestStreak} 🔥
            </div>
          </div>
          <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-3.5 text-center">
            <div className="text-xs font-semibold text-emerald-700 mb-1">Цээжилсэн хүрд</div>
            <div className="font-display text-2xl font-black text-slate-900 tabular-nums">
              {progress.completedTables.length}/10
            </div>
          </div>
        </div>

        {/* Star Sources & Teacher/Parent Praise */}
        <div className="mb-6 bg-gradient-to-r from-amber-50/90 via-yellow-50/70 to-rose-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-700 tabular-nums">
            <span>🎯 Дасгал, тэмцээнээс: <strong>{progress.earnedStars} ⭐</strong></span>
            <span>👩‍🏫 Багшаас: <strong className="text-sky-700">{progress.teacherStars} ⭐</strong></span>
            <span>👨‍👩‍👧 Эцэг эхээс: <strong className="text-rose-700">{progress.parentStars} ⭐</strong></span>
          </div>

          {progress.starGifts.length > 0 && (
            <div className="pt-2 border-t border-amber-200/70 space-y-1.5">
              <div className="text-xs font-extrabold text-amber-950">
                Сүүлд авсан урамшууллын одууд:
              </div>
              {progress.starGifts.slice(0, 3).map((gift) => (
                <div
                  key={gift.id}
                  className="bg-white/90 rounded-xl px-3 py-1.5 text-xs text-slate-700 flex items-center justify-between gap-2"
                >
                  <span>
                    {gift.fromRole === 'teacher' ? '👩‍🏫 Багш' : '👨‍👩‍👧 Эцэг эх'}: {gift.note}
                  </span>
                  <strong className="text-amber-600 font-display shrink-0 tabular-nums">
                    +{gift.stars} ⭐
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Table Mastery Grid */}
        <div className="mb-6">
          <h3 className="font-display text-base font-extrabold text-slate-800 mb-3">
            Хүрд бүрийн тэмдэг
          </h3>
          <div className="grid grid-cols-5 gap-2.5">
            {ALL_TABLES.map((num) => {
              const t = TABLE_THEMES[num];
              const isDone = progress.completedTables.includes(num);
              const count = progress.tableCorrectCounts[num] || 0;
              return (
                <div
                  key={num}
                  className={`rounded-2xl border-2 p-2.5 text-center transition-colors ${
                    isDone
                      ? 'bg-emerald-50 border-emerald-300'
                      : 'bg-slate-50 border-slate-100 opacity-75'
                  }`}
                >
                  <div className="text-xl leading-none mb-1">{t.emoji}</div>
                  <div className="font-display text-lg font-black text-slate-900 tabular-nums">
                    {num}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    {isDone ? 'Цээжилсэн ⭐' : `${Math.min(count, 5)}/5`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Special Achievement Badges */}
        <div className="mb-6">
          <h3 className="font-display text-base font-extrabold text-slate-800 mb-3">
            Шагнал ба цомууд
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {achievements.map((ach) => (
              <div
                key={ach.id}
                className={`flex items-center gap-3 p-3 rounded-2xl border ${
                  ach.unlocked
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-slate-50 border-slate-100 opacity-60'
                }`}
              >
                <span className="text-2xl shrink-0" aria-hidden="true">
                  {ach.unlocked ? ach.emoji : '🔒'}
                </span>
                <div>
                  <div className="font-display font-extrabold text-sm text-slate-900">
                    {ach.title}
                  </div>
                  <div className="text-xs text-slate-600">{ach.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setConfirmReset(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Амжилтыг шинэчлэх</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-rose-700">
                Бүх оноог устгах уу?
              </span>
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  onResetProgress();
                  setConfirmReset(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-bold hover:bg-rose-600 cursor-pointer"
              >
                Тийм
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Үгүй
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setConfirmReset(false);
              onClose();
            }}
            className="px-6 py-2.5 rounded-xl bg-sky-500 text-white font-display font-bold text-sm hover:bg-sky-600 transition-colors cursor-pointer"
          >
            Хаах
          </button>
        </div>
      </div>
    </div>
  );
};
