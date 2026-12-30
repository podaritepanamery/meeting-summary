"use client";

import { ArrowClockwise, ArrowUp, MagnifyingGlassMinus, WarningCircle } from "@phosphor-icons/react";
import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { requestAnswer } from "@/lib/client";
import { MAX_QUESTION_CHARS } from "@/lib/limits";
import type { AskEntry } from "@/lib/types";
import { Wave } from "./ResultWave";

const EMPTY_MESSAGE = "Введите вопрос. Поле пустое.";
const LIMIT_MESSAGE = `Это предел: вопрос до ${MAX_QUESTION_CHARS} символов.`;
const NOT_FOUND = "В тексте встречи этого нет.";

type Pending = { question: string; error: string | null };

type Props = {
  meetingText: string;
  asks: AskEntry[];
  onAsksChange: (asks: AskEntry[]) => void;
  renderQuote: (quote: string, index: number) => ReactNode;
  highlighted: string | null;
  className?: string;
  style?: CSSProperties;
};

/** Вопрос по встрече. Ответ строится только по её тексту, новый ответ встаёт сразу под полем. */
export function AskBlock({ meetingText, asks, onAsksChange, renderQuote, highlighted, className = "", style }: Props) {
  const [question, setQuestion] = useState("");
  const [empty, setEmpty] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Пока идёт запрос, список вопросов мог измениться: дописываем в самый свежий
  const latest = useRef({ asks, onAsksChange });
  useEffect(() => {
    latest.current = { asks, onAsksChange };
  });

  const baseId = useId();
  const loading = pending !== null && pending.error === null;
  const atLimit = question.length >= MAX_QUESTION_CHARS;
  const hint = empty ? EMPTY_MESSAGE : atLimit ? LIMIT_MESSAGE : null;

  // Открыли другую встречу или ушли с итогов: прежний вопрос к ним не относится
  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
      setPending(null);
    },
    [meetingText],
  );

  async function send(value: string) {
    const controller = new AbortController();
    abortRef.current = controller;
    setPending({ question: value, error: null });
    setAnnouncement("Ищем ответ в тексте встречи.");

    const outcome = await requestAnswer(meetingText, value, controller.signal);
    if (controller.signal.aborted) return;
    abortRef.current = null;
    if (!outcome.ok) {
      setPending({ question: value, error: outcome.message });
      setAnnouncement("");
      return;
    }
    const { answer, found, quote } = outcome.data;
    const text = answer.trim() || (found ? "" : NOT_FOUND);
    const entry: AskEntry = { question: value, answer: text, quote: found ? quote : null, found, at: Date.now() };
    setPending(null);
    setAnnouncement(`Ответ: ${text}`);
    latest.current.onAsksChange([...latest.current.asks, entry]);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // Проверяем сам запрос, а не состояние: при двойном нажатии оно ещё не обновилось
    if (abortRef.current) return;
    const value = question.trim();
    if (!value) {
      setEmpty(true);
      inputRef.current?.focus();
      return;
    }
    setQuestion("");
    void send(value);
  }

  function cancel() {
    abortRef.current?.abort();
    abortRef.current = null;
    // Вопрос не теряем: возвращаем в поле, если там ещё ничего не набрали
    if (pending && !question) setQuestion(pending.question);
    setPending(null);
    setAnnouncement("Вопрос отменён.");
    inputRef.current?.focus();
  }

  function retry() {
    if (!pending || abortRef.current) return;
    inputRef.current?.focus();
    void send(pending.question);
  }

  return (
    <section className={`block ask ${className}`} style={style} aria-labelledby={`${baseId}-title`}>
      <h3 id={`${baseId}-title`}>
        <label htmlFor={`${baseId}-field`}>Спросить о встрече</label>
      </h3>

      <form className="ask-form" onSubmit={submit} noValidate>
        <div className="ask-bar" data-invalid={empty || undefined}>
          <input
            ref={inputRef}
            id={`${baseId}-field`}
            className="ask-field"
            type="text"
            value={question}
            maxLength={MAX_QUESTION_CHARS}
            placeholder="Например: что решили по срокам?"
            autoComplete="off"
            enterKeyHint="send"
            aria-invalid={empty || undefined}
            aria-describedby={`${baseId}-hint`}
            onChange={(event) => {
              setQuestion(event.target.value);
              setEmpty(false);
            }}
          />
          <button type="submit" className="pill pill-accent ask-send" aria-disabled={loading || undefined}>
            <span className="ask-send-label">Спросить</span>
            <ArrowUp size={18} weight="bold" aria-hidden="true" />
          </button>
        </div>
        <p id={`${baseId}-hint`} className="ask-hint" data-error={hint ? true : undefined}>
          {hint ?? "Отвечаем только по тексту этой встречи и показываем, где это прозвучало."}
        </p>
      </form>

      <p className="visually-hidden" role="status">
        {announcement}
      </p>

      {pending || asks.length ? (
        <ul className="asks">
          {pending ? (
            <li className="answer">
              <p className="answer-question">{pending.question}</p>
              {pending.error === null ? (
                <div className="answer-state">
                  <Wave />
                  <p>Ищем ответ в тексте</p>
                  <button type="button" className="pill pill-plain" onClick={cancel}>
                    Отменить
                  </button>
                </div>
              ) : (
                <div className="answer-state answer-error" role="alert">
                  <WarningCircle size={20} weight="fill" aria-hidden="true" />
                  <p>{pending.error}</p>
                  <button type="button" className="pill pill-plain" onClick={retry}>
                    <ArrowClockwise size={18} weight="bold" aria-hidden="true" />
                    Повторить
                  </button>
                </div>
              )}
            </li>
          ) : null}
          {asks
            .map((entry, index) => (
              <li
                key={`${index}-${entry.at}`}
                className="answer kind-answer"
                data-item={`answer-${index}`}
                data-highlight={highlighted === `answer-${index}` || undefined}
                tabIndex={-1}
              >
                <p className="answer-question">{entry.question}</p>
                {entry.found ? (
                  <p className="answer-text">{entry.answer}</p>
                ) : (
                  <p className="answer-text answer-none">
                    <MagnifyingGlassMinus size={20} aria-hidden="true" />
                    <span>{entry.answer || NOT_FOUND}</span>
                  </p>
                )}
                {entry.found && entry.quote ? renderQuote(entry.quote, index) : null}
              </li>
            ))
            .reverse()}
        </ul>
      ) : null}
    </section>
  );
}
