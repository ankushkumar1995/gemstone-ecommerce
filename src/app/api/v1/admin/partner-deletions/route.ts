/** GET /api/v1/admin/partner-deletions?status=scheduled|cancelled|completed → { items, due, open } */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { partnerPrivacyService, type DeletionStatus } from "@/modules/partner-privacy";

export const dynamic = "force-dynamic";
const S: DeletionStatus[] = ["scheduled", "cancelled", "completed"];

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:view");
    if (!g.ok) return jsonError(g.error);
    const s = request.nextUrl.searchParams.get("status") as DeletionStatus | null;
    return toResponse(ok(await partnerPrivacyService.adminList({ status: s && S.includes(s) ? s : undefined })));
  }, request);
}
