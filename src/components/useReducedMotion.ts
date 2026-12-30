"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Просит ли система убрать движение. На сервере отвечает «нет»: до запуска страницы ничего не движется. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}

/** То же для обработчиков событий. */
export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia(QUERY).matches ? "auto" : "smooth";
}
