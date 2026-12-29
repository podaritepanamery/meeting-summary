import type { MeetingResult, Task } from "./schema";

/** Склонение по числу: 1 задача, 2 задачи, 5 задач. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function pluralTasks(count: number): string {
  return `${count} ${plural(count, "задача", "задачи", "задач")}`;
}

export type AssigneeCount = { name: string; count: number };

/** Сколько задач у каждого названного ответственного, в порядке появления. Задачи без ответственного не считаем. */
export function tasksByAssignee(tasks: Task[]): AssigneeCount[] {
  const counts = new Map<string, number>();
  for (const { assignee } of tasks) {
    if (assignee) counts.set(assignee, (counts.get(assignee) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count }));
}

function taskLine(task: Task): string {
  const who = task.assignee ? `${task.assignee}: ` : "";
  const when = task.deadline ? ` (срок: ${task.deadline})` : "";
  return `- ${who}${task.title}${when}`;
}

/** Результат в виде обычного текста: удобно вставить в чат или письмо. */
export function formatResultAsText(result: MeetingResult): string {
  const tasks = result.tasks.length
    ? result.tasks.map(taskLine).join("\n")
    : "На встрече задачи не обсуждали.";
  return `Резюме встречи\n${result.summary}\n\nЗадачи\n${tasks}`;
}

/**
 * Проверка ответа сервера на клиенте. Не тянем сюда zod, чтобы не раздувать бандл.
 * Возвращает null, если ответ не похож на результат.
 */
export function parseResult(data: unknown): MeetingResult | null {
  if (typeof data !== "object" || data === null) return null;
  const { summary, tasks } = data as { summary?: unknown; tasks?: unknown };
  if (typeof summary !== "string" || !Array.isArray(tasks)) return null;

  const parsed: Task[] = [];
  for (const item of tasks) {
    if (typeof item !== "object" || item === null) return null;
    const { title, assignee, deadline } = item as Record<string, unknown>;
    if (typeof title !== "string") return null;
    if (assignee != null && typeof assignee !== "string") return null;
    if (deadline != null && typeof deadline !== "string") return null;
    parsed.push({ title, assignee: (assignee as string | null) ?? null, deadline: (deadline as string | null) ?? null });
  }
  return { summary, tasks: parsed };
}
