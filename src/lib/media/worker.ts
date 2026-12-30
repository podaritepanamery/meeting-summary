/**
 * Worker распознавания: файл → звук → куски → текст. Живёт одну запись, отмена его просто убивает.
 * Тяжёлую библиотеку подключаем, только когда в записи нашлась речь: битый файл, тишина и файл
 * без звука получают ответ сразу, без скачивания модели.
 */
import type { AsrDevice, TranscribeEvent } from "@/lib/types";
import { toSegments } from "./clean";
import { openMedia } from "./decode";
import { MediaFailure } from "./failures";
import type { WorkerReply, WorkerRequest } from "./protocol";
import { TARGET_RATE } from "./resample";
import type { Recognizer } from "./whisper";
import { PeakMeter, speechAfter, WindowCutter, type AudioWindow } from "./windows";

const scope = self as unknown as {
  postMessage: (message: WorkerReply) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

/** Какую часть общего хода занимает модель: скачать или достать из кеша. */
const MODEL_SHARE = { download: 0.2, cached: 0.05 };

/** Сколько речи должно остаться после последней фразы, чтобы слушать конец куска ещё раз. */
const UNHEARD_SECONDS = 0.25;

function emit(event: TranscribeEvent): void {
  scope.postMessage({ type: "event", event });
}

/** Ход работы: не убывает и не засыпает страницу сообщениями. */
class Progress {
  private value = 0;
  private sentAt = 0;
  private base = 0;

  model(share: number, cached: boolean): void {
    this.report("model", share * (cached ? MODEL_SHARE.cached : MODEL_SHARE.download), null, share >= 1);
  }

  modelReady(): void {
    this.base = this.value;
  }

  audio(share: number, eta: number | null, force: boolean): void {
    this.report("audio", this.base + (1 - this.base) * share, eta, force);
  }

  private report(phase: "model" | "audio", value: number, etaSeconds: number | null, force: boolean): void {
    const now = performance.now();
    if (!force && now - this.sentAt < 100) return;
    this.sentAt = now;
    this.value = Math.max(this.value, Math.min(1, value));
    emit({ type: "progress", phase, progress: this.value, etaSeconds });
  }
}

type Adapter = { info?: { isFallbackAdapter?: boolean }; isFallbackAdapter?: boolean };

async function pickDevice(): Promise<AsrDevice> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<Adapter | null> } }).gpu;
  if (!gpu) return "wasm";
  try {
    const adapter = await gpu.requestAdapter();
    // Программная видеокарта медленнее, чем WASM
    if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return "wasm";
    return "webgpu";
  } catch {
    return "wasm";
  }
}

async function run({ file, model, language, debug }: WorkerRequest): Promise<void> {
  const media = await openMedia(file);
  let device = debug.device ?? (await pickDevice());
  emit({ type: "info", duration: media.duration, hasVideo: media.hasVideo, device, model });

  const progress = new Progress();
  const cutter = new WindowCutter();
  const meter = new PeakMeter();
  let recognizer: Recognizer | null = null;
  let peaksSent = 0;
  let segmentCount = 0;
  let audioStartedAt = performance.now();
  let speechSeconds = 0;

  const sendPeaks = (values: number[]) => {
    if (values.length === 0) return;
    emit({ type: "peaks", offset: peaksSent, values });
    peaksSent += values.length;
  };

  const total = () => Math.max(media.duration, cutter.received, 0.001);

  const report = (seconds: number, force: boolean) => {
    const share = Math.min(1, seconds / total());
    const elapsed = (performance.now() - audioStartedAt) / 1000;
    // Первые секунды уходят на прогрев, по ним остаток не оценить
    const eta = speechSeconds > 0 && share > 0 ? Math.ceil((elapsed / share) * (1 - share)) : null;
    progress.audio(share, eta, force);
  };

  const handle = async (window: AudioWindow) => {
    if (window.audio && !debug.decodeOnly) {
      if (!recognizer) {
        progress.model(0, true);
        const { Recognizer } = await import("./whisper");
        recognizer = await Recognizer.load(model, language, device, (share, cached) => progress.model(share, cached));
        device = recognizer.device;
        progress.modelReady();
        audioStartedAt = performance.now();
      }
      const chunks = await recognizer.transcribe(window.audio, (seconds) => report(window.start + seconds, false));
      device = recognizer.device;
      const seconds = window.audio.length / TARGET_RATE;
      speechSeconds += seconds;

      // Whisper иногда бросает кусок на полуслове. Тогда последнюю фразу и всё, что после неё, слушаем ещё раз
      // в начале следующего куска: так слова не теряются, а фраза остаётся целой
      let resumeAt: number | null = null;
      const last = chunks.at(-1);
      const heard = last?.timestamp[1] ?? null;
      if (last && heard !== null && speechAfter(window.audio, heard) >= UNHEARD_SECONDS) {
        const enough = Math.min(5, seconds / 2);
        if (last.timestamp[0] >= enough) {
          chunks.pop();
          resumeAt = window.start + last.timestamp[0];
        } else if (heard >= enough) {
          resumeAt = window.start + heard;
        }
      }

      for (const segment of toSegments(chunks, window.start, seconds)) {
        segmentCount += 1;
        emit({ type: "segment", segment });
      }
      if (resumeAt !== null) {
        cutter.rewindTo(resumeAt);
        report(resumeAt, true);
        return;
      }
    }
    report(window.end, true);
  };

  /** Волну отдаём порциями по секундам, а не на каждый блок в 20 мс. */
  let pending: number[] = [];
  for await (const block of media.samples()) {
    pending.push(...meter.push(block));
    if (pending.length >= 25) {
      sendPeaks(pending);
      pending = [];
    }
    for (const window of cutter.push(block)) await handle(window);
  }
  sendPeaks([...pending, ...meter.finish()]);
  const duration = cutter.received;
  for (const window of cutter.finish()) await handle(window);

  if (duration === 0) throw new MediaFailure("broken-file");
  if (segmentCount === 0 && !debug.decodeOnly) throw new MediaFailure("silence");
  // Длительность в файле бывает чуть больше, чем вышло звука: ход всё равно доводим до конца
  progress.audio(1, 0, true);
  scope.postMessage({ type: "done", duration, device, elapsedMs: Math.round(performance.now() - audioStartedAt) });
}

scope.onmessage = ({ data }) => {
  run(data).catch((error: unknown) => {
    const failure = error instanceof MediaFailure ? error : new MediaFailure("internal", undefined, { cause: error });
    // Причина нужна разработчику, текста встречи в ней нет
    console.warn("Распознавание остановлено:", failure.code, failure.cause ?? "");
    scope.postMessage({ type: "failed", code: failure.code, message: failure.message });
  });
};

scope.postMessage({ type: "ready" });
