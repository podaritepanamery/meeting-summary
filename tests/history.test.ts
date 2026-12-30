import { describe, expect, it } from "vitest";
import { createHistory, newMeetingId, openHistory, toMeta, type HistoryEngine } from "../src/lib/history";
import type { Meeting, MeetingMeta } from "../src/lib/types";

function meeting(id: string, updatedAt = 1): Meeting {
  return {
    id, title: id, createdAt: 1, updatedAt, source: "paste", fileName: null, text: "текст",
    segments: null, duration: null, peaks: null,
    result: {
      summary: "с",
      tasks: [
        { title: "а", assignee: null, deadline: null, quote: null },
        { title: "б", assignee: null, deadline: null, quote: null },
      ],
      decisions: [],
      questions: [],
    },
    checked: [false, true],
    asks: [],
  };
}

/** Движок в памяти. fail заставляет все операции (или только запись) падать с ошибкой данного имени. */
function fakeEngine() {
  const data = new Map<string, { meeting: Meeting; meta: MeetingMeta }>();
  const fail: { all?: string; put?: string } = {};
  const guard = (name = fail.all) => {
    if (name) throw Object.assign(new Error(name), { name });
  };
  const engine: HistoryEngine = {
    listMeta: async () => (guard(), Array.from(data.values(), (row) => row.meta)),
    get: async (id) => (guard(), structuredClone(data.get(id)?.meeting)),
    put: async (m, meta) => {
      guard(fail.all ?? fail.put);
      data.set(m.id, structuredClone({ meeting: m, meta }));
    },
    delete: async (id) => {
      guard();
      data.delete(id);
    },
    clear: async () => {
      guard();
      data.clear();
    },
  };
  return { engine, data, fail };
}

describe("история", () => {
  it("toMeta считает задачи и галочки", () => {
    expect(toMeta(meeting("a"))).toMatchObject({ taskCount: 2, doneCount: 1 });
    expect(toMeta({ ...meeting("a"), result: null })).toMatchObject({ taskCount: null, doneCount: 0 });
    expect(newMeetingId()).not.toBe(newMeetingId());
  });

  it("новый экземпляр (как после перезагрузки) читает встречи, итоги и галочки; новые сверху", async () => {
    const { engine } = fakeEngine();
    const first = createHistory(engine);
    expect(await first.save(meeting("a", 1))).toEqual({ ok: true });
    await first.save(meeting("b", 2));
    const second = createHistory(engine);
    expect((await second.list()).map((m) => m.id)).toEqual(["b", "a"]);
    expect(await second.get("a")).toEqual(meeting("a", 1));
    expect(await second.get("нет")).toBeNull();
  });

  it("удаляет одну и все", async () => {
    const { engine, data } = fakeEngine();
    const history = createHistory(engine);
    await history.save(meeting("a"));
    await history.save(meeting("b"));
    await history.remove("a");
    expect((await history.list()).map((m) => m.id)).toEqual(["b"]);
    await history.clear();
    expect(await history.list()).toEqual([]);
    expect(data.size).toBe(0);
  });

  it.each([
    ["QuotaExceededError", "quota"],
    ["SecurityError", "blocked"],
  ])("%s при записи: ok false, встреча остаётся в памяти", async (name, reason) => {
    const { engine, fail } = fakeEngine();
    const history = createHistory(engine);
    fail.put = name;
    const outcome = await history.save(meeting("a"));
    expect(outcome).toMatchObject({ ok: false, reason });
    expect(outcome.ok === false && outcome.message).toMatch(/Не удалось сохранить/);
    expect((await history.list()).map((m) => m.id)).toEqual(["a"]);
    expect(await history.get("a")).toEqual(meeting("a"));
  });

  it("запрещённое хранилище: ничего не бросает, всё работает из памяти", async () => {
    const { engine, fail } = fakeEngine();
    fail.all = "SecurityError";
    const history = createHistory(engine);
    expect(await history.list()).toEqual([]);
    expect(await history.get("a")).toBeNull();
    await history.save(meeting("a"));
    expect(await history.list()).toHaveLength(1);
    await history.remove("a");
    await history.clear();
    expect(await history.list()).toEqual([]);
  });

  it("после переполнения новая версия из памяти важнее старой из хранилища", async () => {
    const { engine, fail } = fakeEngine();
    const history = createHistory(engine);
    await history.save(meeting("a", 1));
    fail.put = "QuotaExceededError";
    await history.save(meeting("a", 5));
    expect((await history.get("a"))?.updatedAt).toBe(5);
    delete fail.put;
    await history.save(meeting("a", 6));
    expect((await createHistory(engine).get("a"))?.updatedAt).toBe(6);
  });

  it("удаление сразу после неудачной записи не воскрешает встречу", async () => {
    const { engine, fail } = fakeEngine();
    const history = createHistory(engine);
    fail.put = "QuotaExceededError";
    await Promise.all([history.save(meeting("a")), history.remove("a")]);
    expect(await history.list()).toEqual([]);
  });

  it("openHistory без indexedDB (node) не бросает", async () => {
    const history = openHistory();
    expect(openHistory()).toBe(history);
    expect(await history.save(meeting("a"))).toMatchObject({ ok: false, reason: "blocked" });
    expect(await history.list()).toHaveLength(1);
  });
});
