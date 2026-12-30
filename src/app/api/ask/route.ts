import { handleAsk } from "@/lib/ask";
import { defaultLimiter, getAnthropicClient } from "@/lib/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Как у /api/summarize: вопрос может идти к тексту на 200 000 символов
export const maxDuration = 300;

export async function POST(request: Request) {
  return handleAsk(request, {
    getClient: getAnthropicClient,
    limiter: defaultLimiter,
  });
}
