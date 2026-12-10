/** POST /api/v1/admin/partner-deletions/:id  { note, force } → complete a due deletion (balance must be 0 unless force). */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { partnerPrivacyService } from "@/modules/partner-privacy";

export const dynamic = "force-dynamic";
const schema = z.object({ note: z.string().max(300).default(""), force: z.boolean().default(false) });

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:delete");
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    return toResponse(await partnerPrivacyService.adminComplete((await ctx.params).id, p.value.note, g.value.session.user.name, p.value.force));
  }, request);
}
