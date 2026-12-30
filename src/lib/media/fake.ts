/**
 * Поддельное распознавание только для проверки интерфейса в разработке (адрес с ?fakeasr).
 * Выдаёт те же события, что настоящее, по заранее записанному короткому разговору.
 * В сборке для пользователей не используется. Владелец: оркестратор.
 *
 * ?fakeasr        обычный ход, около 8 секунд
 * ?fakeasr=slow   медленный ход, около 60 секунд (удобно снимать экран распознавания)
 * ?fakeasr=error  сбой «в файле нет звука»
 */
import { PEAKS_PER_SECOND } from "@/lib/limits";
import type { Segment, TranscribeHandle, TranscribeOptions, TranscribeOutcome } from "@/lib/types";

const LINES: [number, number, string][] = [
  [0.0, 9.6, "Добрый день, коллеги. Сегодня обсуждаем запуск нового личного кабинета. Показ для клиентов назначен на двадцатое января, дата уже согласована."],
  [10.2, 19.0, "По серверной части почти всё готово. Осталось доделать выгрузку отчётов. Возьму это на себя и закончу до среды."],
  [19.6, 21.4, "Хорошо. Что с дизайном?"],
  [22.0, 27.5, "Макеты готовы, но на телефоне съезжает меню. Исправлю до вторника."],
  [28.1, 36.4, "Решили, что старый кабинет отключаем только после показа. Ещё нужно предупредить поддержку о запуске."],
  [37.0, 39.8, "Я напишу поддержке завтра утром."],
  [40.4, 49.5, "Отлично. Цены на новый тариф сегодня не обсуждаем, вернёмся к ним на следующей неделе. Всем спасибо."],
];
const DURATION = 50;

export function fakeTranscribe(_file: Blob, { onEvent }: TranscribeOptions): TranscribeHandle {
  const mode = new URLSearchParams(window.location.search).get("fakeasr") ?? "";
  const totalMs = mode === "slow" ? 60_000 : 8_000;
  const started = performance.now();
  let timer = 0;
  let finish: (outcome: TranscribeOutcome) => void = () => {};
  const done = new Promise<TranscribeOutcome>((resolve) => {
    finish = resolve;
  });

  // Волна: громче там, где идёт речь, тише в паузах между репликами
  const peaks: number[] = [];
  for (let i = 0; i < DURATION * PEAKS_PER_SECOND; i += 1) {
    const t = i / PEAKS_PER_SECOND;
    const speaking = LINES.some(([from, to]) => t >= from && t <= to);
    peaks.push(speaking ? 0.35 + 0.6 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.31)) : 0.03);
  }

  if (mode === "error") {
    timer = window.setTimeout(
      () => finish({ ok: false, code: "no-audio", message: "В этом файле нет звуковой дорожки. Выберите запись со звуком." }),
      600,
    );
    return { done, cancel: () => window.clearTimeout(timer) };
  }

  onEvent({ type: "info", duration: DURATION, hasVideo: false, device: "wasm", model: "fake" });
  const segments: Segment[] = [];
  let sentPeaks = 0;
  let sentLines = 0;

  timer = window.setInterval(() => {
    const share = Math.min(1, (performance.now() - started) / totalMs);
    // Первые 20 % времени: «скачивается модель», дальше распознавание
    if (share < 0.2) {
      onEvent({ type: "progress", phase: "model", progress: share, etaSeconds: null });
      return;
    }
    const audioShare = (share - 0.2) / 0.8;
    const upTo = Math.floor(audioShare * peaks.length);
    if (upTo > sentPeaks) {
      onEvent({ type: "peaks", offset: sentPeaks, values: peaks.slice(sentPeaks, upTo) });
      sentPeaks = upTo;
    }
    while (sentLines < LINES.length && LINES[sentLines][1] <= audioShare * DURATION) {
      const [start, end, text] = LINES[sentLines];
      const segment: Segment = { start, end, speaker: null, text };
      segments.push(segment);
      onEvent({ type: "segment", segment });
      sentLines += 1;
    }
    onEvent({
      type: "progress",
      phase: "audio",
      progress: share,
      etaSeconds: Math.ceil(((1 - share) * totalMs) / 1000),
    });
    if (share >= 1) {
      window.clearInterval(timer);
      finish({ ok: true, segments, duration: DURATION, peaks, device: "wasm", model: "fake", elapsedMs: totalMs });
    }
  }, 120);

  return {
    done,
    cancel: () => {
      window.clearInterval(timer);
      finish({ ok: false, code: "cancelled", message: "Распознавание отменено." });
    },
  };
}
