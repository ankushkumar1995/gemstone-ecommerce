/**
 * /api/v1/admin/rashifal
 *   GET                                       → today's numbers (job, AI, push, viewers, last 7 days)
 *   POST { customerId? | phone?, lang? }      → preview: what that customer sees today, with the AI facts
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { rashifalService } from "@/modules/rashifal";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    return toResponse(ok(await rashifalService.adminStats()));
  }, request);
}

const previewSchema = z.object({ customerId: z.string().trim().max(40).optional(), phone: z.string().trim().max(20).optional(), lang: z.enum(["en", "hi", "hinglish"]).optional() });

export async function POST(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    const p = parse(previewSchema, await body(request));
    if (!p.ok) return jsonError(p.error);
    return toResponse(await rashifalService.adminPreview(p.value));
  }, request);
}