import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  CheckCircle2,
  Sparkles,
  ChevronUp,
  ChevronDown,
  LayoutGrid,
  Grid3X3,
  ArrowLeft,
  ArrowRight,
  Pencil,
  Compass,
  Map,
  GraduationCap,
  Volume2,
  Square,
} from 'lucide-react';
import { ALL_TABLES, TABLE_THEMES } from '../data/tables';
import { sound } from '../utils/sound';
import {
  buildMongolianChantPhrase,
  speakMongolianText,
  stopSpeaking,
} from '../utils/speech';
import { AdventureMap } from './AdventureMap';

interface LearnModeProps {
  completedTables: number[];
  verifiedTables: number[];
  muted: boolean;
  onToggleCompleteTable: (tableNum: number) => void;
  onPracticeTable: (tableNum: number) => void;
  onStartTableExam: (tableNum: number) => void;
}

type LearnSubView = 'hub' | 'single' | 'all1to10' | 'matrix' | 'adventure';

export const LearnMode: React.FC<LearnModeProps> = ({
  completedTables,
  verifiedTables,
  muted,
  onToggleCompleteTable,
  onPracticeTable,
  onStartTableExam,
}) => {
  const [subView, setSubView] = useState<LearnSubView>('hub');
  const [selectedTable, setSelectedTable] = useState<number>(2);
  const [selectedMultiplier, setSelectedMultiplier] = useState<number>(2);
  const [hideAnswers, setHideAnswers] = useState<boolean>(false);
  const [peekedCells, setPeekedCells] = useState<Record<string, boolean>>({});
  const [isChanting, setIsChanting] = useState<boolean>(false);
  const chantTimerRef = React.useRef<number | null>(null);

  const stopChant = React.useCallback(() => {
    if (chantTimerRef.current) {
      window.clearTimeout(chantTimerRef.current);
      chantTimerRef.current = null;
    }
    stopSpeaking();
    setIsChanting(false);
  }, []);

  React.useEffect(() => {
    return () => {
      if (chantTimerRef.current) {
        window.clearTimeout(chantTimerRef.current);
      }
      stopSpeaking();
    };
  }, []);

  const theme = TABLE_THEMES[selectedTable];
  const isCompleted = completedTables.includes(selectedTable);
  const isVerified = verifiedTables.includes(selectedTable);
  const product = selectedTable * selectedMultiplier;
  const activeKey = `${selectedTable}x${selectedMultiplier}`;
  const isCurrentVisible = !hideAnswers || Boolean(peekedCells[activeKey]);
  const chantPhrase = buildMongolianChantPhrase(selectedTable, selectedMultiplier);

  const runChantStep = (tableNum: number, stepMult: number) => {
    setSelectedTable(tableNum);
    setSelectedMultiplier(stepMult);
    sound.playChantNote(stepMult - 1);
    const phrase = buildMongolianChantPhrase(tableNum, stepMult);
    speakMongolianText(phrase, muted);
    if (stepMult < 10) {
      chantTimerRef.current = window.setTimeout(() => {
        runChantStep(tableNum, stepMult + 1);
      }, 1350);
    } else {
      chantTimerRef.current = window.setTimeout(() => {
        setIsChanting(false);
      }, 1200);
    }
  };

  const handleToggleChant = () => {
    if (isChanting) {
      stopChant();
      return;
    }
    setIsChanting(true);
    runChantStep(selectedTable, 1);
  };

  const handleEnterTable = (num: number) => {
    stopChant();
    sound.playPop();
    setSelectedTable(num);
    setSelectedMultiplier(2);
    setPeekedCells({});
    setSubView('single');
  };

  const handleSelectSubView = (nextView: LearnSubView) => {
    stopChant();
    sound.playPop();
    setSubView(nextView);
  };

  const handleCellSelect = (tableNum: number, multiplier: number) => {
    stopChant();
    sound.playChantNote(multiplier - 1);
    setSelectedTable(tableNum);
    setSelectedMultiplier(multiplier);
    const phrase = buildMongolianChantPhrase(tableNum, multiplier);
    speakMongolianText(phrase, muted);
    const key = `${tableNum}x${multiplier}`;
    if (hideAnswers) {
      setPeekedCells((prev) => ({
        ...prev,
        [key]: !prev[key],
      }));
    }
  };

  const handleToggleHideAnswers = () => {
    stopChant();
    sound.playPop();
    setHideAnswers((prev) => !prev);
    setPeekedCells({});
  };

  const handleStepMultiplier = (delta: number) => {
    stopChant();
    sound.playPop();
    setSelectedMultiplier((prev) => {
      const next = prev + delta;
      if (next < 1) return 10;
      if (next > 10) return 1;
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar: View Switcher & Answer Hide Toggle */}
      <section className="bg-white rounded-3xl border-2 border-sky-100 p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectSubView('hub')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                subView === 'hub' || subView === 'single'
                  ? 'bg-sky-500 border-sky-700 text-white shadow-sm'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>1–10 хүрд сонгох</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSubView('all1to10')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                subView === 'all1to10'
                  ? 'bg-emerald-500 border-emerald-700 text-white shadow-sm'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>Бүх хүрд зэрэг харах</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSubView('matrix')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                subView === 'matrix'
                  ? 'bg-amber-400 border-amber-600 text-slate-900 shadow-sm'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Grid3X3 className="w-4 h-4 shrink-0" />
              <span>Хүрдний хүснэгт</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectSubView('adventure')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-display font-extrabold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                subView === 'adventure'
                  ? 'bg-indigo-500 border-indigo-700 text-white shadow-sm'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100'
              }`}
            >
              <Map className="w-4 h-4 shrink-0" />
              <span>10 өртөөт аялал</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
            <span className="text-sm font-semibold text-slate-600 tabular-nums">
              Цээжилсэн:{' '}
              <strong className="text-emerald-600 font-extrabold">
                {completedTables.length}/10 ⭐
              </strong>
              {verifiedTables.length > 0 && (
                <span className="ml-2 text-indigo-700 font-extrabold">
                  · 🎓 {verifiedTables.length}/10
                </span>
              )}
            </span>

            {subView !== 'hub' && subView !== 'adventure' && (
              <button
                type="button"
                onClick={handleToggleHideAnswers}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-display font-bold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 border-b-4 active:translate-y-0.5 ${
                  hideAnswers
                    ? 'bg-amber-400 border-amber-600 text-slate-900 hover:bg-amber-300'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {hideAnswers ? (
                  <>
                    <Eye className="w-4 h-4 shrink-0" />
                    <span>Хариуг харуулах</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-4 h-4 shrink-0" />
                    <span>Хариуг нуух</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* VIEW 0: COLORFUL 1-10 DOORWAY HUB */}
      {subView === 'hub' && (
        <section className="space-y-5 animate-pop">
          <div className="text-center">
            <h2 className="font-display text-2xl sm:text-3xl font-black text-slate-900">
              Аль хүрдийн өрөөнд орох вэ? 🚪✨
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-1">
              1-ээс 10 хүртэлх аль ч карт дээр дараад хөгжилтэй зурагтай хүрдийг судлаарай!
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5 sm:gap-4">
            {ALL_TABLES.map((num) => {
              const t = TABLE_THEMES[num];
              const isDone = completedTables.includes(num);

              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleEnterTable(num)}
                  className={`group relative rounded-3xl border-2 border-b-[6px] ${t.cardBg} ${t.cardBorder} p-4 sm:p-5 text-center transition-all duration-150 hover:-translate-y-1 hover:shadow-lg active:translate-y-0.5 cursor-pointer flex flex-col items-center justify-between min-h-[176px]`}
                >
                  {/* Completion Star & Exam Verified */}
                  <div className="w-full flex items-center justify-between">
                    <span className="text-xs font-display font-bold text-slate-500">
                      {t.themeTitle}
                    </span>
                    {verifiedTables.includes(num) ? (
                      <span
                        className="text-base leading-none"
                        title="10/10 Шалгалт тэнцсэн"
                      >
                        🎓
                      </span>
                    ) : isDone ? (
                      <span
                        className="text-base leading-none"
                        title="Цээжилсэн"
                      >
                        ⭐
                      </span>
                    ) : (
                      <span className="w-4 h-4" />
                    )}
                  </div>

                  {/* Giant Emoji & Number */}
                  <div className="my-2 flex flex-col items-center">
                    <span
                      className="text-4xl sm:text-5xl mb-1.5 group-hover:scale-110 transition-transform duration-150 select-none"
                      aria-hidden="true"
                    >
                      {t.emoji}
                    </span>
                    <div className="font-display text-4xl font-black text-slate-900 tabular-nums leading-none">
                      {num}
                    </div>
                  </div>

                  {/* Enter CTA Label */}
                  <div
                    className={`w-full py-1.5 px-3 rounded-xl font-display font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1 transition-colors ${
                      verifiedTables.includes(num)
                        ? 'bg-indigo-600 text-white'
                        : isDone
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white/90 text-slate-800 group-hover:bg-white'
                    }`}
                  >
                    <span>
                      {verifiedTables.includes(num)
                        ? 'Шалгалт тэнцсэн!'
                        : isDone
                        ? 'Цээжилсэн!'
                        : `${num}-ийн хүрд`}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* VIEW 0.5: 10-STATION ADVENTURE MAP */}
      {subView === 'adventure' && (
        <AdventureMap
          completedTables={completedTables}
          verifiedTables={verifiedTables}
          onOpenTable={(num) => handleEnterTable(num)}
          onPracticeTable={(num) => onPracticeTable(num)}
          onStartExam={(num) => onStartTableExam(num)}
        />
      )}

      {/* VIEW 1: INSIDE A SELECTED TABLE ROOM (1-10) */}
      {subView === 'single' && (
        <div className="space-y-5 animate-pop">
          {/* Quick Back + Switch 1-10 Strip */}
          <div className="bg-white rounded-3xl border-2 border-sky-100 p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleSelectSubView('hub')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-display font-bold text-sm cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Бүх 1–10 хүрд рүү</span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              {ALL_TABLES.map((num) => {
                const t = TABLE_THEMES[num];
                const isActive = selectedTable === num;
                const isDone = completedTables.includes(num);
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleEnterTable(num)}
                    className={`min-w-[40px] h-10 px-2 rounded-xl font-display font-black text-sm tabular-nums transition-all cursor-pointer flex items-center justify-center gap-0.5 border-b-2 ${
                      isActive
                        ? `${t.activeBg} ${t.activeText} border-transparent scale-105 shadow-sm`
                        : `${t.surfaceBg} ${t.surfaceBorder} text-slate-800 hover:scale-105`
                    }`}
                    aria-label={`${num}-ийн хүрд`}
                  >
                    <span>{num}</span>
                    {isDone && <span className="text-[10px]">⭐</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left Zone: Full Multiplication Table (Colorful Chart Style) */}
            <section className="lg:col-span-7 bg-white rounded-3xl border-2 border-slate-200/90 overflow-hidden shadow-sm flex flex-col">
              <div
                className={`${theme.headerGradient} px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className="w-13 h-13 rounded-2xl bg-white/95 flex items-center justify-center text-3xl shrink-0 shadow-xs"
                    aria-hidden="true"
                  >
                    {theme.emoji}
                  </span>
                  <div>
                    <h3 className="font-display text-2xl sm:text-3xl font-black leading-tight">
                      {selectedTable}-ийн хүрд
                    </h3>
                    <p className="text-xs sm:text-sm opacity-90 font-semibold">
                      {theme.themeTitle} · Мөр дээр дараад зургаар хараарай
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleChant}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 border-b-[3px] active:translate-y-0.5 ${
                      isChanting
                        ? 'bg-rose-500 border-rose-700 text-white hover:bg-rose-600'
                        : 'bg-white/95 border-slate-200 text-slate-800 hover:bg-white'
                    }`}
                  >
                    {isChanting ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Уншлага зогсоох</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 text-sky-600 shrink-0" />
                        <span>Хэмнэлээр сонсох</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopChant();
                      sound.playPop();
                      onStartTableExam(selectedTable);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 border-b-[3px] active:translate-y-0.5 ${
                      isVerified
                        ? 'bg-indigo-700 border-indigo-900 text-white hover:bg-indigo-600'
                        : 'bg-indigo-500 border-indigo-700 text-white hover:bg-indigo-600'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4 shrink-0" />
                    <span>{isVerified ? '10/10 Тэнцсэн 🎓' : '10/10 Шалгалт'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      onToggleCompleteTable(selectedTable);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 border-b-[3px] active:translate-y-0.5 ${
                      isCompleted
                        ? 'bg-emerald-600 border-emerald-800 text-white hover:bg-emerald-500'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{isCompleted ? 'Цээжилсэн ⭐' : 'Цээжилсэн'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopChant();
                      sound.playPop();
                      onPracticeTable(selectedTable);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-300 border-b-[3px] border-amber-500 text-slate-900 hover:bg-amber-200 font-display font-extrabold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
                  >
                    <Pencil className="w-4 h-4 shrink-0" />
                    <span>Дасгал хийх</span>
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
                {ALL_TABLES.map((multiplier) => {
                  const isRowActive = selectedMultiplier === multiplier;
                  const rowAnswer = selectedTable * multiplier;
                  const key = `${selectedTable}x${multiplier}`;
                  const isRowShown = !hideAnswers || Boolean(peekedCells[key]);

                  return (
                    <button
                      key={multiplier}
                      type="button"
                      onClick={() => handleCellSelect(selectedTable, multiplier)}
                      className={`group flex items-center justify-between px-4 py-2.5 min-h-[56px] rounded-2xl border-2 text-left transition-all duration-150 cursor-pointer ${
                        isRowActive
                          ? `${theme.surfaceBg} ${theme.surfaceBorder} shadow-sm scale-[1.01]`
                          : multiplier % 2 === 1
                          ? `${theme.rowAltBg} border-transparent hover:border-slate-200`
                          : 'bg-white border-slate-100 hover:bg-slate-50 hover:border-slate-200'
                      }`}
                    >
                      <span className="font-display text-xl sm:text-2xl font-extrabold text-slate-800 tabular-nums">
                        {selectedTable} × {multiplier} =
                      </span>

                      <span
                        className={`font-display text-xl sm:text-2xl font-black tabular-nums px-3 py-1 rounded-xl min-w-[54px] text-center transition-colors ${
                          isRowShown
                            ? isRowActive
                              ? `${theme.activeBg} ${theme.activeText}`
                              : `bg-white ${theme.textAccent} border border-slate-200`
                            : 'bg-amber-100 text-amber-800 border border-amber-300'
                        }`}
                      >
                        {isRowShown ? rowAnswer : '?'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Right Zone: Visual Grouping Helper */}
            <section
              className={`lg:col-span-5 rounded-3xl border-2 ${theme.cardBorder} ${theme.cardBg} p-5 sm:p-6 flex flex-col justify-between shadow-sm`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Sparkles className={`w-5 h-5 ${theme.textAccent}`} />
                    <h3 className="font-display text-xl font-extrabold text-slate-900">
                      Зургаар ойлгоцгооё
                    </h3>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStepMultiplier(-1)}
                      className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
                      aria-label="Өмнөх мөр"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepMultiplier(1)}
                      className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
                      aria-label="Дараагийн мөр"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 p-4 mb-4 text-center shadow-xs space-y-1.5">
                  <div className="font-display text-3xl sm:text-4xl font-black text-slate-900 tabular-nums">
                    {selectedTable} × {selectedMultiplier} ={' '}
                    <span className={isCurrentVisible ? theme.textAccent : 'text-amber-600'}>
                      {isCurrentVisible ? product : '?'}
                    </span>
                  </div>
                  {isCurrentVisible && (
                    <div className="font-display text-sm sm:text-base font-extrabold text-indigo-700">
                      🎵 “{chantPhrase}”
                    </div>
                  )}
                  <p className="text-xs sm:text-sm font-medium text-slate-600">
                    {selectedTable} бүлэг тус бүрд {selectedMultiplier} {theme.itemLabel} байна
                  </p>
                </div>

                <div className="bg-white/95 rounded-2xl border border-slate-200/70 p-4">
                  <div className="flex flex-wrap gap-2.5 justify-center">
                    {Array.from({ length: selectedTable }).map((_, groupIdx) => (
                      <div
                        key={groupIdx}
                        className={`rounded-2xl border ${theme.surfaceBorder} ${theme.surfaceBg} px-2.5 py-2 flex flex-wrap items-center justify-center gap-1 max-w-[140px]`}
                      >
                        {Array.from({ length: selectedMultiplier }).map((__, itemIdx) => (
                          <span
                            key={itemIdx}
                            className={`${
                              selectedMultiplier > 7 ? 'text-base' : 'text-xl sm:text-2xl'
                            } leading-none select-none`}
                            aria-hidden="true"
                          >
                            {theme.emoji}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 bg-white rounded-2xl border border-slate-200/80 p-4 text-center">
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  Нэмэх үйлдлээр бичвэл:
                </div>
                <div className="font-display text-base sm:text-lg font-bold text-slate-800 tabular-nums break-words">
                  {Array.from({ length: selectedTable })
                    .map(() => selectedMultiplier)
                    .join(' + ')}{' '}
                  = {isCurrentVisible ? product : '?'}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* VIEW 2: ALL 1-10 TABLES SIDE BY SIDE */}
      {subView === 'all1to10' && (
        <div className="space-y-6 animate-pop">
          <section
            className={`rounded-3xl border-2 ${theme.surfaceBorder} ${theme.surfaceBg} p-4 sm:p-5 shadow-sm`}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <span
                  className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-2xl shrink-0"
                  aria-hidden="true"
                >
                  {theme.emoji}
                </span>
                <div>
                  <div className="font-display text-2xl sm:text-3xl font-black text-slate-900 tabular-nums">
                    {selectedTable} × {selectedMultiplier} ={' '}
                    <span className={isCurrentVisible ? theme.textAccent : 'text-amber-600'}>
                      {isCurrentVisible ? product : '?'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 font-medium">
                    {selectedTable} бүлэг тус бүрд {selectedMultiplier} {theme.itemLabel} ·{' '}
                    <span className="tabular-nums">
                      {Array.from({ length: selectedTable })
                        .map(() => selectedMultiplier)
                        .join(' + ')}{' '}
                      = {isCurrentVisible ? product : '?'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 justify-start md:justify-end">
                {Array.from({ length: selectedTable }).map((_, gIdx) => (
                  <div
                    key={gIdx}
                    className="bg-white/95 border border-slate-200/80 rounded-xl px-2 py-1 flex flex-wrap gap-0.5 items-center max-w-[110px]"
                  >
                    {Array.from({ length: selectedMultiplier }).map((__, iIdx) => (
                      <span key={iIdx} className="text-sm leading-none" aria-hidden="true">
                        {theme.emoji}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
            {ALL_TABLES.map((tableNum) => {
              const t = TABLE_THEMES[tableNum];
              const isTableDone = completedTables.includes(tableNum);
              const isFocusedTable = selectedTable === tableNum;

              return (
                <article
                  key={tableNum}
                  className={`bg-white rounded-3xl border-2 overflow-hidden transition-shadow flex flex-col ${
                    isFocusedTable
                      ? `${t.surfaceBorder} shadow-md`
                      : `${t.surfaceBorder} shadow-sm`
                  }`}
                >
                  <div
                    className={`${t.headerGradient} px-3.5 py-2.5 flex items-center justify-between gap-2`}
                  >
                    <button
                      type="button"
                      onClick={() => handleEnterTable(tableNum)}
                      className="flex items-center gap-2 text-left group cursor-pointer min-w-0"
                      title={`${tableNum}-ийн хүрдийн өрөөнд орох`}
                    >
                      <span
                        className="w-7 h-7 rounded-lg bg-white/95 flex items-center justify-center text-sm shrink-0"
                        aria-hidden="true"
                      >
                        {t.emoji}
                      </span>
                      <span className="font-display text-base font-black truncate group-hover:underline">
                        {tableNum}-ийн хүрд
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        onToggleCompleteTable(tableNum);
                      }}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        isTableDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/85 text-slate-500 hover:bg-white hover:text-emerald-600'
                      }`}
                      title={isTableDone ? 'Цээжилсэн ⭐' : 'Цээжилсэн гэж тэмдэглэх'}
                      aria-label={`${tableNum}-ийн хүрдийг цээжилсэн гэж тэмдэглэх`}
                      aria-pressed={isTableDone}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-2.5 space-y-0.5 flex-1">
                    {ALL_TABLES.map((mult) => {
                      const key = `${tableNum}x${mult}`;
                      const isRowSelected =
                        selectedTable === tableNum && selectedMultiplier === mult;
                      const isShown = !hideAnswers || Boolean(peekedCells[key]);
                      const ans = tableNum * mult;

                      return (
                        <button
                          key={mult}
                          type="button"
                          onClick={() => handleCellSelect(tableNum, mult)}
                          className={`w-full flex items-center justify-between px-2.5 py-1 rounded-xl text-[15px] font-display font-bold tabular-nums transition-colors cursor-pointer ${
                            isRowSelected
                              ? `${t.activeBg} ${t.activeText}`
                              : mult % 2 === 1
                              ? `${t.rowAltBg} text-slate-800 hover:brightness-95`
                              : 'bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <span>
                            {tableNum} × {mult} =
                          </span>
                          <span
                            className={`min-w-[28px] text-right font-black ${
                              !isShown && !isRowSelected
                                ? 'text-amber-600'
                                : !isRowSelected
                                ? t.textAccent
                                : ''
                            }`}
                          >
                            {isShown ? ans : '?'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 3: INTERACTIVE PYTHAGOREAN MATRIX (1-10 x 1-10) */}
      {subView === 'matrix' && (
        <section className="bg-white rounded-3xl border-2 border-slate-200/80 p-5 sm:p-6 shadow-sm animate-pop">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-black text-slate-900">
                1–10 хүрдийн нэгдсэн хүснэгт
              </h2>
              <p className="text-sm text-slate-600">
                Дурын нүдэн дээр дарахад үржвэр ба тайлбарыг харуулна
              </p>
            </div>

            <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl px-4 py-2.5 font-display text-xl font-black text-slate-900 tabular-nums">
              {theme.emoji} {selectedTable} × {selectedMultiplier} ={' '}
              <span className="text-sky-600">
                {isCurrentVisible ? product : '?'}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto pb-2">
            <table className="w-full min-w-[660px] border-separate border-spacing-1.5">
              <thead>
                <tr>
                  <th className="w-12 h-11 rounded-xl bg-amber-300 text-slate-900 font-display font-black text-xl">
                    ×
                  </th>
                  {ALL_TABLES.map((col) => {
                    const colTheme = TABLE_THEMES[col];
                    return (
                      <th
                        key={col}
                        className={`h-11 rounded-xl font-display font-black text-base tabular-nums transition-colors ${
                          selectedMultiplier === col
                            ? `${colTheme.activeBg} ${colTheme.activeText} shadow-xs`
                            : `${colTheme.surfaceBg} ${colTheme.textAccent}`
                        }`}
                      >
                        {col}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {ALL_TABLES.map((row) => {
                  const rowTheme = TABLE_THEMES[row];
                  const isRowFocused = selectedTable === row;

                  return (
                    <tr key={row}>
                      <th
                        className={`h-11 rounded-xl font-display font-black text-base tabular-nums transition-colors ${
                          isRowFocused
                            ? `${rowTheme.activeBg} ${rowTheme.activeText} shadow-xs`
                            : `${rowTheme.surfaceBg} ${rowTheme.textAccent}`
                        }`}
                      >
                        {row}
                      </th>
                      {ALL_TABLES.map((col) => {
                        const key = `${row}x${col}`;
                        const isCellActive =
                          selectedTable === row && selectedMultiplier === col;
                        const isCrossHighlight =
                          selectedTable === row || selectedMultiplier === col;
                        const isDiagonal = row === col;
                        const isShown = !hideAnswers || Boolean(peekedCells[key]);

                        return (
                          <td key={col}>
                            <button
                              type="button"
                              onClick={() => handleCellSelect(row, col)}
                              className={`w-full h-11 rounded-xl font-display font-extrabold text-base tabular-nums transition-all cursor-pointer ${
                                isCellActive
                                  ? `${rowTheme.activeBg} ${rowTheme.activeText} scale-105 shadow-sm`
                                  : isCrossHighlight
                                  ? `${rowTheme.surfaceBg} text-slate-900 border ${rowTheme.surfaceBorder}`
                                  : isDiagonal
                                  ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {isShown ? row * col : '?'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
