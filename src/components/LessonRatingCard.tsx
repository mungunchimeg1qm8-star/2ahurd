import React, { useState, useEffect } from 'react';
import { cloudFetch as fetch } from '../services/classroomCloud';
import { Star, CheckCircle2, Send } from 'lucide-react';
import { ALL_TABLES } from '../data/tables';
import {
  LessonRatingItem,
  LessonRatingSummary,
  saveLocalLessonRating,
} from '../utils/storage';
import { sound } from '../utils/sound';

interface LessonRatingCardProps {
  studentId: string | null;
  studentToken: string | null;
  studentName: string;
  avatarId: string;
  currentMode: 'learn' | 'practice' | 'word' | 'games' | 'quiz';
  selectedTable?: number | null;
  dailyAssignmentTitle?: string | null;
  summary: LessonRatingSummary | null;
  onRatingSubmitted: (summary?: LessonRatingSummary) => void;
}

const RATING_LABELS: Record<number, { label: string; emoji: string }> = {
  1: { label: 'Жаахан хэцүү байлаа', emoji: '😕' },
  2: { label: 'Дахин давтах хэрэгтэй', emoji: '🙂' },
  3: { label: 'Дажгүй байлаа', emoji: '😊' },
  4: { label: 'Сонирхолтой байлаа', emoji: '😄' },
  5: { label: 'Маш их таалагдлаа!', emoji: '🤩' },
};

const QUICK_LESSONS = [
  { key: 'today', label: 'Өнөөдрийн хичээл' },
  { key: 'learn', label: 'Хүрд харах' },
  { key: 'practice', label: 'Дасгал ажиллах' },
  { key: 'word', label: 'Өгүүлбэртэй бодлого' },
  { key: 'games', label: 'Тоглоом' },
  { key: 'quiz', label: 'Хурдны тэмцээн' },
];

export const LessonRatingCard: React.FC<LessonRatingCardProps> = ({
  studentId,
  studentToken,
  studentName,
  avatarId,
  currentMode,
  selectedTable,
  dailyAssignmentTitle,
  summary,
  onRatingSubmitted,
}) => {
  const resolveDefaultLesson = () => {
    if (selectedTable && selectedTable >= 1 && selectedTable <= 10) {
      return `table:${selectedTable}`;
    }
    if (dailyAssignmentTitle) {
      return 'today';
    }
    return currentMode;
  };

  const [lessonKey, setLessonKey] = useState<string>(resolveDefaultLesson);
  const [stars, setStars] = useState<number>(0);
  const [hoverStars, setHoverStars] = useState<number>(0);
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string>('');
  const [submittedInfo, setSubmittedInfo] = useState<{
    lessonLabel: string;
    stars: number;
    savedToServer: boolean;
  } | null>(null);

  useEffect(() => {
    if (selectedTable && selectedTable >= 1 && selectedTable <= 10) {
      setLessonKey(`table:${selectedTable}`);
    }
  }, [selectedTable]);

  const getLessonLabel = (key: string): string => {
    if (key === 'today') {
      return dailyAssignmentTitle
        ? `Өнөөдрийн хичээл: ${dailyAssignmentTitle}`.slice(0, 60)
        : 'Өнөөдрийн хичээл';
    }
    if (key.startsWith('table:')) {
      const n = Number(key.slice('table:'.length));
      if (n >= 1 && n <= 10) return `${n}-ийн хүрдний хичээл`;
    }
    return QUICK_LESSONS.find((l) => l.key === key)?.label || 'Өнөөдрийн хичээл';
  };

  const activeStars = hoverStars || stars;
  const activeDescriptor = activeStars ? RATING_LABELS[activeStars] : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    if (stars < 1 || stars > 5) {
      setErrorText('Эхлээд 1-ээс 5 хүртэлх одоо сонгоорой.');
      return;
    }

    const lessonLabel = getLessonLabel(lessonKey);
    const cleanedComment = comment.replace(/\s+/g, ' ').trim().slice(0, 120);
    setSubmitting(true);

    try {
      if (studentId && studentToken) {
        const res = await fetch('/api/student/lesson-rating', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId,
            studentToken,
            lessonKey,
            lessonLabel,
            stars,
            comment: cleanedComment,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          rating?: LessonRatingItem;
          summary?: LessonRatingSummary;
          error?: string;
        };
        if (res.ok && data.ok) {
          sound.playCelebrate();
          if (data.rating) {
            saveLocalLessonRating(data.rating);
          }
          setSubmittedInfo({ lessonLabel, stars, savedToServer: true });
          setComment('');
          onRatingSubmitted(data.summary);
          return;
        }
        setErrorText(data.error || 'Үнэлгээ хадгалахад алдаа гарлаа.');
        return;
      }

      // Guest local fallback so student gets immediate confirmation
      const localItem: LessonRatingItem = {
        id: `local-${lessonKey}-${new Date().toISOString().slice(0, 10)}`,
        studentId: null,
        studentName: studentName || 'Зочин сурагч',
        avatarId,
        lessonKey,
        lessonLabel,
        stars,
        comment: cleanedComment,
        createdAt: new Date().toISOString(),
      };
      saveLocalLessonRating(localItem);
      sound.playCelebrate();
      setSubmittedInfo({ lessonLabel, stars, savedToServer: false });
      setComment('');
      onRatingSubmitted();
    } catch {
      setErrorText('Сервертэй холбогдож чадсангүй. Дахин оролдоорой.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="lesson-rating-heading"
      className="bg-white rounded-3xl border-2 border-amber-200/80 p-5 sm:p-6 shadow-xs"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <h2
            id="lesson-rating-heading"
            className="font-display text-lg sm:text-xl font-black text-slate-900"
          >
            Хичээлээ одоор үнэлээрэй
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Өнөөдрийн хичээл чамд хэр санагдсан бэ? 1–5 од сонгоод багшдаа илгээгээрэй.
          </p>
        </div>

        {summary && summary.totalCount > 0 && (
          <div className="text-xs sm:text-sm font-bold text-slate-700 tabular-nums whitespace-nowrap shrink-0">
            <span className="text-amber-600 font-black">
              ★ {summary.average.toFixed(1)}/5
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>Ангийн {summary.totalCount} үнэлгээ</span>
          </div>
        )}
      </div>

      {submittedInfo ? (
        <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-pop">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-display font-black text-base text-emerald-900 tabular-nums">
                Баярлалаа! «{submittedInfo.lessonLabel}»-д {submittedInfo.stars}/5 од өглөө.
              </p>
              <p className="text-xs text-slate-600">
                {submittedInfo.savedToServer
                  ? 'Чиний үнэлгээ багшийн самбарт амжилттай хадгалагдлаа.'
                  : 'Үнэлгээ энэ төхөөрөмжид хадгалагдлаа. Багшид нэртэйгээ харагдуулахын тулд дээрээс 4 оронтой нууц кодоороо нэвтрээрэй.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setSubmittedInfo(null);
            }}
            className="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-display font-extrabold text-xs sm:text-sm cursor-pointer whitespace-nowrap shrink-0"
          >
            Өөр хичээл үнэлэх
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="pt-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Lesson Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="lesson-rating-select"
                className="text-xs sm:text-sm font-bold text-slate-700 whitespace-nowrap"
              >
                Аль хичээл вэ:
              </label>
              <select
                id="lesson-rating-select"
                value={lessonKey}
                onChange={(e) => {
                  setLessonKey(e.target.value);
                  setErrorText('');
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-display font-bold text-slate-900 focus:bg-white focus:border-amber-400 focus:outline-none cursor-pointer"
              >
                <optgroup label="Горим / Өдрийн хичээл">
                  {QUICK_LESSONS.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.key === 'today' && dailyAssignmentTitle
                        ? `Өнөөдрийн хичээл (${dailyAssignmentTitle})`
                        : l.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Хүрд бүрээр">
                  {ALL_TABLES.map((n) => (
                    <option key={n} value={`table:${n}`}>
                      {n}-ийн хүрдний хичээл
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {/* 5 Interactive Star Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-1"
                role="group"
                aria-label="1-ээс 5 хүртэлх од сонгох"
                onMouseLeave={() => setHoverStars(0)}
              >
                {[1, 2, 3, 4, 5].map((value) => {
                  const filled = value <= activeStars;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        sound.playPop();
                        setStars(value);
                        setErrorText('');
                      }}
                      onMouseEnter={() => setHoverStars(value)}
                      aria-label={`${value} од — ${RATING_LABELS[value].label}`}
                      aria-pressed={stars === value}
                      className="w-12 h-12 rounded-xl flex items-center justify-center transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
                    >
                      <Star
                        className={`w-8 h-8 transition-colors ${
                          filled
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-slate-300 hover:text-amber-300'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              <span className="text-xs sm:text-sm font-display font-bold text-slate-700 min-w-[170px] tabular-nums">
                {activeDescriptor ? (
                  <>
                    <span aria-hidden="true">{activeDescriptor.emoji} </span>
                    {activeStars}/5 · {activeDescriptor.label}
                  </>
                ) : (
                  <span className="text-slate-400 font-semibold">
                    Од дээр дарж сонгоорой
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              maxLength={120}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Сэтгэгдэл бичих (заавал биш): Жишээ нь 6-ийн хүрд сонирхолтой байлаа!"
              className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 font-display font-extrabold text-sm hover:bg-amber-300 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Илгээж байна...' : 'Үнэлгээ илгээх'}</span>
            </button>
          </div>

          {errorText && (
            <p className="text-xs font-semibold text-rose-700">{errorText}</p>
          )}
        </form>
      )}
    </section>
  );
};
