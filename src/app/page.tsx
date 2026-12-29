import { MeetingSummarizer } from "@/components/MeetingSummarizer";

export default function Page() {
  return (
    <div className="page">
      <header className="top">
        <span className="wordmark">Итоги встречи</span>
      </header>

      <main>
        <MeetingSummarizer />
      </main>

      <footer className="foot">
        Мы не сохраняем текст встреч. Он передаётся в языковую модель Anthropic только для обработки.{" "}
        <a href="https://github.com/podaritepanamery/meeting-summary" target="_blank" rel="noopener noreferrer">
          Исходный код
        </a>
      </footer>
    </div>
  );
}
