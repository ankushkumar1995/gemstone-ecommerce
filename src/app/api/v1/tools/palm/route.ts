/**
 * /api/v1/tools/palm  (signed-in customer)
 *   GET  → { enabled, dailyLimit, usedToday }
 *   POST { image: base64 (jpg/png/webp, ≤ 3.2 MB), hand, dominant, lang? } → { job }
 *        Answers at once; the reading is made in the background (see /palm/jobs/:id).
 * The photo is sent to the AI and is never stored.
 */
import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { rateLimit } from "@/core/rate-limit";
import { requireCustomer } from "@/modules/customer-auth";
import { palmService } from "@/modules/palm";
export const dynamic = "force-dynamic";
// The background work (mark, then four parts with backups) runs inside this request's time.
export const maxDuration = 180;
const body = z.object({ image: z.string().min(1000).max(4_400_000), hand: z.enum(["left", "right"]), dominant: z.enum(["left", "right"]), lang: z.enum(["en", "hi", "hinglish"]).optional() });
export async function GET() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const out = jsonOk(await palmService.status(g.value.customerId));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
export async function POST(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  // Burst guard on top of the daily limit (rejected photos do not count there).
  if (!rateLimit(`palm:${g.value.customerId}`, { limit: 6, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Too many tries. Please wait a few minutes."));
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Please choose a photo of your palm.", { reason: "BAD_IMAGE" }));
  const r = await palmService.start(g.value.customerId, p.data);
  if (!r.ok) return jsonError(r.error);
  if (r.value.work) after(r.value.work);
  const out = jsonOk({ job: r.value.job });
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}