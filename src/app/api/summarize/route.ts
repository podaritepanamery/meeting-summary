import { defaultLimiter, getAnthropicClient, handleSummarize } from "@/lib/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Трёхчасовая встреча обрабатывается дольше минуты. 300 с: предел Vercel на бесплатном тарифе (Fluid compute).
// Сроки ожидания модели считает modelTimeoutMs так, чтобы две попытки уложились в это время
export const maxDuration = 300;

export async function POST(request: Request) {
  return handleSummarize(request, {
    getClient: getAnthropicClient,
    limiter: defaultLimiter,
  });
}
