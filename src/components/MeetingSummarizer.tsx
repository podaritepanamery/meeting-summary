"use client";

import {
  ArrowClockwise,
  ArrowUp,
  Check,
  DownloadSimple,
  Pause,
  PencilSimple,
  Play,
  Plus,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { requestSummary } from "@/lib/client";
import { importTextFile, isTextFile, TEXT_ACCEPT } from "@/lib/import-text";
import { MAX_TRANSCRIPT_CHARS, STORED_PEAKS } from "@/lib/limits";
import { isMediaFile, MEDIA_ACCEPT } from "@/lib/media";
import { recorderSupport, startRecording } from "@/lib/recorder";
import { SAMPLES, type Sample } from "@/lib/samples";
import { formatClock, locateQuote, segmentsToText, suggestTitle } from "@/lib/transcript";
import type { ItemKind, MediaErrorCode, Meeting, QuoteLocation, RecorderSource } from "@/lib/types";
import type { ResultFocus, ResultView } from "./contracts";
import { ExportMenu } from "./ExportMenu";
import { HistoryList } from "./HistoryList";
import { type LiveRecording, trackRecording } from "./live-recording";
import { DropScreen, MeetingIntake } from "./MeetingIntake";
import { MeetingRecognition } from "./MeetingRecognition";
import { RecorderConsole, RecorderSetup } from "./MeetingRecorder";
import { MeetingTape, type TapeSeek } from "./MeetingTape";
import { MeetingTranscript, type ScriptPlace } from "./MeetingTranscript";
import { type Recognition, startRecognition } from "./recognition";
import { ResultPanel } from "./ResultPanel";
import { SideCard } from "./SideCard";
import { rowAt, segmentRows, shrinkWave, syncSegments, type TapeMark, textRows, textWave, timedWave } from "./tape-model";
import { blankMeeting, useMeeting } from "./useMeeting";
import { usePlayer } from "./usePlayer";
import { scrollBehavior } from "./useReducedMotion";

const EMPTY_TEXT_MESSAGE = "Введите текст встречи. Поле пустое.";
/** Сколько значений считаем для ленты текста: больше, чем столбиков на самом широком экране. */
const TEXT_WAVE_POINTS = 360;
/** После этих сбоев есть смысл попробовать тот же файл ещё раз. */
const RETRYABLE: MediaErrorCode[] = ["cancelled", "model-unavailable", "internal"];

const count = (value: number) => value.toLocaleString("ru-RU");

type Tab = "text" | "result";

const TABS: { id: Tab; label: string }[] = [
  { id: "text", label: "Текст" },
  { id: "result", label: "Итоги" },
];

/** Что сейчас происходит в документе. */
type Stage =
  | { kind: "meeting" }
  | { kind: "setup"; tab: boolean; asking: boolean }
  | { kind: "recording"; take: LiveRecording; stopping: boolean }
  | { kind: "recognizing"; job: Recognition }
  | { kind: "failed"; code: MediaErrorCode; message: string; file: File; source: "media" | "mic" };

type Request = { kind: "none" } | { kind: "loading" } | { kind: "error"; message: string };

/** Вопрос перед тем, как бросить запись или распознавание. */
type Leave = { text: string; action: string; run: () => void };

export function MeetingSummarizer() {
  const { meeting, current, items, notice, update, show, load, remove } = useMeeting();
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [request, setRequest] = useState<Request>({ kind: "none" });
  const [stage, setStage] = useState<Stage>({ kind: "meeting" });
  const [leave, setLeave] = useState<Leave | null>(null);
  const [tab, setTab] = useState<Tab>("text");
  const [editing, setEditing] = useState(true);
  /** Указатель на ленте встречи без звука, от 0 до 1. */
  const [pointer, setPointer] = useState<number | null>(null);
  const [place, setPlace] = useState<ScriptPlace | null>(null);
  const [focus, setFocus] = useState<ResultFocus | null>(null);

  const docRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ text: null, result: null });
  /** Запрос, который идёт прямо сейчас. Пока он есть, второй не отправляем, даже если нажали дважды подряд. */
  const abortRef = useRef<AbortController | null>(null);
  /** Встреча, для которой браузер сейчас спрашивает про микрофон. */
  const askingFor = useRef<string | null>(null);
  const jobRef = useRef<Recognition | null>(null);
  const takeRef = useRef<LiveRecording | null>(null);
  const nonce = useRef(0);
  /** Записи этой сессии по номеру встречи. В истории звук не хранится. */
  const audioUrls = useRef(new Map<string, string>());

  const baseId = useId();
  const fieldId = `${baseId}-field`;
  const errorId = `${baseId}-error`;
  const hintId = `${baseId}-hint`;
  const tabId = (id: Tab) => `${baseId}-tab-${id}`;
  const panelId = (id: Tab) => `${baseId}-panel-${id}`;

  const { text, segments, duration, result } = meeting;
  const view: ResultView = useMemo(() => {
    if (request.kind === "loading") return { kind: "loading" };
    if (request.kind === "error") return { kind: "error", message: request.message };
    return result ? { kind: "success", result } : { kind: "idle" };
  }, [request, result]);
  const loading = view.kind === "loading";
  const tabbed = stage.kind === "meeting" && view.kind !== "idle";
  const empty = text.trim().length === 0;
  const overLimit = text.trim().length > MAX_TRANSCRIPT_CHARS;
  const reading = !editing && !empty;

  /* ---------- Лента, плеер и места цитат ---------- */

  const audioUrl = audioUrls.current.get(meeting.id) ?? null;
  const player = usePlayer(audioUrl);
  const audible = audioUrl !== null && duration !== null;

  // Длинный текст считаем с низким приоритетом, чтобы набор не тормозил
  const calmText = useDeferredValue(text);
  const calmSegments = useDeferredValue(segments);

  const peaks = useMemo(() => {
    if (meeting.peaks?.length) return meeting.peaks;
    if (calmSegments && duration) return timedWave(calmSegments, duration, TEXT_WAVE_POINTS);
    return textWave(calmText, TEXT_WAVE_POINTS);
  }, [meeting.peaks, calmSegments, calmText, duration]);

  // Одну и ту же цитату ищут и лента, и итоги: на длинном тексте второй поиск был бы заметен
  const locate = useMemo(() => {
    const known = new Map<string, QuoteLocation | null>();
    return (quote: string) => {
      const cached = known.get(quote);
      if (cached !== undefined) return cached;
      const found = locateQuote({ text: calmText, segments: calmSegments, duration }, quote);
      known.set(quote, found);
      return found;
    };
  }, [calmText, calmSegments, duration]);

  const marks = useMemo((): TapeMark[] => {
    if (view.kind !== "success") return [];
    const { tasks, decisions, questions } = view.result;
    const found = (kind: TapeMark["kind"], list: { text: string; quote: string | null }[]) =>
      list.flatMap(({ text: label, quote }, index): TapeMark[] => {
        const at = quote ? locate(quote) : null;
        return at ? [{ kind, index, ratio: at.ratio, time: at.time, text: label }] : [];
      });
    return [
      ...found("task", tasks.map(({ title, quote }) => ({ text: title, quote }))),
      ...found("decision", decisions),
      ...found("question", questions),
    ];
  }, [view, locate]);

  const rows = useMemo(
    () => (editing ? [] : segments ? segmentRows(segments) : textRows(text)),
    [editing, segments, text],
  );
  const position = audible ? Math.min(1, player.time / duration) : pointer;
  const activeRow = useMemo(() => {
    if (position === null || !rows.length) return -1;
    if (segments && duration) return rowAt(rows, { time: position * duration + 0.05 });
    return rowAt(rows, { offset: position * text.length });
  }, [position, rows, segments, duration, text.length]);

  const seekTo = useCallback(
    (ratio: number, time: number | null) => {
      setPointer(ratio);
      if (audible) player.seek(time ?? ratio * duration);
    },
    [audible, duration, player],
  );

  const seek: TapeSeek | null =
    stage.kind !== "meeting" || empty
      ? null
      : {
          label: audible ? "Место в записи" : "Место в тексте встречи",
          describe: (ratio) =>
            duration ? `${formatClock(ratio * duration)} из ${formatClock(duration)}` : `${Math.round(ratio * 100)} % текста`,
          step: duration ? Math.min(0.1, 5 / duration) : 0.02,
          onSeek: (ratio) => {
            setPlace(null);
            seekTo(ratio, null);
            if (audible) return;
            // Без звука лента листает текст
            const field = textareaRef.current;
            if (editing && field) field.scrollTop = ratio * (field.scrollHeight - field.clientHeight);
            else setTab("text");
          },
        };

  function pickRow(index: number) {
    const row = rows[index];
    if (!row) return;
    setPlace(null);
    if (row.time !== null && duration) seekTo(Math.min(1, row.time / duration), row.time);
    else if (!audible) setPointer(row.offset / Math.max(1, text.length));
  }

  /** Нажали на цитату в итогах: показываем это место в тексте, на ленте и в плеере. */
  function openQuote(quote: string, _kind: ItemKind, _index: number) {
    const at = locate(quote);
    if (!at) return;
    setEditing(false);
    setTab("text");
    setPlace({ start: at.start, end: at.end, nonce: ++nonce.current });
    seekTo(at.ratio, at.time);
  }

  /** Нажали на отметку ленты: подсвечиваем пункт в итогах. */
  function openMark(mark: TapeMark) {
    setTab("result");
    setPlace(null);
    setFocus({ kind: mark.kind, index: mark.index, nonce: ++nonce.current });
    seekTo(mark.ratio, mark.time);
  }

  /* ---------- Смена встречи ---------- */

  function stopRequest() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  /** Сбрасывает всё, что относилось к прежней встрече. */
  function reset() {
    stopRequest();
    jobRef.current?.cancel();
    jobRef.current = null;
    takeRef.current?.recorder.cancel();
    takeRef.current?.dispose();
    takeRef.current = null;
    setStage({ kind: "meeting" });
    setRequest({ kind: "none" });
    setLeave(null);
    setProblem(null);
    setFieldError(null);
    setSampleId(null);
    setPointer(null);
    setPlace(null);
    setFocus(null);
    setTab("text");
    setEditing(true);
  }

  /** Запись и распознавание не бросаем от случайного нажатия: сначала спрашиваем. */
  function guard(run: () => void) {
    if (stage.kind === "recording") {
      setLeave({ text: "Идёт запись. Остановить её и удалить?", action: "Удалить запись", run });
    } else if (stage.kind === "recognizing") {
      setLeave({ text: "Распознавание ещё идёт. Прервать его?", action: "Прервать", run });
    } else {
      run();
    }
  }

  function openText() {
    setTab("text");
    if (!segments || empty) setEditing(true);
    // Поле ещё скрыто, фокус ставим после перерисовки
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  /** Открывает пустую встречу или пример. */
  function openNew(sample: Sample | null) {
    reset();
    show(blankMeeting(sample ? { id: `sample-${sample.id}`, source: "sample", title: sample.title, text: sample.text } : {}));
    setSampleId(sample?.id ?? null);
    requestAnimationFrame(() => {
      const field = textareaRef.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      // Пример читают с начала, а браузер ставит курсор в конец
      field.setSelectionRange(0, 0);
      field.scrollTop = 0;
    });
  }

  async function openSaved(id: string) {
    if (id === current.current.id && stage.kind === "meeting") return;
    const saved = await load(id);
    if (!saved) return;
    reset();
    show(saved);
    setEditing(!saved.result && !saved.segments);
    setTab(saved.result ? "result" : "text");
    revealDoc();
  }

  function forget(id: string | null) {
    const ids = id === null ? Array.from(audioUrls.current.keys()) : [id];
    for (const key of ids) {
      const url = audioUrls.current.get(key);
      if (url) URL.revokeObjectURL(url);
      audioUrls.current.delete(key);
    }
    void remove(id);
    const saved = items.some((item) => item.id === current.current.id);
    if (stage.kind === "meeting" && (id === current.current.id || (id === null && saved))) {
      reset();
      show(blankMeeting());
    }
  }

  /** Если документ выше экрана или слишком низко (на телефоне), подводим его в поле зрения. */
  function revealDoc() {
    requestAnimationFrame(() => {
      const doc = docRef.current;
      if (!doc) return;
      const top = doc.getBoundingClientRect().top;
      if (top >= 0 && top < window.innerHeight * 0.4) return;
      doc.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    });
  }

  /* ---------- Файлы и запись ---------- */

  async function acceptFile(file: File, others = 0) {
    setProblem(null);
    if (isTextFile(file)) {
      const outcome = await importTextFile(file);
      if (!outcome.ok) {
        setProblem(outcome.message);
        return;
      }
      guard(() => {
        reset();
        show(
          blankMeeting({
            source: "text-file",
            fileName: file.name,
            title: suggestTitle(outcome.text, file.name),
            text: outcome.text,
            segments: outcome.segments,
            duration: outcome.duration,
          }),
          true,
        );
        setEditing(!outcome.segments);
        if (others) setProblem(`Файлы открываются по одному. Открыли «${file.name}».`);
      });
    } else if (isMediaFile(file)) {
      guard(() => {
        void recognize(file, "media");
        if (others) setProblem(`Файлы открываются по одному. Взяли «${file.name}».`);
      });
    } else {
      setProblem(
        `Файл «${file.name}» не подходит. Можно загрузить аудио, видео, субтитры vtt и srt, текст txt и md.`,
      );
    }
  }

  async function recognize(file: File, source: "media" | "mic") {
    reset();
    const stamp = new Date().toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    show(
      blankMeeting({
        source,
        fileName: source === "media" ? file.name : null,
        title: source === "media" ? suggestTitle("", file.name) : `Запись ${stamp}`,
      }),
    );
    const job = startRecognition(file);
    jobRef.current = job;
    setStage({ kind: "recognizing", job });
    revealDoc();

    const outcome = await job.done;
    // Пока распознавали, открыли другую встречу
    if (jobRef.current !== job) return;
    jobRef.current = null;
    setLeave(null);
    if (!outcome.ok) {
      setStage({ kind: "failed", code: outcome.code, message: outcome.message, file, source });
      return;
    }
    audioUrls.current.set(current.current.id, URL.createObjectURL(file));
    update({
      text: segmentsToText(outcome.segments),
      segments: outcome.segments,
      duration: outcome.duration,
      peaks: shrinkWave(outcome.peaks, STORED_PEAKS),
      updatedAt: Date.now(),
    });
    setEditing(false);
    setStage({ kind: "meeting" });
  }

  function openRecorder() {
    guard(() => {
      reset();
      show(blankMeeting({ title: "Новая запись", source: "mic" }));
      setStage({ kind: "setup", tab: recorderSupport().tab, asking: false });
    });
  }

  async function record(source: RecorderSource) {
    const opened = current.current.id;
    if (askingFor.current === opened) return;
    askingFor.current = opened;
    setProblem(null);
    setStage((now) => (now.kind === "setup" ? { ...now, asking: true } : now));
    const outcome = await startRecording(source);
    if (askingFor.current === opened) askingFor.current = null;
    // Пока браузер спрашивал про микрофон, открыли другую встречу
    if (current.current.id !== opened) {
      if (outcome.ok) outcome.recorder.cancel();
      return;
    }
    if (!outcome.ok) {
      setProblem(outcome.message);
      setStage((now) => (now.kind === "setup" ? { ...now, asking: false } : now));
      return;
    }
    const take = trackRecording(outcome.recorder);
    takeRef.current = take;
    setStage({ kind: "recording", take, stopping: false });
  }

  async function finishRecording(take: LiveRecording) {
    setLeave(null);
    setStage({ kind: "recording", take, stopping: true });
    const recording = await take.recorder.stop();
    if (takeRef.current !== take) return;
    take.dispose();
    takeRef.current = null;
    void recognize(recording.file, "mic");
  }

  function download(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // Уход со страницы: прерываем запрос и распознавание, отпускаем микрофон и память
  useEffect(() => {
    const urls = audioUrls.current;
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      jobRef.current?.cancel();
      takeRef.current?.recorder.cancel();
      takeRef.current?.dispose();
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  // Нажатая кнопка исчезает вместе со своим экраном. Чтобы фокус не пропал, переводим его на заголовок
  const shownStage = useRef(stage.kind);
  useEffect(() => {
    if (shownStage.current === stage.kind) return;
    shownStage.current = stage.kind;
    if (document.activeElement === document.body) titleRef.current?.focus({ preventScroll: true });
  }, [stage.kind]);

  const busy = stage.kind === "recording" || stage.kind === "recognizing";
  useEffect(() => {
    if (!busy) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  /* ---------- Итоги ---------- */

  async function submit() {
    if (abortRef.current) return;
    const trimmed = text.trim();

    // Проверки до запроса: на сервер пустой и слишком длинный текст не уходят
    if (!trimmed) {
      setFieldError(EMPTY_TEXT_MESSAGE);
      openText();
      return;
    }
    if (trimmed.length > MAX_TRANSCRIPT_CHARS) {
      setFieldError(
        `Текст слишком длинный. Максимум ${count(MAX_TRANSCRIPT_CHARS)} символов, сейчас ${count(trimmed.length)}.`,
      );
      openText();
      return;
    }

    setFieldError(null);
    setProblem(null);
    setPlace(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setRequest({ kind: "loading" });
    setTab("result");
    revealDoc();
    // Кнопка отправки скрывается вместе с полем, поэтому фокус переводим на итоги
    requestAnimationFrame(() => resultRef.current?.focus({ preventScroll: true }));

    const outcome = await requestSummary(trimmed, controller.signal);
    // Отмена пользователем не ошибка: интерфейс уже переключили
    if (controller.signal.aborted) return;
    abortRef.current = null;
    if (!outcome.ok) {
      setRequest({ kind: "error", message: outcome.message });
      return;
    }
    update({ result: outcome.data, checked: [], updatedAt: Date.now() });
    setRequest({ kind: "none" });
    setEditing(false);
  }

  function cancelRequest() {
    stopRequest();
    setRequest({ kind: "none" });
    openText();
  }

  function editText(value: string) {
    if (fieldError) setFieldError(null);
    setPlace(null);
    const patch: Partial<Meeting> = {
      text: value,
      segments: segments ? syncSegments(segments, value) : null,
      updatedAt: Date.now(),
    };
    if (meeting.source === "sample") {
      // Изменённый пример это уже своя встреча
      setSampleId(null);
      Object.assign(patch, blankMeeting({ ...patch, title: suggestTitle(value, null) }));
      patch.result = result;
      patch.checked = meeting.checked;
    } else if (meeting.source === "paste") {
      patch.title = suggestTitle(value, null);
    }
    update(patch, "soon");
  }

  function onTabKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: Tab = tab === "text" ? "result" : "text";
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  /* ---------- Вид ---------- */

  const live = stage.kind === "recording" ? stage.take.live : stage.kind === "recognizing" ? stage.job.live : null;
  const showIntake = stage.kind === "meeting" && empty && !loading;

  function tapeFoot(): ReactNode {
    if (stage.kind === "recording") return <p className="tape-note">Громкость прямо сейчас</p>;
    if (stage.kind === "recognizing") return <p className="tape-note">{meeting.fileName ?? "Запись с микрофона"}</p>;
    if (stage.kind !== "meeting") return <p className="tape-note">Лента пока пустая</p>;
    if (audible) {
      return (
        <div className="player">
          <button
            type="button"
            className="play"
            onClick={player.toggle}
            disabled={player.failed}
            aria-label={player.playing ? "Пауза" : "Слушать запись"}
          >
            {player.playing ? (
              <Pause size={20} weight="fill" aria-hidden="true" />
            ) : (
              <Play size={20} weight="fill" aria-hidden="true" />
            )}
          </button>
          <p className="tape-note">
            {player.failed
              ? "Браузер не умеет проигрывать этот файл. Текст и время на месте."
              : `${formatClock(player.time)} из ${formatClock(duration)}`}
          </p>
        </div>
      );
    }
    if (meeting.source === "media" || meeting.source === "mic") {
      return (
        <p className="tape-note">
          {duration ? `${formatClock(duration)}. ` : ""}Звук не хранится: послушать запись можно было до перезагрузки.
        </p>
      );
    }
    return (
      <p className={`tape-note${overLimit ? " tape-over" : ""}`}>
        {duration ? `${formatClock(duration)}, ` : ""}
        {count(text.length)} из {count(MAX_TRANSCRIPT_CHARS)} символов
      </p>
    );
  }

  return (
    <div className="window">
      <nav className="rail" aria-label="Встречи">
        <button type="button" className="rail-new" onClick={() => guard(() => openNew(null))}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          Новая встреча
        </button>
        <div className="rail-group">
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
                  onClick={() => guard(() => openNew(sample))}
                >
                  <span className="rail-title">{sample.title}</span>
                  <span className="rail-note">{sample.note}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <HistoryList
          items={items}
          currentId={sampleId ? null : meeting.id}
          onOpen={(id) => guard(() => void openSaved(id))}
          onDelete={forget}
          onClear={() => forget(null)}
          notice={notice}
        />
      </nav>

      <section className="doc" ref={docRef} aria-labelledby={`${baseId}-title`} data-blank={showIntake || undefined}>
        <div className="doc-head">
          <h2 id={`${baseId}-title`} ref={titleRef} tabIndex={-1} title={meeting.title}>
            {meeting.title}
          </h2>
          {tabbed ? (
            <div className="doc-tools">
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
              {result && view.kind === "success" ? (
                <ExportMenu
                  input={{ title: meeting.title, date: meeting.createdAt, result, checked: meeting.checked, duration }}
                />
              ) : null}
            </div>
          ) : null}
        </div>

        {leave ? (
          <div className="notice" role="alert">
            <WarningCircle size={20} weight="fill" aria-hidden="true" />
            <p>{leave.text}</p>
            <button type="button" className="pill pill-dark" onClick={leave.run}>
              {leave.action}
            </button>
            <button type="button" className="pill pill-plain" onClick={() => setLeave(null)}>
              Продолжить
            </button>
          </div>
        ) : null}

        {problem ? (
          <div className="notice" role="alert">
            <WarningCircle size={20} weight="fill" aria-hidden="true" />
            <p>{problem}</p>
            <button type="button" className="pill pill-plain" onClick={() => setProblem(null)}>
              Понятно
            </button>
          </div>
        ) : null}

        {showIntake ? (
          <MeetingIntake onPick={() => fileRef.current?.click()} onRecord={openRecorder} />
        ) : (
          <MeetingTape
            peaks={stage.kind === "meeting" ? peaks : []}
            live={live}
            tapeKey={stage.kind === "recording" ? "take" : meeting.id}
            position={stage.kind === "meeting" ? position : null}
            playhead={audible && player.playing ? () => player.now() / duration : null}
            scanning={loading}
            marks={marks}
            onMark={openMark}
            seek={seek}
          >
            {tapeFoot()}
          </MeetingTape>
        )}

        <div className="doc-body">
          {stage.kind === "setup" ? (
            <RecorderSetup
              tab={stage.tab}
              asking={stage.asking}
              onStart={(source) => void record(source)}
              onCancel={() => openNew(null)}
            />
          ) : null}
          {stage.kind === "recording" ? (
            <RecorderConsole
              recorder={stage.take.recorder}
              stopping={stage.stopping}
              onStop={() => void finishRecording(stage.take)}
              onCancel={() => guard(() => openNew(null))}
            />
          ) : null}
          {stage.kind === "recognizing" ? (
            <MeetingRecognition job={stage.job} onCancel={() => stage.job.cancel()} />
          ) : null}
          {stage.kind === "failed" ? (
            <div className="stage">
              <div className="failure" role="alert" data-calm={stage.code === "cancelled" || undefined}>
                <h3>{stage.code === "cancelled" ? "Распознавание остановлено" : "Не получилось распознать запись"}</h3>
                <p>{stage.message}</p>
              </div>
              <div className="stage-actions">
                {RETRYABLE.includes(stage.code) ? (
                  <button
                    type="button"
                    className="pill pill-accent"
                    onClick={() => void recognize(stage.file, stage.source)}
                  >
                    <ArrowClockwise size={18} weight="bold" aria-hidden="true" />
                    Начать заново
                  </button>
                ) : null}
                <button type="button" className="pill pill-dark" onClick={() => fileRef.current?.click()}>
                  <UploadSimple size={18} weight="bold" aria-hidden="true" />
                  Другой файл
                </button>
                {stage.source === "mic" ? (
                  <button type="button" className="pill pill-plain" onClick={() => download(stage.file)}>
                    <DownloadSimple size={18} weight="bold" aria-hidden="true" />
                    Скачать запись
                  </button>
                ) : null}
                <button type="button" className="pill pill-plain" onClick={() => openNew(null)}>
                  Вставить текст
                </button>
              </div>
            </div>
          ) : null}

          {stage.kind === "meeting" ? (
            <form
              className="editor"
              id={panelId("text")}
              role={tabbed ? "tabpanel" : undefined}
              aria-labelledby={tabbed ? tabId("text") : undefined}
              hidden={tabbed && tab !== "text"}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!loading) void submit();
              }}
            >
              {reading ? (
                <MeetingTranscript
                  rows={rows}
                  active={activeRow}
                  place={place}
                  following={player.playing}
                  visible={tab === "text"}
                  onPick={pickRow}
                  pickLabel={audible ? "Слушать с" : "Показать на ленте"}
                />
              ) : (
                <>
                  <label className="visually-hidden" htmlFor={fieldId}>
                    Текст встречи
                  </label>
                  <textarea
                    ref={textareaRef}
                    id={fieldId}
                    value={text}
                    // Итоги должны относиться к тому тексту, который отправили
                    readOnly={loading}
                    onChange={(event) => editText(event.target.value)}
                    onPaste={(event) => {
                      const file = event.clipboardData.files[0];
                      if (!file || event.clipboardData.getData("text/plain")) return;
                      event.preventDefault();
                      void acceptFile(file);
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
                    rows={5}
                  />
                </>
              )}

              {fieldError ? (
                <p id={errorId} className="field-error" role="alert">
                  <WarningCircle size={20} weight="fill" aria-hidden="true" />
                  <span>{fieldError}</span>
                </p>
              ) : null}

              <div className="bar">
                <p id={hintId} className="bar-hint">
                  {loading
                    ? "Читаем встречу. Править текст можно после ответа"
                    : segments && !result
                      ? "Проверьте имена и цифры перед отправкой"
                      : "Ctrl + Enter тоже отправит текст"}
                </p>
                {!empty && (segments || result) ? (
                  <button
                    type="button"
                    className="pill pill-plain"
                    onClick={() => {
                      setPlace(null);
                      setEditing(reading);
                      if (reading) requestAnimationFrame(() => textareaRef.current?.focus());
                    }}
                  >
                    {reading ? (
                      <PencilSimple size={18} weight="bold" aria-hidden="true" />
                    ) : (
                      <Check size={18} weight="bold" aria-hidden="true" />
                    )}
                    {reading ? "Править" : "Готово"}
                  </button>
                ) : null}
                <button type="submit" className="pill pill-accent" disabled={loading}>
                  Сделать резюме
                  <ArrowUp size={18} weight="bold" aria-hidden="true" />
                </button>
              </div>
            </form>
          ) : null}

          <ResultPanel
            ref={resultRef}
            id={panelId("result")}
            labelledBy={tabId("result")}
            hidden={!tabbed || tab !== "result"}
            view={view}
            meetingText={calmText}
            checked={meeting.checked}
            onToggleTask={(index, value) => {
              const checked = (result?.tasks ?? []).map((_, i) => (i === index ? value : (meeting.checked[i] ?? false)));
              update({ checked });
            }}
            asks={meeting.asks}
            onAsksChange={(asks) => update({ asks })}
            locate={locate}
            onQuote={openQuote}
            focus={focus}
            onRetry={() => void submit()}
            onCancel={cancelRequest}
            onOpenText={openText}
          />

          <SideCard result={view.kind === "success" ? view.result : null} />
        </div>

        <input
          ref={fileRef}
          type="file"
          hidden
          accept={`${MEDIA_ACCEPT},${TEXT_ACCEPT}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Иначе повторный выбор того же файла не вызовет событие
            event.target.value = "";
            if (file) void acceptFile(file);
          }}
        />
        <audio ref={player.audioRef} preload="metadata" hidden />
      </section>

      <DropScreen onFiles={(files) => void acceptFile(files[0], files.length - 1)} />
    </div>
  );
}
