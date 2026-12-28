"use client";

import {
  ArrowClockwise,
  CalendarBlank,
  Check,
  Copy,
  ListChecks,
  TextAlignLeft,
  User,
  WarningCircle,
} from "@phosphor-icons/react";
import { forwardRef, useEffect, useState } from "react";
import { formatResultAsText, pluralTasks } from "@/lib/format";
import type { MeetingResult } from "@/lib/schema";

export type View =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "success"; result: MeetingResult }
  | { kind: "error"; message: string };

type Props = {
  view: View;
  onRetry: () => void;
};

export const ResultPanel = forwardRef<HTMLDivElement, Props>(function ResultPanel({ view, onRetry }, ref) {
  return (
    <section
      ref={ref}
      className="panel result-panel"
      aria-labelledby="result-title"
      aria-live="polite"
      aria-busy={view.kind === "loading"}
    >
      {view.kind === "idle" && <IdleState />}
      {view.kind === "loading" && <LoadingState />}
      {view.kind === "error" && <ErrorState message={view.message} onRetry={onRetry} />}
      {view.kind === "success" && <SuccessState result={view.result} />}
    </section>
  );
});

/**
 * Копирует текст в буфер обмена. Сначала современный способ, а если браузер его
 * не разрешает (старый браузер, страница без https, встроенный просмотр), то запасной.
 */
async function writeToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

function IdleState() {
  return (
    <div className="state state-idle">
      <h2 id="result-title">Здесь появится результат</h2>
      <p className="muted">
        Вставьте текст встречи слева и нажмите «Сделать резюме». Результат будет в двух разделах.
      </p>
      <ul className="expect">
        <li>
          <TextAlignLeft size={20} weight="regular" aria-hidden="true" />
          <span>
            <strong>Резюме встречи.</strong> О чём говорили и к чему пришли.
          </span>
        </li>
        <li>
          <ListChecks size={20} weight="regular" aria-hidden="true" />
          <span>
            <strong>Задачи.</strong> Что нужно сделать, кто отвечает и к какому сроку, если это сказали вслух.
          </span>
        </li>
      </ul>
    </div>
  );
}

/** Скелет повторяет форму готового результата, чтобы страница не прыгала. */
function LoadingState() {
  return (
    <div className="state" role="status">
      <h2 id="result-title">Читаем встречу и собираем задачи</h2>
      <p className="muted">Обычно это занимает несколько секунд.</p>

      <div className="skeleton" aria-hidden="true">
        <div className="skeleton-block">
          <span className="sk sk-title" />
          <span className="sk sk-line" />
          <span className="sk sk-line" />
          <span className="sk sk-line sk-short" />
        </div>
        <div className="skeleton-block">
          <span className="sk sk-title" />
          <span className="sk sk-task" />
          <span className="sk sk-task" />
          <span className="sk sk-task" />
        </div>
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state" role="alert">
      <h2 id="result-title" className="visually-hidden">
        Ошибка
      </h2>
      <div className="notice notice-error">
        <WarningCircle size={24} weight="regular" aria-hidden="true" />
        <div className="stack-s">
          <p className="notice-title">Не получилось обработать текст</p>
          <p>{message}</p>
        </div>
      </div>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onRetry}>
          <ArrowClockwise size={18} weight="bold" aria-hidden="true" />
          Повторить
        </button>
      </div>
    </div>
  );
}

function SuccessState({ result }: { result: MeetingResult }) {
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  async function copy() {
    setCopyState((await writeToClipboard(formatResultAsText(result))) ? "done" : "failed");
  }

  const hasTasks = result.tasks.length > 0;

  return (
    <div className="state result">
      <h2 id="result-title" className="visually-hidden">
        Результат
      </h2>

      <div className="result-bar">
        <p className="muted">Готово</p>
        <button type="button" className="button button-ghost button-small" onClick={copy}>
          {copyState === "done" ? (
            <Check size={16} weight="bold" aria-hidden="true" />
          ) : (
            <Copy size={16} weight="regular" aria-hidden="true" />
          )}
          {copyState === "done" ? "Скопировано" : copyState === "failed" ? "Не удалось скопировать" : "Копировать"}
        </button>
      </div>

      <section className="block reveal" aria-labelledby="summary-title">
        <h3 id="summary-title" className="block-title">
          <TextAlignLeft size={20} weight="regular" aria-hidden="true" />
          Резюме встречи
        </h3>
        <p className="summary">{result.summary}</p>
      </section>

      <section className="block reveal" style={{ ["--i" as string]: 1 }} aria-labelledby="tasks-title">
        <h3 id="tasks-title" className="block-title">
          <ListChecks size={20} weight="regular" aria-hidden="true" />
          Задачи
          {hasTasks ? <span className="count">{pluralTasks(result.tasks.length)}</span> : null}
        </h3>

        {hasTasks ? (
          <>
            <ul className="tasks">
              {result.tasks.map((task, index) => (
                <li key={`${index}-${task.title}`} className="task reveal" style={{ ["--i" as string]: index + 2 }}>
                  <p className="task-title">{task.title}</p>
                  {task.assignee || task.deadline ? (
                    <p className="task-meta">
                      {task.assignee ? (
                        <span className="meta meta-who">
                          <User size={16} weight="regular" aria-hidden="true" />
                          <span className="visually-hidden">Ответственный: </span>
                          {task.assignee}
                        </span>
                      ) : null}
                      {task.deadline ? (
                        <span className="meta">
                          <CalendarBlank size={16} weight="regular" aria-hidden="true" />
                          <span className="visually-hidden">Срок: </span>
                          {task.deadline}
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="footnote">Ответственного и срок показываем, только если их назвали на встрече.</p>
          </>
        ) : (
          <div className="notice notice-neutral">
            <div className="stack-s">
              <p className="notice-title">На встрече задачи не обсуждали</p>
              <p>В тексте нет договорённостей о том, кто и что должен сделать. Список задач пуст.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
