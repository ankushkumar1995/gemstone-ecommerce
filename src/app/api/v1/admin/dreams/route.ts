/** GET /api/v1/admin/dreams?status=&reported=1&before=  → { stats (30 days, first page only), rows, nextBefore } */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { dreamService } from "@/modules/dreams";

export const dynamic = "force-dynamic";
const STATUSES = ["answered", "not_dream", "unclear", "abusive", "contact", "crisis", "failed"];

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    const q = request.nextUrl.searchParams;
    const status = q.get("status") ?? "";
    return toResponse(ok(await dreamService.adminList({ status: STATUSES.includes(status) ? status : undefined, reported: q.get("reported") === "1", before: q.get("before") ?? undefined })));
  }, request);
}