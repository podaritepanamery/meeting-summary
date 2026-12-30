import { z } from "zod";
import { MAX_QUESTION_CHARS, MAX_TRANSCRIPT_CHARS } from "./limits";

export { MAX_QUESTION_CHARS, MAX_TRANSCRIPT_CHARS };

/*
 * Контракт версии 2: форма ответа модели и нашего API.
 * Имена и типы полей заморожены оркестратором. Описания (describe) правит агент C.
 * В браузер отсюда берём только типы (import type), чтобы не тянуть zod в бандл.
 */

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
  quote: z
    .string()
    .nullable()
    .describe("Дословный непрерывный кусок текста встречи, 3-15 слов, из которого видна эта задача. Иначе null."),
});

/** Решение, принятое на встрече. */
export const DecisionSchema = z.object({
  text: z.string().describe("Что решили, одной короткой фразой, понятной без контекста."),
  quote: z
    .string()
    .nullable()
    .describe("Дословный непрерывный кусок текста встречи, 3-15 слов. Иначе null."),
});

/** Вопрос, который остался открытым или отложен. */
export const OpenQuestionSchema = z.object({
  text: z.string().describe("Что осталось нерешённым или отложено, одной короткой фразой."),
  quote: z
    .string()
    .nullable()
    .describe("Дословный непрерывный кусок текста встречи, 3-15 слов. Иначе null."),
});

/**
 * Ответ модели и ответ POST /api/summarize.
 * Пустой список задач значит, что задач не обсуждали. Цитаты, которых нет в тексте, сервер заменяет на null.
 */
export const MeetingResultSchema = z.object({
  summary: z.string().describe("Краткое резюме встречи: о чём говорили и к чему пришли."),
  tasks: z.array(TaskSchema).describe("Задачи со встречи. Пустой массив, если задач не было."),
  decisions: z.array(DecisionSchema).describe("Принятые решения. Пустой массив, если решений не было."),
  questions: z
    .array(OpenQuestionSchema)
    .describe("Открытые и отложенные вопросы. Пустой массив, если таких не было."),
});

/** Ответ POST /api/ask. Запрос: { text: string, question: string }. */
export const AskAnswerSchema = z.object({
  found: z.boolean().describe("true, если ответ есть в тексте встречи."),
  answer: z.string().describe("Короткий ответ по тексту встречи. Если ответа в тексте нет, так и сказать."),
  quote: z
    .string()
    .nullable()
    .describe("Дословный непрерывный кусок текста встречи, 3-15 слов, на котором основан ответ. Иначе null."),
});

export type Task = z.infer<typeof TaskSchema>;
export type Decision = z.infer<typeof DecisionSchema>;
export type OpenQuestion = z.infer<typeof OpenQuestionSchema>;
export type MeetingResult = z.infer<typeof MeetingResultSchema>;
export type AskAnswer = z.infer<typeof AskAnswerSchema>;

/** Форма ошибки, которую API отдаёт клиенту. */
export type ApiError = {
  error: {
    code: string;
    message: string;
    /** Через сколько секунд можно повторить (для лимита запросов). */
    retryAfter?: number;
  };
};
