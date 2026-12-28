/**
 * Простой лимит запросов: не больше `limit` за окно `windowMs` на один ключ (обычно IP).
 *
 * Ограничение: счётчики лежат в памяти одного экземпляра сервера. На Vercel
 * экземпляров может быть несколько, поэтому это защита от случайного шквала
 * запросов, а не от целенаправленной атаки. Для настоящей защиты нужно общее
 * хранилище (например Upstash Redis).
 */
export type RateLimiter = {
  /** Возвращает 0, если запрос пропускаем, иначе число секунд до следующей попытки. */
  check(key: string, now?: number): number;
};

export function createRateLimiter(limit = 10, windowMs = 60_000): RateLimiter {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key, now = Date.now()) {
      // Чистим устаревшие записи, чтобы карта не росла бесконечно
      if (hits.size > 1000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }

      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return 0;
      }
      if (entry.count >= limit) return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      entry.count += 1;
      return 0;
    },
  };
}
