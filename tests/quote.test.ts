import { describe, expect, it } from "vitest";
import { MAX_QUOTE_CHARS, MAX_TRANSCRIPT_CHARS } from "../src/lib/limits";
import { createQuoteVerifier, findQuote, verifyQuote } from "../src/lib/quote";

const TEXT = `Марина: Начнём. Показываем каталог партнёрам в четверг, это уже согласовано.
Игорь: Осталось переписать импорт цен, я возьму это на себя,
закончу до среды. Выручка выросла на 2,5%, расходы на 8%.
Софья: Кнопку «В корзину» надо переделать.`;

const at = (quote: string) => {
  const match = findQuote(TEXT, quote);
  return match && TEXT.slice(match.start, match.end);
};

describe("findQuote", () => {
  it("находит дословную цитату и её место в исходном тексте", () => {
    expect(at("переписать импорт цен")).toBe("переписать импорт цен");
  });

  it.each([
    ["регистр", "ПЕРЕПИСАТЬ импорт Цен"],
    ["знаки препинания", "переписать, импорт цен!"],
    ["кавычки вокруг", "«переписать импорт цен»"],
    ["лишние пробелы", "  переписать   импорт\nцен "],
  ])("не важно: %s", (_name, quote) => {
    expect(at(quote)).toBe("переписать импорт цен");
  });

  it("«ё» и «е» равны, «й» из двух символов тоже находится", () => {
    expect(at("каталог партнерам")).toBe("каталог партнёрам");
    const decomposed = "Мой новый кабинет".normalize("NFD");
    const match = findQuote(decomposed, "мой новый");
    expect(match && decomposed.slice(match.start, match.end).normalize("NFC")).toBe("Мой новый");
  });

  it("цитата через перенос строки находится", () => {
    expect(at("возьму это на себя, закончу до среды")).toBe("возьму это на себя,\nзакончу до среды");
  });

  it.each([
    ["другое слово", "переписать импорт товаров"],
    ["другой порядок", "импорт переписать цен"],
    ["пропущено слово", "Осталось импорт цен"],
    ["обрезано слово", "переписать импорт це"],
    ["начало с середины слова", "писать импорт цен"],
    ["склеено многоточием", "Осталось переписать… закончу до среды"],
    ["другое число", "выросла на 25"],
    ["слишком короткая", "цен"],
    ["пустая", "  "],
    ["одни знаки", "... !!! ..."],
  ])("не находит: %s", (_name, quote) => {
    expect(findQuote(TEXT, quote)).toBeNull();
  });

  it("слово внутри другого слова пропускает и находит следующее вхождение", () => {
    const text = "Перезапуск сервера. Запуск сервера завтра.";
    const match = findQuote(text, "запуск сервера");
    expect(match && text.slice(match.start, match.end)).toBe("Запуск сервера");
  });
});

describe("verifyQuote", () => {
  it("возвращает кусок самого текста, а не слова модели", () => {
    expect(verifyQuote(TEXT, "ПОКАЗЫВАЕМ каталог партнерам в четверг")).toBe("Показываем каталог партнёрам в четверг");
  });

  it("перенос строки внутри цитаты становится пробелом", () => {
    expect(verifyQuote(TEXT, "на себя, закончу до среды")).toBe("на себя, закончу до среды");
  });

  it("знаки по краям берёт, только если они есть в тексте", () => {
    expect(verifyQuote(TEXT, "расходы на 8%")).toBe("расходы на 8%");
    expect(verifyQuote(TEXT, "«Осталось переписать импорт цен»")).toBe("Осталось переписать импорт цен");
    expect(verifyQuote(TEXT, "Кнопку «В корзину»")).toBe("Кнопку «В корзину»");
  });

  it.each([
    ["выдуманная", "Марина отправит приглашение всем партнёрам лично"],
    ["null", null],
    ["undefined", undefined],
    ["пустая", ""],
  ])("%s: null", (_name, quote) => {
    expect(verifyQuote(TEXT, quote)).toBeNull();
  });

  it("предел длины: ровно MAX_QUOTE_CHARS проходит, на символ длиннее нет", () => {
    const exact = "а".repeat(MAX_QUOTE_CHARS);
    expect(verifyQuote(`${exact} конец`, exact)).toBe(exact);
    expect(verifyQuote(`${exact}а конец`, `${exact}а`)).toBeNull();
  });

  it("сто цитат по тексту предельной длины проверяются быстро", () => {
    const line = "Игорь: обсудили очередной пункт повестки и пошли дальше.\n";
    const text = line.repeat(Math.ceil(MAX_TRANSCRIPT_CHARS / line.length)).slice(0, MAX_TRANSCRIPT_CHARS - 40) + "\nЗакончу отчёт до среды";
    const verify = createQuoteVerifier(text);
    const started = performance.now();
    for (let i = 0; i < 100; i += 1) expect(verify("закончу отчёт до среды")).toBe("Закончу отчёт до среды");
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
