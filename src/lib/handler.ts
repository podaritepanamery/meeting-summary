import Anthropic from "@anthropic-ai/sdk";
import { errors } from "./errors";
import { createRateLimiter, type RateLimiter } from "./rate-limit";
import { MAX_TRANSCRIPT_CHARS } from "./schema";
import { DEFAULT_MODEL, modelTimeoutMs, summarizeMeeting, toAppError } from "./summarize";

/** Запас на JSON-обёртку и экранирование: тело больше этого мы даже не разбираем. */
const MAX_BODY_CHARS = MAX_TRANSCRIPT_CHARS * 3;

/** Общие зависимости маршрутов, которые ходят в модель. */
export type ModelRouteDeps = {
  /** Возвращает клиент модели. Бросает AppError, если сервис не настроен. */
  getClient: () => Anthropic;
  limiter: RateLimiter;
  model?: string;
};

export type HandlerDeps = ModelRouteDeps & {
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

/** Читает тело запроса как JSON-объект или бросает AppError. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) throw errors.tooLong(MAX_TRANSCRIPT_CHARS);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw errors.badRequest();
  }
  if (typeof body !== "object" || body === null) throw errors.badRequest();
  return body as Record<string, unknown>;
}

/**
 * Проверяет текст встречи из тела запроса. Возвращает обрезанный по краям текст или бросает AppError.
 * Проверка на пустоту и длину делается и на сервере: клиенту доверять нельзя.
 */
export function checkTranscript(value: unknown): string {
  if (typeof value !== "string") throw errors.badRequest();
  const text = value.trim();
  if (!text) throw errors.emptyText();
  if (text.length > MAX_TRANSCRIPT_CHARS) throw errors.tooLong(MAX_TRANSCRIPT_CHARS);
  return text;
}

/** Один запрос с этого адреса. Лимит исчерпан: AppError со временем ожидания. */
export function takeSlot(request: Request, limiter: RateLimiter): void {
  const retryAfter = limiter.check(clientKey(request));
  if (retryAfter > 0) throw errors.rateLimited(retryAfter);
}

/** Выполняет работу маршрута и отдаёт JSON. Любой сбой становится понятной ошибкой без подробностей. */
export async function respond(label: string, work: () => Promise<unknown>): Promise<Response> {
  try {
    return json(await work(), 200);
  } catch (error) {
    const appError = toAppError(error);
    // В лог пишем только код. Текст встреч может быть конфиденциальным, его не логируем.
    if (appError.status >= 500) console.error(`[${label}] ${appError.code}`);
    return json(
      appError.toBody(),
      appError.status,
      appError.retryAfter ? { "Retry-After": String(appError.retryAfter) } : {},
    );
  }
}

/** Вся логика маршрута POST /api/summarize. Зависимости передаём снаружи, чтобы её можно было тестировать. */
export function handleSummarize(request: Request, deps: HandlerDeps): Promise<Response> {
  return respond("summarize", async () => {
    const text = checkTranscript((await readJsonObject(request)).text);
    takeSlot(request, deps.limiter);
    const run = deps.summarize ?? summarizeMeeting;
    return run(text, { client: deps.getClient(), model: deps.model ?? DEFAULT_MODEL, signal: request.signal });
  });
}

let cachedClient: Anthropic | undefined;

/** Боевой клиент модели. Создаётся один раз на экземпляр сервера. */
export function getAnthropicClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw errors.notConfigured();
  }
  cachedClient ??= new Anthropic({
    // Точный срок под длину текста задаёт callModel, здесь верхняя граница.
    // Две попытки вместе укладываются в maxDuration маршрутов (300 с)
    timeout: modelTimeoutMs(MAX_TRANSCRIPT_CHARS),
    maxRetries: 1,
  });
  return cachedClient;
}

/** Один лимит на резюме и вопросы: 10 запросов в минуту с одного адреса. */
export const defaultLimiter = createRateLimiter(10, 60_000);
