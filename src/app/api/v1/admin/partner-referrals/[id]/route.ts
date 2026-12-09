/** PATCH /api/v1/admin/partner-referrals/:id  { reason } → reject an open referral (no bonus). */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { auditService } from "@/modules/audit";
import { partnerReferralService } from "@/modules/partner-referrals";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ reason: z.string().max(200) });

export async function PATCH(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    const id = (await ctx.params).id;
    const r = await partnerReferralService.adminReject(id, p.value.reason);
    if (r.ok) await auditService.record({ action: "update", entity: "astrologer", entityId: id, entityLabel: "Partner referral", summary: `Rejected a partner referral: ${p.value.reason}`, actor: g.value.session.user.name }).catch(() => undefined);
    return toResponse(r);
  }, request);
}
