/**
 * Запись с микрофона и, по желанию, звука вкладки. Без интерфейса.
 * Всё остаётся в браузере: куски записи копятся в памяти и собираются в один файл.
 */
import type {
  Recorder,
  RecorderErrorCode,
  RecorderSource,
  RecorderState,
  Recording,
  StartRecordingOutcome,
} from "@/lib/types";

/** Первый поддерживаемый из списка записывается. */
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];

/** Речи хватает, а три часа занимают в памяти около 65 МБ. */
const BITS_PER_SECOND = 48_000;

const CHUNK_MS = 5_000;

const MESSAGES = {
  unsupported:
    "Этот браузер не умеет записывать звук. Откройте страницу в свежем Chrome, Edge, Firefox или Safari по защищённому адресу (https) или загрузите готовую запись файлом.",
  tabUnsupported:
    "Этот браузер не умеет записывать звук вкладки. Запишите только микрофон или откройте страницу в Chrome или Edge на компьютере.",
  denied:
    "Нет доступа к микрофону. Разрешите его в настройках сайта (значок слева от адреса) и в настройках системы, затем нажмите запись ещё раз.",
  noDevice: "Микрофон не найден. Подключите его или выберите в настройках системы, затем нажмите запись ещё раз.",
  busy: "Микрофон не отвечает: возможно, его заняла другая программа. Закройте её и нажмите запись ещё раз.",
  tabNoAudio:
    "Звук вкладки не получен. Нажмите запись ещё раз, выберите вкладку со звонком и включите «Поделиться звуком вкладки».",
  internal: "Не удалось начать запись. Обновите страницу и нажмите запись ещё раз.",
} as const;

function fail(code: RecorderErrorCode, message: string): StartRecordingOutcome {
  return { ok: false, code, message };
}

/** Что умеет этот браузер. tab: можно добавить звук вкладки (getDisplayMedia со звуком). Вызывать только в браузере. */
export function recorderSupport(): { mic: boolean; tab: boolean } {
  const devices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  const mic =
    typeof devices?.getUserMedia === "function" &&
    typeof MediaRecorder !== "undefined" &&
    typeof AudioContext !== "undefined";
  // Наличие getDisplayMedia ничего не говорит о звуке: Safari и Firefox отдают только картинку.
  // Звук вкладки есть в настольных браузерах на Chromium, а только у них есть userAgentData.
  const agent = (typeof navigator === "undefined" ? undefined : navigator) as
    | (Navigator & { userAgentData?: { mobile: boolean } })
    | undefined;
  const tab = mic && typeof devices?.getDisplayMedia === "function" && agent?.userAgentData?.mobile === false;
  return { mic, tab };
}

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/** Выбор вкладки. null: отменили или выбрали без звука. */
async function captureTab(): Promise<MediaStream | null> {
  const Controller = (globalThis as { CaptureController?: new () => { setFocusBehavior(value: string): void } })
    .CaptureController;
  const controller = Controller ? new Controller() : undefined;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      // Без video браузер не даст выбрать вкладку. Картинку не пишем.
      video: { frameRate: 1 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: "exclude",
      systemAudio: "include",
      controller,
    } as DisplayMediaStreamOptions);
  } catch (error) {
    const name = (error as DOMException)?.name;
    if (name === "NotAllowedError" || name === "AbortError") return null;
    throw error;
  }
  try {
    // Остаёмся на своей странице, чтобы был виден запрос микрофона и ход записи.
    controller?.setFocusBehavior("no-focus-change");
  } catch {
    // Для окна и экрана не поддерживается, это не ошибка.
  }
  if (stream.getAudioTracks().length === 0) {
    stopTracks(stream);
    return null;
  }
  return stream;
}

function microphoneError(error: unknown): StartRecordingOutcome {
  const name = (error as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return fail("denied", MESSAGES.denied);
  if (name === "NotFoundError" || name === "OverconstrainedError") return fail("no-device", MESSAGES.noDevice);
  if (name === "NotReadableError") return fail("internal", MESSAGES.busy);
  return fail("internal", MESSAGES.internal);
}

function fileName(type: string, date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
  return `Запись ${day} ${two(date.getHours())}-${two(date.getMinutes())}.${extension}`;
}

/**
 * Просит доступ и начинает запись. Не бросает: отказ и отсутствие микрофона приходят
 * как { ok: false } с готовым текстом для пользователя.
 * Вызывать прямо из обработчика нажатия: выбор вкладки без нажатия браузер не откроет.
 */
export async function startRecording(source: RecorderSource): Promise<StartRecordingOutcome> {
  const support = recorderSupport();
  if (!support.mic) return fail("unsupported", MESSAGES.unsupported);
  if (source === "mic+tab" && !support.tab) return fail("unsupported", MESSAGES.tabUnsupported);

  let context: AudioContext | null = null;
  let tab: MediaStream | null = null;
  let mic: MediaStream | null = null;
  const release = async () => {
    stopTracks(mic);
    stopTracks(tab);
    if (context && context.state !== "closed") await context.close().catch(() => {});
  };
  const abort = async (outcome: StartRecordingOutcome) => {
    await release();
    return outcome;
  };

  try {
    // Создаётся до первого await, пока действует нажатие: иначе звук может не пойти.
    context = new AudioContext();

    // Вкладка первой: ей нужно свежее нажатие, а микрофон может ждать ответа долго.
    if (source === "mic+tab") {
      tab = await captureTab();
      if (!tab) return abort(fail("tab-no-audio", MESSAGES.tabNoAudio));
    }

    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      return abort(microphoneError(error));
    }

    if (context.state !== "running") {
      await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 1_000))]);
    }

    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    const micNode = context.createMediaStreamSource(mic);
    micNode.connect(analyser);

    let input = mic;
    if (tab) {
      // Смешанная дорожка идёт через Web Audio: если он стоит, запишется тишина.
      if ((context.state as string) !== "running") return abort(fail("internal", MESSAGES.internal));
      const output = context.createMediaStreamDestination();
      const tabNode = context.createMediaStreamSource(new MediaStream(tab.getAudioTracks()));
      micNode.connect(output);
      tabNode.connect(output);
      tabNode.connect(analyser);
      input = output.stream;
    }

    return { ok: true, recorder: createRecorder(source, input, analyser, release) };
  } catch {
    return abort(fail("internal", MESSAGES.internal));
  }
}

function createRecorder(
  source: RecorderSource,
  input: MediaStream,
  analyser: AnalyserNode,
  release: () => Promise<void>,
): Recorder {
  const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const media = new MediaRecorder(input, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
  const startedAt = new Date();
  const samples = new Uint8Array(analyser.fftSize);
  let chunks: Blob[] = [];
  let state: RecorderState = "recording";
  let cancelled = false;
  let recordedMs = 0;
  let resumedAt: number | null = performance.now();
  let result: Promise<Recording> | null = null;

  const elapsedMs = () => recordedMs + (resumedAt === null ? 0 : performance.now() - resumedAt);
  const freeze = () => {
    recordedMs = elapsedMs();
    resumedAt = null;
  };

  media.ondataavailable = (event) => {
    if (!cancelled && event.data.size > 0) chunks.push(event.data);
  };
  // Браузер может остановить запись сам (например, микрофон отключили), поэтому ждём с самого начала.
  const finished = new Promise<void>((done) => {
    media.onstop = () => {
      freeze();
      state = "stopped";
      void release().then(done);
    };
  });
  media.start(CHUNK_MS);

  return {
    source,
    state: () => state,
    pause: () => {
      if (state !== "recording" || media.state !== "recording") return;
      media.pause();
      freeze();
      state = "paused";
    },
    resume: () => {
      if (state !== "paused" || media.state !== "paused") return;
      media.resume();
      resumedAt = performance.now();
      state = "recording";
    },
    stop: () => {
      if (cancelled) return Promise.reject(new Error("Запись отменена."));
      if (!result) {
        freeze();
        state = "stopped";
        if (media.state !== "inactive") media.stop();
        result = finished.then(() => {
          const type = media.mimeType || mimeType || "audio/webm";
          const file = new File(chunks, fileName(type, startedAt), { type });
          chunks = [];
          return { file, durationSeconds: recordedMs / 1000 };
        });
      }
      return result;
    },
    cancel: () => {
      if (cancelled || result) return;
      cancelled = true;
      freeze();
      state = "stopped";
      chunks = [];
      if (media.state !== "inactive") media.stop();
      void release();
    },
    elapsedSeconds: () => elapsedMs() / 1000,
    level: () => {
      if (state !== "recording") return 0;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const value of samples) sum += ((value - 128) / 128) ** 2;
      // Обычная речь даёт RMS около 0,05-0,25: растягиваем, чтобы волна была видна.
      return Math.min(1, Math.sqrt(sum / samples.length) * 4);
    },
    waveform: (target) => {
      target.fill(128);
      if (state === "recording") analyser.getByteTimeDomainData(target as Uint8Array<ArrayBuffer>);
    },
  };
}
