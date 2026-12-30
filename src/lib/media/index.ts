/**
 * Запись в текст: вход для интерфейса. Всё происходит в браузере, запись никуда не отправляется.
 *
 * - Этот файл лёгкий. Библиотеки распознавания (@huggingface/transformers, mediabunny) живут в worker,
 *   а он загружается только при вызове transcribeMedia.
 * - Проверочный режим: в разработке адрес страницы с ?fakeasr запускает ./fake вместо настоящего
 *   распознавания (нужен, чтобы снимать интерфейс без тяжёлых прогонов). В сборке он выключен.
 */
import type { TranscribeHandle, TranscribeOptions, TranscribeOutcome } from "@/lib/types";
import { FAILURE_TEXT } from "./failures";

export { MEDIA_ACCEPT, isMediaFile } from "./formats";
export { DEFAULT_ASR_MODEL } from "./model";

function fakeRequested(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("fakeasr")
  );
}

/** Распознаёт речь из аудио или видео прямо в браузере. Запись никуда не отправляется. */
export function transcribeMedia(file: Blob, options: TranscribeOptions): TranscribeHandle {
  let inner: TranscribeHandle | null = null;
  let resolveCancel: (outcome: TranscribeOutcome) => void = () => {};
  const cancelled = new Promise<TranscribeOutcome>((resolve) => {
    resolveCancel = resolve;
  });
  let stopped = false;

  const work = (async (): Promise<TranscribeOutcome> => {
    const start = fakeRequested() ? (await import("./fake")).fakeTranscribe : (await import("./run")).runInWorker;
    if (stopped) return cancelled;
    inner = start(file, options);
    return inner.done;
  })().catch((error: unknown): TranscribeOutcome => {
    console.error("Распознавание не запустилось", error);
    return { ok: false, code: "model-unavailable", message: FAILURE_TEXT["model-unavailable"] };
  });

  return {
    done: Promise.race([work, cancelled]),
    cancel: () => {
      stopped = true;
      inner?.cancel();
      resolveCancel({ ok: false, code: "cancelled", message: FAILURE_TEXT.cancelled });
    },
  };
}
