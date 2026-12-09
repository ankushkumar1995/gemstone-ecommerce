/**
 * /api/v1/astrologer/customers  (approved partner)
 *   GET                → { rows, tags, stats } everyone with a paid session
 *   GET ?session=<id>  → the private note on that session's customer (session side panel)
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, toResponse } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { partnerInsightsService } from "@/modules/partner-insights";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const id = g.value.astrologer.id;
  const session = request.nextUrl.searchParams.get("session");
  const out = session ? toResponse(await partnerInsightsService.noteForSession(id, session)) : jsonOk(await partnerInsightsService.customers(id));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
