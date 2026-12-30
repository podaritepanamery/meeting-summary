"use client";

import { Browsers, Check, Megaphone, Microphone, Pause, Play } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { MAX_MEDIA_SECONDS } from "@/lib/limits";
import { formatClock } from "@/lib/transcript";
import type { Recorder, RecorderSource, RecorderState } from "@/lib/types";

function Reminder() {
  return (
    <p className="reminder">
      <Megaphone size={20} weight="fill" aria-hidden="true" />
      <span>Предупредите участников, что разговор записывается.</span>
    </p>
  );
}

type SetupProps = {
  /** Браузер умеет добавить к микрофону звук вкладки. */
  tab: boolean;
  /** Ждём, пока человек разрешит доступ. */
  asking: boolean;
  onStart: (source: RecorderSource) => void;
  onCancel: () => void;
};

/** Что записываем: разговор в комнате или созвон в браузере. */
export function RecorderSetup({ tab, asking, onStart, onCancel }: SetupProps) {
  return (
    <div className="stage">
      <Reminder />
      <div className="sources">
        <button type="button" className="source" disabled={asking} onClick={() => onStart("mic")}>
          <Microphone size={28} weight="fill" aria-hidden="true" />
          <strong>Микрофон</strong>
          <span>Разговор рядом с вами или голосовая заметка.</span>
        </button>
        {tab ? (
          <button type="button" className="source" disabled={asking} onClick={() => onStart("mic+tab")}>
            <Browsers size={28} weight="fill" aria-hidden="true" />
            <strong>Микрофон и вкладка</strong>
            <span>Созвон в браузере. Выберите его вкладку и включите передачу звука.</span>
          </button>
        ) : null}
      </div>
      <div className="stage-actions">
        <p className="stage-note" role="status">
          {asking ? "Разрешите доступ в окне браузера." : "Запись останется на этом устройстве."}
        </p>
        <button type="button" className="pill pill-plain" onClick={onCancel}>
          Назад
        </button>
      </div>
    </div>
  );
}

type ConsoleProps = {
  recorder: Recorder;
  /** Запись заканчивается: файл собирается. */
  stopping: boolean;
  onStop: () => void;
  onCancel: () => void;
};

/** Идёт запись: время, пауза, готово. Волна рисуется на ленте выше. */
export function RecorderConsole({ recorder, stopping, onStop, onCancel }: ConsoleProps) {
  const [seconds, setSeconds] = useState(0);
  const [state, setState] = useState<RecorderState>(recorder.state());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSeconds(Math.floor(recorder.elapsedSeconds()));
      setState(recorder.state());
    }, 200);
    return () => window.clearInterval(timer);
  }, [recorder]);

  // Дошли до предела или микрофон отключили: записанное не теряем, а сразу распознаём
  const over = seconds >= MAX_MEDIA_SECONDS || state === "stopped";
  const stop = useRef(onStop);
  useEffect(() => {
    stop.current = onStop;
  });
  useEffect(() => {
    if (over && !stopping) stop.current();
  }, [over, stopping]);

  const paused = state === "paused";
  return (
    <div className="stage">
      <div className="readout">
        <p className="readout-value">{formatClock(seconds)}</p>
        <div className="readout-text">
          <p role="status">
            <strong>{stopping ? "Сохраняем запись" : paused ? "Пауза" : "Идёт запись"}</strong>
          </p>
          <p>{recorder.source === "mic+tab" ? "Пишем микрофон и звук вкладки." : "Пишем микрофон."}</p>
        </div>
      </div>
      <Reminder />
      <div className="stage-actions">
        <button type="button" className="pill pill-accent" disabled={stopping} onClick={onStop}>
          <Check size={18} weight="bold" aria-hidden="true" />
          Готово, распознать
        </button>
        <button
          type="button"
          className="pill pill-plain"
          disabled={stopping}
          onClick={() => {
            if (paused) recorder.resume();
            else recorder.pause();
            setState(recorder.state());
          }}
        >
          {paused ? (
            <Play size={18} weight="fill" aria-hidden="true" />
          ) : (
            <Pause size={18} weight="fill" aria-hidden="true" />
          )}
          {paused ? "Продолжить" : "Пауза"}
        </button>
        <button type="button" className="pill pill-plain" disabled={stopping} onClick={onCancel}>
          Удалить запись
        </button>
      </div>
    </div>
  );
}
