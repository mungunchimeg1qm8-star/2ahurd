// Mongolian multiplication table chant & voice reader

const ONES_BASE: Record<number, string> = {
  1: 'нэг',
  2: 'хоёр',
  3: 'гурав',
  4: 'дөрөв',
  5: 'тав',
  6: 'зургаа',
  7: 'долоо',
  8: 'найм',
  9: 'ес',
  10: 'арав',
};

const GENITIVE_SECOND: Record<number, string> = {
  1: 'нэгийн',
  2: 'хоёрын',
  3: 'гурвын',
  4: 'дөрвийн',
  5: 'тавын',
  6: 'зургаагийн',
  7: 'долоогийн',
  8: 'наймын',
  9: 'есийн',
  10: 'арвын',
};

const TENS_WORD: Record<number, string> = {
  10: 'арав',
  20: 'хорь',
  30: 'гуч',
  40: 'дөч',
  50: 'тавь',
  60: 'жар',
  70: 'дал',
  80: 'ная',
  90: 'ер',
  100: 'зуу',
};

const TENS_COMBINE: Record<number, string> = {
  10: 'арван',
  20: 'хорин',
  30: 'гучин',
  40: 'дөчин',
  50: 'тавин',
  60: 'жаран',
  70: 'далан',
  80: 'наян',
  90: 'ерэн',
};

export function numberToMongolianWord(n: number): string {
  if (n <= 10) return ONES_BASE[n] || String(n);
  if (n === 100) return TENS_WORD[100];
  const tens = Math.floor(n / 10) * 10;
  const ones = n % 10;
  if (ones === 0) return TENS_WORD[tens] || String(n);
  return `${TENS_COMBINE[tens] || String(tens)} ${ONES_BASE[ones] || String(ones)}`;
}

export function buildMongolianChantPhrase(a: number, b: number): string {
  const first = ONES_BASE[a] || String(a);
  const second = GENITIVE_SECOND[b] || String(b);
  const prod = numberToMongolianWord(a * b);
  const capitalized = first.charAt(0).toUpperCase() + first.slice(1);
  return `${capitalized} ${second} ${prod}`;
}

export function buildMongolianQuestionPhrase(
  a: number,
  b: number,
  kind: 'multiply' | 'division' | 'missing'
): string {
  const first = ONES_BASE[a] || String(a);
  const second = GENITIVE_SECOND[b] || String(b);
  const prod = numberToMongolianWord(a * b);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (kind === 'division') {
    return `${cap(prod)} хуваах нь ${first} хэд вэ?`;
  }
  if (kind === 'missing') {
    return `${cap(first)} үржих нь хэд тэнцүү ${prod} вэ?`;
  }
  return `${cap(first)} ${second} хэд вэ?`;
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

export function hasMongolianVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const voices = window.speechSynthesis.getVoices();
    return voices.some((v) => v.lang.toLowerCase().startsWith('mn'));
  } catch {
    return false;
  }
}

export function speakMongolianText(
  text: string,
  muted: boolean,
  onDone?: () => void
): boolean {
  if (
    muted ||
    typeof window === 'undefined' ||
    !('speechSynthesis' in window)
  ) {
    onDone?.();
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    const mnVoice = voices.find((v) => v.lang.toLowerCase().startsWith('mn'));

    // Speak using native Mongolian voice if installed; otherwise avoid awkward foreign accent pronunciation
    if (!mnVoice) {
      onDone?.();
      return false;
    }

    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.voice = mnVoice;
    utter.lang = mnVoice.lang;
    utter.rate = 0.92;
    utter.pitch = 1.05;
    utter.onend = () => onDone?.();
    utter.onerror = () => onDone?.();
    synth.speak(utter);
    return true;
  } catch {
    onDone?.();
    return false;
  }
}
