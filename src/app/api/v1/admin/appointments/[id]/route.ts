/** POST /api/v1/admin/appointments/:id { action: "cancel", reason } → full refund to the customer (audited). */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
const schema = z.object({ action: z.literal("cancel"), reason: z.string().trim().min(3).max(300) });

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    return toResponse(await appointmentService.cancel({ admin: g.value.session.user.name }, (await ctx.params).id, p.value.reason));
  }, request);
}