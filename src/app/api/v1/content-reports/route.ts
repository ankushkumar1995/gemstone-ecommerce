/**
 * POST /api/v1/content-reports  (customer)  { kind, targetId, reason, note?, excerpt? }
 *   kind: live (targetId = liveId) | live_comment (liveId:seq) | ai_palm | ai_face (job id) | ai_rashifal (YYYY-MM-DD)
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireCustomer } from "@/modules/customer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { reportService, REPORT_KINDS, REPORT_REASONS } from "@/modules/content-reports";

export const dynamic = "force-dynamic";

const schema = z.object({
  kind: z.enum(REPORT_KINDS),
  targetId: z.string().min(1).max(80),
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(500).optional(),
  excerpt: z.string().max(2000).optional(),
});

export async function POST(request: NextRequest) {
  return handle(async () => {
    const g = await requireCustomer();
    if (!g.ok) return jsonError(g.error);
    const p = parse(schema, await body(request));
    if (!p.ok) return jsonError(p.error);
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    const { CustomerModel } = await import("@/modules/customers/customer.model");
    const me = await CustomerModel.findById(g.value.customerId).select("name").lean<{ name?: string }>();
    return toResponse(await reportService.create(g.value.customerId, me?.name ?? "", p.value));
  }, request);
}
