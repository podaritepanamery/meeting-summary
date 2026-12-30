/** Чистка ответа Whisper: сборка фраз, отсев известных выдумок модели и зацикливаний. */
import type { Segment } from "@/lib/types";

/** Кусок ответа модели. Время в секундах от начала куска звука. */
export type RawChunk = { timestamp: [number, number | null]; text: string };

/**
 * Титры, которые Whisper подставляет на шуме и музыке: он учился на субтитрах к роликам.
 * Убираем, только если отрезок состоит из такой фразы целиком.
 */
const INVENTED =
  /^[\s.,!?…-]*(продолжение следует|субтитры (сделал|делал|создавал|подогнал|подготовил)[^.!?]*|редактор субтитров[^.!?]*(\.[^.!?]{0,3}){0,3}[^.!?]*|корректор [а-яё.\s]+|dimatorzok|спасибо за просмотр|подписывайтесь на (наш |мой )?канал|музыка|аплодисменты|смех)[\s.,!?…-]*$/i;

/** Одно и то же пять раз подряд: модель зациклилась. */
const LOOP = /(\S.{0,80}?)(?:[\s,.!?…]+\1){4,}/giu;

const SENTENCE_END = /[.!?…]["»)]?$/;

/** Фразу собираем не длиннее этого, чтобы метки времени оставались частыми. */
const MAX_PHRASE_SECONDS = 20;

export function toSegments(chunks: RawChunk[], windowStart: number, windowSeconds: number): Segment[] {
  const segments: Segment[] = [];
  let previous = "";
  let repeats = 0;
  let floor = 0;
  for (const chunk of chunks) {
    const text = chunk.text.replace(/\uFFFD/g, "").replace(/\s+/g, " ").replace(LOOP, "$1").trim();
    if (!/[\p{L}\p{N}]/u.test(text) || INVENTED.test(text)) continue;
    repeats = text === previous ? repeats + 1 : 0;
    previous = text;
    if (repeats >= 2) continue;

    // Модель изредка ошибается во времени: держим его внутри куска и не даём идти назад
    const start = Math.min(windowSeconds, Math.max(floor, chunk.timestamp[0] ?? 0));
    const end = Math.min(windowSeconds, Math.max(start, chunk.timestamp[1] ?? windowSeconds));
    floor = end;

    const last = segments.at(-1);
    const from = windowStart + start;
    const to = windowStart + end;
    if (
      last &&
      !SENTENCE_END.test(last.text) &&
      last.end !== null &&
      last.start !== null &&
      from - last.end < 1 &&
      to - last.start <= MAX_PHRASE_SECONDS
    ) {
      last.text = `${last.text} ${text}`;
      last.end = to;
    } else {
      segments.push({ start: from, end: to, speaker: null, text });
    }
  }
  return segments.map((segment) => ({
    ...segment,
    start: Math.round((segment.start ?? 0) * 100) / 100,
    end: Math.round((segment.end ?? 0) * 100) / 100,
  }));
}
