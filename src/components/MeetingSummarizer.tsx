"use client";

import { ArrowUp, ListChecks, Plus, TextAa, User, WarningCircle } from "@phosphor-icons/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { parseResult, plural, pluralTasks, tasksByAssignee } from "@/lib/format";
import { SAMPLES, type Sample } from "@/lib/samples";
import { MAX_TRANSCRIPT_CHARS, type MeetingResult } from "@/lib/schema";
import { CopyButton } from "./CopyButton";
import { ResultPanel, type View } from "./ResultPanel";
import { SideCard } from "./SideCard";

const EMPTY_TEXT_MESSAGE = "Введите текст встречи. Поле пустое.";
const NETWORK_MESSAGE = "Нет связи с сервером. Проверьте интернет и повторите запрос. Ваш текст сохранён.";
const GENERIC_MESSAGE = "Не удалось получить результат. Повторите запрос. Ваш текст сохранён.";

type Tab = "text" | "result";

const TABS: { id: Tab; label: string }[] = [
  { id: "text", label: "Текст" },
  { id: "result", label: "Итоги" },
];

export function MeetingSummarizer() {
  const [text, setText] = useState("");
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "idle" });
  const [tab, setTab] = useState<Tab>("text");

  const docRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ text: null, result: null });
  const abortRef = useRef<AbortController | null>(null);

  const baseId = useId();
  const fieldId = `${baseId}-field`;
  const errorId = `${baseId}-error`;
  const hintId = `${baseId}-hint`;
  const tabId = (id: Tab) => `${baseId}-tab-${id}`;
  const panelId = (id: Tab) => `${baseId}-panel-${id}`;

  const loading = view.kind === "loading";
  const result = view.kind === "success" ? view.result : null;
  const people = result ? tasksByAssignee(result.tasks) : [];
  const overLimit = text.length > MAX_TRANSCRIPT_CHARS;
  const title = SAMPLES.find((sample) => sample.id === sampleId)?.title ?? "Новая встреча";

  // Закрытие страницы или уход со страницы отменяет незавершённый запрос
  useEffect(() => () => abortRef.current?.abort(), []);

  // Итоги открываются в том же документе. Если он выше экрана или слишком низко (на телефоне),
  // подводим его в поле зрения
  useEffect(() => {
    if (view.kind === "idle") return;
    const doc = docRef.current;
    if (!doc) return;
    const top = doc.getBoundingClientRect().top;
    if (top >= 0 && top < window.innerHeight * 0.4) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    doc.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [view.kind]);

  function openText() {
    setTab("text");
    // Поле ещё скрыто, фокус ставим после перерисовки
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  async function submit() {
    const trimmed = text.trim();

    // Проверки до запроса: на сервер пустой и слишком длинный текст не уходят
    if (!trimmed) {
      setFieldError(EMPTY_TEXT_MESSAGE);
      openText();
      return;
    }
    if (trimmed.length > MAX_TRANSCRIPT_CHARS) {
      setFieldError(
        `Текст слишком длинный. Максимум ${MAX_TRANSCRIPT_CHARS.toLocaleString("ru-RU")} символов, сейчас ${trimmed.length.toLocaleString("ru-RU")}.`,
      );
      openText();
      return;
    }

    setFieldError(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setView({ kind: "loading" });
    setTab("result");
    // Кнопка отправки скрывается вместе с полем, поэтому фокус переводим на итоги
    requestAnimationFrame(() => resultRef.current?.focus({ preventScroll: true }));

    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed }),
        signal: controller.signal,
      });
      // Если сервер ответил не JSON (например, страница ошибки платформы), data будет null
      const data: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message = (data as { error?: { message?: unknown } } | null)?.error?.message;
        setView({ kind: "error", message: typeof message === "string" ? message : GENERIC_MESSAGE });
        return;
      }
      const parsed: MeetingResult | null = parseResult(data);
      setView(parsed ? { kind: "success", result: parsed } : { kind: "error", message: GENERIC_MESSAGE });
    } catch {
      // Отмена пользователем не ошибка: интерфейс уже переключили
      if (controller.signal.aborted) return;
      setView({ kind: "error", message: NETWORK_MESSAGE });
    }
  }

  function cancel() {
    abortRef.current?.abort();
    setView({ kind: "idle" });
    openText();
  }

  /** Открывает пустую встречу или пример. Прошлые итоги к новому тексту не относятся, поэтому их убираем. */
  function openMeeting(sample: Sample | null) {
    abortRef.current?.abort();
    setText(sample?.text ?? "");
    setSampleId(sample?.id ?? null);
    setFieldError(null);
    setView({ kind: "idle" });
    openText();
  }

  function onTabKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: Tab = tab === "text" ? "result" : "text";
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="window">
      <nav className="rail" aria-label="Встречи">
        <button type="button" className="rail-new" onClick={() => openMeeting(null)}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          Новая встреча
        </button>
        <p className="rail-label" id={`${baseId}-samples`}>
          Примеры
        </p>
        <ul className="rail-list" aria-labelledby={`${baseId}-samples`}>
          {SAMPLES.map((sample) => (
            <li key={sample.id}>
              <button
                type="button"
                className="rail-item"
                aria-current={sample.id === sampleId ? "true" : undefined}
                onClick={() => openMeeting(sample)}
              >
                <span className="rail-title">{sample.title}</span>
                <span className="rail-note">{sample.note}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="doc" ref={docRef} aria-labelledby={`${baseId}-title`}>
        <div className="doc-head">
          <div className="doc-title">
            <h2 id={`${baseId}-title`}>{title}</h2>
            {result ? <CopyButton result={result} /> : null}
          </div>

          <ul className="chips" aria-label="О встрече">
            <li className={`chip${overLimit ? " chip-over" : ""}`}>
              <TextAa size={16} aria-hidden="true" />
              {text.length.toLocaleString("ru-RU")} из {MAX_TRANSCRIPT_CHARS.toLocaleString("ru-RU")} символов
            </li>
            {result ? (
              <li className="chip">
                <ListChecks size={16} aria-hidden="true" />
                {result.tasks.length ? pluralTasks(result.tasks.length) : "Без задач"}
              </li>
            ) : null}
            {people.length ? (
              <li className="chip">
                <User size={16} aria-hidden="true" />
                {people.length} {plural(people.length, "ответственный", "ответственных", "ответственных")}
              </li>
            ) : null}
          </ul>

          <div className="tabs" role="tablist" aria-label="Что показать" data-active={tab} onKeyDown={onTabKeyDown}>
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                ref={(element) => {
                  tabRefs.current[id] = element;
                }}
                type="button"
                role="tab"
                id={tabId(id)}
                className="tab"
                aria-selected={tab === id}
                aria-controls={panelId(id)}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <form
          className="editor"
          id={panelId("text")}
          role="tabpanel"
          aria-labelledby={tabId("text")}
          hidden={tab !== "text"}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!loading) void submit();
          }}
        >
          <label className="visually-hidden" htmlFor={fieldId}>
            Текст встречи
          </label>
          <textarea
            ref={textareaRef}
            id={fieldId}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (fieldError) setFieldError(null);
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                if (!loading) void submit();
              }
            }}
            placeholder="Вставьте сюда текст встречи. Например: Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму."
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${errorId} ${hintId}` : hintId}
            spellCheck={false}
            rows={8}
          />

          {fieldError ? (
            <p id={errorId} className="field-error" role="alert">
              <WarningCircle size={20} weight="fill" aria-hidden="true" />
              <span>{fieldError}</span>
            </p>
          ) : null}

          <div className="bar">
            <p id={hintId} className="bar-hint">
              Ctrl + Enter тоже отправит текст
            </p>
            <button type="submit" className="pill pill-accent" disabled={loading}>
              Сделать резюме
              <ArrowUp size={18} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </form>

        <ResultPanel
          ref={resultRef}
          id={panelId("result")}
          labelledBy={tabId("result")}
          hidden={tab !== "result"}
          view={view}
          onRetry={() => void submit()}
          onCancel={cancel}
          onOpenText={openText}
        />
      </section>

      <SideCard result={result} people={people} />
    </div>
  );
}
