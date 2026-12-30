import { MAX_QUOTE_CHARS } from "./limits";

/**
 * Поиск дословной цитаты в тексте встречи. Нужен и серверу (выдуманную цитату убрать),
 * и браузеру (перейти к месту в тексте).
 *
 * Контракт: сигнатуры findQuote и verifyQuote заморожены оркестратором. Владелец файла: агент C.
 */

export type QuoteMatch = {
  /** Смещение начала цитаты в исходном тексте. */
  start: number;
  /** Смещение сразу за концом цитаты. */
  end: number;
};

/** Короче этого (букв и цифр, без пробелов) «цитата» совпадёт с чем угодно. */
const MIN_QUOTE_LETTERS = 6;

const WORD_CHAR = /[\p{L}\p{N}]/u;
const MARK = /\p{M}/u;

/** Текст, сведённый к словам через один пробел, и место каждого символа в исходном тексте. */
type Words = { value: string; starts: number[]; ends: number[] };

/** Регистр, «ё» и знаки ударения не важны. «й», записанная двумя символами, собирается в одну букву. */
function fold(cluster: string): string {
  return cluster.normalize("NFC").replace(/\p{M}/gu, "").toLowerCase().normalize("NFC").replace(/ё/g, "е");
}

/**
 * Оставляет только слова и числа, между ними ровно один пробел. Знаки препинания, кавычки, тире
 * и переносы строк становятся границей слов, поэтому «2,5» не совпадает с «25».
 */
function toWords(text: string): Words {
  const chars: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let gap = false;
  for (let i = 0; i < text.length; ) {
    const char = String.fromCodePoint(text.codePointAt(i) as number);
    let next = i + char.length;
    while (next < text.length && MARK.test(text[next])) next += 1;
    if (!WORD_CHAR.test(char)) {
      gap = true;
      i = next;
      continue;
    }
    if (gap && chars.length > 0) {
      chars.push(" ");
      starts.push(i);
      ends.push(i);
    }
    gap = false;
    for (const unit of fold(text.slice(i, next)).split("")) {
      chars.push(unit);
      starts.push(i);
      ends.push(next);
    }
    i = next;
  }
  return { value: chars.join(""), starts, ends };
}

/** Ищет подряд идущие целые слова. */
function findWords(hay: Words, quote: string): QuoteMatch | null {
  const needle = toWords(quote).value;
  if (needle.replace(/ /g, "").length < MIN_QUOTE_LETTERS) return null;
  for (let at = hay.value.indexOf(needle); at >= 0; at = hay.value.indexOf(needle, at + 1)) {
    const after = at + needle.length;
    const startsWord = at === 0 || hay.value[at - 1] === " ";
    const endsWord = after === hay.value.length || hay.value[after] === " ";
    if (startsWord && endsWord) return { start: hay.starts[at], end: hay.ends[after - 1] };
  }
  return null;
}

/** Последний разобранный текст: страница ищет в одном и том же тексте десятки цитат подряд. */
let last: { text: string; words: Words } | null = null;

/**
 * Ищет цитату в тексте. Регистр, «ё», пробелы, переносы строк, кавычки и знаки препинания не важны,
 * слова и их порядок должны совпасть целиком. Возвращает первое вхождение или null.
 */
export function findQuote(text: string, quote: string): QuoteMatch | null {
  if (last?.text !== text) last = { text, words: toWords(text) };
  return findWords(last.words, quote);
}

/**
 * Проверка цитат по одному тексту. Возвращает кусок самого текста встречи, а не слова модели:
 * наружу не может уйти ничего, чего в тексте нет. Нет в тексте или длиннее MAX_QUOTE_CHARS: null.
 */
export function createQuoteVerifier(text: string): (quote: string | null | undefined) => string | null {
  let words: Words | null = null;
  return (quote) => {
    if (!quote) return null;
    const trimmed = quote.trim();
    words ??= toWords(text);
    const match = findWords(words, trimmed);
    if (!match) return null;

    // Знаки по краям («…», %, точка) берём, если они есть и в цитате модели, и в тексте
    let { start, end } = match;
    const head = trimmed.match(/^[^\p{L}\p{N}]*/u)?.[0] ?? "";
    const tail = trimmed.match(/[^\p{L}\p{N}\p{M}]*$/u)?.[0] ?? "";
    for (let i = head.length - 1; i >= 0 && start > 0 && text[start - 1] === head[i]; i -= 1) start -= 1;
    for (let i = 0; i < tail.length && text[end] === tail[i]; i += 1) end += 1;

    const found = text.slice(start, end).replace(/\s+/g, " ").trim();
    return found.length <= MAX_QUOTE_CHARS ? found : null;
  };
}

/** Цитата в том виде, в каком она стоит в тексте, иначе null. */
export function verifyQuote(text: string, quote: string | null | undefined): string | null {
  return createQuoteVerifier(text)(quote);
}
