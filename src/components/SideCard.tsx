import { ListChecks, TextAlignLeft } from "@phosphor-icons/react";
import { type AssigneeCount, pluralTasks } from "@/lib/format";
import type { MeetingResult } from "@/lib/schema";
import { Avatar } from "./Avatar";

/** Карточка справа: до обработки объясняет, что получится, после показывает, у кого сколько задач. */
export function SideCard({ result, people }: { result: MeetingResult | null; people: AssigneeCount[] }) {
  // Раз задач нет, об ответственных говорить нечего
  if (result && !result.tasks.length) return null;

  return (
    <aside className="side">
      <div className="card">
        {result ? (
          <>
            <h3>Ответственные</h3>
            {people.length ? (
              <ul className="people">
                {people.map(({ name, count }) => (
                  <li key={name}>
                    <Avatar name={name} />
                    <span className="people-name">{name}</span>
                    <span className="people-count">{pluralTasks(count)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>На встрече никого не назвали.</p>
            )}
          </>
        ) : (
          <>
            <h3>Что получится</h3>
            <ul className="expect">
              <li>
                <TextAlignLeft size={18} aria-hidden="true" />
                <span>
                  <strong>Резюме.</strong> О чём говорили и к чему пришли.
                </span>
              </li>
              <li>
                <ListChecks size={18} aria-hidden="true" />
                <span>
                  <strong>Задачи.</strong> Что сделать, кто отвечает и к какому сроку.
                </span>
              </li>
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
