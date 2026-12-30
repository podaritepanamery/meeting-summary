"use client";

import { Cpu, GraphicsCard, ShieldCheck } from "@phosphor-icons/react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { formatClock } from "@/lib/transcript";
import type { Recognition } from "./recognition";

function formatLeft(seconds: number): string {
  if (seconds < 15) return "осталось несколько секунд";
  if (seconds < 55) return `осталось около ${Math.ceil(seconds / 10) * 10} с`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `осталось около ${Math.max(1, minutes)} мин`;
  const rest = Math.round((minutes % 60) / 5) * 5;
  return `осталось около ${Math.floor(minutes / 60)} ч${rest ? ` ${rest} мин` : ""}`;
}

/** Экран распознавания: сколько готово, сколько осталось, чем распознаём и текст по мере появления. */
export function MeetingRecognition({ job, onCancel }: { job: Recognition; onCancel: () => void }) {
  const view = useSyncExternalStore(job.subscribe, job.view, job.view);
  const listRef = useRef<HTMLOListElement>(null);
  const percent = Math.floor(view.progress * 100);

  // Новая реплика видна сразу: список держится у нижнего края
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [view.segments.length]);

  const title =
    view.phase === "open" ? "Открываем запись" : view.phase === "model" ? "Готовим распознавание" : "Распознаём речь";
  const note =
    view.phase === "audio"
      ? view.etaSeconds !== null
        ? formatLeft(view.etaSeconds)
        : "считаем, сколько осталось"
      : "Модель скачивается один раз и остаётся в браузере.";

  return (
    <div className="stage">
      <div className="readout">
        <p
          className="readout-value"
          role="progressbar"
          aria-label="Распознавание записи"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          {percent} %
        </p>
        <div className="readout-text">
          <p role="status">
            <strong>{title}</strong>
          </p>
          <p>{note}</p>
        </div>
        <button type="button" className="pill pill-plain" onClick={onCancel}>
          Отменить
        </button>
      </div>

      <ul className="facts">
        <li>
          <ShieldCheck size={20} weight="fill" aria-hidden="true" />
          Запись не уходит с устройства
        </li>
        {view.device ? (
          <li>
            {view.device === "webgpu" ? (
              <GraphicsCard size={20} weight="fill" aria-hidden="true" />
            ) : (
              <Cpu size={20} weight="fill" aria-hidden="true" />
            )}
            {view.device === "webgpu" ? "Считает видеокарта" : "Считает процессор, это медленнее"}
          </li>
        ) : null}
      </ul>

      {view.segments.length ? (
        <ol className="script script-live" ref={listRef} aria-label="Уже распознано" data-timed tabIndex={0}>
          {view.segments.map((segment, index) => (
            <li className="script-row" key={index}>
              <span className="script-time">{segment.start !== null ? formatClock(segment.start) : ""}</span>
              <p>{segment.text}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="stage-wait">Текст начнёт появляться здесь. Не закрывайте вкладку.</p>
      )}
    </div>
  );
}
