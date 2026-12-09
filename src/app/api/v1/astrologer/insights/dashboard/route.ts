/** GET /api/v1/astrologer/insights/dashboard  (approved partner) → today's numbers, payout, 7-day earnings, next appointments, latest reviews. */
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { partnerInsightsService } from "@/modules/partner-insights";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const a = g.value.astrologer;
  const out = jsonOk(await partnerInsightsService.dashboard(a.id, a.presence));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
