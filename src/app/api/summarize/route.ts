import { defaultLimiter, getAnthropicClient, handleSummarize } from "@/lib/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Запрос к модели может идти десятки секунд
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleSummarize(request, {
    getClient: getAnthropicClient,
    limiter: defaultLimiter,
    model: process.env.ANTHROPIC_MODEL || undefined,
  });
}
