/** GET /api/v1/admin/partner-referrals?status=&before=  → { items, nextBefore } (open ones are re-checked). */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { partnerReferralService, type PartnerReferralStatus } from "@/modules/partner-referrals";

export const dynamic = "force-dynamic";
const STATUSES: PartnerReferralStatus[] = ["applied", "approved", "paid", "expired", "rejected"];

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:view");
    if (!g.ok) return jsonError(g.error);
    const q = request.nextUrl.searchParams;
    const s = q.get("status") as PartnerReferralStatus | null;
    return toResponse(ok(await partnerReferralService.adminList({ status: s && STATUSES.includes(s) ? s : undefined, before: q.get("before") ?? undefined })));
  }, request);
}
