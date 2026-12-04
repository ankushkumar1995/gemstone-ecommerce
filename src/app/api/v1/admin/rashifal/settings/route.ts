/** /api/v1/admin/rashifal/settings — GET / PATCH daily rashifal rules. */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { rashifalSettingsService, DEFAULT_RASHIFAL } from "@/modules/rashifal";
import { auditService } from "@/modules/audit";
import { geminiConfigured } from "@/core/ai/gemini";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    return toResponse(ok({ settings: await rashifalSettingsService.get(), defaults: DEFAULT_RASHIFAL, aiConfigured: geminiConfigured() }));
  }, request);
}

export async function PATCH(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("settings:edit");
    if (!g.ok) return jsonError(g.error);
    const input = await body(request);
    const res = await rashifalSettingsService.update(input);
    if (res.ok) await auditService.record({ action: "update", entity: "settings", entityId: "rashifal-settings", entityLabel: "Daily Rashifal", summary: "Updated " + Object.keys((input as object) ?? {}).join(", "), actor: g.value.session.user.name });
    return toResponse(res);
  }, request);
}