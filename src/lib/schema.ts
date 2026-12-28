import { z } from "zod";

/** Максимальная длина текста встречи (символов). Лимит один и для клиента, и для сервера. */
export const MAX_TRANSCRIPT_CHARS = 30_000;

/** Одна задача. Ответственный и срок есть только если их назвали на встрече. */
export const TaskSchema = z.object({
  title: z
    .string()
    .describe("Что нужно сделать, одной короткой фразой. Без имени и срока внутри."),
  assignee: z
    .string()
    .nullable()
    .describe("Имя ответственного, только если его назвали на встрече. Иначе null."),
  deadline: z
    .string()
    .nullable()
    .describe(
      "Срок именно этой задачи, как его сказали на встрече. Иначе null. Дата события или релиза не срок задачи.",
    ),
});

/** Ответ модели и ответ нашего API. Пустой список задач значит, что задач не обсуждали. */
export const MeetingResultSchema = z.object({
  summary: z.string().describe("Краткое резюме встречи: о чём говорили и к чему пришли."),
  tasks: z.array(TaskSchema).describe("Задачи со встречи. Пустой массив, если задач не было."),
});

export type Task = z.infer<typeof TaskSchema>;
export type MeetingResult = z.infer<typeof MeetingResultSchema>;

/** Форма ошибки, которую API отдаёт клиенту. */
export type ApiError = {
  error: {
    code: string;
    message: string;
    /** Через сколько секунд можно повторить (для лимита запросов). */
    retryAfter?: number;
  };
};
