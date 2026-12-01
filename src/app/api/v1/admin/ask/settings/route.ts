/** /api/v1/admin/ask/settings — GET / PATCH Ask AstroUnkle rules. */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { askSettingsService, DEFAULT_ASK } from "@/modules/ask";
import { auditService } from "@/modules/audit";
import { geminiConfigured } from "@/core/ai/gemini";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    return toResponse(ok({ settings: await askSettingsService.get(), defaults: DEFAULT_ASK, aiConfigured: geminiConfigured() }));
  }, request);
}
export async function PATCH(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("settings:edit");
    if (!g.ok) return jsonError(g.error);
    const input = await body(request);
    const res = await askSettingsService.update(input);
    if (res.ok) await auditService.record({ action: "update", entity: "settings", entityId: "ask-settings", entityLabel: "Ask AstroUnkle", summary: "Updated " + Object.keys((input as object) ?? {}).join(", "), actor: g.value.session.user.name });
    return toResponse(res);
  }, request);
}