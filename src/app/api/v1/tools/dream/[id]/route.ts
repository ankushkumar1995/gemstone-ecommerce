/**
 * /api/v1/tools/dream/:id  (signed-in customer, own dreams only)
 *   GET     → { dream }
 *   POST    { report: { reason, note? } } → report a reading for review
 *   DELETE  → remove it from the diary
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { requireCustomer } from "@/modules/customer-auth";
import { dreamService } from "@/modules/dreams";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const reportSchema = z.object({ report: z.object({ reason: z.enum(["wrong", "harmful", "offensive", "not_relevant", "other"]), note: z.string().max(500).optional() }) });

export async function GET(_: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await dreamService.get(g.value.customerId, (await ctx.params).id);
  return r.ok ? jsonOk({ dream: r.value }) : jsonError(r.error);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const p = reportSchema.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Pick a reason.", { reason: "BAD_INPUT" }));
  const r = await dreamService.report(g.value.customerId, (await ctx.params).id, p.data.report.reason, p.data.report.note ?? "");
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}

export async function DELETE(_: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await dreamService.remove(g.value.customerId, (await ctx.params).id);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}