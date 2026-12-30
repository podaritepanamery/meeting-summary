"use client";

import { ArrowClockwise, CalendarBlank, WarningCircle } from "@phosphor-icons/react";
import { type CSSProperties, forwardRef, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { plural, pluralTasks } from "@/lib/format";
import type { MeetingResult, Task } from "@/lib/schema";
import type { ItemKind, QuoteLocation } from "@/lib/types";
import { AskBlock } from "./AskBlock";
import { Avatar } from "./Avatar";
import type { ResultFocus, ResultPanelProps } from "./contracts";
import { KindIcon } from "./ResultKind";
import { ResultQuote, useQuoteLocations } from "./ResultQuote";
import { Wave } from "./ResultWave";

/** Сколько держится подсветка пункта после нажатия на отметку ленты. */
const FOCUS_MS = 2600;
/** Дальше этого номера пункты появляются вместе: длинный список не должен заставлять ждать. */
const MAX_STAGGER = 12;

export const ResultPanel = forwardRef<HTMLDivElement, ResultPanelProps>(function ResultPanel(props, ref) {
  const { id, labelledBy, hidden, view, focus, onRetry, onCancel, onOpenText } = props;
  const contentRef = useRef<HTMLDivElement>(null);
  const highlighted = useHighlight(contentRef, focus, hidden);

  return (
    <div
      ref={ref}
      id={id}
      className="result"
      role="tabpanel"
      aria-labelledby={labelledBy}
      aria-busy={view.kind === "loading"}
      tabIndex={-1}
      hidden={hidden}
    >
      {/* Читаем с экрана одну фразу, а не все итоги подряд */}
      <p className="visually-hidden" role="status">
        {view.kind === "success" ? announce(view.result) : ""}
      </p>
      {view.kind === "idle" && <IdleState onOpenText={onOpenText} />}
      {view.kind === "loading" && <LoadingState onCancel={onCancel} />}
      {view.kind === "error" && <ErrorState message={view.message} onRetry={onRetry} onOpenText={onOpenText} />}
      {view.kind === "success" && (
        <SuccessState {...props} result={view.result} contentRef={contentRef} highlighted={highlighted} />
      )}
    </div>
  );
});

function announce({ tasks, decisions, questions }: MeetingResult): string {
  const parts = [tasks.length ? pluralTasks(tasks.length) : "задачи не обсуждали"];
  if (decisions.length) {
    parts.push(`${decisions.length} ${plural(decisions.length, "решение", "решения", "решений")}`);
  }
  if (questions.length) {
    parts.push(
      `${questions.length} ${plural(questions.length, "открытый вопрос", "открытых вопроса", "открытых вопросов")}`,
    );
  }
  return `Итоги готовы: ${parts.join(", ")}.`;
}

const itemKey = (kind: ItemKind, index: number) => `${kind}-${index}`;

/** Нажали отметку на ленте: подводим пункт в поле зрения, ставим на него фокус и ненадолго подсвечиваем. */
function useHighlight(
  contentRef: RefObject<HTMLDivElement | null>,
  focus: ResultFocus | null,
  hidden: boolean,
): string | null {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const handled = useRef<number | null>(null);

  useEffect(() => {
    // Панель может открыться чуть позже нажатия: ждём, пока она видна
    if (!focus || hidden || handled.current === focus.nonce) return;
    const key = itemKey(focus.kind, focus.index);
    const item = contentRef.current?.querySelector<HTMLElement>(`[data-item="${key}"]`);
    if (!item) return;
    handled.current = focus.nonce;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    item.focus({ preventScroll: true });
    item.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    setHighlighted(key);
  }, [contentRef, focus, hidden]);

  useEffect(() => {
    if (!highlighted) return;
    const timer = window.setTimeout(() => setHighlighted(null), FOCUS_MS);
    return () => window.clearTimeout(timer);
  }, [highlighted, focus?.nonce]);

  return highlighted;
}

function IdleState({ onOpenText }: { onOpenText: () => void }) {
  return (
    <div className="message">
      <h3>Итогов пока нет</h3>
      <p>Вставьте текст встречи или загрузите запись и нажмите «Сделать резюме».</p>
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
      <div className="status">
        <Wave />
        <p role="status">Читаем встречу и собираем задачи</p>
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

type SuccessProps = ResultPanelProps & {
  result: MeetingResult;
  contentRef: RefObject<HTMLDivElement | null>;
  highlighted: string | null;
};

function SuccessState({
  result,
  contentRef,
  highlighted,
  meetingText,
  checked,
  onToggleTask,
  asks,
  onAsksChange,
  locate,
  onQuote,
}: SuccessProps) {
  const baseId = useId();
  const fresh = useFresh(result);
  const { summary, tasks, decisions, questions } = result;
  const locations = useQuoteLocations(
    [...tasks, ...decisions, ...questions, ...asks].map((item) => item.quote),
    meetingText,
    locate,
  );
  const done = tasks.filter((_, index) => checked[index]).length;

  const quoteFor = (quote: string | null, kind: ItemKind, index: number): ReactNode =>
    quote ? (
      <ResultQuote
        quote={quote}
        kind={kind}
        location={locations.get(quote) ?? null}
        onOpen={() => onQuote(quote, kind, index)}
      />
    ) : null;

  // Очередь появления: резюме, задачи, решения, вопросы, поле для вопроса
  let order = 0;
  const step = () => ({ "--i": Math.min(order++, MAX_STAGGER) }) as CSSProperties;

  return (
    <div ref={contentRef} className="result-body" data-fresh={fresh || undefined}>
      <section className="block reveal" style={step()} aria-labelledby={`${baseId}-summary`}>
        <h3 id={`${baseId}-summary`}>Резюме</h3>
        <p className="summary">{summary}</p>
      </section>

      <section className="block" aria-labelledby={`${baseId}-tasks`}>
        <div className="block-head reveal" style={step()}>
          <h3 id={`${baseId}-tasks`}>Задачи</h3>
          {done ? (
            <p className="block-note">
              Сделано {done} из {tasks.length}
            </p>
          ) : null}
        </div>
        {tasks.length ? (
          <ul className="items">
            {tasks.map((task, index) => (
              <Item key={`${index}-${task.title}`} kind="task" index={index} highlighted={highlighted} style={step()}>
                <TaskLine
                  task={task}
                  checked={checked[index] ?? false}
                  onChange={(value) => onToggleTask(index, value)}
                />
                {quoteFor(task.quote, "task", index)}
              </Item>
            ))}
          </ul>
        ) : (
          <p className="no-tasks reveal" style={step()}>
            <strong>На встрече задачи не обсуждали.</strong> В тексте нет договорённостей о том, кто и что должен
            сделать.
          </p>
        )}
      </section>

      {(
        [
          { kind: "decision", title: "Решения", notes: decisions },
          { kind: "question", title: "Открытые вопросы", notes: questions },
        ] as const
      ).map(({ kind, title, notes }) =>
        notes.length ? (
          <section key={kind} className="block" aria-labelledby={`${baseId}-${kind}`}>
            <h3 id={`${baseId}-${kind}`} className="reveal" style={step()}>
              {title}
            </h3>
            <ul className="items">
              {notes.map((note, index) => (
                <Item key={`${index}-${note.text}`} kind={kind} index={index} highlighted={highlighted} style={step()}>
                  <p className="note-line">
                    <KindIcon kind={kind} />
                    <span>{note.text}</span>
                  </p>
                  {quoteFor(note.quote, kind, index)}
                </Item>
              ))}
            </ul>
          </section>
        ) : null,
      )}

      <AskBlock
        className="reveal"
        style={step()}
        meetingText={meetingText}
        asks={asks}
        onAsksChange={onAsksChange}
        renderQuote={(quote, index) => quoteFor(quote, "answer", index)}
        highlighted={highlighted}
      />
    </div>
  );
}

/** Появление проигрывается один раз на новые итоги, а не при каждом возврате на вкладку «Итоги». */
function useFresh(result: MeetingResult): boolean {
  const [seen, setSeen] = useState<MeetingResult | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSeen(result), 2000);
    return () => window.clearTimeout(timer);
  }, [result]);
  return seen !== result;
}

function Item({
  kind,
  index,
  highlighted,
  style,
  children,
}: {
  kind: ItemKind;
  index: number;
  highlighted: string | null;
  style: CSSProperties;
  children: ReactNode;
}) {
  const key = itemKey(kind, index);
  return (
    <li
      className={`item kind-${kind} reveal`}
      style={style}
      data-item={key}
      data-highlight={highlighted === key || undefined}
      tabIndex={-1}
    >
      {children}
    </li>
  );
}

function TaskLine({
  task,
  checked,
  onChange,
}: {
  task: Task;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="task">
      <input
        type="checkbox"
        className="task-check"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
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
  );
}
