/**
 * /api/v1/consult/sessions/:id/follow-up  (customer)
 *   GET                 → { followUp, offer }  can this session get a free follow-up, and the one asked
 *   POST { question }   → ask it (once per session)
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { rateLimit } from "@/core/rate-limit";
import { AppErrors } from "@/core/errors";
import { requireCustomer } from "@/modules/customer-auth";
import { followUpService } from "@/modules/follow-ups";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ question: z.string().max(2000) });

export async function GET(_r: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  return toResponse(await followUpService.forCustomer(g.value.customerId, (await ctx.params).id));
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  if (!rateLimit(`followup:ask:${g.value.customerId}`, { limit: 10, windowSeconds: 3600 }).allowed) return jsonError(AppErrors.rateLimited("Too many tries. Please wait a bit."));
  const p = parse(schema, await request.json().catch(() => null));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await followUpService.ask(g.value.customerId, (await ctx.params).id, p.value.question));
}
