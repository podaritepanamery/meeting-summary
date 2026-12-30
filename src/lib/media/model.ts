/** Модель распознавания. Файл лёгкий: его читает и страница, и worker. */

/** Модель по умолчанию. */
export const DEFAULT_ASR_MODEL = "onnx-community/whisper-small";

/** Версии моделей закреплены: чужое обновление репозитория не изменит то, что мы проверили. */
export const MODEL_REVISIONS: Record<string, string> = {
  "onnx-community/whisper-base": "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
  "onnx-community/whisper-small": "36050c46d777d46dc4b5f43f6d90574fc38f8732",
};
