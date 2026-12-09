export interface TableTheme {
  number: number;
  emoji: string;
  itemLabel: string;
  themeTitle: string;
  surfaceBg: string;
  surfaceBorder: string;
  cardBg: string;
  cardBorder: string;
  activeBg: string;
  activeText: string;
  headerGradient: string;
  rowAltBg: string;
  softTint: string;
  textAccent: string;
}

export const TABLE_THEMES: Record<number, TableTheme> = {
  1: {
    number: 1,
    emoji: '🌟',
    itemLabel: 'од',
    themeTitle: 'Одтой хүрд',
    surfaceBg: 'bg-sky-50',
    surfaceBorder: 'border-sky-200',
    cardBg: 'bg-gradient-to-b from-sky-50 to-sky-100/90',
    cardBorder: 'border-sky-300 border-b-sky-400',
    activeBg: 'bg-sky-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-sky-500 to-blue-500 text-white',
    rowAltBg: 'bg-sky-50/70',
    softTint: 'bg-sky-100',
    textAccent: 'text-sky-700',
  },
  2: {
    number: 2,
    emoji: '🍎',
    itemLabel: 'алим',
    themeTitle: 'Алимтай хүрд',
    surfaceBg: 'bg-rose-50',
    surfaceBorder: 'border-rose-200',
    cardBg: 'bg-gradient-to-b from-rose-50 to-rose-100/90',
    cardBorder: 'border-rose-300 border-b-rose-400',
    activeBg: 'bg-rose-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-rose-500 to-pink-500 text-white',
    rowAltBg: 'bg-rose-50/70',
    softTint: 'bg-rose-100',
    textAccent: 'text-rose-700',
  },
  3: {
    number: 3,
    emoji: '🍓',
    itemLabel: 'гүзээлзгэнэ',
    themeTitle: 'Гүзээлзгэний хүрд',
    surfaceBg: 'bg-orange-50',
    surfaceBorder: 'border-orange-200',
    cardBg: 'bg-gradient-to-b from-orange-50 to-orange-100/90',
    cardBorder: 'border-orange-300 border-b-orange-400',
    activeBg: 'bg-orange-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-orange-500 to-amber-500 text-white',
    rowAltBg: 'bg-orange-50/70',
    softTint: 'bg-orange-100',
    textAccent: 'text-orange-700',
  },
  4: {
    number: 4,
    emoji: '🐥',
    itemLabel: 'дэгдээхэй',
    themeTitle: 'Дэгдээхэйн хүрд',
    surfaceBg: 'bg-yellow-50',
    surfaceBorder: 'border-yellow-300',
    cardBg: 'bg-gradient-to-b from-yellow-50 to-amber-100/90',
    cardBorder: 'border-amber-300 border-b-amber-400',
    activeBg: 'bg-amber-400',
    activeText: 'text-slate-900',
    headerGradient: 'bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-900',
    rowAltBg: 'bg-yellow-50/80',
    softTint: 'bg-yellow-100',
    textAccent: 'text-amber-800',
  },
  5: {
    number: 5,
    emoji: '🌸',
    itemLabel: 'цэцэг',
    themeTitle: 'Цэцэгтэй хүрд',
    surfaceBg: 'bg-pink-50',
    surfaceBorder: 'border-pink-200',
    cardBg: 'bg-gradient-to-b from-pink-50 to-pink-100/90',
    cardBorder: 'border-pink-300 border-b-pink-400',
    activeBg: 'bg-pink-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-pink-500 to-fuchsia-500 text-white',
    rowAltBg: 'bg-pink-50/70',
    softTint: 'bg-pink-100',
    textAccent: 'text-pink-700',
  },
  6: {
    number: 6,
    emoji: '🐝',
    itemLabel: 'зөгий',
    themeTitle: 'Зөгийн хүрд',
    surfaceBg: 'bg-amber-50',
    surfaceBorder: 'border-amber-200',
    cardBg: 'bg-gradient-to-b from-amber-50 to-yellow-100/90',
    cardBorder: 'border-amber-300 border-b-amber-400',
    activeBg: 'bg-amber-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-amber-500 to-orange-400 text-white',
    rowAltBg: 'bg-amber-50/70',
    softTint: 'bg-amber-100',
    textAccent: 'text-amber-700',
  },
  7: {
    number: 7,
    emoji: '🦋',
    itemLabel: 'эрвээхий',
    themeTitle: 'Эрвээхэйн хүрд',
    surfaceBg: 'bg-cyan-50',
    surfaceBorder: 'border-cyan-200',
    cardBg: 'bg-gradient-to-b from-cyan-50 to-cyan-100/90',
    cardBorder: 'border-cyan-300 border-b-cyan-400',
    activeBg: 'bg-cyan-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-cyan-500 to-sky-500 text-white',
    rowAltBg: 'bg-cyan-50/70',
    softTint: 'bg-cyan-100',
    textAccent: 'text-cyan-700',
  },
  8: {
    number: 8,
    emoji: '🐢',
    itemLabel: 'яст мэлхий',
    themeTitle: 'Мэлхийн хүрд',
    surfaceBg: 'bg-emerald-50',
    surfaceBorder: 'border-emerald-200',
    cardBg: 'bg-gradient-to-b from-emerald-50 to-emerald-100/90',
    cardBorder: 'border-emerald-300 border-b-emerald-400',
    activeBg: 'bg-emerald-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white',
    rowAltBg: 'bg-emerald-50/70',
    softTint: 'bg-emerald-100',
    textAccent: 'text-emerald-700',
  },
  9: {
    number: 9,
    emoji: '🚀',
    itemLabel: 'пуужин',
    themeTitle: 'Пуужингийн хүрд',
    surfaceBg: 'bg-blue-50',
    surfaceBorder: 'border-blue-200',
    cardBg: 'bg-gradient-to-b from-blue-50 to-indigo-100/80',
    cardBorder: 'border-blue-300 border-b-blue-400',
    activeBg: 'bg-blue-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white',
    rowAltBg: 'bg-blue-50/70',
    softTint: 'bg-blue-100',
    textAccent: 'text-blue-700',
  },
  10: {
    number: 10,
    emoji: '🏆',
    itemLabel: 'цом',
    themeTitle: 'Аваргын хүрд',
    surfaceBg: 'bg-teal-50',
    surfaceBorder: 'border-teal-200',
    cardBg: 'bg-gradient-to-b from-teal-50 to-emerald-100/90',
    cardBorder: 'border-teal-300 border-b-teal-400',
    activeBg: 'bg-teal-500',
    activeText: 'text-white',
    headerGradient: 'bg-gradient-to-r from-teal-500 to-emerald-500 text-white',
    rowAltBg: 'bg-teal-50/70',
    softTint: 'bg-teal-100',
    textAccent: 'text-teal-700',
  },
};

export const ALL_TABLES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const CORE_TABLES = [2, 3, 4, 5, 6, 7, 8, 9];

export const PRAISE_MESSAGES = [
  'Мундаг байна! 🎉',
  'Яг зөв! ⭐',
  'Гайхалтай! 🚀',
  'Маш сайн! 🌟',
  'Бүр ч сайн бодлоо! 🏆',
];

export const ENCOURAGE_MESSAGE = 'Дахиад нэг бодоод үзээрэй! 💪';

export function generateChoices(a: number, b: number): number[] {
  const correct = a * b;
  const candidates = new Set<number>([correct]);

  const nearbyOffsets = [
    a,
    -a,
    b,
    -b,
    1,
    -1,
    2,
    -2,
    3,
    -3,
    a + 1,
    -(a - 1),
    10,
    -10,
  ];

  const shuffledOffsets = [...nearbyOffsets].sort(() => Math.random() - 0.5);

  for (const offset of shuffledOffsets) {
    if (candidates.size >= 4) break;
    const val = correct + offset;
    if (val > 0 && val <= 110 && val !== correct) {
      candidates.add(val);
    }
  }

  let fallback = 1;
  while (candidates.size < 4) {
    if (fallback !== correct) {
      candidates.add(fallback);
    }
    fallback += 1;
  }

  return Array.from(candidates).sort(() => Math.random() - 0.5);
}

export function getRandomQuestion(
  allowedTables: number[],
  previousKey?: string
): { a: number; b: number; answer: number } {
  const tables = allowedTables.length > 0 ? allowedTables : CORE_TABLES;
  for (let attempt = 0; attempt < 15; attempt++) {
    const a = tables[Math.floor(Math.random() * tables.length)];
    const b = Math.floor(Math.random() * 10) + 1;
    const key = `${a}x${b}`;
    if (key !== previousKey || (tables.length === 1 && attempt > 10)) {
      return { a, b, answer: a * b };
    }
  }
  const a = tables[0];
  const b = Math.floor(Math.random() * 10) + 1;
  return { a, b, answer: a * b };
}

export interface StarMission {
  id:
    | 'easy-warmup'
    | 'mid-bee'
    | 'rocket-hard'
    | 'compare-quest'
    | 'word-quest'
    | 'division-quest';
  title: string;
  emoji: string;
  desc: string;
  tables: number[];
  targetCount: number;
  rewardStars: number;
  styleMode: 'standard' | 'compare_tf' | 'word' | 'division';
  cardColor: string;
}

export const STAR_MISSIONS: StarMission[] = [
  {
    id: 'easy-warmup',
    title: 'Хялбар халаалт',
    emoji: '🌱',
    desc: '2, 5, 10 хүрд · 5 бодлого',
    tables: [2, 5, 10],
    targetCount: 5,
    rewardStars: 2,
    styleMode: 'standard',
    cardColor: 'bg-emerald-50 border-emerald-300 text-emerald-950',
  },
  {
    id: 'mid-bee',
    title: 'Дунд шатны сорил',
    emoji: '🐝',
    desc: '3, 4, 6 хүрд · 5 бодлого',
    tables: [3, 4, 6],
    targetCount: 5,
    rewardStars: 2,
    styleMode: 'standard',
    cardColor: 'bg-amber-50 border-amber-300 text-amber-950',
  },
  {
    id: 'rocket-hard',
    title: 'Пуужин сорил',
    emoji: '🚀',
    desc: '7, 8, 9 хүрд · 5 бодлого',
    tables: [7, 8, 9],
    targetCount: 5,
    rewardStars: 3,
    styleMode: 'standard',
    cardColor: 'bg-sky-50 border-sky-300 text-sky-950',
  },
  {
    id: 'compare-quest',
    title: 'Жиших ба Үнэн/Худал',
    emoji: '⚖️',
    desc: 'Бүх 2–9 хүрд · 6 бодлого',
    tables: CORE_TABLES,
    targetCount: 6,
    rewardStars: 3,
    styleMode: 'compare_tf',
    cardColor: 'bg-rose-50 border-rose-300 text-rose-950',
  },
  {
    id: 'word-quest',
    title: 'Өгүүлбэртэй бодлого',
    emoji: '📝',
    desc: 'Бүх 2–9 хүрд · 5 өгүүлбэр',
    tables: CORE_TABLES,
    targetCount: 5,
    rewardStars: 3,
    styleMode: 'word',
    cardColor: 'bg-indigo-50 border-indigo-300 text-indigo-950',
  },
  {
    id: 'division-quest',
    title: 'Хуваахын холбоос',
    emoji: '➗',
    desc: 'Бүх 2–9 хүрд · 5 бодлого',
    tables: CORE_TABLES,
    targetCount: 5,
    rewardStars: 3,
    styleMode: 'division',
    cardColor: 'bg-teal-50 border-teal-300 text-teal-950',
  },
];

export interface AvatarOption {
  id: 'owl' | 'rabbit' | 'fox' | 'tiger' | 'rocket' | 'unicorn' | 'crown';
  emoji: string;
  name: string;
  minStars: number;
}

export const AVATARS: AvatarOption[] = [
  { id: 'owl', emoji: '🦉', name: 'Ухаалаг шар шувуу', minStars: 0 },
  { id: 'rabbit', emoji: '🐰', name: 'Хурдан туулай', minStars: 5 },
  { id: 'fox', emoji: '🦊', name: 'Сэргэлэн үнэг', minStars: 10 },
  { id: 'tiger', emoji: '🐯', name: 'Зоригт бар', minStars: 15 },
  { id: 'rocket', emoji: '🚀', name: 'Сансрын пуужин', minStars: 25 },
  { id: 'unicorn', emoji: '🦄', name: 'Шидэт ганц эвэрт', minStars: 35 },
  { id: 'crown', emoji: '👑', name: 'Хүрдний хаан', minStars: 50 },
];

export function getAvatarById(id?: string | null): AvatarOption {
  return AVATARS.find((a) => a.id === id) || AVATARS[0];
}

export interface WordProblemTemplate {
  emoji: string;
  groupEmoji: string;
  itemLabel: string;
  groupLabel: string;
  buildText: (a: number, b: number) => string;
}

export const WORD_PROBLEM_TEMPLATES: WordProblemTemplate[] = [
  {
    emoji: '✏️',
    groupEmoji: '📦',
    itemLabel: 'харандаа',
    groupLabel: 'хайрцаг',
    buildText: (a, b) =>
      `Нэг хайрцагт ${b} ширхэг өнгийн харандаа байдаг. ${a} хайрцагт нийт хэдэн харандаа байх вэ?`,
  },
  {
    emoji: '🍎',
    groupEmoji: '🧺',
    itemLabel: 'алим',
    groupLabel: 'сагс',
    buildText: (a, b) =>
      `Нэг сагсанд ${b} улаан алим хийжээ. Ийм ${a} сагсанд нийт хэдэн алим байх вэ?`,
  },
  {
    emoji: '🌸',
    groupEmoji: '🏺',
    itemLabel: 'цэцэг',
    groupLabel: 'ваар',
    buildText: (a, b) =>
      `Ваар бүрт ${b} ширхэг цэцэг хийв. ${a} вааранд нийт хэдэн цэцэг байх вэ?`,
  },
  {
    emoji: '📓',
    groupEmoji: '🎒',
    itemLabel: 'дэвтэр',
    groupLabel: 'цүнх',
    buildText: (a, b) =>
      `Цүнх бүрт ${b} шинэ дэвтэр хийжээ. ${a} цүнхэнд нийт хэдэн дэвтэр байх вэ?`,
  },
  {
    emoji: '🐥',
    groupEmoji: '🪺',
    itemLabel: 'дэгдээхэй',
    groupLabel: 'үүр',
    buildText: (a, b) =>
      `Үүр бүрт ${b} шар дэгдээхэй сууна. ${a} үүрэнд нийт хэдэн дэгдээхэй байна вэ?`,
  },
  {
    emoji: '🍪',
    groupEmoji: '🍽️',
    itemLabel: 'жигнэмэг',
    groupLabel: 'таваг',
    buildText: (a, b) =>
      `Таваг бүрт ${b} амттай жигнэмэг тавьжээ. ${a} тавганд нийт хэдэн жигнэмэг байх вэ?`,
  },
  {
    emoji: '🎈',
    groupEmoji: '🎁',
    itemLabel: 'бөмбөлөг',
    groupLabel: 'багц',
    buildText: (a, b) =>
      `Багц бүрт ${b} өнгийн бөмбөлөг бий. ${a} багцад нийт хэдэн бөмбөлөг байх вэ?`,
  },
  {
    emoji: '🚗',
    groupEmoji: '📦',
    itemLabel: 'машин',
    groupLabel: 'хайрцаг',
    buildText: (a, b) =>
      `Хайрцаг бүрт ${b} тоглоомон машин байна. ${a} хайрцагт нийт хэдэн машин байх вэ?`,
  },
];

export const ADVENTURE_STATIONS: Array<{
  table: number;
  name: string;
  milestoneReward?: string;
}> = [
  { table: 1, name: 'Одны гараа' },
  { table: 2, name: 'Алимны цэцэрлэг' },
  { table: 3, name: 'Жимстэй нуга', milestoneReward: '❄️ 3 өртөө: 3D Сүлд модны цасан гэрэл' },
  { table: 4, name: 'Дэгдээхэйн хотхон' },
  { table: 5, name: 'Цэцэгт хөндий' },
  { table: 6, name: 'Зөгийн үүр', milestoneReward: '🎀 6 өртөө: 3D Сүлд модны алтан хонх' },
  { table: 7, name: 'Эрвээхэйн ой' },
  { table: 8, name: 'Мэлхийн нуур' },
  { table: 9, name: 'Сансрын буудал' },
  { table: 10, name: 'Аваргын ордон', milestoneReward: '👑 10 өртөө: 3D Хаан титэм & Өргөмжлөл' },
];

export function pickWordProblemTemplate(
  a: number,
  b: number
): {
  text: string;
  emoji: string;
  groupEmoji: string;
  itemLabel: string;
} {
  const tpl =
    WORD_PROBLEM_TEMPLATES[
      Math.floor(Math.random() * WORD_PROBLEM_TEMPLATES.length)
    ];
  return {
    text: tpl.buildText(a, b),
    emoji: tpl.emoji,
    groupEmoji: tpl.groupEmoji,
    itemLabel: tpl.itemLabel,
  };
}


