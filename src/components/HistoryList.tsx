"use client";

import { CaretDown, Trash, Warning } from "@phosphor-icons/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { MeetingMeta } from "@/lib/types";
import type { HistoryListProps } from "./contracts";

const DAY_MS = 24 * 60 * 60 * 1000;
const ALL = "all";
/** Встреч не останется, фокус переходит на первую кнопку левой колонки. */
const RAIL = "rail";

/** «сегодня, 14:05», «вчера, 9:30», «28 декабря», «28 декабря 2025 г.» */
export function formatWhen(at: number, now: number = Date.now()): string {
  const date = new Date(at);
  const today = new Date(now);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = date.toLocaleTimeString("ru-RU", { hour: "numeric", minute: "2-digit" });
  if (at >= midnight && at < midnight + DAY_MS) return `сегодня, ${time}`;
  if (at < midnight && at >= midnight - DAY_MS) return `вчера, ${time}`;
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

function progress({ taskCount, doneCount }: MeetingMeta): string {
  if (taskCount === null) return "Без итогов";
  if (taskCount === 0) return "Без задач";
  if (doneCount >= taskCount) return "Все задачи сделаны";
  return `Сделано ${doneCount} из ${taskCount}`;
}

/** Сохранённые встречи в левой колонке. Удаление спрашивает подтверждение прямо в строке. */
export function HistoryList({ items, currentId, onOpen, onDelete, onClear, notice }: HistoryListProps) {
  /** Что собираемся удалить: номер встречи, все сразу или ничего. */
  const [confirming, setConfirming] = useState<string | null>(null);
  /** На телефоне список свёрнут, чтобы не отодвигать документ. На компьютере он открыт всегда. */
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement | null>(null);
  /** Куда вернуть фокус после перерисовки: кнопка, на которой он стоял, исчезает. */
  const focusNext = useRef<string | null>(null);
  const baseId = useId();

  useEffect(() => {
    if (rootRef.current) railRef.current = rootRef.current.closest<HTMLElement>("nav");
    const selector = focusNext.current;
    if (!selector) return;
    if (selector === RAIL) {
      // Хранилище удаляет не мгновенно: ждём, пока список опустеет
      if (items.length) return;
      focusNext.current = null;
      railRef.current?.querySelector<HTMLElement>("button")?.focus();
      return;
    }
    focusNext.current = null;
    rootRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [confirming, items]);

  function ask(target: string) {
    focusNext.current = "[data-keep]";
    setConfirming(target);
  }

  function keep() {
    if (confirming === null) return;
    focusNext.current = confirming === ALL ? "[data-clear]" : `[data-trash="${CSS.escape(confirming)}"]`;
    setConfirming(null);
  }

  function remove() {
    if (confirming === null) return;
    if (confirming === ALL) {
      focusNext.current = RAIL;
      onClear();
    } else {
      const index = items.findIndex((item) => item.id === confirming);
      const neighbour = items[index + 1] ?? items[index - 1];
      focusNext.current = neighbour ? `[data-open-meeting="${CSS.escape(neighbour.id)}"]` : RAIL;
      onDelete(confirming);
    }
    setConfirming(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || confirming === null) return;
    event.stopPropagation();
    keep();
  }

  if (!items.length && !notice) return null;

  return (
    <div ref={rootRef} className="history" onKeyDown={onKeyDown}>
      {notice ? (
        <p className="history-notice" role="status">
          <Warning size={18} weight="fill" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      ) : null}

      {items.length ? (
        <>
          <button
            type="button"
            className="history-toggle"
            aria-expanded={expanded}
            aria-controls={`${baseId}-list`}
            onClick={() => setExpanded(!expanded)}
          >
            Сохранённые встречи
            <span className="history-count">{items.length}</span>
            <CaretDown size={14} weight="bold" aria-hidden="true" />
          </button>
          <p className="history-label" id={`${baseId}-label`}>
            Сохранённые <span className="history-count">{items.length}</span>
          </p>

          <div id={`${baseId}-list`} className="history-body" data-expanded={expanded || undefined}>
            <ul className="history-list" aria-labelledby={`${baseId}-label`}>
              {items.map((item) => (
                <li key={item.id} className="history-row">
                  {confirming === item.id ? (
                    <Confirm
                      question={`Удалить «${item.title}»?`}
                      action="Удалить"
                      onConfirm={remove}
                      onKeep={keep}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className="rail-item history-open"
                        data-open-meeting={item.id}
                        aria-current={item.id === currentId ? "true" : undefined}
                        title={item.title}
                        onClick={() => {
                          setExpanded(false);
                          onOpen(item.id);
                        }}
                      >
                        <span className="history-title">{item.title}</span>
                        <span className="history-note">{formatWhen(item.updatedAt)}</span>
                        <span className="history-note">{progress(item)}</span>
                      </button>
                      <button
                        type="button"
                        className="history-trash"
                        data-trash={item.id}
                        aria-label={`Удалить встречу «${item.title}»`}
                        onClick={() => ask(item.id)}
                      >
                        <Trash size={18} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>

            {confirming === ALL ? (
              <Confirm
                question="Удалить все встречи? Вернуть их не получится."
                action="Удалить"
                onConfirm={remove}
                onKeep={keep}
              />
            ) : (
              <button type="button" className="history-clear" data-clear="" onClick={() => ask(ALL)}>
                Удалить все
              </button>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

function Confirm({
  question,
  action,
  onConfirm,
  onKeep,
}: {
  question: string;
  action: string;
  onConfirm: () => void;
  onKeep: () => void;
}) {
  const id = useId();
  return (
    <div className="history-confirm" role="group" aria-labelledby={id}>
      <p id={id}>{question}</p>
      <div className="history-confirm-actions">
        <button type="button" className="history-remove" aria-describedby={id} onClick={onConfirm}>
          {action}
        </button>
        <button type="button" className="history-keep" data-keep="" aria-describedby={id} onClick={onKeep}>
          Оставить
        </button>
      </div>
    </div>
  );
}
