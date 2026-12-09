/** GET /api/v1/astrologer/referral  (partner) → { enabled, code, rules, items, stats }; progress is re-checked on each call. */
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { partnerReferralService } from "@/modules/partner-referrals";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const a = g.value.astrologer;
  const out = jsonOk(await partnerReferralService.forPartner(a.id, a.slug));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
