/** Кружок с первой буквой имени. Имя всегда написано рядом, поэтому для чтения с экрана он скрыт. */
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {Array.from(name.trim())[0]?.toLocaleUpperCase("ru-RU")}
    </span>
  );
}
