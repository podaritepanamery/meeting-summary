/**
 * Идущее распознавание записи: события из transcribeMedia складываются в снимок для экрана
 * и в живой источник для ленты. Живёт вне React, поэтому частые события не перерисовывают страницу.
 */
import { PEAKS_PER_SECOND } from "@/lib/limits";
import { transcribeMedia } from "@/lib/media";
import type { AsrDevice, Segment, TranscribeOutcome } from "@/lib/types";
import type { TapeLive } from "./tape-model";

export type RecognitionView = {
  phase: "open" | "model" | "audio";
  /** От 0 до 1, не убывает. */
  progress: number;
  etaSeconds: number | null;
  device: AsrDevice | null;
  duration: number | null;
  segments: Segment[];
};

export type Recognition = {
  live: TapeLive;
  view: () => RecognitionView;
  subscribe: (onChange: () => void) => () => void;
  done: Promise<TranscribeOutcome>;
  cancel: () => void;
};

export function startRecognition(file: File): Recognition {
  let view: RecognitionView = {
    phase: "open",
    progress: 0,
    etaSeconds: null,
    device: null,
    duration: null,
    segments: [],
  };
  const peaks: number[] = [];
  const listeners = new Set<() => void>();
  const update = (patch: Partial<RecognitionView>) => {
    view = { ...view, ...patch };
    for (const listener of listeners) listener();
  };

  const handle = transcribeMedia(file, {
    onEvent: (event) => {
      switch (event.type) {
        case "info":
          update({ device: event.device, duration: event.duration });
          break;
        case "progress":
          update({
            phase: event.phase,
            progress: Math.max(view.progress, event.progress),
            etaSeconds: event.etaSeconds,
          });
          break;
        case "peaks":
          event.values.forEach((value, index) => {
            peaks[event.offset + index] = value;
          });
          break;
        case "segment":
          update({ segments: [...view.segments, event.segment] });
      }
    },
  });

  return {
    live: {
      peaks: () => peaks,
      capacity: () => Math.max(1, (view.duration ?? 60) * PEAKS_PER_SECOND),
      filled: () => {
        const last = view.segments[view.segments.length - 1];
        const at = last?.end ?? last?.start ?? 0;
        return view.duration ? Math.min(1, at / view.duration) : 0;
      },
    },
    view: () => view,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    done: handle.done,
    cancel: handle.cancel,
  };
}
