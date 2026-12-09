/**
 * /api/v1/admin/moderation/:id
 *   PATCH { status: "actioned" | "dismissed", note, all? }  resolve (all = every open report on the same target)
 *   POST  { action: "hide" }                                 hide the reported live comment
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { auditService } from "@/modules/audit";
import { reportService } from "@/modules/content-reports";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

const resolveSchema = z.object({ status: z.enum(["actioned", "dismissed"]), note: z.string().max(500).default(""), all: z.boolean().default(true) });
const actionSchema = z.object({ action: z.literal("hide") });

export async function PATCH(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(resolveSchema, await body(request));
    if (!p.ok) return jsonError(p.error);
    const id = (await ctx.params).id;
    const by = g.value.session.user.name;
    const r = await reportService.adminResolve(id, p.value.status, p.value.note, by, p.value.all);
    if (r.ok) await auditService.record({ action: "update", entity: "report", entityId: id, entityLabel: "Content report", summary: `Report ${p.value.status}${p.value.note ? `: ${p.value.note}` : ""}`, actor: by }).catch(() => undefined);
    return toResponse(r);
  }, request);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(actionSchema, await body(request));
    if (!p.ok) return jsonError(p.error);
    return toResponse(await reportService.adminHideComment((await ctx.params).id, g.value.session.user.name));
  }, request);
}
