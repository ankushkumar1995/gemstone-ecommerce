/** /api/v1/admin/dreams/:id — PATCH { status: "ok" | "bad", note } (check a reported reading), DELETE (remove). */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { auditService } from "@/modules/audit";
import { dreamService } from "@/modules/dreams";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ status: z.enum(["ok", "bad"]), note: z.string().max(500).default("") });

export async function PATCH(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    const id = (await ctx.params).id;
    const r = await dreamService.adminReview(id, p.value.status, p.value.note, g.value.session.user.name);
    if (r.ok) await auditService.record({ action: "update", entity: "dream", entityId: id, entityLabel: "Dream reading", summary: `Checked a reported dream reading: ${p.value.status}`, actor: g.value.session.user.name }).catch(() => undefined);
    return toResponse(r);
  }, request);
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const id = (await ctx.params).id;
    const r = await dreamService.adminRemove(id);
    if (r.ok) await auditService.record({ action: "delete", entity: "dream", entityId: id, entityLabel: "Dream reading", summary: "Deleted a dream reading", actor: g.value.session.user.name }).catch(() => undefined);
    return toResponse(r);
  }, request);
}