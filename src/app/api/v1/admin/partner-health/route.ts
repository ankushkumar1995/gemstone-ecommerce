/**
 * /api/v1/admin/partner-health
 *   GET ?view=all|appeals|active&astrologerId=&before=   → { items, nextBefore, pendingAppeals }
 *   POST { astrologerId, kind, title, detail, sessionNumber?, amountPaise? }  → give a warning, strike or penalty
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { body } from "@/modules/astrologer-auth/http";
import { healthService } from "@/modules/partner-health";

export const dynamic = "force-dynamic";
const issueSchema = z.object({
  astrologerId: z.string().regex(/^[a-f0-9]{24}$/i, "Pick an astrologer"),
  kind: z.enum(["warning", "strike", "penalty"]),
  title: z.string().trim().min(5, "Give a short title").max(120),
  detail: z.string().trim().min(10, "Explain what happened (the partner sees this)").max(1000),
  sessionNumber: z.string().trim().max(40).optional(),
  amountPaise: z.number().int().min(0).max(10_000_000).optional(),
});

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:view");
    if (!g.ok) return jsonError(g.error);
    const q = request.nextUrl.searchParams;
    const v = q.get("view");
    const aid = q.get("astrologerId");
    return toResponse(ok(await healthService.adminList({ view: v === "appeals" || v === "active" ? v : "all", astrologerId: aid && /^[a-f0-9]{24}$/i.test(aid) ? aid : undefined, before: q.get("before") ?? undefined })));
  }, request);
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("astrologers:edit");
    if (!g.ok) return jsonError(g.error);
    const p = parse(issueSchema, await body(request));
    if (!p.ok) return jsonError(p.error);
    return toResponse(await healthService.adminIssue(p.value, g.value.session.user.name));
  }, request);
}
