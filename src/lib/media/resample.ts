/**
 * Потоковый пересчёт частоты: блоки на входе, блоки на выходе, без щелчков на стыках.
 * Ядро: sinc с окном Блэкмана, набор фаз посчитан заранее. Срез чуть ниже половины меньшей частоты,
 * чтобы верхние частоты не заворачивались в речь.
 */

/** Частота, которую ждёт Whisper. */
export const TARGET_RATE = 16_000;

const ZERO_CROSSINGS = 12;
const ROLLOFF = 0.92;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export class StreamResampler {
  private readonly up: number;
  private readonly down: number;
  private readonly half: number;
  private readonly taps: number;
  private readonly kernels: Float32Array;
  /** Необработанный хвост входа. Его первый отсчёт имеет номер bufferStart. */
  private buffer: Float32Array;
  private bufferStart: number;
  private received = 0;
  private produced = 0;

  constructor(inputRate: number, outputRate: number = TARGET_RATE) {
    const divisor = gcd(inputRate, outputRate);
    this.up = outputRate / divisor;
    this.down = inputRate / divisor;
    // Срез в долях входной частоты
    const cutoff = 0.5 * Math.min(1, outputRate / inputRate) * ROLLOFF;
    this.half = Math.ceil(ZERO_CROSSINGS / (2 * cutoff));
    this.taps = this.half * 2;
    this.kernels = new Float32Array(this.up * this.taps);
    for (let phase = 0; phase < this.up; phase += 1) {
      const fraction = phase / this.up;
      let sum = 0;
      for (let k = 0; k < this.taps; k += 1) {
        // Расстояние от точки выхода до отсчёта входа
        const x = k - this.half + 1 - fraction;
        const angle = 2 * Math.PI * cutoff * x;
        const sinc = x === 0 ? 1 : Math.sin(angle) / angle;
        const w = (x / this.half + 1) / 2;
        const window =
          w <= 0 || w >= 1 ? 0 : 0.42 - 0.5 * Math.cos(2 * Math.PI * w) + 0.08 * Math.cos(4 * Math.PI * w);
        const value = sinc * window;
        this.kernels[phase * this.taps + k] = value;
        sum += value;
      }
      for (let k = 0; k < this.taps; k += 1) this.kernels[phase * this.taps + k] /= sum;
    }
    // Тишина перед первым отсчётом, чтобы ядру было на что опереться
    this.buffer = new Float32Array(this.half - 1);
    this.bufferStart = -(this.half - 1);
  }

  push(input: Float32Array): Float32Array {
    if (this.up === this.down) return input;
    this.received += input.length;
    const joined = new Float32Array(this.buffer.length + input.length);
    joined.set(this.buffer);
    joined.set(input, this.buffer.length);
    this.buffer = joined;
    return this.drain();
  }

  /** Досчитывает последние отсчёты. После этого объект использовать нельзя. */
  flush(): Float32Array {
    if (this.up === this.down) return new Float32Array(0);
    const total = Math.round((this.received * this.up) / this.down);
    const joined = new Float32Array(this.buffer.length + this.taps);
    joined.set(this.buffer);
    this.buffer = joined;
    const rest = this.drain();
    const wanted = total - (this.produced - rest.length);
    return rest.subarray(0, Math.max(0, wanted));
  }

  private drain(): Float32Array {
    const { up, down, taps, half, kernels, buffer, bufferStart } = this;
    const available = bufferStart + buffer.length;
    // Последний выход, которому хватает отсчётов справа: base + half < available
    const maxBase = available - half - 1;
    const end = maxBase < 0 ? this.produced : Math.floor(((maxBase + 1) * up - 1) / down) + 1;
    const count = Math.max(0, end - this.produced);
    const output = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const position = (this.produced + i) * down;
      const base = Math.floor(position / up);
      const kernel = (position % up) * taps;
      const from = base - half + 1 - bufferStart;
      let sum = 0;
      for (let k = 0; k < taps; k += 1) sum += kernels[kernel + k] * buffer[from + k];
      output[i] = sum;
    }
    this.produced += count;
    const nextBase = Math.floor((this.produced * down) / up);
    const drop = Math.max(0, Math.min(buffer.length, nextBase - half + 1 - bufferStart));
    this.buffer = buffer.slice(drop);
    this.bufferStart += drop;
    return output;
  }
}
