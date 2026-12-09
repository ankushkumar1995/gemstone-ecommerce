/** GET /api/v1/astrologer/follow-ups?tab=pending|done|expired&before=  (approved partner) → { items, nextBefore, counts, ratePct } */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { followUpService } from "@/modules/follow-ups";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const sp = request.nextUrl.searchParams;
  const t = sp.get("tab");
  const out = jsonOk(await followUpService.forAstrologer(g.value.astrologer.id, t === "done" || t === "expired" ? t : "pending", sp.get("before") ?? undefined));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
