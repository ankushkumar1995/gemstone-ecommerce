/** /api/v1/admin/dreams/settings — GET / PATCH dream meaning rules. */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { auditService } from "@/modules/audit";
import { dreamSettingsService, DEFAULT_DREAM } from "@/modules/dreams";
import { geminiConfigured } from "@/core/ai/gemini";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    return toResponse(ok({ settings: await dreamSettingsService.get(), defaults: DEFAULT_DREAM, aiConfigured: geminiConfigured() }));
  }, request);
}

export async function PATCH(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("settings:edit");
    if (!g.ok) return jsonError(g.error);
    const input = await body(request);
    const res = await dreamSettingsService.update(input);
    if (res.ok) await auditService.record({ action: "update", entity: "settings", entityId: "dream-settings", entityLabel: "Dream Meaning", summary: "Updated " + Object.keys((input as object) ?? {}).join(", "), actor: g.value.session.user.name });
    return toResponse(res);
  }, request);
}