/**
 * Нарезка потока на куски для Whisper (модель слышит не больше 30 секунд за раз) и громкость для волны.
 * Режем в самом тихом месте, чтобы не разорвать слово. Куски без речи до модели не доходят:
 * это быстрее, и на тишине модель не выдумывает текст.
 */
import { PEAKS_PER_SECOND } from "@/lib/limits";
import { TARGET_RATE } from "./resample";

const MAX_WINDOW = Math.round(29.5 * TARGET_RATE);
/** Раньше этого места не режем. */
const MIN_WINDOW = 18 * TARGET_RATE;

const FRAME = TARGET_RATE / 50; // 20 мс
/** Короче этого тишина бывает и внутри слова. */
const MIN_PAUSE_FRAMES = 5; // 100 мс
/** Тише этого уровня речи нет (около -54 дБ). */
const SPEECH_LEVEL = 0.002;
/** Сколько громких кадров нужно, чтобы считать, что в куске есть речь. */
const MIN_SPEECH_FRAMES = 8;
const PAD_BEFORE = Math.round(0.2 * TARGET_RATE);
const PAD_AFTER = Math.round(0.4 * TARGET_RATE);

export type AudioWindow = {
  /** Начало куска в секундах от начала записи. */
  start: number;
  /** Конец куска вместе с отрезанной тишиной: до этого места запись обработана. */
  end: number;
  /** Звук без тишины по краям. null: речи в куске нет. */
  audio: Float32Array | null;
};

function frameLevels(audio: Float32Array): Float32Array {
  const levels = new Float32Array(Math.floor(audio.length / FRAME));
  for (let i = 0; i < levels.length; i += 1) {
    let sum = 0;
    for (let k = i * FRAME; k < (i + 1) * FRAME; k += 1) sum += audio[k] * audio[k];
    levels[i] = Math.sqrt(sum / FRAME);
  }
  return levels;
}

/** Уровень тишины от громкости самого куска: ровный шум комнаты речью не считается. */
function quietLevel(levels: Float32Array, share: number): number {
  let energy = 0;
  for (const level of levels) energy += level * level;
  return Math.max(SPEECH_LEVEL, share * Math.sqrt(energy / Math.max(1, levels.length)));
}

/** Сколько секунд громкого звука осталось в куске после отметки from (секунды от начала куска). */
export function speechAfter(audio: Float32Array, from: number): number {
  const levels = frameLevels(audio);
  const threshold = quietLevel(levels, 0.3);
  let loud = 0;
  for (let i = Math.max(0, Math.ceil((from * TARGET_RATE) / FRAME)); i < levels.length; i += 1)
    if (levels[i] >= threshold) loud += 1;
  return (loud * FRAME) / TARGET_RATE;
}

/**
 * Где резать: середина самой длинной паузы после MIN_WINDOW. Между фразами пауза длиннее, чем между словами,
 * поэтому фраза чаще остаётся целой. Если пауз нет совсем, берём самое тихое место.
 */
function bestCut(audio: Float32Array): number {
  const levels = frameLevels(audio);
  const threshold = quietLevel(levels, 0.15);
  let longest = 0;
  let cut = 0;
  let run = 0;
  let quietest = levels.length - 1;
  for (let i = Math.floor(MIN_WINDOW / FRAME); i < levels.length; i += 1) {
    if (levels[i] < levels[quietest]) quietest = i;
    run = levels[i] < threshold ? run + 1 : 0;
    // При равной длине берём паузу позже: кусок длиннее, запусков меньше
    if (run >= Math.max(longest, MIN_PAUSE_FRAMES)) {
      longest = run;
      cut = i + 1 - Math.floor(run / 2);
    }
  }
  return (longest > 0 ? cut : quietest) * FRAME;
}

export class WindowCutter {
  private readonly buffer = new Float32Array(MAX_WINDOW);
  private filled = 0;
  /** Номер первого отсчёта буфера от начала записи. */
  private offset = 0;
  /** Последний отданный кусок целиком, на случай возврата хвоста. */
  private taken = new Float32Array(0);

  /** Сколько секунд звука принято всего. */
  get received(): number {
    return (this.offset + this.filled) / TARGET_RATE;
  }

  /** Принимает блок любого размера и отдаёт куски, которые успели набраться. */
  *push(block: Float32Array): Generator<AudioWindow, void, void> {
    let at = 0;
    while (at < block.length) {
      const size = Math.min(block.length - at, MAX_WINDOW - this.filled);
      this.buffer.set(block.subarray(at, at + size), this.filled);
      this.filled += size;
      at += size;
      while (this.filled === MAX_WINDOW) yield this.take(bestCut(this.buffer));
    }
  }

  /**
   * Возвращает в очередь конец последнего куска, начиная с секунды seconds от начала записи:
   * модель закончила раньше, чем кончилась речь. Вызывать, пока следующий кусок не взят.
   */
  rewindTo(seconds: number): void {
    const from = Math.round(seconds * TARGET_RATE) - (this.offset - this.taken.length);
    const tail = this.taken.subarray(Math.max(0, from));
    this.buffer.copyWithin(tail.length, 0, this.filled);
    this.buffer.set(tail);
    this.filled += tail.length;
    this.offset -= tail.length;
    this.taken = new Float32Array(0);
  }

  /** Остаток после конца записи. */
  *finish(): Generator<AudioWindow, void, void> {
    while (this.filled > 0) yield this.take(this.filled);
  }

  private take(length: number): AudioWindow {
    const audio = this.buffer.slice(0, length);
    this.taken = audio;
    const start = this.offset;
    this.buffer.copyWithin(0, length, this.filled);
    this.filled -= length;
    this.offset += length;
    const end = (start + length) / TARGET_RATE;

    const levels = frameLevels(audio);
    let loud = 0;
    let first = -1;
    let last = -1;
    for (let i = 0; i < levels.length; i += 1) {
      if (levels[i] < SPEECH_LEVEL) continue;
      loud += 1;
      if (first < 0) first = i;
      last = i;
    }
    if (loud < MIN_SPEECH_FRAMES) return { start: start / TARGET_RATE, end, audio: null };
    const from = Math.max(0, first * FRAME - PAD_BEFORE);
    const to = Math.min(audio.length, (last + 1) * FRAME + PAD_AFTER);
    return { start: (start + from) / TARGET_RATE, end, audio: audio.subarray(from, to) };
  }
}

/** Громкость для волны: PEAKS_PER_SECOND значений в секунду. */
export class PeakMeter {
  private static readonly SIZE = TARGET_RATE / PEAKS_PER_SECOND;
  private sum = 0;
  private count = 0;

  push(block: Float32Array): number[] {
    const values: number[] = [];
    for (let i = 0; i < block.length; i += 1) {
      this.sum += block[i] * block[i];
      this.count += 1;
      if (this.count === PeakMeter.SIZE) values.push(this.take());
    }
    return values;
  }

  finish(): number[] {
    return this.count > 0 ? [this.take()] : [];
  }

  private take(): number {
    // Корень из громкости ближе к тому, как её слышит человек: тихая речь на волне тоже видна
    const level = Math.min(1, Math.sqrt(Math.sqrt(this.sum / this.count)) * 1.6);
    this.sum = 0;
    this.count = 0;
    return Math.round(level * 1000) / 1000;
  }
}
