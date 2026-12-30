import { errors } from "./errors";
import { checkTranscript, readJsonObject, respond, takeSlot, type ModelRouteDeps } from "./handler";
import { ASK_SYSTEM_PROMPT, buildAskMessage } from "./prompt";
import { AskAnswerSchema, MAX_QUESTION_CHARS, type AskAnswer } from "./schema";
import { DEFAULT_MODEL, callModel, plainDashes, quoteCleaner, type ModelOptions } from "./summarize";

/** Ответ, если модель сказала «нет в тексте», но сама ничего не написала. */
export const NOT_FOUND_ANSWER = "В тексте встречи этого нет.";

/**
 * Приводит ответ модели к обещанному виду: цитата только из текста встречи,
 * а у ответа «в тексте этого нет» цитаты не бывает.
 */
export function normalizeAnswer(raw: AskAnswer, transcript: string): AskAnswer {
  const answer = plainDashes(raw.answer);
  if (!raw.found) return { found: false, answer: answer || NOT_FOUND_ANSWER, quote: null };
  if (!answer) throw errors.badOutput();
  return { found: true, answer, quote: quoteCleaner(transcript)(raw.quote) };
}

/** Отвечает на вопрос только по тексту встречи. */
export async function askMeeting(transcript: string, question: string, options: ModelOptions): Promise<AskAnswer> {
  const raw = await callModel(
    {
      system: ASK_SYSTEM_PROMPT,
      message: buildAskMessage(transcript, question),
      schema: AskAnswerSchema,
      maxTokens: 16_000,
    },
    options,
  );
  return normalizeAnswer(raw, transcript);
}

export type AskDeps = ModelRouteDeps & { ask?: typeof askMeeting };

function checkQuestion(value: unknown): string {
  if (typeof value !== "string") throw errors.badRequest();
  const question = value.trim();
  if (!question) throw errors.emptyQuestion();
  if (question.length > MAX_QUESTION_CHARS) throw errors.questionTooLong(MAX_QUESTION_CHARS);
  return question;
}

/** Вся логика маршрута POST /api/ask: тело { text, question }, ответ AskAnswer или ApiError. */
export function handleAsk(request: Request, deps: AskDeps): Promise<Response> {
  return respond("ask", async () => {
    const body = await readJsonObject(request);
    const text = checkTranscript(body.text);
    const question = checkQuestion(body.question);
    takeSlot(request, deps.limiter);
    const run = deps.ask ?? askMeeting;
    return run(text, question, {
      client: deps.getClient(),
      model: deps.model ?? DEFAULT_MODEL,
      signal: request.signal,
    });
  });
}
