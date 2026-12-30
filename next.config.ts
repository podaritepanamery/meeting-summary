import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Запрет индексации на все ответы, включая API и файлы. В robots.txt обход не запрещаем:
  // иначе поисковик не увидит сам запрет и может показать голый адрес
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          // Изоляция страницы: без неё браузер не даёт распознаванию речи несколько потоков процессора,
          // и там, где нет WebGPU, оно идёт в несколько раз медленнее. Чужих картинок и рамок на странице нет
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
};

export default nextConfig;
