/**
 * POST /api/v1/tools/ask/:id  (signed-in customer)
 *   { action: "report", reason, note? }   report an answer (kept for admin review)
 *   { action: "handoff", astrologerId }   tapped an astrologer under the answer
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { requireCustomer } from "@/modules/customer-auth";
import { askService } from "@/modules/ask";
export const dynamic = "force-dynamic";
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("report"), reason: z.enum(["wrong", "harmful", "offensive", "not_relevant", "other"]), note: z.string().trim().max(300).default("") }),
  z.object({ action: z.literal("handoff"), astrologerId: z.string().trim().min(1).max(40) }),
]);
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const p = body.safeParse(await request.json().catch(() => null));
  if (!p.success) return jsonError(AppErrors.validation("Invalid request"));
  const { id } = await params;
  const r = p.data.action === "report" ? await askService.report(g.value.customerId, id, p.data.reason, p.data.note) : await askService.handoff(g.value.customerId, id, p.data.astrologerId);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}