/**
 * /api/v1/tools/dream  (signed-in customer) — Sapno ka matlab
 *   GET     → status: free readings left, limits, texts, the diary (last 30), symbols that keep coming back
 *   POST    { text, when, feeling?, recurring?, requestId, lang? } → { dream }
 *   DELETE  → clear my dream diary (limits stay)
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { clientIp, rateLimit } from "@/core/rate-limit";
import { requireCustomer } from "@/modules/customer-auth";
import { dreamService } from "@/modules/dreams";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z.object({
  text: z.string().max(5000),
  when: z.enum(["early_night", "midnight", "dawn", "day", "unknown"]).catch("unknown"),
  feeling: z.enum(["happy", "peaceful", "scared", "sad", "confused", "angry", "neutral"]).nullish(),
  recurring: z.enum(["first", "sometimes", "often"]).nullish(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  lang: z.enum(["en", "hi", "hinglish"]).optional(),
});
const noStore = (r: Response) => { r.headers.set("Cache-Control", "private, no-store"); return r; };

export async function GET() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  return noStore(jsonOk(await dreamService.status(g.value.customerId)));
}

export async function POST(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  if (!rateLimit(`dream:ip:${clientIp(request.headers)}`, { limit: 30, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Too many dreams at once. Please wait a few minutes.", { reason: "BURST" }));
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Please write your dream.", { reason: "BAD_INPUT" }));
  const r = await dreamService.interpret(g.value.customerId, p.data);
  return r.ok ? noStore(jsonOk({ dream: r.value })) : jsonError(r.error);
}

export async function DELETE() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  return noStore(jsonOk(await dreamService.clear(g.value.customerId)));
}