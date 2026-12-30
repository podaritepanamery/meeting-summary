/**
 * Файлы с текстом встречи: txt, md, vtt, srt (субтитры Zoom, Google Meet, Teams).
 * Из vtt и srt сохраняются время и имена говорящих.
 */
import { segmentsToText } from "./transcript";
import type { ImportOutcome, Segment, TextFormat } from "@/lib/types";

/** Значение атрибута accept для выбора файла с текстом. */
export const TEXT_ACCEPT = ".txt,.md,.vtt,.srt,text/plain,text/markdown,text/vtt";

/** Больше этого текстовый файл встречи не бывает: не читаем, чтобы не вешать страницу. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** До какой длины склеиваем соседние реплики одного человека: длиннее, и по цитате не найти время. */
const MAX_MERGED_CHARS = 400;

/** Похоже ли это на файл с текстом (по расширению и типу). Содержимое не читает. */
export function isTextFile(file: { name: string; type: string }): boolean {
  return /\.(txt|md|markdown|vtt|srt)$/i.test(file.name) || file.type.startsWith("text/");
}

const SUPPORTED = "Можно загрузить txt, md, vtt или srt.";

function formatOf(name: string): TextFormat | null {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  if (extension === "markdown") return "md";
  return extension === "txt" || extension === "md" || extension === "vtt" || extension === "srt"
    ? extension
    : null;
}

function fail(message: string): ImportOutcome {
  return { ok: false, message };
}

const TIME = String.raw`(?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?`;
const TIMING = new RegExp(String.raw`^\s*(${TIME})\s*-->\s*(${TIME})`);

function seconds(stamp: string): number {
  return stamp
    .replace(",", ".")
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0);
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
  lrm: "",
  rlm: "",
};

/** Убирает теги оформления. Теги <v Имя> разбираются раньше. */
function clean(text: string): string {
  return text
    .replace(/<\/?(?:v|c|i|b|u|lang|ruby|rt|font|span)\b[^>]*>/gi, "")
    .replace(/<\d[\d:.]*>/g, "")
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp|lrm|rlm);/g, (_, name: string) => ENTITIES[name])
    .replace(/\s+/g, " ")
    .trim();
}

/** "Имя: слова". Имя: до пяти слов с заглавной буквы (или гость с номером), без знаков препинания. */
const NAMED =
  /^(\p{Lu}[\p{L}\p{M}\d'’.\-]*(?: (?:[\p{Lu}\d(][\p{L}\p{M}\d'’.\-()]*|de|van|von)){0,4}(?: \([^()]{1,30}\))?):\s+(.*)$/u;

type Piece = { speaker: string | null; text: string };

function pieces(lines: string[]): Piece[] {
  const out: Piece[] = [];
  // Teams и стандарт WebVTT: <v Имя>слова</v>, в одной реплике может быть несколько голосов.
  const joined = lines.join("\n");
  if (/<v[\s.]/i.test(joined)) {
    const parts = joined.split(/<v(?:\.[^\s>]+)*\s+([^>]*)>/i);
    const before = clean(parts[0]);
    if (before) out.push({ speaker: null, text: before });
    for (let i = 1; i < parts.length; i += 2) {
      const text = clean(parts[i + 1] ?? "");
      if (text) out.push({ speaker: clean(parts[i]) || null, text });
    }
    return out;
  }
  // Zoom и Meet: "Имя: слова" в начале строки; строки без имени продолжают предыдущую.
  for (const line of lines) {
    const text = clean(line);
    if (!text) continue;
    const named = NAMED.exec(text);
    if (named) out.push({ speaker: named[1], text: named[2] });
    else if (out.length > 0) out[out.length - 1].text = `${out[out.length - 1].text} ${text}`.trim();
    else out.push({ speaker: null, text });
  }
  return out.filter((piece) => piece.text);
}

function parseCues(content: string): Segment[] {
  const lines = content.split("\n");
  const segments: Segment[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const timing = TIMING.exec(lines[i]);
    if (!timing) continue;
    const body: string[] = [];
    while (i + 1 < lines.length && lines[i + 1].trim() && !TIMING.test(lines[i + 1])) {
      i += 1;
      body.push(lines[i]);
    }
    // Нет пустой строки между репликами: номер следующей попал в текст этой.
    if (i + 1 < lines.length && TIMING.test(lines[i + 1]) && /^\s*\d+\s*$/.test(body.at(-1) ?? "")) body.pop();
    const start = seconds(timing[1]);
    const end = seconds(timing[2]);
    for (const piece of pieces(body)) segments.push({ start, end, ...piece });
  }
  return segments;
}

function mergeSpeakers(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    const last = out.at(-1);
    if (
      last &&
      segment.speaker !== null &&
      last.speaker === segment.speaker &&
      last.text.length + segment.text.length < MAX_MERGED_CHARS
    ) {
      last.text = `${last.text} ${segment.text}`;
      last.end = segment.end;
    } else {
      out.push({ ...segment });
    }
  }
  return out;
}

/** Разбирает содержимое файла. Для vtt и srt сохраняет время и имена в отрезках. */
export function parseTextFile(name: string, content: string): ImportOutcome {
  const format = formatOf(name);
  if (!format) return fail(`Файл «${name}» не подходит: такой тип не читается. ${SUPPORTED}`);
  if (content.includes("\u0000")) {
    return fail(`В файле «${name}» не текст, а двоичные данные. ${SUPPORTED}`);
  }
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return fail(`Файл «${name}» пустой. Выберите файл с текстом встречи.`);

  if (format === "txt" || format === "md") {
    return { ok: true, format, text: normalized.trim(), segments: null, duration: null };
  }

  const segments = mergeSpeakers(parseCues(normalized));
  if (segments.length === 0) {
    return fail(
      `В файле «${name}» не нашлось реплик с метками времени. Проверьте, что это субтитры vtt или srt, или сохраните его как txt.`,
    );
  }
  const duration = segments.reduce((max, s) => Math.max(max, s.end ?? s.start ?? 0), 0);
  return { ok: true, format, text: segmentsToText(segments), segments, duration };
}

/** UTF-8, UTF-16 с меткой или Windows-1251 (так до сих пор сохраняют часть программ в Windows). */
function decode(buffer: ArrayBuffer): string {
  const [a, b] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(buffer);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1251").decode(buffer);
  }
}

/** Читает файл и разбирает его. Не бросает: непонятный файл приходит как { ok: false } с текстом для пользователя. */
export async function importTextFile(file: File): Promise<ImportOutcome> {
  // Неизвестный тип отклоняем, не читая: это может быть гигабайтное видео.
  if (!formatOf(file.name)) return parseTextFile(file.name, "");
  if (file.size > MAX_FILE_BYTES) {
    return fail(`Файл «${file.name}» больше 5 МБ: для текста встречи это слишком много. Разделите его на части.`);
  }
  try {
    return parseTextFile(file.name, decode(await file.arrayBuffer()));
  } catch {
    return fail("Не удалось прочитать файл. Попробуйте выбрать его ещё раз.");
  }
}
