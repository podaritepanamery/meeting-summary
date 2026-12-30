/** Сторона страницы: запускает worker, собирает события в итог и умеет его убить. */
import type {
  MediaErrorCode,
  Segment,
  TranscribeHandle,
  TranscribeOptions,
  TranscribeOutcome,
} from "@/lib/types";
import { FAILURE_TEXT } from "./failures";
import { DEFAULT_ASR_MODEL } from "./model";
import type { DebugOptions, WorkerReply, WorkerRequest } from "./protocol";

export function runInWorker(file: Blob, options: TranscribeOptions, debug: DebugOptions = {}): TranscribeHandle {
  const model = options.model ?? DEFAULT_ASR_MODEL;
  const segments: Segment[] = [];
  const peaks: number[] = [];
  let worker: Worker | null = null;
  let ready = false;
  let settled = false;
  let resolveDone: (outcome: TranscribeOutcome) => void = () => {};
  const done = new Promise<TranscribeOutcome>((resolve) => {
    resolveDone = resolve;
  });

  const finish = (outcome: TranscribeOutcome) => {
    if (settled) return;
    settled = true;
    // Вместе с worker освобождается и память модели. Сама модель остаётся в кеше браузера
    worker?.terminate();
    resolveDone(outcome);
  };
  const fail = (code: MediaErrorCode, message: string = FAILURE_TEXT[code]) => finish({ ok: false, code, message });

  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  } catch (error) {
    console.error("Worker распознавания не запустился", error);
    fail("internal");
    return { done, cancel: () => undefined };
  }

  worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    if (settled) return;
    switch (data.type) {
      case "ready":
        ready = true;
        break;
      case "event":
        if (data.event.type === "segment") segments.push(data.event.segment);
        if (data.event.type === "peaks") for (const value of data.event.values) peaks.push(value);
        options.onEvent(data.event);
        break;
      case "failed":
        fail(data.code, data.message);
        break;
      case "done":
        finish({
          ok: true,
          segments,
          duration: data.duration,
          peaks,
          device: data.device,
          model,
          elapsedMs: data.elapsedMs,
        });
    }
  };
  // Код worker не загрузился: чаще всего пропала сеть. После запуска это уже сбой внутри
  worker.onerror = (event) => {
    event.preventDefault();
    console.error("Сбой worker распознавания:", event.message);
    fail(ready ? "internal" : "model-unavailable");
  };
  worker.onmessageerror = () => fail("internal");

  worker.postMessage({ file, model, language: options.language ?? "ru", debug } satisfies WorkerRequest);
  return { done, cancel: () => fail("cancelled") };
}
