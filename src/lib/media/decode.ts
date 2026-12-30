/**
 * Потоковый разбор файла: контейнер → звуковая дорожка → моно 16 кГц небольшими блоками.
 * В памяти лежат только текущий кусок файла и несколько декодированных пакетов,
 * поэтому расход не зависит от длины записи.
 */
import {
  ADTS,
  AudioSampleSink,
  BlobSource,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  MPEG_TS,
  OGG,
  QTFF,
  WAVE,
  WEBM,
  type AudioSample,
  type InputAudioTrack,
} from "mediabunny";
import { MAX_MEDIA_SECONDS } from "@/lib/limits";
import { formatClock } from "@/lib/transcript";
import { FAILURE_TEXT, MediaFailure } from "./failures";
import { isKnownFormat } from "./formats";
import { StreamResampler } from "./resample";

/** Список задан явно, без HLS: плейлист мог бы увести чтение в сеть, а запись должна оставаться на устройстве. */
const FORMATS = [MP4, QTFF, WEBM, MATROSKA, WAVE, MP3, OGG, ADTS, FLAC, MPEG_TS];

/** Расхождение меток времени, которое считаем погрешностью записи, а не пропуском звука. */
const TIMING_SLACK = 0.06;

/** Насколько звук может оказаться короче заявленного, прежде чем мы сочтём файл оборванным. */
const CUT_OFF_SECONDS = 5;

export type OpenedMedia = {
  /** Длительность по последнему звуковому пакету, секунды. */
  duration: number;
  hasVideo: boolean;
  /** Звук блоками, 16 кГц, моно. Время блока равно числу уже отданных отсчётов, делённому на частоту. */
  samples: () => AsyncGenerator<Float32Array, void, void>;
};

function unreadable(file: Blob, cause: unknown): MediaFailure {
  const code = isKnownFormat(file) ? "broken-file" : "unsupported";
  return new MediaFailure(code, FAILURE_TEXT[code], { cause });
}

export async function openMedia(file: Blob): Promise<OpenedMedia> {
  const input = new Input({ source: new BlobSource(file), formats: FORMATS });
  let track: InputAudioTrack | null;
  let hasVideo: boolean;
  let duration: number;
  let stated = 0;
  try {
    if (!(await input.canRead())) throw new Error("unknown container");
    track = await input.getPrimaryAudioTrack();
    hasVideo = (await input.getPrimaryVideoTrack()) !== null;
    // Заголовку не верим: у записей MediaRecorder длительности в нём нет или она относится к первому куску
    duration = track ? await track.computeDuration() : 0;
    const format = await input.getFormat();
    // У mp4 и mov в заголовке длина самой звуковой дорожки. В webm там длина всего ролика, она не подходит
    if (track && (format === MP4 || format === QTFF)) stated = (await track.getDurationFromMetadata()) ?? 0;
  } catch (error) {
    throw unreadable(file, error);
  }
  if (!track) throw new MediaFailure("no-audio");
  if (duration > MAX_MEDIA_SECONDS) throw new MediaFailure("too-long");
  // Файл скачался или скопировался не до конца. Разбор прошёл бы без ошибки, но итоги были бы по части встречи
  if (stated - duration > CUT_OFF_SECONDS) {
    throw new MediaFailure(
      "broken-file",
      `Запись обрывается на ${formatClock(duration)}, хотя должна длиться ${formatClock(stated)}: похоже, файл сохранён не до конца. Попробуйте другую копию.`,
    );
  }
  if (!(await track.canDecode())) {
    const codec = await track.getCodec();
    throw new MediaFailure(
      "unsupported",
      `Этот браузер не умеет читать звук из файла${codec ? ` (${codec})` : ""}. Сохраните запись как mp3 или wav или откройте страницу в свежем Chrome.`,
    );
  }
  const audio = track;
  return { duration, hasVideo, samples: () => readSamples(audio) };
}

/** Среднее всех каналов. */
function toMono(sample: AudioSample): Float32Array {
  const frames = sample.numberOfFrames;
  const mono = new Float32Array(frames);
  sample.copyTo(mono, { planeIndex: 0, format: "f32-planar" });
  const channels = sample.numberOfChannels;
  if (channels === 1) return mono;
  const plane = new Float32Array(frames);
  for (let channel = 1; channel < channels; channel += 1) {
    sample.copyTo(plane, { planeIndex: channel, format: "f32-planar" });
    for (let i = 0; i < frames; i += 1) mono[i] += plane[i];
  }
  for (let i = 0; i < frames; i += 1) mono[i] /= channels;
  return mono;
}

async function* readSamples(track: InputAudioTrack): AsyncGenerator<Float32Array, void, void> {
  let resampler: StreamResampler | null = null;
  let rate = 0;
  /** Сколько секунд звука уже отдано в пересчёт. По нему ловим пропуски и нахлёсты. */
  let clock = 0;
  try {
    for await (const sample of new AudioSampleSink(track).samples()) {
      let mono: Float32Array;
      let start: number;
      try {
        // Частоту берём у декодированного звука: у HE-AAC она вдвое выше, чем в заголовке
        if (!resampler || sample.sampleRate !== rate) {
          if (resampler) yield resampler.flush();
          rate = sample.sampleRate;
          resampler = new StreamResampler(rate);
        }
        mono = toMono(sample);
        start = sample.timestamp;
      } finally {
        sample.close();
      }
      if (start - clock > TIMING_SLACK) {
        // Звука нет, а время идёт (дорожка началась позже или была пауза): заполняем тишиной,
        // иначе метки времени в тексте разойдутся с плеером
        let missing = Math.round((start - clock) * rate);
        if (clock + missing / rate > MAX_MEDIA_SECONDS + 60) throw new MediaFailure("too-long");
        clock += missing / rate;
        while (missing > 0) {
          const size = Math.min(missing, rate);
          yield resampler.push(new Float32Array(size));
          missing -= size;
        }
      } else if (clock - start > TIMING_SLACK) {
        const extra = Math.min(mono.length, Math.round((clock - start) * rate));
        mono = mono.subarray(extra);
      }
      if (mono.length === 0) continue;
      clock += mono.length / rate;
      if (clock > MAX_MEDIA_SECONDS + 60) throw new MediaFailure("too-long");
      yield resampler.push(mono);
    }
    if (resampler) yield resampler.flush();
  } catch (error) {
    if (error instanceof MediaFailure) throw error;
    throw new MediaFailure("broken-file", FAILURE_TEXT["broken-file"], { cause: error });
  }
}

