import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errors } from "../src/lib/errors";
import { handleSummarize, type HandlerDeps } from "../src/lib/handler";
import { createRateLimiter } from "../src/lib/rate-limit";
import { MAX_TRANSCRIPT_CHARS, type MeetingResult } from "../src/lib/schema";

const RESULT: MeetingResult = {
  summary: "Команда договорилась выпустить первую версию в пятницу.",
  tasks: [
    { title: "Подготовить макет", assignee: "Аня", deadline: null, quote: "Аня подготовит макет" },
    { title: "Проверить форму", assignee: "Борис", deadline: null, quote: null },
  ],
  decisions: [{ text: "Первую версию выпускают в пятницу", quote: "выпустить первую версию в пятницу" }],
  questions: [],
};

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/summarize", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makeDeps(overrides: Partial<HandlerDeps> = {}) {
  const summarize = vi.fn().mockResolvedValue(RESULT);
  const getClient = vi.fn(() => ({}) as Anthropic);
  const deps: HandlerDeps = {
    getClient,
    limiter: createRateLimiter(100, 60_000),
    summarize,
    ...overrides,
  };
  return { deps, summarize, getClient };
}

afterEach(() => vi.restoreAllMocks());

describe("POST /api/summarize: проверка входа", () => {
  it.each([
    ["пустая строка", { text: "" }],
    ["только пробелы", { text: "   \n\t  " }],
  ])("%s: 400 и модель не вызывается", async (_name, body) => {
    const { deps, summarize, getClient } = makeDeps();
    const response = await handleSummarize(post(body), deps);

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("empty_text");
    expect(summarize).not.toHaveBeenCalled();
    expect(getClient).not.toHaveBeenCalled();
  });

  it.each([
    ["сломанный JSON", "{text:"],
    ["нет поля text", { foo: 1 }],
    ["text не строка", { text: 42 }],
    ["тело не объект", "[]"],
    ["null", "null"],
  ])("%s: 400 bad_request", async (_name, body) => {
    const { deps, summarize } = makeDeps();
    const response = await handleSummarize(post(body), deps);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("bad_request");
    expect(summarize).not.toHaveBeenCalled();
  });

  it("слишком длинный текст: 413", async () => {
    const { deps, summarize } = makeDeps();
    const response = await handleSummarize(post({ text: "а".repeat(MAX_TRANSCRIPT_CHARS + 1) }), deps);
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("text_too_long");
    expect(summarize).not.toHaveBeenCalled();
  });

  it("предел: 200 000 символов", () => {
    expect(MAX_TRANSCRIPT_CHARS).toBe(200_000);
  });

  it("текст ровно на границе лимита принимается", async () => {
    const { deps, summarize } = makeDeps();
    const response = await handleSummarize(post({ text: "а".repeat(MAX_TRANSCRIPT_CHARS) }), deps);
    expect(response.status).toBe(200);
    expect(summarize).toHaveBeenCalledOnce();
  });

  it("огромное тело отсекается до разбора", async () => {
    const { deps } = makeDeps();
    const response = await handleSummarize(post("x".repeat(MAX_TRANSCRIPT_CHARS * 3 + 1)), deps);
    expect(response.status).toBe(413);
  });
});

describe("POST /api/summarize: успех", () => {
  it("отдаёт результат, не кэшируется, в модель уходит обрезанный текст", async () => {
    const { deps, summarize } = makeDeps({ model: "claude-sonnet-5-6" });
    const response = await handleSummarize(post({ text: "  Аня подготовит макет  " }), deps);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(RESULT);
    expect(summarize).toHaveBeenCalledWith("Аня подготовит макет", expect.objectContaining({ model: "claude-sonnet-5-6" }));
  });
});

describe("POST /api/summarize: ошибки", () => {
  it("нет ключа: 503 и понятное сообщение", async () => {
    const { deps } = makeDeps({
      getClient: () => {
        throw errors.notConfigured();
      },
      summarize: undefined,
    });
    const response = await handleSummarize(post({ text: "привет" }), deps);
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error.code).toBe("not_configured");
    expect(body.error.message).toContain("ключ");
  });

  it("сбой модели: ошибка переведена, подробностей наружу нет", async () => {
    const boom = Anthropic.APIError.generate(401, { error: { message: "invalid x-api-key sk-ant-SECRET" } }, "x", new Headers());
    const { deps } = makeDeps({ summarize: vi.fn().mockRejectedValue(boom) });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await handleSummarize(post({ text: "привет" }), deps);
    const raw = await response.text();
    expect(response.status).toBe(502);
    expect(raw).toContain("upstream_auth");
    expect(raw).not.toContain("SECRET");
  });

  it("в лог попадает только код ошибки, текст встречи не попадает", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = makeDeps({ summarize: vi.fn().mockRejectedValue(new Error("boom")) });

    const response = await handleSummarize(post({ text: "СЕКРЕТНЫЙ ТЕКСТ ВСТРЕЧИ" }), deps);
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("СЕКРЕТНЫЙ");
  });
});

describe("POST /api/summarize: лимит запросов", () => {
  it("после лимита отвечает 429 с Retry-After, другой клиент не затронут", async () => {
    const { deps } = makeDeps({ limiter: createRateLimiter(2, 60_000) });
    const asClient = (ip: string) => post({ text: "привет" }, { "x-forwarded-for": ip });

    expect((await handleSummarize(asClient("1.1.1.1"), deps)).status).toBe(200);
    expect((await handleSummarize(asClient("1.1.1.1"), deps)).status).toBe(200);

    const blocked = await handleSummarize(asClient("1.1.1.1"), deps);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await blocked.json()).error.code).toBe("rate_limited");

    expect((await handleSummarize(asClient("2.2.2.2"), deps)).status).toBe(200);
  });

  it("пустые запросы лимит не расходуют", async () => {
    const { deps } = makeDeps({ limiter: createRateLimiter(1, 60_000) });
    await handleSummarize(post({ text: "" }), deps);
    await handleSummarize(post({ text: "" }), deps);
    expect((await handleSummarize(post({ text: "привет" }), deps)).status).toBe(200);
  });
});
