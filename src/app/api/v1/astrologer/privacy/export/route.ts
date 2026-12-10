/** GET /api/v1/astrologer/privacy/export?kind=quick|full  (partner) → JSON file download (full: once per N days). */
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { jsonError } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { limit } from "@/modules/astrologer-auth/http";
import { partnerPrivacyService } from "@/modules/partner-privacy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const rl = limit(request, `astro:export:${g.value.astrologer.id}`, 10, 3600);
  if (rl) return jsonError(rl);
  const kind = request.nextUrl.searchParams.get("kind") === "full" ? "full" : "quick";
  const r = await partnerPrivacyService.export(g.value.astrologer.id, kind);
  if (!r.ok) return jsonError(r.error);
  return new NextResponse(r.value.json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${r.value.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
