import Anthropic from "@anthropic-ai/sdk";
import { errors } from "./errors";
import { createRateLimiter, type RateLimiter } from "./rate-limit";
import { MAX_TRANSCRIPT_CHARS, type MeetingResult } from "./schema";
import { DEFAULT_MODEL, summarizeMeeting, toAppError } from "./summarize";

/** Запас на JSON-обёртку и экранирование: тело больше этого мы даже не разбираем. */
const MAX_BODY_CHARS = MAX_TRANSCRIPT_CHARS * 3;

export type HandlerDeps = {
  /** Возвращает клиент модели. Бросает AppError, если сервис не настроен. */
  getClient: () => Anthropic;
  limiter: RateLimiter;
  model?: string;
  summarize?: typeof summarizeMeeting;
};

function json(body: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

/**
 * Разбирает и проверяет тело запроса. Возвращает текст встречи или бросает AppError.
 * Проверка на пустоту делается и на сервере: клиенту доверять нельзя.
 */
export async function readTranscript(request: Request): Promise<string> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) throw errors.tooLong(MAX_TRANSCRIPT_CHARS);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw errors.badRequest();
  }
  if (typeof body !== "object" || body === null || typeof (body as { text?: unknown }).text !== "string") {
    throw errors.badRequest();
  }

  const text = (body as { text: string }).text.trim();
  if (!text) throw errors.emptyText();
  if (text.length > MAX_TRANSCRIPT_CHARS) throw errors.tooLong(MAX_TRANSCRIPT_CHARS);
  return text;
}

/** Вся логика маршрута POST /api/summarize. Зависимости передаём снаружи, чтобы её можно было тестировать. */
export async function handleSummarize(request: Request, deps: HandlerDeps): Promise<Response> {
  try {
    const text = await readTranscript(request);

    const retryAfter = deps.limiter.check(clientKey(request));
    if (retryAfter > 0) throw errors.rateLimited(retryAfter);

    const run = deps.summarize ?? summarizeMeeting;
    const result: MeetingResult = await run(text, {
      client: deps.getClient(),
      model: deps.model ?? DEFAULT_MODEL,
    });
    return json(result, 200);
  } catch (error) {
    const appError = toAppError(error);
    // В лог пишем только код. Текст встреч может быть конфиденциальным, его не логируем.
    if (appError.status >= 500) console.error(`[summarize] ${appError.code}`);
    return json(
      appError.toBody(),
      appError.status,
      appError.retryAfter ? { "Retry-After": String(appError.retryAfter) } : {},
    );
  }
}

let cachedClient: Anthropic | undefined;

/** Боевой клиент модели. Создаётся один раз на экземпляр сервера. */
export function getAnthropicClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw errors.notConfigured();
  }
  cachedClient ??= new Anthropic({
    // Вместе со ссылкой на повтор укладываемся в maxDuration маршрута (60 с)
    timeout: 28_000,
    maxRetries: 1,
  });
  return cachedClient;
}

export const defaultLimiter = createRateLimiter(10, 60_000);

