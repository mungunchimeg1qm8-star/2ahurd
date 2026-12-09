import React from 'react';
import { GraduationCap, Pencil, Eye, CheckCircle2, Trophy } from 'lucide-react';
import { ADVENTURE_STATIONS, TABLE_THEMES } from '../data/tables';
import { sound } from '../utils/sound';

interface AdventureMapProps {
  completedTables: number[];
  verifiedTables: number[];
  onOpenTable: (tableNum: number) => void;
  onPracticeTable: (tableNum: number) => void;
  onStartExam: (tableNum: number) => void;
}

export const AdventureMap: React.FC<AdventureMapProps> = ({
  completedTables,
  verifiedTables,
  onOpenTable,
  onPracticeTable,
  onStartExam,
}) => {
  const verifiedCount = verifiedTables.length;
  const pct = Math.round((verifiedCount / 10) * 100);

  const milestones = [
    {
      count: 3,
      label: '❄️ 3D Сүлд модны цасан гэрэл',
      unlocked: verifiedCount >= 3,
    },
    {
      count: 6,
      label: '🎀 3D Сүлд модны алтан хонх',
      unlocked: verifiedCount >= 6,
    },
    {
      count: 10,
      label: '👑 3D Хаан титэм & Өргөмжлөл',
      unlocked: verifiedCount >= 10,
    },
  ];

  return (
    <section className="space-y-6 animate-pop">
      {/* Adventure Progress & Milestone Rewards Banner */}
      <div className="bg-gradient-to-r from-sky-50 via-indigo-50 to-amber-50 rounded-3xl border-2 border-sky-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
              🗺️ 10 Өртөөт Хүрдний Аялал
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Өртөө бүрийн <strong>10/10 Шалгалтыг</strong> давж, 3D сүлд модны тусгай чимэглэлүүдийг нээгээрэй!
            </p>
          </div>

          <div className="bg-white border border-sky-200 rounded-2xl px-4 py-2.5 text-center shrink-0">
            <div className="text-[11px] font-bold text-slate-500">
              Шалгалтаар баталгаажсан
            </div>
            <div className="font-display text-2xl font-black text-indigo-700 tabular-nums">
              {verifiedCount}/10 өртөө ({pct}%)
            </div>
          </div>
        </div>

        {/* Smooth Progress Bar */}
        <div className="w-full h-3 bg-white border border-sky-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-sky-500 via-indigo-500 to-amber-400 origin-left transition-transform duration-300"
            style={{ transform: `scaleX(${verifiedCount / 10})` }}
          />
        </div>

        {/* 3 Unlockable Milestone Rewards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {milestones.map((ms) => (
            <div
              key={ms.count}
              className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm ${
                ms.unlocked
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-white/80 border-slate-200 text-slate-600'
              }`}
            >
              <span className="font-display font-extrabold">{ms.label}</span>
              <span className="font-black text-xs shrink-0 tabular-nums">
                {ms.unlocked ? '✅ Нээгдсэн' : `${verifiedCount}/${ms.count}`}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 10 Winding Station Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {ADVENTURE_STATIONS.map((st, idx) => {
          const theme = TABLE_THEMES[st.table];
          const isVerified = verifiedTables.includes(st.table);
          const isPracticed = completedTables.includes(st.table);
          const isNextTarget =
            !isVerified &&
            (idx === 0 ||
              verifiedTables.includes(ADVENTURE_STATIONS[idx - 1].table) ||
              isPracticed);

          return (
            <article
              key={st.table}
              className={`rounded-3xl border-2 p-4 flex flex-col justify-between gap-3 transition-all ${
                isVerified
                  ? 'bg-emerald-50/90 border-emerald-300 shadow-sm'
                  : isNextTarget
                  ? 'bg-white border-sky-400 ring-2 ring-sky-200 shadow-sm'
                  : `${theme.cardBg} ${theme.cardBorder}`
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-display font-extrabold text-slate-600 tabular-nums">
                    Өртөө {st.table}
                  </span>
                  {isVerified ? (
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      Тэнцсэн
                    </span>
                  ) : isPracticed ? (
                    <span className="text-xs font-bold text-amber-700">
                      ⭐ Дасгал хийсэн
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-slate-500">
                      Бэлэн
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-3xl leading-none" aria-hidden="true">
                    {theme.emoji}
                  </span>
                  <div>
                    <div className="font-display font-black text-base text-slate-900 leading-tight">
                      {st.table}-ийн хүрд
                    </div>
                    <div className="text-xs font-semibold text-slate-600">
                      {st.name}
                    </div>
                  </div>
                </div>

                {st.milestoneReward && (
                  <div className="text-[11px] font-bold text-indigo-800 bg-white/80 border border-indigo-200 rounded-xl px-2.5 py-1.5 flex items-center gap-1">
                    <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>{st.milestoneReward}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    sound.playPop();
                    onStartExam(st.table);
                  }}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer border-b-[3px] active:translate-y-0.5 ${
                    isVerified
                      ? 'bg-emerald-500 border-emerald-700 text-white hover:bg-emerald-600'
                      : 'bg-indigo-500 border-indigo-700 text-white hover:bg-indigo-600'
                  }`}
                >
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span>{isVerified ? 'Дахин шалгалт (10/10)' : '10/10 Шалгалт өгөх'}</span>
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      onOpenTable(st.table);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-display font-bold text-xs cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Харах</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      onPracticeTable(st.table);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-display font-bold text-xs cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Дасгал</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
