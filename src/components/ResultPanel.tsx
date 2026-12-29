"use client";

import { ArrowClockwise, CalendarBlank, WarningCircle } from "@phosphor-icons/react";
import { forwardRef } from "react";
import type { MeetingResult, Task } from "@/lib/schema";
import { Avatar } from "./Avatar";

export type View =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "success"; result: MeetingResult }
  | { kind: "error"; message: string };

type Props = {
  id: string;
  labelledBy: string;
  hidden: boolean;
  view: View;
  onRetry: () => void;
  onCancel: () => void;
  onOpenText: () => void;
};

export const ResultPanel = forwardRef<HTMLDivElement, Props>(function ResultPanel(
  { id, labelledBy, hidden, view, onRetry, onCancel, onOpenText },
  ref,
) {
  return (
    <div
      ref={ref}
      id={id}
      className="result"
      role="tabpanel"
      aria-labelledby={labelledBy}
      aria-live="polite"
      aria-busy={view.kind === "loading"}
      tabIndex={-1}
      hidden={hidden}
    >
      {view.kind === "idle" && <IdleState onOpenText={onOpenText} />}
      {view.kind === "loading" && <LoadingState onCancel={onCancel} />}
      {view.kind === "error" && <ErrorState message={view.message} onRetry={onRetry} onOpenText={onOpenText} />}
      {view.kind === "success" && <SuccessState result={view.result} />}
    </div>
  );
});

function IdleState({ onOpenText }: { onOpenText: () => void }) {
  return (
    <div className="message">
      <h3>Итогов пока нет</h3>
      <p>Вставьте текст встречи и нажмите «Сделать резюме».</p>
      <button type="button" className="pill pill-plain" onClick={onOpenText}>
        Перейти к тексту
      </button>
    </div>
  );
}

/** Скелет повторяет форму готового результата, чтобы страница не прыгала. */
function LoadingState({ onCancel }: { onCancel: () => void }) {
  return (
    <>
      <div className="status" role="status">
        <span className="wave" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <p>Читаем встречу и собираем задачи</p>
        <button type="button" className="pill pill-plain" onClick={onCancel}>
          Отменить
        </button>
      </div>

      <div className="block" aria-hidden="true">
        <span className="sk sk-title" />
        <span className="sk" />
        <span className="sk" />
        <span className="sk sk-short" />
      </div>
      <div className="block" aria-hidden="true">
        <span className="sk sk-title" />
        <span className="sk sk-task" />
        <span className="sk sk-task" />
        <span className="sk sk-task" />
      </div>
    </>
  );
}

function ErrorState({
  message,
  onRetry,
  onOpenText,
}: {
  message: string;
  onRetry: () => void;
  onOpenText: () => void;
}) {
  return (
    <div className="message message-error" role="alert">
      <WarningCircle size={28} weight="fill" aria-hidden="true" />
      <h3>Не получилось обработать текст</h3>
      <p>{message}</p>
      <div className="message-actions">
        <button type="button" className="pill pill-accent" onClick={onRetry}>
          <ArrowClockwise size={18} weight="bold" aria-hidden="true" />
          Повторить
        </button>
        <button type="button" className="pill pill-plain" onClick={onOpenText}>
          Открыть текст
        </button>
      </div>
    </div>
  );
}

function SuccessState({ result }: { result: MeetingResult }) {
  return (
    <>
      <section className="block reveal" aria-labelledby="summary-title">
        <h3 id="summary-title">Резюме</h3>
        <p className="summary">{result.summary}</p>
      </section>

      <section className="block reveal" style={{ ["--i" as string]: 1 }} aria-labelledby="tasks-title">
        <h3 id="tasks-title">Задачи</h3>
        {result.tasks.length ? (
          <ul className="tasks">
            {result.tasks.map((task, index) => (
              <TaskRow key={`${index}-${task.title}`} task={task} index={index} />
            ))}
          </ul>
        ) : (
          <p className="no-tasks">
            <strong>На встрече задачи не обсуждали.</strong> В тексте нет договорённостей о том, кто и что должен
            сделать.
          </p>
        )}
      </section>
    </>
  );
}

/** Задачу можно отметить. Отметка живёт до закрытия страницы: базы данных у сервиса нет. */
function TaskRow({ task, index }: { task: Task; index: number }) {
  return (
    <li className="reveal" style={{ ["--i" as string]: index + 2 }}>
      <label className="task">
        <input type="checkbox" className="task-check" />
        <span className="task-body">
          <span className="task-title">{task.title}</span>
          {task.deadline ? (
            <span className="task-deadline">
              <CalendarBlank size={16} aria-hidden="true" />
              <span className="visually-hidden">Срок: </span>
              {task.deadline}
            </span>
          ) : null}
        </span>
        {task.assignee ? (
          <span className="task-who">
            <Avatar name={task.assignee} />
            <span className="visually-hidden">Ответственный: </span>
            {task.assignee}
          </span>
        ) : null}
      </label>
    </li>
  );
}
