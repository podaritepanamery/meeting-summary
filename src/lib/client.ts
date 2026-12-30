/**
 * Запросы браузера к нашему API. Контракт версии 2. Владелец: оркестратор.
 * Не бросают: сбой приходит как { ok: false } с готовым текстом для пользователя.
 */
import { parseResult } from "./format";
import type { AskAnswer, MeetingResult } from "./schema";

export const NETWORK_MESSAGE = "Нет связи с сервером. Проверьте интернет и повторите запрос. Ваш текст сохранён.";
export const GENERIC_MESSAGE = "Не удалось получить результат. Повторите запрос. Ваш текст сохранён.";

export type ApiOutcome<T> =
  | { ok: true; data: T }
  /** aborted: запрос отменил сам пользователь, показывать ошибку не нужно. */
  | { ok: false; message: string; aborted: boolean };

async function post<T>(
  url: string,
  body: unknown,
  parse: (data: unknown) => T | null,
  signal?: AbortSignal,
): Promise<ApiOutcome<T>> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    // Если сервер ответил не JSON (например, страница ошибки платформы), data будет null
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = (data as { error?: { message?: unknown } } | null)?.error?.message;
      return { ok: false, message: typeof message === "string" ? message : GENERIC_MESSAGE, aborted: false };
    }
    const parsed = parse(data);
    return parsed ? { ok: true, data: parsed } : { ok: false, message: GENERIC_MESSAGE, aborted: false };
  } catch {
    if (signal?.aborted) return { ok: false, message: "", aborted: true };
    return { ok: false, message: NETWORK_MESSAGE, aborted: false };
  }
}

/** Проверка ответа /api/ask на клиенте. */
export function parseAnswer(data: unknown): AskAnswer | null {
  if (typeof data !== "object" || data === null) return null;
  const { found, answer, quote } = data as Record<string, unknown>;
  if (typeof found !== "boolean" || typeof answer !== "string") return null;
  if (quote != null && typeof quote !== "string") return null;
  return { found, answer, quote: (quote as string | null) ?? null };
}

/** POST /api/summarize: резюме, задачи, решения, открытые вопросы. */
export function requestSummary(text: string, signal?: AbortSignal): Promise<ApiOutcome<MeetingResult>> {
  return post("/api/summarize", { text }, parseResult, signal);
}

/** POST /api/ask: ответ на вопрос только по тексту встречи. */
export function requestAnswer(text: string, question: string, signal?: AbortSignal): Promise<ApiOutcome<AskAnswer>> {
  return post("/api/ask", { text, question }, parseAnswer, signal);
}
