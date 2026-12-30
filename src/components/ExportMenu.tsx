"use client";

import { CaretDown, ChatText, Check, Copy, DownloadSimple, Export, type Icon, WarningCircle } from "@phosphor-icons/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { markdownFileName, toMarkdown, toParticipantsMessage, toPlainText } from "@/lib/export";
import type { ExportInput } from "@/lib/types";
import type { ExportMenuProps } from "./contracts";
import { downloadText, writeToClipboard } from "./ExportClipboard";

type ActionId = "copy" | "message" | "download";
type Action = {
  id: ActionId;
  icon: Icon;
  title: string;
  note: string;
  /** Что показать вместо пояснения, когда получилось. */
  done: string;
  run: (input: ExportInput) => Promise<boolean>;
};

const ACTIONS: Action[] = [
  {
    id: "copy",
    icon: Copy,
    title: "Скопировать всё",
    note: "Резюме, задачи, решения, вопросы",
    done: "Скопировано",
    run: (input) => writeToClipboard(toPlainText(input)),
  },
  {
    id: "message",
    icon: ChatText,
    title: "Скопировать для участников",
    note: "Кто, что и к какому сроку",
    done: "Скопировано",
    run: (input) => writeToClipboard(toParticipantsMessage(input)),
  },
  {
    id: "download",
    icon: DownloadSimple,
    title: "Скачать Markdown",
    note: "Файл .md со всеми итогами",
    done: "Файл отправлен в загрузки",
    run: async (input) => {
      downloadText(toMarkdown(input), markdownFileName(input.title, input.date), "text/markdown");
      return true;
    },
  },
];

const FAILED = "Не получилось. Попробуйте ещё раз";

/** Выгрузка итогов: кнопка в шапке документа и список действий под ней. */
export function ExportMenu({ input }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<{ id: ActionId; ok: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  // Нажатие мимо закрывает список
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!outcome) return;
    const timer = window.setTimeout(() => setOutcome(null), 2400);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>(".export-item") ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? at + 1 : at < 0 ? items.length - 1 : at - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  async function run(action: Action) {
    setOutcome({ id: action.id, ok: await action.run(input) });
  }

  const finished = outcome ? ACTIONS.find((action) => action.id === outcome.id) : null;

  return (
    <div
      ref={rootRef}
      className="export"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        // Ушли с клавиатуры за пределы списка. Пустой relatedTarget это нажатие мышью, его ловит pointerdown
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="pill pill-dark export-trigger"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <Export className="export-icon" size={20} weight="bold" aria-hidden="true" />
        <span className="export-label">Поделиться</span>
        <CaretDown className="export-caret" size={14} weight="bold" aria-hidden="true" />
      </button>

      <ul id={listId} className="export-list" aria-label="Выгрузка итогов" hidden={!open}>
        {ACTIONS.map((action) => {
          const result = outcome?.id === action.id ? outcome : null;
          const ActionIcon = result ? (result.ok ? Check : WarningCircle) : action.icon;
          return (
            <li key={action.id}>
              <button
                type="button"
                className="export-item"
                data-state={result ? (result.ok ? "done" : "failed") : undefined}
                onClick={() => void run(action)}
              >
                <ActionIcon size={20} weight={result ? "bold" : "regular"} aria-hidden="true" />
                <span className="export-title">{action.title}</span>
                <span className="export-note">{result ? (result.ok ? action.done : FAILED) : action.note}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <span className="visually-hidden" role="status">
        {outcome && finished ? (outcome.ok ? `${finished.title}: ${finished.done}` : FAILED) : ""}
      </span>
    </div>
  );
}
