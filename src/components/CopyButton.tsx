"use client";

import { Check, Copy } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { formatResultAsText } from "@/lib/format";
import type { MeetingResult } from "@/lib/schema";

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

const LABELS = { idle: "Копировать", done: "Скопировано", failed: "Не вышло" } as const;

export function CopyButton({ result }: { result: MeetingResult }) {
  const [state, setState] = useState<keyof typeof LABELS>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    setState((await writeToClipboard(formatResultAsText(result))) ? "done" : "failed");
  }

  return (
    <button type="button" className="pill pill-dark" onClick={copy}>
      {state === "done" ? (
        <Check size={16} weight="bold" aria-hidden="true" />
      ) : (
        <Copy size={16} aria-hidden="true" />
      )}
      <span aria-live="polite">{LABELS[state]}</span>
    </button>
  );
}
