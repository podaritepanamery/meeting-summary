/** Живая лента записи с микрофона: громкость снимается с той же частотой, что и у готовой записи. */
import { PEAKS_PER_SECOND } from "@/lib/limits";
import type { Recorder } from "@/lib/types";
import type { TapeLive } from "./tape-model";

/** Сначала лента вмещает полминуты. Заполнилась: сжимается вдвое и растёт дальше, так видна вся встреча. */
const FIRST_WINDOW_SECONDS = 30;

export type LiveRecording = { recorder: Recorder; live: TapeLive; dispose: () => void };

export function trackRecording(recorder: Recorder): LiveRecording {
  const peaks: number[] = [];
  let loudest = 0;

  const timer = window.setInterval(() => {
    if (recorder.state() !== "recording") return;
    loudest = Math.max(loudest, recorder.level());
    const due = Math.floor(recorder.elapsedSeconds() * PEAKS_PER_SECOND);
    if (peaks.length >= due) return;
    // В фоновой вкладке таймер срабатывает раз в секунду: пропуск заполняем последним замером
    while (peaks.length < due) peaks.push(loudest);
    loudest = 0;
  }, 50);

  return {
    recorder,
    live: {
      peaks: () => peaks,
      capacity: () => {
        let size = FIRST_WINDOW_SECONDS * PEAKS_PER_SECOND;
        while (peaks.length > size) size *= 2;
        return size;
      },
      filled: () => 1,
      signal: (target) => {
        if (recorder.state() !== "recording") return false;
        recorder.waveform(target);
        return true;
      },
    },
    dispose: () => window.clearInterval(timer),
  };
}
