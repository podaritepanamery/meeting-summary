import { GithubLogo, NotePencil } from "@phosphor-icons/react/dist/ssr";
import { MeetingSummarizer } from "@/components/MeetingSummarizer";

export default function Page() {
  return (
    <div className="page">
      <header className="top">
        <span className="wordmark">
          <NotePencil size={24} weight="fill" aria-hidden="true" />
          Итоги встречи
        </span>
        <a
          className="pill pill-dark"
          href="https://github.com/podaritepanamery/meeting-summary"
          target="_blank"
          rel="noopener noreferrer"
        >
          <GithubLogo size={18} weight="fill" aria-hidden="true" />
          Исходный код
        </a>
      </header>

      <main>
        <div className="hero">
          <h1>Вся встреча на одной ленте</h1>
          <p>Резюме и задачи, а на ленте видно, где они прозвучали.</p>
        </div>

        <MeetingSummarizer />
      </main>

      <footer className="foot">
        Записи и история остаются в этом браузере. Текст встречи уходит в языковую модель Anthropic только за итогами и
        ответами, на сервере мы его не храним.
      </footer>
    </div>
  );
}
