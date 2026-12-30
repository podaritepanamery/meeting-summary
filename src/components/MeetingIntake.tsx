"use client";

import { Microphone, UploadSimple } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { scrollBehavior } from "./useReducedMotion";

type IntakeProps = {
  onPick: () => void;
  onRecord: () => void;
};

/** Пустая лента: сюда кладут запись. Стоит на месте ленты, пока у встречи нет текста. */
export function MeetingIntake({ onPick, onRecord }: IntakeProps) {
  return (
    <div className="intake">
      <div className="intake-text">
        <h3>Есть запись или файл с текстом?</h3>
        <p>Аудио и видео до 3 часов, субтитры, txt. Запись остаётся на вашем устройстве.</p>
      </div>
      <div className="intake-actions">
        <button type="button" className="pill pill-dark" onClick={onPick}>
          <UploadSimple size={18} weight="bold" aria-hidden="true" />
          Выбрать файл
        </button>
        <button type="button" className="pill pill-plain" onClick={onRecord}>
          <Microphone size={18} weight="fill" aria-hidden="true" />
          Записать
        </button>
      </div>
    </div>
  );
}

type DropKind = "media" | "text" | "unknown";

const DROP_TEXT: Record<DropKind, string> = {
  media: "Распознаем речь прямо на этом устройстве. Запись никуда не уйдёт.",
  text: "Откроем текст встречи. Имена и время из субтитров сохранятся.",
  unknown: "Подойдут аудио и видео, субтитры vtt и srt, текст txt и md.",
};

/** Перетаскиваются именно файлы, а не выделенный текст или картинка со страницы. */
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

function kindOf(event: DragEvent): DropKind {
  const item = Array.from(event.dataTransfer?.items ?? []).find((entry) => entry.kind === "file");
  if (/^(audio|video)\//.test(item?.type ?? "")) return "media";
  return item?.type.startsWith("text/") ? "text" : "unknown";
}

/** Экран приёма файла на всю страницу. Струна ленты прогибается под файлом, который над ней держат. */
export function DropScreen({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [kind, setKind] = useState<DropKind | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const accept = useRef(onFiles);
  useEffect(() => {
    accept.current = onFiles;
  });

  useEffect(() => {
    let frame = 0;
    const still = scrollBehavior() === "auto";

    const close = () => {
      cancelAnimationFrame(frame);
      setKind(null);
    };
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setKind(kindOf(event));
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      if (still) return;
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const path = pathRef.current;
        const box = path?.ownerSVGElement?.getBoundingClientRect();
        if (!path || !box || !box.width) return;
        path.setAttribute("d", bend((clientX - box.left) / box.width, (clientY - box.top) / box.height));
      });
    };
    const onLeave = (event: DragEvent) => {
      // Экран приёма закрывает всю страницу: раз ушли с него, файл унесли из окна
      if (event.target === screenRef.current) close();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Без этого браузер откроет файл вместо страницы, и введённый текст пропадёт
      event.preventDefault();
      close();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) accept.current(files);
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  if (!kind) return null;
  return (
    <div className="drop" ref={screenRef} role="status">
      <p className="drop-title">Отпустите файл</p>
      <svg className="drop-string" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
        <path ref={pathRef} d={bend(0.5, 0.5)} vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="drop-note">{DROP_TEXT[kind]}</p>
    </div>
  );
}

/** Струна, закреплённая по краям и прогнутая в точке (x, y), обе от 0 до 1. */
function bend(x: number, y: number): string {
  const at = Math.max(0.08, Math.min(0.92, x)) * 1000;
  const depth = 100 + Math.max(-90, Math.min(90, (y - 0.5) * 200));
  return `M0 100C${at * 0.55} 100 ${at * 0.75} ${depth} ${at} ${depth}S${at + (1000 - at) * 0.45} 100 1000 100`;
}
