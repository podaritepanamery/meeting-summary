import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Запрет индексации на все ответы, включая API и файлы. В robots.txt обход не запрещаем:
  // иначе поисковик не увидит сам запрет и может показать голый адрес
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};

export default nextConfig;
