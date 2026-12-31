/** Сбои распознавания: код (MediaErrorCode) и готовый русский текст для пользователя. */
import { MAX_MEDIA_SECONDS } from "@/lib/limits";
import type { MediaErrorCode } from "@/lib/types";

export const FAILURE_TEXT: Record<MediaErrorCode, string> = {
  cancelled: "Распознавание отменено.",
  unsupported: "Этот тип файла не поддерживается. Подойдут mp3, m4a, wav, ogg, webm, mp4 и mov.",
  "broken-file":
    "Файл не читается: похоже, он повреждён или сохранён не до конца. Попробуйте другую копию записи.",
  "no-audio": "В этом файле нет звуковой дорожки. Выберите запись со звуком.",
  silence: "В записи не слышно речи. Проверьте, что при записи работал микрофон, или выберите другой файл.",
  "too-long": `Запись длиннее ${MAX_MEDIA_SECONDS / 3600} часов. Разделите её на части и загрузите по одной.`,
  "model-unavailable":
    "Не удалось скачать модель распознавания. Проверьте интернет и попробуйте ещё раз. Запись никуда не отправлялась.",
  internal:
    "Не получилось распознать запись: браузеру не хватило памяти или произошёл сбой. Закройте лишние вкладки и попробуйте ещё раз.",
};

export class MediaFailure extends Error {
  readonly code: MediaErrorCode;

  constructor(code: MediaErrorCode, message: string = FAILURE_TEXT[code], options?: ErrorOptions) {
    super(message, options);
    this.name = "MediaFailure";
    this.code = code;
  }
}
