import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ZodError, type ZodType } from "zod";
import { AppError, errors } from "./errors";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";
import { createQuoteVerifier } from "./quote";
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
export function plainDashes(value: string): string {
  return value.replace(/[\u2013\u2014]/g, "-").trim();
}

function cleanOptional(value: string | null): string | null {
  if (value === null) return null;
  const cleaned = plainDashes(value);
  return EMPTY_MARKERS.has(cleaned.toLowerCase()) ? null : cleaned;
}

/**
 * Проверка цитат по тексту встречи: выдуманная или слишком длинная цитата становится null.
 * Одна функция на весь ответ, чтобы длинный текст разбирался один раз.
 */
export function quoteCleaner(transcript: string): (value: string | null) => string | null {
  const verify = createQuoteVerifier(transcript);
  return (value) => {
    const found = verify(value);
    return found === null ? null : plainDashes(found);
  };
}

/**
 * Страховка поверх схемы: схема гарантирует форму ответа, но не то,
 * что в «ответственном» не лежит заглушка вроде «не указан», а цитата есть в тексте.
 */
export function normalizeResult(raw: MeetingResult, transcript: string): MeetingResult {
  const quoteOf = quoteCleaner(transcript);
  const summary = plainDashes(raw.summary);
  const tasks = raw.tasks
    .map((task) => ({
      title: plainDashes(task.title),
      assignee: cleanOptional(task.assignee),
      deadline: cleanOptional(task.deadline),
      quote: quoteOf(task.quote),
    }))
    .filter((task) => task.title.length > 0);
  const notes = (list: { text: string; quote: string | null }[]) =>
    list
      .map((item) => ({ text: plainDashes(item.text), quote: quoteOf(item.quote) }))
      .filter((item) => item.text.length > 0);
  return { summary, tasks, decisions: notes(raw.decisions), questions: notes(raw.questions) };
}

/** Переводит любую ошибку SDK и разбора ответа в понятную пользователю. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof Anthropic.APIUserAbortError) return errors.cancelled();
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

export type ModelOptions = {
  client: Anthropic;
  model?: string;
  /** Обрывает запрос к модели, когда человек нажал «Отменить» или ушёл: за ненужный ответ не платим. */
  signal?: AbortSignal;
};

/**
 * Сколько ждём один ответ модели: чем длиннее текст, тем дольше.
 * SDK повторяет запрос один раз, и две попытки на самом длинном тексте
 * должны уложиться в maxDuration маршрутов (300 с).
 */
export function modelTimeoutMs(chars: number): number {
  return Math.min(140_000, 45_000 + Math.round(chars * 0.475));
}

/**
 * Один запрос к модели с ответом по схеме. Общий путь для итогов и для вопроса.
 * Все сбои превращаются в AppError с готовым текстом для пользователя.
 */
export async function callModel<T>(
  request: { system: string; message: string; schema: ZodType<T>; maxTokens: number },
  { client, model = DEFAULT_MODEL, signal }: ModelOptions,
): Promise<T> {
  try {
    // Не messages.parse(): он разбирает ответ раньше, чем мы смотрим на stop_reason,
    // и на отказе модели или обрезанном ответе падает общей ошибкой без подробностей.
    const response = await client.messages.create(
      {
        model,
        max_tokens: request.maxTokens,
        system: request.system,
        messages: [{ role: "user", content: request.message }],
        output_config: {
          effort: "high",
          format: zodOutputFormat(request.schema),
        },
      },
      { timeout: modelTimeoutMs(request.message.length), signal },
    );

    if (response.stop_reason === "refusal") throw errors.refused();
    // Повтор тут не поможет: ответ упёрся в предел длины
    if (response.stop_reason === "max_tokens") throw errors.outputTooLong();
    // Любой другой стоп, кроме нормального завершения, значит, что ответ обрезан или не прошёл схему
    if (response.stop_reason !== "end_turn") throw errors.badOutput();

    return parseModelOutput(response.content, request.schema);
  } catch (error) {
    throw toAppError(error);
  }
}

/** Достаёт JSON из текстовых блоков ответа и проверяет его по схеме. Блоки thinking пропускаем. */
function parseModelOutput<T>(content: Anthropic.ContentBlock[], schema: ZodType<T>): T {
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

  const parsed = schema.safeParse(json);
  if (!parsed.success) throw errors.badOutput();
  return parsed.data;
}

/** Отправляет текст встречи в модель и возвращает резюме, задачи, решения и открытые вопросы. */
export async function summarizeMeeting(transcript: string, options: ModelOptions): Promise<MeetingResult> {
  const raw = await callModel(
    {
      system: SYSTEM_PROMPT,
      message: buildUserMessage(transcript),
      schema: MeetingResultSchema,
      // С запасом на размышления модели и на длинный список пунктов трёхчасовой встречи
      maxTokens: 32_000,
    },
    options,
  );
  const result = normalizeResult(raw, transcript);
  if (!result.summary) throw errors.badOutput();
  return result;
}
