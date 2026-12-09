import React, { useState, useEffect } from 'react';
import { X, Star, Award, Check, Send } from 'lucide-react';
import { getAvatarById } from '../data/tables';
import { sound } from '../utils/sound';
import { WishTree3DScene } from './WishTree3DScene';

export interface WishTreeStudent {
  id: string;
  name: string;
  avatarId: string;
  totalStarsEarned: number;
  completedCount: number;
  wishNote?: string;
}

interface WishTreeModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: WishTreeStudent[];
  classTotalStars: number;
  classStarGoal: number;
  currentStudentId: string | null;
  currentStudentName: string;
  currentStudentStars: number;
  currentWishNote: string;
  verifiedTablesCount?: number;
  onSaveWishNote: (note: string) => Promise<void> | void;
}

export const WishTreeModal: React.FC<WishTreeModalProps> = ({
  isOpen,
  onClose,
  students,
  classTotalStars,
  classStarGoal,
  currentStudentId,
  currentStudentName,
  currentStudentStars,
  currentWishNote,
  verifiedTablesCount = 0,
  onSaveWishNote,
}) => {
  const topStudent = students[0] || null;
  const [selectedId, setSelectedId] = useState<string | null>(
    topStudent?.id || null
  );
  const [wishInput, setWishInput] = useState<string>(currentWishNote || '');
  const [wishSaving, setWishSaving] = useState<boolean>(false);
  const [wishSavedMsg, setWishSavedMsg] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedId((prev) =>
        prev && students.some((s) => s.id === prev) ? prev : students[0]?.id || null
      );
      setWishInput(currentWishNote || '');
      setWishSavedMsg(false);
    }
  }, [isOpen, students, currentWishNote]);

  if (!isOpen) return null;

  const starsNeededForTop =
    topStudent && topStudent.id !== currentStudentId
      ? Math.max(1, topStudent.totalStarsEarned - currentStudentStars + 1)
      : 0;

  const goalPct = Math.min(
    100,
    Math.round((classTotalStars / Math.max(1, classStarGoal)) * 100)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wish-tree-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-5xl max-h-[94vh] overflow-y-auto p-5 sm:p-7 animate-pop">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
          <div>
            <h2
              id="wish-tree-title"
              className="font-display text-2xl sm:text-3xl font-black text-slate-900 leading-tight flex items-center gap-2"
            >
              <span aria-hidden="true">🎄</span>
              <span>2а ангийн 3D Хүслийн сүлд мод</span>
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Хүрдээрээ хамгийн олон од цуглуулсан сурагч 3D сүлд модны оройн од болж гэрэлтэнэ!
            </p>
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

        {/* Two-Zone Layout: Interactive 3D Festive Tree Stage + Collectors Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Zone: Interactive 3D Christmas Tree Stage + Adventure Milestone Unlocks */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <WishTree3DScene
              students={students}
              selectedId={selectedId}
              currentStudentId={currentStudentId}
              verifiedTablesCount={verifiedTablesCount}
              onSelectStudent={(id) => setSelectedId(id)}
            />

            {/* 3D Tree Unlockable Rewards from 10-Station Adventure */}
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  req: 3,
                  emoji: '❄️',
                  title: 'Цасан талст',
                  unlocked: verifiedTablesCount >= 3,
                },
                {
                  req: 6,
                  emoji: '🔔',
                  title: 'Баярын хонх',
                  unlocked: verifiedTablesCount >= 6,
                },
                {
                  req: 10,
                  emoji: '👑',
                  title: 'Алтан титэм',
                  unlocked: verifiedTablesCount >= 10,
                },
              ].map((m) => (
                <div
                  key={m.req}
                  className={`rounded-2xl border px-3 py-2 flex items-center gap-2 text-xs ${
                    m.unlocked
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <span className="text-lg leading-none shrink-0" aria-hidden="true">
                    {m.unlocked ? m.emoji : '🔒'}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display font-extrabold truncate">
                      {m.title}
                    </div>
                    <div className="text-[11px] font-bold tabular-nums opacity-85">
                      {m.unlocked ? 'Модонд нэмэгдсэн' : `${verifiedTablesCount}/${m.req} шалгалт`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Zone: Star Ranking & Motivation Deck */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            {/* Class Progress Banner */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-amber-950 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-amber-600 shrink-0" />
                  Ангийн нийт одны зорилго
                </span>
                <span>
                  {classTotalStars}/{classStarGoal} ⭐ ({goalPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-white border border-amber-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 origin-left transition-transform duration-300"
                  style={{ transform: `scaleX(${goalPct / 100})` }}
                />
              </div>
              {currentStudentName && (
                <p className="text-xs font-bold text-amber-900 pt-0.5">
                  {topStudent && topStudent.id === currentStudentId
                    ? `Баяр хүргэе, ${currentStudentName}! Чи сүлд модны оройн од байна! 🌟`
                    : topStudent
                    ? `${currentStudentName}, чамд оройн од болоход ${starsNeededForTop} ⭐ дутуу байна!`
                    : `${currentStudentName}, анхны одоо цуглуулаад оройн од болоорой!`}
                </p>
              )}
            </div>

            {/* Personal Wish Note Editor */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (currentStudentStars < 1 || wishSaving) return;
                sound.playCorrect();
                setWishSaving(true);
                try {
                  await onSaveWishNote(wishInput.trim());
                  setWishSavedMsg(true);
                  window.setTimeout(() => setWishSavedMsg(false), 2400);
                } finally {
                  setWishSaving(false);
                }
              }}
              className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="wish-tree-note-input"
                  className="font-display text-xs sm:text-sm font-extrabold text-emerald-950"
                >
                  ✨ Хүслийн модонд хүслээ үлдээх
                </label>
                {wishSavedMsg && (
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700">
                    <Check className="w-3.5 h-3.5" />
                    Хадгалагдлаа!
                  </span>
                )}
              </div>

              {currentStudentStars >= 1 ? (
                <div className="flex gap-2">
                  <input
                    id="wish-tree-note-input"
                    type="text"
                    maxLength={80}
                    value={wishInput}
                    onChange={(e) => setWishInput(e.target.value)}
                    placeholder="Жишээ нь: Бүх хүрдийг онц цээжилж аварга болно!"
                    className="flex-1 min-h-[38px] px-3 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={wishSaving}
                    className="inline-flex items-center gap-1 px-3.5 min-h-[38px] rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 font-display font-extrabold text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{wishSaving ? '...' : 'Хадгалах'}</span>
                  </button>
                </div>
              ) : (
                <p className="text-xs text-emerald-900/80">
                  1 болон түүнээс дээш од цуглуулаад өөрийн хүслээ сүлд модонд бичээрэй! ⭐
                </p>
              )}
            </form>

            {/* Ranked List of Tree Stars */}
            <div className="flex-1 bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-extrabold text-slate-900">
                  Сүлд модны одод ({students.length})
                </h3>
                <span className="text-[11px] font-semibold text-slate-500">
                  Нэр дээр дарж харна уу
                </span>
              </div>

              {students.length === 0 ? (
                <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl p-3">
                  Одоогоор од цуглуулсан сурагч алга байна. Хүрдээ давтаад анхны одоо аваарай!
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1">
                  {students.map((s, idx) => {
                    const isTop = idx === 0;
                    const isSelected = selectedId === s.id;
                    const isMe = currentStudentId && s.id === currentStudentId;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if (isTop) sound.playCelebrate();
                          else sound.playPop();
                          setSelectedId(s.id);
                        }}
                        className={`w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                          isTop
                            ? 'bg-amber-50 border-amber-300 hover:bg-amber-100'
                            : isSelected
                            ? 'bg-sky-50 border-sky-300'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-black text-slate-500 w-5 text-center tabular-nums shrink-0">
                            {isTop ? '🌟' : `${idx + 1}.`}
                          </span>
                          <span aria-hidden="true" className="text-base shrink-0">
                            {getAvatarById(s.avatarId).emoji}
                          </span>
                          <div className="min-w-0">
                            <div className="font-display font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                              {s.name}
                              {isMe ? ' (Чи)' : ''}
                            </div>
                            {s.wishNote && (
                              <div className="text-[11px] text-slate-500 truncate">
                                ✨ “{s.wishNote}”
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-xs tabular-nums shrink-0">
                          <span className="text-slate-500 font-semibold hidden sm:inline">
                            {s.completedCount}/10 хүрд
                          </span>
                          <span className="font-black text-amber-700 inline-flex items-center gap-0.5">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            {s.totalStarsEarned}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
