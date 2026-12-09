import React, { useState, useEffect } from 'react';
import { X, Star, Sparkles, Crown, Award, Check, Send } from 'lucide-react';
import { getAvatarById } from '../data/tables';
import { sound } from '../utils/sound';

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
  onSaveWishNote: (note: string) => Promise<void> | void;
}

interface OrnamentSlot {
  x: number;
  y: number;
  fill: string;
  stroke: string;
}

const ORNAMENT_SLOTS: OrnamentSlot[] = [
  // Tier 2 (under top star)
  { x: 170, y: 158, fill: '#F43F5E', stroke: '#FFE4E6' },
  { x: 230, y: 164, fill: '#38BDF8', stroke: '#E0F2FE' },
  // Tier 3
  { x: 145, y: 215, fill: '#A855F7', stroke: '#F3E8FF' },
  { x: 200, y: 208, fill: '#FBBF24', stroke: '#FEF3C7' },
  { x: 255, y: 218, fill: '#FB7185', stroke: '#FFE4E6' },
  // Tier 4
  { x: 122, y: 274, fill: '#2DD4BF', stroke: '#CCFBF1' },
  { x: 172, y: 266, fill: '#F97316', stroke: '#FFEDD5' },
  { x: 226, y: 268, fill: '#60A5FA', stroke: '#DBEAFE' },
  { x: 278, y: 276, fill: '#F43F5E', stroke: '#FFE4E6' },
  // Tier 5 (widest bottom branches)
  { x: 102, y: 332, fill: '#FBBF24', stroke: '#FEF3C7' },
  { x: 152, y: 325, fill: '#34D399', stroke: '#D1FAE5' },
  { x: 200, y: 330, fill: '#EC4899', stroke: '#FCE7F3' },
  { x: 248, y: 325, fill: '#38BDF8', stroke: '#E0F2FE' },
  { x: 298, y: 334, fill: '#A855F7', stroke: '#F3E8FF' },
];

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
  onSaveWishNote,
}) => {
  const topStudent = students[0] || null;
  const ornamentStudents = students.slice(1, 1 + ORNAMENT_SLOTS.length);
  const [selectedId, setSelectedId] = useState<string | null>(
    topStudent?.id || null
  );
  const [wishInput, setWishInput] = useState<string>(currentWishNote || '');
  const [wishSaving, setWishSaving] = useState<boolean>(false);
  const [wishSavedMsg, setWishSavedMsg] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedId(students[0]?.id || null);
      setWishInput(currentWishNote || '');
      setWishSavedMsg(false);
    }
  }, [isOpen, students, currentWishNote]);

  if (!isOpen) return null;

  const selectedStudent =
    students.find((s) => s.id === selectedId) || topStudent;
  const selectedRank = selectedStudent
    ? students.findIndex((s) => s.id === selectedStudent.id) + 1
    : 0;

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wish-tree-title"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 animate-pop">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
          <div>
            <h2
              id="wish-tree-title"
              className="font-display text-2xl sm:text-3xl font-black text-slate-900 leading-tight flex items-center gap-2"
            >
              <span aria-hidden="true">🎄</span>
              <span>2а ангийн Хүслийн сүлд мод</span>
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Хүрдээрээ хамгийн олон од цуглуулсан сурагч сүлд модны оройн од болж гэрэлтэнэ!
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

        {/* Two-Zone Layout: Interactive Festive Tree Stage + Collectors Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Zone: Interactive Christmas Tree Stage */}
          <div className="lg:col-span-7 rounded-3xl bg-gradient-to-b from-[#0F2447] via-[#132F5B] to-[#1A3F6E] border border-slate-800 p-4 sm:p-5 text-white flex flex-col justify-between relative overflow-hidden">
            {/* Subtle Snowflakes */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-25"
            >
              <svg viewBox="0 0 400 420" className="w-full h-full">
                <circle cx="42" cy="48" r="2" fill="#FFFFFF" />
                <circle cx="95" cy="28" r="1.5" fill="#FDE68A" />
                <circle cx="315" cy="42" r="2" fill="#FFFFFF" />
                <circle cx="358" cy="86" r="1.8" fill="#FDE68A" />
                <circle cx="64" cy="145" r="1.5" fill="#FFFFFF" />
                <circle cx="344" cy="190" r="2" fill="#FFFFFF" />
                <circle cx="48" cy="265" r="2" fill="#BAE6FD" />
                <circle cx="356" cy="295" r="1.5" fill="#FFFFFF" />
              </svg>
            </div>

            {/* Top Star Crown Nameplate */}
            <div className="relative z-10 text-center space-y-1 mb-1">
              <div className="text-[11px] font-bold tracking-wide text-amber-200">
                СҮЛД МОДНЫ ОРОЙН ОД
              </div>
              {topStudent ? (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      sound.playCelebrate();
                      setSelectedId(topStudent.id);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-400/20 border border-amber-300/60 hover:bg-amber-400/30 transition-colors cursor-pointer"
                  >
                    <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                    <span aria-hidden="true" className="text-lg leading-none">
                      {getAvatarById(topStudent.avatarId).emoji}
                    </span>
                    <span className="font-display font-black text-base sm:text-lg text-amber-100">
                      {topStudent.name}
                    </span>
                    <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                      {topStudent.totalStarsEarned} ⭐
                    </span>
                  </button>
                  {topStudent.wishNote && (
                    <div className="text-xs font-semibold text-amber-100/95 truncate max-w-sm mx-auto">
                      ✨ “{topStudent.wishNote}”
                    </div>
                  )}
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white/10 border border-white/20 text-xs font-bold text-sky-100">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Хамгийн олон одтой сурагч энд гэрэлтэнэ!</span>
                </div>
              )}
            </div>

            {/* Interactive SVG Christmas Tree */}
            <div className="relative z-10 w-full max-w-[380px] mx-auto my-1">
              <svg
                viewBox="0 0 400 415"
                className="w-full h-auto select-none"
                role="img"
                aria-label={
                  topStudent
                    ? `Хүслийн сүлд мод. Оройн од: ${topStudent.name}`
                    : 'Хүслийн сүлд мод'
                }
              >
                <defs>
                  <radialGradient id="topStarGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#FDE047" stopOpacity="0.65" />
                    <stop offset="100%" stopColor="#FDE047" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="treeTierGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22C55E" />
                    <stop offset="100%" stopColor="#14532D" />
                  </linearGradient>
                </defs>

                {/* Snowy ground hill */}
                <ellipse
                  cx="200"
                  cy="392"
                  rx="158"
                  ry="18"
                  fill="#E0F2FE"
                  opacity="0.9"
                />

                {/* Tree Trunk */}
                <rect
                  x="182"
                  y="346"
                  width="36"
                  height="44"
                  rx="6"
                  fill="#78350F"
                />

                {/* Evergreen Tree Tiers (bottom to top) */}
                <polygon
                  points="200,226 52,356 348,356"
                  fill="#14532D"
                  stroke="#166534"
                  strokeWidth="2"
                />
                <polygon
                  points="200,170 76,294 324,294"
                  fill="#166534"
                  stroke="#15803D"
                  strokeWidth="2"
                />
                <polygon
                  points="200,122 104,232 296,232"
                  fill="#15803D"
                  stroke="#22C55E"
                  strokeWidth="2"
                />
                <polygon
                  points="200,82 134,174 266,174"
                  fill="url(#treeTierGrad)"
                  stroke="#4ADE80"
                  strokeWidth="1.5"
                />

                {/* Garland Ribbons */}
                <path
                  d="M 142 162 Q 200 184 258 162"
                  fill="none"
                  stroke="#FDE68A"
                  strokeWidth="2.5"
                  strokeDasharray="4 6"
                  opacity="0.85"
                />
                <path
                  d="M 114 222 Q 200 248 286 222"
                  fill="none"
                  stroke="#FDE68A"
                  strokeWidth="2.5"
                  strokeDasharray="4 6"
                  opacity="0.85"
                />
                <path
                  d="M 88 284 Q 200 314 312 284"
                  fill="none"
                  stroke="#FDE68A"
                  strokeWidth="2.5"
                  strokeDasharray="4 6"
                  opacity="0.85"
                />
                <path
                  d="M 68 344 Q 200 374 332 344"
                  fill="none"
                  stroke="#FDE68A"
                  strokeWidth="2.5"
                  strokeDasharray="4 6"
                  opacity="0.85"
                />

                {/* Topper Star Aura */}
                <circle cx="200" cy="54" r="42" fill="url(#topStarGlow)" />

                {/* Interactive Topper Star (#1 Student) */}
                <g
                  onClick={() => {
                    if (topStudent) {
                      sound.playCelebrate();
                      setSelectedId(topStudent.id);
                    }
                  }}
                  className={topStudent ? 'cursor-pointer' : ''}
                >
                  <polygon
                    points="200,14 211,38 238,41 218,59 223,85 200,72 177,85 182,59 162,41 189,38"
                    fill="#FBBF24"
                    stroke="#FEF3C7"
                    strokeWidth="2.5"
                  />
                  <text
                    x="200"
                    y="58"
                    textAnchor="middle"
                    fontSize="22"
                    aria-hidden="true"
                  >
                    {topStudent ? getAvatarById(topStudent.avatarId).emoji : '⭐'}
                  </text>
                </g>

                {/* Ornaments for #2..#15 Students */}
                {ORNAMENT_SLOTS.map((slot, idx) => {
                  const occupant = ornamentStudents[idx];
                  const isPicked = occupant && selectedId === occupant.id;
                  if (!occupant) {
                    return (
                      <circle
                        key={`empty-${idx}`}
                        cx={slot.x}
                        cy={slot.y}
                        r={9}
                        fill={slot.fill}
                        opacity={0.35}
                        stroke={slot.stroke}
                        strokeWidth={1.5}
                      />
                    );
                  }
                  return (
                    <g
                      key={occupant.id}
                      onClick={() => {
                        sound.playPop();
                        setSelectedId(occupant.id);
                      }}
                      className="cursor-pointer"
                    >
                      {isPicked && (
                        <circle
                          cx={slot.x}
                          cy={slot.y}
                          r={18}
                          fill="#FDE047"
                          opacity={0.45}
                        />
                      )}
                      <circle
                        cx={slot.x}
                        cy={slot.y}
                        r={isPicked ? 14 : 12}
                        fill={slot.fill}
                        stroke={isPicked ? '#FEF08A' : slot.stroke}
                        strokeWidth={isPicked ? 2.5 : 1.8}
                      />
                      <text
                        x={slot.x}
                        y={slot.y + 4.5}
                        textAnchor="middle"
                        fontSize="12"
                      >
                        {getAvatarById(occupant.avatarId).emoji}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Selected Ornament / Topper Detail Card */}
            <div className="relative z-10 bg-white/10 border border-white/20 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm space-y-1.5">
              {selectedStudent ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xl" aria-hidden="true">
                        {getAvatarById(selectedStudent.avatarId).emoji}
                      </span>
                      <div>
                        <div className="font-display font-black text-white">
                          {selectedRank === 1
                            ? `🌟 Оройн од · ${selectedStudent.name}`
                            : `#${selectedRank} · ${selectedStudent.name}`}
                        </div>
                        <div className="text-xs text-sky-100/90 tabular-nums">
                          {selectedStudent.totalStarsEarned} ⭐ ·{' '}
                          {selectedStudent.completedCount}/10 хүрд цээжилсэн
                        </div>
                      </div>
                    </div>

                    {selectedStudent.id === currentStudentId && (
                      <span className="text-xs font-extrabold text-amber-300">
                        Чиний байр!
                      </span>
                    )}
                  </div>
                  {selectedStudent.wishNote && (
                    <div className="text-xs bg-white/10 rounded-xl px-2.5 py-1.5 text-amber-100 font-semibold">
                      ✨ Хүсэл: “{selectedStudent.wishNote}”
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center text-sky-100 text-xs">
                  Дасгал, сорил болон хурдны тэмцээнээс од цуглуулаад сүлд модоо чимэглээрэй!
                </div>
              )}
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
