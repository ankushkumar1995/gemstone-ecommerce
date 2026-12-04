/**
 * /api/v1/account/appointments/:id  (signed-in customer, own bookings only)
 *   GET                                         → { appointment }
 *   POST { action: "join" }                     → { appointment }  (waiting room; poll every few seconds; has join.sessionId when open)
 *   POST { action: "cancel", reason? }          → { appointment }
 *   POST { action: "reschedule", startAt }      → { appointment }
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { rateLimit } from "@/core/rate-limit";
import { requireCustomer } from "@/modules/customer-auth";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const noStore = (r: Response) => { r.headers.set("Cache-Control", "private, no-store"); return r; };
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join") }),
  z.object({ action: z.literal("cancel"), reason: z.string().max(300).optional() }),
  z.object({ action: z.literal("reschedule"), startAt: z.string().max(40) }),
]);

export async function GET(_request: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await appointmentService.get({ customerId: g.value.customerId }, (await ctx.params).id);
  return r.ok ? noStore(jsonOk({ appointment: r.value })) : jsonError(r.error);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Unknown action", { reason: "BAD_INPUT" }));
  const id = (await ctx.params).id;
  const who = { customerId: g.value.customerId };
  if (p.data.action !== "join" && !rateLimit(`appt:act:${g.value.customerId}`, { limit: 20, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Too many tries. Please wait a few minutes."));
  const r = p.data.action === "join" ? await appointmentService.join(who, id)
    : p.data.action === "cancel" ? await appointmentService.cancel(who, id, p.data.reason ?? "")
      : await appointmentService.reschedule(g.value.customerId, id, p.data.startAt);
  return r.ok ? noStore(jsonOk({ appointment: r.value })) : jsonError(r.error);
}