// Заглушка API Anthropic для локальных проверок интерфейса и сервера без ключа и без расходов.
//
// Запуск:  npm run mock-llm
// Затем в .env.local:  ANTHROPIC_API_KEY=test   ANTHROPIC_BASE_URL=http://127.0.0.1:8787
//
// ВАЖНО: это НЕ модель. Ответы заготовлены заранее, она проверяет только то, что
// приложение правильно отправляет запрос, разбирает ответ и показывает ошибки.
// Качество резюме проверяется только на настоящей модели.
//
// Сценарии включаются меткой в тексте встречи:
//   [[429]]  лимит запросов      [[500]]  сбой провайдера     [[401]]  неверный ключ
//   [[529]]  модель перегружена  [[garbage]]  ответ не JSON    [[refusal]]  отказ модели
//   [[slow]] ответ через 6 секунд

import http from "node:http";

const PORT = Number(process.env.PORT || 8787);
let lastRequest = null;

const CANNED = [
  {
    match: /Аня подготовит макет/,
    result: {
      summary: "Команда договорилась выпустить первую версию в пятницу.",
      tasks: [
        { title: "Подготовить макет", assignee: "Аня", deadline: null },
        { title: "Проверить форму", assignee: "Борис", deadline: null },
      ],
    },
  },
  {
    match: /Марина:/,
    result: {
      summary:
        "Команда готовит запуск обновлённого каталога и покажет его партнёрам в четверг. Бэкенд почти готов, остался импорт цен. Вопрос проверки на старых телефонах остался открытым, цены на новый тариф пока не утверждены.",
      tasks: [
        { title: "Переписать импорт цен", assignee: "Игорь", deadline: "до среды" },
        { title: "Переделать кнопку «В корзину» на мобильных", assignee: "Софья", deadline: "до вторника" },
        { title: "Написать текст приглашения партнёрам и прислать Марине", assignee: "Софья", deadline: "завтра" },
        { title: "Отправить партнёрам приглашение на показ", assignee: "Марина", deadline: null },
      ],
    },
  },
  {
    match: /Олег:/,
    result: {
      summary:
        "Подвели итоги квартала. Выручка выросла на восемь процентов, это чуть ниже плана из-за сезонного спада в сентябре. Вернулись почти все ушедшие весной клиенты, время ответа поддержки сократилось до двух часов. Менять ничего не стали.",
      tasks: [],
    },
  },
];

function cannedFor(transcript) {
  const hit = CANNED.find((item) => item.match.test(transcript));
  if (hit) return hit.result;
  const first = transcript.split(/(?<=[.!?])\s/)[0]?.slice(0, 200) ?? "";
  return { summary: `Заглушка. Начало текста: ${first}`, tasks: [] };
}

function errorBody(type, message) {
  return JSON.stringify({ type: "error", error: { type, message } });
}

function messageBody(text, stopReason = "end_turn") {
  return JSON.stringify({
    id: "msg_mock_0001",
    type: "message",
    role: "assistant",
    model: "mock-model",
    content: [{ type: "text", text }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 80 },
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/__last") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(lastRequest, null, 2));
    return;
  }

  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      /* пустое тело */
    }
    lastRequest = { url: req.url, headers: { "x-api-key": req.headers["x-api-key"] ? "<set>" : null }, body };

    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(payload);
    };

    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
      send(404, errorBody("not_found_error", "not found"));
      return;
    }

    const transcript = String(body?.messages?.[0]?.content ?? "");
    console.log(`[mock] ${req.url} (текст ${transcript.length} симв.)`);

    if (transcript.includes("[[401]]")) return send(401, errorBody("authentication_error", "invalid x-api-key"));
    if (transcript.includes("[[429]]")) return send(429, errorBody("rate_limit_error", "rate limited"), { "retry-after": "1" });
    if (transcript.includes("[[500]]")) return send(500, errorBody("api_error", "internal error"));
    if (transcript.includes("[[529]]")) return send(529, errorBody("overloaded_error", "overloaded"));
    if (transcript.includes("[[garbage]]")) return send(200, messageBody("это совсем не JSON"));
    if (transcript.includes("[[refusal]]")) return send(200, messageBody("", "refusal"));

    const delay = transcript.includes("[[slow]]") ? 6000 : 1400;
    setTimeout(() => send(200, messageBody(JSON.stringify(cannedFor(transcript)))), delay);
  });
});

server.listen(PORT, "127.0.0.1", () => console.log(`[mock] заглушка Anthropic API на http://127.0.0.1:${PORT}`));
