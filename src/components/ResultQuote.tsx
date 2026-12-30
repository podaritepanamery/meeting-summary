"use client";

import { Quotes } from "@phosphor-icons/react";
import { type CSSProperties, useMemo } from "react";
import { formatClock } from "@/lib/transcript";
import type { ItemKind, QuoteLocation } from "@/lib/types";

/**
 * Находит места цитат один раз на текст встречи. Поиск проходит весь текст (до 200 000 символов),
 * поэтому повторять его при каждой перерисовке, например во время проигрывания записи, нельзя.
 */
export function useQuoteLocations(
  quotes: (string | null)[],
  meetingText: string,
  locate: (quote: string) => QuoteLocation | null,
): Map<string, QuoteLocation | null> {
  const key = quotes.join("\n");
  return useMemo(() => {
    const found = new Map<string, QuoteLocation | null>();
    for (const quote of quotes) if (quote && !found.has(quote)) found.set(quote, locate(quote));
    return found;
    // locate зависит только от текста встречи: новая функция при том же тексте даёт тот же ответ
  }, [key, meetingText]);
}

type Props = {
  quote: string;
  kind: ItemKind;
  location: QuoteLocation | null;
  onOpen: () => void;
};

/**
 * Дословная цитата. Полоска на нижнем крае это вся встреча, отметка на ней стоит там,
 * где цитата прозвучала: так же, как на ленте над документом.
 * Если места в тексте нет (текст поправили после обработки), вести некуда, поэтому это просто текст.
 */
export function ResultQuote({ quote, kind, location, onOpen }: Props) {
  const body = (
    <>
      <Quotes className="quote-icon" size={16} weight="fill" aria-hidden="true" />
      <span className="quote-text">
        <span className="visually-hidden">Цитата: </span>
        {quote}
      </span>
    </>
  );

  if (!location) return <p className={`quote kind-${kind}`}>{body}</p>;

  return (
    <button type="button" className={`quote quote-link kind-${kind}`} onClick={onOpen}>
      {body}
      {location.time !== null ? (
        <span className="quote-time">
          <span className="visually-hidden">Время: </span>
          {formatClock(location.time)}
        </span>
      ) : null}
      <span className="visually-hidden">. Показать в тексте</span>
      <span className="quote-tape" aria-hidden="true">
        <i style={{ "--at": location.ratio } as CSSProperties} />
      </span>
    </button>
  );
}
