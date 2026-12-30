import { describe, expect, it } from "vitest";
import { importTextFile, isTextFile, parseTextFile } from "../src/lib/import-text";

function ok(name: string, content: string) {
  const outcome = parseTextFile(name, content);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome;
}

const ZOOM = `WEBVTT

1
00:00:01.200 --> 00:00:04.000
Аня Петрова: Давайте начнём.

2
00:00:04.500 --> 00:00:08.000
Аня Петрова: Выпуск в пятницу.

3
00:00:09.000 --> 00:00:12.000
Борис: Я проверю форму,
это займёт день: не больше.
`;

const TEAMS = `\uFEFFWEBVTT\r
\r
NOTE сгенерировано\r
\r
3f2a9c1e-77aa/12-0\r
00:00:03.000 --> 00:00:05.500\r
<v Иван Сидоров>Коллеги, <i>добрый</i> день.</v>\r
\r
3f2a9c1e-77aa/13-0\r
01:02:05.250 --> 01:02:09.000\r
<v Ольга (Гость)>Тут два</v> <v.loud Иван Сидоров>голоса &amp; амперсанд</v>\r
`;

const MEET_SRT = `1
00:00:02,000 --> 00:00:05,000
Maria K: Привет всем
<font color="#fff">и сразу к делу</font>
2
00:00:06,000 --> 00:00:09,500
{\\an8}Гость 2: тут строчная буква после двоеточия не важна

3
00:01:10,000 --> 00:01:12,000
просто реплика без имени
`;

describe("файлы с текстом", () => {
  it("Zoom vtt: имена, время, многострочная реплика, склейка соседних", () => {
    const r = ok("zoom.vtt", ZOOM);
    expect(r.segments).toEqual([
      { start: 1.2, end: 8, speaker: "Аня Петрова", text: "Давайте начнём. Выпуск в пятницу." },
      { start: 9, end: 12, speaker: "Борис", text: "Я проверю форму, это займёт день: не больше." },
    ]);
    expect(r.text).toBe(
      "Аня Петрова: Давайте начнём. Выпуск в пятницу.\nБорис: Я проверю форму, это займёт день: не больше.",
    );
    expect(r.duration).toBe(12);
    expect(r.format).toBe("vtt");
  });

  it("Teams vtt: <v Имя>, BOM, CRLF, NOTE, идентификаторы реплик, теги", () => {
    const r = ok("teams.VTT", TEAMS);
    expect(r.segments?.map((s) => [s.start, s.speaker, s.text])).toEqual([
      [3, "Иван Сидоров", "Коллеги, добрый день."],
      [3725.25, "Ольга (Гость)", "Тут два"],
      [3725.25, "Иван Сидоров", "голоса & амперсанд"],
    ]);
    expect(r.duration).toBe(3729);
  });

  it("Meet srt: номера реплик (и без пустой строки), теги оформления, реплика без имени", () => {
    const r = ok("meet.srt", MEET_SRT);
    expect(r.segments?.map((s) => [s.start, s.speaker, s.text])).toEqual([
      [2, "Maria K", "Привет всем и сразу к делу"],
      [6, "Гость 2", "тут строчная буква после двоеточия не важна"],
      [70, null, "просто реплика без имени"],
    ]);
  });

  it("обычная фраза с двоеточием не становится именем, короткое время без часов читается", () => {
    const r = ok("a.vtt", "WEBVTT\n\n00:05.000 --> 00:07.000\nНу и вот что я скажу: всё готово в 10:00\n");
    expect(r.segments).toEqual([
      { start: 5, end: 7, speaker: null, text: "Ну и вот что я скажу: всё готово в 10:00" },
    ]);
  });

  it("txt и md отдаются как есть, без BOM и CR", () => {
    expect(ok("a.txt", "\uFEFFАня: раз\r\nдва\r\n")).toEqual({
      ok: true, format: "txt", text: "Аня: раз\nдва", segments: null, duration: null,
    });
    expect(ok("a.markdown", "# План").format).toBe("md");
  });

  it.each([
    ["отчёт.docx", "PK", /не подходит.*txt, md, vtt или srt/],
    ["a.pdf", "%PDF", /не подходит/],
    ["a.txt", "  \r\n ", /пустой/],
    ["a.vtt", "WEBVTT\n", /не нашлось реплик/],
    ["a.srt", "просто текст", /не нашлось реплик/],
    ["a.txt", "a\u0000b", /двоичные/],
  ])("отклоняет %s словами", (name, content, message) => {
    const r = parseTextFile(name, content);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(message);
  });

  it("importTextFile: windows-1251, UTF-16, большой и чужой файл", async () => {
    const cp1251 = new File([new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])], "a.txt");
    expect(await importTextFile(cp1251)).toMatchObject({ ok: true, text: "Привет" });
    const utf16 = new File([new Uint8Array([0xff, 0xfe, 0x1f, 0x04])], "a.txt");
    expect(await importTextFile(utf16)).toMatchObject({ ok: true, text: "П" });
    const big = new File(["a".repeat(5 * 1024 * 1024 + 1)], "a.txt");
    expect(await importTextFile(big)).toMatchObject({ ok: false, message: expect.stringMatching(/5 МБ/) });
    expect(await importTextFile(new File(["x"], "a.docx"))).toMatchObject({
      ok: false, message: expect.stringMatching(/не подходит/),
    });
  });

  it("isTextFile", () => {
    expect(isTextFile({ name: "a.SRT", type: "" })).toBe(true);
    expect(isTextFile({ name: "a.mp4", type: "video/mp4" })).toBe(false);
  });
});
