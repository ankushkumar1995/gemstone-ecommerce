/**
 * GET /api/v1/account/gochar  (signed-in customer)
 *   → { moon, current, upcoming, sadeSati }  transits read from the customer's
 *     natal Moon sign (birth details saved in their profile).
 *   409-style 422 with reason NEED_PROFILE when no birth details are saved.
 */
import { jsonError, jsonOk } from "@/core/http";
import { requireCustomer } from "@/modules/customer-auth";
import { gocharService } from "@/modules/gochar";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await gocharService.forCustomer(g.value.customerId);
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  out.headers.set("Cache-Control", "private, max-age=300");
  return out;
}
