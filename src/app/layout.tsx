import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import "./globals.css";
import "./results.css";

// Шрифт скачивается при сборке и отдаётся с нашего адреса, браузер к Google не обращается
const onest = Onest({ subsets: ["latin", "cyrillic"], variable: "--font-onest", display: "swap" });

export const metadata: Metadata = {
  title: "Итоги встречи",
  description: "Вставьте текст встречи или загрузите запись и получите краткое резюме со списком задач.",
  // Сервис показывается по прямой ссылке, в поиске его быть не должно
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#d8eaf6" },
    { media: "(prefers-color-scheme: dark)", color: "#12222e" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={onest.variable}>
      <body>{children}</body>
    </html>
  );
}
