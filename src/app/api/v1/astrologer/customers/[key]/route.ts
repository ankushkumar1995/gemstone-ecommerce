/**
 * /api/v1/astrologer/customers/:key  (approved partner; key = opaque customer key)
 *   GET                                → detail + past sessions
 *   PATCH { note?, tags? }             → save the private note / tags
 *   POST  { action: "block", reason? } → block this customer
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { partnerInsightsService } from "@/modules/partner-insights";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ key: string }> };

const saveSchema = z.object({ note: z.string().max(1000).optional(), tags: z.array(z.string().max(20)).max(12).optional() });
const actSchema = z.object({ action: z.literal("block"), reason: z.string().max(300).default("") });

export async function GET(_r: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const out = toResponse(await partnerInsightsService.customer(g.value.astrologer.id, (await ctx.params).key));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const p = parse(saveSchema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await partnerInsightsService.saveCustomer(g.value.astrologer.id, (await ctx.params).key, p.value));
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const p = parse(actSchema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await partnerInsightsService.blockCustomer(g.value.astrologer.id, (await ctx.params).key, p.value.reason));
}
