import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ZodError } from "zod";
import { AppError, errors } from "./errors";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";
import { MeetingResultSchema, type MeetingResult } from "./schema";

/**
 * Приложение работает только на Claude Haiku 5.5: модель закреплена в коде и не меняется
 * переменными окружения. Для извлечения резюме и задач из текста её достаточно,
 * а стоит она в десятки раз дешевле Opus.
 */
export const DEFAULT_MODEL = "claude-haiku-5-5";

/** Значения, которыми модель иногда «заполняет» пустое поле. Для нас это то же, что null. */
const EMPTY_MARKERS = new Set([
  "",
  "null",
  "none",
  "n/a",
  "-",
  "нет",
  "не указан",
  "не указана",
  "не указано",
  "не назначен",
  "не назначена",
  "не названо",
  "неизвестно",
]);

/** Модель любит длинное и среднее тире. В интерфейсе везде обычный дефис. */
function plainDashes(value: string): string {
  return value.replace(/[\u2013\u2014]/g, "-").trim();
}

function cleanOptional(value: string | null): string | null {
  if (value === null) return null;
  const cleaned = plainDashes(value);
  return EMPTY_MARKERS.has(cleaned.toLowerCase()) ? null : cleaned;
}

/**
 * Страховка поверх схемы: схема гарантирует форму ответа, но не то,
 * что в «ответственном» не лежит заглушка вроде «не указан».
 */
export function normalizeResult(raw: MeetingResult): MeetingResult {
  const summary = plainDashes(raw.summary);
  const tasks = raw.tasks
    .map((task) => ({
      title: plainDashes(task.title),
      assignee: cleanOptional(task.assignee),
      deadline: cleanOptional(task.deadline),
    }))
    .filter((task) => task.title.length > 0);
  return { summary, tasks };
}

/** Переводит любую ошибку SDK и разбора ответа в понятную пользователю. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return errors.upstreamAuth();
  }
  if (error instanceof Anthropic.RateLimitError) return errors.upstreamBusy();
  // Таймаут наследуется от ошибки соединения, поэтому проверяем его раньше.
  if (error instanceof Anthropic.APIConnectionTimeoutError) return errors.upstreamTimeout();
  if (error instanceof Anthropic.APIConnectionError) return errors.upstreamUnavailable();
  if (error instanceof Anthropic.APIError) {
    // 529 это «перегружено», 5xx это сбой на стороне провайдера
    if (error.status === 529 || (error.status !== undefined && error.status >= 500)) {
      return errors.upstreamBusy();
    }
    // 400 тут чаще всего значит «закончились деньги на счёте» или отключённая модель
    if (error.status === 400 || error.status === 404) return errors.upstreamUnavailable();
    return errors.unknown();
  }
  // Ответ пришёл, но не разобрался как JSON или не подошёл под схему
  if (error instanceof SyntaxError || error instanceof ZodError) return errors.badOutput();
  return errors.unknown();
}

type SummarizeOptions = {
  client: Anthropic;
  model?: string;
};

/**
 * Отправляет текст встречи в модель и возвращает резюме и задачи.
 * Все сбои превращаются в AppError с готовым текстом для пользователя.
 */
export async function summarizeMeeting(
  transcript: string,
  { client, model = DEFAULT_MODEL }: SummarizeOptions,
): Promise<MeetingResult> {
  try {
    // Не messages.parse(): он разбирает ответ раньше, чем мы смотрим на stop_reason,
    // и на отказе модели или обрезанном ответе падает общей ошибкой без подробностей.
    const response = await client.messages.create({
      model,
      max_tokens: 16_000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserMessage(transcript) }],
      output_config: {
        effort: "high",
        format: zodOutputFormat(MeetingResultSchema),
      },
    });

    if (response.stop_reason === "refusal") throw errors.refused();
    // Любой другой стоп, кроме нормального завершения, значит, что ответ обрезан или не прошёл схему
    if (response.stop_reason !== "end_turn") throw errors.badOutput();

    return parseModelOutput(response.content);
  } catch (error) {
    throw toAppError(error);
  }
}

/** Достаёт JSON из текстовых блоков ответа и проверяет его по схеме. Блоки thinking пропускаем. */
export function parseModelOutput(content: Anthropic.ContentBlock[]): MeetingResult {
  const text = content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw errors.badOutput();
  }

  const parsed = MeetingResultSchema.safeParse(json);
  if (!parsed.success) throw errors.badOutput();

  const result = normalizeResult(parsed.data);
  if (!result.summary) throw errors.badOutput();
  return result;
}
