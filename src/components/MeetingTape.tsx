"use client";

import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatClock } from "@/lib/transcript";
import { KindIcon } from "./ResultKind";
import {
  groupKinds,
  groupMarks,
  layBars,
  type MarkKind,
  type PinGroup,
  type TapeLive,
  type TapeMark,
  waveGain,
} from "./tape-model";
import { useReducedMotion } from "./useReducedMotion";

export const KIND_LABELS: Record<MarkKind, string> = { task: "Задача", decision: "Решение", question: "Вопрос" };
const KINDS: MarkKind[] = ["task", "decision", "question"];

/** Высота полосы для отметок над волной. */
const LANE = 40;
/** Радиус струны и самого низкого столбика. */
const STRING = 1;

export type TapeSeek = {
  /** Подпись ползунка для чтения с экрана. */
  label: string;
  /** Подпись места: время или доля текста. */
  describe: (ratio: number) => string;
  /** Шаг стрелки в долях ленты. */
  step: number;
  onSeek: (ratio: number) => void;
};

type Props = {
  /** Готовая волна во всю ленту. Не нужна, пока есть live. */
  peaks: number[];
  live: TapeLive | null;
  /** Меняется вместе со встречей: новая лента разворачивается слева направо. */
  tapeKey: string;
  /** Место указателя от 0 до 1, null: указателя нет. */
  position: number | null;
  /** Точное место во время проигрывания, читается на каждом кадре. */
  playhead: (() => number) | null;
  /** Идёт запрос итогов: по ленте проходит луч чтения. */
  scanning: boolean;
  marks: TapeMark[];
  onMark: (mark: TapeMark) => void;
  seek: TapeSeek | null;
  /** Левая часть строки под лентой: плеер, время, пояснение. */
  children: ReactNode;
};

type Palette = Record<"rest" | "bar" | "done" | "now" | MarkKind, string>;

/** Всё, что меняется от кадра к кадру. В состоянии React этому не место. */
type Frame = {
  width: number;
  height: number;
  palette: Palette | null;
  shown: Float32Array;
  lane: number;
  capacity: number;
  gain: number;
  /** Докуда развернулась новая лента, от 0 до 1. */
  front: number;
  raf: number;
  last: number;
};

/**
 * Лента встречи. Вся встреча это одна волна: она заполняется при записи и распознавании,
 * служит полосой плеера, а после обработки на ней стоят отметки задач, решений и вопросов.
 */
export function MeetingTape(props: Props) {
  const { peaks, live, tapeKey, position, playhead, scanning, marks, onMark, seek, children } = props;
  const reduced = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const signal = useRef(new Uint8Array(512));
  const frame = useRef<Frame>({
    width: 0,
    height: 0,
    palette: null,
    shown: new Float32Array(0),
    lane: 0,
    capacity: 0,
    gain: 1,
    front: 0,
    raf: 0,
    last: 0,
  });
  const latest = useRef({ props, reduced });
  const [width, setWidth] = useState(0);

  /** Рисует кадр. Возвращает true, если движение ещё не закончилось. */
  const draw = useCallback((now: number): boolean => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const f = frame.current;
    const { props: p, reduced: still } = latest.current;
    if (!canvas || !context || !f.palette || f.width === 0) return false;

    const elapsed = f.last ? Math.min(64, now - f.last) : 16;
    f.last = now;
    // Доля пути до цели за кадр: столбики мягко догоняют данные при любой частоте экрана
    const ease = still ? 1 : 1 - Math.exp(-elapsed / 90);
    let moving = false;
    const approach = (from: number, to: number, limit: number) => {
      const next = from + (to - from) * ease;
      if (Math.abs(to - next) <= limit) return to;
      moving = true;
      return next;
    };

    const pitch = f.width < 480 ? 4 : 5;
    const thick = f.width < 480 ? 2.5 : 3;
    const bars = Math.max(1, Math.floor((f.width + pitch - thick) / pitch));
    const spread = (f.width - thick) / Math.max(1, bars - 1);
    if (f.shown.length !== bars) f.shown = new Float32Array(bars);

    const values = p.live ? p.live.peaks() : p.peaks;
    const wanted = p.live ? p.live.capacity() : p.peaks.length;
    f.capacity = f.capacity && p.live ? approach(f.capacity, wanted, 0.5) : wanted;
    f.gain = approach(f.gain, waveGain(values), 0.01);
    f.front = still ? 1 : Math.min(1, f.front + elapsed / 700);
    if (f.front < 1) moving = true;
    f.lane = approach(f.lane, p.marks.length ? LANE : 0, 0.5);

    const target = layBars(values, f.capacity, bars);
    const top = f.lane;
    const middle = top + (f.height - top) / 2;
    const reach = (f.height - top) / 2 - 1;
    const filled = p.live ? p.live.filled() : null;
    const head = p.live ? null : (p.playhead?.() ?? p.position);
    const covered = f.capacity > 0 ? Math.min(1, values.length / f.capacity) : 0;

    context.clearRect(0, 0, f.width, f.height);

    // Струна: лента без звука. При записи её свободный конец дрожит вместе с голосом
    context.strokeStyle = f.palette.rest;
    context.lineWidth = STRING * 2;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(STRING, middle);
    const loose = p.live?.signal;
    if (loose && !still && loose(signal.current)) {
      const from = covered * f.width;
      const span = f.width - from;
      const samples = signal.current;
      context.lineTo(from, middle);
      for (let i = 0; i < samples.length; i += 2) {
        const share = i / samples.length;
        // У обоих концов струна закреплена
        const hold = Math.sin(Math.PI * share) * (1 - share * 0.6);
        context.lineTo(from + span * share, middle + ((samples[i] - 128) / 128) * reach * 1.6 * hold);
      }
    }
    context.lineTo(f.width - STRING, middle);
    context.stroke();

    // Луч чтения идёт по ленте, пока модель читает встречу
    const beam = p.scanning && !still ? ((now % 2200) / 2200) * 1.3 - 0.15 : null;

    for (let bar = 0; bar < bars; bar += 1) {
      const place = bars > 1 ? bar / (bars - 1) : 0;
      const open = place <= f.front;
      f.shown[bar] = approach(f.shown[bar], open ? Math.min(1, target[bar] * f.gain) : 0, 0.004);
      // Тишина это тоже часть встречи: на месте столбика остаётся точка
      const inside = open && covered > 0 && place <= covered;
      const half = Math.max(f.shown[bar] * reach, inside ? thick / 2 : 0);
      if (half < thick / 2) continue;
      const done = filled !== null ? place <= filled : head !== null && place <= head;
      context.fillStyle = done ? f.palette.done : f.palette.bar;
      const x = bar * spread;
      context.beginPath();
      context.roundRect(x, middle - half, thick, half * 2, thick / 2);
      context.fill();
      const glow = beam === null ? 0 : Math.max(0, 1 - Math.abs(place - beam) / 0.12);
      if (glow > 0) {
        context.globalAlpha = glow;
        context.fillStyle = f.palette.now;
        context.fill();
        context.globalAlpha = 1;
      }
    }

    // Место каждой цитаты: тонкая линия цвета своего вида через всю волну
    const shownLane = f.lane / LANE;
    if (p.marks.length && shownLane > 0.05) {
      context.lineWidth = 2;
      context.globalAlpha = shownLane;
      for (const mark of p.marks) {
        const x = Math.max(1, Math.min(f.width - 1, mark.ratio * f.width));
        context.strokeStyle = f.palette[mark.kind];
        context.beginPath();
        context.moveTo(x, top - 4);
        context.lineTo(x, f.height - 1);
        context.stroke();
      }
      context.globalAlpha = 1;
    }

    if (head !== null) {
      const x = Math.max(2, Math.min(f.width - 2, head * f.width));
      context.fillStyle = f.palette.done;
      context.beginPath();
      context.roundRect(x - 1.5, top, 3, f.height - top, 1.5);
      context.fill();
      context.beginPath();
      context.arc(Math.max(5, Math.min(f.width - 5, x)), top + 5, 5, 0, Math.PI * 2);
      context.fill();
    }

    return moving || beam !== null || (p.playhead !== null && !p.live);
  }, []);

  /** Просит кадр. Цикл сам останавливается, когда всё пришло на место. */
  const wake = useCallback(() => {
    const f = frame.current;
    if (f.raf) return;
    const tick = (now: number) => {
      f.raf = 0;
      const more = draw(now);
      const { props: p, reduced: still } = latest.current;
      if (more || (p.live && !still)) f.raf = requestAnimationFrame(tick);
      else f.last = 0;
    };
    f.raf = requestAnimationFrame(tick);
  }, [draw]);

  useLayoutEffect(() => {
    latest.current = { props, reduced };
    wake();
  });

  useEffect(() => {
    frame.current.front = 0;
    wake();
  }, [tapeKey, wake]);

  // Без анимации живая лента всё равно должна показывать ход записи: обновляем её раз в секунду
  useEffect(() => {
    if (!live || !reduced) return;
    const timer = window.setInterval(wake, 1000);
    return () => window.clearInterval(timer);
  }, [live, reduced, wake]);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const f = frame.current;

    const paint = () => {
      const style = getComputedStyle(box);
      const read = (name: string) => style.getPropertyValue(name).trim();
      f.palette = {
        rest: read("--tape-rest"),
        bar: read("--tape-bar"),
        done: read("--ink"),
        now: read("--accent-text"),
        task: read("--kind-task"),
        decision: read("--kind-decision"),
        question: read("--kind-question"),
      };
      wake();
    };
    const measure = () => {
      const scale = window.devicePixelRatio || 1;
      f.width = box.clientWidth;
      f.height = box.clientHeight;
      canvas.width = Math.round(f.width * scale);
      canvas.height = Math.round(f.height * scale);
      canvas.getContext("2d")?.setTransform(scale, 0, 0, scale, 0, 0);
      setWidth(f.width);
      wake();
    };

    paint();
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", paint);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", paint);
      cancelAnimationFrame(f.raf);
      f.raf = 0;
    };
  }, [wake]);

  const kinds = KINDS.filter((kind) => marks.some((mark) => mark.kind === kind));

  return (
    <div className="tape">
      <div className="tape-box" ref={boxRef}>
        <canvas ref={canvasRef} aria-hidden="true" />
        {seek ? <TapeSlider seek={seek} position={position ?? 0} lane={marks.length > 0} /> : null}
        {marks.length ? <TapePins marks={marks} width={width} onMark={onMark} /> : null}
      </div>
      <div className="tape-foot">
        {children}
        {kinds.length ? (
          <ul className="legend" aria-label="Что отмечено на ленте">
            {kinds.map((kind) => (
              <li key={kind} className={`legend-item kind-${kind}`}>
                <KindIcon kind={kind} size={18} />
                {KIND_LABELS[kind]}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** Полоса плеера поверх волны: мышь, палец и клавиатура. */
function TapeSlider({ seek, position, lane }: { seek: TapeSeek; position: number; lane: boolean }) {
  const hoverRef = useRef<HTMLSpanElement>(null);

  const ratioAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
  };

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const ratio = ratioAt(event);
    const hover = hoverRef.current;
    if (hover) {
      hover.style.setProperty("--at", String(ratio));
      hover.dataset.side = ratio > 0.5 ? "left" : "right";
      hover.textContent = seek.describe(ratio);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) seek.onSeek(ratio);
  }

  function onKeyDown(event: KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowRight: position + seek.step,
      ArrowUp: position + seek.step,
      ArrowLeft: position - seek.step,
      ArrowDown: position - seek.step,
      PageUp: position + seek.step * 6,
      PageDown: position - seek.step * 6,
      Home: 0,
      End: 1,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    seek.onSeek(Math.max(0, Math.min(1, next)));
  }

  return (
    <div
      className="tape-slider"
      data-lane={lane || undefined}
      role="slider"
      tabIndex={0}
      aria-label={seek.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(position * 100)}
      aria-valuetext={seek.describe(position)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        seek.onSeek(ratioAt(event));
      }}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
    >
      <span className="tape-hover" ref={hoverRef} aria-hidden="true" />
    </div>
  );
}

const markLabel = (mark: TapeMark) =>
  `${KIND_LABELS[mark.kind]}: ${mark.text}${mark.time !== null ? `, ${formatClock(mark.time)}` : ""}`;

/** Отметки над волной. В порядке Tab это одна остановка, дальше стрелки. */
function TapePins({ marks, width, onMark }: { marks: TapeMark[]; width: number; onMark: (mark: TapeMark) => void }) {
  const tipId = useId();
  const groups = useMemo(() => groupMarks(marks, width), [marks, width]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  // Какой пункт капсулы показали последним: следующее нажатие ведёт к следующему
  const turn = useRef<{ group: number; step: number }>({ group: -1, step: 0 });
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const stop = Math.min(active, groups.length - 1);
  const shown = open !== null ? groups[open] : undefined;

  function press(index: number) {
    const step = turn.current.group === index ? (turn.current.step + 1) % groups[index].marks.length : 0;
    turn.current = { group: index, step };
    setActive(index);
    setOpen(null);
    onMark(groups[index].marks[step]);
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    if (event.key === "Escape") {
      setOpen(null);
      return;
    }
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: groups.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = Math.max(0, Math.min(groups.length - 1, next));
    setActive(target);
    refs.current[target]?.focus();
  }

  return (
    <div className="pins" role="toolbar" aria-label="Отметки на ленте" onPointerLeave={() => setOpen(null)}>
      {groups.map((group, index) => (
        <button
          key={`${group.marks[0].kind}-${group.marks[0].index}`}
          ref={(element) => {
            refs.current[index] = element;
          }}
          type="button"
          className="pin"
          style={{ left: group.x, width: Math.max(44, group.width), "--i": index } as CSSProperties}
          tabIndex={index === stop ? 0 : -1}
          aria-label={group.marks.map(markLabel).join(". ")}
          onClick={() => press(index)}
          onKeyDown={(event) => onKeyDown(event, index)}
          onPointerEnter={(event) => event.pointerType === "mouse" && setOpen(index)}
          onFocus={(event) => event.currentTarget.matches(":focus-visible") && setOpen(index)}
          onBlur={() => setOpen(null)}
        >
          <PinFace group={group} />
        </button>
      ))}
      {shown ? <PinTip id={tipId} group={shown} width={width} /> : null}
    </div>
  );
}

function PinFace({ group }: { group: PinGroup }) {
  const kinds = groupKinds(group.marks);
  const many = group.marks.length > 3;
  const icons = many ? kinds : group.marks.map((mark) => mark.kind);
  return (
    <span className="pin-face" data-kind={kinds.length === 1 ? kinds[0] : "mixed"} aria-hidden="true">
      {icons.map((kind, index) => (
        <KindIcon key={`${kind}-${index}`} kind={kind} size={18} />
      ))}
      {many ? <span className="pin-count">{group.marks.length}</span> : null}
    </span>
  );
}

const TIP_WIDTH = 300;

/** Подсказка: что именно здесь прозвучало. */
function PinTip({ id, group, width }: { id: string; group: PinGroup; width: number }) {
  const size = Math.min(TIP_WIDTH, width);
  const left = Math.max(0, Math.min(width - size, group.x - size / 2));
  const rest = group.marks.length - 3;
  return (
    <span className="pin-tip" id={id} role="tooltip" style={{ left, width: size }}>
      {group.marks.slice(0, 3).map((mark) => (
        <span key={`${mark.kind}-${mark.index}`} className={`pin-line kind-${mark.kind}`}>
          <KindIcon kind={mark.kind} size={18} />
          <span>{mark.text}</span>
          {mark.time !== null ? <span className="pin-time">{formatClock(mark.time)}</span> : null}
        </span>
      ))}
      {rest > 0 ? <span className="pin-more">и ещё {rest}</span> : null}
    </span>
  );
}
