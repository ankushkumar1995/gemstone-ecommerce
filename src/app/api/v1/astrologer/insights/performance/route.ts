/** GET /api/v1/astrologer/insights/performance  (approved partner) → KPIs vs the admin's targets, online hours, tier goals. */
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { astroSettingsService } from "@/modules/astro-settings/astro-settings";
import { partnerInsightsService } from "@/modules/partner-insights";
import { effectiveCommission } from "@/modules/astrologers";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const a = g.value.astrologer;
  const s = await astroSettingsService.get();
  const out = jsonOk(await partnerInsightsService.performance(a.id, {
    rating: a.stats.rating, reviewCount: a.stats.reviewCount, totalSessions: a.stats.totalSessions,
    commissionPct: effectiveCommission(a, s), presence: a.presence,
  }));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
