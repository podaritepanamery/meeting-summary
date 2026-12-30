/** Сообщения между страницей и worker распознавания. */
import type { AsrDevice, MediaErrorCode, TranscribeEvent } from "@/lib/types";

/** Настройки только для проверок. Обычный запуск их не передаёт. */
export type DebugOptions = {
  /** Чем распознавать, минуя автоматический выбор. */
  device?: AsrDevice;
  /** Только разобрать звук: без модели и без текста. */
  decodeOnly?: boolean;
};

export type WorkerRequest = {
  file: Blob;
  model: string;
  language: string;
  debug: DebugOptions;
};

export type WorkerReply =
  /** Код worker загрузился: дальше сбой уже не из-за сети до самого сайта. */
  | { type: "ready" }
  | { type: "event"; event: TranscribeEvent }
  | { type: "done"; duration: number; device: AsrDevice; elapsedMs: number }
  | { type: "failed"; code: MediaErrorCode; message: string };
