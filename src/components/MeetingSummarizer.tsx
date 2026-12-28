"use client";

import { ArrowRight, Eraser, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import { parseResult } from "@/lib/format";
import { SAMPLES } from "@/lib/samples";
import { MAX_TRANSCRIPT_CHARS, type MeetingResult } from "@/lib/schema";
import { ResultPanel, type View } from "./ResultPanel";

const EMPTY_TEXT_MESSAGE = "Введите текст встречи. Поле пустое.";
const NETWORK_MESSAGE = "Нет связи с сервером. Проверьте интернет и повторите запрос. Ваш текст сохранён.";
const GENERIC_MESSAGE = "Не удалось получить результат. Повторите запрос. Ваш текст сохранён.";

/** Ширина, с которой панели встают в одну колонку: тогда результат надо подвести в поле зрения. */
const STACKED_QUERY = "(max-width: 959px)";

export function MeetingSummarizer() {
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "idle" });

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;

  const loading = view.kind === "loading";
  const overLimit = text.length > MAX_TRANSCRIPT_CHARS;

  // Закрытие страницы или уход со страницы отменяет незавершённый запрос
  useEffect(() => () => abortRef.current?.abort(), []);

  // На телефоне результат лежит под формой: при каждой смене состояния подводим его в поле зрения
  useEffect(() => {
    if (view.kind === "idle") return;
    if (!window.matchMedia(STACKED_QUERY).matches) return;
    const panel = resultRef.current;
    if (!panel) return;
    const top = panel.getBoundingClientRect().top;
    if (top >= 0 && top <= 80) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [view.kind]);

  async function submit() {
    const trimmed = text.trim();

    // Проверки до запроса: на сервер пустой и слишком длинный текст не уходят
    if (!trimmed) {
      setFieldError(EMPTY_TEXT_MESSAGE);
      textareaRef.current?.focus();
      return;
    }
    if (trimmed.length > MAX_TRANSCRIPT_CHARS) {
      setFieldError(
        `Текст слишком длинный. Максимум ${MAX_TRANSCRIPT_CHARS.toLocaleString("ru-RU")} символов, сейчас ${trimmed.length.toLocaleString("ru-RU")}.`,
      );
      textareaRef.current?.focus();
      return;
    }

    setFieldError(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setView({ kind: "loading" });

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
      const result: MeetingResult | null = parseResult(data);
      setView(result ? { kind: "success", result } : { kind: "error", message: GENERIC_MESSAGE });
    } catch {
      // Отмена пользователем не ошибка: интерфейс уже переключили
      if (controller.signal.aborted) return;
      setView({ kind: "error", message: NETWORK_MESSAGE });
    }
  }

  function cancel() {
    abortRef.current?.abort();
    setView({ kind: "idle" });
  }

  function clearAll() {
    abortRef.current?.abort();
    setText("");
    setFieldError(null);
    setView({ kind: "idle" });
    textareaRef.current?.focus();
  }

  function fillSample(sampleText: string) {
    setText(sampleText);
    setFieldError(null);
    textareaRef.current?.focus();
  }

  return (
    <div className="workspace">
      <section className="panel input-panel" aria-labelledby="page-title">
        <div className="stack-s">
          <h1 id="page-title">Резюме и задачи по тексту встречи</h1>
          <p className="lede">
            Вставьте расшифровку или заметки. Получите краткое резюме и список задач. Ответственных и сроки
            покажем, только если их назвали на встрече.
          </p>
        </div>

        <form
          className="form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="field">
            <div className="field-head">
              <label htmlFor={fieldId}>Текст встречи</label>
              <div className="samples" role="group" aria-label="Подставить пример">
                <span className="samples-label">Пример:</span>
                {SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    className="chip-button"
                    onClick={() => fillSample(sample.text)}
                    disabled={loading}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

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
              placeholder="Например: Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму."
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? `${errorId} ${hintId}` : hintId}
              spellCheck={false}
              rows={9}
            />

            <div className="field-foot">
              <div className="field-messages">
                {fieldError ? (
                  <p id={errorId} className="field-error" role="alert">
                    <WarningCircle size={18} weight="regular" aria-hidden="true" />
                    <span>{fieldError}</span>
                  </p>
                ) : null}
                <p id={hintId} className="hint">
                  Отправить с клавиатуры: <span className="nowrap"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span>
                </p>
              </div>
              <p className={`counter${overLimit ? " counter-over" : ""}`} aria-label="Длина текста">
                {text.length.toLocaleString("ru-RU")} / {MAX_TRANSCRIPT_CHARS.toLocaleString("ru-RU")}
              </p>
            </div>
          </div>

          <div className="actions">
            {loading ? (
              <button type="button" className="button button-primary" onClick={cancel}>
                Отменить
              </button>
            ) : (
              <button type="submit" className="button button-primary">
                Сделать резюме
                <ArrowRight size={18} weight="bold" aria-hidden="true" />
              </button>
            )}
            <button type="button" className="button button-ghost" onClick={clearAll} disabled={!text && view.kind === "idle"}>
              <Eraser size={18} weight="regular" aria-hidden="true" />
              Очистить
            </button>
          </div>
        </form>
      </section>

      <ResultPanel ref={resultRef} view={view} onRetry={() => void submit()} />
    </div>
  );
}
