/**
 * Общие операции с текстом встречи: сборка текста из отрезков, время, место цитаты.
 * Контракт версии 2. Владелец: оркестратор.
 */
import { STORED_PEAKS } from "./limits";
import { findQuote } from "./quote";
import type { QuoteLocation, Segment } from "./types";

/** 75 → "1:15", 3725 → "1:02:05". */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Одна строка текста для отрезка: "Имя: слова" или просто слова. */
export function segmentLine(segment: Segment): string {
  const text = segment.text.trim();
  return segment.speaker ? `${segment.speaker}: ${text}` : text;
}

/**
 * Текст встречи из отрезков: по строке на отрезок. Меток времени в тексте нет,
 * время хранится в самих отрезках. Именно этот текст уходит в модель.
 */
export function segmentsToText(segments: Segment[]): string {
  return segments
    .map(segmentLine)
    .filter((line) => line.length > 0)
    .join("\n");
}

/** Смещение начала каждого отрезка в тексте, собранном segmentsToText (для пустых отрезков: смещение следующего). */
export function segmentOffsets(segments: Segment[]): number[] {
  const offsets: number[] = [];
  let at = 0;
  for (const segment of segments) {
    const line = segmentLine(segment);
    offsets.push(at);
    if (line.length > 0) at += line.length + 1;
  }
  return offsets;
}

/**
 * Находит место цитаты. Если у встречи есть отрезки, ищем в тексте, собранном из них
 * (он не зависит от правок в поле), и отдаём время. Иначе ищем в самом тексте.
 */
export function locateQuote(
  meeting: { text: string; segments: Segment[] | null; duration: number | null },
  quote: string,
): QuoteLocation | null {
  const { segments } = meeting;
  if (segments && segments.length > 0) {
    const text = segmentsToText(segments);
    const match = findQuote(text, quote);
    if (match) {
      const offsets = segmentOffsets(segments);
      let index = 0;
      for (let i = 0; i < offsets.length; i += 1) if (offsets[i] <= match.start) index = i;
      const time = segments[index].start;
      const last = segments[segments.length - 1];
      const duration = meeting.duration ?? last.end ?? last.start ?? null;
      const ratio =
        time !== null && duration ? Math.min(1, time / duration) : match.start / Math.max(1, text.length);
      return { start: match.start, end: match.end, ratio, time, segmentIndex: index };
    }
  }
  const match = findQuote(meeting.text, quote);
  if (!match) return null;
  return {
    start: match.start,
    end: match.end,
    ratio: match.start / Math.max(1, meeting.text.length),
    time: null,
    segmentIndex: null,
  };
}

/** Сжимает волну до count значений: в каждой корзине берём максимум. */
export function downsamplePeaks(peaks: number[], count: number = STORED_PEAKS): number[] {
  if (peaks.length <= count) return peaks.slice();
  const out: number[] = new Array(count).fill(0);
  for (let i = 0; i < peaks.length; i += 1) {
    const bin = Math.min(count - 1, Math.floor((i / peaks.length) * count));
    if (peaks[i] > out[bin]) out[bin] = peaks[i];
  }
  return out;
}

/**
 * «Волна» для встречи без звука: длина каждой реплики (строки текста), от 0 до 1.
 * Это настоящие данные текста, а не рисунок: длинная реплика даёт высокий столбик.
 */
export function textPeaks(text: string, count: number = 120): number[] {
  if (!text.trim()) return [];
  const lines = text.split("\n");
  const total = Math.max(1, text.length);
  const bins: number[] = new Array(count).fill(0);
  let at = 0;
  for (const line of lines) {
    const from = Math.floor((at / total) * count);
    const to = Math.min(count - 1, Math.floor(((at + line.length) / total) * count));
    for (let bin = from; bin <= to; bin += 1) bins[bin] = Math.max(bins[bin], line.trim().length);
    at += line.length + 1;
  }
  const max = Math.max(1, ...bins);
  return bins.map((value) => value / max);
}

/** Название встречи: имя файла без расширения или первые слова текста. */
export function suggestTitle(text: string, fileName: string | null): string {
  if (fileName) {
    const base = fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
    if (base) return base.slice(0, 60);
  }
  const firstLine = text.trim().split("\n")[0] ?? "";
  const words = firstLine.replace(/^[^:]{1,30}:\s*/, "").split(/\s+/).slice(0, 6).join(" ");
  const clean = words.replace(/[.,!?;:]+$/, "");
  return clean ? clean.slice(0, 60) : "Новая встреча";
}
