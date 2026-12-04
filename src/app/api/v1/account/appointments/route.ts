/**
 * /api/v1/account/appointments  (signed-in customer)
 *   GET  ?scope=upcoming|past&before=   → { items, nextBefore }
 *   POST { astrologerId, channel, minutes, startAt, question?, requestId } → { appointment }
 *        Pays from the wallet. Idempotent on requestId.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { rateLimit } from "@/core/rate-limit";
import { requireCustomer } from "@/modules/customer-auth";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
const noStore = (r: Response) => { r.headers.set("Cache-Control", "private, no-store"); return r; };
const body = z.object({
  astrologerId: z.string().trim().min(3).max(60),
  channel: z.enum(["chat", "call", "video"]),
  minutes: z.number().int().min(5).max(180),
  startAt: z.string().max(40),
  question: z.string().max(1000).optional(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export async function GET(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const sp = request.nextUrl.searchParams;
  return noStore(jsonOk(await appointmentService.mine(g.value.customerId, sp.get("scope") === "past" ? "past" : "upcoming", sp.get("before") ?? undefined)));
}

export async function POST(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  if (!rateLimit(`appt:book:${g.value.customerId}`, { limit: 10, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Too many tries. Please wait a few minutes."));
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Please pick a time.", { reason: "BAD_INPUT" }));
  const r = await appointmentService.book(g.value.customerId, p.data);
  return r.ok ? noStore(jsonOk({ appointment: r.value }, 201)) : jsonError(r.error);
}