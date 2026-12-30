import { describe, expect, it } from "vitest";
import { formatResultAsText, parseResult, pluralTasks, tasksByAssignee } from "../src/lib/format";
import { createRateLimiter } from "../src/lib/rate-limit";

describe("pluralTasks", () => {
  it.each([
    [1, "1 задача"],
    [2, "2 задачи"],
    [4, "4 задачи"],
    [5, "5 задач"],
    [11, "11 задач"],
    [12, "12 задач"],
    [21, "21 задача"],
    [22, "22 задачи"],
    [100, "100 задач"],
  ])("%i -> %s", (count, expected) => {
    expect(pluralTasks(count)).toBe(expected);
  });
});

describe("tasksByAssignee", () => {
  it("считает задачи по людям в порядке появления и пропускает задачи без ответственного", () => {
    const task = (assignee: string | null) => ({ title: "Задача", assignee, deadline: null, quote: null });
    expect(tasksByAssignee([task("Софья"), task(null), task("Игорь"), task("Софья")])).toEqual([
      { name: "Софья", count: 2 },
      { name: "Игорь", count: 1 },
    ]);
    expect(tasksByAssignee([task(null)])).toEqual([]);
  });
});

describe("formatResultAsText", () => {
  it("печатает резюме и задачи, ответственного и срок только если они есть", () => {
    const text = formatResultAsText({
      summary: "Договорились выпустить версию.",
      tasks: [
        { title: "Подготовить макет", assignee: "Аня", deadline: "до вторника", quote: "Аня сделает макет" },
        { title: "Обновить договор", assignee: null, deadline: null, quote: null },
      ],
      decisions: [],
      questions: [],
    });
    expect(text).toBe(
      "Резюме встречи\nДоговорились выпустить версию.\n\nЗадачи\n- Аня: Подготовить макет (срок: до вторника)\n- Обновить договор",
    );
  });

  it("печатает решения и открытые вопросы", () => {
    const text = formatResultAsText({
      summary: "Итог.",
      tasks: [],
      decisions: [{ text: "Выпускаем в пятницу", quote: null }],
      questions: [{ text: "Кто пишет справку", quote: null }],
    });
    expect(text).toBe(
      "Резюме встречи\nИтог.\n\nЗадачи\nНа встрече задачи не обсуждали.\n\nРешения\n- Выпускаем в пятницу\n\nОткрытые вопросы\n- Кто пишет справку",
    );
  });

  it("без задач прямо об этом пишет", () => {
    const text = formatResultAsText({ summary: "Подвели итоги.", tasks: [], decisions: [], questions: [] });
    expect(text).toContain("На встрече задачи не обсуждали.");
  });
});

describe("parseResult", () => {
  it("принимает корректный ответ и приводит отсутствующие поля к null", () => {
    expect(parseResult({ summary: "ок", tasks: [{ title: "Т" }] })).toEqual({
      summary: "ок",
      tasks: [{ title: "Т", assignee: null, deadline: null, quote: null }],
      decisions: [],
      questions: [],
    });
  });

  it("читает цитаты, решения и открытые вопросы", () => {
    const data = {
      summary: "ок",
      tasks: [{ title: "Т", assignee: "А", deadline: "в среду", quote: "ц" }],
      decisions: [{ text: "Р", quote: "цр" }],
      questions: [{ text: "В" }],
    };
    expect(parseResult(data)).toEqual({ ...data, questions: [{ text: "В", quote: null }] });
  });

  it.each([
    ["null", null],
    ["строка", "ответ"],
    ["нет tasks", { summary: "ок" }],
    ["tasks не массив", { summary: "ок", tasks: {} }],
    ["summary не строка", { summary: 1, tasks: [] }],
    ["задача не объект", { summary: "ок", tasks: ["x"] }],
    ["у задачи нет названия", { summary: "ок", tasks: [{ assignee: "А" }] }],
    ["решения не массив", { summary: "ок", tasks: [], decisions: {} }],
    ["у вопроса нет текста", { summary: "ок", tasks: [], questions: [{ quote: "ц" }] }],
    ["ответственный не строка", { summary: "ок", tasks: [{ title: "Т", assignee: 5 }] }],
  ])("отклоняет: %s", (_name, data) => {
    expect(parseResult(data)).toBeNull();
  });
});

describe("createRateLimiter", () => {
  it("пропускает limit запросов, потом отдаёт секунды ожидания", () => {
    const limiter = createRateLimiter(2, 10_000);
    expect(limiter.check("a", 0)).toBe(0);
    expect(limiter.check("a", 1_000)).toBe(0);
    expect(limiter.check("a", 2_000)).toBe(8);
  });

  it("после окна счётчик сбрасывается", () => {
    const limiter = createRateLimiter(1, 10_000);
    expect(limiter.check("a", 0)).toBe(0);
    expect(limiter.check("a", 5_000)).toBeGreaterThan(0);
    expect(limiter.check("a", 10_000)).toBe(0);
  });

  it("ключи считаются отдельно", () => {
    const limiter = createRateLimiter(1, 10_000);
    expect(limiter.check("a", 0)).toBe(0);
    expect(limiter.check("b", 0)).toBe(0);
  });
});
