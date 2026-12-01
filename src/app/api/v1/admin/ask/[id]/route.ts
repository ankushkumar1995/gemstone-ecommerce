/**
 * /api/v1/admin/ask/:id
 *   PATCH  { status: "ok" | "bad", note? }  (consultations:edit)  mark a reported answer as checked
 *   DELETE                                  (consultations:delete) delete the question
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { askAdmin } from "@/modules/ask";
import { auditService } from "@/modules/audit";
export const dynamic = "force-dynamic";
const review = z.object({ status: z.enum(["ok", "bad"]), note: z.string().trim().max(300).default("") });
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await requireAdmin("consultations:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(review, await body(request));
    if (!p.ok) return jsonError(p.error);
    const { id } = await params;
    return toResponse(await askAdmin.review(id, p.value.status, p.value.note, g.value.session.user.name));
  }, request);
}
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await requireAdmin("consultations:delete");
    if (!g.ok) return jsonError(g.error);
    const { id } = await params;
    const r = await askAdmin.remove(id);
    if (r.ok) await auditService.record({ action: "delete", entity: "settings", entityId: id, entityLabel: "Ask AstroUnkle question", summary: "Deleted a question", actor: g.value.session.user.name });
    return toResponse(r);
  }, request);
}