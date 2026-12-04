/**
 * POST /api/v1/astrologer/reviews/:sessionId  (partner)
 *   { action: "reply", text }    answer the review publicly (empty text removes it)
 *   { action: "report", reason } ask support to check it
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { rateLimit } from "@/core/rate-limit";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { consultService } from "@/modules/consultations";
export const dynamic = "force-dynamic";
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), text: z.string().max(600) }),
  z.object({ action: z.literal("report"), reason: z.string().trim().min(5, "Tell us what is wrong (at least 5 characters)").max(300) }),
]);
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  if (!rateLimit(`astro-review:${g.value.astrologer.id}`, { limit: 30, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Please wait a few minutes."));
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation(p.error.issues[0]?.message ?? "Invalid request"));
  const { id } = await params;
  const r = p.data.action === "reply" ? await consultService.replyReview(g.value.astrologer.id, id, p.data.text) : await consultService.reportReview(g.value.astrologer.id, id, p.data.reason);
  return r.ok ? jsonOk({ review: r.value }) : jsonError(r.error);
}