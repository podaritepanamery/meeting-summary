/**
 * Выгрузка итогов. Функции чистые: файл и буфер обмена делает интерфейс.
 * Пустые разделы не выводятся; ответственный и срок только если их назвали.
 */
import { formatClock } from "./transcript";
import type { Task } from "./schema";
import type { ExportInput } from "./types";

const NO_TASKS = "На встрече задачи не обсуждали.";

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function russianDate(date: number): string {
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .format(date)
    .replace(/\s*г\.$/, "");
}

function subtitle({ date, duration }: ExportInput): string {
  return duration ? `${russianDate(date)}, запись ${formatClock(duration)}` : russianDate(date);
}

function details(task: Task): string {
  const parts = [
    task.assignee ? `Ответственный: ${oneLine(task.assignee)}` : null,
    task.deadline ? `Срок: ${oneLine(task.deadline)}` : null,
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

/** Итоги в Markdown: заголовок, дата, резюме, задачи с галочками, решения, открытые вопросы. */
export function toMarkdown(input: ExportInput): string {
  const { result, checked } = input;
  const blocks = [`# ${oneLine(input.title)}`, subtitle(input)];
  if (result.summary.trim()) blocks.push("## Резюме", result.summary.trim());
  blocks.push(
    "## Задачи",
    result.tasks.length
      ? result.tasks
          .map((task, i) => `- [${checked[i] ? "x" : " "}] ${oneLine(task.title)}${details(task)}`)
          .join("\n")
      : NO_TASKS,
  );
  const notes = (heading: string, items: { text: string }[]) => {
    if (items.length) blocks.push(heading, items.map((item) => `- ${oneLine(item.text)}`).join("\n"));
  };
  notes("## Решения", result.decisions);
  notes("## Открытые вопросы", result.questions);
  return `${blocks.join("\n\n")}\n`;
}

/** Итоги обычным текстом для кнопки «Скопировать всё». */
export function toPlainText(input: ExportInput): string {
  const { result, checked } = input;
  const blocks = [`${oneLine(input.title)}\n${subtitle(input)}`];
  if (result.summary.trim()) blocks.push(`Резюме\n${result.summary.trim()}`);
  const tasks = result.tasks.map(
    (task, i) => `${i + 1}. ${oneLine(task.title)}${details(task)}${checked[i] ? " [сделано]" : ""}`,
  );
  blocks.push(`Задачи\n${tasks.length ? tasks.join("\n") : NO_TASKS}`);
  const notes = (heading: string, items: { text: string }[]) => {
    if (items.length) blocks.push(`${heading}\n${items.map((item) => `• ${oneLine(item.text)}`).join("\n")}`);
  };
  notes("Решения", result.decisions);
  notes("Открытые вопросы", result.questions);
  return blocks.join("\n\n");
}

/** Готовое сообщение участникам: что решили и кто что делает к какому сроку. */
export function toParticipantsMessage(input: ExportInput): string {
  const { result, checked } = input;
  const blocks = [`Коллеги, итоги встречи «${oneLine(input.title)}», ${russianDate(input.date)}.`];
  const notes = (heading: string, items: { text: string }[]) => {
    if (items.length) blocks.push(`${heading}\n${items.map((item) => `• ${oneLine(item.text)}`).join("\n")}`);
  };
  // Без решений и задач сообщение было бы пустым: тогда пересказываем, о чём говорили.
  if (!result.decisions.length && !result.tasks.length && result.summary.trim()) blocks.push(result.summary.trim());
  notes("Что решили:", result.decisions);
  const tasks = result.tasks.map((task, i) => {
    const who = task.assignee ? `${oneLine(task.assignee)}: ` : "";
    const when = task.deadline ? `, срок: ${oneLine(task.deadline)}` : "";
    return `• ${who}${oneLine(task.title)}${when}${checked[i] ? " (уже сделано)" : ""}`;
  });
  blocks.push(tasks.length ? `Кто что делает:\n${tasks.join("\n")}` : NO_TASKS);
  notes("Остались открытыми:", result.questions);
  return blocks.join("\n\n");
}

const LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Имя файла для скачивания, например "itogi-planerka-2026-12-30.md". Только безопасные символы. */
export function markdownFileName(title: string, date: number): string {
  const slug = Array.from(title.toLowerCase(), (char) => LATIN[char] ?? char)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-+|-+$/g, "");
  // Дата по часам пользователя, а не по UTC: та же, что и внутри файла.
  const day = new Date(date);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `itogi-${slug || "vstrechi"}-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}.md`;
}
