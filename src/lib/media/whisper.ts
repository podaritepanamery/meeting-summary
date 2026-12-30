/** Запуск Whisper в браузере: скачивание модели, WebGPU с запасным путём на WASM, распознавание куска. */
import {
  env,
  ModelRegistry,
  pipeline,
  WhisperTextStreamer,
  type AutomaticSpeechRecognitionPipeline,
} from "@huggingface/transformers";
import type { AsrDevice } from "@/lib/types";
import type { RawChunk } from "./clean";
import { MediaFailure } from "./failures";
import { MODEL_REVISIONS } from "./model";
import { TARGET_RATE } from "./resample";

/** Если сервер с моделью не ответил за это время, считаем, что сети до него нет. */
const RESPONSE_TIMEOUT_MS = 30_000;

/**
 * Веса в 4 бита: на наших записях ошибок столько же, сколько у 16-битных, а качать 299 МБ вместо 410.
 * Набор один для видеокарты и процессора, поэтому переход на WASM ничего не скачивает заново.
 */
const WEIGHTS = "q4" as const;

// Файлы движка и так лежат в обычном кеше браузера, вторая копия на 28 МБ не нужна
env.useWasmCache = false;

let networkFailed = false;

/** Файлы движка лежат у нас на сайте, а не на чужом CDN. */
function useOwnEngine(device: AsrDevice): void {
  const wasm = env.backends.onnx.wasm;
  if (!wasm) return;
  wasm.wasmPaths =
    device === "webgpu"
      ? {
          mjs: new URL("onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs", import.meta.url).href,
          wasm: new URL("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm", import.meta.url).href,
        }
      : {
          mjs: new URL("onnxruntime-web/ort-wasm-simd-threaded.mjs", import.meta.url).href,
          wasm: new URL("onnxruntime-web/ort-wasm-simd-threaded.wasm", import.meta.url).href,
        };
}

env.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESPONSE_TIMEOUT_MS);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    if (response.status >= 500 || response.status === 429 || response.status === 403) networkFailed = true;
    return response;
  } catch (error) {
    networkFailed = true;
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

function isNetworkError(error: unknown): boolean {
  return (
    networkFailed ||
    !navigator.onLine ||
    (error instanceof Error && /failed to fetch|network ?error|load failed|dynamically imported/i.test(error.message))
  );
}

export class Recognizer {
  private constructor(
    private pipe: AutomaticSpeechRecognitionPipeline,
    private readonly model: string,
    private readonly language: string,
    /** Чем распознаём на самом деле. */
    public device: AsrDevice,
  ) {}

  static async load(
    model: string,
    language: string,
    device: AsrDevice,
    onProgress: (share: number, cached: boolean) => void,
  ): Promise<Recognizer> {
    try {
      const pipe = await loadPipeline(model, device, onProgress);
      return new Recognizer(pipe, model, language, device);
    } catch (error) {
      if (isNetworkError(error)) throw new MediaFailure("model-unavailable", undefined, { cause: error });
      if (device === "wasm") throw new MediaFailure("internal", undefined, { cause: error });
      // Видеокарта есть, но модель на ней не запустилась
      console.warn("WebGPU не подошёл, распознаём на процессоре.", error);
      return Recognizer.load(model, language, "wasm", onProgress);
    }
  }

  /** Распознаёт кусок не длиннее 30 секунд. onTime: до какой секунды куска модель уже дошла. */
  async transcribe(audio: Float32Array, onTime: (seconds: number) => void): Promise<RawChunk[]> {
    try {
      return await this.run(audio, onTime);
    } catch (error) {
      if (this.device === "wasm") throw new MediaFailure("internal", undefined, { cause: error });
      // Видеокарта отвалилась на ходу: продолжаем с того же куска на процессоре
      console.warn("Сбой WebGPU, продолжаем на процессоре.", error);
      await this.pipe.dispose().catch(() => undefined);
      const next = await Recognizer.load(this.model, this.language, "wasm", () => undefined);
      this.pipe = next.pipe;
      this.device = "wasm";
      return this.run(audio, onTime);
    }
  }

  private async run(audio: Float32Array, onTime: (seconds: number) => void): Promise<RawChunk[]> {
    const streamer = new WhisperTextStreamer(this.pipe.tokenizer as never, {
      skip_prompt: true,
      callback_function: () => undefined,
      on_chunk_start: onTime,
      on_chunk_end: onTime,
    });
    const output = await this.pipe(audio, {
      language: this.language,
      task: "transcribe",
      return_timestamps: true,
      // Предел токенов заодно выключает повторный проход по тишине в конце куска
      max_new_tokens: Math.min(440, 40 + Math.ceil((audio.length / TARGET_RATE) * 14)),
      streamer,
    } as never);
    const result = (Array.isArray(output) ? output[0] : output) as unknown as { text: string; chunks?: RawChunk[] };
    return result.chunks ?? [{ timestamp: [0, null], text: result.text }];
  }
}

async function loadPipeline(
  model: string,
  device: AsrDevice,
  onProgress: (share: number, cached: boolean) => void,
): Promise<AutomaticSpeechRecognitionPipeline> {
  networkFailed = false;
  useOwnEngine(device);
  const options = { device, dtype: WEIGHTS, revision: MODEL_REVISIONS[model] ?? "main" };
  const cached = await ModelRegistry.is_pipeline_cached("automatic-speech-recognition", model, options).catch(
    () => false,
  );
  return pipeline("automatic-speech-recognition", model, {
    ...options,
    progress_callback: (info) => {
      if (info.status === "progress_total" && info.total > 0) onProgress(info.loaded / info.total, cached);
    },
  });
}

