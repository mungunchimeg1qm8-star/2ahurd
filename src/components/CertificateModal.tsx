import React, { useMemo, useState } from 'react';
import { Award, Printer, X } from 'lucide-react';
import { getAvatarById } from '../data/tables';
import { getTodayDateStr } from '../utils/storage';

export interface CertificateStudent {
  id: string;
  name: string;
  avatarId?: string;
  completedTables: number[];
  totalStarsEarned: number;
  totalCorrectAnswers: number;
}

interface CertificateModalProps {
  students: CertificateStudent[];
  initialStudentId?: string | null;
  onClose: () => void;
}

type CertificateKind = 'master' | 'weekly' | 'effort';

const TEMPLATES: Record<
  CertificateKind,
  {
    tabLabel: string;
    heading: string;
    subheading: string;
    defaultNote: string;
    borderClass: string;
    innerBorderClass: string;
    accentText: string;
    badgeBg: string;
    ribbonLabel: string;
  }
> = {
  master: {
    tabLabel: 'Алтан батламж',
    heading: 'АЛТАН БАТЛАМЖ',
    subheading: 'Үржүүлэх хүрдний аварга',
    defaultNote:
      '1–10 хүртэлх үржүүлэх хүрдээ шамдан сурч, хичээнгүйлэн амжилт гаргасныг үнэлэн энэхүү батламжийг олгов.',
    borderClass: 'border-amber-400 bg-gradient-to-b from-amber-50/70 via-white to-amber-50/50',
    innerBorderClass: 'border-amber-300',
    accentText: 'text-amber-700',
    badgeBg: 'bg-amber-400 text-slate-950',
    ribbonLabel: 'ХҮРДНИЙ АВАРГА',
  },
  weekly: {
    tabLabel: '7 хоногийн шилдэг',
    heading: 'ӨРГӨМЖЛӨЛ',
    subheading: 'Долоо хоногийн шилдэг сурагч',
    defaultNote:
      'Энэ долоо хоногт хамгийн идэвхтэй оролцож, дасгал даалгавраа амжилттай гүйцэтгэсэн тул баяр хүргэн өргөмжлөв.',
    borderClass: 'border-indigo-400 bg-gradient-to-b from-indigo-50/70 via-white to-sky-50/50',
    innerBorderClass: 'border-indigo-200',
    accentText: 'text-indigo-700',
    badgeBg: 'bg-indigo-600 text-white',
    ribbonLabel: 'ШИЛДЭГ СУРАГЧ',
  },
  effort: {
    tabLabel: 'Талархлын бичиг',
    heading: 'ТАЛАРХЛЫН БИЧИГ',
    subheading: 'Хичээнгүй, ахицтай суралцагч',
    defaultNote:
      'Өдөр бүр тогтмол давтаж, алдаагаа засан мэдлэгээ бататгасан тууштай хичээл зүтгэлд нь халуун баяр хүргэе.',
    borderClass: 'border-emerald-400 bg-gradient-to-b from-emerald-50/70 via-white to-teal-50/50',
    innerBorderClass: 'border-emerald-200',
    accentText: 'text-emerald-700',
    badgeBg: 'bg-emerald-600 text-white',
    ribbonLabel: 'АХИЦТАЙ СУРАГЧ',
  },
};

function formatMongolianDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${y} оны ${Number(m)}-р сарын ${Number(d)}`;
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  students,
  initialStudentId,
  onClose,
}) => {
  const sorted = useMemo(
    () => [...students].sort((a, b) => b.totalStarsEarned - a.totalStarsEarned || a.name.localeCompare(b.name, 'mn')),
    [students]
  );

  const [selectedId, setSelectedId] = useState<string>(
    initialStudentId || sorted[0]?.id || ''
  );
  const [kind, setKind] = useState<CertificateKind>('weekly');
  const [customNote, setCustomNote] = useState<string>(
    TEMPLATES.weekly.defaultNote
  );
  const [teacherLine, setTeacherLine] = useState<string>(
    '2а ангийн багш ______________________'
  );
  const [dateLine, setDateLine] = useState<string>(() =>
    formatMongolianDate(getTodayDateStr())
  );

  const student = sorted.find((s) => s.id === selectedId) || sorted[0];
  const tpl = TEMPLATES[kind];

  if (!student) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Батламж хэвлэх"
    >
      <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* Controls Header (hidden during print) */}
        <div className="no-print flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <h3 className="font-display text-base sm:text-lg font-extrabold text-slate-900 inline-flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500 shrink-0" />
            <span>Батламж / Өргөмжлөл хэвлэх</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Хаах"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Customization Controls */}
        <div className="no-print p-4 sm:p-5 border-b border-slate-100 space-y-3 bg-white">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Сурагч сонгох</span>
              <select
                value={student.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {sorted.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.completedTables.length}/10 хүрд · {s.totalStarsEarned} ⭐)
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <span className="block text-xs font-bold text-slate-700">Загвар</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['master', 'weekly', 'effort'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setKind(k);
                      setCustomNote(TEMPLATES[k].defaultNote);
                    }}
                    className={`px-2 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      kind === k
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {TEMPLATES[k].tabLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">Урмын бичвэр</span>
            <textarea
              rows={2}
              maxLength={220}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-800 focus:border-indigo-500 focus:outline-none resize-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Гарын үсгийн мөр</span>
              <input
                type="text"
                maxLength={80}
                value={teacherLine}
                onChange={(e) => setTeacherLine(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Огноо</span>
              <input
                type="text"
                maxLength={40}
                value={dateLine}
                onChange={(e) => setDateLine(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Printable Certificate Preview */}
        <div className="p-4 sm:p-6 bg-slate-100">
          <div
            className={`print-target rounded-2xl border-[6px] ${tpl.borderClass} p-3 sm:p-4 shadow-md`}
          >
            <div
              className={`rounded-xl border-2 border-dashed ${tpl.innerBorderClass} px-6 py-8 sm:px-10 sm:py-10 text-center space-y-5`}
            >
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`inline-flex items-center gap-1.5 px-4 py-1 rounded-full text-[11px] font-extrabold tracking-widest ${tpl.badgeBg}`}
                >
                  <span>★</span>
                  <span>2А АНГИЙН ХҮРДНИЙ ЕРТӨНЦ</span>
                  <span>★</span>
                </div>
                <h1
                  className={`font-display text-3xl sm:text-4xl font-black tracking-wide mt-2 ${tpl.accentText}`}
                >
                  {tpl.heading}
                </h1>
                <p className="text-xs sm:text-sm font-bold text-slate-600 uppercase tracking-wider">
                  {tpl.subheading}
                </p>
              </div>

              <div className="py-2 space-y-2">
                <div className="text-4xl sm:text-5xl" aria-hidden="true">
                  {getAvatarById(student.avatarId || 'owl').emoji}
                </div>
                <div className="font-display text-2xl sm:text-4xl font-black text-slate-900 border-b-2 border-slate-300 inline-block px-6 pb-1">
                  {student.name}
                </div>
              </div>

              <p className="max-w-lg mx-auto text-sm sm:text-base text-slate-700 leading-relaxed font-medium">
                {customNote}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-6 pt-1 text-xs sm:text-sm font-extrabold text-slate-800 tabular-nums">
                <span>Эзэмшсэн хүрд: {student.completedTables.length}/10</span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>Нийт од: {student.totalStarsEarned} ⭐</span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>Зөв бодлого: {student.totalCorrectAnswers}</span>
              </div>

              <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm font-semibold text-slate-700 border-t border-slate-200/80">
                <span>{dateLine}</span>
                <span className={`font-display font-black tracking-widest text-[11px] ${tpl.accentText}`}>
                  🏅 {tpl.ribbonLabel}
                </span>
                <span>{teacherLine}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="no-print px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-sm cursor-pointer"
          >
            Хаах
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-400 border-b-[3px] border-amber-600 text-slate-950 hover:bg-amber-300 font-display font-extrabold text-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Хэвлэх</span>
          </button>
        </div>
      </div>
    </div>
  );
};
