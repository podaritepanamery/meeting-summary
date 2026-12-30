"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { newMeetingId, openHistory } from "@/lib/history";
import type { Meeting, MeetingMeta } from "@/lib/types";

const SAVE_DELAY_MS = 500;

/** Пустая встреча: с неё начинается страница. */
export function blankMeeting(patch: Partial<Meeting> = {}): Meeting {
  const now = Date.now();
  return {
    id: newMeetingId(),
    title: "Новая встреча",
    createdAt: now,
    updatedAt: now,
    source: "paste",
    fileName: null,
    text: "",
    segments: null,
    duration: null,
    peaks: null,
    result: null,
    checked: [],
    asks: [],
    ...patch,
  };
}

/** Пустую встречу и нетронутый пример в историю не кладём: сохранять там нечего. */
function worthSaving(meeting: Meeting): boolean {
  return meeting.text.trim().length > 0 && (meeting.source !== "sample" || meeting.result !== null);
}

/** Галочки не меняют время правки, поэтому сравниваем и их. */
function sameWork(a: Meeting, b: Meeting): boolean {
  return a.updatedAt === b.updatedAt && a.asks.length === b.asks.length && a.checked.join() === b.checked.join();
}

/** Текущая встреча и история на этом устройстве. */
export function useMeeting() {
  const [meeting, setMeeting] = useState<Meeting>(() => blankMeeting());
  const [items, setItems] = useState<MeetingMeta[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  // Самая свежая встреча: обработчикам и отложенному сохранению нужна она, а не та, что была при отрисовке
  const current = useRef(meeting);
  const timer = useRef(0);
  /** Есть правки, которых ещё нет в истории. */
  const dirty = useRef(false);

  const refresh = useCallback(async () => setItems(await openHistory().list()), []);

  const saveNow = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    if (!worthSaving(current.current)) return;
    const saving = current.current;
    const outcome = await openHistory().save(saving);
    if (outcome.ok && current.current === saving) dirty.current = false;
    setNotice(outcome.ok ? null : outcome.message);
    await refresh();
  }, [refresh]);

  /** Меняет текущую встречу и сохраняет её. Набор текста сохраняется с задержкой. */
  const update = useCallback(
    (patch: Partial<Meeting>, when: "now" | "soon" = "now") => {
      current.current = { ...current.current, ...patch };
      dirty.current = true;
      setMeeting(current.current);
      window.clearTimeout(timer.current);
      if (when === "now") void saveNow();
      else timer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    },
    [saveNow],
  );

  /** Показывает другую встречу. Несохранённое в прежней сначала дописывается. */
  const show = useCallback(
    (next: Meeting, save = false) => {
      if (timer.current) void saveNow();
      current.current = next;
      dirty.current = false;
      setMeeting(next);
      if (save) void saveNow();
    },
    [saveNow],
  );

  const load = useCallback((id: string) => openHistory().get(id), []);

  const remove = useCallback(
    async (id: string | null) => {
      // Отложенное сохранение вернуло бы удалённую встречу обратно
      if (id === null || id === current.current.id) {
        window.clearTimeout(timer.current);
        timer.current = 0;
      }
      if (id === null) await openHistory().clear();
      else await openHistory().remove(id);
      await refresh();
    },
    [refresh],
  );

  /** Вернулись в это окно: ту же встречу могли изменить в соседнем, берём свежую из истории. */
  const catchUp = useCallback(async () => {
    await refresh();
    const mine = current.current;
    if (dirty.current) return;
    const saved = await openHistory().get(mine.id);
    // Пока читали, здесь могли начать правку или открыть другую встречу
    if (!saved || dirty.current || current.current !== mine || sameWork(saved, mine)) return;
    current.current = saved;
    setMeeting(saved);
  }, [refresh]);

  useEffect(() => {
    void refresh();
    const flush = () => {
      if (document.visibilityState === "hidden" && timer.current) void saveNow();
    };
    const onFocus = () => void catchUp();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh, saveNow, catchUp]);

  return { meeting, current, items, notice, update, show, load, remove };
}
