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
          <h1>Резюме и задачи из текста встречи</h1>
          <p>Вставьте расшифровку или заметки. Ответственных и сроки покажем, только если их назвали на встрече.</p>
        </div>

        <MeetingSummarizer />
      </main>

      <footer className="foot">
        Мы не сохраняем текст встреч. Он передаётся в языковую модель Anthropic только для обработки.
      </footer>
    </div>
  );
}
