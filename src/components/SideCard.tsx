import { TextAlignLeft, UserCircleDashed } from "@phosphor-icons/react";
import { pluralTasks, tasksByAssignee } from "@/lib/format";
import { Avatar } from "./Avatar";
import type { SideCardProps } from "./contracts";
import { KindIcon } from "./ResultKind";

/**
 * Карточка справа. До обработки объясняет, что получится: значки и цвета те же, что у отметок на ленте.
 * После показывает, у кого сколько задач.
 */
export function SideCard({ result }: SideCardProps) {
  // Раз задач нет, об ответственных говорить нечего
  if (result && !result.tasks.length) return null;

  return (
    <aside className="side">
      <div className="card">{result ? <People tasks={result.tasks} /> : <Expect />}</div>
    </aside>
  );
}

function Expect() {
  return (
    <>
      <h3>Что получится</h3>
      <ul className="expect">
        <li>
          <TextAlignLeft className="expect-icon" size={20} weight="bold" aria-hidden="true" />
          <span>
            <strong>Резюме.</strong> О чём говорили и к чему пришли.
          </span>
        </li>
        <li>
          <KindIcon kind="task" />
          <span>
            <strong>Задачи.</strong> Что сделать, кто отвечает и к какому сроку.
          </span>
        </li>
        <li>
          <KindIcon kind="decision" />
          <span>
            <strong>Решения.</strong> О чём договорились.
          </span>
        </li>
        <li>
          <KindIcon kind="question" />
          <span>
            <strong>Открытые вопросы.</strong> Что отложили или не решили.
          </span>
        </li>
      </ul>
    </>
  );
}

function People({ tasks }: { tasks: NonNullable<SideCardProps["result"]>["tasks"] }) {
  const people = tasksByAssignee(tasks);
  const unassigned = tasks.filter((task) => !task.assignee).length;

  return (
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
          {unassigned ? (
            <li>
              <UserCircleDashed className="people-nobody" size={24} aria-hidden="true" />
              <span className="people-name">Не назван</span>
              <span className="people-count">{pluralTasks(unassigned)}</span>
            </li>
          ) : null}
        </ul>
      ) : (
        <p>На встрече никого не назвали.</p>
      )}
    </>
  );
}
