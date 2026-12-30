/**
 * Лента встречи: расчёты без React и без DOM. Рисует их MeetingTape.
 * Все высоты берутся из настоящих данных: громкости записи или длины фраз и слов в тексте.
 */
import { segmentLine, segmentOffsets, segmentsToText } from "@/lib/transcript";
import type { ItemKind, Segment } from "@/lib/types";

export type MarkKind = Exclude<ItemKind, "answer">;

/** Отметка на ленте: место, где прозвучали задача, решение или вопрос. */
export type TapeMark = {
  kind: MarkKind;
  /** Номер пункта в своём списке итогов. */
  index: number;
  /** Место на ленте от 0 до 1. */
  ratio: number;
  /** Текст пункта для подсказки и чтения с экрана. */
  text: string;
  time: number | null;
};

/** Живой источник ленты: запись с микрофона или идущее распознавание. Лента читает его на каждом кадре. */
export type TapeLive = {
  peaks: () => number[];
  /** Сколько значений громкости помещается на всю ленту. */
  capacity: () => number;
  /** Какая часть ленты уже обработана (от 0 до 1). */
  filled: () => number;
  /** Заполняет массив формой звука прямо сейчас. false: сигнала нет (пауза). */
  signal?: (target: Uint8Array) => boolean;
};

/* ---------- Высота столбиков ---------- */

/**
 * Раскладывает значения по столбикам. capacity: сколько значений занимает вся лента;
 * пока значений меньше, правая часть ленты пустая, а готовые столбики не сдвигаются.
 */
export function layBars(values: ArrayLike<number>, capacity: number, bars: number): Float32Array {
  const out = new Float32Array(bars);
  if (!values.length || capacity <= 0) return out;
  const per = capacity / bars;
  for (let bar = 0; bar < bars; bar += 1) {
    const from = Math.floor(bar * per);
    if (from >= values.length) break;
    const to = Math.max(from + 1, Math.min(values.length, Math.floor((bar + 1) * per)));
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += values[i];
    out[bar] = sum / (to - from);
  }
  return out;
}

/** Тихую запись показываем в полную высоту. Меньше порога не усиливаем: иначе шум станет похож на речь. */
export function waveGain(values: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < values.length; i += 1) if (values[i] > max) max = values[i];
  return 1 / Math.max(0.2, max);
}

/** Сжимает волну до count значений средним. Максимум на длинной записи слился бы в ровную полосу. */
export function shrinkWave(values: number[], count: number): number[] {
  if (values.length <= count) return values.slice();
  return Array.from(layBars(values, values.length, count));
}

/**
 * Высота каждого символа текста: длина фразы, в которой он стоит, и длина его слова.
 * Пробелы между словами ниже, переносы строк пустые: там говорящий сменился.
 */
export function textLevels(text: string): Float32Array {
  const levels = new Float32Array(text.length);
  const phrases = Array.from(text.matchAll(/[^.,!?;:\n]+/g)).filter((match) => match[0].trim().length > 0);
  let longest = 1;
  for (const [phrase] of phrases) longest = Math.max(longest, phrase.trim().length);
  for (const phrase of phrases) {
    const height = Math.sqrt(phrase[0].trim().length / longest);
    const at = phrase.index;
    levels.fill(height * 0.3, at, at + phrase[0].length);
    for (const word of phrase[0].matchAll(/\S+/g)) {
      const from = at + word.index;
      const size = word[0].length;
      const wordHeight = height * (0.45 + 0.55 * Math.min(1, size / 12));
      for (let i = 0; i < size; i += 1) {
        levels[from + i] = wordHeight * (0.65 + 0.35 * Math.sin((Math.PI * (i + 0.5)) / size));
      }
    }
  }
  return levels;
}

/** Растягивает разброс: на длинном тексте средние значения близки, и без этого лента выглядела бы полосой. */
function stretch(values: number[]): number[] {
  const spoken = values.filter((value) => value > 0);
  if (!spoken.length) return values;
  const max = Math.max(...spoken);
  const min = Math.min(...spoken);
  const spread = max - min;
  if (spread < 0.01) return values.map((value) => (value > 0 ? 0.6 : 0));
  return values.map((value) => (value > 0 ? 0.18 + (0.82 * (value - min)) / spread : 0));
}

/** Лента для текста без времени: слева начало текста, справа конец. */
export function textWave(text: string, count: number): number[] {
  if (!text.trim()) return [];
  const levels = textLevels(text);
  // В коротком тексте на один символ приходится несколько значений
  const sampled = Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i / count) * levels.length);
    const to = Math.max(from + 1, Math.floor(((i + 1) / count) * levels.length));
    let sum = 0;
    for (let at = from; at < to; at += 1) sum += levels[at];
    return sum / (to - from);
  });
  return stretch(sampled);
}

/** Лента для субтитров: ось времени, в паузах между репликами пусто. */
export function timedWave(segments: Segment[], duration: number, count: number): number[] {
  const text = segmentsToText(segments);
  const levels = textLevels(text);
  const offsets = segmentOffsets(segments);
  const sums = new Float32Array(count);
  const hits = new Uint32Array(count);
  segments.forEach((segment, index) => {
    if (segment.start === null) return;
    const next = segments[index + 1]?.start ?? duration;
    const end = Math.min(duration, segment.end ?? next);
    const length = segmentLine(segment).length;
    const first = Math.floor((segment.start / duration) * count);
    const last = Math.max(first, Math.ceil((end / duration) * count) - 1);
    for (let bin = Math.max(0, first); bin <= Math.min(count - 1, last); bin += 1) {
      const share = (bin - first + 0.5) / (last - first + 1);
      sums[bin] += levels[offsets[index] + Math.min(length - 1, Math.floor(share * length))] ?? 0;
      hits[bin] += 1;
    }
  });
  return stretch(Array.from(sums, (sum, bin) => (hits[bin] ? sum / hits[bin] : 0)));
}

/* ---------- Отметки ---------- */

export type PinGroup = {
  marks: TapeMark[];
  /** Середина капсулы в пикселях от левого края ленты. */
  x: number;
  /** Ширина капсулы в пикселях. */
  width: number;
};

const HIT = 44;
const ICON = 20;

function pinWidth(count: number, kinds: number): number {
  if (count === 1) return 28;
  if (count <= 3) return 8 + count * ICON;
  return 8 + kinds * ICON + 20;
}

/** Виды отметок в группе без повторов, в порядке появления. */
export function groupKinds(marks: TapeMark[]): MarkKind[] {
  return Array.from(new Set(marks.map((mark) => mark.kind)));
}

/**
 * Отметки, которые мешали бы нажать друг на друга (ближе 44 px), собираются в одну капсулу.
 * Нажатие на неё обходит пункты по очереди.
 */
export function groupMarks(marks: TapeMark[], width: number): PinGroup[] {
  if (width <= 0) return [];
  const place = (list: TapeMark[]): PinGroup => {
    const size = pinWidth(list.length, groupKinds(list).length);
    const middle = ((list[0].ratio + list[list.length - 1].ratio) / 2) * width;
    // Крайние капсулы не вылезают за ленту
    const edge = Math.min(size / 2, width / 2);
    return { marks: list, width: size, x: Math.max(edge, Math.min(width - edge, middle)) };
  };
  let groups = [...marks].sort((a, b) => a.ratio - b.ratio).map((mark) => place([mark]));
  for (let merged = true; merged; ) {
    merged = false;
    const next: PinGroup[] = [];
    for (const group of groups) {
      const previous = next[next.length - 1];
      const reach = (item: PinGroup) => Math.max(HIT, item.width) / 2;
      if (previous && group.x - previous.x < reach(previous) + reach(group)) {
        next[next.length - 1] = place([...previous.marks, ...group.marks]);
        merged = true;
      } else {
        next.push(group);
      }
    }
    groups = next;
  }
  return groups;
}

/* ---------- Строки текста ---------- */

export type ScriptRow = {
  /** Смещение строки в тексте встречи. */
  offset: number;
  line: string;
  /** Сколько первых символов строки занимает имя говорящего (вместе с двоеточием). */
  speaker: number;
  time: number | null;
};

const SPEAKER = /^[^:\n]{1,30}:(?=\s)/;
/** Абзац длиннее этого делим по предложениям: иначе к месту внутри него не подвести. */
const LONG_LINE = 420;

/** Строки для чтения из отрезков со временем. Номер строки совпадает с номером отрезка. */
export function segmentRows(segments: Segment[]): ScriptRow[] {
  const offsets = segmentOffsets(segments);
  return segments.map((segment, index) => ({
    offset: offsets[index],
    line: segmentLine(segment),
    speaker: segment.speaker ? segment.speaker.length + 1 : 0,
    time: segment.start,
  }));
}

/** Строки для чтения из обычного текста. */
export function textRows(text: string): ScriptRow[] {
  const rows: ScriptRow[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) {
      const speaker = SPEAKER.exec(line)?.[0].length ?? 0;
      let from = 0;
      while (line.length - from > LONG_LINE) {
        const window = line.slice(from, from + LONG_LINE);
        const stop = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
        const cut = stop > 80 ? stop + 2 : Math.max(window.lastIndexOf(" ") + 1, 0) || LONG_LINE;
        rows.push({ offset: at + from, line: line.slice(from, from + cut), speaker: from ? 0 : speaker, time: null });
        from += cut;
      }
      rows.push({ offset: at + from, line: line.slice(from), speaker: from ? 0 : speaker, time: null });
    }
    at += line.length + 1;
  }
  return rows;
}

/** Номер последней строки, которая начинается не позже этого места. -1, если таких нет. */
export function rowAt(rows: ScriptRow[], place: { time: number } | { offset: number }): number {
  let found = -1;
  for (let i = 0; i < rows.length; i += 1) {
    const value = "time" in place ? rows[i].time : rows[i].offset;
    const limit = "time" in place ? place.time : place.offset;
    if (value === null) continue;
    if (value > limit) break;
    found = i;
  }
  return found;
}

/* ---------- Правка текста встречи с отрезками ---------- */

/**
 * После правки текста время отрезков сохраняется. Строки, которые не менялись, узнаём с начала и с конца;
 * изменённая середина сопоставляется построчно. У новых строк времени нет, пока не известно, где они прозвучали.
 */
export function syncSegments(segments: Segment[], text: string): Segment[] | null {
  const lines = text.split("\n").filter((line) => line.trim().length > 0);
  if (!lines.length) return null;
  const old = segments.filter((segment) => segmentLine(segment).length > 0);
  const same = (segment: Segment, line: string) => segmentLine(segment) === line.trim();

  let head = 0;
  while (head < lines.length && head < old.length && same(old[head], lines[head])) head += 1;
  let tail = 0;
  while (
    tail < lines.length - head &&
    tail < old.length - head &&
    same(old[old.length - 1 - tail], lines[lines.length - 1 - tail])
  ) {
    tail += 1;
  }

  const changed = old.slice(head, old.length - tail);
  const middle = lines.slice(head, lines.length - tail).map((line, index): Segment => {
    const source = changed[index];
    const trimmed = line.trim();
    const prefix = source?.speaker ? `${source.speaker}: ` : "";
    const keepsSpeaker = prefix.length > 0 && trimmed.startsWith(prefix);
    return {
      start: source?.start ?? null,
      end: source?.end ?? null,
      speaker: keepsSpeaker ? source.speaker : null,
      text: keepsSpeaker ? trimmed.slice(prefix.length) : trimmed,
    };
  });
  return [...old.slice(0, head), ...middle, ...old.slice(old.length - tail)];
}
