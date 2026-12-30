/**
 * Контракт версии 2: типы на стыках модулей. Только типы, без кода.
 * Владелец: оркестратор. Агенты этот файл не правят; если чего-то не хватает,
 * заводят свой тип в своём файле и пишут об этом в отчёте.
 */
import type { MeetingResult } from "./schema";

/* ---------- Текст встречи ---------- */

/** Отрезок текста встречи: реплика из файла субтитров или кусок распознанной записи. */
export type Segment = {
  /** Начало в секундах от начала записи. null, если времени нет. */
  start: number | null;
  /** Конец в секундах. null, если неизвестен. */
  end: number | null;
  /** Имя говорящего, если оно есть в файле. Распознавание речи имён не даёт: null. */
  speaker: string | null;
  text: string;
};

export type MeetingSource = "paste" | "sample" | "text-file" | "media" | "mic";

/** Чем является пункт итогов. Этим же словом различаются отметки на ленте встречи. */
export type ItemKind = "task" | "decision" | "question" | "answer";

/** Где в тексте встречи найдена цитата. Считает src/lib/transcript.ts. */
export type QuoteLocation = {
  /** Смещение начала и конца цитаты в тексте встречи, в символах. */
  start: number;
  end: number;
  /** Положение на ленте от 0 до 1: по времени, если оно есть, иначе по смещению в тексте. */
  ratio: number;
  /** Время в секундах, если у встречи есть отрезки со временем. */
  time: number | null;
  /** Номер отрезка, в котором начинается цитата. */
  segmentIndex: number | null;
};

/* ---------- Распознавание записи (src/lib/media, агент A) ---------- */

export type AsrDevice = "webgpu" | "wasm";

export type MediaErrorCode =
  | "cancelled" // пользователь отменил
  | "unsupported" // тип файла не поддерживается
  | "broken-file" // файл не читается
  | "no-audio" // в файле нет звуковой дорожки
  | "silence" // звук есть, речи нет
  | "too-long" // длиннее MAX_MEDIA_SECONDS
  | "model-unavailable" // не удалось скачать модель распознавания
  | "internal";

export type TranscribeEvent =
  /** Файл открыт: известны длительность и чем распознаём. Приходит один раз, до первого отрезка. */
  | { type: "info"; duration: number; hasVideo: boolean; device: AsrDevice; model: string }
  /**
   * Ход работы. progress от 0 до 1 и никогда не убывает (общий на обе стадии).
   * phase "model": скачивается и запускается модель, "audio": идёт распознавание.
   * etaSeconds: сколько осталось, null пока оценить нельзя.
   */
  | { type: "progress"; phase: "model" | "audio"; progress: number; etaSeconds: number | null }
  /** Громкость звука, PEAKS_PER_SECOND значений в секунду, каждое от 0 до 1. offset: номер первого значения. */
  | { type: "peaks"; offset: number; values: number[] }
  /** Готовый отрезок текста. Приходят по порядку времени. */
  | { type: "segment"; segment: Segment };

export type TranscribeOutcome =
  | {
      ok: true;
      segments: Segment[];
      /** Длительность записи в секундах. */
      duration: number;
      /** Вся волна, PEAKS_PER_SECOND значений в секунду. */
      peaks: number[];
      device: AsrDevice;
      model: string;
      /** Сколько шло распознавание, мс. */
      elapsedMs: number;
    }
  | { ok: false; code: MediaErrorCode; /** Готовый текст для пользователя, по-русски. */ message: string };

export type TranscribeOptions = {
  onEvent: (event: TranscribeEvent) => void;
  /** Модель распознавания. По умолчанию DEFAULT_ASR_MODEL. */
  model?: string;
  /** Язык речи, код ISO ("ru"). По умолчанию "ru". */
  language?: string;
};

export type TranscribeHandle = {
  /** Никогда не отклоняется: сбой и отмена приходят как { ok: false }. */
  done: Promise<TranscribeOutcome>;
  /** Останавливает работу не дольше чем за секунду. После отмены можно запускать заново. */
  cancel: () => void;
};

/* ---------- Запись с микрофона (src/lib/recorder, агент B) ---------- */

/** "mic": только микрофон. "mic+tab": микрофон и звук вкладки (созвон в браузере). */
export type RecorderSource = "mic" | "mic+tab";

export type RecorderState = "recording" | "paused" | "stopped";

export type RecorderErrorCode =
  | "denied" // пользователь или система запретили микрофон
  | "no-device" // микрофона нет
  | "unsupported" // браузер не умеет записывать
  | "tab-no-audio" // вкладку выбрали без звука или отменили выбор
  | "internal";

export type Recording = {
  /** Готовый файл. Его принимает transcribeMedia. */
  file: File;
  durationSeconds: number;
};

export type Recorder = {
  readonly source: RecorderSource;
  state: () => RecorderState;
  pause: () => void;
  resume: () => void;
  /** Заканчивает запись, отпускает микрофон и возвращает файл. */
  stop: () => Promise<Recording>;
  /** Бросает запись и отпускает микрофон. */
  cancel: () => void;
  /** Сколько секунд записано, без пауз. */
  elapsedSeconds: () => number;
  /** Текущая громкость от 0 до 1. На паузе 0. Вызывать в requestAnimationFrame для живой волны. */
  level: () => number;
  /** Заполняет массив формой сигнала (значения 0..255, тишина 128), как AnalyserNode.getByteTimeDomainData. */
  waveform: (target: Uint8Array) => void;
};

export type StartRecordingOutcome =
  | { ok: true; recorder: Recorder }
  | { ok: false; code: RecorderErrorCode; message: string };

/* ---------- Файлы с текстом (src/lib/import-text.ts, агент D) ---------- */

export type TextFormat = "txt" | "md" | "vtt" | "srt";

export type ImportOutcome =
  | {
      ok: true;
      format: TextFormat;
      /** Текст для поля и для модели. Для vtt и srt собран из отрезков функцией segmentsToText. */
      text: string;
      /** Отрезки со временем и именами. null для txt и md. */
      segments: Segment[] | null;
      /** Длительность по последней метке времени, секунды. */
      duration: number | null;
    }
  | { ok: false; message: string };

/* ---------- Вопрос по встрече ---------- */

export type AskEntry = {
  question: string;
  answer: string;
  /** Дословная цитата из текста, проверенная сервером. */
  quote: string | null;
  /** false: в тексте встречи ответа нет. */
  found: boolean;
  at: number;
};

/* ---------- История (src/lib/history.ts, агент D) ---------- */

/** Встреча целиком. В таком виде живёт в состоянии страницы и в истории. */
export type Meeting = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  source: MeetingSource;
  /** Имя исходного файла, если встреча пришла из файла. */
  fileName: string | null;
  /** Текст встречи: то, что видно в поле и что уходит в модель. */
  text: string;
  segments: Segment[] | null;
  /** Длительность записи в секундах. */
  duration: number | null;
  /** Волна для ленты, не больше STORED_PEAKS значений от 0 до 1. Сама запись в истории не хранится. */
  peaks: number[] | null;
  result: MeetingResult | null;
  /** Галочки задач: checked[i] относится к result.tasks[i]. */
  checked: boolean[];
  asks: AskEntry[];
};

/** Строка списка встреч. */
export type MeetingMeta = {
  id: string;
  title: string;
  updatedAt: number;
  source: MeetingSource;
  duration: number | null;
  /** null: итогов ещё нет. */
  taskCount: number | null;
  doneCount: number;
};

export type SaveOutcome = { ok: true } | { ok: false; reason: "quota" | "blocked"; message: string };

export type HistoryStore = {
  /** Новые сверху. При недоступном хранилище возвращает то, что есть в памяти страницы. */
  list: () => Promise<MeetingMeta[]>;
  get: (id: string) => Promise<Meeting | null>;
  /** Создаёт или заменяет встречу. Не бросает: переполнение и запрет приходят как { ok: false }. */
  save: (meeting: Meeting) => Promise<SaveOutcome>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
};

/* ---------- Выгрузка (src/lib/export.ts, агент D) ---------- */

export type ExportInput = {
  title: string;
  /** Дата встречи (createdAt). */
  date: number;
  result: MeetingResult;
  checked: boolean[];
  duration: number | null;
};
