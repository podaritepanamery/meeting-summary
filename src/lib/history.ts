/**
 * История встреч на этом устройстве: IndexedDB, а если она запрещена или переполнена,
 * то память страницы. Сама запись (звук, видео) не хранится.
 */
import type { HistoryStore, Meeting, MeetingMeta, SaveOutcome } from "@/lib/types";

export function toMeta(meeting: Meeting): MeetingMeta {
  return {
    id: meeting.id,
    title: meeting.title,
    updatedAt: meeting.updatedAt,
    source: meeting.source,
    duration: meeting.duration,
    taskCount: meeting.result ? meeting.result.tasks.length : null,
    doneCount: meeting.result ? meeting.result.tasks.filter((_, i) => meeting.checked[i]).length : 0,
  };
}

/** Новый идентификатор встречи. */
export function newMeetingId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Движок хранения. Подменяется в тестах. Любой метод может отклониться. */
export type HistoryEngine = {
  /** Только строки списка: тексты встреч не читаются. */
  listMeta: () => Promise<MeetingMeta[]>;
  get: (id: string) => Promise<Meeting | undefined>;
  put: (meeting: Meeting, meta: MeetingMeta) => Promise<void>;
  delete: (id: string) => Promise<void>;
  clear: () => Promise<void>;
};

const FAILURES = {
  quota:
    "Не удалось сохранить встречу: в браузере закончилось место. Она останется, пока открыта эта страница. Удалите старые встречи или скачайте итоги.",
  blocked:
    "Не удалось сохранить встречу: браузер не даёт доступ к хранилищу (так бывает в приватном окне). Встреча останется, пока открыта эта страница.",
} as const;

function failure(error: unknown): SaveOutcome {
  const name = (error as { name?: unknown } | null)?.name;
  const reason = name === "QuotaExceededError" ? "quota" : "blocked";
  return { ok: false, reason, message: FAILURES[reason] };
}

export function createHistory(engine: HistoryEngine): HistoryStore {
  /** Встречи, которые не удалось записать: живут, пока открыта страница. */
  const unsaved = new Map<string, Meeting>();

  // Операции идут строго по очереди: иначе неудачная запись может «воскресить» уже удалённую встречу.
  let tail: Promise<unknown> = Promise.resolve();
  function queued<T>(job: () => Promise<T>): Promise<T> {
    const next = tail.then(job, job);
    tail = next.catch(() => undefined);
    return next;
  }

  return {
    list: () =>
      queued(async () => {
        const rows = new Map<string, MeetingMeta>();
        try {
          for (const meta of await engine.listMeta()) rows.set(meta.id, meta);
        } catch {
          // хранилище недоступно: показываем то, что в памяти
        }
        for (const meeting of unsaved.values()) rows.set(meeting.id, toMeta(meeting));
        return Array.from(rows.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      }),
    get: (id) =>
      queued(async () => {
        const kept = unsaved.get(id);
        if (kept) return kept;
        try {
          return (await engine.get(id)) ?? null;
        } catch {
          return null;
        }
      }),
    save: (meeting) =>
      queued(async (): Promise<SaveOutcome> => {
        try {
          await engine.put(meeting, toMeta(meeting));
          unsaved.delete(meeting.id);
          return { ok: true };
        } catch (error) {
          unsaved.set(meeting.id, meeting);
          return failure(error);
        }
      }),
    remove: (id) =>
      queued(async () => {
        unsaved.delete(id);
        try {
          await engine.delete(id);
        } catch {
          // не удалилось: встреча останется в списке, и это честно
        }
      }),
    clear: () =>
      queued(async () => {
        unsaved.clear();
        try {
          await engine.clear();
        } catch {
          // то же самое
        }
      }),
  };
}

const DB_NAME = "meeting-history";
const MEETINGS = "meetings";
const META = "meta";

export function indexedDbEngine(): HistoryEngine {
  let opened: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (opened) return opened;
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(MEETINGS, { keyPath: "id" });
        request.result.createObjectStore(META, { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opened = null;
        };
        db.onclose = () => {
          opened = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("blocked"));
    });
    opened = attempt;
    attempt.catch(() => {
      opened = null;
    });
    return attempt;
  }

  /** Одна транзакция. Успех только после oncomplete: переполнение приходит именно как abort. */
  async function run<T>(
    stores: string[],
    mode: IDBTransactionMode,
    body: (tx: IDBTransaction) => IDBRequest<T> | void,
  ): Promise<T | undefined> {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let request: IDBRequest<T> | void;
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onabort = () => reject(tx.error ?? new Error("abort"));
      try {
        request = body(tx);
      } catch (error) {
        reject(error);
        tx.abort();
      }
    });
  }

  return {
    listMeta: async () =>
      (await run<MeetingMeta[]>([META], "readonly", (tx) => tx.objectStore(META).getAll())) ?? [],
    get: (id) => run<Meeting | undefined>([MEETINGS], "readonly", (tx) => tx.objectStore(MEETINGS).get(id)),
    put: async (meeting, meta) => {
      await run([MEETINGS, META], "readwrite", (tx) => {
        tx.objectStore(MEETINGS).put(meeting);
        tx.objectStore(META).put(meta);
      });
    },
    delete: async (id) => {
      await run([MEETINGS, META], "readwrite", (tx) => {
        tx.objectStore(MEETINGS).delete(id);
        tx.objectStore(META).delete(id);
      });
    },
    clear: async () => {
      await run([MEETINGS, META], "readwrite", (tx) => {
        tx.objectStore(MEETINGS).clear();
        tx.objectStore(META).clear();
      });
    },
  };
}

let store: HistoryStore | null = null;

/** Хранилище истории. Один экземпляр на страницу. Вызывать только в браузере (в эффекте или обработчике). */
export function openHistory(): HistoryStore {
  store ??= createHistory(indexedDbEngine());
  return store;
}
