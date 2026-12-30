"use client";

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";

export type Player = {
  audioRef: RefObject<HTMLAudioElement | null>;
  playing: boolean;
  /** Секунды, обновляются несколько раз в секунду: для подписи и текущей реплики. */
  time: number;
  /** Браузер не умеет проигрывать этот файл. */
  failed: boolean;
  /** Точное время прямо сейчас: для указателя на ленте. */
  now: () => number;
  seek: (seconds: number) => void;
  toggle: () => void;
};

/** Проигрыватель записи этой сессии. Видео тоже проигрывается как звук. */
export function usePlayer(url: string | null): Player {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  // Место, на которое просили встать, пока файл ещё не готов
  const wanted = useRef<number | null>(null);
  // Записи с микрофона не хранят длительность, и перемотка в них не работает,
  // пока браузер один раз не дойдёт до конца файла
  const probing = useRef(false);

  useEffect(() => {
    const audio = audioRef.current;
    setPlaying(false);
    setTime(0);
    setFailed(false);
    wanted.current = null;
    if (!audio || !url) return;

    probing.current = false;
    const settle = () => {
      if (probing.current) {
        if (!Number.isFinite(audio.duration)) return;
        probing.current = false;
        audio.currentTime = wanted.current ?? 0;
        wanted.current = null;
        return;
      }
      setTime(audio.currentTime);
    };
    const onMetadata = () => {
      if (Number.isFinite(audio.duration)) {
        if (wanted.current !== null) audio.currentTime = wanted.current;
        wanted.current = null;
        return;
      }
      probing.current = true;
      audio.currentTime = 1e7;
    };
    const events: [keyof HTMLMediaElementEventMap, () => void][] = [
      ["loadedmetadata", onMetadata],
      ["durationchange", () => probing.current && settle()],
      ["timeupdate", settle],
      ["seeked", settle],
      ["play", () => setPlaying(true)],
      ["pause", () => setPlaying(false)],
      ["ended", () => setPlaying(false)],
      ["error", () => setFailed(true)],
    ];
    for (const [name, listener] of events) audio.addEventListener(name, listener);
    audio.src = url;
    return () => {
      for (const [name, listener] of events) audio.removeEventListener(name, listener);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
  }, [url]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    setTime(seconds);
    if (audio.readyState === 0 || probing.current) wanted.current = seconds;
    else audio.currentTime = seconds;
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => setFailed(true));
    else audio.pause();
  }, []);

  const now = useCallback(() => audioRef.current?.currentTime ?? 0, []);

  return useMemo(
    () => ({ audioRef, playing, time, failed, now, seek, toggle }),
    [playing, time, failed, now, seek, toggle],
  );
}
