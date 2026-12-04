/**
 * /api/v1/astrologer/appointments/:id  (partner, own bookings only)
 *   GET                                   → { appointment } (with the customer's birth details and question)
 *   POST { action: "join" }               → { appointment } (waiting room; has join.sessionId when open)
 *   POST { action: "cancel", reason }     → full refund to the customer
 *   POST { action: "note", note }         → private note
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join") }),
  z.object({ action: z.literal("cancel"), reason: z.string().max(300) }),
  z.object({ action: z.literal("note"), note: z.string().max(1000) }),
]);

export async function GET(_request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const r = await appointmentService.get({ astrologerId: g.value.astrologer.id }, (await ctx.params).id);
  return r.ok ? jsonOk({ appointment: r.value }) : jsonError(r.error);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Unknown action"));
  const id = (await ctx.params).id;
  const who = { astrologerId: g.value.astrologer.id };
  if (p.data.action === "note") { const r = await appointmentService.setNote(who.astrologerId, id, p.data.note); return r.ok ? jsonOk(r.value) : jsonError(r.error); }
  const r = p.data.action === "join" ? await appointmentService.join(who, id) : await appointmentService.cancel(who, id, p.data.reason);
  return r.ok ? jsonOk({ appointment: r.value }) : jsonError(r.error);
}