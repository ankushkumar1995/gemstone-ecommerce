/**
 * PATCH /api/v1/admin/partner-health/:id
 *   { action: "decide", accept, decision }   decide a pending appeal (accept = withdraw + pay a penalty back)
 *   { action: "withdraw", reason }           undo a warning, strike or penalty
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { healthService } from "@/modules/partner-health";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("decide"), accept: z.boolean(), decision: z.string().max(500) }),
  z.object({ action: z.literal("withdraw"), reason: z.string().max(300) }),
]);

export async function PATCH(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    const id = (await ctx.params).id;
    const by = g.value.session.user.name;
    return toResponse(p.value.action === "decide" ? await healthService.adminDecide(id, p.value.accept, p.value.decision, by) : await healthService.adminWithdraw(id, p.value.reason, by));
  }, request);
}
