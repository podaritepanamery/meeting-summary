import { describe, expect, it } from "vitest";
import { markdownFileName, toMarkdown, toParticipantsMessage, toPlainText } from "../src/lib/export";
import type { ExportInput } from "../src/lib/types";

const date = new Date(2026, 11, 30, 0, 30).getTime();

const full: ExportInput = {
  title: "Планёрка",
  date,
  duration: 75,
  checked: [false, true],
  result: {
    summary: "Договорились выпустить версию в пятницу.",
    tasks: [
      { title: "Подготовить макет", assignee: "Аня", deadline: "до вторника", quote: "q" },
      { title: "Проверить форму", assignee: null, deadline: null, quote: null },
    ],
    decisions: [{ text: "Выпуск в пятницу", quote: null }],
    questions: [{ text: "Кто напишет справку", quote: null }],
  },
};

const empty: ExportInput = {
  title: "Созвон",
  date,
  duration: null,
  checked: [],
  result: { summary: "Обсудили новости.", tasks: [], decisions: [], questions: [] },
};

describe("выгрузка", () => {
  it("Markdown с задачами", () => {
    expect(toMarkdown(full)).toBe(
      "# Планёрка\n\n30 декабря 2026, запись 1:15\n\n## Резюме\n\nДоговорились выпустить версию в пятницу.\n\n" +
        "## Задачи\n\n- [ ] Подготовить макет (Ответственный: Аня, Срок: до вторника)\n- [x] Проверить форму\n\n" +
        "## Решения\n\n- Выпуск в пятницу\n\n## Открытые вопросы\n\n- Кто напишет справку\n",
    );
  });

  it("Markdown без задач: фраза вместо списка, пустых разделов нет", () => {
    expect(toMarkdown(empty)).toBe(
      "# Созвон\n\n30 декабря 2026\n\n## Резюме\n\nОбсудили новости.\n\n## Задачи\n\nНа встрече задачи не обсуждали.\n",
    );
  });

  it("сообщение участникам с задачами: без разметки", () => {
    expect(toParticipantsMessage(full)).toBe(
      "Коллеги, итоги встречи «Планёрка», 30 декабря 2026.\n\nЧто решили:\n• Выпуск в пятницу\n\n" +
        "Кто что делает:\n• Аня: Подготовить макет, срок: до вторника\n• Проверить форму (уже сделано)\n\n" +
        "Остались открытыми:\n• Кто напишет справку",
    );
  });

  it("сообщение участникам без задач", () => {
    expect(toParticipantsMessage(empty)).toBe(
      "Коллеги, итоги встречи «Созвон», 30 декабря 2026.\n\nОбсудили новости.\n\nНа встрече задачи не обсуждали.",
    );
  });

  it("обычный текст", () => {
    const text = toPlainText(full);
    expect(text).toContain("1. Подготовить макет (Ответственный: Аня, Срок: до вторника)\n2. Проверить форму [сделано]");
    expect(toPlainText(empty)).toContain("На встрече задачи не обсуждали.");
    expect(text).not.toMatch(/^#|\*\*|- \[/m);
  });

  it("нигде нет длинного тире", () => {
    for (const input of [full, empty]) {
      expect(toMarkdown(input) + toPlainText(input) + toParticipantsMessage(input)).not.toContain("—");
    }
  });

  it("имя файла: латиница, местная дата, без опасных символов", () => {
    expect(markdownFileName("Планёрка", date)).toBe("itogi-planerka-2026-12-30.md");
    expect(markdownFileName("../../Щука: №1?", date)).toBe("itogi-schuka-1-2026-12-30.md");
    expect(markdownFileName("🎤", date)).toBe("itogi-vstrechi-2026-12-30.md");
  });
});
