/** GET /api/v1/astrologer/reviews?before=&filter=all|unanswered|low  (partner) → my reviews + summary. */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { consultService } from "@/modules/consultations";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const sp = request.nextUrl.searchParams;
  const f = sp.get("filter");
  const out = jsonOk(await consultService.myReviews(g.value.astrologer.id, { before: sp.get("before") ?? undefined, filter: f === "unanswered" || f === "low" ? f : "all" }));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}