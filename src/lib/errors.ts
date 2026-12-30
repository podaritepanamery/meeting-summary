import type { ApiError } from "./schema";

/**
 * Ошибка, которую можно показать пользователю как есть.
 * message написан для человека, а не для разработчика.
 * Технические подробности в сообщение не попадают и в ответ не уходят.
 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "AppError";
  }

  toBody(): ApiError {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.retryAfter ? { retryAfter: this.retryAfter } : {}),
      },
    };
  }
}

export const errors = {
  emptyText: () =>
    new AppError("empty_text", 400, "Введите текст встречи. Поле пустое."),
  badRequest: () =>
    new AppError("bad_request", 400, "Запрос выглядит неверно. Обновите страницу и попробуйте ещё раз."),
  tooLong: (max: number) =>
    new AppError(
      "text_too_long",
      413,
      `Текст слишком длинный. Максимум ${max.toLocaleString("ru-RU")} символов. Сократите его или разделите на части.`,
    ),
  emptyQuestion: () =>
    new AppError("empty_question", 400, "Введите вопрос. Поле пустое."),
  questionTooLong: (max: number) =>
    new AppError(
      "question_too_long",
      413,
      `Вопрос слишком длинный. Максимум ${max.toLocaleString("ru-RU")} символов. Сократите его.`,
    ),
  rateLimited: (retryAfter: number) =>
    new AppError(
      "rate_limited",
      429,
      `Слишком много запросов. Повторите через ${retryAfter} с.`,
      retryAfter,
    ),
  notConfigured: () =>
    new AppError(
      "not_configured",
      503,
      "Сервис пока не настроен: не задан ключ доступа к языковой модели. Сообщите администратору.",
    ),
  upstreamAuth: () =>
    new AppError(
      "upstream_auth",
      502,
      "Сервис не смог войти в языковую модель. Это ошибка настройки, а не вашего текста. Сообщите администратору.",
    ),
  upstreamBusy: () =>
    new AppError(
      "upstream_busy",
      503,
      "Языковая модель сейчас перегружена. Подождите минуту и повторите запрос. Ваш текст сохранён.",
    ),
  upstreamTimeout: () =>
    new AppError(
      "upstream_timeout",
      504,
      "Модель не ответила вовремя. Повторите запрос. Ваш текст сохранён.",
    ),
  upstreamUnavailable: () =>
    new AppError(
      "upstream_unavailable",
      502,
      "Не удалось связаться с языковой моделью. Повторите запрос чуть позже. Ваш текст сохранён.",
    ),
  refused: () =>
    new AppError(
      "refused",
      422,
      "Модель отказалась обрабатывать этот текст. Проверьте его и попробуйте ещё раз.",
    ),
  /** Человек отменил запрос или закрыл страницу: ответ уже никто не ждёт. */
  cancelled: () => new AppError("cancelled", 499, "Запрос отменён."),
  outputTooLong: () =>
    new AppError(
      "output_too_long",
      422,
      "Ответ модели не поместился целиком. Разделите текст на части и повторите запрос. Ваш текст сохранён.",
    ),
  badOutput: () =>
    new AppError(
      "bad_output",
      502,
      "Не получилось собрать корректный результат. Повторите запрос, обычно со второго раза выходит.",
    ),
  unknown: () =>
    new AppError(
      "internal",
      500,
      "Что-то пошло не так на нашей стороне. Повторите запрос. Ваш текст сохранён.",
    ),
};
