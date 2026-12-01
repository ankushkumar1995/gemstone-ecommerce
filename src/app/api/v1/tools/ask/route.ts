/**
 * /api/v1/tools/ask  (signed-in customer) — Ask AstroUnkle
 *   GET     → status: topics, free questions left, price, birth chart summary, history
 *   POST    { topic, question, requestId, pay? } → { ask }
 *   DELETE  → clear my question history (limits stay)
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { clientIp, rateLimit } from "@/core/rate-limit";
import { requireCustomer } from "@/modules/customer-auth";
import { askService } from "@/modules/ask";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const body = z.object({
  topic: z.string().trim().min(1).max(30),
  question: z.string().max(2000),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  pay: z.boolean().optional(),
});
const deviceOf = (h: Headers) => { const d = h.get("x-device-id") ?? ""; return /^[A-Za-z0-9_.:-]{8,100}$/.test(d) ? d : ""; };
const noStore = (r: Response) => { r.headers.set("Cache-Control", "private, no-store"); return r; };
export async function GET(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  return noStore(jsonOk(await askService.status(g.value.customerId, deviceOf(request.headers))));
}
export async function POST(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const ip = clientIp(request.headers);
  // Per server burst guard (the service also checks across servers).
  if (!rateLimit(`ask:ip:${ip}`, { limit: 30, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Too many questions. Please wait a few minutes.", { reason: "BURST" }));
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Please write your question.", { reason: "BAD_INPUT" }));
  const r = await askService.ask(g.value.customerId, p.data, { deviceId: deviceOf(request.headers), ip });
  return r.ok ? noStore(jsonOk(r.value)) : jsonError(r.error);
}
export async function DELETE() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  return noStore(jsonOk(await askService.clearHistory(g.value.customerId)));
}