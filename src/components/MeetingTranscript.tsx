"use client";

import { memo, useEffect, useRef } from "react";
import { formatClock } from "@/lib/transcript";
import type { ScriptRow } from "./tape-model";
import { scrollBehavior } from "./useReducedMotion";

/** Сколько не прокручиваем текст за плеером после того, как его прокрутил человек. */
const HANDS_OFF_MS = 4000;

export type ScriptPlace = {
  /** Подсвеченная цитата: смещения в том же тексте, из которого собраны строки. */
  start: number;
  end: number;
  /** Меняется при каждом нажатии, чтобы повторное нажатие снова подвело к месту. */
  nonce: number;
};

type Props = {
  rows: ScriptRow[];
  /** Строка, на которой стоит указатель ленты. -1: нигде. */
  active: number;
  place: ScriptPlace | null;
  /** Плеер идёт: текст прокручивается вслед за ним. */
  following: boolean;
  visible: boolean;
  /** Нажали на время или на строку: плеер и указатель ленты встают на это место. */
  onPick: (row: number) => void;
  /** Подпись кнопки со временем: ставит плеер или только указатель. */
  pickLabel: string;
};

/** Текст встречи для чтения: реплики со временем, подсветка цитаты и текущей реплики. */
export function MeetingTranscript({ rows, active, place, following, visible, onPick, pickLabel }: Props) {
  const listRef = useRef<HTMLOListElement>(null);
  const touched = useRef(0);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  });
  const stablePick = useRef((row: number) => pick.current(row)).current;

  // Нажали на цитату: подводим к ней и ставим фокус на строку
  useEffect(() => {
    const list = listRef.current;
    if (!place || !visible || !list) return;
    const mark = list.querySelector<HTMLElement>("mark");
    if (!mark) return;
    center(list, mark);
    mark.closest<HTMLElement>(".script-row")?.focus({ preventScroll: true });
  }, [place, visible]);

  // Указатель ушёл на другую реплику: держим её на виду, если человек сам не прокручивает текст
  useEffect(() => {
    const list = listRef.current;
    if (active < 0 || !visible || !list) return;
    if (following && Date.now() - touched.current < HANDS_OFF_MS) return;
    // Подсвеченная цитата важнее начала строки, в которой она стоит
    if (list.children[active]?.querySelector("mark")) return;
    const row = list.children[active] as HTMLElement | undefined;
    if (row) center(list, row);
  }, [active, visible, following]);

  const touch = () => {
    touched.current = Date.now();
  };

  return (
    <ol
      className="script"
      ref={listRef}
      aria-label="Текст встречи"
      data-timed={rows.some((row) => row.time !== null) || undefined}
      onWheel={touch}
      onTouchMove={touch}
    >
      {rows.map((row, index) => {
        const from = place ? Math.max(0, place.start - row.offset) : 0;
        const to = place ? Math.min(row.line.length, place.end - row.offset) : 0;
        return (
          <Row
            key={index}
            row={row}
            index={index}
            active={index === active}
            from={to > from ? from : 0}
            to={to > from ? to : 0}
            onPick={stablePick}
            pickLabel={pickLabel}
          />
        );
      })}
    </ol>
  );
}

/** Прокручивает только сам список: страница остаётся на месте, и лента не уходит с экрана. */
function center(list: HTMLElement, target: HTMLElement) {
  const box = list.getBoundingClientRect();
  const spot = target.getBoundingClientRect();
  list.scrollTo({
    top: list.scrollTop + spot.top - box.top - (box.height - Math.min(spot.height, box.height)) / 2,
    behavior: scrollBehavior(),
  });
}

type RowProps = {
  row: ScriptRow;
  index: number;
  active: boolean;
  /** Часть строки, которую занимает цитата. from === to: цитаты здесь нет. */
  from: number;
  to: number;
  onPick: (row: number) => void;
  pickLabel: string;
};

const Row = memo(function Row({ row, index, active, from, to, onPick, pickLabel }: RowProps) {
  const { line, speaker, time } = row;
  /** Имя говорящего выделено, цитата подсвечена. Границы могут пересекаться, поэтому режем по всем сразу. */
  const cuts = Array.from(new Set([0, speaker, from, to, line.length])).sort((a, b) => a - b);
  const parts = cuts.slice(1).map((end, part) => {
    const start = cuts[part];
    const text = line.slice(start, end);
    const inner = end <= speaker ? <strong key={start}>{text}</strong> : text;
    return to > from && start >= from && end <= to ? <mark key={start}>{inner}</mark> : inner;
  });

  return (
    <li
      className="script-row"
      data-active={active || undefined}
      tabIndex={-1}
      onClick={() => {
        // Выделение текста мышью не должно сдвигать плеер
        if (window.getSelection()?.isCollapsed !== false) onPick(index);
      }}
    >
      {time !== null ? (
        <button
          type="button"
          className="script-time"
          aria-label={`${pickLabel} ${formatClock(time)}`}
          aria-current={active || undefined}
          onClick={(event) => {
            event.stopPropagation();
            onPick(index);
          }}
        >
          {formatClock(time)}
        </button>
      ) : null}
      <p>{parts}</p>
    </li>
  );
});
