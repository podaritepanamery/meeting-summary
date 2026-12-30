/**
 * Контракт версии 2: свойства компонентов на стыке двух агентов интерфейса.
 * E1 (каркас, приём записи, лента, плеер) подключает компоненты E2 (итоги, вопрос, история, выгрузка)
 * только с этими свойствами. Владелец файла: оркестратор, агенты его не правят.
 */
import type { MeetingResult } from "@/lib/schema";
import type { AskEntry, ExportInput, ItemKind, MeetingMeta, QuoteLocation } from "@/lib/types";

export type ResultView =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "success"; result: MeetingResult }
  | { kind: "error"; message: string };

/** Пункт итогов, на который надо обратить внимание (нажали отметку на ленте). nonce меняется при каждом нажатии. */
export type ResultFocus = { kind: ItemKind; index: number; nonce: number };

/** ResultPanel (E2): панель «Итоги». Резюме, задачи, решения, открытые вопросы и блок «Спросить». */
export type ResultPanelProps = {
  id: string;
  labelledBy: string;
  hidden: boolean;
  view: ResultView;
  /** Текст встречи: нужен блоку «Спросить» для запроса. */
  meetingText: string;
  /** Галочки задач, checked[i] для result.tasks[i]. */
  checked: boolean[];
  onToggleTask: (index: number, value: boolean) => void;
  /** Вопросы и ответы по этой встрече. Запрос делает сам блок «Спросить» (requestAnswer из "@/lib/client"). */
  asks: AskEntry[];
  onAsksChange: (asks: AskEntry[]) => void;
  /** Где цитата в тексте: чтобы показать время рядом с цитатой. null: место не найдено. */
  locate: (quote: string) => QuoteLocation | null;
  /** Нажали на цитату: каркас покажет это место в тексте и поставит плеер на это время. */
  onQuote: (quote: string, kind: ItemKind, index: number) => void;
  /** Пункт, который надо подсветить и подвести в поле зрения. */
  focus: ResultFocus | null;
  onRetry: () => void;
  onCancel: () => void;
  onOpenText: () => void;
};

/** HistoryList (E2): список сохранённых встреч внутри левой колонки. Пустой список ничего не рисует. */
export type HistoryListProps = {
  items: MeetingMeta[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** Удалить все. Подтверждение спрашивает сам компонент. */
  onClear: () => void;
  /** Сообщение о проблеме с хранилищем (переполнено, запрещено) или null. */
  notice: string | null;
};

/** ExportMenu (E2): скачать Markdown, скопировать всё, сообщение участникам. Стоит в шапке документа. */
export type ExportMenuProps = {
  input: ExportInput;
};

/** SideCard (E2): карточка справа. До итогов объясняет, что получится, после показывает ответственных. */
export type SideCardProps = {
  result: MeetingResult | null;
};
