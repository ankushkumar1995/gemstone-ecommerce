/**
 * GET /api/v1/account/rashifal?lang=en|hi|hinglish  (signed-in customer)
 *   → today's personal rashifal from the primary birth profile. The language
 *     is remembered for the morning push.
 *   422 reason NEED_PROFILE when no birth details are saved; 404 reason DISABLED when the admin turned it off.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireCustomer } from "@/modules/customer-auth";
import { rashifalService } from "@/modules/rashifal";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await rashifalService.forCustomer(g.value.customerId, request.nextUrl.searchParams.get("lang"));
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}