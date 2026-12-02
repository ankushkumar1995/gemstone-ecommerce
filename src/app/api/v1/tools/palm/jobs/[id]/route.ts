/** GET /api/v1/tools/palm/jobs/:id (signed-in customer) → the reading so far: status, marks, ready parts. */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireCustomer } from "@/modules/customer-auth";
import { palmService } from "@/modules/palm";
export const dynamic = "force-dynamic";
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await palmService.get(g.value.customerId, (await params).id);
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk({ job: r.value });
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}